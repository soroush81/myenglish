-- English Fluency OS: initial schema
-- Every row belongs to one auth user; RLS restricts all access to the owner.
-- Raw audio is never stored here. Optional audio paths require explicit consent (profiles.audio_retention_consent).


-- ───────────────────────── helpers ─────────────────────────
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ───────────────────────── profiles ─────────────────────────
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  native_language text not null default 'fa',
  target_accent text not null default 'General American',
  current_level text not null default 'B2' check (current_level in ('A1','A2','B1','B2','C1','C2')),
  target_level text not null default 'C1' check (target_level in ('B2','C1','C2')),
  daily_goal_minutes int not null default 60 check (daily_goal_minutes between 10 and 240),
  -- 0 = English only, 3 = generous Persian explanations. Reduced gradually.
  persian_support_level smallint not null default 2 check (persian_support_level between 0 and 3),
  timezone text not null default 'UTC',
  audio_retention_consent boolean not null default false,
  audio_consent_at timestamptz,
  conversation_preferences jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint audio_consent_timestamp check (not audio_retention_consent or audio_consent_at is not null)
);

create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create a profile automatically for each new auth user.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name, timezone)
  values (
    new.id,
    nullif(new.raw_user_meta_data ->> 'display_name', ''),
    coalesce(nullif(new.raw_user_meta_data ->> 'timezone', ''), 'UTC')
  )
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────────────────── learning_sessions ─────────────────────────
create table public.learning_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  session_date date not null,
  kind text not null default 'daily' check (kind in ('daily','speaking','listening','shadowing','expressions','recall')),
  status text not null default 'planned' check (status in ('planned','active','paused','completed','abandoned')),
  plan jsonb not null default '{}'::jsonb,
  topic text,
  started_at timestamptz,
  ended_at timestamptz,
  active_seconds int not null default 0 check (active_seconds >= 0),
  voice_provider text,
  voice_model text,
  provider_session_id text,
  is_simulated boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index learning_sessions_user_date_idx on public.learning_sessions (user_id, session_date desc);
create trigger learning_sessions_updated_at before update on public.learning_sessions
  for each row execute function public.set_updated_at();

-- Per-block time tracking inside a session (speaking / listening / shadowing / expressions / recall).
create table public.session_activities (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.learning_sessions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  activity text not null check (activity in ('speaking','listening','shadowing','expressions','recall')),
  position smallint not null,
  planned_seconds int not null check (planned_seconds > 0),
  active_seconds int not null default 0 check (active_seconds >= 0),
  status text not null default 'pending' check (status in ('pending','active','paused','completed','skipped')),
  last_resumed_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (session_id, activity)
);
create index session_activities_user_idx on public.session_activities (user_id, created_at desc);
create trigger session_activities_updated_at before update on public.session_activities
  for each row execute function public.set_updated_at();

-- ───────────────────────── conversation_turns ─────────────────────────
create table public.conversation_turns (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.learning_sessions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  turn_index int not null check (turn_index >= 0),
  speaker text not null check (speaker in ('user','coach')),
  text text not null check (length(text) <= 20000),
  started_ms int,
  ended_ms int,
  -- Gap between the coach finishing and the learner starting (ms); null when unknown.
  response_latency_ms int,
  created_at timestamptz not null default now(),
  unique (session_id, turn_index)
);
create index conversation_turns_user_idx on public.conversation_turns (user_id, created_at desc);

-- ───────────────────────── session_feedback ─────────────────────────
create table public.session_feedback (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique references public.learning_sessions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  summary text not null,
  scores jsonb not null default '{}'::jsonb,
  report jsonb not null,
  schema_version int not null default 1,
  model text,
  created_at timestamptz not null default now()
);
create index session_feedback_user_idx on public.session_feedback (user_id, created_at desc);

-- ───────────────────────── mistakes ─────────────────────────
create table public.mistakes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  session_id uuid references public.learning_sessions (id) on delete set null,
  category text not null check (category in ('grammar','vocabulary','unnatural_phrasing','style','pronunciation','discourse')),
  -- Distinguishes real errors from unnatural phrasing, optional style and acceptable informal speech.
  severity text not null check (severity in ('error','unnatural','optional','acceptable_informal')),
  original_text text not null,
  corrected_text text not null,
  natural_alternative text,
  explanation text not null,
  explanation_fa text,
  practice_exercise text,
  -- Normalized key so recurring mistakes are counted together (e.g. "article:missing_the").
  pattern_key text not null,
  occurrences int not null default 1 check (occurrences >= 1),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index mistakes_user_recent_idx on public.mistakes (user_id, last_seen_at desc);
create index mistakes_user_pattern_idx on public.mistakes (user_id, pattern_key);

