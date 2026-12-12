import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generatePhysicsQuiz, parseGeminiErrorMessage } from './lib/quizGenerator.ts';
import {
  getServerSupabase,
  signSsoToken,
  verifySsoToken,
  signSyncProof,
  verifySyncProof,
  verifyTeacherPassword,
  signBackfillToken,
  verifyBackfillToken,
  isTrustedEcosystemOrigin,
} from './lib/sso.ts';
import { runExternalExamBackfill } from './lib/backfillExternalExams.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // CORS cho các endpoint SSO để WebApp vệ tinh (vd: eduquizvn.vercel.app, giaoanso.vercel.app) có thể xác thực chéo
  app.use('/api/sso', (req: Request, res: Response, next: NextFunction) => {
    const isAdminBackfillRoute =
      req.path === '/backfill-token' || req.path === '/backfill-results';
    if (isAdminBackfillRoute) {
      const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
      const host = typeof req.headers.host === 'string' ? req.headers.host : '';
      if (origin && isTrustedEcosystemOrigin(origin, host)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
      }
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.post('/api/sso/token', async (req: Request, res: Response) => {
    const { studentId, targetApp, lessonId, lessonTitle } = req.body || {};
    if (!studentId || typeof studentId !== 'string') {
      res.status(400).json({ error: 'Thiếu studentId.' });
      return;
    }

    try {
      const supabase = getServerSupabase();
      const { data: student, error } = await supabase
        .from('students')
        .select('id, name, full_name, grade_id')
        .eq('id', studentId)
        .maybeSingle();

      if (error || !student) {
        res.status(401).json({ error: 'Không tìm thấy tài khoản học sinh hợp lệ.' });
        return;
      }

      const { token, payload } = signSsoToken({
        studentId: String(student.id),
        username: String(student.name || '').trim(),
        fullName: String(student.full_name || student.name || '').trim(),
        grade: Number(student.grade_id || 11),
        targetApp: typeof targetApp === 'string' ? targetApp : undefined,
        lessonId: typeof lessonId === 'string' && lessonId.trim() ? lessonId.trim() : undefined,
        lessonTitle: typeof lessonTitle === 'string' && lessonTitle.trim() ? lessonTitle.trim() : undefined,
      });

      res.json({ token, user: payload });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Lỗi tạo token SSO.' });
    }
  });

  const handleVerifySso = (req: Request, res: Response) => {
    const token = String(req.query?.token || req.body?.token || '').trim();
    const payload = verifySsoToken(token);
    if (!payload) {
      res.status(401).json({ valid: false, error: 'Token SSO không hợp lệ hoặc đã hết hạn.' });
      return;
    }
    const syncProof = signSyncProof(payload.studentId, payload.username);
    res.json({ valid: true, user: payload, syncProof });
  };

  app.get('/api/sso/verify', handleVerifySso);
  app.post('/api/sso/verify', handleVerifySso);

  app.post('/api/sso/authenticate', async (req: Request, res: Response) => {
    const username = String(req.body?.username || '').trim();
    const password = String(req.body?.password || '').trim();
    const grade = req.body?.grade ? Number(req.body.grade) : null;

    if (!username || !password) {
      res.status(400).json({ valid: false, error: 'Vui lòng nhập đầy đủ mã học sinh và mật khẩu.' });
      return;
    }

    try {
      const supabase = getServerSupabase();
      const escapedUser = username.replace(/[%_\\]/g, '\\$&');
      let query = supabase
        .from('students')
        .select('id, name, full_name, grade_id')
        .ilike('name', escapedUser)
        .eq('password', password);

      if (grade && !Number.isNaN(grade)) {
        query = query.eq('grade_id', grade);
      }

      const { data: rows, error } = await query.limit(1);
      const student = Array.isArray(rows) ? rows[0] : null;

      if (error || !student) {
        res.status(401).json({ valid: false, error: 'Mã học sinh hoặc mật khẩu không chính xác.' });
        return;
      }

      const { token, payload } = signSsoToken({
        studentId: String(student.id),
        username: String(student.name || '').trim(),
        fullName: String(student.full_name || student.name || '').trim(),
        grade: Number(student.grade_id || 11),
      });
      const syncProof = signSyncProof(String(student.id), String(student.name || '').trim());

      res.json({ valid: true, token, syncProof, user: payload });
    } catch (err: any) {
      res.status(500).json({ valid: false, error: err?.message || 'Lỗi xác thực.' });
    }
  });

  app.post('/api/sso/change-password', async (req: Request, res: Response) => {
    const username = String(req.body?.username || '').trim();
    const newPassword = String(req.body?.newPassword || '').trim();
    const oldPassword = typeof req.body?.oldPassword === 'string' ? req.body.oldPassword.trim() : '';
    const syncProof = typeof req.body?.syncProof === 'string' ? req.body.syncProof.trim() : '';
    const ssoToken = typeof req.body?.ssoToken === 'string' ? req.body.ssoToken.trim() : '';
    const grade = req.body?.grade ? Number(req.body.grade) : null;

    if (!username || newPassword.length < 3) {
      res.status(400).json({
        ok: false,
        error: 'Vui lòng cung cấp mã học sinh và mật khẩu mới (tối thiểu 3 ký tự).',
      });
      return;
    }

    try {
      const supabase = getServerSupabase();
      const escapedUser = username.replace(/[%_\\]/g, '\\$&');
      let query = supabase
        .from('students')
        .select('id, name, password, grade_id')
        .ilike('name', escapedUser);

      if (grade && !Number.isNaN(grade)) {
        query = query.eq('grade_id', grade);
      }

      const { data: rows, error: findErr } = await query;
      if (findErr || !rows || rows.length === 0) {
        res.status(404).json({ ok: false, error: 'Không tìm thấy tài khoản học sinh bên Website Học Tập.' });
        return;
      }

      const student = rows[0];
      const verifiedSso = ssoToken ? verifySsoToken(ssoToken) : null;
      const hasValidProof =
        Boolean(syncProof && verifySyncProof(syncProof, username)) ||
        Boolean(verifiedSso && verifiedSso.username.toLowerCase() === username.toLowerCase());
      const hasValidOldPassword =
        Boolean(oldPassword) && String(student.password || '').trim() === oldPassword;

      if (!hasValidProof && !hasValidOldPassword) {
        res.status(401).json({
          ok: false,
          error: 'Mật khẩu cũ không khớp hoặc phiên liên kết SSO đã hết hạn.',
        });
        return;
      }

      const { error: updateErr } = await supabase
        .from('students')
        .update({ password: newPassword })
        .eq('id', student.id);

      if (updateErr) {
        res.status(500).json({ ok: false, error: updateErr.message || 'Lỗi cập nhật mật khẩu.' });
        return;
      }

      res.json({
        ok: true,
        message: 'Đã đồng bộ mật khẩu mới sang Website Học Tập.',
      });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Lỗi đồng bộ mật khẩu.' });
    }
  });

  app.post('/api/sso/exam-result', async (req: Request, res: Response) => {
    const syncProof = typeof req.body?.syncProof === 'string' ? req.body.syncProof.trim() : '';
    const ssoToken = typeof req.body?.ssoToken === 'string' ? req.body.ssoToken.trim() : '';
    const proofData = syncProof ? verifySyncProof(syncProof) : null;
    const ssoData = ssoToken ? verifySsoToken(ssoToken) : null;
    const authUser = proofData || ssoData;

    if (!authUser) {
      res.status(401).json({ ok: false, error: 'Phiên xác thực SSO không hợp lệ hoặc đã hết hạn.' });
      return;
    }

    const cleanExamId = String(req.body?.examId || '').trim().slice(0, 120);
    if (!cleanExamId) {
      res.status(400).json({ ok: false, error: 'Thiếu examId.' });
      return;
    }

    const rawScore = Number(req.body?.score);
    const rawTotal = Number(req.body?.totalQuestions);
    const rawCorrect = Number(req.body?.correctAnswers);
    if (!Number.isFinite(rawScore) || !Number.isFinite(rawTotal) || rawTotal < 0 || !Number.isFinite(rawCorrect) || rawCorrect < 0) {
      res.status(400).json({ ok: false, error: 'Điểm số hoặc số câu hỏi không hợp lệ.' });
      return;
    }

    const score = Math.round(Math.min(10, Math.max(0, rawScore)) * 100) / 100;
    const totalQuestions = Math.round(rawTotal);
    const correctAnswers = Math.min(totalQuestions, Math.max(0, Math.round(rawCorrect)));
    const durationSeconds = Number.isFinite(Number(req.body?.durationSeconds))
      ? Math.max(0, Math.min(86400, Math.round(Number(req.body.durationSeconds))))
      : 0;

    let submittedAt = new Date().toISOString();
    if (typeof req.body?.submittedAt === 'string' && req.body.submittedAt.trim()) {
      const parsedDate = new Date(req.body.submittedAt);
      if (!Number.isNaN(parsedDate.getTime())) {
        submittedAt = parsedDate.toISOString();
      }
    }

    const cleanExamTitle = String(req.body?.examTitle || cleanExamId).trim().slice(0, 240);
    const cleanLessonId = String(req.body?.lessonId || ssoData?.lessonId || '').trim().slice(0, 120);
    const cleanLessonTitle = String(req.body?.lessonTitle || ssoData?.lessonTitle || '').trim().slice(0, 240);
    const cleanSourceApp = String(req.body?.sourceApp || 'Giáo Án Số').trim().slice(0, 80);
    const cleanExamUrl = typeof req.body?.examUrl === 'string' ? req.body.examUrl.trim().slice(0, 400) : '';

    try {
      const supabase = getServerSupabase();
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
      const claimedStudentCode = typeof req.body?.studentCode === 'string' ? req.body.studentCode.trim() : '';
      if (claimedStudentCode && claimedStudentCode.toLowerCase() !== studentCodeStr.toLowerCase()) {
        res.status(409).json({
          ok: false,
          error: 'Mã học sinh gửi kèm không khớp với phiên đăng nhập hiện tại.',
        });
        return;
      }
      const rawGrade = student.grade_id ?? ssoData?.grade ?? null;
      const gradeVal = rawGrade === 1 || rawGrade === '1' ? 11 : rawGrade;

      let existingRes = await supabase
        .from('forum_comments')
        .select('id, content')
        .eq('nodeId', targetNodeId)
        .ilike('content', `%${studentIdStr}%`);
      if (existingRes.error) {
        existingRes = await supabase
          .from('forum_comments')
          .select('id, content')
          .eq('node_id', targetNodeId)
          .ilike('content', `%${studentIdStr}%`);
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
          res.json({ ok: true, deduplicated: true });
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

      res.json({ ok: true, message: 'Đã lưu kết quả bài làm vào Góc học tập!', record: recordPayload });
    } catch (err: any) {
      res.status(500).json({ ok: false, error: err?.message || 'Lỗi máy chủ khi lưu kết quả bài làm.' });
    }
  });

  app.post('/api/sso/backfill-token', (req: Request, res: Response) => {
    if (!verifyTeacherPassword(req.body?.teacherPassword)) {
      res.status(401).json({ ok: false, error: 'Mật khẩu giáo viên không chính xác.' });
      return;
    }
    const rawMinutes = Number(req.body?.ttlMinutes);
    const ttlSeconds =
      Number.isFinite(rawMinutes) && rawMinutes >= 5 && rawMinutes <= 1440
        ? Math.round(rawMinutes * 60)
        : 7200;
    const { token, expiresAt } = signBackfillToken(ttlSeconds);
    res.json({ ok: true, backfillToken: token, expiresAt });
  });

  app.post('/api/sso/backfill-results', async (req: Request, res: Response) => {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const backfillToken =
      typeof req.body?.backfillToken === 'string' ? req.body.backfillToken.trim() : bearerToken;

    const isAuthorized =
      Boolean(verifyBackfillToken(backfillToken)) ||
      verifyTeacherPassword(req.body?.teacherPassword);

    if (!isAuthorized) {
      res.status(401).json({
        ok: false,
        error: 'Phiên đồng bộ không hợp lệ hoặc mật khẩu giáo viên không chính xác.',
      });
      return;
    }

    const rawResults = Array.isArray(req.body?.results) ? req.body.results : null;
    if (!rawResults) {
      res.status(400).json({ ok: false, error: 'Thiếu mảng results cần đồng bộ.' });
      return;
    }
    if (rawResults.length > 5000) {
      res.status(400).json({ ok: false, error: 'Mỗi lần gửi tối đa 5.000 bản ghi. Vui lòng chia nhỏ theo đợt.' });
      return;
    }

    try {
      const summary = await runExternalExamBackfill({
        results: rawResults,
        studentAccounts: Array.isArray(req.body?.studentAccounts) ? req.body.studentAccounts : undefined,
        exams: Array.isArray(req.body?.exams) ? req.body.exams : undefined,
        dryRun: Boolean(req.body?.dryRun),
        defaultSourceApp: typeof req.body?.sourceApp === 'string' ? req.body.sourceApp : 'Giáo Án Số',
      });
      res.json(summary);
    } catch (err: any) {
      res.status(500).json({
        ok: false,
        error: err?.message || 'Lỗi máy chủ khi quét và đồng bộ kết quả bài làm.',
      });
    }
  });

  app.post('/api/quiz/generate', async (req: Request, res: Response) => {
    const apiKey =
      process.env.GEMINI_API_KEY ||
      process.env.API_KEY ||
      process.env.VITE_GEMINI_API_KEY ||
      process.env.VITE_API_KEY;

    if (!apiKey) {
      res.status(500).json({
        error: 'Chưa cấu hình GEMINI_API_KEY (hoặc API_KEY) trên máy chủ.',
      });
      return;
    }

    const { lessonTitle, lessonUrl, selectedGrade } = req.body || {};
    if (!lessonTitle || typeof lessonTitle !== 'string') {
      res.status(400).json({ error: 'Thiếu tên bài học để soạn câu hỏi.' });
      return;
    }

    try {
      const questions = await generatePhysicsQuiz({
        apiKey,
        lessonTitle,
        lessonUrl,
        selectedGrade,
      });
      res.json({ questions });
    } catch (err: unknown) {
      console.error('Gemini quiz generation error:', err);
      const { status, message } = parseGeminiErrorMessage(err);
      res.status(status).json({ error: message });
    }
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled API error:', err);
    const { status, message } = parseGeminiErrorMessage(err);
    res.status(status).json({ error: message });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
