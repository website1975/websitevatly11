
import katex from 'katex';
import React from 'react';
import { BookNode, EcosystemApp, ResourceLink, Student } from './types';

export const getSafeEnv = (key: string): string | undefined => {
  try {
    const fromProcess = (process.env as any)[key] || (process.env as any)[`VITE_${key}`];
    if (fromProcess) return fromProcess;
    const fromMeta = (import.meta as any).env[key] || (import.meta as any).env[`VITE_${key}`];
    if (fromMeta) return fromMeta;
  } catch (e) {}
  return undefined;
};

export const normalizeImageUrl = (url: string): string => {
  if (!url) return '';
  const trimmed = url.trim();
  if (trimmed.startsWith('data:image/')) return trimmed;
  const driveMatch = trimmed.match(/(?:drive|docs)\.google\.com\/(?:file\/d\/|open\?id=|uc\?[^)]*id=)([a-zA-Z0-9_-]+)/);
  if (driveMatch && driveMatch[1]) {
    return `https://lh3.googleusercontent.com/d/${driveMatch[1]}`;
  }
  return trimmed;
};

// Render đoạn text có chứa markdown hình ảnh ![alt](url), link [text](url), thẻ <img> hoặc url ảnh trực tiếp (bao gồm Base64 & http/https)
const renderTextWithMedia = (plainText: string, keyPrefix: string | number) => {
  if (!plainText) return null;

  // Regex nhận diện:
  // 1. Markdown image: !\[(.*?)\]\(((?:data:image\/[^\)]+|https?:\/\/[^\s\)]+))\)
  // 2. Enclosed base64 image: !?\(?(data:image\/[a-zA-Z0-9+/=;,:-]+)\)?
  // 3. HTML image: <img\s+[^>]*src=["']((?:data:image\/[^"']+|https?:\/\/[^"']+))["'][^>]*\/?>
  // 4. Markdown link: \[((?!img).*?)\]\((https?:\/\/[^\s\)]+)\)
  // 5. Standalone direct image URL: https://... (png|jpg|jpeg|gif|webp|svg)
  // 6. Standalone raw base64 data URL
  const mediaRegex = /(!\[([\s\S]*?)\]\(((?:data:image\/[^\)]+|https?:\/\/[^\s\)]+))\)|!?\(?(data:image\/[a-zA-Z0-9+/=;,:-]+)\)?|<img\s+[^>]*src=["']((?:data:image\/[^"']+|https?:\/\/[^"']+))["'][^>]*\/?>|\[(.*?)\]\((https?:\/\/[^\s\)]+)\)|(?:\b)(https?:\/\/[^\s<]+\.(?:png|jpe?g|gif|webp|svg|bmp)(?:\?[^\s<]*)?))/gi;

  const elements: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = mediaRegex.exec(plainText)) !== null) {
    if (match.index > lastIndex) {
      elements.push(plainText.substring(lastIndex, match.index));
    }

    const fullMatch = match[0];
    const matchKey = `${keyPrefix}_m_${match.index}`;

    if (fullMatch.startsWith('![')) {
      // Markdown image ![alt](url)
      const alt = match[2] || 'Hình ảnh';
      const rawUrl = match[3];
      const imgUrl = normalizeImageUrl(rawUrl);
      elements.push(
        React.createElement('img', {
          key: matchKey,
          src: imgUrl,
          alt: alt.trim() || 'Hình ảnh',
          className: 'w-full max-w-4xl max-h-[85vh] object-contain rounded-2xl my-3 mx-auto block shadow-md border border-slate-300/60 bg-white/95 cursor-pointer hover:opacity-95 transition-opacity',
          loading: 'lazy'
        })
      );
    } else if (match[4]) {
      // Base64 image (wrapped in parens, !(data:image...), or raw data:image/...)
      const base64Data = match[4];
      elements.push(
        React.createElement('img', {
          key: matchKey,
          src: base64Data,
          alt: 'Hình ảnh',
          className: 'w-full max-w-4xl max-h-[85vh] object-contain rounded-2xl my-3 mx-auto block shadow-md border border-slate-300/60 bg-white/95 cursor-pointer hover:opacity-95 transition-opacity',
          loading: 'lazy'
        })
      );
    } else if (fullMatch.toLowerCase().startsWith('<img')) {
      // HTML img
      const rawUrl = match[5];
      const imgUrl = normalizeImageUrl(rawUrl);
      elements.push(
        React.createElement('img', {
          key: matchKey,
          src: imgUrl,
          alt: 'Hình ảnh',
          className: 'w-full max-w-4xl max-h-[85vh] object-contain rounded-2xl my-3 mx-auto block shadow-md border border-slate-300/60 bg-white/95 cursor-pointer hover:opacity-95 transition-opacity',
          loading: 'lazy'
        })
      );
    } else if (fullMatch.startsWith('[')) {
      // Markdown link [text](url)
      const linkText = match[6] || match[7];
      const linkUrl = match[7];
      elements.push(
        React.createElement('a', {
          key: matchKey,
          href: linkUrl,
          target: '_blank',
          rel: 'noopener noreferrer',
          className: 'text-indigo-600 hover:text-indigo-800 underline font-semibold'
        }, linkText)
      );
    } else {
      // Direct http(s) image URL
      const rawUrl = match[8];
      const imgUrl = normalizeImageUrl(rawUrl);
      elements.push(
        React.createElement('img', {
          key: matchKey,
          src: imgUrl,
          alt: 'Hình ảnh',
          className: 'w-full max-w-4xl max-h-[85vh] object-contain rounded-2xl my-3 mx-auto block shadow-md border border-slate-300/60 bg-white/95 cursor-pointer hover:opacity-95 transition-opacity',
          loading: 'lazy'
        })
      );
    }

    lastIndex = mediaRegex.lastIndex;
  }

  if (lastIndex < plainText.length) {
    elements.push(plainText.substring(lastIndex));
  }

  return elements.length > 0 ? elements : plainText;
};

const cleanDoubleEscapedLatex = (math: string): string => {
  return math
    .replace(/\\{2,}([a-zA-Z]{2,})/g, '\\$1')
    .replace(/\\{2,}([{}%,;:!])/g, '\\$1');
};

export const renderLatex = (text: string) => {
  if (!text) return null;
  
  // Clean up any accidentally separated markdown image syntax ![alt] \n (url) or ![alt] (url)
  const cleanedText = text
    .replace(/!\[([^\]]*)\]\s*[\r\n]+\s*\(\s*(data:image\/[^\)]+|https?:\/\/[^\s\)]+)\s*\)/gi, '![$1]($2)')
    .replace(/!\[([^\]]*)\]\s+\(\s*(data:image\/[^\)]+|https?:\/\/[^\s\)]+)\s*\)/gi, '![$1]($2)')
    .replace(/!\[([^\]]*)\][\r\n]+\(data:image\//gi, '![image](data:image/');

  // Tách text thành các phần:
  // 1. $$...$$ (Công thức khối / Display math trên dòng riêng)
  // 2. $...$ (Công thức nằm cùng dòng / Inline math)
  // 3. \r?\n (Dấu xuống dòng khi gõ Enter)
  const parts = cleanedText.split(/(\$\$[\s\S]+?\$\$|\$[^\$]+?\$|\r?\n)/g);

  return parts.map((part, i) => {
    if (!part) return null;

    // Xuống dòng khi người dùng bấm Enter
    if (part === '\n' || part === '\r\n') {
      return React.createElement('br', { key: i });
    }

    // Công thức dạng khối $$...$$
    if (part.startsWith('$$') && part.endsWith('$$') && part.length >= 4) {
      const math = cleanDoubleEscapedLatex(part.slice(2, -2).trim());
      try {
        const html = katex.renderToString(math, { 
          throwOnError: false,
          displayMode: true,
          strict: false,
          output: 'html'
        });
        return React.createElement('div', { 
          key: i, 
          className: 'my-2 overflow-x-auto text-center',
          dangerouslySetInnerHTML: { __html: html } 
        });
      } catch (e) { 
        return React.createElement('div', { key: i, className: 'my-2 text-center text-red-500 font-mono text-xs' }, part); 
      }
    }

    // Công thức dạng cùng dòng $...$
    if (part.startsWith('$') && part.endsWith('$') && part.length >= 2) {
      const math = cleanDoubleEscapedLatex(part.slice(1, -1).trim());
      try {
        const html = katex.renderToString(math, { 
          throwOnError: false,
          displayMode: false,
          strict: false,
          output: 'html'
        });
        return React.createElement('span', { 
          key: i, 
          className: 'inline mx-0.5',
          dangerouslySetInnerHTML: { __html: html } 
        });
      } catch (e) { 
        return React.createElement('span', { key: i }, part); 
      }
    }

    return React.createElement('span', { key: i }, renderTextWithMedia(part, i));
  });
};

