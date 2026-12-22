// @vitest-environment jsdom
import { act, createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { bookingAssistantApis, type AssistantDashboard } from "@/apis/booking-assistant.apis";
import { MENU_ITEMS } from "@/constants/menuItems";
import PATHS from "@/constants/paths";
import { Role } from "@/constants/enum";
import { BookingAssistantRoute } from "@/router/route-components/admin";
import { AdminRoute } from "@/router/route-components/role-routes";
import BookingAssistantPage from "./BookingAssistantPage";

vi.mock("@/apis/booking-assistant.apis", () => ({
  bookingAssistantApis: { getDashboard: vi.fn(), updateConfig: vi.fn() },
}));
vi.mock("@/components/shared", () => ({
  Page: ({ children }: { children: ReactNode }) => createElement("main", null, children),
  PageHeader: ({ title }: { title: string }) => createElement("h1", null, title),
}));
afterEach(() => { vi.resetAllMocks(); vi.unstubAllGlobals(); });

it("requires an admin route and only exposes the admin menu entry", () => {
  expect(BookingAssistantRoute().type).toBe(AdminRoute);
  expect(MENU_ITEMS.find(item => item.url === PATHS.BOOKING_ASSISTANT)?.roles).toEqual([Role.Admin]);
});

it("shows usage and does not permit a new enable when the environment is off", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  const dashboard: AssistantDashboard = {
    environmentEnabled: false,
    config: { enabled: false, faqs: [] },
    stats: { todayMessages: 2, monthMessages: 3, todayBookings: 1, monthBookings: 2, monthAiCalls: 1, spentMicroUsd: 2, budgetMicroUsd: 600_000, limitPerDay: 30 },
  };
  const host = document.createElement("div");
  const root = createRoot(host);
  const client = new QueryClient();
  client.setQueryData(["booking-assistant", "admin"], dashboard);
  vi.mocked(bookingAssistantApis.getDashboard).mockResolvedValue(dashboard);
  try {
    await act(async () => root.render(
      createElement(QueryClientProvider, { client }, createElement(BookingAssistantPage)),
    ));
    expect(host.textContent).toContain("Tin nhắn hôm nay / tháng");
    expect(host.textContent).toContain("2 / 3");
    expect(host.querySelector<HTMLButtonElement>("#assistant-enabled")?.disabled).toBe(true);
    expect(bookingAssistantApis.updateConfig).not.toHaveBeenCalled();
    const add = [...host.querySelectorAll("button")].find(button => button.textContent?.includes("Thêm câu trả lời"));
    expect(add).toBeDefined();
    await act(async () => add?.click());
    expect(host.textContent).toContain("Mục 1");
    expect(bookingAssistantApis.updateConfig).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    client.clear();
  }
});
