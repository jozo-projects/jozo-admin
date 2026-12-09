import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useIsAdmin } from "@/hooks/usePermission";
import http from "@/utils/http";
import ControlReleaseUpload from "./ControlReleaseUpload";

type Release = { versionCode: number; versionName: string; apkUrl: string; sha256: string; sizeBytes: number };
type ReleaseStatus = { enabled: boolean; release: Release | null; verified?: boolean };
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
  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const response = await http.get(isAdmin ? "/control-release/admin" : "/control-release/latest", { skipErrorToast: true });
      setStatus(parseStatus(isAdmin ? response.data : { enabled: true, release: response.data }));
    } catch {
      setStatus(null); setError("Không thể tải trạng thái phiên bản Control. Vui lòng thử lại.");
    } finally { setLoading(false); }
  }, [isAdmin]);
  useEffect(() => { void refresh(); }, [refresh]);
  const downloadable = !loading && status?.enabled && status.verified !== false && status.release;
  return <Card>
    <CardHeader><CardTitle>Jozo Control cho tablet</CardTitle></CardHeader>
    <CardContent className="space-y-3">
      <p className="text-sm text-muted-foreground">Android 8 trở lên. Tải APK, mở tệp đã tải và xác nhận cài đặt trên tablet. Quyền thiết bị vẫn cần được duyệt.</p>
      <div className="flex flex-wrap gap-2">
        {downloadable ? <Button asChild><a href={downloadable.apkUrl}>Tải về Jozo Control</a></Button> : <Button disabled>Tải về Jozo Control</Button>}
        <Button variant="outline" disabled={loading} onClick={() => void refresh()}>Kiểm tra phiên bản</Button>
      </div>
      {loading && <p role="status">Đang tải trạng thái phiên bản…</p>}
      {error && <div role="alert"><p>{error}</p><Button variant="outline" disabled={loading} onClick={() => void refresh()}>Kiểm tra lại trạng thái</Button></div>}
      {status && <>
        {isAdmin && <p className="text-sm">{status.enabled ? "Phát hành đang bật" : "Phát hành đang tắt"}</p>}
        {status.release ? <div className="space-y-2 text-sm">
          <p>Phiên bản hiện tại: {status.release.versionName} (code {status.release.versionCode})</p>
          <p>Kích thước: {(status.release.sizeBytes / 1024 / 1024).toFixed(2)} MiB</p>
          {isAdmin && <p className="break-all">SHA-256: {status.release.sha256}</p>}
        </div> : <p className="text-sm">Chưa có phiên bản Control.</p>}
      </>}
      {isAdmin && <ControlReleaseUpload onPublished={refresh} />}
    </CardContent>
  </Card>;
}
