# Handoff for the next session

Read this, `docs/STATUS.md` and `docs/IMPLEMENTATION_PLAN.md` first. Live site: https://myenglish-rose.vercel.app
(Vercel auto-deploys branch `claude/magical-cray-czuxse`, the repo's only branch). The owner writes Persian, reads on a phone.

## Owner's setup (done)
- Supabase: migrations 0001 init, 0002 practice_time, 0003 grants applied. New projects don't auto-grant tables, so
  every new table needs explicit grants in a migration.
- Vercel env: Supabase URL + publishable key, `OPENAI_API_KEY` (no credits on the account), `GEMINI_API_KEY` (free tier).
  The owner chose **Gemini** in Settings, so voice and analysis run on Gemini; OpenAI is only a fallback.

## Done
Phases 1–3 + Gemini provider + **Phase 4A** (vocabulary library, SM-2 spaced repetition `src/lib/learning/srs.ts`, review
API `/api/reviews/:id`, active-recall review UI, Expressions tab with AI suggestions `/api/vocabulary/suggest` and AI usage
check `/api/vocabulary/check`, generic honest practice-time tracking `/api/practice/start` + `/api/practice/:id/progress`
+ `usePracticeTimer`).

## Remaining (in order)
- **4B Daily session runner** (`/session`): 5 blocks (speaking 20 → listening 15 → shadowing 10 → expressions 10 → recall 5).
  Create a `learning_sessions` row of kind `daily` + `session_activities` rows; real per-block timers (reuse
  `practice-clock`), pause/resume, never auto-complete; end-of-day report (8 items in the original brief; reuse
  `session_feedback` data + daily_progress). Note: `/api/practice/:id/progress` currently rejects kind `daily`, so add
  per-activity time recording for daily sessions (record_practice_time accepts any activity).
- **4C Shadowing** (`/shadowing`): reference sentences per focus feature (american_r, flap_t, th, vowels, stress,
  intonation, linking, reductions); play reference audio (browser speechSynthesis en-US, labeled synthetic, or Gemini
  TTS); record with MediaRecorder; transcribe the attempt (Gemini audio understanding via a server route) and compare
  word-level with the target (`pronunciation_attempts.measured_by = 'transcription_match'`); never claim phoneme scores.
  Store audio only if `profiles.audio_retention_consent` (needs a Supabase Storage bucket + migration).
- **4D Listening Lab** (`/listening`): 5 levels; only legally usable audio: public-domain/CC sources with attribution,
  or AI-generated dialogues clearly labeled `is_synthetic`; replay, 0.75×/0.9× speed, sentence-by-sentence, transcript
  toggle, comprehension questions, diagnose misses as vocabulary vs connected speech vs speed (`listening_exercises`).
- **Phase 5 Analytics** (`/progress`): per-skill trends from `skill_assessments` (insufficient-data states), weekly and
  monthly reports, mistake frequency, retention from `review_schedule`, study time from `daily_progress`.
- **Phase 6**: final hardening, full test pass.

## Conventions
- Next.js 16.4 (`proxy.ts`, not middleware; read `node_modules/next/dist/docs` for new APIs). cacheComponents off.
- AI calls: `generateStructured(zodSchema, name, system, prompt, provider)` in `src/lib/server/analysis-llm.ts`.
- Tests: `npm test` (Vitest + PGlite RLS), `npm run test:e2e` (Playwright with `tests/e2e/mock-supabase.mjs`; populated
  fixture via `MOCK_FIXTURE=tests/e2e/fixtures/populated.json`). Run typecheck, lint and build before pushing.
- Never invent data or progress; label AI estimates vs measured values; synthetic audio must be labeled.
