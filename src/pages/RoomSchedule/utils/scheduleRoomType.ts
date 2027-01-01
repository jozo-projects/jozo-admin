import { IRoom, IRoomSchedule } from "@/@types/Room";
import { RoomStatus, RoomType } from "@/constants/enum";

const ROOM_TYPE_VALUES = new Set<string>(Object.values(RoomType));

/** BE có thể trả "Medium"/"Large"; FE enum dùng lowercase ("medium"). */
export const normalizeRoomType = (
  type?: string | RoomType | null,
): RoomType | undefined => {
  if (type == null || type === "") return undefined;
  const normalized = String(type).trim().toLowerCase();
  if (!ROOM_TYPE_VALUES.has(normalized)) return undefined;
  return normalized as RoomType;
};

export const getEffectiveScheduleRoomType = (
  schedule: Pick<IRoomSchedule, "roomType" | "originalRoomType">,
  room?: Pick<IRoom, "roomType"> | null,
): RoomType | undefined =>
  normalizeRoomType(schedule.roomType) ??
  normalizeRoomType(schedule.originalRoomType) ??
  normalizeRoomType(room?.roomType);

export const scheduleActivity = (
  roomType?: string,
  activity?: IRoomSchedule["activityType"],
): IRoomSchedule["activityType"] => {
  switch (normalizeRoomType(roomType)) {
    case RoomType.BoardGame:
      return "board-game";
    case RoomType.Dorm:
      return "nintendo-switch";
    default:
      return activity === "board-game" ? undefined : activity;
  }
};

export const isScheduleRoomTypeEditable = (
  schedule: Pick<IRoomSchedule, "status" | "actualEndTime">,
): boolean =>
  schedule.status !== RoomStatus.Finished &&
  schedule.status !== RoomStatus.Cancelled &&
  !schedule.actualEndTime;

export const getRoomTypeLabel = (type?: string | RoomType | null) => {
  switch (normalizeRoomType(type)) {
    case RoomType.Small:
      return "Nhỏ";
    case RoomType.Large:
      return "Lớn";
    case RoomType.Medium:
      return "Nhỏ";
    case RoomType.Dorm:
      return "Dorm";
    case RoomType.BoardGame:
      return "Board game";
    default:
      return "—";
  }
};

export const getRoomTypeForBooking = (
  use4Mic: boolean,
): RoomType.Medium | RoomType.Large =>
  use4Mic ? RoomType.Large : RoomType.Medium;

export const getRoomTypeForScheduleCreation = (
  physicalType: RoomType | string,
  selectedType: RoomType | undefined,
  peopleCount: number | undefined,
  use4Mic: boolean,
): RoomType | undefined => {
  const normalized = normalizeRoomType(physicalType);
  if (normalized === RoomType.BoardGame) return RoomType.BoardGame;
  if (normalized !== RoomType.Dorm && peopleCount) return getRoomTypeForBooking(use4Mic);
  return selectedType ?? normalized;
};

export const getScheduleTimelineLabel = (
  roomName: string,
  schedule: Pick<IRoomSchedule, "roomType" | "status">,
  room?: Pick<IRoom, "roomType"> | null,
): string => {
  const status = schedule.status?.toLowerCase();
  if (status !== "booked" && status !== "in use") {
    return roomName;
  }

  const effectiveType = getEffectiveScheduleRoomType(schedule, room);
  const sizeLabel = getRoomTypeLabel(effectiveType).toLowerCase();
  if (!effectiveType || sizeLabel === "—") {
    return roomName;
  }

  return `${roomName} - ${sizeLabel}`;
};
