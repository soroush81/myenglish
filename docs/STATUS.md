# Build status

## Phase 1: Foundation ✅ (2026-11-29)

**Works and is tested**
- Next.js 16.4 + React 19 + TypeScript strict + Tailwind 4, premium light/dark design system, responsive shell
  (desktop sidebar; mobile top bar, drawer and bottom bar with a central Start button).
- shadcn/ui-style component kit (Button, Card, Badge, Progress, Input, Label, Switch, Skeleton, EmptyState). Written by
  hand from shadcn's patterns because the shadcn registry was unreachable from the build environment.
- Supabase: browser/server clients (`@supabase/ssr` 0.12), `proxy.ts` session refresh + route protection (pages → /login, APIs → 401),
  email/password sign-in and sign-up, email-confirmation callback, sign-out, open-redirect-safe `next` param.
- Database migration `supabase/migrations/20261129000001_init.sql`: profiles, learning_sessions, session_activities,
  conversation_turns, session_feedback, mistakes, vocabulary, review_schedule, skill_assessments, daily_progress,
  learning_goals, listening_exercises, pronunciation_attempts, learning_memory, usage_logs. FKs, indexes, timestamps,
  RLS on every table, ownership triggers (no attaching rows to another user's session/items), append-only usage logs,
  profile auto-creation, audio-consent constraint.
- Dashboard from real data only: today's 60-min session with per-block progress, one prominent Start/Continue/Resume button,
  daily progress, weekly streak, speaking + listening progress ("Insufficient data" until 3 assessments), recent mistakes,
  vocabulary learned, upcoming reviews.
- Settings: name, timezone, Persian support level (0–3), daily goal, audio-retention consent (off by default).
- Setup screen listing missing env vars.

**Tests:** 37 unit + database tests (Vitest; PGlite runs the real migration with RLS: cross-user reads, writes, updates,
deletes, ownership hijacking and anonymous access are all blocked), Playwright e2e (3 specs × desktop + Pixel 7, run against
an empty and a populated account; checks sign-in, dashboard, empty states, navigation, no horizontal overflow), lint, typecheck, production build.

**Not verified here:** a live Supabase project and live OpenAI calls. The build environment's network blocks
supabase.com and api.openai.com, so e2e tests run against a local mock of Supabase's HTTP API.

## Phase 2: Live voice ✅ (2026-11-29)

**Works and is tested**
- `POST /api/voice/session`: authenticated GPT-Live WebRTC session creation (`POST /v1/live/sessions`). The server
  exchanges the SDP, so `OPENAI_API_KEY` never reaches the browser. Returns the SDP answer plus session id, topic and
  time allowance. The browser's data channel is restricted to `mute` / `unmute` / `close`, so it can't rewrite
  Alex's instructions.
- Alex's voice instructions (personality, turn length, recasts instead of over-correction, Persian support level,
  topic rotation across 25 scenarios, long-term memory from `learning_memory` + recurring `mistakes`).
- Voice engine abstraction (`src/lib/voice/engine.ts`): `GptLiveEngine` (OpenAI's official `openai/live/webrtc`
  helper + `TranscriptGrouper`) and a clearly labeled `SimulatedEngine` demo (scripted, browser TTS/STT, nothing saved).
- Conversation controller: mic permission (clear errors for denied / missing / busy / insecure), connecting / live /
  reconnecting / ending states, real audio-level indicators for "you're speaking" and "Alex is speaking", mute (track
  disabled + Live mute event), barge-in (native to GPT-Live), automatic reconnect (3 attempts, backoff, waits for the
  network, restores the conversation as text history), session time limit with a 1-minute warning, offline banner.
- Transcript: live, collapsible, scrolls inside its own panel; turns are saved to `conversation_turns` in batches, with
  response latency computed server-side. Turns half-finished when the connection drops are still saved.
- `POST /api/sessions/:id/end`: records practice time through `record_practice_time()` (capped at real elapsed time, so it
  can't be inflated), marks the session completed, and logs usage (provider-reported seconds; cost only if
  `OPENAI_LIVE_USD_PER_MINUTE` is set). Closing the tab saves via `sendBeacon`.
- Limits (from the database, so they work across serverless instances): 4 connects per 2 minutes, daily sessions,
  daily minutes, daily cost.
- `GET /api/health` (+ `?check=models` when signed in): checks the configured model names against the API key.

**Tests:** 58 unit + database tests, and 16 Playwright e2e tests, including **real WebRTC tests of the GPT-Live
engine**: a second in-browser peer plays the OpenAI server (SDP answer, audio track, Live events on the data channel)
to verify connecting, transcripts, mute events, graceful close with usage, and reconnecting with restored history.

**Not verified here (needs your key):** an actual call to OpenAI's `/v1/live/sessions` and GPT-Live's real voice
behavior. OpenAI's hosts are blocked in this build environment.

**New migration:** apply `supabase/migrations/20261129000002_practice_time.sql`.

## Gemini Live voice provider ✅ (2026-11-29)

