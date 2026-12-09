// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ControlDownload from "./ControlDownload";

const role = vi.hoisted(() => ({ admin: true }));
const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/utils/http", () => ({ default: api }));
vi.mock("@/hooks/usePermission", () => ({ useIsAdmin: () => role.admin }));
const release = { versionCode: 3, versionName: "3.0", apkUrl: "https://example.com/control.apk", sha256: "abc", sizeBytes: 123 };
const endpoint = "/control-release/admin/upload-jobs";
const id = "cc2dabf2-6d30-4ba9-a46a-b0ea5598b10c";
const job = (overrides: Record<string, unknown> = {}) => ({ uploadId: id, status: "awaiting_file", stage: "receiving", progress: null, message: "Chờ nhận APK.", updatedAt: "2026-12-09T12:00:00.000Z", ...overrides });
const button = (text: string) => [...document.querySelectorAll("button")].find(b => b.textContent?.includes(text))!;
const roots: Array<{ root: Root; host: HTMLDivElement }> = [];
const storage = new Map<string, string>();
beforeEach(() => {
  role.admin = true; storage.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("crypto", { randomUUID: () => id });
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
  api.get.mockImplementation(async (url: string) => ({ data: url === `${endpoint}/current` ? null : url === "/control-release/latest" ? release : { enabled: true, verified: true, release } }));
  api.post.mockImplementation(async (url: string) => ({ data: job(url === endpoint ? {} : { status: "processing", stage: "validating" }) }));
});
afterEach(async () => {
  for (const { root, host } of roots.splice(0)) { await act(async () => root.unmount()); host.remove(); }
  vi.resetAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers();
});
async function mount() {
  const host = document.createElement("div"); document.body.append(host); const root = createRoot(host);
  roots.push({ root, host });
  await act(async () => root.render(createElement(ControlDownload)));
  return host;
}
function selectFile(host: HTMLElement, file = new File(["apk"], "control.apk")) {
  const input = host.querySelector('input[type="file"]')!;
  Object.defineProperty(input, "files", { configurable: true, value: [file] });
  input.dispatchEvent(new Event("change", { bubbles: true }));
  return file;
}
async function start(host: HTMLElement) {
  await act(async () => { selectFile(host); });
  await act(async () => button("Tải lên").click());
  await act(async () => button("Xác nhận tải lên").click());
}

it("lets staff download without admin job requests or upload controls", async () => {
  role.admin = false;
  const host = await mount();
  expect(api.get).toHaveBeenCalledWith("/control-release/latest", expect.anything());
  expect(host.querySelector("a")?.getAttribute("href")).toBe(release.apkUrl);
  expect(host.querySelector('input[type="file"]')).toBeNull();
  expect(api.get).toHaveBeenCalledOnce();
  expect(api.post).not.toHaveBeenCalled();
});

it("allows staff to retry an unavailable published release", async () => {
  role.admin = false;
  api.get.mockRejectedValueOnce(new Error("offline"));
  const host = await mount();
  expect(host.querySelector("a")).toBeNull();
  await act(async () => button("Kiểm tra lại trạng thái").click());
  expect(host.querySelector("a")?.getAttribute("href")).toBe(release.apkUrl);
});

it("does not offer a disabled or unverified admin release for download", async () => {
  api.get.mockImplementation(async (url: string) => ({ data: url.endsWith("current") ? null : { enabled: false, verified: true, release } }));
  const host = await mount();
  expect(host.querySelector("a")).toBeNull();
  expect(host.textContent).toContain("Phát hành đang tắt");
});

it("creates a durable upload ID before sending the APK and only after confirmation", async () => {
  const host = await mount();
  let file!: File;
  await act(async () => { file = selectFile(host); });
  await act(async () => button("Tải lên").click());
  expect(api.post).not.toHaveBeenCalled();
  await act(async () => button("Xác nhận tải lên").click());
  expect(api.post.mock.calls[0]).toEqual([endpoint, { uploadId: id }, expect.anything()]);
  expect(api.post.mock.calls[1][0]).toBe(`${endpoint}/${id}/file`);
  expect(api.post.mock.calls[1][1].get("apk")).toBe(file);
  expect(storage.get("jozo:control-upload:default")).toBe(id);
  expect(host.textContent).toContain("Kiểm tra APK và chữ ký");
  expect(button("Đang phát hành").disabled).toBe(true);
});

