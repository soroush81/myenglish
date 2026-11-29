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

## Next
- Phase 2: live voice (GPT-Live WebRTC, `/api/voice/session`, engine abstraction, simulated demo mode, transcript persistence).
- Phase 3: Alex coach + post-session structured analysis.
- Phase 4: daily session runner, Listening Lab, Shadowing, vocabulary + spaced repetition.
- Phase 5: analytics. Phase 6: hardening + full test pass.
