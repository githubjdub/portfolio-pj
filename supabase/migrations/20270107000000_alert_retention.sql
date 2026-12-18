-- Trade alerts (insiders, Congress, hedge funds) delete themselves: read ones 2 weeks after they were read,
-- unread ones 4 weeks after they arrived. Members can also delete any alert themselves (policy
-- "delete own alerts", from 20270102000000_congress_insiders.sql). Account notices aren't stored in this table,
-- so this never touches them.
-- Runs daily with pg_cron where available; the Congress & insider job also calls it after every run.
-- Safe to run more than once.

create or replace function public.ci_prune_alerts()
returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  delete from public.ci_alerts
  where (read_at is not null and read_at < now() - interval '14 days')
     or (read_at is null and created_at < now() - interval '28 days');
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.ci_prune_alerts() from public, anon, authenticated;
grant execute on function public.ci_prune_alerts() to service_role;

create index if not exists ci_alerts_prune_idx on public.ci_alerts (created_at) where read_at is null;
create index if not exists ci_alerts_read_idx on public.ci_alerts (read_at) where read_at is not null;

do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('folio-prune-alerts', '23 9 * * *', 'select public.ci_prune_alerts()');
  end if;
exception when others then
  raise notice 'pg_cron is not available here (%); the Congress & insider job removes old alerts instead.', sqlerrm;
end $$;
