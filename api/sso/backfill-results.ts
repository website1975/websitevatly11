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

const verifyBackfillToken = (token: string): boolean => {
  if (!token || typeof token !== 'string') return false;
  const parts = token.trim().split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;

  const [encodedPayload, encodedSig] = parts;
  const expectedSig = crypto.createHmac('sha256', getSsoSecret()).update(encodedPayload).digest();

  let actualSig: Buffer;
  try {
    actualSig = fromBase64Url(encodedSig);
  } catch {
    return false;
  }
  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    return false;
  }

  try {
    const parsed = JSON.parse(fromBase64Url(encodedPayload).toString('utf8'));
    const now = Math.floor(Date.now() / 1000);
    return parsed?.purpose === 'admin_backfill' && Number(parsed?.exp) >= now;
  } catch {
    return false;
  }
};

const verifyTeacherPassword = (rawPassword: unknown): boolean => {
  if (typeof rawPassword !== 'string') return false;
  const candidate = rawPassword.trim();
  if (!candidate) return false;
  const expected = (
    process.env.TEACHER_PASSWORD ||
    process.env.VITE_TEACHER_PASSWORD ||
    '123'
  ).trim();
  const hashA = crypto.createHash('sha256').update(candidate).digest();
  const hashB = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(hashA, hashB);
};

const ALLOWED_ORIGINS = new Set([
  'https://giaoanso.vercel.app',
  'https://eduquizvn.vercel.app',
  'https://hocvatly-thpt.vercel.app',
]);

