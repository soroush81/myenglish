import { expect, test } from "@playwright/test";
import { chooseVoiceProvider, signIn } from "./helpers";

/**
 * Exercises the real GptLiveEngine (OpenAI's official browser WebRTC helper + TranscriptGrouper) over a
 * genuine WebRTC connection. Only OpenAI itself is replaced: a second RTCPeerConnection in the page plays
 * the GPT-Live server: it answers the SDP offer, streams audio, and speaks the Live event protocol on the
 * data channel. The app's /api/voice/session call is intercepted to return that answer.
 */
test("GPT-Live engine: WebRTC connect, audio, transcripts, mute, usage and close", async ({ page }) => {
  await signIn(page, "/speaking");
  await chooseVoiceProvider(page, "openai");
  await page.goto("/speaking");

  // Install the fake GPT-Live peer in the page.
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__clientEvents = [];
    w.__fakeLive = async (offerSdp: string) => {
      const pc = new RTCPeerConnection();
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const dest = ctx.createMediaStreamDestination();
      osc.connect(dest);
      osc.start();
      dest.stream.getTracks().forEach((t) => pc.addTrack(t, dest.stream));
      let n = 0;
      const send = (ch: RTCDataChannel, e: Record<string, unknown>) => ch.send(JSON.stringify({ event_id: `evt_${++n}`, ...e }));
      pc.ondatachannel = ({ channel }) => {
        channel.onmessage = (m) => {
          const ev = JSON.parse(m.data);
          (w.__clientEvents as unknown[]).push(ev.type);
          if (ev.type === "session.close") {
            send(channel, { type: "session.closed", reason: "close_requested", usage: { seconds: 9 }, session: { id: "live_test" } });
          }
        };
        channel.onopen = () => {
          send(channel, { type: "session.started", session: { id: "live_test" } });
          const words = ["Hey! ", "So what ", "did you do ", "this weekend?"];
          words.forEach((d, i) => setTimeout(() => send(channel, { type: "session.output_transcript.delta", delta: d, start_ms: i * 300, end_ms: i * 300 + 300 }), 50 * i));
          setTimeout(() => send(channel, { type: "session.input_transcript.delta", delta: "I went hiking.", start_ms: 3000, end_ms: 4200 }), 400);
          setTimeout(() => send(channel, { type: "session.usage.updated", usage: { seconds: 5 } }), 500);
        };
      };
      await pc.setRemoteDescription({ type: "offer", sdp: offerSdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await new Promise<void>((resolve) => {
        if (pc.iceGatheringState === "complete") return resolve();
        pc.addEventListener("icegatheringstatechange", () => pc.iceGatheringState === "complete" && resolve());
        setTimeout(resolve, 2000);
      });
      w.__fakePc = pc;
      return pc.localDescription!.sdp;
    };
  });

  const sessionRequests: Record<string, unknown>[] = [];
  const persisted: { url: string; body: Record<string, unknown> }[] = [];
  await page.route("**/api/voice/session", async (route) => {
    const body = route.request().postDataJSON();
    sessionRequests.push(body);
    const answer = await page.evaluate((sdp) => (window as unknown as { __fakeLive: (s: string) => Promise<string> }).__fakeLive(sdp), body.sdp);
    await route.fulfill({
      json: {
        sdp: answer,
        learningSessionId: "33333333-3333-4333-8333-333333333333",
        providerSessionId: "live_test",
        model: "gpt-live-1.1",
        topic: { id: "best-trip", category: "Storytelling" },
        maxSessionSeconds: 1200,
      },
    });
  });
  await page.route("**/api/sessions/*/*", async (route) => {
    persisted.push({ url: route.request().url(), body: route.request().postDataJSON() });
    await route.fulfill({ json: route.request().url().endsWith("/end") ? { recordedSeconds: 2, status: "completed" } : { saved: 1 } });
  });

  await page.getByRole("button", { name: "Start conversation" }).click();

  // Connected: live badge, coach transcript assembled from deltas by the official TranscriptGrouper.
  const transcript = page.getByRole("list", { name: "Conversation transcript" });
  await expect(transcript.getByText("Hey! So what did you do this weekend?")).toBeVisible({ timeout: 15_000 });
  await expect(transcript.getByText("I went hiking.")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole("button", { name: "Mute microphone" })).toBeVisible();
  expect(sessionRequests[0].sdp).toMatch(/^v=0/);
  expect(sessionRequests[0].learningSessionId).toBeUndefined();

  // Remote audio arrived over WebRTC and is attached for playback.
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __fakePc: RTCPeerConnection }).__fakePc.connectionState))
    .toBe("connected");

  // Mute sends the Live protocol event and disables the mic track.
  await page.getByRole("button", { name: "Mute microphone" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __clientEvents: string[] }).__clientEvents)).toContain("session.input_audio.mute");
  await page.getByRole("button", { name: "Unmute microphone" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __clientEvents: string[] }).__clientEvents)).toContain("session.input_audio.unmute");

  // End: graceful session.close, transcript persisted, usage reported from session.closed.
  await page.getByRole("button", { name: "End", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Nice conversation" })).toBeVisible({ timeout: 10_000 });
  expect(await page.evaluate(() => (window as unknown as { __clientEvents: string[] }).__clientEvents)).toContain("session.close");
  const savedTurns = persisted.filter((p) => p.url.endsWith("/turns")).flatMap((p) => p.body.turns as { speaker: string; text: string }[]);
  expect(savedTurns.map((t) => [t.speaker, t.text])).toEqual([
    ["coach", "Hey! So what did you do this weekend?"],
    ["user", "I went hiking."],
  ]);
  const end = persisted.find((p) => p.url.endsWith("/end"));
  expect(end?.body).toMatchObject({ reason: "user_ended", usageSeconds: 9 });
  await expect(page.getByText("Transcript and practice time saved.")).toBeVisible();
});

