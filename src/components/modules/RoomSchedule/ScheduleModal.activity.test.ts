// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { RoomStatus, RoomType } from "@/constants/enum";
import ScheduleModal from "./ScheduleModal";

const api = vi.hoisted(() => ({
  createSchedule: vi.fn(),
  updateSchedule: vi.fn(),
  getScheduleById: vi.fn(),
}));
vi.mock("@/apis/roomSchedule.api", () => ({ default: api }));
vi.mock("@/utils/http", () => ({ default: { get: async () => ({ data: { enabled: false } }) } }));
vi.mock("@/hooks/useAuth", () => ({ default: () => ({}) }));
vi.mock("@/hooks/promotion", () => ({ useGetStandardPromotions: () => ({}) }));
vi.mock("@/hooks/use-membership", () => ({ useStreakGifts: () => ({}) }));
vi.mock("@/hooks/use-member-birthday", () => ({ useBirthdayCheckout: () => ({}) }));
vi.mock("@/components/modules/BirthdayBillDialog", () => ({ BirthdayBillDialog: () => null }));
vi.mock("@/components/modules/BirthdayBenefits", () => ({ BirthdayBenefits: () => null }));
vi.mock("@/pages/RoomSchedule/components/MemberPhoneCombobox", () => ({ default: () => null }));

it.each([
  ["create", RoomType.BoardGame, undefined, undefined, "board-game"],
  ["legacy", RoomType.BoardGame, undefined, "music-box", "board-game"],
  ["snapshot", RoomType.Medium, " BOARD_GAME ", undefined, "board-game"],
  ["create", RoomType.Dorm, undefined, undefined, "nintendo-switch"],
  ["music", RoomType.BoardGame, "Medium", "music-box", "music-box"],
  ["unknown", RoomType.Medium, "Medium", undefined, undefined],
  ["combo", RoomType.Medium, "Medium", "music-box-and-nintendo-switch", "music-box-and-nintendo-switch"],
] as const)("submits the schedule form (%s, %s)", async (mode, physical, roomType, activityType, expected) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  const client = new QueryClient();
  const root = createRoot(document.createElement("div"));
  const scheduleId = mode === "create" ? undefined : "existing";
  api.getScheduleById.mockResolvedValue({ data: { result: {
    _id: "existing", roomType, activityType, status: RoomStatus.Booked,
    startTime: "2099-01-01T03:00:00Z", endTime: "2099-01-01T04:00:00Z",
  } } });
  try {
    await act(async () => root.render(createElement(QueryClientProvider, { client },
      createElement(ScheduleModal, { isOpen: true, onClose: vi.fn(), scheduleId,
        room: { _id: "room", roomId: 1, roomName: "Test", status: RoomStatus.Booked,
          roomType: physical },
      }))));
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)); });
    const fixed = document.querySelector('output[aria-label="Dịch vụ"]');
    if (expected === "board-game") {
      expect(fixed?.textContent).toBe("Board Game");
      expect(document.body.textContent).not.toMatch(/Music Box|Nintendo Switch/);
    } else if (physical === RoomType.Dorm) {
      expect(fixed?.textContent).toBe("Nintendo Switch");
    } else {
      expect(fixed).toBeNull();
    }
    await act(async () => document.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
    const payload = expect.objectContaining({ activityType: expected });
    if (scheduleId) expect(api.updateSchedule).toHaveBeenCalledWith(scheduleId, payload);
    else expect(api.createSchedule).toHaveBeenCalledWith(expect.objectContaining({
      activityType: expected, roomType: physical,
    }));
  } finally {
    await act(async () => root.unmount());
    client.clear();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  }
});
