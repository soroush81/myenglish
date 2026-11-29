-- Explicit table privileges for signed-in users.
-- Newer Supabase projects don't auto-grant new public tables to the Data API roles, so we grant exactly
-- what the app needs. Row Level Security (from the init migration) still limits every row to its owner.

grant usage on schema public to authenticated;

grant select, insert, update, delete on table
  public.profiles,
  public.learning_sessions,
  public.session_activities,
  public.conversation_turns,
  public.session_feedback,
  public.mistakes,
  public.vocabulary,
  public.review_schedule,
  public.skill_assessments,
  public.daily_progress,
  public.learning_goals,
  public.listening_exercises,
  public.pronunciation_attempts,
  public.learning_memory
to authenticated;

-- Usage logs are append-only for users (limits and cost history can't be erased from the client).
grant select, insert on table public.usage_logs to authenticated;
revoke update, delete, truncate on table public.usage_logs from authenticated;

-- Profiles are created by the auth trigger; users can't delete their own profile row from the client.
revoke delete, truncate on table public.profiles from authenticated;

grant execute on function public.record_practice_time(uuid, text, int) to authenticated;

-- Anonymous visitors get nothing.
revoke all on all tables in schema public from anon;
