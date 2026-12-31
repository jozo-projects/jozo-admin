import { useEffect, useState } from "react";
import type { SupportRequest } from "@/@types/SupportRequest";

// Keep in sync with SupportRequest.schema.ts. expiresAt is the guest's 10s clock.
const SUPPORT_REQUEST_ADMIN_NO_ACTION_MS = 120_000;

function remainingMs(deadline: number) {
  return Math.max(0, Math.min(SUPPORT_REQUEST_ADMIN_NO_ACTION_MS, deadline - Date.now()));
}

function PendingClock({ deadline }: { deadline: number }) {
  const [seconds, setSeconds] = useState(() => Math.ceil(remainingMs(deadline) / 1000));

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      const ms = remainingMs(deadline);
      setSeconds(Math.ceil(ms / 1000));
      // Align to the request's second boundary even after a delayed callback.
      if (ms > 0) timer = setTimeout(tick, ms % 1000 || 1000);
    };
    tick();
    return () => clearTimeout(timer);
  }, [deadline]);

  const time = [Math.floor(seconds / 60), seconds % 60]
    .map(value => String(value).padStart(2, "0")).join(":");
  const label = seconds === 0 ? "Hết thời gian chờ" : seconds <= 30 ? "Sắp hết giờ" : "Đang chờ";

  return (
    <span
      role="timer"
      className={seconds <= 30
        ? "font-semibold text-red-700 dark:text-red-400"
        : "font-medium text-amber-800 dark:text-amber-300"}
    >
      {label} <span className="tabular-nums">{time}</span>
    </span>
  );
}

export default function SupportRequestCountdown({ request }: { request: SupportRequest }) {
  if (request.status !== "pending") return null;
  const start = Date.parse(request.createdAt);
  if (!Number.isFinite(start)) return <span>Đang chờ xác nhận</span>;
  const deadline = start + SUPPORT_REQUEST_ADMIN_NO_ACTION_MS;
  return <PendingClock key={deadline} deadline={deadline} />;
}
