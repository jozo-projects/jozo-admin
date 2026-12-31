import { createContext } from "react";
import type { SupportRequest } from "@/@types/SupportRequest";
import { SUPPORT_BOX_AUDIO_URLS } from "@/constants/supportBoxAudio";
import { SUPPORT_REQUEST_ADMIN_NO_ACTION_MS } from "@/constants/supportRequest";
import type { createAlertQueue } from "./alertAudio";

export const SupportAcknowledgedContext = createContext<(id: string) => void>(() => {});
const REMINDER_MS = 10_000;

export function createSupportReminders(queue: ReturnType<typeof createAlertQueue>, muted: boolean) {
  const active = new Map<string, AbortController>();
  // Remember completed IDs too so a delayed creation cannot undo an acknowledgement.
  const seen = new Map<string, number>();

  function remember(id: string) {
    const now = Date.now();
    for (const [key, until] of seen) {
      if (until > now) break;
      seen.delete(key);
    }
    seen.delete(id);
    seen.set(id, now + SUPPORT_REQUEST_ADMIN_NO_ACTION_MS);
  }

  function stop(id: string) {
    remember(id);
    active.get(id)?.abort();
    active.delete(id);
  }

  function track(request: SupportRequest, initial: boolean) {
    const { requestId: id, roomId, createdAt, status } = request;
    if (!id || !roomId || seen.has(id)) return false;
    remember(id);
    if (status !== "pending") return false;
    const now = Date.now();
    const deadline = Math.min(Date.parse(createdAt), now) + SUPPORT_REQUEST_ADMIN_NO_ACTION_MS;
    if (deadline <= now) return true;
    if (muted) return true;
    // Malformed live events retain the initial alert only. Never invent a reminder window.
    if (!Number.isFinite(deadline) && !initial) return false;

    const controller = new AbortController();
    const { signal } = controller;
    active.set(id, controller);
    let next: ReturnType<typeof setTimeout> | undefined;
    const expiry = Number.isFinite(deadline) ? setTimeout(() => stop(id), deadline - now) : undefined;
    signal.addEventListener("abort", () => {
      clearTimeout(next);
      clearTimeout(expiry);
    }, { once: true });

    function schedule() {
      if (signal.aborted) return;
      if (!Number.isFinite(deadline)) return stop(id);
      if (Date.now() + REMINDER_MS < deadline) {
        next = setTimeout(() => play(1), REMINDER_MS);
      }
    }

    function play(count: 1 | 2) {
      if (signal.aborted || Date.now() >= deadline) return stop(id);
      void queue(SUPPORT_BOX_AUDIO_URLS[roomId.trim()], `Phòng ${roomId} có yêu cầu hỗ trợ mới`,
        { count, signal, deadline }).then(schedule);
    }

    if (initial) play(2);
    else schedule();
    return true;
  }

  return {
    created: (request: SupportRequest) => track(request, true),
    stop,
    reconcile(snapshot: SupportRequest[], revisions: Record<string, number>, revision: number) {
      const pending = new Set<string>();
      for (const request of snapshot) {
        const id = request.requestId;
        if ((revisions[id] ?? 0) > revision) continue;
        if (request.status === "pending") {
          pending.add(id);
          track(request, false);
        } else stop(id);
      }
      for (const id of active.keys()) {
        if ((revisions[id] ?? 0) <= revision && !pending.has(id)) stop(id);
      }
    },
    dispose() { for (const id of active.keys()) stop(id); },
  };
}