export const SLOGANS = [
  "\"Logic sẽ đưa bạn từ A đến B. Trí tưởng tượng sẽ đưa bạn tới mọi nơi.\" — Albert Einstein",
  "\"Nếu tôi nhìn thấy xa hơn những người khác, đó là vì tôi đứng trên vai những người khổng lồ.\" — Isaac Newton",
  "\"Tôi không thất bại. Tôi chỉ là đã tìm ra 10.000 cách không hoạt động.\" — Thomas Edison",
  "\"Cuộc sống giống như lái một chiếc xe đạp. Để giữ thăng bằng, bạn phải liên tục tiến về phía trước.\" — Albert Einstein",
  "\"Khoa học không chỉ là một môn học, nó là một cách suy nghĩ.\" — Carl Sagan",
  "\"Mọi sự phức tạp đều bắt nguồn từ những quy luật đơn giản.\" — Richard Feynman",
  "\"Trên đời này không có gì đáng sợ, chỉ có những thứ chưa được hiểu rõ.\" — Marie Curie",
  "\"Những gì chúng ta biết chỉ là một giọt nước, những gì chúng ta chưa biết là cả một đại dương.\" — Isaac Newton"
];

// Trích xuất mã lớp thông minh từ mã học sinh (VD: HS08C07 -> C07, 10A1_05 -> 10A1)
export const extractClassCode = (studentCode: string): string => {
  if (!studentCode) return 'Chung';
  const clean = studentCode.trim().toUpperCase();

  // Pattern like 10A1, 11B2, 12A3, 10C7
  const matchGradeClass = clean.match(/(1[0-2][A-Z]\d{1,2})/);
  if (matchGradeClass) return matchGradeClass[1];

  // Pattern like HS08C07 or 08C07 or C07 (Letter + digits at end)
  const matchSuffixClass = clean.match(/([A-Z]+\d{1,3})$/);
  if (matchSuffixClass) return matchSuffixClass[1];

  // Pattern with separator: HS_10A1_01 or HS-C07-08
  const parts = clean.split(/[-_./\s]+/);
  if (parts.length > 1) {
    for (const part of parts) {
      if (/^[0-9]{1,2}[A-Z]/.test(part) || /^[A-Z][0-9]/.test(part)) {
        return part;
      }
    }
  }

  // Fallback regex for any letter + number combo (like C07, A12)
  const matchGeneral = clean.match(/([A-Z]\d{2,3})/);
  if (matchGeneral) return matchGeneral[1];

  return 'Chung';
};

// Kiểm tra đối tượng targetType / targetClasses / targetStudentIds có khớp với học sinh không
export const matchesTargetAssignment = (
  meta: { targetType?: string; targetClasses?: string[]; targetStudentIds?: string[] },
  student: any
): boolean => {
  const targetType = meta?.targetType || 'all';
  if (targetType === 'all') return true;
  if (!student || student.is_guest) return false;

  const sName = (student.name || '').trim().toUpperCase();
  const sFullName = (student.full_name || '').trim().toUpperCase();
  const sId = String(student.id || '');
  const sClass = extractClassCode(sName);

  if (targetType === 'class') {
    const targetClasses: string[] = Array.isArray(meta.targetClasses)
      ? meta.targetClasses.map((c: string) => String(c).trim().toUpperCase()).filter(Boolean)
      : [];
    if (targetClasses.length === 0) return true;

    return targetClasses.some(
      tc => sClass === tc || sName.includes(tc) || (sFullName && sFullName.includes(tc))
    );
  }

  if (targetType === 'students') {
    const targetStudents: string[] = Array.isArray(meta.targetStudentIds)
      ? meta.targetStudentIds.map((id: string) => String(id).trim().toUpperCase()).filter(Boolean)
      : [];
    if (targetStudents.length === 0) return false;

    return targetStudents.some(
      target =>
        target === sId.toUpperCase() ||
        target === sName ||
        (sFullName && target === sFullName)
    );
  }

  return true;
};

// Kiểm tra một nhiệm vụ có áp dụng cho học sinh cụ thể hay không
export const isTaskAssignedToStudent = (task: any, student: any): boolean => {
  if (!task || !student) return false;
  // Nếu là bản nháp, học sinh không được thấy
  if (task.isDraft === true || task.is_draft === true) return false;
  return matchesTargetAssignment(task, student);
};

// Giải mã metadata phân giao đối tượng trong mô tả lesson_tasks
export const parseTaskMeta = (rawDescription: string) => {
  const raw = rawDescription || '';
  let requireHomework: boolean | undefined;
  let examUrl: string | undefined;
  let examTitle: string | undefined;
  let requireExam: boolean | undefined;
  let minMaterialTime: number | undefined;
  let minFlashcardTime: number | undefined;
  let startDate: string | undefined;
  let endDate: string | undefined;
  let isDraft: boolean | undefined;
  let targetType: 'all' | 'class' | 'students' = 'all';
  let targetClasses: string[] = [];
  let targetStudentIds: string[] = [];

  const metaMatch = raw.match(/<!--task_meta:([\s\S]*?)-->/);
  if (metaMatch && metaMatch[1]) {
    try {
      const parsed = JSON.parse(metaMatch[1]);
      if (parsed.requireHomework !== undefined) requireHomework = parsed.requireHomework;
      if (typeof parsed.examUrl === 'string') examUrl = parsed.examUrl.trim();
      if (typeof parsed.examTitle === 'string') examTitle = parsed.examTitle.trim();
      if (parsed.requireExam !== undefined) requireExam = Boolean(parsed.requireExam);
      if (parsed.minMaterialTime !== undefined) minMaterialTime = parsed.minMaterialTime;
      if (parsed.minFlashcardTime !== undefined) minFlashcardTime = parsed.minFlashcardTime;
      if (parsed.startDate !== undefined) startDate = parsed.startDate;
      if (parsed.endDate !== undefined) endDate = parsed.endDate;
      if (parsed.isDraft !== undefined) isDraft = parsed.isDraft;
      if (parsed.targetType !== undefined) targetType = parsed.targetType;
      if (Array.isArray(parsed.targetClasses)) targetClasses = parsed.targetClasses;
      if (Array.isArray(parsed.targetStudentIds)) targetStudentIds = parsed.targetStudentIds;
    } catch {}
  }

  const cleanDescription = raw.replace(/<!--task_meta:[\s\S]*?-->/g, '').trim();
  return {
    cleanDescription,
    requireHomework,
    examUrl,
    examTitle,
    requireExam,
    minMaterialTime,
    minFlashcardTime,
    startDate,
    endDate,
    isDraft,
    targetType,
    targetClasses,
    targetStudentIds,
  };
};

// Giải mã metadata phân giao đối tượng trong câu hỏi Bài tập về nhà (<!--hw_meta:{...}-->)
export const parseHomeworkMeta = (rawContent: string) => {
  const raw = rawContent || '';
  let targetType: 'all' | 'class' | 'students' = 'all';
  let targetClasses: string[] = [];
  let targetStudentIds: string[] = [];

  const metaMatch = raw.match(/<!--hw_meta:([\s\S]*?)-->/);
  if (metaMatch && metaMatch[1]) {
    try {
      const parsed = JSON.parse(metaMatch[1]);
      if (parsed.targetType === 'all' || parsed.targetType === 'class' || parsed.targetType === 'students') {
        targetType = parsed.targetType;
      }
      if (Array.isArray(parsed.targetClasses)) targetClasses = parsed.targetClasses;
      if (Array.isArray(parsed.targetStudentIds)) targetStudentIds = parsed.targetStudentIds;
    } catch {}
  }

  const cleanContent = raw.replace(/<!--hw_meta:[\s\S]*?-->/g, '').trim();
  return {
    cleanContent,
    targetType,
    targetClasses,
    targetStudentIds,
  };
};

