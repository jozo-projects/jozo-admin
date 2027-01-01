import type { ReactNode } from "react";
import { scheduleActivity } from "../utils/scheduleRoomType";

export default function ScheduleActivityField({
  roomType,
  loading,
  children,
}: {
  roomType?: string;
  loading?: boolean;
  children: ReactNode;
}) {
  if (loading) return <span role="status">Đang tải dịch vụ…</span>;
  const fixed = scheduleActivity(roomType);
  if (!fixed) return <>{children}</>;
  return (
    <output aria-label="Dịch vụ" className="flex h-9 items-center rounded-md border px-3 text-sm">
      {fixed === "board-game" ? "Board Game" : "Nintendo Switch"}
    </output>
  );
}
