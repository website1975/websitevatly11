import crypto from 'node:crypto';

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

const toBase64Url = (input: Buffer | string): string =>
  Buffer.from(input).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');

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
    res.status(400).json({ ok: false, error: 'Invalid JSON body' });
    return;
  }

  if (!verifyTeacherPassword(body?.teacherPassword)) {
    res.status(401).json({ ok: false, error: 'Mật khẩu giáo viên không chính xác.' });
    return;
  }

  const rawMinutes = Number(body?.ttlMinutes);
  const ttlSeconds =
    Number.isFinite(rawMinutes) && rawMinutes >= 5 && rawMinutes <= 1440
      ? Math.round(rawMinutes * 60)
      : 7200;

  const now = Math.floor(Date.now() / 1000);
  const payload = {
    purpose: 'admin_backfill',
    iat: now,
    exp: now + ttlSeconds,
  };
  const encodedPayload = toBase64Url(JSON.stringify(payload));
  const sig = crypto.createHmac('sha256', getSsoSecret()).update(encodedPayload).digest();

  res.status(200).json({
    ok: true,
    backfillToken: `${encodedPayload}.${toBase64Url(sig)}`,
    expiresAt: new Date((now + ttlSeconds) * 1000).toISOString(),
  });
}