export const buildHomeworkMetaSnippet = (
  targetType: 'all' | 'class' | 'students',
  targetClasses: string[],
  targetStudentIds: string[]
): string => {
  if (!targetType || targetType === 'all') return '';
  return `\n\n<!--hw_meta:${JSON.stringify({
    targetType,
    targetClasses: targetType === 'class' ? targetClasses : [],
    targetStudentIds: targetType === 'students' ? targetStudentIds : [],
  })}-->`;
};

// Kiểm tra một nhiệm vụ trong mục Bài tập về nhà có giao cho học sinh này không
export const isHomeworkQuestionAssignedToStudent = (question: any, student: any): boolean => {
  if (!question) return false;
  const parsed = question.targetType
    ? {
        targetType: question.targetType,
        targetClasses: question.targetClasses || [],
        targetStudentIds: question.targetStudentIds || [],
      }
    : parseHomeworkMeta(question.content || '');

  if (parsed.targetType === 'all') return true;
  return matchesTargetAssignment(parsed, student);
};

export const isCommentByStudent = (comment: any, student: any): boolean => {
  if (!comment || !student) return false;
  const isTeacher =
    comment.isAdmin === true ||
    comment.isAdmin === 'true' ||
    comment.is_admin === true ||
    comment.is_admin === 'true' ||
    comment.author === 'Giáo viên';
  if (isTeacher) return false;

  const auth = (comment.author || '').trim().toLowerCase();
  if (!auth) return false;
  const sName = (student.name || '').trim().toLowerCase();
  const sFullName = (student.full_name || '').trim().toLowerCase();

  const bracketMatch = auth.match(/^\[(.*?)\]/);
  if (bracketMatch && bracketMatch[1] && sName) {
    return bracketMatch[1].trim() === sName;
  }

  if (sName && auth === sName) return true;
  if (sFullName && auth === sFullName) return true;
  return (
    (Boolean(sName) && auth.includes(`[${sName}]`)) ||
    (Boolean(sFullName) && sFullName.length > 2 && auth.includes(sFullName))
  );
};

const isCommentApproved = (c: any): boolean => {
  const raw = c?.content || '';
  return (
    c?.isApproved === true ||
    c?.isApproved === 'true' ||
    c?.is_approved === true ||
    c?.is_approved === 'true' ||
    c?.approved === true ||
    c?.approved === 'true' ||
    raw.includes('<!--status:approved-->')
  );
};

// Đánh giá chính xác trạng thái hoàn thành BTVN của 1 học sinh theo đúng các nhiệm vụ được giao cho học sinh đó
export const evaluateStudentHomeworkStatus = (
  lessonId: string,
  student: any,
  allComments: any[],
  requireHomeworkFlag: boolean
) => {
  const homeworkNodeId = `homework_${lessonId}`;
  const lessonComments = (allComments || []).filter((c: any) => {
    const nid = c.nodeId || c.node_id || '';
    return nid === homeworkNodeId || nid.startsWith(`${homeworkNodeId}_ans_`);
  });

  const teacherQuestions = lessonComments.filter((c: any) => {
    const nid = c.nodeId || c.node_id || '';
    if (nid !== homeworkNodeId) return false;
    const isTeacher =
      c.isAdmin === true ||
      c.isAdmin === 'true' ||
      c.is_admin === true ||
      c.is_admin === 'true' ||
      !(c.author || '').includes('[');
    return isTeacher;
  });

  const assignedQuestions = student
    ? teacherQuestions.filter((q: any) => isHomeworkQuestionAssignedToStudent(q, student))
    : [];

  const studentAnswers = student
    ? lessonComments.filter((c: any) => isCommentByStudent(c, student))
    : [];

  // Trường hợp 1: Trong bài có các câu hỏi BTVN giao cụ thể cho học sinh này
  if (assignedQuestions.length > 0) {
    let submittedCount = 0;
    let approvedCount = 0;

    assignedQuestions.forEach((q: any) => {
      const targetAnsNodeId = `${homeworkNodeId}_ans_${q.id}`;
      const matchedAnswers = studentAnswers.filter((a: any) => {
        const nid = a.nodeId || a.node_id || '';
        return nid === targetAnsNodeId || (assignedQuestions.length === 1 && nid === homeworkNodeId);
      });

      if (matchedAnswers.length > 0) {
        submittedCount++;
        if (matchedAnswers.some(isCommentApproved)) {
          approvedCount++;
        }
      }
    });

    const total = assignedQuestions.length;
    const hwApproved = approvedCount === total;
    const hwSubmitted = submittedCount > 0;
    const status: 'approved' | 'pending' | 'not_submitted' = hwApproved
      ? 'approved'
      : hwSubmitted
      ? 'pending'
      : 'not_submitted';

    const suffix = total > 1 ? ` (${approvedCount}/${total})` : '';
    const statusLabel = hwApproved
      ? `Đã duyệt${suffix}`
      : hwSubmitted
      ? total > 1
        ? `Chờ duyệt (${submittedCount}/${total})`
        : 'Chờ duyệt'
      : total > 1
      ? `Chưa nộp (0/${total})`
      : 'Chưa nộp';

    return {
      hwRequired: true,
      totalTeacherQuestions: teacherQuestions.length,
      totalAssignedHw: total,
      submittedHwCount: submittedCount,
      approvedHwCount: approvedCount,
      hwSubmitted,
      hwApproved,
      hwCompleted: hwApproved,
      status,
      statusLabel,
    };
  }

  // Trường hợp 2: Bài có câu hỏi BTVN nhưng đều giao cho đối tượng/nhóm khác, KHÔNG giao cho học sinh này
  if (teacherQuestions.length > 0 && assignedQuestions.length === 0) {
    return {
      hwRequired: false,
      totalTeacherQuestions: teacherQuestions.length,
      totalAssignedHw: 0,
      submittedHwCount: 0,
      approvedHwCount: 0,
      hwSubmitted: false,
      hwApproved: false,
      hwCompleted: true,
      status: 'none' as const,
      statusLabel: 'Không giao cho HS này',
    };
  }

  // Trường hợp 3: Chưa có câu hỏi cụ thể trong BTVN nhưng bài học bật yêu cầu BTVN chung
  if (requireHomeworkFlag) {
    const hwSubmitted = studentAnswers.length > 0;
    const hwApproved = studentAnswers.some(isCommentApproved);
    const status: 'approved' | 'pending' | 'not_submitted' = hwApproved
      ? 'approved'
      : hwSubmitted
      ? 'pending'
      : 'not_submitted';

    return {
      hwRequired: true,
      totalTeacherQuestions: 0,
      totalAssignedHw: 0,
      submittedHwCount: hwSubmitted ? 1 : 0,
      approvedHwCount: hwApproved ? 1 : 0,
      hwSubmitted,
      hwApproved,
      hwCompleted: hwApproved,
      status,
      statusLabel: hwApproved ? 'Đã duyệt' : hwSubmitted ? 'Chờ duyệt' : 'Chưa nộp',
    };
  }

  return {
    hwRequired: false,
    totalTeacherQuestions: 0,
    totalAssignedHw: 0,
    submittedHwCount: 0,
    approvedHwCount: 0,
    hwSubmitted: false,
    hwApproved: false,
    hwCompleted: true,
    status: 'none' as const,
    statusLabel: 'Không yêu cầu',
  };
};

export interface QuizPracticeRecord {
  id?: string;
  studentId: string;
  studentCode: string;
  lessonId: string;
  lessonTitle?: string;
  gradeId?: number | null;
  correct: number;
  total: number;
  batchLabel?: string;
  createdAt: string;
}

