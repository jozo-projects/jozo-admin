// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IShiftMeta, ShiftNo } from "@/apis/fnbShiftCount.apis";
import dayjs from "@/lib/dayjs";
import type { FnbShiftCountFormItem, ShiftCountView } from "../types";
import { getCurrentShiftView, getFnbBusinessDate } from "../utils";
import ShiftCountGrid from "./ShiftCountGrid";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const item: FnbShiftCountFormItem = {
  itemId: "coke", itemName: "Coca Cola", category: "drink",
  shifts: { 1: { openingCount: 12, closingCount: 10 }, 2: { openingCount: 10, closingCount: "" }, 3: { openingCount: "", closingCount: "" } },
  totalStockIn: 2, note: "Ghi chú cũ", systemSold: 2, variance: -1,
};
const shifts = Object.fromEntries(([1, 2, 3] as const).map((shiftNo) => [
  shiftNo, { shiftNo, status: "open", editable: true, canLock: true },
])) as Record<ShiftNo, IShiftMeta>;
let host: HTMLDivElement;
let root: Root;
const saveShift = vi.fn(async (..._args: unknown[]) => {});
const saveDay = vi.fn(async (..._args: unknown[]) => {});
const onPendingChange = vi.fn();
function render(view: ShiftCountView, isAdmin = false, metas = shifts, items = [item], search = "") {
  act(() => root.render(createElement(ShiftCountGrid, {
    view, items, shifts: metas, isAdmin, dayItemsEditable: true,
    search, onShiftCellSave: saveShift, onDayFieldSave: saveDay, onPendingChange,
  })));
}
function input(label: string) {
  return host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
}
function edit(element: HTMLInputElement, value: string) {
  act(() => {
    element.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  saveShift.mockReset().mockResolvedValue(undefined);
  saveDay.mockReset().mockResolvedValue(undefined);
  onPendingChange.mockClear();
  vi.useFakeTimers();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("mobile inventory shift view", () => {
  it("chooses the current Vietnamese shift, including the previous business day after midnight", () => {
    const at = (time: string) => dayjs(`2026-12-27T${time}+07:00`);
    expect(getCurrentShiftView(at("09:00:00"))).toBe("1");
    expect(getCurrentShiftView(at("14:00:00"))).toBe("2");
    expect(getCurrentShiftView(at("19:00:00"))).toBe("3");
    expect(getCurrentShiftView(at("00:30:00"))).toBe("3");
    expect(getFnbBusinessDate(at("00:30:00"))).toBe("2026-12-26");
  });
  it("renders only selected shift in three compact columns, all shift values intact", () => {
    render("2");
    expect(input("Coca Cola · Ca 2 · Mở ca").value).toBe("10");
    expect(input("Coca Cola · Ca 2 · Kết ca").value).toBe("");
    expect(host.querySelectorAll("tbody tr:last-child td")).toHaveLength(3);
    expect(host.querySelector("table")!.className).toContain("table-fixed");
    expect(input("Coca Cola · Ca 1 · Mở ca")).toBeNull();
    expect(input("Coca Cola · Nhập thêm cả ngày")).toBeNull();
    render("1");
    expect(input("Coca Cola · Ca 1 · Kết ca").value).toBe("10");
    render("3");
    expect(input("Coca Cola · Ca 3 · Mở ca")).not.toBeNull();
    expect(input("Coca Cola · Ca 3 · Kết ca")).toBeNull();
  });
  it("keeps the shared day fields and full-day view available, admin metrics private", () => {
    render("day");
    expect(input("Coca Cola · Nhập thêm cả ngày").value).toBe("2");
    expect(input("Coca Cola · Ghi chú cả ngày").value).toBe("Ghi chú cũ");
    expect(host.textContent).not.toContain("Lệch:");
    render("day", true);
    expect(host.textContent).toContain("Bán: 2 · Lệch: -1");
    render("all", true);
    expect(host.querySelector("table")!.className).toContain("min-w-[1280px]");
    expect(host.textContent).toContain("Hệ thống bán");
    expect(host.querySelectorAll("tbody tr:last-child td")).toHaveLength(12);
    render("all", false);
    expect(host.textContent).not.toContain("Hệ thống bán");
    expect(host.querySelectorAll("tbody tr:last-child td")).toHaveLength(10);
  });
  it("does not permit edits to locked shifts", () => {
    render("2", false, { ...shifts, 2: { ...shifts[2], locked: true, editable: false } });
    expect(host.querySelectorAll("input")).toHaveLength(0);
    expect(host.textContent).toContain("Đã khóa");
  });
  it("saves the original shift once if staff changes view immediately", async () => {
    render("2");
    edit(input("Coca Cola · Ca 2 · Kết ca"), "7");
    expect(onPendingChange).toHaveBeenLastCalledWith(true);
    // A touch can switch the view before the debounce fires (even without blur).
    render("1");
    await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
    expect(saveShift).toHaveBeenCalledTimes(1);
    expect(saveShift).toHaveBeenCalledWith("coke", 2, "closingCount", 7);
    render("2");
    expect(input("Coca Cola · Ca 2 · Kết ca").value).toBe("7");
  });
  it("saves on blur without waiting and does not duplicate the debounce save", async () => {
    render("2");
    const el = input("Coca Cola · Ca 2 · Kết ca");
    edit(el, "0");
    await act(async () => el.blur());
    expect(saveShift).toHaveBeenCalledWith("coke", 2, "closingCount", 0);
    await act(async () => { await vi.advanceTimersByTimeAsync(1200); });
    expect(saveShift).toHaveBeenCalledTimes(1);
  });
  it("retains input and exposes retry when the API fails", async () => {
    saveShift.mockRejectedValueOnce(new Error("offline"));
    render("2");
    edit(input("Coca Cola · Ca 2 · Kết ca"), "6");
    await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
    expect(input("Coca Cola · Ca 2 · Kết ca").value).toBe("6");
    expect(host.textContent).toContain("Có ô chưa lưu được");
    expect(onPendingChange).toHaveBeenLastCalledWith(true);
    const retry = [...host.querySelectorAll("button")].find((button) => button.textContent === "Thử lưu lại")!;
    await act(async () => retry.click());
    expect(saveShift).toHaveBeenCalledTimes(2);
    expect(saveShift).toHaveBeenLastCalledWith("coke", 2, "closingCount", 6);
    expect(host.textContent).not.toContain("Có ô chưa lưu được");
    expect(onPendingChange).toHaveBeenLastCalledWith(false);
  });
  it("writes shared stock-in to its daily endpoint, not to any shift", async () => {
    render("day");
    const el = input("Coca Cola · Nhập thêm cả ngày");
    edit(el, "4");
    await act(async () => el.blur());
    expect(saveDay).toHaveBeenCalledWith("coke", "totalStockIn", 4);
    expect(saveShift).not.toHaveBeenCalled();
  });
});

describe("inventory variants", () => {
  const variants = [
    { ...item, itemId: "sting-red", itemName: "Sting - Sting dâu" },
    { ...item, itemId: "sting-yellow", itemName: "Sting - Sting vàng" },
    { ...item, itemId: "cozy-peach", itemName: "Trà Cozy - Trà Cozy đào sả" },
    { ...item, itemId: "cozy-mango", itemName: "Trà Cozy - Trà Cozy ô long xoài" },
    { ...item, itemId: "standalone", itemName: "Combo - món lẻ" },
  ];
  it("renders one parent heading, concise child names and original standalone names", () => {
    render("2", false, shifts, variants);
    const names = [...host.querySelectorAll("tbody tr td:first-child")].map((cell) => cell.textContent);
    expect(names).toEqual(["Đồ uống", "Sting", "Dâu", "Vàng", "Trà Cozy", "Đào sả", "Ô long xoài", "Combo - món lẻ"]);
    expect(host.querySelectorAll("input")).toHaveLength(variants.length * 2);
    expect(input("Sting - Sting dâu · Ca 2 · Mở ca")).not.toBeNull();
  });
  it("retains parent context when searching for a single child and saves only its real ID", async () => {
    render("2", false, shifts, variants, "dâu");
    expect(host.textContent).toContain("Sting");
    expect(host.textContent).toContain("Dâu");
    expect(host.textContent).not.toContain("Vàng");
    edit(input("Sting - Sting dâu · Ca 2 · Kết ca"), "5");
    await act(async () => { await vi.advanceTimersByTimeAsync(1100); });
    expect(saveShift).toHaveBeenCalledWith("sting-red", 2, "closingCount", 5);
    expect(saveShift).toHaveBeenCalledTimes(1);
  });
  it("uses the same groups in full-day mode without adding parent inputs", () => {
    render("all", true, shifts, variants, "Trà Cozy");
    expect(host.textContent).toContain("Trà Cozy");
    expect(host.textContent).toContain("Đào sả");
    expect(host.textContent).toContain("Ô long xoài");
    expect(host.querySelectorAll("input[aria-label*='Ghi chú cả ngày']")).toHaveLength(2);
    expect(host.textContent).not.toContain("Sting");
  });
});
