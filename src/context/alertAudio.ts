import { createContext } from "react";

type Motif = (context: AudioContext) => OscillatorNode;
export type EnqueueAlert = (source?: string | Motif, speech?: string) => void;
export const AlertAudioContext = createContext<EnqueueAlert>(() => {});

// Resolve even if the browser never delivers an end/error event.
function playOnce(signal: AbortSignal, source?: string | Motif, speech?: string) {
  return new Promise<boolean>((resolve) => {
    let cleanup = (_success: boolean) => {};
    let settled = false;
    const finish = (success: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", fail);
      try { cleanup(success); } catch { /* Browser may already have closed the resource. */ }
      resolve(success);
    };
    const fail = () => finish(false);
    const end = () => finish(true);
    // Short motifs must not hold urgent alerts behind an autoplay prompt.
    let timer = setTimeout(fail, typeof source === "function" ? 1_000 : 4_000);
    const started = (duration = 30_000) => {
      if (settled) return;
      clearTimeout(timer);
      timer = setTimeout(fail, duration);
    };
    signal.addEventListener("abort", fail, { once: true });

    try {
      if (typeof source === "function") {
        const Context = window.AudioContext ||
          (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Context) return fail();
        const context = new Context();
        cleanup = () => { void context.close().catch(() => {}); };
        const playMotif = () => {
          if (settled) return;
          started(1_000);
          source(context).onended = end;
        };
        if (context.state === "running") playMotif();
        else void context.resume().then(playMotif).catch(fail);
      } else if (source) {
        const audio = new Audio(source);
        cleanup = (success) => {
          audio.onended = audio.onerror = null;
          if (!success) audio.pause();
        };
        audio.onended = end;
        audio.onerror = fail;
        void audio.play().then(() => started()).catch(fail);
      } else if (speech) {
        const utterance = new SpeechSynthesisUtterance(speech);
        utterance.lang = "vi-VN";
        utterance.voice = speechSynthesis.getVoices().find(
          voice => voice.lang?.toLowerCase().startsWith("vi"),
        ) ?? null;
        cleanup = (success) => {
          utterance.onstart = utterance.onend = utterance.onerror = null;
          if (!success) speechSynthesis.cancel();
        };
        utterance.onstart = () => started();
        utterance.onend = end;
        utterance.onerror = fail;
        speechSynthesis.speak(utterance);
      } else fail();
    } catch { fail(); }
  });
}

export function createAlertQueue() {
  const controller = new AbortController();
  const { signal } = controller;
  let tail = Promise.resolve();
  const enqueue: EnqueueAlert = (source, speech) => {
    tail = tail.then(async () => {
      for (let i = 0; i < 2 && !signal.aborted; i++) {
        const played = await playOnce(signal, source, speech);
        if (!played && source && speech && !signal.aborted) {
          await playOnce(signal, undefined, speech);
        }
      }
    }).catch(() => { /* Audio failure must not block subsequent alerts. */ });
  };
  return Object.assign(enqueue, { abort: () => controller.abort() });
}