export const buildQuizPracticeCommentContent = (record: QuizPracticeRecord): string => {
  const payload = {
    studentId: record.studentId,
    studentCode: record.studentCode,
    lessonId: record.lessonId,
    lessonTitle: record.lessonTitle || '',
    gradeId: record.gradeId ?? null,
    correct: record.correct,
    total: record.total,
    batchLabel: record.batchLabel || '',
    createdAt: record.createdAt,
  };
  return `<!--quiz_stat:${JSON.stringify(payload)}-->\nLuyện tập (${record.batchLabel || `${record.total} câu`}): ${record.correct}/${record.total} câu đúng`;
};

const normalizeGradeCompare = (g: any): number | null => {
  if (g === null || g === undefined || g === '') return null;
  const num = Number(g);
  if (isNaN(num)) return null;
  return num === 1 ? 11 : num;
};

export const parseQuizPracticeRecords = (
  rawComments: any[],
  gradeId?: number | null
): QuizPracticeRecord[] => {
  const targetGrade = normalizeGradeCompare(gradeId);
  const results: QuizPracticeRecord[] = [];

  (rawComments || []).forEach((c: any) => {
    const nid = c.nodeId || c.node_id || '';
    if (!nid.startsWith('quiz_practice_')) return;

    const rawContent = c.content || '';
    const match = rawContent.match(/<!--quiz_stat:([\s\S]*?)-->/);
    if (!match || !match[1]) return;

    try {
      const parsed = JSON.parse(match[1]);
      const recGrade = normalizeGradeCompare(parsed.gradeId ?? c.gradeId ?? c.grade_id);
      if (targetGrade !== null && recGrade !== null && recGrade !== targetGrade) {
        return;
      }
      const correct = Number(parsed.correct) || 0;
      const total = Number(parsed.total) || 0;
      if (total <= 0) return;

      results.push({
        id: c.id,
        studentId: String(parsed.studentId || ''),
        studentCode: String(parsed.studentCode || ''),
        lessonId: String(parsed.lessonId || nid.replace('quiz_practice_', '')),
        lessonTitle: parsed.lessonTitle || '',
        gradeId: recGrade,
        correct,
        total,
        batchLabel: parsed.batchLabel || '',
        createdAt: parsed.createdAt || c.createdAt || c.created_at || '',
      });
    } catch {}
  });

  return results;
};

export const getStudentQuizPracticeStats = (
  records: QuizPracticeRecord[],
  student: any,
  currentLessonId?: string
) => {
  const sId = student?.id ? String(student.id) : '';
  const sCode = (student?.name || '').trim().toLowerCase();

  const mine = (records || []).filter(r => {
    if (sId && r.studentId && r.studentId === sId) return true;
    if (sCode && r.studentCode && r.studentCode.trim().toLowerCase() === sCode) return true;
    return false;
  });

  let totalCorrect = 0;
  let totalAttempted = 0;
  let lessonCorrect = 0;
  let lessonTotal = 0;
  let lessonAttempts = 0;
  const practicedBatchLabels: string[] = [];
  const byLesson: Record<string, { correct: number; total: number; attempts: number }> = {};

  mine.forEach(r => {
    totalCorrect += r.correct;
    totalAttempted += r.total;

    if (!byLesson[r.lessonId]) {
      byLesson[r.lessonId] = { correct: 0, total: 0, attempts: 0 };
    }
    byLesson[r.lessonId].correct += r.correct;
    byLesson[r.lessonId].total += r.total;
    byLesson[r.lessonId].attempts += 1;

    if (currentLessonId && r.lessonId === currentLessonId) {
      lessonCorrect += r.correct;
      lessonTotal += r.total;
      lessonAttempts += 1;
      if (r.batchLabel && !practicedBatchLabels.includes(r.batchLabel)) {
        practicedBatchLabels.push(r.batchLabel);
      }
    }
  });

  const accuracyRate = totalAttempted > 0 ? Math.round((totalCorrect / totalAttempted) * 100) : 0;
  const lessonRate = lessonTotal > 0 ? Math.round((lessonCorrect / lessonTotal) * 100) : 0;

  return {
    totalCorrect,
    totalAttempted,
    attemptCount: mine.length,
    accuracyRate,
    lessonCorrect,
    lessonTotal,
    lessonAttempts,
    lessonRate,
    practicedBatchLabels,
    byLesson,
  };
};

export interface ExternalExamRecord {
  id?: string;
  studentId: string;
  studentCode: string;
  studentName?: string;
  examId: string;
  examTitle: string;
  lessonId?: string;
  lessonTitle?: string;
  chapterTitle?: string;
  gradeId?: number | null;
  score: number;
  correctAnswers: number;
  totalQuestions: number;
  durationSeconds?: number;
  submittedAt: string;
  sourceApp?: string;
  examUrl?: string;
}

export const parseExternalExamRecords = (
  rawComments: any[],
  gradeId?: number | null
): ExternalExamRecord[] => {
  const targetGrade = normalizeGradeCompare(gradeId);
  const results: ExternalExamRecord[] = [];

  (rawComments || []).forEach((c: any) => {
    const nid = c.nodeId || c.node_id || '';
    if (!nid.startsWith('external_exam_')) return;

    const rawContent = c.content || '';
    const match = rawContent.match(/<!--external_exam_stat:([\s\S]*?)-->/);
    if (!match || !match[1]) return;

    try {
      const parsed = JSON.parse(match[1]);
      const recGrade = normalizeGradeCompare(parsed.gradeId ?? c.gradeId ?? c.grade_id);
      if (targetGrade !== null && recGrade !== null && recGrade !== targetGrade) {
        return;
      }

      const examId = String(parsed.examId || nid.replace('external_exam_', '')).trim();
      if (!examId) return;

      const score = Number(parsed.score);
      const totalQuestions = Number(parsed.totalQuestions) || 0;
      const correctAnswers = Number(parsed.correctAnswers) || 0;
      if (!Number.isFinite(score)) return;

      results.push({
        id: c.id ? String(c.id) : undefined,
        studentId: String(parsed.studentId || ''),
        studentCode: String(parsed.studentCode || ''),
        studentName: parsed.studentName || '',
        examId,
        examTitle: String(parsed.examTitle || examId),
        lessonId: parsed.lessonId ? String(parsed.lessonId) : '',
        lessonTitle: parsed.lessonTitle || '',
        gradeId: recGrade,
        score: Math.round(Math.min(10, Math.max(0, score)) * 100) / 100,
        correctAnswers: Math.max(0, Math.round(correctAnswers)),
        totalQuestions: Math.max(0, Math.round(totalQuestions)),
        durationSeconds: Number(parsed.durationSeconds) || 0,
        submittedAt: String(parsed.submittedAt || c.createdAt || c.created_at || ''),
        sourceApp: parsed.sourceApp || 'Giáo Án Số',
        examUrl: parsed.examUrl || '',
      });
    } catch {}
  });

  return results;
};

