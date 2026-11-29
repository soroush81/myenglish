-- Records practice time for a session atomically.
-- Time is capped by real wall-clock time since the session started, so the client can never report
-- more practice than actually elapsed. Runs as the calling user (RLS applies).

create or replace function public.record_practice_time(
  p_session_id uuid,
  p_activity text,
  p_seconds int
) returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_session public.learning_sessions%rowtype;
  v_allowed int;
  v_add int;
begin
  if p_activity not in ('speaking','listening','shadowing','expressions','recall') then
    raise exception 'invalid activity %', p_activity using errcode = '22023';
  end if;
  if p_seconds is null or p_seconds < 0 then
    raise exception 'seconds must be >= 0' using errcode = '22023';
  end if;

  select * into v_session from public.learning_sessions
   where id = p_session_id and user_id = (select auth.uid())
   for update;
  if not found then
    raise exception 'session not found' using errcode = '42501';
  end if;
  if v_session.started_at is null then
    return 0;
  end if;

  v_allowed := greatest(0, floor(extract(epoch from (now() - v_session.started_at)))::int - v_session.active_seconds);
  v_add := least(p_seconds, v_allowed);
  if v_add = 0 then
    return 0;
  end if;

  update public.learning_sessions
     set active_seconds = active_seconds + v_add
   where id = p_session_id;

  insert into public.daily_progress as dp (user_id, progress_date,
    speaking_seconds, listening_seconds, shadowing_seconds, expressions_seconds, recall_seconds)
  values (v_session.user_id, v_session.session_date,
    case when p_activity = 'speaking' then v_add else 0 end,
    case when p_activity = 'listening' then v_add else 0 end,
    case when p_activity = 'shadowing' then v_add else 0 end,
    case when p_activity = 'expressions' then v_add else 0 end,
    case when p_activity = 'recall' then v_add else 0 end)
  on conflict (user_id, progress_date) do update set
    speaking_seconds = dp.speaking_seconds + excluded.speaking_seconds,
    listening_seconds = dp.listening_seconds + excluded.listening_seconds,
    shadowing_seconds = dp.shadowing_seconds + excluded.shadowing_seconds,
    expressions_seconds = dp.expressions_seconds + excluded.expressions_seconds,
    recall_seconds = dp.recall_seconds + excluded.recall_seconds;

  return v_add;
end $$;

revoke all on function public.record_practice_time(uuid, text, int) from public, anon;
grant execute on function public.record_practice_time(uuid, text, int) to authenticated;
