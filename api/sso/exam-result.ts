import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL =
  process.env.VITE_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  'https://leyhdmhgbodjtnluwyao.supabase.co';
const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxleWhkbWhnYm9kanRubHV3eWFvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzgwOTA5NDQsImV4cCI6MjA5MzY2Njk0NH0.fzF1AfdDcTye4MolmDkBlP-xeGF_9D3_tXD10iGf-RM';

const getSsoSecret = (): string => {
  if (process.env.ECOSYSTEM_SSO_SECRET && process.env.ECOSYSTEM_SSO_SECRET.trim()) {
    return process.env.ECOSYSTEM_SSO_SECRET.trim();
  }
  return crypto
    .createHash('sha256')
    .update(`ecosystem-sso:${SUPABASE_URL}:${SUPABASE_ANON_KEY}`)
    .digest('hex');
};

const fromBase64Url = (input: string): Buffer => {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + '='.repeat(padLen), 'base64');
};

interface VerifiedTokenData {
  studentId: string;
  username: string;
  lessonId?: string;
  lessonTitle?: string;
  grade?: number;
}

const verifyHmacToken = (token: string, expectedPurpose?: 'pwd_sync'): VerifiedTokenData | null => {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;

  const [encodedPayload, encodedSig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSsoSecret()).update(encodedPayload).digest();

  let actualSig: Buffer;
  try {
    actualSig = fromBase64Url(encodedSig);
  } catch {
    return null;
  }
  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    return null;
  }

  try {
    const parsed = JSON.parse(fromBase64Url(encodedPayload).toString('utf8'));
    const now = Math.floor(Date.now() / 1000);
    if (!parsed?.username || !parsed?.exp || parsed.exp < now) return null;
    if (expectedPurpose && parsed.purpose !== expectedPurpose) return null;
    return {
      studentId: String(parsed.studentId || '').trim(),
      username: String(parsed.username).trim(),
      lessonId: typeof parsed.lessonId === 'string' ? parsed.lessonId.trim() : undefined,
      lessonTitle: typeof parsed.lessonTitle === 'string' ? parsed.lessonTitle.trim() : undefined,
      grade: parsed.grade ? Number(parsed.grade) : undefined,
    };
  } catch {
    return null;
  }
};

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  let body: any = {};
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  } catch {
    res.status(400).json({ ok: false, error: 'Invalid JSON body' });
    return;
  }

  const syncProof = typeof body?.syncProof === 'string' ? body.syncProof.trim() : '';
  const ssoToken = typeof body?.ssoToken === 'string' ? body.ssoToken.trim() : '';

  const proofData = syncProof ? verifyHmacToken(syncProof, 'pwd_sync') : null;
  const ssoData = ssoToken ? verifyHmacToken(ssoToken) : null;
  const authUser = proofData || ssoData;

  if (!authUser) {
    res.status(401).json({ ok: false, error: 'Phiên xác thực SSO không hợp lệ hoặc đã hết hạn.' });
    return;
  }

  const cleanExamId = String(body?.examId || '').trim().slice(0, 120);
  if (!cleanExamId) {
    res.status(400).json({ ok: false, error: 'Thiếu examId.' });
    return;
  }

  const rawScore = Number(body?.score);
  const rawTotal = Number(body?.totalQuestions);
  const rawCorrect = Number(body?.correctAnswers);
  if (!Number.isFinite(rawScore) || !Number.isFinite(rawTotal) || rawTotal < 0 || !Number.isFinite(rawCorrect) || rawCorrect < 0) {
    res.status(400).json({ ok: false, error: 'Điểm số hoặc số câu hỏi không hợp lệ.' });
    return;
  }

  const score = Math.round(Math.min(10, Math.max(0, rawScore)) * 100) / 100;
  const totalQuestions = Math.round(rawTotal);
  const correctAnswers = Math.min(totalQuestions, Math.max(0, Math.round(rawCorrect)));
  const durationSeconds = Number.isFinite(Number(body?.durationSeconds))
    ? Math.max(0, Math.min(86400, Math.round(Number(body.durationSeconds))))
    : 0;

  let submittedAt = new Date().toISOString();
  if (typeof body?.submittedAt === 'string' && body.submittedAt.trim()) {
    const parsedDate = new Date(body.submittedAt);
    if (!Number.isNaN(parsedDate.getTime())) {
      submittedAt = parsedDate.toISOString();
    }
  }

  const cleanExamTitle = String(body?.examTitle || cleanExamId).trim().slice(0, 240);
  const cleanLessonId = String(body?.lessonId || ssoData?.lessonId || '').trim().slice(0, 120);
  const cleanLessonTitle = String(body?.lessonTitle || ssoData?.lessonTitle || '').trim().slice(0, 240);
  const cleanSourceApp = String(body?.sourceApp || 'Giáo Án Số').trim().slice(0, 80);
  const cleanExamUrl = typeof body?.examUrl === 'string' ? body.examUrl.trim().slice(0, 400) : '';

  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    let student: any = null;

    if (authUser.studentId) {
      const { data } = await supabase
        .from('students')
        .select('id, name, full_name, grade_id')
        .eq('id', authUser.studentId)
        .maybeSingle();
      student = data;
    }

    if (!student && authUser.username) {
      const escapedUser = authUser.username.replace(/[%_\\]/g, '\\$&');
      const { data: rows } = await supabase
        .from('students')
        .select('id, name, full_name, grade_id')
        .ilike('name', escapedUser)
        .limit(1);
      student = Array.isArray(rows) ? rows[0] : null;
    }

    if (!student) {
      res.status(404).json({ ok: false, error: 'Không tìm thấy học sinh tương ứng trên Website Học Tập.' });
      return;
    }

    const targetNodeId = `external_exam_${cleanExamId}`;
    const studentIdStr = String(student.id);
    const studentCodeStr = String(student.name || authUser.username).trim();
    const studentFullName = String(student.full_name || studentCodeStr).trim();
    const claimedStudentCode = typeof body?.studentCode === 'string' ? body.studentCode.trim() : '';
    if (claimedStudentCode && claimedStudentCode.toLowerCase() !== studentCodeStr.toLowerCase()) {
      res.status(409).json({
        ok: false,
        error: 'Mã học sinh gửi kèm không khớp với phiên đăng nhập hiện tại.',
      });
      return;
    }
    const rawGrade = student.grade_id ?? authUser.grade ?? null;
    const gradeVal = rawGrade === 1 || rawGrade === '1' ? 11 : rawGrade;

    // Deduplicate identical retries (same examId, same student, same submittedAt or rapid double-click within 10s)
    const checkExisting = async (col: 'nodeId' | 'node_id') => {
      return await supabase
        .from('forum_comments')
        .select('id, content')
        .eq(col, targetNodeId)
        .ilike('content', `%${studentIdStr}%`);
    };

    let existingRes = await checkExisting('nodeId');
    if (existingRes.error) {
      existingRes = await checkExisting('node_id');
    }
    if (!existingRes.error && Array.isArray(existingRes.data)) {
      const submittedMs = new Date(submittedAt).getTime();
      const isDup = existingRes.data.some((row: any) => {
        const contentStr = String(row?.content || '');
        const m = contentStr.match(/<!--external_exam_stat:([\s\S]*?)-->/);
        if (m && m[1]) {
          try {
            const parsedRow = JSON.parse(m[1]);
            if (String(parsedRow.examId || '') !== cleanExamId) return false;
            if (parsedRow.submittedAt === submittedAt) return true;
            const rowMs = new Date(parsedRow.submittedAt || 0).getTime();
            if (
              Number.isFinite(rowMs) &&
              Number.isFinite(submittedMs) &&
              Math.abs(rowMs - submittedMs) <= 10000 &&
              Number(parsedRow.score) === score &&
              Number(parsedRow.correctAnswers) === correctAnswers
            ) {
              return true;
            }
          } catch {}
        }
        return contentStr.includes(`"examId":"${cleanExamId}"`) && contentStr.includes(`"submittedAt":"${submittedAt}"`);
      });
      if (isDup) {
        res.status(200).json({ ok: true, deduplicated: true });
        return;
      }
    }

    const recordPayload = {
      studentId: studentIdStr,
      studentCode: studentCodeStr,
      studentName: studentFullName,
      examId: cleanExamId,
      examTitle: cleanExamTitle,
      lessonId: cleanLessonId,
      lessonTitle: cleanLessonTitle,
      gradeId: gradeVal,
      score,
      correctAnswers,
      totalQuestions,
      durationSeconds,
      submittedAt,
      sourceApp: cleanSourceApp,
      ...(cleanExamUrl ? { examUrl: cleanExamUrl } : {}),
    };

    const content = `<!--external_exam_stat:${JSON.stringify(recordPayload)}-->\nĐề luyện (${cleanSourceApp}): ${cleanExamTitle} — Điểm ${score.toFixed(1)}/10 (${correctAnswers}/${totalQuestions} câu)`;
    const authorName = student.full_name ? `[${studentCodeStr}] ${studentFullName}` : `[${studentCodeStr}]`;

    let insertRes = await supabase.from('forum_comments').insert([{
      nodeId: targetNodeId,
      author: authorName,
      content,
      isAdmin: false,
      createdAt: submittedAt,
      grade_id: gradeVal,
    }]);

    if (insertRes.error) {
      insertRes = await supabase.from('forum_comments').insert([{
        node_id: targetNodeId,
        author: authorName,
        content,
        is_admin: false,
        created_at: submittedAt,
        grade_id: gradeVal,
      }]);
    }

    if (insertRes.error) {
      insertRes = await supabase.from('forum_comments').insert([{
        nodeId: targetNodeId,
        author: authorName,
        content,
        grade_id: gradeVal,
      }]);
    }

    if (insertRes.error) {
      insertRes = await supabase.from('forum_comments').insert([{
        node_id: targetNodeId,
        author: authorName,
        content,
        grade_id: gradeVal,
      }]);
    }

    if (insertRes.error) {
      res.status(500).json({ ok: false, error: insertRes.error.message || 'Không thể lưu kết quả bài làm.' });
      return;
    }

    res.status(200).json({
      ok: true,
      message: 'Đã lưu kết quả bài làm vào Góc học tập!',
      record: recordPayload,
    });
  } catch (err: any) {
    res.status(500).json({ ok: false, error: err?.message || 'Lỗi máy chủ khi lưu kết quả bài làm.' });
  }
}
