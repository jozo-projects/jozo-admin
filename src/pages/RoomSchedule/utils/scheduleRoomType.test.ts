import { describe, expect, it } from "vitest";
import { DayType, RoomStatus, RoomType } from "@/constants/enum";
import { addPricingSchema } from "@/utils/schema";
import { getEffectiveScheduleRoomType, getRoomTypeForScheduleCreation, getRoomTypeLabel, getScheduleTimelineLabel, normalizeRoomType } from "./scheduleRoomType";

describe("board game room type", () => {
  it("normalizes and displays the distinct type in schedules", () => {
    expect(normalizeRoomType(" Board_Game ")).toBe(RoomType.BoardGame);
    expect(getEffectiveScheduleRoomType({ roomType: RoomType.BoardGame }, { roomType: RoomType.Medium })).toBe(RoomType.BoardGame);
    expect(getRoomTypeLabel(RoomType.BoardGame)).toBe("Board game");
    expect(getScheduleTimelineLabel("Room 1", { roomType: RoomType.BoardGame, status: RoomStatus.Booked })).toBe("Room 1 - board game");
  });

  it("preserves board game for schedule creation regardless of size inputs", () => {
    expect(getRoomTypeForScheduleCreation("BOARD_GAME", RoomType.Medium, 8, false)).toBe(RoomType.BoardGame);
    expect(getRoomTypeForScheduleCreation(RoomType.BoardGame, undefined, 8, true)).toBe(RoomType.BoardGame);
    expect(getRoomTypeForScheduleCreation(RoomType.Medium, RoomType.Medium, 8, true)).toBe(RoomType.Large);
    expect(getRoomTypeForScheduleCreation(RoomType.Dorm, RoomType.Dorm, 8, false)).toBe(RoomType.Dorm);
  });

  it("accepts a separate board game price and rejects unknown types", () => {
    const data = { dayType: DayType.Weekday, effectiveDate: "2026-01-01", timeSlots: [{ start: "09:00", end: "10:00", prices: [{ roomType: RoomType.BoardGame, price: "10000" }] }] };
    expect(addPricingSchema.safeParse(data).success).toBe(true);
    data.timeSlots[0].prices[0].roomType = "unknown" as RoomType;
    expect(addPricingSchema.safeParse(data).success).toBe(false);
  });
});