const applyCors = (req: any, res: any) => {
  const origin = typeof req.headers?.origin === 'string' ? req.headers.origin.trim() : '';
  const host = typeof req.headers?.host === 'string' ? req.headers.host.trim().toLowerCase() : '';
  if (origin) {
    try {
      const parsed = new URL(origin);
      const isAllowed =
        ALLOWED_ORIGINS.has(parsed.origin.toLowerCase()) ||
        (host && parsed.host.toLowerCase() === host) ||
        parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1' ||
        (parsed.protocol === 'https:' && parsed.hostname.endsWith('.vercel.app'));
      if (isAllowed) {
        res.setHeader('Access-Control-Allow-Origin', parsed.origin);
        res.setHeader('Vary', 'Origin');
      }
    } catch {}
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
};

const normalizeGrade = (g: unknown): number | null => {
  if (g === null || g === undefined || g === '') return null;
  const num = Number(g);
  if (!Number.isFinite(num)) return null;
  return num === 1 ? 11 : num;
};

const normalizeName = (raw: unknown): string => {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
};

const stripDiacritics = (raw: string): string => {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
};

const extractClassCode = (studentCode: string): string => {
  if (!studentCode) return 'Chung';
  const clean = studentCode.trim().toUpperCase();
  const matchGradeClass = clean.match(/(1[0-2][A-Z]\d{1,2})/);
  if (matchGradeClass) return matchGradeClass[1];
  const matchSuffixClass = clean.match(/([A-Z]+\d{1,3})$/);
  if (matchSuffixClass) return matchSuffixClass[1];
  const parts = clean.split(/[-_./\s]+/);
  if (parts.length > 1) {
    for (const part of parts) {
      if (/^[0-9]{1,2}[A-Z]/.test(part) || /^[A-Z][0-9]/.test(part)) return part;
    }
  }
  const matchGeneral = clean.match(/([A-Z]\d{2,3})/);
  if (matchGeneral) return matchGeneral[1];
  return 'Chung';
};

const extractClassAndGradeHint = (
  rawClass: unknown
): { classToken: string; gradeHint: number | null } => {
  const upper = String(rawClass || '').trim().toUpperCase();
  if (!upper) return { classToken: '', gradeHint: null };

  let gradeHint: number | null = null;
  const gradeClassMatch = upper.match(/\b(1[0-2])[A-Z]\d{1,2}\b/);
  if (gradeClassMatch) {
    gradeHint = Number(gradeClassMatch[1]);
  } else {
    const khoiMatch = upper.match(/(?:KHỐI|KHOI|LỚP|LOP)\s*(1[0-2])\b/);
    if (khoiMatch) {
      gradeHint = Number(khoiMatch[1]);
    } else if (/^(1[0-2])$/.test(upper)) {
      gradeHint = Number(upper);
    }
  }

  let classToken = '';
  if (gradeClassMatch) {
    classToken = gradeClassMatch[0];
  } else if (!upper.includes('KHỐI') && !upper.includes('KHOI')) {
    const tokenMatch = upper.match(/\b([A-Z]{1,2}\d{1,3})\b/);
    if (tokenMatch) classToken = tokenMatch[1];
  }

  return { classToken, gradeHint };
};

const extractExamIdFromUrl = (rawUrl: unknown): string => {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '';
  try {
    const parsed = new URL(rawUrl.trim());
    return (parsed.searchParams.get('code') || parsed.searchParams.get('exam') || '').trim();
  } catch {
    return '';
  }
};

const fetchAllPaginatedServer = async <T = any>(
  buildQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>,
  pageSize = 1000
): Promise<T[]> => {
  const all: T[] = [];
  let from = 0;
  while (true) {
    const to = from + pageSize - 1;
    const { data, error } = await buildQuery(from, to);
    if (error) {
      if (all.length > 0) return all;
      throw error;
    }
    const batch = Array.isArray(data) ? data : [];
    all.push(...batch);
    if (batch.length < pageSize) return all;
    from += pageSize;
  }
};

export default async function handler(req: any, res: any) {
  applyCors(req, res);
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
    res.status(400).json({ ok: false, error: 'Dữ liệu JSON không hợp lệ.' });
    return;
  }

  const authHeader = typeof req.headers?.authorization === 'string' ? req.headers.authorization : '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const backfillToken = typeof body?.backfillToken === 'string' ? body.backfillToken.trim() : bearerToken;

  const isAuthorized =
    verifyBackfillToken(backfillToken) ||
    verifyTeacherPassword(body?.teacherPassword);

  if (!isAuthorized) {
    res.status(401).json({
      ok: false,
      error: 'Phiên đồng bộ không hợp lệ hoặc mật khẩu giáo viên không chính xác.',
    });
    return;
  }

  const rawResults = Array.isArray(body?.results) ? body.results : null;
  if (!rawResults) {
    res.status(400).json({ ok: false, error: 'Thiếu mảng results cần đồng bộ.' });
    return;
  }
  if (rawResults.length > 5000) {
    res.status(400).json({ ok: false, error: 'Mỗi lần gửi tối đa 5.000 bản ghi. Vui lòng chia nhỏ theo đợt.' });
    return;
  }

  const dryRun = Boolean(body?.dryRun);
  const defaultSourceApp = String(body?.sourceApp || 'Giáo Án Số').trim().slice(0, 80) || 'Giáo Án Số';

  try {
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

    const rawStudents = await fetchAllPaginatedServer<any>((from, to) =>
      supabase
        .from('students')
        .select('id, name, full_name, grade_id')
        .order('id', { ascending: true })
        .range(from, to)
    );

    const students = rawStudents
      .filter((s) => s && s.id && s.name)
      .map((s) => ({
        id: String(s.id),
        name: String(s.name).trim(),
        full_name: String(s.full_name || '').trim(),
        grade_id: normalizeGrade(s.grade_id),
      }));

    const studentsByCode = new Map<string, typeof students>();
    const studentsByNormName = new Map<string, typeof students>();
    const studentsByAsciiName = new Map<string, typeof students>();

    for (const s of students) {
      const upperCode = s.name.toUpperCase();
      if (!studentsByCode.has(upperCode)) studentsByCode.set(upperCode, []);
      studentsByCode.get(upperCode)!.push(s);

      const norm = normalizeName(s.full_name);
      if (norm) {
        if (!studentsByNormName.has(norm)) studentsByNormName.set(norm, []);
        studentsByNormName.get(norm)!.push(s);

        const ascii = stripDiacritics(norm);
        if (!studentsByAsciiName.has(ascii)) studentsByAsciiName.set(ascii, []);
        studentsByAsciiName.get(ascii)!.push(s);
      }
    }

    const accountCodeByNameClass = new Map<string, string[]>();
    const accountCodeByNameOnly = new Map<string, string[]>();
    if (Array.isArray(body?.studentAccounts)) {
      for (const acc of body.studentAccounts) {
        const code = String(acc?.studentCode || acc?.studentId || '').trim().toUpperCase();
        const fullName = normalizeName(acc?.fullName || acc?.studentName || '');
        const sClass = String(acc?.studentClass || '').trim().toUpperCase();
        if (!code || !fullName) continue;

        if (!accountCodeByNameOnly.has(fullName)) accountCodeByNameOnly.set(fullName, []);
        const onlyList = accountCodeByNameOnly.get(fullName)!;
        if (!onlyList.includes(code)) onlyList.push(code);

        if (sClass) {
          const key = `${fullName}__${sClass}`;
          if (!accountCodeByNameClass.has(key)) accountCodeByNameClass.set(key, []);
          const pairList = accountCodeByNameClass.get(key)!;
          if (!pairList.includes(code)) pairList.push(code);
        }
      }
    }

    const examTitleById = new Map<string, string>();
    if (Array.isArray(body?.exams)) {
      for (const ex of body.exams) {
        const exId = String(ex?.examId || ex?.id || '').trim();
        const exTitle = String(ex?.title || '').trim();
        if (exId && exTitle) examTitleById.set(exId, exTitle);
      }
    }

    interface LessonMeta {
      lessonId: string;
      lessonTitle: string;
      gradeId: number | null;
    }

    const examIdToLessons = new Map<string, LessonMeta[]>();
    const addExamLesson = (examId: string, meta: LessonMeta) => {
      if (!examId) return;
      if (!examIdToLessons.has(examId)) examIdToLessons.set(examId, []);
      const list = examIdToLessons.get(examId)!;
      if (!list.some((item) => item.lessonId === meta.lessonId && item.gradeId === meta.gradeId)) {
        list.push(meta);
      }
    };

    const { data: settingsRows } = await supabase.from('app_settings').select('id, data');
    const lessonNodeById = new Map<string, LessonMeta>();

    for (const row of settingsRows || []) {
      const rawId = Number(row?.id);
      if (!Number.isFinite(rawId) || rawId === 99 || rawId >= 8000) continue;
      const gradeId = normalizeGrade(rawId);
      const nodes = Array.isArray(row?.data?.nodes) ? row.data.nodes : [];
      for (const node of nodes) {
        if (!node || node.type !== 'lesson' || !node.id) continue;
        const meta: LessonMeta = {
          lessonId: String(node.id),
          lessonTitle: String(node.title || '').trim(),
          gradeId,
        };
        lessonNodeById.set(meta.lessonId, meta);

        const mainExamId = extractExamIdFromUrl(node.url);
        if (mainExamId) addExamLesson(mainExamId, meta);

        if (Array.isArray(node.lessonResources)) {
          for (const r of node.lessonResources) {
            const resExamId = extractExamIdFromUrl(r?.url);
            if (resExamId) addExamLesson(resExamId, meta);
          }
        }
      }
    }

    const taskRows = await fetchAllPaginatedServer<any>((from, to) =>
      supabase
        .from('lesson_tasks')
        .select('node_id, grade_id, description')
        .order('id', { ascending: true })
        .range(from, to)
    );
    for (const t of taskRows) {
      const desc = String(t?.description || '');
      const metaMatch = desc.match(/<!--task_meta:([\s\S]*?)-->/);
      if (!metaMatch || !metaMatch[1]) continue;
      try {
        const parsed = JSON.parse(metaMatch[1]);
        const exId = extractExamIdFromUrl(parsed?.examUrl);
        if (exId) {
          const nodeMeta = lessonNodeById.get(String(t.node_id || ''));
          addExamLesson(exId, {
            lessonId: String(t.node_id || ''),
            lessonTitle: nodeMeta?.lessonTitle || '',
            gradeId: normalizeGrade(t.grade_id) ?? nodeMeta?.gradeId ?? null,
          });
        }
      } catch {}
    }

    let existingComments: any[] = [];
    try {
      existingComments = await fetchAllPaginatedServer<any>((from, to) =>
        supabase
          .from('forum_comments')
          .select('id, nodeId, content, createdAt')
          .like('nodeId', 'external_exam_%')
          .order('id', { ascending: true })
          .range(from, to)
      );
    } catch {
      existingComments = await fetchAllPaginatedServer<any>((from, to) =>
        supabase
          .from('forum_comments')
          .select('id, node_id, content, created_at')
          .like('node_id', 'external_exam_%')
          .order('id', { ascending: true })
          .range(from, to)
      );
    }

    interface ExistingSig {
      submittedAt: string;
      submittedMs: number;
      score: number;
      correctAnswers: number;
    }
    const existingByExamStudent = new Map<string, ExistingSig[]>();
    const addSig = (examId: string, studentId: string, sig: ExistingSig) => {
      const key = `${examId}__${studentId}`;
      if (!existingByExamStudent.has(key)) existingByExamStudent.set(key, []);
      existingByExamStudent.get(key)!.push(sig);
    };

    for (const c of existingComments) {
      const contentStr = String(c?.content || '');
      const m = contentStr.match(/<!--external_exam_stat:([\s\S]*?)-->/);
      if (!m || !m[1]) continue;
      try {
        const parsed = JSON.parse(m[1]);
        const exId = String(parsed.examId || '').trim();
        const stId = String(parsed.studentId || '').trim();
        if (!exId || !stId) continue;
        const subAt = String(parsed.submittedAt || c.createdAt || c.created_at || '');
        addSig(exId, stId, {
          submittedAt: subAt,
          submittedMs: new Date(subAt || 0).getTime(),
          score: Number(parsed.score) || 0,
          correctAnswers: Number(parsed.correctAnswers) || 0,
        });
      } catch {}
    }

    const isAlreadyRecorded = (
      examId: string,
      studentId: string,
      submittedAt: string,
      score: number,
      correctAnswers: number
    ): boolean => {
      const list = existingByExamStudent.get(`${examId}__${studentId}`);
      if (!list || list.length === 0) return false;
      const targetMs = new Date(submittedAt).getTime();
      return list.some((sig) => {
        if (sig.submittedAt === submittedAt) return true;
        if (
          Number.isFinite(sig.submittedMs) &&
          Number.isFinite(targetMs) &&
          Math.abs(sig.submittedMs - targetMs) <= 10000 &&
          Math.abs(sig.score - score) < 0.001 &&
          sig.correctAnswers === correctAnswers
        ) {
          return true;
        }
        return false;
      });
    };

    let matched = 0;
    let inserted = 0;
    let alreadySynced = 0;
    let unmatched = 0;
    let ambiguous = 0;
    let invalid = 0;

    const sampleUnmatched: Array<{ studentName: string; studentClass: string; examTitle: string }> = [];
    const sampleAmbiguous: Array<{ studentName: string; studentClass: string; examTitle: string }> = [];
    const rowsToInsert: Array<{
      nodeId: string;
      author: string;
      content: string;
      submittedAt: string;
      gradeVal: number | null;
    }> = [];

    for (const item of rawResults) {
      const cleanExamId = String(item?.examId || '').trim().slice(0, 120);
      const rawScore = Number(item?.score);
      if (!cleanExamId || !Number.isFinite(rawScore)) {
        invalid++;
        continue;
      }

      const score = Math.round(Math.min(10, Math.max(0, rawScore)) * 100) / 100;
      const rawTotal = Number(item?.totalQuestions);
      const rawCorrect = Number(item?.correctAnswers);
      const totalQuestions = Number.isFinite(rawTotal) && rawTotal >= 0 ? Math.round(rawTotal) : 0;
      const correctAnswers = Number.isFinite(rawCorrect) && rawCorrect >= 0
        ? (totalQuestions > 0 ? Math.min(totalQuestions, Math.round(rawCorrect)) : Math.round(rawCorrect))
        : 0;
      const durationSeconds = Number.isFinite(Number(item?.durationSeconds))
        ? Math.max(0, Math.min(86400, Math.round(Number(item?.durationSeconds))))
        : 0;

      let submittedAt = new Date().toISOString();
      if (typeof item?.submittedAt === 'string' && item.submittedAt.trim()) {
        const parsedDate = new Date(item.submittedAt);
        if (!Number.isNaN(parsedDate.getTime())) {
          submittedAt = parsedDate.toISOString();
        }
      }

      const rawName = String(item?.studentName || item?.fullName || '').trim();
      const rawClass = String(item?.studentClass || '').trim();
      const cleanExamTitle = String(
        item?.examTitle || examTitleById.get(cleanExamId) || cleanExamId
      ).trim().slice(0, 240);

      const { classToken, gradeHint } = extractClassAndGradeHint(rawClass);
      const lessonMatches = examIdToLessons.get(cleanExamId) || [];
      const lessonGradeCandidates = Array.from(
        new Set(lessonMatches.map((m) => m.gradeId).filter((g): g is number => g !== null))
      );
      const uniqueLessonGrade = lessonGradeCandidates.length === 1 ? lessonGradeCandidates[0] : null;

      let rawCode = String(item?.studentCode || item?.studentId || '').trim().toUpperCase();
      if (!rawCode && rawName) {
        const normName = normalizeName(rawName);
        if (rawClass) {
          const pairHits = accountCodeByNameClass.get(`${normName}__${rawClass.toUpperCase()}`);
          if (pairHits && pairHits.length === 1) rawCode = pairHits[0];
        }
        if (!rawCode) {
          const nameOnlyHits = accountCodeByNameOnly.get(normName);
          if (nameOnlyHits && nameOnlyHits.length === 1) rawCode = nameOnlyHits[0];
        }
      }

      let matchedStudent: (typeof students)[number] | null = null;
      let isAmbiguous = false;

      if (rawCode && studentsByCode.has(rawCode)) {
        let candidates = studentsByCode.get(rawCode)!;
        if (candidates.length > 1 && gradeHint !== null) {
          const narrowed = candidates.filter((c) => c.grade_id === gradeHint);
          if (narrowed.length > 0) candidates = narrowed;
        }
        if (candidates.length > 1 && classToken) {
          const narrowed = candidates.filter((c) => extractClassCode(c.name) === classToken);
          if (narrowed.length > 0) candidates = narrowed;
        }
        if (candidates.length === 1) matchedStudent = candidates[0];
        else if (candidates.length > 1) isAmbiguous = true;
      }

      if (!matchedStudent && !isAmbiguous && rawName) {
        const normName = normalizeName(rawName);
        let candidates = studentsByNormName.get(normName) || [];
        if (candidates.length === 0) {
          candidates = studentsByAsciiName.get(stripDiacritics(normName)) || [];
        }

        if (candidates.length > 0) {
          if (gradeHint !== null) {
            candidates = candidates.filter((c) => c.grade_id === null || c.grade_id === gradeHint);
          }
          if (classToken) {
            candidates = candidates.filter((c) => {
              const sCls = extractClassCode(c.name);
              if (sCls === 'Chung') return true;
              return sCls === classToken || c.name.toUpperCase().includes(classToken);
            });
          }
          if (candidates.length > 1 && uniqueLessonGrade !== null) {
            const narrowed = candidates.filter((c) => c.grade_id === uniqueLessonGrade);
            if (narrowed.length > 0) candidates = narrowed;
          }

          if (candidates.length === 1) matchedStudent = candidates[0];
          else if (candidates.length > 1) isAmbiguous = true;
        }
      }

      if (isAmbiguous) {
        ambiguous++;
        if (sampleAmbiguous.length < 25) {
          sampleAmbiguous.push({
            studentName: rawName || rawCode || '(Không rõ)',
            studentClass: rawClass,
            examTitle: cleanExamTitle,
          });
        }
        continue;
      }

      if (!matchedStudent) {
        unmatched++;
        if (sampleUnmatched.length < 25) {
          sampleUnmatched.push({
            studentName: rawName || rawCode || '(Không rõ)',
            studentClass: rawClass,
            examTitle: cleanExamTitle,
          });
        }
        continue;
      }

      matched++;

      const studentIdStr = matchedStudent.id;
      if (isAlreadyRecorded(cleanExamId, studentIdStr, submittedAt, score, correctAnswers)) {
        alreadySynced++;
        continue;
      }

      addSig(cleanExamId, studentIdStr, {
        submittedAt,
        submittedMs: new Date(submittedAt).getTime(),
        score,
        correctAnswers,
      });

      const studentCodeStr = matchedStudent.name;
      const studentFullName = matchedStudent.full_name || studentCodeStr;
      const gradeVal = matchedStudent.grade_id;

      const matchedLesson =
        lessonMatches.find((m) => m.gradeId === gradeVal) || lessonMatches[0] || null;
      const cleanLessonId = String(item?.lessonId || matchedLesson?.lessonId || '').trim().slice(0, 120);
      const cleanLessonTitle = String(item?.lessonTitle || matchedLesson?.lessonTitle || '').trim().slice(0, 240);
      const cleanSourceApp = String(item?.sourceApp || defaultSourceApp).trim().slice(0, 80);
      const cleanExamUrl = typeof item?.examUrl === 'string' ? item.examUrl.trim().slice(0, 400) : '';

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
      const author = matchedStudent.full_name
        ? `[${studentCodeStr}] ${studentFullName}`
        : `[${studentCodeStr}]`;

      rowsToInsert.push({
        nodeId: `external_exam_${cleanExamId}`,
        author,
        content,
        submittedAt,
        gradeVal,
      });
    }

    if (!dryRun && rowsToInsert.length > 0) {
      const CHUNK_SIZE = 50;
      for (let i = 0; i < rowsToInsert.length; i += CHUNK_SIZE) {
        const chunk = rowsToInsert.slice(i, i + CHUNK_SIZE);

        let insertRes = await supabase.from('forum_comments').insert(
          chunk.map((r) => ({
            nodeId: r.nodeId,
            author: r.author,
            content: r.content,
            isAdmin: false,
            createdAt: r.submittedAt,
            grade_id: r.gradeVal,
          }))
        );

        if (insertRes.error) {
          insertRes = await supabase.from('forum_comments').insert(
            chunk.map((r) => ({
              node_id: r.nodeId,
              author: r.author,
              content: r.content,
              is_admin: false,
              created_at: r.submittedAt,
              grade_id: r.gradeVal,
            }))
          );
        }

        if (insertRes.error) {
          insertRes = await supabase.from('forum_comments').insert(
            chunk.map((r) => ({
              nodeId: r.nodeId,
              author: r.author,
              content: r.content,
              grade_id: r.gradeVal,
            }))
          );
        }

        if (insertRes.error) {
          insertRes = await supabase.from('forum_comments').insert(
            chunk.map((r) => ({
              node_id: r.nodeId,
              author: r.author,
              content: r.content,
              grade_id: r.gradeVal,
            }))
          );
        }

        if (insertRes.error) {
          throw new Error(insertRes.error.message || 'Lỗi ghi dữ liệu đồng bộ vào Supabase.');
        }
        inserted += chunk.length;
      }
    } else if (dryRun) {
      inserted = rowsToInsert.length;
    }

    res.status(200).json({
      ok: true,
      dryRun,
      totalReceived: rawResults.length,
      matched,
      inserted,
      alreadySynced,
      unmatched,
      ambiguous,
      invalid,
      sampleUnmatched,
      sampleAmbiguous,
    });
  } catch (err: any) {
    res.status(500).json({
      ok: false,
      error: err?.message || 'Lỗi máy chủ khi quét và đồng bộ kết quả bài làm.',
    });
  }
}
