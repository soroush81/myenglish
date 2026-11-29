# English Fluency OS: technical implementation plan

Personal, voice-first American English coach for one B2 → C1/C2 learner (native Persian).

## Verified platform facts (checked 2026-11-29)

The OpenAI and Supabase doc sites were blocked by the build environment's network policy, so the
API surface was verified from the **official `openai` npm SDK v7.65.0 type definitions** (generated
from OpenAI's API spec) and the bundled Next.js 16.4 docs in `node_modules/next/dist/docs`.

| Area | Verified fact | Source |
|---|---|---|
| Voice | GPT-Live models `gpt-live-1`, `gpt-live-1.1` | `openai/resources/live/live.d.ts` `MediaSessionConfig.model` |
| Voice | WebRTC session is created server-side: `POST /v1/live/sessions` with `{ session, transport: { type: "webrtc", sdp } }` → `{ session: { id }, transport: { sdp } }` | `client.live.create`, `LiveCreateParams` |
| Voice | GPT-Live has **no ephemeral client secret**. The server exchanges the SDP, so the API key never reaches the browser | the SDK has no client-secret method under `live`; the browser helper takes an app-owned `exchangeSdp` callback |
| Voice | Browser helper `openai/live/webrtc` → `OpenAILiveWebRTC` (`connect({ exchangeSdp })`, `on(type)`, `send()`, `close()`) | `openai/lib/live/webrtc.d.ts` |
| Voice | Events: `session.started`, `session.input_transcript.delta`, `session.output_transcript.delta`, `session.input_audio.mute/unmute`, `session.close` → `session.closed{reason, usage}`, `session.usage.updated`, `error` | `ClientEvent`/`ServerEvent` unions |
| Voice | `instructions` (≤16,384 tokens, immutable after start), `input` (≤128 text history items), `audio.output.voice` (default `marin`), `wake_policy`, `idle_timeout_s`, `client.data_channel` permissions, `safety_identifier` | `MediaSessionConfig` |
| Voice | Turn-taking and barge-in are handled by the Live model itself; there are no legacy `turn_detection` / `response.cancel` events. **We do not mix in legacy Realtime (`/v1/realtime/*`) endpoints or events** | event unions |
| Analysis | Responses API + Structured Outputs via `client.responses.parse` + `zodTextFormat` | `openai/helpers/zod` |
| Next.js | 16.4: `middleware` renamed to `proxy.ts`; `cacheComponents` opt-in (disabled here because every page is per-user) | bundled docs |

Model names are configured through env vars (`OPENAI_LIVE_MODEL`, `OPENAI_ANALYSIS_MODEL`), and
`/api/health` checks them against `GET /v1/models` at runtime, so we never rely on a hardcoded,
unverified model.

## Architecture

```
Browser (Next.js client)                 Next.js server (Vercel)                 External
─────────────────────────                ───────────────────────                 ────────
VoiceEngine interface ──┐
  GptLiveEngine (WebRTC)│ SDP offer ───▶ POST /api/voice/session  ──auth, rate──▶ OpenAI /v1/live/sessions
  SimulatedEngine (demo)│ ◀── SDP answer   (builds Alex instructions                (API key server-only)
                        │                   from learning memory)
transcript turns ───────┴──────────────▶ POST /api/sessions/:id/turns ─────────▶ Supabase (RLS)
end session ───────────────────────────▶ POST /api/sessions/:id/analyze ──────▶ OpenAI Responses (structured)
                                            → mistakes, vocab, assessments, memory, report
```

- **Auth/data:** Supabase Auth (email + password), `@supabase/ssr` cookies, `src/proxy.ts` refreshes the
  session. All tables carry `user_id` with RLS `user_id = auth.uid()`. The service-role key is not needed by the app.
- **Voice engine abstraction:** `src/lib/voice/engine.ts` defines the provider-neutral interface;
  `gpt-live.ts` implements it and `simulated.ts` is an explicitly labeled demo.
- **No fake data:** dashboards aggregate real rows only; below the minimum sample size they show "insufficient data".
- **Privacy:** raw audio is not stored by default. Audio retention requires explicit consent in Settings.

## Phases

1. **Foundation:** scaffold, design system, UI kit, Supabase clients/auth/proxy, full schema + RLS migration, curriculum model, real-data dashboard, setup screen, tests.
2. **Live voice:** `/api/voice/session` SDP exchange, GPT-Live WebRTC engine, mic/connection/speaking states, mute, interruption, reconnect, transcript, turn persistence, simulated demo engine.
3. **AI coach:** Alex instructions + personalization from memory, post-session structured analysis, mistake taxonomy (error / unnatural / optional / acceptable informal).
4. **Learning engine:** 60-minute daily session runner with real timers + pause/resume, Listening Lab (licensed sources only), Shadowing (record + transcription comparison; no fake phoneme scores), vocabulary bank, SM-2 spaced repetition.
5. **Analytics:** skill trends, weekly/monthly reports, mistake frequency, retention, learning memory.
6. **Testing:** unit, integration, RLS security tests (PGlite), voice engine tests, Playwright responsive tests, production build.