export const getStudentExternalExamStats = (
  records: ExternalExamRecord[],
  student: any,
  nodes?: BookNode[]
) => {
  const sId = student?.id ? String(student.id) : '';
  const sCode = (student?.name || '').trim().toLowerCase();

  const nodeMap = new Map<string, BookNode>();
  const examIdToLesson = new Map<string, BookNode>();
  (nodes || []).forEach((n) => {
    if (!n || !n.id) return;
    nodeMap.set(n.id, n);
    if (n.type === 'lesson') {
      const urls: string[] = [];
      if (n.url) urls.push(n.url);
      if (Array.isArray(n.lessonResources)) {
        n.lessonResources.forEach((r) => {
          if (r?.url) urls.push(r.url);
        });
      }
      urls.forEach((u) => {
        try {
          const parsedUrl = new URL(u.trim());
          const codeParam = parsedUrl.searchParams.get('code') || parsedUrl.searchParams.get('exam');
          if (codeParam && !examIdToLesson.has(codeParam.trim())) {
            examIdToLesson.set(codeParam.trim(), n);
          }
        } catch {}
      });
    }
  });

  const mine = (records || [])
    .filter((r) => {
      if (sId && r.studentId && r.studentId === sId) return true;
      if (sCode && r.studentCode && r.studentCode.trim().toLowerCase() === sCode) return true;
      return false;
    })
    .map((r) => {
      let resolvedLesson = r.lessonId ? nodeMap.get(r.lessonId) : undefined;
      if (!resolvedLesson && r.examId) {
        resolvedLesson = examIdToLesson.get(r.examId);
      }
      const parentFolder = resolvedLesson?.parentId ? nodeMap.get(resolvedLesson.parentId) : undefined;
      return {
        ...r,
        lessonId: resolvedLesson?.id || r.lessonId || '',
        lessonTitle: resolvedLesson?.title || r.lessonTitle || '',
        chapterTitle: parentFolder?.title || '',
      };
    })
    .sort((a, b) => new Date(b.submittedAt || 0).getTime() - new Date(a.submittedAt || 0).getTime());

  const byLesson: Record<
    string,
    { examCount: number; latestScore: number; bestScore: number; records: ExternalExamRecord[] }
  > = {};

  let sumScore = 0;
  let bestScore = 0;
  let totalCorrect = 0;
  let totalQuestions = 0;
  const uniqueExamIds = new Set<string>();

  mine.forEach((r) => {
    sumScore += r.score;
    if (r.score > bestScore) bestScore = r.score;
    totalCorrect += r.correctAnswers;
    totalQuestions += r.totalQuestions;
    if (r.examId) uniqueExamIds.add(r.examId);

    if (r.lessonId) {
      if (!byLesson[r.lessonId]) {
        byLesson[r.lessonId] = {
          examCount: 0,
          latestScore: r.score,
          bestScore: r.score,
          records: [],
        };
      }
      const bucket = byLesson[r.lessonId];
      bucket.examCount += 1;
      if (r.score > bucket.bestScore) bucket.bestScore = r.score;
      bucket.records.push(r);
    }
  });

  const avgScore = mine.length > 0 ? Math.round((sumScore / mine.length) * 100) / 100 : 0;

  return {
    records: mine,
    examCount: mine.length,
    uniqueExamCount: uniqueExamIds.size,
    avgScore,
    bestScore: mine.length > 0 ? Math.round(bestScore * 100) / 100 : 0,
    totalCorrect,
    totalQuestions,
    byLesson,
  };
};

export const extractExternalExamIdFromUrl = (rawUrl?: string): string => {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  try {
    const parsed = new URL(rawUrl.trim());
    return (parsed.searchParams.get('code') || parsed.searchParams.get('exam') || '').trim();
  } catch {
    return '';
  }
};

export const findLessonEcosystemExamLinks = (
  lessonNode?: BookNode | null,
  apps?: EcosystemApp[]
): ResourceLink[] => {
  if (!lessonNode) return [];
  const results: ResourceLink[] = [];
  const seenUrls = new Set<string>();

  const pushIfEcosystem = (id: string, title: string, url?: string) => {
    const cleanUrl = (url || '').trim();
    if (!cleanUrl || seenUrls.has(cleanUrl)) return;
    if (isEcosystemAppUrl(cleanUrl, apps)) {
      seenUrls.add(cleanUrl);
      results.push({ id, title: title.trim() || 'Làm đề trên Giáo Án Số', url: cleanUrl });
    }
  };

  if (Array.isArray(lessonNode.lessonResources)) {
    lessonNode.lessonResources.forEach((r, idx) => {
      pushIfEcosystem(r.id || `res_${idx}`, r.title || 'Đề luyện tập Giáo Án Số', r.url);
    });
  }

  // Nếu link chính của bài học cũng là link đề thi Giáo Án Số (?code=... hoặc ?exam=...)
  if (lessonNode.url && extractExternalExamIdFromUrl(lessonNode.url)) {
    pushIfEcosystem(`main_${lessonNode.id}`, lessonNode.title || 'Đề luyện tập Giáo Án Số', lessonNode.url);
  }

  return results;
};

export const evaluateStudentExamTaskStatus = (
  lessonId: string,
  examUrl: string | undefined,
  student: any,
  externalExamRecords: ExternalExamRecord[],
  requireExam: boolean
) => {
  const targetExamId = extractExternalExamIdFromUrl(examUrl);
  const sId = student?.id ? String(student.id) : '';
  const sCode = (student?.name || '').trim().toLowerCase();

  const matching = (externalExamRecords || [])
    .filter((r) => {
      const matchStudent =
        (sId && r.studentId && r.studentId === sId) ||
        (sCode && r.studentCode && r.studentCode.trim().toLowerCase() === sCode);
      if (!matchStudent) return false;
      if (targetExamId) {
        return r.examId === targetExamId || (r.lessonId === lessonId && Boolean(examUrl) && r.examUrl === examUrl);
      }
      return r.lessonId === lessonId;
    })
    .sort((a, b) => new Date(b.submittedAt || 0).getTime() - new Date(a.submittedAt || 0).getTime());

  const attemptCount = matching.length;
  const bestScore = attemptCount > 0 ? Math.max(...matching.map((m) => m.score)) : 0;
  const latestRecord = matching[0] || null;
  const latestScore = latestRecord ? latestRecord.score : 0;
  const examCompleted = requireExam ? attemptCount > 0 : true;

  let statusLabel = 'Không bắt buộc';
  if (attemptCount > 0) {
    statusLabel = `Đã làm (${bestScore.toFixed(1)}/10)`;
  } else if (requireExam) {
    statusLabel = 'Chưa làm bài';
  }

  return {
    examRequired: Boolean(requireExam),
    examId: targetExamId,
    attemptCount,
    bestScore: Math.round(bestScore * 100) / 100,
    latestScore: Math.round(latestScore * 100) / 100,
    latestRecord,
    examCompleted,
    statusLabel,
  };
};

export const DEFAULT_ECOSYSTEM_APPS: EcosystemApp[] = [
  {
    id: 'eduquiz-vn',
    name: 'EduQuiz VN',
    url: 'https://eduquizvn.vercel.app/',
    description: 'Ứng dụng luyện tập & kiểm tra liên kết chung tài khoản học sinh',
    enabled: true,
  },
  {
    id: 'giao-an-so',
    name: 'Giáo Án Số',
    url: 'https://giaoanso.vercel.app/',
    description: 'Ứng dụng bài giảng & giáo án số liên kết chung tài khoản học sinh',
    enabled: true,
  },
];

export const getEffectiveEcosystemApps = (apps?: EcosystemApp[]): EcosystemApp[] => {
  if (Array.isArray(apps) && apps.length > 0) {
    return apps;
  }
  return DEFAULT_ECOSYSTEM_APPS;
};

export const isSafeHttpUrl = (rawUrl?: string | null): boolean => {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
};

