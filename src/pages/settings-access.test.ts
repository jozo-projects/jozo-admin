// @vitest-environment jsdom
import { act, createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { MENU_ITEMS } from "@/constants/menuItems";
import PATHS from "@/constants/paths";
import { Role } from "@/constants/enum";
import CalendarPage from "./CalendarPage";
import { CalendarRoute } from "@/router/route-components/reports";
import { AdminStaffRoute } from "@/router/route-components/role-routes";

const state = vi.hoisted(() => ({ admin: false, query: vi.fn() }));
vi.mock("@/hooks/usePermission", () => ({ useIsAdmin: () => state.admin }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@tanstack/react-query", () => ({ useQuery: (...args: unknown[]) => state.query(...args), useMutation: () => ({ mutate: vi.fn() }), useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock("@/components/shared", () => ({ Page: ({ children }: { children: ReactNode }) => createElement("div", null, children), PageHeader: () => createElement("h1", null, "Cài đặt chung") }));
vi.mock("@/pages/RoomDeviceConnections/ControlDownload", () => ({ default: () => createElement("div", null, "Tải Jozo Control cho Android") }));
vi.mock("@/pages/RoomDeviceConnections/OnlineGameBookingConfig", () => ({ default: () => createElement("div", null, "admin-game") }));
vi.mock("@/pages/RoomDeviceConnections/DeviceAuthorizationConfig", () => ({ default: () => createElement("div", null, "admin-device") }));
vi.mock("@/pages/RoomDeviceConnections/RoomSelectionPinSettings", () => ({ default: () => createElement("div", null, "admin-pin") }));
vi.mock("@/pages/RoomDeviceConnections/TvReleaseConfig", () => ({ default: () => createElement("div", null, "admin-tv") }));
vi.mock("@/components/modules/ShiftReminderSettings", () => ({ default: () => createElement("div", null, "admin-shift") }));
vi.mock("@/components/modules/WebPushStatus", () => ({ default: () => createElement("div", null, "admin-push") }));
vi.mock("@/components/modules/RevenueSettingsForm", () => ({ RevenueSettingsForm: () => createElement("div", null, "admin-revenue") }));
vi.mock("@/components/ui/custom-calendar", () => ({ CustomCalendar: () => createElement("div", null, "admin-holiday") }));
vi.mock("@/components/ui/spin", () => ({ Spin: ({ children }: { children: ReactNode }) => createElement("div", null, children) }));
afterEach(() => { state.admin = false; vi.resetAllMocks(); vi.unstubAllGlobals(); });

it("exposes settings menu and route to both admin and staff", () => {
  expect(MENU_ITEMS.find(item => item.url === PATHS.CALENDAR)?.roles).toEqual([Role.Admin, Role.Staff]);
  expect(CalendarRoute().type).toBe(AdminStaffRoute);
});

it("renders only Control downloads for staff without querying admin settings", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  state.query.mockReturnValue({ data: { result: [] }, isLoading: false });
  const host = document.createElement("div"); const root = createRoot(host);
  try {
    await act(async () => root.render(createElement(CalendarPage)));
    expect(host.textContent).toContain("Tải Jozo Control");
    expect(host.textContent).not.toContain("admin-");
    expect(host.textContent).not.toContain("Kỳ doanh thu");
    expect(state.query).not.toHaveBeenCalled();
  } finally { await act(async () => root.unmount()); }
});

it("preserves admin settings alongside Control downloads", async () => {
  state.admin = true;
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  state.query.mockReturnValue({ data: { result: [] }, isLoading: false });
  const host = document.createElement("div"); const root = createRoot(host);
  try {
    await act(async () => root.render(createElement(CalendarPage)));
    expect(host.textContent).toContain("Tải Jozo Control");
    for (const name of ["game", "device", "pin", "tv", "shift", "push", "revenue", "holiday"]) expect(host.textContent).toContain(`admin-${name}`);
    expect(state.query).toHaveBeenCalled();
  } finally { await act(async () => root.unmount()); }
});
