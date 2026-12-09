// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import ControlDownload from "./ControlDownload";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/utils/http", () => ({ default: api }));
vi.mock("@/hooks/usePermission", () => ({ useIsAdmin: () => true }));
const release = { versionCode: 3, versionName: "3.0", apkUrl: "https://example.com/control.apk", sha256: "abc", sizeBytes: 123 };
const button = (text: string) => [...document.querySelectorAll("button")].find(b => b.textContent?.includes(text))!;
function selectFile(host: HTMLElement) {
  const file = new File(["apk"], "control.apk", { type: "application/vnd.android.package-archive" });
  const input = host.querySelector('input[type="file"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  input.dispatchEvent(new Event("change", { bubbles: true }));
  return file;
}
afterEach(() => { vi.resetAllMocks(); vi.unstubAllGlobals(); });

it("reads current Control release and uploads a selected APK only after confirmation", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  api.get.mockResolvedValue({ data: { enabled: true, release } });
  api.post.mockResolvedValue({ data: { enabled: true, release: { ...release, versionName: "4.0" } } });
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  try {
    await act(async () => root.render(createElement(ControlDownload)));
    expect(api.get).toHaveBeenCalledWith("/control-release/admin", expect.anything());
    expect(host.textContent).toContain("3.0");
    expect(host.querySelector("a")?.getAttribute("href")).toBe(release.apkUrl);
    let file: File;
    await act(async () => { file = selectFile(host); });
    await act(async () => button("Tải lên").click());
    expect(api.post).not.toHaveBeenCalled();
    await act(async () => button("Xác nhận tải lên").click());
    expect(api.post).toHaveBeenCalledOnce();
    expect(api.post.mock.calls[0][0]).toBe("/control-release/admin/upload");
    expect(api.post.mock.calls[0][1].get("apk")).toBe(file!);
    expect(host.textContent).toContain("4.0");
  } finally { await act(async () => root.unmount()); host.remove(); }
});

it("shows unavailable status and no stale download when reading fails", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  api.get.mockRejectedValue(new Error("offline"));
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  try {
    await act(async () => root.render(createElement(ControlDownload)));
    expect(host.textContent).toContain("Không thể tải trạng thái");
    expect(host.querySelector("a")).toBeNull();
  } finally { await act(async () => root.unmount()); host.remove(); }
});

it("shows uncertain upload and requires a fresh status read before another upload", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  api.get.mockResolvedValue({ data: { enabled: true, release } });
  api.post.mockRejectedValue(new Error("timeout"));
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  try {
    await act(async () => root.render(createElement(ControlDownload)));
    await act(async () => { selectFile(host); });
    await act(async () => button("Tải lên").click());
    await act(async () => button("Xác nhận tải lên").click());
    expect(host.textContent).toContain("Chưa xác định được kết quả");
    expect(host.querySelector("a")).toBeNull();
    expect(button("Tải lên")).toBeUndefined();
    await act(async () => button("Kiểm tra lại trạng thái").click());
    expect(api.get).toHaveBeenCalledTimes(2);
    expect(host.textContent).toContain("3.0");
  } finally { await act(async () => root.unmount()); host.remove(); }
});

it("shows disabled and empty state and cancellation sends no upload", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  api.get.mockResolvedValue({ data: { enabled: false, release: null } });
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  try {
    await act(async () => root.render(createElement(ControlDownload)));
    expect(host.textContent).toContain("Phát hành đang tắt");
    expect(host.textContent).toContain("Chưa có phiên bản Control");
    await act(async () => { selectFile(host); });
    await act(async () => button("Tải lên").click());
    await act(async () => button("Hủy").click());
    expect(api.post).not.toHaveBeenCalled();
  } finally { await act(async () => root.unmount()); host.remove(); }
});
