import { afterEach, expect, it, vi } from "vitest";
import { SUPPORT_BOX_AUDIO_URLS } from "@/constants/supportBoxAudio";
import { createAlertQueue } from "./alertAudio";
import { createSupportReminders } from "./supportReminders";

function setup(muted = false) {
  vi.useFakeTimers();
  const played: string[] = [];
  const pause = vi.fn();
  let finish = () => {};
  vi.stubGlobal("Audio", class {
    constructor(private url: string) {}
    pause = pause;
    onended = () => {};
    async play() {
      played.push(this.url);
      finish = this.onended;
    }
  });
  const queue = createAlertQueue();
  const registry = createSupportReminders(queue, muted);
  const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
  const end = async () => { finish(); await tick(); };
  const request = (id: string, age = 0) => ({
    requestId: id, roomId: id, createdAt: new Date(Date.now() - age).toISOString(),
    status: "pending" as const, expiresAt: new Date(Date.now() + 10000).toISOString(),
  });
  return { queue, registry, tick, end, request, played, pause };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("waits ten seconds after both attempts, then plays one reminder per completion", async () => {
  const { registry, tick, end, request, played, pause } = setup();
  expect(registry.created(request("1"))).toBe(true);
  expect(registry.created(request("1"))).toBe(false);
  await tick(12000);
  await end();
  await tick(11000);
  expect(played).toHaveLength(2);
  await end();
  for (const count of [2, 3]) {
    await tick(9999);
    expect(played).toHaveLength(count);
    await tick(1);
    expect(played).toHaveLength(count + 1);
    if (count === 2) await end();
  }
  registry.stop("1");
  await tick(60000);
  expect(pause).toHaveBeenCalledOnce();
  expect(played).toHaveLength(4);
  expect(vi.getTimerCount()).toBe(0);
});

it("cancels queued and playing requests without interrupting unrelated audio", async () => {
  const { registry, queue, request, played, pause, tick, end } = setup();
  registry.created(request("1"));
  registry.created(request("2"));
  queue("booking");
  await tick();
  registry.stop("2");
  expect(pause).not.toHaveBeenCalled();
  registry.stop("1");
  await tick();
  await end();
  await end();
  expect(played).toEqual([SUPPORT_BOX_AUDIO_URLS["1"], "booking", "booking"]);
  expect(pause).toHaveBeenCalledOnce();
});

it("restores one reminder per room without backlog while another sound is slow", async () => {
  const { registry, queue, request, played, tick, end } = setup();
  const rooms = [request("1"), request("2")];
  registry.reconcile(rooms, {}, 0);
  queue("gift");
  await tick(24000);
  await end();
  await tick(24000);
  await end();
  await end();
  await end();
  expect(played).toEqual(["gift", "gift", SUPPORT_BOX_AUDIO_URLS["1"], SUPPORT_BOX_AUDIO_URLS["2"]]);
  await tick(9999);
  expect(played).toHaveLength(4);
  registry.dispose();
  await tick(20000);
  expect(played).toHaveLength(4);
});

it("enforces the absolute deadline while playing and skips late queued reminders", async () => {
  const { registry, request, played, pause, tick } = setup();
  registry.reconcile([request("1", 105000), request("2", 108000)], {}, 0);
  await tick(14999);
  expect(played).toHaveLength(1);
  expect(pause).not.toHaveBeenCalled();
  await tick(1);
  expect(pause).toHaveBeenCalledOnce();
  await tick(10000);
  expect(played).toHaveLength(1);
  expect(vi.getTimerCount()).toBe(0);
});

it("ignores stale snapshots and cancels when a fresh snapshot removes the request", async () => {
  const { registry, request, tick, pause } = setup();
  registry.created(request("1"));
  await tick();
  registry.reconcile([], { "1": 2 }, 1);
  expect(pause).not.toHaveBeenCalled();
  registry.reconcile([], { "1": 2 }, 2);
  expect(pause).toHaveBeenCalledOnce();
  expect(registry.created(request("1"))).toBe(false);
});

it("never schedules stale, invalid or muted reminders", async () => {
  const { registry, request, tick, played, queue } = setup();
  registry.reconcile([{ ...request("1"), createdAt: "bad" }, request("2", 120000)], {}, 0);
  createSupportReminders(queue, true).created(request("3"));
  await tick(130000);
  expect(played).toEqual([]);
  expect(vi.getTimerCount()).toBe(0);
});
