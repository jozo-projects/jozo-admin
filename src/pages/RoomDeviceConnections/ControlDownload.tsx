import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useIsAdmin } from "@/hooks/usePermission";
import http from "@/utils/http";

type Release = { versionCode: number; versionName: string; apkUrl: string; sha256: string; sizeBytes: number };
type ReleaseStatus = { enabled: boolean; release: Release | null };

function parseStatus(value: unknown): ReleaseStatus {
  if (!value || typeof value !== "object") throw new Error("Invalid response");
  const data = value as ReleaseStatus;
  if (typeof data.enabled !== "boolean" || !(data.release === null || (data.release &&
    Number.isSafeInteger(data.release.versionCode) && typeof data.release.versionName === "string" &&
    typeof data.release.apkUrl === "string" && /^https:\/\//i.test(data.release.apkUrl) &&
    typeof data.release.sha256 === "string" && Number.isSafeInteger(data.release.sizeBytes)))) throw new Error("Invalid response");
  return data;
}

export default function ControlDownload() {
  const isAdmin = useIsAdmin();
  const [status, setStatus] = useState<ReleaseStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await http.get<ReleaseStatus>("/control-release/admin", { skipErrorToast: true });
      setStatus(parseStatus(response.data));
    } catch {
      setStatus(null); setError("Không thể tải trạng thái phiên bản Control. Vui lòng thử lại.");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { if (isAdmin) void refresh(); }, [isAdmin, refresh]);

  async function upload() {
    if (!file || inFlight.current) return;
    inFlight.current = true; setBusy(true); setNotice(""); setConfirm(false);
    const form = new FormData(); form.append("apk", file);
    try {
      const response = await http.post<ReleaseStatus>("/control-release/admin/upload", form, { skipErrorToast: true, timeout: 300000 });
      const next = parseStatus(response.data);
      if (!next.release) throw new Error("Missing release");
      setStatus(next); setFile(null); if (inputRef.current) inputRef.current.value = "";
      setNotice("Đã nhận phiên bản Control từ máy chủ.");
    } catch {
      setStatus(null);
      setNotice("Lần tải lên trước chưa rõ kết quả và có thể vẫn đang được xử lý. Trạng thái hiện tại không đảm bảo yêu cầu đã kết thúc; hãy kiểm tra kỹ trước khi thử lại.");
      setError("Chưa xác định được kết quả tải lên. Kiểm tra lại trạng thái trước khi thử lại; yêu cầu có thể vẫn đang được xử lý.");
    } finally { inFlight.current = false; setBusy(false); }
  }

  if (!isAdmin) return null;
  return <Card>
    <CardHeader><CardTitle>Jozo Control cho tablet</CardTitle></CardHeader>
    <CardContent className="space-y-3">
      <p className="text-sm text-muted-foreground">Android 8 trở lên. Tải APK đã ký để cập nhật bản cài đặt Control; quyền thiết bị vẫn cần được duyệt.</p>
      {loading && <p role="status">Đang tải trạng thái phiên bản…</p>}
      {error && <div role="alert"><p>{error}</p><Button variant="outline" disabled={loading || busy} onClick={() => void refresh()}>Kiểm tra lại trạng thái</Button></div>}
      {notice && <p role="status">{notice}</p>}
      {status && <>
        <p className="text-sm">{status.enabled ? "Phát hành đang bật" : "Phát hành đang tắt"}</p>
        {status.release ? <div className="space-y-2 text-sm">
          <p>Phiên bản hiện tại: {status.release.versionName} (code {status.release.versionCode})</p>
          <p>Kích thước: {status.release.sizeBytes} bytes</p>
          <p className="break-all">SHA-256: {status.release.sha256}</p>
          <Button asChild><a href={status.release.apkUrl}>Tải Jozo Control cho Android</a></Button>
        </div> : <p className="text-sm">Chưa có phiên bản Control.</p>}
        <div className="space-y-2">
          <label className="block text-sm" htmlFor="control-apk">Chọn APK Control đã ký</label>
          <input ref={inputRef} id="control-apk" type="file" accept=".apk,application/vnd.android.package-archive" disabled={busy || loading} onChange={event => setFile(event.target.files?.[0] ?? null)} />
          <Button disabled={!file || busy || loading} onClick={() => setConfirm(true)}>Tải lên</Button>
        </div>
      </>}
      <AlertDialog open={confirm} onOpenChange={open => { if (!busy) setConfirm(open); }}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Xác nhận tải lên Control?</AlertDialogTitle><AlertDialogDescription>Tải lên {file?.name} để thay phiên bản Control hiện tại. Hãy kiểm tra APK đã được ký đúng trước khi xác nhận.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel disabled={busy}>Hủy</AlertDialogCancel><AlertDialogAction disabled={busy} onClick={event => { event.preventDefault(); void upload(); }}>Xác nhận tải lên</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </CardContent>
  </Card>;
}
