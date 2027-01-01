import { QRCodeSVG } from "qrcode.react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import http from "@/utils/http";

export function BoardOrderQr({ roomId, scheduleId }: { roomId: number; scheduleId?: string }) {
  const link = "https://order.jozo.com.vn/board-game";
  const image = useRef<SVGSVGElement>(null);
  const [pin, setPin] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setPin("");
    setMessage("");
    if (!scheduleId) return;
    setBusy(true);
    http.post<{ pin: string }>(`/client/board-game/${roomId}/pin`, { scheduleId })
      .then(({ data }) => { if (!cancelled) setPin(data.pin); })
      .catch(() => { if (!cancelled) setMessage("Chưa lấy được PIN. Mở QR để thử lại."); })
      .finally(() => { if (!cancelled) setBusy(false); });
    return () => { cancelled = true; };
  }, [roomId, scheduleId]);

  async function reveal() {
    setBusy(true);
    setMessage("");
    try {
      const result = await http.post<{ pin: string }>(`/client/board-game/${roomId}/pin`, {
        scheduleId,
      });
      setPin(result.data.pin);
    } catch {
      setMessage("Chưa lấy được PIN. Kiểm tra lịch booking và thử lại.");
    } finally {
      setBusy(false);
    }
  }

  function download() {
    if (!image.current) return;
    const svg = new XMLSerializer().serializeToString(image.current);
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    anchor.download = `jozo-board-game-${roomId}.svg`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
  }

  return (
    <details
      className="rounded-lg border p-3"
    >
      <summary className="cursor-pointer text-sm font-medium">
        QR gọi món · Khu Board Game{scheduleId && (pin ? ` · PIN ${pin}` : busy ? " · Đang lấy PIN…" : "")}
      </summary>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <QRCodeSVG
          ref={image}
          value={link}
          size={152}
          marginSize={4}
          level="M"
          title="Gọi món khu Board Game"
        />
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <p className="break-all text-xs text-muted-foreground">{link}</p>
          <Button type="button" variant="outline" size="sm" onClick={download}>
            Tải QR để in
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                setMessage("Đã sao chép liên kết.");
              } catch {
                setMessage("Hãy sao chép đường dẫn phía trên.");
              }
            }}
          >
            Sao chép link
          </Button>
        </div>
      </div>
      {scheduleId && (
        <Button
          className="mt-2 w-full"
          type="button"
          disabled={busy}
          onClick={() => (pin ? setPin("") : void reveal())}
        >
          {pin ? `PIN ${pin} · Ẩn` : busy ? "Đang lấy PIN…" : "Hiện PIN phiên này"}
        </Button>
      )}
      <p role="status" className="text-xs">
        {message}
      </p>
    </details>
  );
}