it("shows transfer 40% and does not equate 100% with publication", async () => {
  api.post.mockImplementation((url: string) => url === endpoint ? Promise.resolve({ data: job() }) : new Promise(() => {}));
  const host = await mount();
  await start(host);
  const progress = api.post.mock.calls[1][2].onUploadProgress;
  await act(async () => progress({ loaded: 40, total: 100 }));
  expect(host.querySelector("progress")?.value).toBe(40);
  await act(async () => progress({ loaded: 100, total: 100 }));
  expect(host.textContent).toContain("100% — đang chờ máy chủ nhận file, chưa hoàn tất phát hành");
  expect(host.textContent).not.toContain("Đã phát hành Control");
});

it("restores the exact job after reload and shows actual R2 progress", async () => {
  storage.set("jozo:control-upload:default", id);
  api.get.mockImplementation(async (url: string) => ({ data: url === `${endpoint}/${id}` ? job({ status: "processing", stage: "uploading", progress: 62 }) : { enabled: true, release } }));
  const host = await mount();
  expect(api.get).toHaveBeenCalledWith(`${endpoint}/${id}`, expect.anything());
  expect(host.textContent).toContain("Tải APK lên R2: 62%");
  expect(button("Đang phát hành").disabled).toBe(true);
  expect(api.post).not.toHaveBeenCalled();
});

it("polls a processing job until it succeeds and refreshes the download release", async () => {
  vi.useFakeTimers();
  let finished = false;
  api.get.mockImplementation(async (url: string) => ({ data: url === `${endpoint}/current` ? job({ status: "processing", stage: "verifying", progress: 25 }) : url === `${endpoint}/${id}` ? job({ status: "succeeded", stage: "completed", progress: 100, release: { ...release, versionName: "4.0" }, updatedAt: "2026-12-09T12:01:00.000Z" }) : { enabled: true, release: { ...release, versionName: finished ? "4.0" : "3.0" } } }));
  const host = await mount();
  expect(host.textContent).toContain("Xác minh file tải từ R2: 25%");
  finished = true;
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(host.textContent).toContain("Đã phát hành Control 4.0");
  expect(host.textContent).toContain("Phiên bản hiện tại: 4.0");
  expect(api.post).not.toHaveBeenCalled();
});

it("recovers a lost file response by querying its job, without resending the APK", async () => {
  api.post.mockImplementation(async (url: string) => { if (url === endpoint) return { data: job() }; throw new Error("timeout"); });
  api.get.mockImplementation(async (url: string) => ({ data: url === `${endpoint}/current` ? null : url === `${endpoint}/${id}` ? job({ status: "processing", stage: "verifying", progress: 75 }) : { enabled: true, release } }));
  const host = await mount();
  await start(host);
  expect(host.textContent).toContain("Xác minh file tải từ R2: 75%");
  expect(api.post).toHaveBeenCalledTimes(2);
  expect(button("Đang phát hành").disabled).toBe(true);
});

it("shows the backend failure code and permits a new upload only after terminal failure", async () => {
  api.get.mockImplementation(async (url: string) => ({ data: url === `${endpoint}/current` ? job({ status: "failed", stage: "failed", error: { code: "APK_CERT_MISMATCH", message: "Chữ ký APK không đúng." } }) : { enabled: true, release } }));
  const host = await mount();
  expect(host.textContent).toContain("APK_CERT_MISMATCH");
  expect(host.textContent).toContain("Chữ ký APK không đúng.");
  await act(async () => { selectFile(host); });
  expect(button("Tải lên").disabled).toBe(false);
});

it("keeps an unknown outcome locked rather than treating it as failure", async () => {
  api.get.mockImplementation(async (url: string) => ({ data: url === `${endpoint}/current` ? job({ status: "unknown", stage: "publishing", message: "Đang đối chiếu kết quả ghi bản phát hành." }) : { enabled: true, release } }));
  const host = await mount();
  expect(host.querySelector<HTMLInputElement>('input[type="file"]')?.disabled).toBe(true);
  expect(button("Đang phát hành").disabled).toBe(true);
  expect(api.post).not.toHaveBeenCalled();
});

