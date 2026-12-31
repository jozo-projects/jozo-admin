// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { SUPPORT_BOX_AUDIO_URLS } from "@/constants/supportBoxAudio";
import { useAcknowledgeSupportRequest } from "@/hooks/use-support-requests";
import { RoomEventsProvider } from "./RoomEventsContext";

const mocks = vi.hoisted(() => ({
  ackApi: vi.fn(), active: vi.fn(), connect: vi.fn(), ack: vi.fn(), toast: vi.fn(), created: vi.fn(), noop: vi.fn(),
  user: { _id: "test", role: "staff" } as object | null,
}));
vi.mock("@/hooks/useAuth", () => ({ default: () => ({ user: mocks.user }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }), toast: mocks.toast }));
vi.mock("@/hooks/useSocket", () => ({
  useSocket: () => new Proxy({}, {
    get: (_, name) => name === "onSupportRequestCreated" ? mocks.created :
      name === "onConnect" ? mocks.connect :
      name === "onSupportRequestAcknowledged" ? mocks.ack : mocks.noop,
  }),
}));
vi.mock("@/hooks/use-room-connection-warnings", () => ({
  useRoomConnectionWarnings: () => ({ state: {}, onSocketReady: mocks.noop }),
}));
vi.mock("@/components/modules/RoomConnectionWarnings", () => ({ RoomConnectionWarnings: () => null }));
vi.mock("@/apis/room.apis", () => ({ default: { getPendingOrderNotifications: async () => ({ data: { result: [] } }) } }));
vi.mock("@/apis/supportRequest.apis", () => ({
  default: { getAllActive: mocks.active, acknowledge: mocks.ackApi },
}));

vi.mock("@/utils/billCheckout", () => ({ refreshScheduleBillAndOrder: vi.fn() }));

it.each(["live", "refresh", "http", "unauthorized"])("handles %s requests across reconnect and logout", async mode => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  mocks.user = { _id: "test", role: "staff" };
  if (mode === "unauthorized") mocks.user = { _id: "guest", role: "guest" };
  const a = { requestId: "a", roomId: "1", status: "pending", createdAt: new Date().toISOString() };
  const b = { ...a, requestId: "b", roomId: "2" };
  mocks.active.mockResolvedValue({ data: { result: mode === "refresh" ? [a] : [] } });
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
  let accept!: (id: string) => Promise<unknown>;
  function StaffAction() {
    accept = useAcknowledgeSupportRequest().mutateAsync;
    return null;
  }
  const render = () => root.render(
    createElement(QueryClientProvider, { client },
      createElement(RoomEventsProvider, { children: createElement(StaffAction) })),
  );
  try {
    await act(async () => render());
    expect(mocks.created).toHaveBeenCalledOnce();
    const notify = mocks.created.mock.calls[0][0];
    const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
    if (mode === "http" || mode === "unauthorized") {
      await act(async () => notify(a));
      if (mode === "http") {
        expect(played).toHaveLength(1);
        mocks.ackApi.mockResolvedValue({ data: { result: { ...a, status: "acknowledged" } } });
        await act(async () => { await accept("a"); });
        expect(pause).toHaveBeenCalledOnce();
      } else {
        expect(mocks.active).not.toHaveBeenCalled();
        expect(mocks.toast).not.toHaveBeenCalled();
      }
      await advance(30000);
      expect(played).toHaveLength(mode === "http" ? 1 : 0);
      return;
    }
    if (mode === "refresh") {
      await advance(5000);
      await act(async () => mocks.connect.mock.calls[0][0]());
      await act(async () => notify(a));
      expect(mocks.toast).not.toHaveBeenCalled();
      await advance(4999);
      expect(played).toHaveLength(0);
      await advance(1);
      expect(played).toEqual([SUPPORT_BOX_AUDIO_URLS["1"]]);
      await act(async () => mocks.ack.mock.calls[0][0]({ ...a, status: "acknowledged" }));
      expect(pause).toHaveBeenCalledOnce();
      await advance(30000);
      expect(played).toHaveLength(1);
      return;
    }
    await act(async () => {
      notify(a);
      notify(a);
      notify(b);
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
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
