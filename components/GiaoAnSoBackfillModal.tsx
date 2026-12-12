import React, { useMemo, useRef, useState } from 'react';
import {
  X,
  RefreshCw,
  Upload,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  ShieldCheck,
  Database,
  Loader2,
  FileJson,
  Sparkles,
  AlertTriangle,
} from 'lucide-react';

interface BackfillSummary {
  ok: boolean;
  dryRun: boolean;
  totalReceived: number;
  matched: number;
  inserted: number;
  alreadySynced: number;
  unmatched: number;
  ambiguous: number;
  invalid: number;
  sampleUnmatched?: Array<{ studentName: string; studentClass: string; examTitle: string }>;
  sampleAmbiguous?: Array<{ studentName: string; studentClass: string; examTitle: string }>;
}

interface GiaoAnSoBackfillModalProps {
  onClose: () => void;
  onSynced: () => void;
}

const DEFAULT_PROD_PORTAL = 'https://hocvatly-thpt.vercel.app';

const GiaoAnSoBackfillModal: React.FC<GiaoAnSoBackfillModalProps> = ({ onClose, onSynced }) => {
  const [activeTab, setActiveTab] = useState<'giaoanso_sync' | 'json_import'>('giaoanso_sync');
  const [teacherPassword, setTeacherPassword] = useState('');
  const [backfillToken, setBackfillToken] = useState('');
  const [tokenExpiresAt, setTokenExpiresAt] = useState('');
  const [issuingToken, setIssuingToken] = useState(false);
  const [authError, setAuthError] = useState('');

  const isPreviewHost = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const host = window.location.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.includes('.run.app')
    );
  }, []);

  const [targetPortalUrl, setTargetPortalUrl] = useState(() => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      const host = window.location.hostname.toLowerCase();
      if (host !== 'localhost' && host !== '127.0.0.1' && !host.includes('.run.app')) {
        return window.location.origin.replace(/\/+$/, '');
      }
    }
    return DEFAULT_PROD_PORTAL;
  });

  const [jsonText, setJsonText] = useState('');
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState('');
  const [summary, setSummary] = useState<BackfillSummary | null>(null);

  const [copiedToken, setCopiedToken] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState(false);
  const [copiedExportSnippet, setCopiedExportSnippet] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const cleanTargetPortalUrl = useMemo(
    () => (targetPortalUrl || DEFAULT_PROD_PORTAL).trim().replace(/\/+$/, ''),
    [targetPortalUrl]
  );

  const giaoAnSoSnippet = useMemo(() => {
    const tokenPlaceholder = backfillToken || '<DÁN_MÃ_PHIÊN_ĐỒNG_BỘ_VÀO_ĐÂY>';
    return `// Gắn hàm này vào nút bấm trong trang Admin của Giáo Án Số
// Đảm bảo file Admin đã import: collection, getDocs from "firebase/firestore" (hoặc "@/lib/firebase") và db
const syncAllOldResultsToPortal = async () => {
  const PORTAL_API = "${cleanTargetPortalUrl}";
  const BACKFILL_TOKEN = "${tokenPlaceholder}";
  try {
    const [resSnap, accSnap, examSnap] = await Promise.all([
      getDocs(collection(db, "results")),
      getDocs(collection(db, "studentAccounts")),
      getDocs(collection(db, "exams")),
    ]);

    if (resSnap.empty) {
      window.alert("Không tìm thấy bài làm nào trong bộ sưu tập results trên Giáo Án Số.");
      return;
    }

    const studentAccounts = accSnap.docs.map((d) => {
      const data = d.data() || {};
      return {
        studentId: data.studentId || "",
        fullName: data.fullName || "",
        studentClass: data.studentClass || "",
      };
    });

    const exams = examSnap.docs.map((d) => {
      const data = d.data() || {};
      return { id: data.id || d.id, title: data.title || "" };
    });

    const allResults = resSnap.docs.map((d) => {
      const data = d.data() || {};
      return {
        studentCode: data.studentCode || data.studentId || "",
        studentName: data.studentName || "",
        studentClass: data.studentClass || "",
        examId: data.examId || "",
        examTitle: data.examTitle || "",
        score: Number(data.score) || 0,
        totalQuestions: Number(data.totalQuestions) || 0,
        correctAnswers: Number(data.correctAnswers) || 0,
        durationSeconds: Number(data.durationSeconds) || 0,
        submittedAt: data.submittedAt || "",
      };
    });

    const CHUNK = 400;
    let totalMatched = 0;
    let totalInserted = 0;
    let totalAlready = 0;
    let totalUnmatched = 0;
    let totalAmbiguous = 0;

    for (let i = 0; i < allResults.length; i += CHUNK) {
      const resp = await fetch(\`\${PORTAL_API}/api/sso/backfill-results\`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: \`Bearer \${BACKFILL_TOKEN}\`,
        },
        body: JSON.stringify({
          results: allResults.slice(i, i + CHUNK),
          studentAccounts: i === 0 ? studentAccounts : [],
          exams: i === 0 ? exams : [],
          sourceApp: "Giáo Án Số",
        }),
      });

      const rawText = await resp.text();
      let json = null;
      try {
        json = JSON.parse(rawText);
      } catch {
        throw new Error(\`Máy chủ \${PORTAL_API} trả về mã \${resp.status} (có thể Web Học Tập chưa deploy bản mới lên Vercel).\`);
      }
      if (!resp.ok || !json?.ok) {
        throw new Error(json?.error || \`Lỗi đồng bộ HTTP \${resp.status}\`);
      }

      totalMatched += json.matched || 0;
      totalInserted += json.inserted || 0;
      totalAlready += json.alreadySynced || 0;
      totalUnmatched += json.unmatched || 0;
      totalAmbiguous += json.ambiguous || 0;
    }

    window.alert(
      \`Đồng bộ hoàn tất!\\n\` +
      \`- Tổng bài đọc từ Giáo Án Số: \${allResults.length}\\n\` +
      \`- Khớp tài khoản Web Học Tập: \${totalMatched}\\n\` +
      \`- Đã thêm mới: \${totalInserted}\\n\` +
      \`- Đã có sẵn (bỏ qua trùng): \${totalAlready}\\n\` +
      \`- Chưa có tài khoản bên Web Học Tập: \${totalUnmatched}\\n\` +
      \`- Trùng họ tên cần kiểm tra: \${totalAmbiguous}\`
    );
  } catch (err) {
    console.error("Lỗi đồng bộ sang Web Học Tập:", err);
    window.alert("Lỗi đồng bộ: " + (err?.message || String(err)));
  }
};`;
  }, [cleanTargetPortalUrl, backfillToken]);

  const giaoAnSoJsonExportSnippet = useMemo(() => {
    return `// Nút phụ bên Admin Giáo Án Số: Tải file JSON kết quả (chỉ đọc Firestore 1 lần)
const exportResultsJsonForPortal = async () => {
  try {
    const [resSnap, accSnap, examSnap] = await Promise.all([
      getDocs(collection(db, "results")),
      getDocs(collection(db, "studentAccounts")),
      getDocs(collection(db, "exams")),
    ]);
    const payload = {
      studentAccounts: accSnap.docs.map((d) => {
        const data = d.data() || {};
        return { studentId: data.studentId || "", fullName: data.fullName || "", studentClass: data.studentClass || "" };
      }),
      exams: examSnap.docs.map((d) => {
        const data = d.data() || {};
        return { id: data.id || d.id, title: data.title || "" };
      }),
      results: resSnap.docs.map((d) => {
        const data = d.data() || {};
        return {
          studentCode: data.studentCode || data.studentId || "",
          studentName: data.studentName || "",
          studentClass: data.studentClass || "",
          examId: data.examId || "",
          examTitle: data.examTitle || "",
          score: Number(data.score) || 0,
          totalQuestions: Number(data.totalQuestions) || 0,
          correctAnswers: Number(data.correctAnswers) || 0,
          durationSeconds: Number(data.durationSeconds) || 0,
          submittedAt: data.submittedAt || "",
        };
      }),
    };
    const blob = new Blob([JSON.stringify(payload)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = \`giaoanso_results_\${new Date().toISOString().slice(0, 10)}.json\`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    window.alert(\`Đã xuất \${payload.results.length} kết quả ra file JSON! Hãy nạp file này vào Cách 2 bên Web Học Tập.\`);
  } catch (err) {
    window.alert("Lỗi xuất JSON: " + (err?.message || String(err)));
  }
};`;
  }, []);

  const handleIssueToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!teacherPassword.trim()) {
      setAuthError('Vui lòng nhập mật khẩu giáo viên.');
      return;
    }
    setIssuingToken(true);
    setAuthError('');
    try {
      const res = await fetch('/api/sso/backfill-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teacherPassword: teacherPassword.trim(), ttlMinutes: 120 }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok || !json?.backfillToken) {
        setAuthError(json?.error || 'Không thể tạo phiên đồng bộ.');
        return;
      }
      setBackfillToken(json.backfillToken);
      setTokenExpiresAt(json.expiresAt || '');
    } catch (err: any) {
      setAuthError(err?.message || 'Lỗi kết nối máy chủ.');
    } finally {
      setIssuingToken(false);
    }
  };

  const handleCopy = async (text: string, type: 'token' | 'snippet' | 'export') => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === 'token') {
        setCopiedToken(true);
        setTimeout(() => setCopiedToken(false), 2000);
      } else if (type === 'snippet') {
        setCopiedSnippet(true);
        setTimeout(() => setCopiedSnippet(false), 2000);
      } else {
        setCopiedExportSnippet(true);
        setTimeout(() => setCopiedExportSnippet(false), 2000);
      }
    } catch {}
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const content = typeof ev.target?.result === 'string' ? ev.target.result : '';
      setJsonText(content);
      setRunError('');
      setSummary(null);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const parseInputJsonPayload = (): {
    results: any[];
    studentAccounts?: any[];
    exams?: any[];
  } | null => {
    if (!jsonText.trim()) {
      setRunError('Vui lòng chọn file JSON hoặc dán dữ liệu JSON kết quả từ Giáo Án Số.');
      return null;
    }
    try {
      const parsed = JSON.parse(jsonText);
      if (Array.isArray(parsed)) {
        return { results: parsed };
      }
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.results)) {
        return {
          results: parsed.results,
          studentAccounts: Array.isArray(parsed.studentAccounts) ? parsed.studentAccounts : undefined,
          exams: Array.isArray(parsed.exams) ? parsed.exams : undefined,
        };
      }
      setRunError('Định dạng JSON phải là mảng [...] hoặc object có trường { results: [...] }.');
      return null;
    } catch {
      setRunError('Nội dung không phải JSON hợp lệ.');
      return null;
    }
  };

  const handleRunJsonBackfill = async (dryRun: boolean) => {
    setRunError('');
    const payload = parseInputJsonPayload();
    if (!payload) return;

    if (!backfillToken && !teacherPassword.trim()) {
      setRunError('Vui lòng xác thực mật khẩu giáo viên ở Bước 1 trước khi quét.');
      return;
    }

    setRunning(true);
    try {
      const CHUNK = 500;
      const aggregate: BackfillSummary = {
        ok: true,
        dryRun,
        totalReceived: 0,
        matched: 0,
        inserted: 0,
        alreadySynced: 0,
        unmatched: 0,
        ambiguous: 0,
        invalid: 0,
        sampleUnmatched: [],
        sampleAmbiguous: [],
      };

      for (let i = 0; i < payload.results.length; i += CHUNK) {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (backfillToken) {
          headers.Authorization = `Bearer ${backfillToken}`;
        }
        const res = await fetch('/api/sso/backfill-results', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            ...(backfillToken ? { backfillToken } : { teacherPassword: teacherPassword.trim() }),
            results: payload.results.slice(i, i + CHUNK),
            studentAccounts: i === 0 ? payload.studentAccounts : undefined,
            exams: i === 0 ? payload.exams : undefined,
            dryRun,
            sourceApp: 'Giáo Án Số',
          }),
        });
        const json = await res.json();
        if (!res.ok || !json?.ok) {
          throw new Error(json?.error || 'Không thể xử lý dữ liệu đồng bộ.');
        }

        aggregate.totalReceived += json.totalReceived || 0;
        aggregate.matched += json.matched || 0;
        aggregate.inserted += json.inserted || 0;
        aggregate.alreadySynced += json.alreadySynced || 0;
        aggregate.unmatched += json.unmatched || 0;
        aggregate.ambiguous += json.ambiguous || 0;
        aggregate.invalid += json.invalid || 0;
        if (Array.isArray(json.sampleUnmatched) && aggregate.sampleUnmatched!.length < 25) {
          aggregate.sampleUnmatched!.push(
            ...json.sampleUnmatched.slice(0, 25 - aggregate.sampleUnmatched!.length)
          );
        }
        if (Array.isArray(json.sampleAmbiguous) && aggregate.sampleAmbiguous!.length < 25) {
          aggregate.sampleAmbiguous!.push(
            ...json.sampleAmbiguous.slice(0, 25 - aggregate.sampleAmbiguous!.length)
          );
        }
      }

      setSummary(aggregate);
      if (!dryRun && aggregate.inserted > 0) {
        onSynced();
      }
    } catch (err: any) {
      setRunError(err?.message || 'Lỗi khi đồng bộ dữ liệu.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[550] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-200">
      <div className="bg-white rounded-[32px] shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden border border-slate-200">
        {/* Header */}
        <header className="px-6 py-4 bg-gradient-to-r from-sky-900 via-indigo-900 to-slate-900 text-white shrink-0 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-sky-500/30 border border-sky-300/30 rounded-2xl flex items-center justify-center">
              <Database size={20} className="text-sky-200" />
            </div>
            <div>
              <h3 className="text-base font-black uppercase tracking-tight">
                Quét & Đồng bộ KQ cũ từ Giáo Án Số
              </h3>
              <p className="text-[11px] text-sky-200/90">
                Chuyển điểm các đề cũ về Web Học Tập (Supabase) để xem thống kê miễn phí, giảm lượt đọc Firestore
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 bg-white/10 hover:bg-rose-500/30 text-white rounded-xl transition-colors"
            title="Đóng"
          >
            <X size={18} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-6 space-y-5 bg-slate-50 custom-scrollbar">
          {/* Step 1: Teacher Auth */}
          <div className="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck size={16} className="text-indigo-600" />
                <span className="text-xs font-black uppercase tracking-wider text-slate-800">
                  Bước 1: Xác thực Giáo viên (Tạo mã đồng bộ tạm thời)
                </span>
              </div>
              {backfillToken && (
                <span className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-emerald-700 flex items-center gap-1">
                  <CheckCircle2 size={13} /> Đã tạo mã phiên
                  {tokenExpiresAt ? ` (hết hạn ${new Date(tokenExpiresAt).toLocaleTimeString('vi-VN')})` : ''}
                </span>
              )}
            </div>

            <form onSubmit={handleIssueToken} className="flex flex-wrap items-center gap-2.5">
              <input
                type="password"
                value={teacherPassword}
                onChange={(e) => {
                  setTeacherPassword(e.target.value);
                  setAuthError('');
                }}
                placeholder="Nhập mật khẩu giáo viên..."
                className="flex-1 min-w-[200px] px-3.5 py-2 text-xs font-bold bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-indigo-500 focus:bg-white"
              />
              <button
                type="submit"
                disabled={issuingToken}
                className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all disabled:opacity-60 flex items-center gap-1.5"
              >
                {issuingToken ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                {backfillToken ? 'Cấp lại mã mới' : 'Xác thực & Tạo mã'}
              </button>
              {backfillToken && (
                <button
                  type="button"
                  onClick={() => handleCopy(backfillToken, 'token')}
                  className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 border border-slate-200"
                >
                  {copiedToken ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
                  {copiedToken ? 'Đã chép mã' : 'Chép mã phiên'}
                </button>
              )}
            </form>
            {authError && (
              <p className="text-xs font-semibold text-rose-600 flex items-center gap-1.5">
                <AlertCircle size={14} /> {authError}
              </p>
            )}
          </div>

          {/* Method Tabs */}
          <div className="flex bg-slate-200/70 p-1 rounded-2xl w-fit">
            <button
              type="button"
              onClick={() => setActiveTab('giaoanso_sync')}
              className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 ${
                activeTab === 'giaoanso_sync'
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <RefreshCw size={14} /> Cách 1: Nút đồng bộ trên Giáo Án Số
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('json_import')}
              className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 ${
                activeTab === 'json_import'
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileJson size={14} /> Cách 2: Nhập từ File / Dán JSON
            </button>
          </div>

          {activeTab === 'giaoanso_sync' ? (
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
              {isPreviewHost && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
                  <AlertTriangle size={17} className="text-amber-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-black">Lưu ý quan trọng khi chạy từ bản xem trước AI Studio:</p>
                    <p>
                      Giáo Án Số trên Vercel chỉ gọi được API về địa chỉ tên miền Vercel công khai (<code>{DEFAULT_PROD_PORTAL}</code>), không gọi trực tiếp được vào link xem trước <code>.run.app</code>. Nếu bạn <b>chưa đẩy bản code mới này lên Vercel</b>, bấm nút bên Giáo Án Số sẽ không kết nối được — khi đó bạn hãy dùng <b>Cách 2 (Xuất JSON bên Giáo Án Số rồi nạp thẳng tại đây)</b> để dữ liệu vào thẳng CSDL Supabase ngay lập tức!
                    </p>
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-[11px] font-black uppercase tracking-wider text-slate-600 block">
                  Địa chỉ Website Học Tập (nơi nhận dữ liệu đã deploy):
                </label>
                <input
                  type="url"
                  value={targetPortalUrl}
                  onChange={(e) => setTargetPortalUrl(e.target.value)}
                  placeholder="https://hocvatly-thpt.vercel.app"
                  className="w-full px-3.5 py-2 text-xs font-mono font-bold bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-indigo-500 focus:bg-white"
                />
              </div>

              <div className="relative">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-indigo-700">
                    Mã hàm đồng bộ (tự hiện thông báo chi tiết kết quả hoặc lỗi)
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(giaoAnSoSnippet, 'snippet')}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black flex items-center gap-1.5 shadow-xs"
                  >
                    {copiedSnippet ? <Check size={14} /> : <Copy size={14} />}
                    {copiedSnippet ? 'Đã sao chép code' : 'Sao chép đoạn code'}
                  </button>
                </div>
                <pre className="p-4 rounded-xl bg-slate-900 text-slate-100 text-[11px] leading-relaxed overflow-x-auto max-h-72 custom-scrollbar font-mono">
                  {giaoAnSoSnippet}
                </pre>
              </div>
            </div>
          ) : (
            <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
              <div className="p-3.5 rounded-xl bg-sky-50 border border-sky-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-black text-sky-900">
                    Chưa có file JSON? Dùng đoạn mã xuất file nhanh bên Admin Giáo Án Số (chỉ đọc Firestore 1 lần):
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(giaoAnSoJsonExportSnippet, 'export')}
                    className="px-3 py-1 bg-sky-600 hover:bg-sky-700 text-white rounded-lg text-[11px] font-black flex items-center gap-1"
                  >
                    {copiedExportSnippet ? <Check size={13} /> : <Copy size={13} />}
                    {copiedExportSnippet ? 'Đã chép mã xuất JSON' : 'Chép mã xuất JSON'}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-black text-slate-800">
                    Nhập dữ liệu JSON kết quả xuất từ Giáo Án Số
                  </h4>
                  <p className="text-xs text-slate-500">
                    Hỗ trợ mảng kết quả <code>[{"{ studentName, studentClass, examId, score, ... }"}]</code> hoặc object <code>{"{ results, studentAccounts, exams }"}</code>.
                  </p>
                </div>
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 border border-slate-200"
                  >
                    <Upload size={14} /> Chọn file .JSON
                  </button>
                </div>
              </div>

              <textarea
                value={jsonText}
                onChange={(e) => {
                  setJsonText(e.target.value);
                  setRunError('');
                }}
                rows={7}
                placeholder='Dán dữ liệu JSON vào đây, ví dụ: [{"studentName":"Nguyễn Văn A","studentClass":"12A1","examId":"DE01","examTitle":"Đề ôn Chương 1","score":8.5,"correctAnswers":17,"totalQuestions":20,"submittedAt":"2026-10-15T08:30:00.000Z"}]'
                className="w-full p-3.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-indigo-500 focus:bg-white"
              />

              {runError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700 flex items-center gap-2">
                  <AlertCircle size={15} className="shrink-0" />
                  <span>{runError}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={running}
                  onClick={() => handleRunJsonBackfill(true)}
                  className="px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all disabled:opacity-60 flex items-center gap-1.5"
                >
                  {running ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                  Quét thử & Xem trước
                </button>
                <button
                  type="button"
                  disabled={running}
                  onClick={() => handleRunJsonBackfill(false)}
                  className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all disabled:opacity-60 flex items-center gap-1.5"
                >
                  {running ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                  Xác nhận lưu vào Web Học Tập
                </button>
              </div>

              {summary && (
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase tracking-wider text-slate-700">
                      {summary.dryRun ? 'Kết quả quét thử (Chưa ghi vào CSDL)' : 'Đã đồng bộ xong vào Web Học Tập'}
                    </span>
                    <span className="text-xs font-bold text-slate-500">
                      Tổng bản ghi quét: {summary.totalReceived}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    <div className="p-2.5 rounded-xl bg-white border border-slate-200 text-center">
                      <p className="text-[10px] font-bold text-slate-400 uppercase">Khớp tài khoản</p>
                      <p className="text-base font-black text-indigo-700">{summary.matched}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-center">
                      <p className="text-[10px] font-bold text-emerald-700 uppercase">
                        {summary.dryRun ? 'Sẽ thêm mới' : 'Đã thêm mới'}
                      </p>
                      <p className="text-base font-black text-emerald-700">{summary.inserted}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-sky-50 border border-sky-200 text-center">
                      <p className="text-[10px] font-bold text-sky-700 uppercase">Đã có sẵn</p>
                      <p className="text-base font-black text-sky-700">{summary.alreadySynced}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-center">
                      <p className="text-[10px] font-bold text-amber-700 uppercase">Chưa có TK Web</p>
                      <p className="text-base font-black text-amber-700">{summary.unmatched}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-center">
                      <p className="text-[10px] font-bold text-rose-700 uppercase">Trùng tên / Lỗi</p>
                      <p className="text-base font-black text-rose-700">
                        {summary.ambiguous + summary.invalid}
                      </p>
                    </div>
                  </div>

                  {summary.sampleUnmatched && summary.sampleUnmatched.length > 0 && (
                    <div className="text-[11px] text-slate-600 space-y-1">
                      <p className="font-bold text-amber-700">
                        Mẫu học sinh chưa khớp tài khoản Web Học Tập (tối đa 25):
                      </p>
                      <div className="max-h-28 overflow-y-auto bg-white p-2 rounded-lg border border-slate-200 space-y-0.5">
                        {summary.sampleUnmatched.map((u, i) => (
                          <div key={i} className="truncate">
                            • <b>{u.studentName}</b> {u.studentClass ? `(${u.studentClass})` : ''} — {u.examTitle}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {summary.sampleAmbiguous && summary.sampleAmbiguous.length > 0 && (
                    <div className="text-[11px] text-slate-600 space-y-1">
                      <p className="font-bold text-rose-700">
                        Mẫu trùng họ tên giữa nhiều tài khoản (được bỏ qua để tránh nhầm lớp):
                      </p>
                      <div className="max-h-28 overflow-y-auto bg-white p-2 rounded-lg border border-slate-200 space-y-0.5">
                        {summary.sampleAmbiguous.map((u, i) => (
                          <div key={i} className="truncate">
                            • <b>{u.studentName}</b> {u.studentClass ? `(${u.studentClass})` : ''} — {u.examTitle}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default GiaoAnSoBackfillModal;