it("resumes an awaiting-file job using the same ID rather than creating another one", async () => {
  api.get.mockImplementation(async (url: string) => ({ data: url === `${endpoint}/current` ? job() : { enabled: true, release } }));
  const host = await mount();
  await act(async () => { selectFile(host); });
  await act(async () => button("Gửi APK cho lượt này").click());
  await act(async () => button("Xác nhận tải lên").click());
  expect(api.post).toHaveBeenCalledOnce();
  expect(api.post.mock.calls[0][0]).toBe(`${endpoint}/${id}/file`);
});

it("reports missing backend job API rather than falling back to an untracked upload", async () => {
  api.get.mockImplementation(async (url: string) => {
    if (url.startsWith(endpoint)) throw { response: { status: 404 } };
    return { data: { enabled: true, release } };
  });
  const host = await mount();
  expect(host.textContent).toContain("Cần triển khai BE mới");
  expect(button("Tải lên").disabled).toBe(true);
  expect(api.post).not.toHaveBeenCalled();
});

it("preserves a proxy 413 error even if the job still awaits a file", async () => {
  api.post.mockImplementation(async (url: string) => { if (url === endpoint) return { data: job() }; throw { response: { status: 413, data: "nginx html" } }; });
  api.get.mockImplementation(async (url: string) => ({ data: url === `${endpoint}/current` ? null : url === `${endpoint}/${id}` ? job() : { enabled: true, release } }));
  const host = await mount();
  await start(host);
  expect(host.textContent).toContain("VPS/proxy từ chối vì tệp quá lớn");
  expect(button("Gửi APK cho lượt này").disabled).toBe(false);
  await act(async () => { selectFile(host); });
  expect(button("Gửi APK cho lượt này").disabled).toBe(false);
});

it("shows a fenced interruption as terminal and allows selecting another APK", async () => {
  api.get.mockImplementation(async (url: string) => ({ data: url === `${endpoint}/current` ? job({ status: "interrupted", stage: "uploading", progress: 33, message: "Máy chủ đã dừng xử lý lượt này." }) : { enabled: true, release } }));
  const host = await mount();
  expect(host.textContent).toContain("Lượt upload đã bị gián đoạn");
  expect(host.querySelector("progress")).toBeNull();
  await act(async () => { selectFile(host); });
  expect(button("Tải lên").disabled).toBe(false);
});

it("finishes from the authoritative job even if the file HTTP response remains pending", async () => {
  vi.useFakeTimers();
  api.get.mockImplementation(async (url: string) => ({ data: url === `${endpoint}/current` ? null : url === `${endpoint}/${id}` ? job({ status: "succeeded", stage: "completed", progress: 100, release: { versionName: "4.0" }, updatedAt: "2026-12-09T12:02:00.000Z" }) : { enabled: true, release } }));
  api.post.mockImplementation((url: string, _body: unknown, config: { signal: AbortSignal }) => url === endpoint ? Promise.resolve({ data: job() }) : new Promise((_resolve, reject) => config.signal.addEventListener("abort", () => reject(new Error("canceled")), { once: true })));
  const host = await mount();
  await start(host);
  expect(button("Đang phát hành").disabled).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(host.textContent).toContain("Đã phát hành Control 4.0");
  expect(host.textContent).not.toContain("Chưa kết nối");
  expect(button("Đang phát hành")).toBeUndefined();
  expect(api.post).toHaveBeenCalledTimes(2);
});

it("does not send an upload after cancellation", async () => {
  const host = await mount();
  await act(async () => { selectFile(host); });
  await act(async () => button("Tải lên").click());
  await act(async () => button("Hủy").click());
  expect(api.post).not.toHaveBeenCalled();
});

it("requires successful status discovery before allowing a new upload", async () => {
  api.get.mockRejectedValue(new Error("offline"));
  const host = await mount();
  expect(host.querySelector<HTMLInputElement>('input[type="file"]')?.disabled).toBe(true);
  expect(button("Tải lên").disabled).toBe(true);
});