export const isEcosystemAppUrl = (url?: string, apps?: EcosystemApp[]): boolean => {
  if (!isSafeHttpUrl(url)) return false;
  try {
    const targetHost = new URL(url!.trim()).hostname.toLowerCase();
    const list = getEffectiveEcosystemApps(apps).filter(app => app.enabled && isSafeHttpUrl(app.url));
    return list.some(app => {
      try {
        const appHost = new URL(app.url.trim()).hostname.toLowerCase();
        return targetHost === appHost || targetHost.endsWith(`.${appHost}`);
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
};

export const buildSsoTargetUrl = (targetUrl: string, token: string): string => {
  if (!isSafeHttpUrl(targetUrl) || !token) return targetUrl;
  try {
    const parsed = new URL(targetUrl.trim());
    parsed.searchParams.set('sso_token', token);
    return parsed.toString();
  } catch {
    return targetUrl;
  }
};

export const requestStudentSsoUrl = async (
  targetUrl: string,
  student: Student | null | undefined,
  apps?: EcosystemApp[],
  lessonContext?: { lessonId?: string; lessonTitle?: string }
): Promise<string> => {
  if (!targetUrl || !student || student.is_guest || !student.id) {
    return targetUrl;
  }
  if (!isEcosystemAppUrl(targetUrl, apps)) {
    return targetUrl;
  }
  try {
    const res = await fetch('/api/sso/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        studentId: student.id,
        targetApp: targetUrl,
        ...(lessonContext?.lessonId ? { lessonId: lessonContext.lessonId } : {}),
        ...(lessonContext?.lessonTitle ? { lessonTitle: lessonContext.lessonTitle } : {}),
      }),
    });
    if (!res.ok) return targetUrl;
    const json = await res.json();
    if (json?.token && typeof json.token === 'string') {
      return buildSsoTargetUrl(targetUrl, json.token);
    }
    return targetUrl;
  } catch {
    return targetUrl;
  }
};

let cachedForumNodeCol: 'nodeId' | 'node_id' | null = null;

const escapeLikePattern = (val: string): string => val.replace(/[%_\\]/g, '\\$&');

const dedupeRowsById = (rows: any[]): any[] => {
  const map = new Map<string, any>();
  rows.forEach((r, idx) => {
    if (r && r.id !== undefined && r.id !== null) {
      map.set(String(r.id), r);
    } else if (r) {
      map.set(`__idx_${idx}_${JSON.stringify(r)}`, r);
    }
  });
  return Array.from(map.values());
};

const escapeQuotedLike = (val: string): string =>
  escapeLikePattern(val).replace(/"/g, '\\"');

/**
 * Tự động phân trang theo từng cụm 1000 dòng để vượt qua giới hạn mặc định 1000 rows của Supabase PostgREST.
 */
export const fetchAllPaginated = async <T = any>(
  buildQuery: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: any }>,
  pageSize = 1000
): Promise<{ data: T[] | null; error: any }> => {
  const allRows: T[] = [];
  let from = 0;

  while (true) {
    const to = from + pageSize - 1;
    const { data, error } = await buildQuery(from, to);
    if (error) {
      return allRows.length > 0 ? { data: dedupeRowsById(allRows), error: null } : { data: null, error };
    }
    const batch = data || [];
    allRows.push(...batch);
    if (batch.length < pageSize) {
      return { data: dedupeRowsById(allRows), error: null };
    }
    from += pageSize;
  }
};

/**
 * Tải đầy đủ study_logs (không bị cắt ở mốc 1000 dòng của Supabase).
 */
export const fetchStudyLogsPaginated = async (
  supabaseClient: any,
  filter?: { studentIds?: string[]; studentId?: string; nodeId?: string }
): Promise<{ data: any[] | null; error: any }> => {
  const columns = 'id, student_id, node_id, type, duration';

  if (filter?.studentIds) {
    const ids = Array.from(new Set(filter.studentIds.filter(Boolean)));
    if (ids.length === 0) return { data: [], error: null };

    const chunks: string[][] = [];
    for (let i = 0; i < ids.length; i += 200) {
      chunks.push(ids.slice(i, i + 200));
    }

    const chunkResults = await Promise.all(
      chunks.map((chunk) =>
        fetchAllPaginated((from, to) =>
          supabaseClient
            .from('study_logs')
            .select(columns)
            .in('student_id', chunk)
            .order('id', { ascending: true })
            .range(from, to)
        )
      )
    );

    const firstError = chunkResults.find((r) => r.error)?.error || null;
    const merged = dedupeRowsById(chunkResults.flatMap((r) => r.data || []));
    return { data: merged, error: merged.length > 0 ? null : firstError };
  }

  return await fetchAllPaginated((from, to) => {
    let q = supabaseClient.from('study_logs').select(columns);
    if (filter?.studentId) q = q.eq('student_id', filter.studentId);
    if (filter?.nodeId) q = q.eq('node_id', filter.nodeId);
    return q.order('id', { ascending: true }).range(from, to);
  });
};

export const fetchForumCommentsByNode = async (
  supabaseClient: any,
  nodeId: string
): Promise<{ data: any[] | null; error: any }> => {
  const firstCol: 'nodeId' | 'node_id' = cachedForumNodeCol || 'nodeId';
  const secondCol: 'nodeId' | 'node_id' = firstCol === 'nodeId' ? 'node_id' : 'nodeId';

  const res1 = await fetchAllPaginated((from, to) =>
    supabaseClient.from('forum_comments').select('*').eq(firstCol, nodeId).order('id', { ascending: true }).range(from, to)
  );
  if (!res1.error) {
    cachedForumNodeCol = firstCol;
    return res1;
  }

  const res2 = await fetchAllPaginated((from, to) =>
    supabaseClient.from('forum_comments').select('*').eq(secondCol, nodeId).order('id', { ascending: true }).range(from, to)
  );
  if (!res2.error) {
    cachedForumNodeCol = secondCol;
    return res2;
  }

  return res1;
};

export const fetchForumCommentsByPrefix = async (
  supabaseClient: any,
  prefix: string,
  extraOrGradeFilter?: { gradeId?: number | null }
): Promise<{ data: any[] | null; error: any }> => {
  const escaped = escapeLikePattern(prefix);
  const pattern = `${escaped}%`;
  const firstCol: 'nodeId' | 'node_id' = cachedForumNodeCol || 'nodeId';
  const secondCol: 'nodeId' | 'node_id' = firstCol === 'nodeId' ? 'node_id' : 'nodeId';

  const runQuery = async (col: 'nodeId' | 'node_id', withGrade: boolean) => {
    return await fetchAllPaginated((from, to) => {
      let q = supabaseClient.from('forum_comments').select('*').like(col, pattern);
      if (withGrade && extraOrGradeFilter?.gradeId) {
        q = q.or(`grade_id.eq.${extraOrGradeFilter.gradeId},grade_id.is.null`);
      }
      return q.order('id', { ascending: true }).range(from, to);
    });
  };

  let res = await runQuery(firstCol, Boolean(extraOrGradeFilter?.gradeId));
  if (!res.error) {
    cachedForumNodeCol = firstCol;
    return res;
  }

  res = await runQuery(secondCol, Boolean(extraOrGradeFilter?.gradeId));
  if (!res.error) {
    cachedForumNodeCol = secondCol;
    return res;
  }

  // Fallback without grade_id filter in case schema lacks grade_id
  if (extraOrGradeFilter?.gradeId) {
    const noGrade1 = await runQuery(firstCol, false);
    if (!noGrade1.error) {
      cachedForumNodeCol = firstCol;
      return noGrade1;
    }
    const noGrade2 = await runQuery(secondCol, false);
    if (!noGrade2.error) {
      cachedForumNodeCol = secondCol;
      return noGrade2;
    }
  }

  return res;
};

export const fetchForumCommentsByPrefixes = async (
  supabaseClient: any,
  prefixes: string[],
  selectedGrade?: number | null
): Promise<{ data: any[] | null; error: any }> => {
  const firstCol: 'nodeId' | 'node_id' = cachedForumNodeCol || 'nodeId';
  const secondCol: 'nodeId' | 'node_id' = firstCol === 'nodeId' ? 'node_id' : 'nodeId';

  const buildOr = (col: 'nodeId' | 'node_id') =>
    prefixes.map((p) => `${col}.like.${escapeLikePattern(p)}%`).join(',');

  const runQuery = async (col: 'nodeId' | 'node_id', withGrade: boolean) => {
    return await fetchAllPaginated((from, to) => {
      let q = supabaseClient.from('forum_comments').select('*').or(buildOr(col));
      if (withGrade && selectedGrade) {
        q = q.or(`grade_id.eq.${selectedGrade},grade_id.is.null`);
      }
      return q.order('id', { ascending: true }).range(from, to);
    });
  };

  let res = await runQuery(firstCol, true);
  if (!res.error) {
    cachedForumNodeCol = firstCol;
    return res;
  }

  res = await runQuery(secondCol, true);
  if (!res.error) {
    cachedForumNodeCol = secondCol;
    return res;
  }

  if (selectedGrade) {
    const resNoGrade1 = await runQuery(firstCol, false);
    if (!resNoGrade1.error) {
      cachedForumNodeCol = firstCol;
      return resNoGrade1;
    }
    const resNoGrade2 = await runQuery(secondCol, false);
    if (!resNoGrade2.error) {
      cachedForumNodeCol = secondCol;
      return resNoGrade2;
    }
  }

  return res;
};

export const fetchQuizPracticeCommentsForStudent = async (
  supabaseClient: any,
  student: { id?: string | number; name?: string } | null | undefined,
  gradeId?: number | null
): Promise<{ data: any[] | null; error: any }> => {
  const sId = student?.id ? String(student.id).trim() : '';
  const sCode = (student?.name || '').trim();
  const pattern = `${escapeLikePattern('quiz_practice_')}%`;
  const firstCol: 'nodeId' | 'node_id' = cachedForumNodeCol || 'nodeId';
  const secondCol: 'nodeId' | 'node_id' = firstCol === 'nodeId' ? 'node_id' : 'nodeId';

  const contentClauses: string[] = [];
  if (sId) contentClauses.push(`content.ilike."%${escapeLikePattern(sId)}%"`);
  if (sCode) contentClauses.push(`content.ilike."%${escapeLikePattern(sCode)}%"`);

  if (contentClauses.length > 0) {
    const contentOr = contentClauses.join(',');
    const runFiltered = async (col: 'nodeId' | 'node_id', withGrade: boolean) => {
      return await fetchAllPaginated((from, to) => {
        let q = supabaseClient
          .from('forum_comments')
          .select('*')
          .like(col, pattern)
          .or(contentOr);
        if (withGrade && gradeId) {
          q = q.or(`grade_id.eq.${gradeId},grade_id.is.null`);
        }
        return q.order('id', { ascending: true }).range(from, to);
      });
    };

    const r1 = await runFiltered(firstCol, Boolean(gradeId));
    if (!r1.error) {
      cachedForumNodeCol = firstCol;
      return r1;
    }
    const r2 = await runFiltered(secondCol, Boolean(gradeId));
    if (!r2.error) {
      cachedForumNodeCol = secondCol;
      return r2;
    }
    if (gradeId) {
      const r1NoGrade = await runFiltered(firstCol, false);
      if (!r1NoGrade.error) {
        cachedForumNodeCol = firstCol;
        return r1NoGrade;
      }
      const r2NoGrade = await runFiltered(secondCol, false);
      if (!r2NoGrade.error) {
        cachedForumNodeCol = secondCol;
        return r2NoGrade;
      }
    }
  }

  return await fetchForumCommentsByPrefix(supabaseClient, 'quiz_practice_', { gradeId });
};

export const fetchExternalExamCommentsForStudent = async (
  supabaseClient: any,
  student: { id?: string | number; name?: string } | null | undefined,
  gradeId?: number | null
): Promise<{ data: any[] | null; error: any }> => {
  const sId = student?.id ? String(student.id).trim() : '';
  const sCode = (student?.name || '').trim();
  const pattern = `${escapeLikePattern('external_exam_')}%`;
  const firstCol: 'nodeId' | 'node_id' = cachedForumNodeCol || 'nodeId';
  const secondCol: 'nodeId' | 'node_id' = firstCol === 'nodeId' ? 'node_id' : 'nodeId';

  const contentClauses: string[] = [];
  if (sId) contentClauses.push(`content.ilike."%${escapeLikePattern(sId)}%"`);
  if (sCode) contentClauses.push(`content.ilike."%${escapeLikePattern(sCode)}%"`);

  if (contentClauses.length > 0) {
    const contentOr = contentClauses.join(',');
    const runFiltered = async (col: 'nodeId' | 'node_id', withGrade: boolean) => {
      return await fetchAllPaginated((from, to) => {
        let q = supabaseClient
          .from('forum_comments')
          .select('*')
          .like(col, pattern)
          .or(contentOr);
        if (withGrade && gradeId) {
          q = q.or(`grade_id.eq.${gradeId},grade_id.is.null`);
        }
        return q.order('id', { ascending: true }).range(from, to);
      });
    };

    const r1 = await runFiltered(firstCol, Boolean(gradeId));
    if (!r1.error) {
      cachedForumNodeCol = firstCol;
      return r1;
    }
    const r2 = await runFiltered(secondCol, Boolean(gradeId));
    if (!r2.error) {
      cachedForumNodeCol = secondCol;
      return r2;
    }
    if (gradeId) {
      const r1NoGrade = await runFiltered(firstCol, false);
      if (!r1NoGrade.error) {
        cachedForumNodeCol = firstCol;
        return r1NoGrade;
      }
      const r2NoGrade = await runFiltered(secondCol, false);
      if (!r2NoGrade.error) {
        cachedForumNodeCol = secondCol;
        return r2NoGrade;
      }
    }
  }

  return await fetchForumCommentsByPrefix(supabaseClient, 'external_exam_', { gradeId });
};

/**
 * Dành cho chế độ Học sinh / Khách khi mở BTVN của 1 bài học cụ thể:
 * Chỉ tải câu hỏi của giáo viên, bài làm của chính học sinh đó, bài công khai mẫu, và phản hồi thuộc các bài đó.
 */
export const fetchHomeworkForLessonStudent = async (
  supabaseClient: any,
  homeworkNodeId: string,
  student: { id?: string | number; name?: string; is_guest?: boolean } | null | undefined,
  gradeId?: number | null
): Promise<{ data: any[] | null; error: any }> => {
  const firstCol: 'nodeId' | 'node_id' = cachedForumNodeCol || 'nodeId';
  const secondCol: 'nodeId' | 'node_id' = firstCol === 'nodeId' ? 'node_id' : 'nodeId';
  const studentTag = !student?.is_guest && student?.name ? `[${student.name.trim()}]` : '';
  const ansPattern = `${escapeLikePattern(homeworkNodeId)}\\_ans\\_%`;

  const runForCol = async (col: 'nodeId' | 'node_id', withGrade: boolean) => {
    const applyGrade = (q: any) =>
      withGrade && gradeId ? q.or(`grade_id.eq.${gradeId},grade_id.is.null`) : q;

    // 1. Câu hỏi gốc của giáo viên (và bài nộp cũ cùng nodeId nếu thuộc về student hoặc public)
    const rootOrParts = ['author.is.null', 'author.not.like."%[%"', 'content.ilike."%<!--public:true-->%"'];
    if (studentTag) {
      rootOrParts.push(`author.ilike."%${escapeQuotedLike(studentTag)}%"`);
    }
    const rootRes = await fetchAllPaginated((from, to) =>
      applyGrade(
        supabaseClient
          .from('forum_comments')
          .select('*')
          .eq(col, homeworkNodeId)
          .or(rootOrParts.join(','))
      )
        .order('id', { ascending: true })
        .range(from, to)
    );
    if (rootRes.error) return { data: null, error: rootRes.error };

    // 2. Các bài nộp (_ans_) chỉ của chính HS này hoặc được đặt công khai (<!--public:true-->)
    const ansOrParts = ['content.ilike."%<!--public:true-->%"'];
    if (studentTag) {
      ansOrParts.push(`author.ilike."%${escapeQuotedLike(studentTag)}%"`);
    }
    const ansRes = await fetchAllPaginated((from, to) =>
      applyGrade(
        supabaseClient
          .from('forum_comments')
          .select('*')
          .like(col, ansPattern)
          .or(ansOrParts.join(','))
      )
        .order('id', { ascending: true })
        .range(from, to)
    );
    if (ansRes.error) return { data: null, error: ansRes.error };

    const combined = dedupeRowsById([...(rootRes.data || []), ...(ansRes.data || [])]);

    // 3. Chỉ tải _feedback_ của những bài làm vừa lấy ở bước 1-2
    const answerRows = combined.filter((item: any) => {
      const nid = item.nodeId || item.node_id || '';
      return nid.startsWith(`${homeworkNodeId}_ans_`) || (nid === homeworkNodeId && (item.author || '').includes('['));
    });
    const feedbackNodeIds = Array.from(
      new Set(answerRows.map((a: any) => `${homeworkNodeId}_feedback_${a.id}`).filter(Boolean))
    );

    if (feedbackNodeIds.length > 0) {
      const fbRes = await fetchAllPaginated((from, to) =>
        supabaseClient
          .from('forum_comments')
          .select('*')
          .in(col, feedbackNodeIds)
          .order('id', { ascending: true })
          .range(from, to)
      );
      if (!fbRes.error && fbRes.data) {
        return { data: dedupeRowsById([...combined, ...fbRes.data]), error: null };
      }
    }

    return { data: combined, error: null };
  };

  let res = await runForCol(firstCol, Boolean(gradeId));
  if (!res.error) {
    cachedForumNodeCol = firstCol;
    return res;
  }

  res = await runForCol(secondCol, Boolean(gradeId));
  if (!res.error) {
    cachedForumNodeCol = secondCol;
    return res;
  }

  if (gradeId) {
    res = await runForCol(firstCol, false);
    if (!res.error) {
      cachedForumNodeCol = firstCol;
      return res;
    }
    res = await runForCol(secondCol, false);
    if (!res.error) {
      cachedForumNodeCol = secondCol;
      return res;
    }
  }

  return await fetchForumCommentsByPrefix(supabaseClient, homeworkNodeId, { gradeId });
};

/**
 * Dành cho chế độ Học sinh khi mở TaskPanel của 1 bài học cụ thể:
 * Chỉ tải đề bài của giáo viên và bài nộp BTVN của chính học sinh đó (không tải bài của HS khác hay feedback).
 */
export const fetchTaskHomeworkForStudent = async (
  supabaseClient: any,
  homeworkNodeId: string,
  student: { id?: string | number; name?: string; is_guest?: boolean } | null | undefined
): Promise<{ data: any[] | null; error: any }> => {
  const firstCol: 'nodeId' | 'node_id' = cachedForumNodeCol || 'nodeId';
  const secondCol: 'nodeId' | 'node_id' = firstCol === 'nodeId' ? 'node_id' : 'nodeId';
  const studentTag = !student?.is_guest && student?.name ? `[${student.name.trim()}]` : '';
  const ansPattern = `${escapeLikePattern(homeworkNodeId)}\\_ans\\_%`;

  const runForCol = async (col: 'nodeId' | 'node_id') => {
    const rootOrParts = ['author.is.null', 'author.not.like."%[%"'];
    if (studentTag) {
      rootOrParts.push(`author.ilike."%${escapeQuotedLike(studentTag)}%"`);
    }
    const rootRes = await fetchAllPaginated((from, to) =>
      supabaseClient
        .from('forum_comments')
        .select('*')
        .eq(col, homeworkNodeId)
        .or(rootOrParts.join(','))
        .order('id', { ascending: true })
        .range(from, to)
    );
    if (rootRes.error) return { data: null, error: rootRes.error };

    if (!studentTag) {
      return { data: rootRes.data || [], error: null };
    }

    const ansRes = await fetchAllPaginated((from, to) =>
      supabaseClient
        .from('forum_comments')
        .select('*')
        .like(col, ansPattern)
        .ilike('author', `%${escapeLikePattern(studentTag)}%`)
        .order('id', { ascending: true })
        .range(from, to)
    );
    if (ansRes.error) return { data: null, error: ansRes.error };

    return {
      data: dedupeRowsById([...(rootRes.data || []), ...(ansRes.data || [])]),
      error: null,
    };
  };

  let res = await runForCol(firstCol);
  if (!res.error) {
    cachedForumNodeCol = firstCol;
    return res;
  }

  res = await runForCol(secondCol);
  if (!res.error) {
    cachedForumNodeCol = secondCol;
    return res;
  }

  return await fetchForumCommentsByPrefix(supabaseClient, homeworkNodeId);
};

/**
 * Dành cho Không gian học tập cá nhân (StudentSpaceModal) của đối tượng học sinh X:
 * Chỉ tải đề BTVN của giáo viên + bài nộp của chính X + nhận xét dành riêng cho bài của X + lịch sử luyện Quiz của chính X.
 */
export const fetchStudentSpaceComments = async (
  supabaseClient: any,
  student: { id?: string | number; name?: string; is_guest?: boolean } | null | undefined,
  selectedGrade?: number | null
): Promise<{ data: any[] | null; error: any }> => {
  if (!student || student.is_guest) return { data: [], error: null };

  const firstCol: 'nodeId' | 'node_id' = cachedForumNodeCol || 'nodeId';
  const secondCol: 'nodeId' | 'node_id' = firstCol === 'nodeId' ? 'node_id' : 'nodeId';
  const studentTag = student?.name ? `[${student.name.trim()}]` : '';

  const runForCol = async (col: 'nodeId' | 'node_id', withGrade: boolean) => {
    const applyGrade = (q: any) =>
      withGrade && selectedGrade ? q.or(`grade_id.eq.${selectedGrade},grade_id.is.null`) : q;

    // 1. Câu hỏi BTVN của giáo viên trong khối
    const questionsPromise = fetchAllPaginated((from, to) =>
      applyGrade(
        supabaseClient
          .from('forum_comments')
          .select('*')
          .like(col, 'homework\\_%')
          .not(col, 'like', '%\\_ans\\_%')
          .not(col, 'like', '%\\_feedback\\_%')
          .or('author.is.null,author.not.like."%[%"')
      )
        .order('id', { ascending: true })
        .range(from, to)
    );

    // 2. Bài nộp BTVN của chính học sinh này
    const answersPromise = studentTag
      ? fetchAllPaginated((from, to) =>
          applyGrade(
            supabaseClient
              .from('forum_comments')
              .select('*')
              .like(col, 'homework\\_%\\_ans\\_%')
              .ilike('author', `%${escapeLikePattern(studentTag)}%`)
          )
            .order('id', { ascending: true })
            .range(from, to)
        )
      : Promise.resolve({ data: [], error: null });

    // 3. Kết quả luyện Quiz & Đề ôn tập ngoài của chính học sinh này
    const quizPromise = fetchQuizPracticeCommentsForStudent(supabaseClient, student, selectedGrade);
    const externalExamPromise = fetchExternalExamCommentsForStudent(supabaseClient, student, selectedGrade);

    const [qRes, aRes, quizRes, extExamRes] = await Promise.all([
      questionsPromise,
      answersPromise,
      quizPromise,
      externalExamPromise,
    ]);
    if (qRes.error) return { data: null, error: qRes.error };
    if (aRes.error) return { data: null, error: aRes.error };

    const myAnswers = aRes.data || [];
    const feedbackNodeIds = Array.from(
      new Set(
        myAnswers
          .map((a: any) => {
            const nid = a.nodeId || a.node_id || '';
            const baseHw = nid.split('_ans_')[0];
            return baseHw && a.id ? `${baseHw}_feedback_${a.id}` : '';
          })
          .filter(Boolean)
      )
    );

    let feedbackRows: any[] = [];
    if (feedbackNodeIds.length > 0) {
      const fbRes = await fetchAllPaginated((from, to) =>
        supabaseClient
          .from('forum_comments')
          .select('*')
          .in(col, feedbackNodeIds)
          .order('id', { ascending: true })
          .range(from, to)
      );
      if (!fbRes.error && fbRes.data) {
        feedbackRows = fbRes.data;
      }
    }

    return {
      data: dedupeRowsById([
        ...(qRes.data || []),
        ...myAnswers,
        ...feedbackRows,
        ...(quizRes.data || []),
        ...(extExamRes.data || []),
      ]),
      error: null,
    };
  };

  let res = await runForCol(firstCol, Boolean(selectedGrade));
  if (!res.error) {
    cachedForumNodeCol = firstCol;
    return res;
  }

  res = await runForCol(secondCol, Boolean(selectedGrade));
  if (!res.error) {
    cachedForumNodeCol = secondCol;
    return res;
  }

  if (selectedGrade) {
    res = await runForCol(firstCol, false);
    if (!res.error) {
      cachedForumNodeCol = firstCol;
      return res;
    }
    res = await runForCol(secondCol, false);
    if (!res.error) {
      cachedForumNodeCol = secondCol;
      return res;
    }
  }

  return await fetchForumCommentsByPrefixes(supabaseClient, ['homework_', 'quiz_practice_', 'external_exam_'], selectedGrade);
};

