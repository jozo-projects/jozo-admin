import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useIsAdmin } from "@/hooks/usePermission";

const CONTROL_APK = "https://tv-updates.jozo.com.vn/control/jozo-control-0.2-b2136dd1-9e73-4543-a7bb-267d25110a39.apk";

export default function ControlDownload() {
  const isAdmin = useIsAdmin();
  if (!isAdmin) return null;
  return <Card>
    <CardHeader><CardTitle>Jozo Control cho tablet</CardTitle></CardHeader>
    <CardContent className="space-y-3">
      <p className="text-sm text-muted-foreground">Bản 0.2 · Android 8 trở lên. Sau khi cài, nhân viên chọn box bằng PIN và chờ duyệt thiết bị.</p>
      <p className="text-sm" role="status">Cần triển khai API chọn box trên backend trước khi sử dụng.</p>
      <Button asChild><a href={CONTROL_APK}>Tải Jozo Control cho Android</a></Button>
    </CardContent>
  </Card>;
}