-- ───────────────────────── vocabulary ─────────────────────────
create table public.vocabulary (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  expression text not null check (length(expression) between 1 and 200),
  kind text not null check (kind in ('expression','phrasal_verb','idiom','collocation','slang','reaction','sentence_pattern')),
  meaning text not null,
  meaning_fa text,
  example text,
  context text,
  register text not null default 'neutral' check (register in ('formal','neutral','informal','slang')),
  difficulty text not null default 'B2' check (difficulty in ('B1','B2','C1','C2')),
  source text not null default 'manual' check (source in ('conversation','listening','expressions','shadowing','manual')),
  source_session_id uuid references public.learning_sessions (id) on delete set null,
  learned_at timestamptz not null default now(),
  mastery_status text not null default 'new' check (mastery_status in ('new','learning','reviewing','mastered')),
  -- Evidence of active use in the learner's own speech (from transcripts), not just recognition.
  active_use_count int not null default 0 check (active_use_count >= 0),
  failed_use_count int not null default 0 check (failed_use_count >= 0),
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index vocabulary_user_expression_uniq on public.vocabulary (user_id, lower(expression));
create index vocabulary_user_learned_idx on public.vocabulary (user_id, learned_at desc);
create trigger vocabulary_updated_at before update on public.vocabulary
  for each row execute function public.set_updated_at();

-- ───────────────────────── review_schedule (spaced repetition) ─────────────────────────
create table public.review_schedule (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  vocabulary_id uuid references public.vocabulary (id) on delete cascade,
  mistake_id uuid references public.mistakes (id) on delete cascade,
  ease_factor numeric(4,2) not null default 2.50 check (ease_factor between 1.30 and 3.00),
  interval_days int not null default 0 check (interval_days >= 0),
  repetitions int not null default 0 check (repetitions >= 0),
  lapses int not null default 0 check (lapses >= 0),
  due_at timestamptz not null default now(),
  last_reviewed_at timestamptz,
  last_grade smallint check (last_grade between 0 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint review_exactly_one_item check (num_nonnulls(vocabulary_id, mistake_id) = 1)
);
create unique index review_schedule_vocab_uniq on public.review_schedule (vocabulary_id) where vocabulary_id is not null;
create unique index review_schedule_mistake_uniq on public.review_schedule (mistake_id) where mistake_id is not null;
create index review_schedule_user_due_idx on public.review_schedule (user_id, due_at);
create trigger review_schedule_updated_at before update on public.review_schedule
  for each row execute function public.set_updated_at();

-- ───────────────────────── skill_assessments ─────────────────────────
create table public.skill_assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  session_id uuid references public.learning_sessions (id) on delete set null,
  skill text not null check (skill in (
    'speaking_fluency','listening_comprehension','pronunciation','vocabulary_activation',
    'grammar_accuracy','naturalness','response_speed')),
  score numeric(5,2) not null check (score between 0 and 100),
  -- How the score was measured; pronunciation scores never claim phoneme-level measurement.
  method text not null check (method in ('transcript_analysis','listening_quiz','pronunciation_transcription_match','recall_review','timing_measurement')),
  confidence text not null default 'medium' check (confidence in ('low','medium','high')),
  sample_size int not null default 1 check (sample_size >= 1),
  evidence jsonb not null default '{}'::jsonb,
  assessed_at timestamptz not null default now()
);
create index skill_assessments_user_skill_idx on public.skill_assessments (user_id, skill, assessed_at desc);

-- ───────────────────────── daily_progress ─────────────────────────
create table public.daily_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  progress_date date not null,
  speaking_seconds int not null default 0 check (speaking_seconds >= 0),
  listening_seconds int not null default 0 check (listening_seconds >= 0),
  shadowing_seconds int not null default 0 check (shadowing_seconds >= 0),
  expressions_seconds int not null default 0 check (expressions_seconds >= 0),
  recall_seconds int not null default 0 check (recall_seconds >= 0),
  total_seconds int generated always as
    (speaking_seconds + listening_seconds + shadowing_seconds + expressions_seconds + recall_seconds) stored,
  goal_seconds int not null default 3600 check (goal_seconds > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, progress_date)
);
create trigger daily_progress_updated_at before update on public.daily_progress
  for each row execute function public.set_updated_at();

-- ───────────────────────── learning_goals ─────────────────────────
create table public.learning_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null,
  description text,
  skill text,
  target_value numeric,
  status text not null default 'active' check (status in ('active','achieved','archived')),
  target_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index learning_goals_user_idx on public.learning_goals (user_id, status);
create trigger learning_goals_updated_at before update on public.learning_goals
  for each row execute function public.set_updated_at();

-- ───────────────────────── listening_exercises ─────────────────────────
create table public.listening_exercises (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  session_id uuid references public.learning_sessions (id) on delete set null,
  -- Only legally accessible, attributed sources. Generated (TTS) audio must be labeled as such.
  source_id text not null,
  source_title text not null,
  source_url text,
  source_license text not null,
  attribution text not null,
  is_synthetic boolean not null default false,
  level smallint not null check (level between 1 and 5),
  transcript text,
  questions jsonb not null default '[]'::jsonb,
  answers jsonb not null default '[]'::jsonb,
  score numeric(5,2) check (score between 0 and 100),
  -- [{ text, type: vocabulary|connected_speech|speed|other, note }]
  misunderstandings jsonb not null default '[]'::jsonb,
  playback_rate numeric(3,2) not null default 1.00 check (playback_rate between 0.5 and 1.5),
  replays int not null default 0 check (replays >= 0),
  used_transcript boolean not null default false,
  started_at timestamptz not null default now(),
  completed_at timestamptz
);
create index listening_exercises_user_idx on public.listening_exercises (user_id, started_at desc);

