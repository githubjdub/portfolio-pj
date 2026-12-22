-- Data health: whether the Congress, insider and hedge fund data is up to date. Run after 20270208000000_outfits.sql.
-- Safe to run more than once. The scheduled job (scripts/ci-ingest/health.mjs) writes what it finds to the 'health' row of
-- ci_ingest_state. Everyone can see which sources are behind; only admins see why.

create or replace function public.data_health()
returns jsonb language sql stable security definer set search_path = public as $$
  with me as (select coalesce((select p.is_admin from profiles p where p.id = auth.uid()), false) as admin),
  h as (select cursor, last_run from ci_ingest_state where source = 'health')
  select jsonb_build_object(
    'checked_at', (select last_run from h),
    'sources', coalesce((select jsonb_agg(jsonb_build_object('source', s.source, 'last_ok', s.last_ok, 'last_run', s.last_run)
        || case when me.admin then jsonb_build_object('error', s.last_error, 'added', s.rows_added, 'newest', (select h.cursor -> 'newest' ->> s.source from h),
             'unread', case when jsonb_typeof(s.cursor -> 'unread') = 'array' then jsonb_array_length(s.cursor -> 'unread') else 0 end) else '{}'::jsonb end
        order by s.source) from ci_ingest_state s where s.source <> 'health'), '[]'::jsonb),
    'problems', coalesce((select jsonb_agg(jsonb_build_object('source', p ->> 'source', 'kind', p ->> 'kind', 'since', p ->> 'since')
        || case when me.admin then jsonb_build_object('text', p ->> 'text') else '{}'::jsonb end)
      from h, jsonb_array_elements(case when jsonb_typeof(h.cursor -> 'problems') = 'array' then h.cursor -> 'problems' else '[]'::jsonb end) p
      where me.admin or p ->> 'kind' in ('late', 'format')), '[]'::jsonb))
  from me;
$$;
revoke execute on function public.data_health() from public;
grant execute on function public.data_health() to anon, authenticated;

-- The older status list leaves the new row out.
create or replace function public.ci_data_status()
returns table (source text, last_ok timestamptz, last_run timestamptz, rows_added integer, last_error text)
language sql stable security definer set search_path = public as $$
  select s.source, s.last_ok, s.last_run, s.rows_added,
    case when coalesce((select p.is_admin from profiles p where p.id = auth.uid()), false) then s.last_error end
  from ci_ingest_state s where s.source <> 'health' order by s.source;
$$;
grant execute on function public.ci_data_status() to anon, authenticated;
