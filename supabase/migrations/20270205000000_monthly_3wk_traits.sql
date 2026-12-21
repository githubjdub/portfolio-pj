-- Monthly reports go public 3 weeks (21 days) after the month ends, instead of 2, and switching monthly reports
-- off hides past ones from visitors (they come back if it's switched on again; Cred already earned stays).
-- Also: the public snapshot's trait scores (traits, radar) are removed along with the other performance
-- numbers when a member hides performance. Run after 20270204000000_cred_easier.sql. Safe to run more than once.

create or replace function public.my_monthly_reports()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'enabled', coalesce((select enabled from public.monthly_report_settings where user_id = auth.uid()), false),
    'filed', coalesce((select jsonb_agg(jsonb_build_object('period', period, 'filed_at', filed_at,
                         'public_at', period + 21, 'on_time', filed_at <= period + interval '46 days') order by period desc)
                       from (select * from public.monthly_reports where user_id = auth.uid() order by period desc limit 12) r), '[]'::jsonb),
    'open', coalesce((select jsonb_agg(p order by p desc) from public.monthly_report_open_periods() p), '[]'::jsonb)
  ) end;
$$;
revoke execute on function public.my_monthly_reports() from public, anon;
grant execute on function public.my_monthly_reports() to authenticated;

create or replace function public.public_monthly_reports(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'period', r.period, 'filed_at', r.filed_at, 'amended_at', r.amended_at, 'public_at', r.period + 21,
           'snapshot', public.visible_holdings(p.id, r.snapshot, s)) order by r.period desc), '[]'::jsonb)
  from public.profiles p
  join public.profile_showcase s on s.user_id = p.id
  join public.monthly_report_settings ms on ms.user_id = p.id and ms.enabled
  join lateral (select * from public.monthly_reports r where r.user_id = p.id
                  and (p.id = auth.uid() or r.period + 21 <= (now() at time zone 'America/New_York')::date)
                order by r.period desc limit 12) r on true
  where p.username = lower(btrim(coalesce(name, '')))
    and (p.is_public or p.id = auth.uid())
    and s.enabled and s.holdings <> 'none';
$$;
revoke execute on function public.public_monthly_reports(text) from public;
grant execute on function public.public_monthly_reports(text) to anon, authenticated, service_role;

-- Same as 20270111000000_follows_and_delays.sql, plus traits/radar with the performance numbers.
create or replace function public.showcase_trim(snap jsonb, perf boolean, holdings text, show_values boolean)
returns jsonb language plpgsql immutable set search_path = public as $$
begin
  snap := case when jsonb_typeof(snap) = 'object' then snap else '{}'::jsonb end;
  if not show_values then
    snap := snap - 'value' - 'gain' - 'cost';
    if jsonb_typeof(snap -> 'holdings') = 'array' then
      snap := jsonb_set(snap, '{holdings}', (select coalesce(jsonb_agg(h - 'v' - 'g' - 'shares'), '[]'::jsonb) from jsonb_array_elements(snap -> 'holdings') h));
    end if;
  end if;
  if holdings = 'none' then
    snap := snap - 'holdings' - 'sectors';
  elsif holdings = 'top' and jsonb_typeof(snap -> 'holdings') = 'array' then
    snap := jsonb_set(snap, '{holdings}', (select coalesce(jsonb_agg(h order by n), '[]'::jsonb) from jsonb_array_elements(snap -> 'holdings') with ordinality x(h, n) where n <= 5));
  end if;
  if not perf then
    snap := snap - 'series' - 'returns' - 'bench' - 'total' - 'traits' - 'radar';
  end if;
  return snap;
end $$;