Free-tier alternative to GPT-Live, chosen in Settings (or automatically when only `GEMINI_API_KEY` is set).
- `POST /api/voice/gemini-token`: single-use ephemeral token (Google's official `@google/genai` SDK, `authTokens.create`,
  v1alpha). It locks the model and full Live config (Alex's instructions, audio output, transcription, session
  resumption), so the browser can't change them; it must be used within 60 s. `GEMINI_API_KEY` never reaches the browser.
- Model is auto-selected from the key's own model list (models supporting `bidiGenerateContent`, native audio
  preferred), or pinned with `GEMINI_LIVE_MODEL`. `/api/health?check=models` shows the choice.
- `GeminiLiveEngine`: WebSocket via the official web SDK (constrained endpoint); mic → 16 kHz PCM AudioWorklet →
  `sendRealtimeInput`; 24 kHz PCM playback scheduled gaplessly; instant stop on `interrupted` (barge-in); transcripts from
  input/output transcription; mute → `audioStreamEnd`; `goAway` / connection-time limit → seamless reconnect using the
  session-resumption handle (falls back to transcript history).
- Shared server prep (`src/lib/server/voice-session.ts`) so limits, memory and session rows are identical for both providers.

**Verified:** Google's real token and model-list endpoints respond (checked with an invalid key, so the error mapping matches the
real response). Browser e2e test of the real engine against a Live-protocol WebSocket server (setup, mic upload, audio,
transcripts, barge-in, mute, resumption, reconnect, save).
**Not verified here:** a real conversation with Gemini (needs your key) and free-tier quotas.

## Phase 3: AI coach feedback ✅ (2026-11-29)

**Works and is tested**
- `POST /api/sessions/:id/analyze`, a separate post-session pipeline that's idempotent per session:
  1. **Measured metrics** (no AI): learner words/turns, words per turn, longest turn, talk share, lexical variety,
     median response latency (approximate), fillers, repeated phrases. Analysis is refused below 3 turns / 40 words
     ("insufficient", never guessed).
  2. **Structured AI analysis** (zod schema → OpenAI Structured Outputs, or Gemini JSON-schema mode trimmed to the subset the SDK
     documents; validated, one repair retry). Uses the learner's chosen provider and **falls back** to the other on
     no-credit/quota/availability errors. Gemini text model auto-selected (or `GEMINI_ANALYSIS_MODEL`).
  3. Scores: fluency, grammar, vocabulary range, naturalness, coherence, elaboration, each with an evidence rationale.
     Mistakes: original / corrected / natural American alternative / explanation (+ Persian per support level) /
     practice exercise, labeled error · unnatural · optional · fine-informally; transcription artifacts and dialect
     differences are explicitly excluded; pronunciation is not claimed.
  4. **Persistence plan** (pure, tested): recurring mistakes increment `occurrences` via stable `pattern_key`; new errors and
     unnatural phrasing plus new expressions get spaced-repetition reviews; correct use of known expressions counts as
     active use; skill assessments (low/medium confidence only, never high from one conversation); response speed only
     when measured; long-term memory (recurring mistakes, preferences, recent topics) that Alex reads before the next
     conversation.
- Feedback report UI after each conversation and on **History** (list, recurring mistakes, detail with transcript).

**Tests:** 90 unit tests (metrics, plan, prompt, schema subset, provider fallback/repair, PCM, engines, controller, RLS…) and 17
browser tests, including the full Gemini flow ending in the rendered feedback report.
**Not verified here:** real analysis output quality (needs your Gemini key on Vercel).

## Phase 4A: Vocabulary + spaced repetition ✅ (2026-11-29)
- Library (search, type/mastery filters, add, delete), Review tab (active recall: produce the expression from its meaning,
  or fix your own past mistake; typed-answer check; Again/Hard/Good/Easy), Expressions tab (AI suggestions tailored to
  memory, saved with a review; "use it in your own sentence" with an AI check that counts real active use).
- SM-2 scheduling from actual recall; failing items return in 10 minutes; priority boosts items you keep failing and
  recurring mistakes; mastery after surviving a 3-week interval; mastered mistakes are marked resolved.
- Honest practice time for non-voice activities: counts only while visible, not paused and recently active; server caps at
  real elapsed time. Tests: 97 unit, plus vocabulary e2e (desktop + mobile).

## Phase 4B: Daily session runner ✅ (2026-11-29)
- `/session`: guided 60-minute flow with a 5-block stepper (speaking 20 → listening 15 → shadowing 10 → expressions 10 →
  recall 5). Opens at the first incomplete block; each block embeds the real activity (Alex conversation, Expressions,
  Review). Block progress = time actually recorded today; nothing is auto-completed. Pause/Resume stops the practice
  clock for non-voice blocks (voice blocks use mute/end). Listening and Shadowing show an honest "not available yet".
