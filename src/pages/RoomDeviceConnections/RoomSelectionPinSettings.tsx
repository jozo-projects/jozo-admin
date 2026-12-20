import { useRef, useState } from "react";
import axios from "axios";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import api from "@/apis/roomDeviceAuthorization.apis";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useIsAdmin } from "@/hooks/usePermission";

const STATUS_KEY = ["room-device-authorization", "room-selection-pin-status"] as const;

async function getStatus() {
  const { data } = await api.getRoomSelectionPinStatus();
  if (typeof data?.configured !== "boolean") throw new Error("Invalid PIN status");
  return data;
}

function PinSettings() {
  const queryClient = useQueryClient();
  const status = useQuery({ queryKey: STATUS_KEY, queryFn: getStatus, retry: false });
  const [pin, setPin] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<"success" | "unknown" | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const locked = useRef(false);
  const valid = /^[0-9]{4}$/.test(pin) && pin === confirmation;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || locked.current || status.isError || !status.data) return;
    locked.current = true;
    setBusy(true);
    setResult(null);
    setErrorMessage("");
    try {
      const { data } = await api.setRoomSelectionPin(pin);
      if (data?.configured !== true) throw new Error("Invalid PIN update response");
      await queryClient.cancelQueries({ queryKey: STATUS_KEY });
      queryClient.setQueryData(STATUS_KEY, { configured: true });
      setResult("success");
    } catch (error) {
      // The write may have reached the server. Status does not reveal which PIN is active.
      if (axios.isAxiosError(error) && [400, 403].includes(error.response?.status ?? 0) && typeof error.response?.data?.message === "string" && ["HTTPS_REQUIRED", "INVALID_INPUT"].includes(error.response?.data?.code)) {
        setErrorMessage(error.response.data.message);
      } else {
        setResult("unknown");
      }
      void queryClient.invalidateQueries({ queryKey: STATUS_KEY });
    } finally {
      setPin("");
      setConfirmation("");
      locked.current = false;
      setBusy(false);
    }
  }

  return <Card className="mb-4">
    <CardHeader><CardTitle>PIN chọn phòng Control</CardTitle></CardHeader>
    <CardContent className="space-y-3">
      <p className="text-sm text-muted-foreground">PIN dùng để chọn phòng và gửi yêu cầu kết nối trên web/app Control; nhân viên vẫn cần duyệt thiết bị. PIN hiện tại không thể xem lại; đặt PIN mới để thay đổi.</p>
      {status.isLoading ? <p role="status">Đang tải trạng thái PIN...</p> : status.isError || !status.data ? <div className="space-y-2">
        <p role="alert" className="text-sm text-destructive">Không tải được trạng thái PIN.</p>
        <Button type="button" variant="outline" size="sm" disabled={status.isFetching} onClick={() => void status.refetch()}>Thử lại</Button>
      </div> : <>
        <p className="text-sm">{status.data.configured ? "PIN đã được thiết lập." : "Chưa thiết lập PIN."}</p>
        <form className="space-y-3" onSubmit={submit} autoComplete="off">
          <p className="text-sm text-muted-foreground">Nhập đúng 4 chữ số.</p>
          <div className="flex flex-wrap gap-3">
            <label className="text-sm space-y-1"><span>PIN mới</span><Input type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} value={pin} onChange={(event) => { setPin(event.target.value); setResult(null); }} disabled={busy} /></label>
            <label className="text-sm space-y-1"><span>Xác nhận PIN mới</span><Input type="password" inputMode="numeric" autoComplete="new-password" maxLength={4} value={confirmation} onChange={(event) => { setConfirmation(event.target.value); setResult(null); }} disabled={busy} /></label>
          </div>
          {pin && !/^[0-9]{4}$/.test(pin) && <p className="text-sm text-destructive">PIN phải gồm 4 chữ số.</p>}
          {confirmation && pin !== confirmation && <p className="text-sm text-destructive">PIN xác nhận không khớp.</p>}
          <Button type="submit" size="sm" disabled={!valid || busy || status.isFetching}>{busy ? "Đang lưu..." : status.data.configured ? "Đổi PIN" : "Thiết lập PIN"}</Button>
        </form>
      </>}
      {result === "success" && <p role="status" className="text-sm">Đã lưu PIN.</p>}
      {errorMessage && <p role="alert" className="text-sm text-destructive">{errorMessage}</p>}
      {result === "unknown" && <p role="alert" className="text-sm text-destructive">Không thể xác nhận kết quả lưu. PIN có thể đã thay đổi; hãy kiểm tra trên Control trước khi thử lại.</p>}
    </CardContent>
  </Card>;
}

export default function RoomSelectionPinSettings() {
  const isAdmin = useIsAdmin();
  return isAdmin ? <PinSettings /> : null;
}