test("GPT-Live engine: reconnects after a dropped connection and restores the conversation", async ({ page }) => {
  await signIn(page, "/speaking");
  await chooseVoiceProvider(page, "openai");
  await page.goto("/speaking");
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    w.__peers = [];
    w.__fakeLive = async (offerSdp: string, line: string) => {
      const pc = new RTCPeerConnection();
      const ctx = new AudioContext();
      const dest = ctx.createMediaStreamDestination();
      ctx.createOscillator().connect(dest);
      dest.stream.getTracks().forEach((t) => pc.addTrack(t, dest.stream));
      pc.ondatachannel = ({ channel }) => {
        channel.onopen = () =>
          channel.send(JSON.stringify({ event_id: `e_${Math.random()}`, type: "session.output_transcript.delta", delta: line, start_ms: 0, end_ms: 500 }));
      };
      await pc.setRemoteDescription({ type: "offer", sdp: offerSdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await new Promise((r) => setTimeout(r, 300));
      (w.__peers as RTCPeerConnection[]).push(pc);
      return pc.localDescription!.sdp;
    };
  });
  const requests: Record<string, unknown>[] = [];
  await page.route("**/api/voice/session", async (route) => {
    const body = route.request().postDataJSON();
    requests.push(body);
    const line = requests.length === 1 ? "First connection here." : "Welcome back, where were we?";
    const answer = await page.evaluate(([sdp, l]) => (window as unknown as { __fakeLive: (s: string, l: string) => Promise<string> }).__fakeLive(sdp, l), [body.sdp, line] as const);
    await route.fulfill({
      json: { sdp: answer, learningSessionId: "33333333-3333-4333-8333-333333333333", providerSessionId: `live_${requests.length}`, model: "gpt-live-1.1", topic: { id: "x", category: "Debate" }, maxSessionSeconds: 1200 },
    });
  });
  await page.route("**/api/sessions/*/*", (route) => route.fulfill({ json: { saved: 1, recordedSeconds: 1 } }));

  await page.getByRole("button", { name: "Start conversation" }).click();
  const transcript = page.getByRole("list", { name: "Conversation transcript" });
  await expect(transcript.getByText("First connection here.")).toBeVisible({ timeout: 15_000 });

  // The "server" drops the connection.
  await page.evaluate(() => (window as unknown as { __peers: RTCPeerConnection[] }).__peers[0].close());

  await expect(transcript.getByText("Welcome back, where were we?")).toBeVisible({ timeout: 30_000 });
  expect(requests).toHaveLength(2);
  expect(requests[1].learningSessionId).toBe("33333333-3333-4333-8333-333333333333");
  expect(requests[1].history).toEqual([{ speaker: "coach", text: "First connection here." }]);
  await expect(page.getByText("Reconnected. Alex remembers the conversation so far.")).toBeVisible();
});
