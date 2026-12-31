import { afterEach, expect, it, vi } from "vitest";
import { createAlertQueue } from "./alertAudio";

function setup() {
  vi.useFakeTimers();
  const played: string[] = [];
  const pause = vi.fn();
  const cancel = vi.fn();
  let end = () => {};
  let fail = () => {};
  vi.stubGlobal("Audio", class {
    constructor(private url: string) {}
    pause = pause;
    onended = () => {};
    onerror = () => {};
    play() {
      played.push(this.url);
      end = this.onended;
      fail = this.onerror;
      if (this.url === "stalled") return new Promise<void>(() => {});
      return this.url === "blocked" ? Promise.reject() : Promise.resolve();
    }
  });
  vi.stubGlobal("SpeechSynthesisUtterance", class {
    constructor(public text: string) {}
  });
  vi.stubGlobal("speechSynthesis", {
    getVoices: () => [], cancel,
    speak(u: SpeechSynthesisUtterance) {
      played.push(u.text);
      if (u.text === "long") u.onstart?.(new Event("start") as SpeechSynthesisEvent);
      end = () => u.onend?.(new Event("end") as SpeechSynthesisEvent);
      fail = () => u.onerror?.(new Event("error") as SpeechSynthesisErrorEvent);
    },
  });
  return { queue: createAlertQueue(), played, pause, cancel,
    next: async (error = false) => {
      (error ? fail : end)();
      await vi.advanceTimersByTimeAsync(0);
    },
  };
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("finishes both plays before starting the next alert", async () => {
  const { queue, played, next } = setup();
  queue("a", "fallback");
  queue(undefined, "gift");
  await vi.advanceTimersByTimeAsync(0);
  expect(played).toEqual(["a"]);
  for (let i = 0; i < 4; i++) await next();
  expect(played).toEqual(["a", "a", "gift", "gift"]);
  expect(vi.getTimerCount()).toBe(0);
});

it("falls back only for the failed attempt and releases on speech error or rejection", async () => {
  const { queue, played, next } = setup();
  queue("a", "fallback");
  queue("blocked", "tts");
  await vi.advanceTimersByTimeAsync(0);
  await next(true);
  await next(true);
  await next();
  await next();
  await next();
  expect(played).toEqual(["a", "fallback", "a", "blocked", "tts", "blocked", "tts"]);
});

it("stops stalled audio, cancels speech and discards the backlog on logout", async () => {
  const { queue, played, pause, cancel } = setup();
  queue("quiz");
  queue(undefined, "speech");
  queue("stale");
  await vi.advanceTimersByTimeAsync(60000);
  expect(pause).toHaveBeenCalledTimes(2);
  queue.abort();
  await vi.runAllTimersAsync();
  expect(cancel).toHaveBeenCalledOnce();
  expect(played).toEqual(["quiz", "quiz", "speech"]);
});

it("waits for the last oscillator of each motif and closes both contexts", async () => {
  const { queue, played } = setup();
  const close = vi.fn(async () => {});
  vi.stubGlobal("window", { AudioContext: class {
    resume = async () => {};
    close = close;
  } });
  const endings: OscillatorNode[] = [];
  queue(() => {
    const last = {} as OscillatorNode;
    endings.push(last);
    return last;
  });
  queue("quiz");
  await vi.advanceTimersByTimeAsync(0);
  for (let i = 0; i < 2; i++) {
    expect(endings).toHaveLength(i + 1);
    expect(played).toEqual([]);
    endings[i].onended?.(new Event("ended"));
    await vi.advanceTimersByTimeAsync(0);
  }
  expect(close).toHaveBeenCalledTimes(2);
  expect(played).toEqual(["quiz"]);
  queue.abort();
});

it("releases suspended motifs within two seconds and ignores late resume", async () => {
  const { queue, played } = setup();
  const resumeLater: (() => void)[] = [];
  const close = vi.fn(async () => { throw new Error("already closed"); });
  vi.stubGlobal("window", { AudioContext: class {
    state = "suspended";
    resume = () => new Promise<void>(resolve => resumeLater.push(resolve));
    close = close;
  } });
  const motif = vi.fn(() => ({} as OscillatorNode));
  queue(motif);
  queue("support");
  await vi.advanceTimersByTimeAsync(2000);
  expect(played).toEqual(["support"]);
  expect(close).toHaveBeenCalledTimes(2);
  resumeLater.forEach(resolve => resolve());
  await vi.advanceTimersByTimeAsync(0);
  expect(motif).not.toHaveBeenCalled();
  queue.abort();
});

it("bounds startup for stalled media and speech without shortening active playback", async () => {
  const { queue, played, cancel, next } = setup();
  queue("stalled", "fallback");
  queue("support");
  await vi.advanceTimersByTimeAsync(16000);
  expect(played).toEqual(["stalled", "fallback", "stalled", "fallback", "support"]);
  expect(cancel).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(8000);
  expect(played).toHaveLength(5);
  await next();
  expect(played).toHaveLength(6);
  queue.abort();
});

it("handles resume rejection and lets started speech finish past the startup limit", async () => {
  const { queue, played, cancel, next } = setup();
  vi.stubGlobal("window", { AudioContext: class {
    state = "suspended";
    resume = async () => { throw new Error("blocked"); };
    close = () => { throw new Error("closed"); };
  } });
  const motif = vi.fn(() => ({} as OscillatorNode));
  queue(motif);
  queue(undefined, "long");
  await vi.advanceTimersByTimeAsync(8000);
  expect(motif).not.toHaveBeenCalled();
  expect(played).toEqual(["long"]);
  expect(cancel).not.toHaveBeenCalled();
  await next();
  expect(played).toEqual(["long", "long"]);
  await next();
  expect(vi.getTimerCount()).toBe(0);
});