-- ───────────────────────── pronunciation_attempts ─────────────────────────
create table public.pronunciation_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  session_id uuid references public.learning_sessions (id) on delete set null,
  target_text text not null,
  focus_feature text not null check (focus_feature in (
    'american_r','flap_t','th','vowels','word_stress','sentence_stress','intonation','rhythm','linking','reductions')),
  recognized_text text,
  match_ratio numeric(4,3) check (match_ratio between 0 and 1),
  -- How feedback was produced. We do not claim phoneme-level measurement.
  measured_by text not null check (measured_by in ('transcription_match','ai_audio_review','self_assessment')),
  feedback jsonb not null default '{}'::jsonb,
  self_rating smallint check (self_rating between 1 and 5),
  -- Only set when the learner consented to audio retention.
  audio_path text,
  created_at timestamptz not null default now()
);
create index pronunciation_attempts_user_idx on public.pronunciation_attempts (user_id, created_at desc);

-- ───────────────────────── learning_memory (long-term personalization) ─────────────────────────
create table public.learning_memory (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  memory_type text not null check (memory_type in (
    'recurring_mistake','difficult_sound','weak_vocab_area','listening_difficulty',
    'preference','recent_topic','mastered_expression','assessment_note')),
  content text not null check (length(content) <= 1000),
  key text not null,
  weight numeric(5,2) not null default 1.0,
  source_session_id uuid references public.learning_sessions (id) on delete set null,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, memory_type, key)
);
create index learning_memory_user_idx on public.learning_memory (user_id, memory_type, weight desc);
create trigger learning_memory_updated_at before update on public.learning_memory
  for each row execute function public.set_updated_at();

-- ───────────────────────── usage_logs (rate limiting + cost monitoring) ─────────────────────────
create table public.usage_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null,
  operation text not null,
  model text,
  session_id uuid references public.learning_sessions (id) on delete set null,
  units jsonb not null default '{}'::jsonb,
  estimated_cost_usd numeric(10,4),
  status text not null default 'ok' check (status in ('ok','error','rejected')),
  error_code text,
  created_at timestamptz not null default now()
);
create index usage_logs_user_time_idx on public.usage_logs (user_id, created_at desc);

-- ───────────────────────── Row Level Security ─────────────────────────
alter table public.profiles enable row level security;
create policy "profiles: owner reads" on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "profiles: owner updates" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy "profiles: owner inserts" on public.profiles for insert to authenticated with check (id = (select auth.uid()));

do $$
declare t text;
begin
  foreach t in array array[
    'learning_sessions','session_activities','conversation_turns','session_feedback','mistakes',
    'vocabulary','review_schedule','skill_assessments','daily_progress','learning_goals',
    'listening_exercises','pronunciation_attempts','learning_memory'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "%s: owner selects" on public.%I for select to authenticated using (user_id = (select auth.uid()))', t, t);
    execute format('create policy "%s: owner inserts" on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t, t);
    execute format('create policy "%s: owner updates" on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t, t);
    execute format('create policy "%s: owner deletes" on public.%I for delete to authenticated using (user_id = (select auth.uid()))', t, t);
  end loop;
end $$;

-- Usage logs are append-only for the user (no update/delete), so limits can't be reset from the client.
alter table public.usage_logs enable row level security;
create policy "usage_logs: owner selects" on public.usage_logs for select to authenticated using (user_id = (select auth.uid()));
create policy "usage_logs: owner inserts" on public.usage_logs for insert to authenticated with check (user_id = (select auth.uid()));

-- Child rows must point at a parent session owned by the same user.
create or replace function public.assert_session_owner()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.session_id is not null and not exists (
    select 1 from public.learning_sessions s where s.id = new.session_id and s.user_id = new.user_id
  ) then
    raise exception 'session % does not belong to user', new.session_id using errcode = '42501';
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'session_activities','conversation_turns','session_feedback','mistakes','skill_assessments',
    'listening_exercises','pronunciation_attempts','usage_logs'
  ] loop
    execute format('create trigger %s_session_owner before insert or update on public.%I for each row execute function public.assert_session_owner()', t, t);
  end loop;
end $$;

-- Same for spaced-repetition items.
create or replace function public.assert_review_item_owner()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.vocabulary_id is not null and not exists (
    select 1 from public.vocabulary v where v.id = new.vocabulary_id and v.user_id = new.user_id) then
    raise exception 'vocabulary item does not belong to user' using errcode = '42501';
  end if;
  if new.mistake_id is not null and not exists (
    select 1 from public.mistakes m where m.id = new.mistake_id and m.user_id = new.user_id) then
    raise exception 'mistake does not belong to user' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger review_schedule_item_owner before insert or update on public.review_schedule
  for each row execute function public.assert_review_item_owner();

-- Anonymous visitors get nothing.
revoke all on all tables in schema public from anon;
