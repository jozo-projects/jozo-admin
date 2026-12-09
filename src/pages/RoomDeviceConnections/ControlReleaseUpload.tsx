import { useCallback, useEffect, useRef, useState } from "react";
import type { AxiosProgressEvent } from "axios";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import http from "@/utils/http";

const endpoint = "/control-release/admin/upload-jobs";
const storageKey = `jozo:control-upload:${http.defaults?.baseURL ?? "default"}`;
const states = ["awaiting_file", "processing", "succeeded", "failed", "interrupted", "unknown"] as const;
type JobState = typeof states[number];
type Stage = "receiving" | "validating" | "uploading" | "verifying" | "publishing" | "completed" | "failed";
type Job = {
  uploadId: string; status: JobState; stage: Stage; progress: number | null;
  message: string; code?: string; error?: { code: string; message: string };
  release?: { versionName: string }; updatedAt: string;
};
const stages: Record<Stage, string> = {
  receiving: "Nhận APK", validating: "Kiểm tra APK và chữ ký", uploading: "Tải APK lên R2",
  verifying: "Xác minh file tải từ R2", publishing: "Lưu bản phát hành", completed: "Đã phát hành", failed: "Không phát hành được",
};
const working = (job: Job | null) => !!job && ["processing", "unknown"].includes(job.status);
function parseJob(value: unknown): Job {
  const job = value as Job;
  if (!job || typeof job.uploadId !== "string" || !states.includes(job.status) || !(job.stage in stages) ||
    !(job.progress === null || (typeof job.progress === "number" && Number.isFinite(job.progress) && job.progress >= 0 && job.progress <= 100)) ||
    typeof job.message !== "string" || typeof job.updatedAt !== "string" ||
    (job.status === "succeeded" && typeof job.release?.versionName !== "string")) throw new Error("INVALID_JOB");
  return job;
}
function savedId(): string | null { try { return localStorage.getItem(storageKey); } catch { return null; } }
function remember(id: string) { try { localStorage.setItem(storageKey, id); } catch { /* server current endpoint also restores jobs */ } }
function message(cause: unknown): string {
  const failure = cause as { response?: { status?: number; data?: { message?: unknown } } };
  const text = failure?.response?.data?.message;
  if (typeof text === "string" && text.length < 500 && !/[<>]/.test(text)) return text;
  if (failure?.response?.status === 404) return "BE chưa hỗ trợ theo dõi upload. Cần triển khai BE mới trước khi phát hành APK.";
  if (failure?.response?.status === 413) return "VPS/proxy từ chối vì tệp quá lớn. Cần kiểm tra giới hạn upload trên máy chủ.";
  if (failure?.response?.status === 401) return "Phiên đăng nhập hết hạn. Đăng nhập lại để theo dõi lượt upload.";
  if (failure?.response?.status === 403) return "Tài khoản không có quyền phát hành APK.";
  return "Chưa kết nối được với máy chủ. Giao diện sẽ tiếp tục kiểm tra lượt upload, không tự gửi lại APK.";
}

