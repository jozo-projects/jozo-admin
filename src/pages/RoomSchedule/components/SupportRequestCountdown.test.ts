// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SupportRequest } from "@/@types/SupportRequest";
import Countdown from "./SupportRequestCountdown";
import Modal from "./SupportRequestModal";

const acknowledge = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/use-support-requests", () => ({
  useAcknowledgeSupportRequest: () => ({ mutate: acknowledge }),
  useCloseUnsupportedSupportRequest: () => ({}),
  useResolveSupportRequest: () => ({}),
}));

const start = Date.parse("2026-09-21T10:00:00Z");
const request: SupportRequest = {
  requestId: "a", roomId: "1", status: "pending",
  createdAt: new Date(start).toISOString(),
  expiresAt: new Date(start + 10000).toISOString(),
};
let root: Root;
let host: HTMLElement;
const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const render = (...requests: SupportRequest[]) => act(() => {
  root.render(requests.map(r => h(Countdown, { key: r.requestId, request: r })));
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  vi.setSystemTime(start);
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("uses staff time across refresh, reconnect and fractional second boundaries", () => {
  render(request);
  expect(host.textContent).toContain("02:00");
  tick(10000);
  expect(host.textContent).toContain("01:50");
  render();
  expect(vi.getTimerCount()).toBe(0);
  tick(79999);
  render({ ...request });
  expect(host.textContent).toContain("00:31");
  tick(1);
  expect(host.textContent).toBe("Sắp hết giờ 00:30");
  render({ ...request });
  tick(29999);
  expect(host.textContent).toContain("00:01");
  tick(1);
  expect(host.textContent).toBe("Hết thời gian chờ 00:00");
  expect(vi.getTimerCount()).toBe(0);
});

it("keeps rooms independent and stops on authoritative status changes", () => {
  const second = { ...request, requestId: "b", roomId: "2", createdAt: new Date(start - 45000).toISOString() };
  render(request, second);
  expect(host.textContent).toContain("02:00");
  expect(host.textContent).toContain("01:15");
  expect(vi.getTimerCount()).toBe(2);
  render({ ...request, status: "acknowledged" }, { ...second, status: "not_supported" });
  expect(host.textContent).toBe("");
  expect(vi.getTimerCount()).toBe(0);
});

it("does not invent a time when createdAt is missing or invalid", () => {
  render({ ...request, createdAt: "invalid" }, { ...request, requestId: "b", createdAt: "" });
  expect(host.querySelector('[role="timer"]')).toBeNull();
  expect(host.textContent).toContain("Đang chờ xác nhận");
  expect(vi.getTimerCount()).toBe(0);
});

it("keeps acknowledgement available after zero until the server updates the modal", () => {
  vi.setSystemTime(start + 119000);
  const show = (status: SupportRequest["status"]) => act(() => {
    root.render(h(Modal, { request: { ...request, status }, roomName: "1", onClose: vi.fn() }));
  });
  show("pending");
  tick(5000);
  expect(document.body.textContent).toContain("Hết thời gian chờ 00:00");
  const button = Array.from(document.querySelectorAll("button")).find(b => b.textContent === "Nhận hỗ trợ");
  expect(button?.disabled).toBe(false);
  expect(acknowledge).not.toHaveBeenCalled();
  act(() => button?.click());
  expect(acknowledge).toHaveBeenCalledWith("a", expect.anything());
  show("not_supported");
  expect(document.querySelector('[role="timer"]')).toBeNull();
  expect(document.body.textContent).toContain("Đóng yêu cầu");
});
