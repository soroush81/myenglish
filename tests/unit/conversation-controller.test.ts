import { describe, expect, it, vi } from "vitest";
import { ConversationController, type ControllerDeps } from "@/lib/voice/conversation-controller";
import { EngineEmitter, VoiceApiError, type ConnectOptions, type VoiceEngine } from "@/lib/voice/engine";

/** Scriptable fake engine standing in for GPT-Live. */
class FakeEngine implements VoiceEngine {
  readonly provider = "fake";
  readonly simulated = false;
  emitter = new EngineEmitter();
  connectCalls: ConnectOptions[] = [];
  muted: boolean[] = [];
  closed = false;
  constructor(private behavior: { fail?: VoiceApiError; sessionId?: string } = {}) {}
  subscribe(l: Parameters<VoiceEngine["subscribe"]>[0]) {
    return this.emitter.subscribe(l);
  }
  async connect(o: ConnectOptions) {
    this.connectCalls.push(o);
    if (this.behavior.fail) throw this.behavior.fail;
    return { learningSessionId: this.behavior.sessionId ?? "11111111-1111-4111-8111-111111111111", maxSessionSeconds: 600, topicLabel: "Debate", model: "gpt-live-1.1" };
  }
  setMuted(m: boolean) {
    this.muted.push(m);
  }
  async close() {
    this.closed = true;
  }
}

function fakeStream() {
  const track = { stop: vi.fn(), enabled: true };
  return { getTracks: () => [track], getAudioTracks: () => [track], track } as unknown as MediaStream & { track: { stop: ReturnType<typeof vi.fn> } };
}

function setup(engines: FakeEngine[], overrides: Partial<ControllerDeps> = {}) {
  const queue = [...engines];
  const calls: { url: string; body: unknown }[] = [];
  const mic = fakeStream();
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init?.body ?? "null")) });
    return new Response(JSON.stringify(url.endsWith("/end") ? { recordedSeconds: 3, status: "completed" } : { saved: 1 }), { status: 200 });
  });
  const deps: ControllerDeps = {
    createEngine: () => queue.shift() ?? new FakeEngine(),
    getMicrophone: async () => mic,
    fetch: fetchMock as unknown as typeof fetch,
    playRemoteAudio: () => () => {},
    meter: () => () => {},
    setTimer: ((fn: () => void) => {
      fn();
      return 0;
    }) as unknown as typeof setTimeout,
    clearTimer: (() => {}) as typeof clearTimeout,
    setTicker: (() => 0) as unknown as typeof setInterval,
    clearTicker: (() => {}) as typeof clearInterval,
    ...overrides,
  };
  return { controller: new ConversationController(deps, false), calls, mic };
}

const seg = (id: string, speaker: "user" | "coach", text: string) => ({ type: "transcript" as const, segment: { id, speaker, text, startMs: 0, endMs: 100, final: true } });

describe("ConversationController", () => {
  it("connects, collects turns, persists them and ends with recorded time", async () => {
    const engine = new FakeEngine();
    const { controller, calls, mic } = setup([engine]);
    await controller.start();
    expect(controller.getSnapshot().phase).toBe("live");
    expect(controller.getSnapshot().topicLabel).toBe("Debate");

    engine.emitter.emit(seg("1", "coach", "What do you think about tipping?"));
    engine.emitter.emit(seg("2", "user", "I think it's complicated."));
    engine.emitter.emit({ type: "usage", seconds: 42 });
    await controller.end();

    const snap = controller.getSnapshot();
    expect(snap.phase).toBe("ended");
    expect(engine.closed).toBe(true);
    expect(mic.track.stop).toHaveBeenCalled(); // microphone released
    const saved = calls.filter((c) => c.url.endsWith("/turns")).flatMap((c) => (c.body as { turns: { index: number }[] }).turns);
    expect(saved.map((t) => t.index)).toEqual([0, 1]); // each turn saved exactly once, in order
    const endCall = calls.find((c) => c.url.endsWith("/end"));
    expect(endCall?.body).toMatchObject({ reason: "user_ended", usageSeconds: 42 });
    expect(snap.summary).toMatchObject({ persisted: true, recordedSeconds: 3, stats: { turns: 2, userTurns: 1 } });
  });

  it("reports microphone permission errors clearly", async () => {
    const { controller } = setup([], {
      getMicrophone: async () => {
        throw Object.assign(new Error("denied"), { name: "NotAllowedError" });
      },
    });
    await controller.start();
    expect(controller.getSnapshot()).toMatchObject({ phase: "error", error: { code: "mic_denied" } });
  });

  it("surfaces setup errors from the server and releases the mic", async () => {
    const { controller, mic } = setup([new FakeEngine({ fail: new VoiceApiError("openai_not_configured", "Needs key", 503) })]);
    await controller.start();
    expect(controller.getSnapshot()).toMatchObject({ phase: "error", error: { code: "openai_not_configured" } });
    expect(mic.track.stop).toHaveBeenCalled();
  });

  it("reconnects after a dropped connection and restores context", async () => {
    const first = new FakeEngine();
    const second = new FakeEngine();
    const { controller } = setup([first, second]);
    await controller.start();
    first.emitter.emit(seg("1", "coach", "Tell me about your trip."));
    first.emitter.emit(seg("2", "user", "We went to Lisbon."));
    first.emitter.emit({ type: "closed", reason: "connection_lost" });
    await vi.waitFor(() => expect(controller.getSnapshot().phase).toBe("live"));

    expect(second.connectCalls[0].learningSessionId).toBe("11111111-1111-4111-8111-111111111111");
    expect(second.connectCalls[0].history).toEqual([
      { speaker: "coach", text: "Tell me about your trip." },
      { speaker: "user", text: "We went to Lisbon." },
    ]);
    // Segment IDs restart after reconnect but turns stay distinct.
    second.emitter.emit(seg("1", "coach", "So, where were we?"));
    expect(controller.getSnapshot().model.turns.map((t) => t.index)).toEqual([0, 1, 2]);
    // Events from the dead connection are ignored.
    first.emitter.emit(seg("9", "user", "ghost"));
    expect(controller.getSnapshot().model.turns).toHaveLength(3);
  });

  it("gives up after repeated failed reconnects and saves the conversation", async () => {
    const fail = () => new FakeEngine({ fail: new VoiceApiError("webrtc_failed", "x", 0) });
    const first = new FakeEngine();
    const { controller, calls } = setup([first, fail(), fail(), fail()]);
    await controller.start();
    first.emitter.emit(seg("1", "user", "Hello"));
    first.emitter.emit({ type: "closed", reason: "connection_lost" });
    await vi.waitFor(() => expect(controller.getSnapshot().phase).toBe("ended"));
    expect(controller.getSnapshot().summary?.reason).toBe("connection_lost");
    expect(calls.some((c) => c.url.endsWith("/end"))).toBe(true);
  });

  it("mutes the engine and zeroes the mic level", async () => {
    const engine = new FakeEngine();
    const { controller } = setup([engine]);
    await controller.start();
    controller.setMuted(true);
    expect(engine.muted).toEqual([true]);
    expect(controller.getSnapshot()).toMatchObject({ muted: true, micLevel: 0 });
  });

  it("ends when the provider session expires", async () => {
    const engine = new FakeEngine();
    const { controller } = setup([engine]);
    await controller.start();
    engine.emitter.emit({ type: "closed", reason: "expired" });
    await vi.waitFor(() => expect(controller.getSnapshot().phase).toBe("ended"));
    expect(controller.getSnapshot().summary?.reason).toBe("expired");
  });
});
