import { describe, expect, it } from "vitest";
import { DayType, RoomStatus, RoomType } from "@/constants/enum";
import { addPricingSchema } from "@/utils/schema";
import { scheduleActivity, getEffectiveScheduleRoomType, getRoomTypeForScheduleCreation, getRoomTypeLabel, getScheduleTimelineLabel, normalizeRoomType } from "./scheduleRoomType";

describe("board game room type", () => {
  it("normalizes and displays the distinct type in schedules", () => {
    expect(normalizeRoomType(" Board_Game ")).toBe(RoomType.BoardGame);
    expect(getEffectiveScheduleRoomType({ roomType: RoomType.BoardGame }, { roomType: RoomType.Medium })).toBe(RoomType.BoardGame);
    expect(getEffectiveScheduleRoomType({ originalRoomType: " BOARD_GAME " }, { roomType: RoomType.Large })).toBe(RoomType.BoardGame);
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

it("fixes Board Game and Dorm payloads without inventing a legacy music selection", () => {
  expect(scheduleActivity(" Board_Game ", "music-box")).toBe("board-game");
  expect(scheduleActivity("board_game")).toBe("board-game");
  expect(scheduleActivity(" Dorm ", "music-box")).toBe("nintendo-switch");
  expect(scheduleActivity("Medium")).toBeUndefined();
  expect(scheduleActivity("Medium", "board-game")).toBeUndefined();
  for (const activity of ["music-box", "nintendo-switch", "music-box-and-nintendo-switch"] as const) {
    expect(scheduleActivity("Medium", activity)).toBe(activity);
  }
});
