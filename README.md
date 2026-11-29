# English Fluency OS

A personal, voice-first American English coach for one B2 → C1/C2 learner (native Persian).
**Open the site → press Start → speak with Alex → listen → learn → improve.**

- Next.js 16 (App Router, TypeScript, Tailwind 4, shadcn/ui-style components, Lucide)
- Supabase (Postgres + Auth + Row Level Security)
- Live voice via Gemini Live (free tier, WebSocket + ephemeral tokens) or OpenAI GPT-Live (WebRTC); OpenAI Responses API for analysis
- Deploys to Vercel

See [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md) for the verified API facts, architecture and phases,
and [`docs/STATUS.md`](docs/STATUS.md) for what works today.

## Setup

1. **Supabase:** create a project. In the SQL editor, run `supabase/migrations/*.sql` in order (or `npx supabase db push`).
   Under Authentication → URL configuration, add `http://localhost:3000/auth/callback` and your Vercel URL + `/auth/callback`.
2. **Env:** `cp .env.example .env.local` and fill in `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and `GEMINI_API_KEY` (free) and/or `OPENAI_API_KEY`.
3. `npm install && npm run dev`, then open http://localhost:3000 and create your account.

The app shows a **Setup** screen listing anything that's missing.

## Vercel

Import the repo and add the same env vars under Project → Settings → Environment Variables. `OPENAI_API_KEY` must
**not** have a `NEXT_PUBLIC_` prefix. Redeploy after changing env vars.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Production build |
| `npm test` | Unit + database security tests (Vitest, PGlite runs the real migrations with RLS) |
| `npm run test:e2e` | Playwright UI tests, desktop + mobile, against a local mock Supabase |
| `npm run lint` / `npm run typecheck` | ESLint / TypeScript |

## Privacy

Raw voice recordings are **not** stored by default; only transcripts and learning summaries. Audio retention is an
explicit opt-in in Settings, with a consent timestamp. All tables enforce `user_id = auth.uid()` through RLS.