- Daily report (8 parts: practiced, mistakes, expressions, speaking, listening, weak areas, review, tomorrow's topic)
  built only from today's stored records; empty sections say so.

## Phase 4C: Shadowing ✅ (2026-11-29)
- `/shadowing` (also block 3 of the daily session): 10 General American features (American R, flap T, TH, vowels, word and
  sentence stress, intonation, rhythm, linking, reductions), 40 original sentences with highlighted focus words and tips.
- Reference audio = the browser's synthetic en-US voice (labeled; normal + slow). Record with MediaRecorder (max 15 s),
  replay yourself, then **Check**: `/api/shadowing/attempt` transcribes verbatim with Gemini (audio processed in memory,
  never stored) and compares word by word in code (LCS alignment, contraction/reduction aware) → % of words understood,
  substituted/missed words, feature-specific tips; saved to `pronunciation_attempts` (`transcription_match`).
  Explicitly not a phoneme analysis.
- Settings text fixed: recording storage isn't built, so audio is never stored either way.

## Phase 4D: Listening Lab ✅ (2026-11-29)
- `/listening` (also block 2 of the daily session): 5 levels (clear → natural speed → fast informal with reductions →
  3 speakers → interview/podcast/debate/humor). Each exercise is an **original AI-written dialogue** read by the browser's
  synthetic voices (distinct voice per speaker), stored with `is_synthetic = true` and that attribution, and labeled
  "AI-written · synthetic voices" in the UI. No third-party or "authentic" recordings are claimed.
- Play all or line by line (sentence mode), 0.75×/0.9×/1× speed, replay count, transcript hidden by default (use is
  recorded), 4–6 comprehension questions (gist/detail/inference/expression), answer-line replay, the learner's own
  diagnosis per miss (vocabulary / connected speech / speed), server-side scoring, low-confidence listening assessment,
  listening-difficulty memory, save expressions to the library.
- **Limitation:** authentic, licensed American audio (public-domain/CC with attribution) isn't integrated yet; the
  synthetic voices also don't model real connected speech as well as human speakers.

## Phase 5: Progress analytics ✅ (2026-11-29)
- `/progress` with Week / Month reports: study time (vs previous period), daily consistency, review recall, listening
  accuracy; stacked daily study-time chart (legend, per-day tooltip, table view); 7 skill tracks (fluency, listening,
  pronunciation intelligibility, vocabulary activation, grammar, naturalness, response speed) with 90-day trends and
  CEFR reference lines, each labeled with its data source, "insufficient data" below 3 measurements; consistency;
  mistake frequency by category + most frequent; vocabulary mastery distribution, active use, listening by level.
- Activity colors switched to the validated categorical palette (dataviz validator: CVD ΔE ≥ 11 in light and dark;
  light-mode contrast relief via legend + table view). Pure aggregations in `src/lib/learning/progress.ts` (tested).

## Phase 6: Hardening + final tests ✅ (2026-11-29)
- **Security:** every API route requires a signed-in user (health exposes booleans only); `npm audit` reports 0 production
  vulnerabilities; per-user AI text limits (60/hour, 400/day; `AI_TEXT_PER_HOUR` / `AI_TEXT_PER_DAY`) on analysis,
  suggestions, usage checks, listening generation and shadowing transcription, on top of the existing voice limits;
  keys stay server-side (OpenAI SDP exchange, Gemini single-use locked tokens); RLS + explicit grants tested in PGlite.
- **Resilience:** app error boundary (retry), loading skeleton, 404 page; Gemini text-model fallback on quota errors.
- **Accessibility:** axe (WCAG 2 A/AA) on 11 pages with empty and populated data, desktop and mobile: no serious/critical
  violations. Fixed progressbar names and light-mode status-color contrast.
- **Final test totals:** 115 unit/DB tests; Playwright: 31 (empty account) + 32 (populated account) across desktop,
  Pixel 7 and the real-WebRTC/WebSocket engine project; typecheck, lint and production build clean.

## Gemini TTS voices ✅ (2026-11-29)
- Listening: full dialogues are spoken by Gemini TTS in two-speaker mode (style prompt per level); speed buttons change
  playback rate (pitch preserved); audio is fetched once per exercise. Line-by-line replay and 3-speaker dialogues
  (Level 4) still use browser voices because the model supports exactly 2 speakers.
- Shadowing: reference sentences use a natural Gemini voice (cached per sentence; "Slow" = 0.75×).
- TTS model auto-selected from the key's list (stable, then lite, then preview), with fallback on quota; voices default to
  `Kore,Puck` (`GEMINI_TTS_VOICES`). Verified against the real endpoint (invalid key): the request shape is accepted on
  v1alpha/v1beta (v1 rejects `speechConfig`; the app uses v1alpha). Automatic fallback to browser voices with a visible note.
- TTS calls count toward the AI text limits.

## Known limitations
- Listening uses AI-written dialogues with synthetic browser voices (labeled); authentic licensed recordings aren't
  integrated. Shadowing measures intelligibility via transcription, not phonemes. Saving recordings (with consent) isn't built.
- Model availability and free-tier quotas depend on the owner's Gemini/OpenAI accounts; `/api/health?check=models` shows them.
- Dev-only gotcha: the Next dev server can serve stale CSS after token changes; delete `.next` (production builds are fine).

See `docs/HANDOFF.md` for what's next.

## Next
- Phase 4: daily session runner, Listening Lab, Shadowing, vocabulary + spaced repetition.
- Phase 5: analytics. Phase 6: hardening + full test pass.