export default function ControlReleaseUpload({ onPublished }: { onPublished: () => void | Promise<void> }) {
  const [job, setJob] = useState<Job | null>(null);
  const jobRef = useRef<Job | null>(null);
  const requestAbort = useRef<AbortController | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [ready, setReady] = useState(false);
  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const [sendError, setSendError] = useState("");
  const [transfer, setTransfer] = useState<number | null>(null);
  const [unconfirmedId, setUnconfirmedId] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  const requestVersion = useRef(0);
  const alive = useRef(true);
  const notified = useRef<string | null>(null);

  const accept = useCallback((next: Job) => {
    if (!alive.current) return;
    const current = jobRef.current;
    if (current?.uploadId === next.uploadId && (current.status === "succeeded" || Date.parse(current.updatedAt) > Date.parse(next.updatedAt))) return;
    requestVersion.current++;
    remember(next.uploadId);
    jobRef.current = next;
    setUnconfirmedId(null);
    setJob(next);
    if (["succeeded", "failed", "interrupted"].includes(next.status)) setSendError("");
    setError(""); setReady(true);
  }, []);

  const check = useCallback(async (id?: string | null) => {
    if (!alive.current) return;
    const version = ++requestVersion.current;
    setChecking(true);
    try {
      let data: unknown;
      if (id) {
        try { data = (await http.get(`${endpoint}/${id}`, { skipErrorToast: true })).data; }
        catch (cause) {
          if ((cause as { response?: { status?: number } }).response?.status !== 404) throw cause;
          data = (await http.get(`${endpoint}/current`, { skipErrorToast: true })).data;
        }
      } else { data = (await http.get(`${endpoint}/current`, { skipErrorToast: true })).data; }
      if (!alive.current || version !== requestVersion.current) return;
      if (data) accept(parseJob(data));
      else {
        jobRef.current = null; setUnconfirmedId(null); setJob(null); setReady(true); setError("");
        try { localStorage.removeItem(storageKey); } catch { /* optional storage */ }
      }
    } catch (cause) {
      if (alive.current && version === requestVersion.current) setError(message(cause));
    } finally { if (alive.current) setChecking(false); }
  }, [accept]);

  useEffect(() => {
    alive.current = true;
    void check(savedId());
    return () => { alive.current = false; requestAbort.current?.abort(); };
  }, [check]);

  useEffect(() => {
    if (checking || (!unconfirmedId && !working(job) && job?.status !== "awaiting_file")) return;
    const timer = window.setTimeout(() => void check(unconfirmedId ?? job?.uploadId), 2000);
    return () => window.clearTimeout(timer);
  }, [job, unconfirmedId, check, checking]);

  useEffect(() => {
    if (job && ["succeeded", "failed", "interrupted"].includes(job.status)) requestAbort.current?.abort();
    if (job?.status !== "succeeded" || notified.current === job.uploadId) return;
    notified.current = job.uploadId;
    setFile(null);
    if (input.current) input.current.value = "";
    void Promise.resolve().then(onPublished).catch(() => { /* release card reports its own read failure */ });
  }, [job, onPublished]);

  const locked = !ready || sending || working(job) || !!unconfirmedId;
  async function upload() {
    if (inFlight.current || locked || !file) return;
    setConfirm(false);
    if (!file.name.toLowerCase().endsWith(".apk") || file.size < 1 || file.size > 200 * 1024 * 1024) {
      setError("Chọn một tệp APK có dung lượng từ 1 byte đến 200 MiB."); return;
    }
    inFlight.current = true; requestVersion.current++; setSending(true); setError(""); setSendError(""); setTransfer(null);
    const controller = new AbortController();
    requestAbort.current = controller;
    let id: string | null = job?.status === "awaiting_file" ? job.uploadId : null;
    try {
      if (!id) {
        id = crypto.randomUUID();
        remember(id); setUnconfirmedId(id);
        const created = parseJob((await http.post(endpoint, { uploadId: id }, { skipErrorToast: true, signal: controller.signal })).data);
        if (created.uploadId !== id) throw new Error("INVALID_JOB");
        accept(created);
        if (created.status !== "awaiting_file") return;
      }
      if (!alive.current) return;
      const form = new FormData(); form.append("apk", file);
      setTransfer(0);
      const response = await http.post(`${endpoint}/${id}/file`, form, {
        skipErrorToast: true, timeout: 300000, signal: controller.signal,
        onUploadProgress: (event: AxiosProgressEvent) => {
          if (!alive.current) return;
          setTransfer(event.total && event.total > 0 ? (event.loaded >= event.total ? 100 : Math.min(99, Math.floor(event.loaded * 100 / event.total))) : null);
        },
      });
      const next = parseJob(response.data);
      if (next.uploadId !== id) throw new Error("INVALID_JOB");
      accept(next);
    } catch (cause) {
      if (!alive.current) return;
      if (jobRef.current?.uploadId === id && ["succeeded", "failed", "interrupted"].includes(jobRef.current.status)) return;
      setSendError(message(cause));
      if (id) { setUnconfirmedId(id); await check(id); }
      else setError("Không tạo được mã upload. Mở trang bằng HTTPS hoặc localhost rồi thử lại.");
    } finally {
      if (requestAbort.current === controller) {
        requestAbort.current = null; inFlight.current = false;
        if (alive.current) { setSending(false); setTransfer(null); }
      }
    }
  }

  const busy = locked || checking;
  const stagePercent = job?.status === "processing" && ["uploading", "verifying"].includes(job.stage) ? job.progress : null;
  return <section className="space-y-3 rounded-lg border border-dashed p-4" aria-label="Phát hành APK mới">
    <div><h3 className="font-medium">Phát hành APK mới</h3><p className="text-sm text-muted-foreground">Chỉ admin được upload. Máy chủ kiểm tra APK, lưu lên R2 và xác minh file trước khi phát hành.</p></div>
    {(error || sendError) && <div role="alert" className="text-sm text-destructive">{error || sendError}</div>}
    {!ready && !error && <p role="status">Đang kiểm tra lượt upload gần nhất…</p>}
    {job && <div role="status" aria-live="polite" className="space-y-2 rounded-md border p-3">
      <p className="text-sm font-medium">{job.status === "succeeded" ? `Đã phát hành Control ${job.release?.versionName}` : job.status === "failed" ? "Phát hành thất bại" : job.status === "interrupted" ? "Lượt upload đã bị gián đoạn" : job.status === "unknown" ? "Đang đối chiếu kết quả phát hành" : stages[job.stage]}</p>
      <p className="text-sm">{job.error?.message || job.message}</p>
      {stagePercent !== null && <><progress aria-label={stages[job.stage]} className="h-2 w-full accent-primary" max={100} value={stagePercent} /><p className="text-sm">{stages[job.stage]}: {Math.floor(stagePercent)}%</p></>}
      <p className="break-all text-xs text-muted-foreground">Mã upload: {job.uploadId}{job.error?.code ? ` · ${job.error.code}` : ""}</p>
    </div>}
    {sending && <div role="status" className="space-y-2">
      <p className="text-sm">{transfer === null ? "Đang tạo lượt upload…" : `Gửi APK tới máy chủ: ${transfer}%${transfer === 100 ? " — đang chờ máy chủ nhận file, chưa hoàn tất phát hành" : ""}`}</p>
      {transfer !== null && <progress aria-label="Gửi APK tới máy chủ" className="h-2 w-full accent-primary" max={100} value={transfer} />}
    </div>}
    <label className="block text-sm font-medium" htmlFor="control-apk">Chọn APK Control đã ký (tối đa 200 MiB)</label>
    <input ref={input} id="control-apk" type="file" accept=".apk,application/vnd.android.package-archive" disabled={locked} onChange={event => { setFile(event.target.files?.[0] ?? null); setError(""); setSendError(""); }} />
    {file && <p className="text-sm text-muted-foreground">{file.name} · {(file.size / 1024 / 1024).toFixed(2)} MiB</p>}
    <div className="flex flex-wrap gap-2">
      <Button disabled={busy || !file} onClick={() => setConfirm(true)}>{sending || working(job) ? "Đang phát hành…" : job?.status === "awaiting_file" ? "Gửi APK cho lượt này" : "Tải lên"}</Button>
      <Button variant="outline" disabled={sending || checking} onClick={() => void check(unconfirmedId ?? job?.uploadId ?? savedId())}>Kiểm tra kết quả upload</Button>
    </div>
    <AlertDialog open={confirm} onOpenChange={open => { if (!sending) setConfirm(open); }}>
      <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Xác nhận tải lên Control?</AlertDialogTitle><AlertDialogDescription>Phát hành {file?.name} để admin và staff tải về. Thao tác này không tự cài APK lên tablet.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={sending}>Hủy</AlertDialogCancel><AlertDialogAction disabled={sending} onClick={event => { event.preventDefault(); void upload(); }}>Xác nhận tải lên</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
    </AlertDialog>
  </section>;
}
