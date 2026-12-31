// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { SUPPORT_BOX_AUDIO_URLS } from "@/constants/supportBoxAudio";
import { RoomEventsProvider } from "./RoomEventsContext";

const mocks = vi.hoisted(() => ({
  toast: vi.fn(), created: vi.fn(), noop: vi.fn(),
  user: { _id: "test", role: "staff" } as object | null,
}));
vi.mock("@/hooks/useAuth", () => ({ default: () => ({ user: mocks.user }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }), toast: mocks.toast }));
vi.mock("@/hooks/useSocket", () => ({
  useSocket: () => new Proxy({}, {
    get: (_, name) => name === "onSupportRequestCreated" ? mocks.created : mocks.noop,
  }),
}));
vi.mock("@/hooks/use-room-connection-warnings", () => ({
  useRoomConnectionWarnings: () => ({ state: {}, onSocketReady: mocks.noop }),
}));
vi.mock("@/components/modules/RoomConnectionWarnings", () => ({ RoomConnectionWarnings: () => null }));
vi.mock("@/apis/room.apis", () => ({ default: { getPendingOrderNotifications: async () => ({ data: { result: [] } }) } }));
vi.mock("@/apis/supportRequest.apis", () => ({
  default: { getAllActive: async () => ({ data: { result: [] } }) },
}));

it("queues two support events, toasts once each and stops on logout", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const played: string[] = [];
  const pause = vi.fn();
  let end = () => {};
  vi.stubGlobal("Audio", class {
    constructor(private url: string) {}
    pause = pause;
    onended = () => {};
    async play() { played.push(this.url); end = this.onended; }
  });
  const root = createRoot(document.createElement("div"));
  const client = new QueryClient();
  const render = () => root.render(
    createElement(QueryClientProvider, { client },
      createElement(RoomEventsProvider, { children: null })),
  );
  try {
    await act(async () => render());
    expect(mocks.created).toHaveBeenCalledOnce();
    const notify = mocks.created.mock.calls[0][0];
    await act(async () => {
      notify({ requestId: "a", roomId: "1" });
      notify({ requestId: "b", roomId: "2" });
    });
    expect(played).toEqual([SUPPORT_BOX_AUDIO_URLS["1"]]);
    for (let i = 0; i < 3; i++) await act(async () => end());
    expect(played).toEqual(["1", "1", "2", "2"].map(id => SUPPORT_BOX_AUDIO_URLS[id]));
    expect(mocks.toast).toHaveBeenCalledTimes(2);
    mocks.user = null;
    await act(async () => render());
    expect(pause).toHaveBeenCalledOnce();
  } finally {
    await act(async () => root.unmount());
    client.clear();
    vi.unstubAllGlobals();
  }
});
