-- Profiles keep up with the portfolio.
--   * A wait of 1 to 45 days counts from the trade's own date, as the page says. Until now it counted from the moment a copy arrived,
--     so a trade added late waited longer. The page now also sends the portfolio as it was that many days ago, and that copy can show
--     at once. Today's still waits here, for members who don't come back.
--   * Changing a setting no longer leaves an empty copy waiting. The page saves with "insert or update", and the rules below ran for
--     both halves: the second replaced the waiting copy with the emptied row of the first. A day later the profile went blank, and
--     trades made since were filed as history, so followers never heard of them.
--   * Figures checked on another day no longer go into a new copy. That kept a profile on the day it was first checked.
--   * "Since I started" counts from the day in New York, like every other date here. It used London's, so someone who started sharing in
--     the evening lost that day's trades.
-- Run after 20270331000000_syndicates.sql. Safe to run more than once.

alter table public.profile_showcase add column if not exists past text;         -- the trades this copy was made from: showcase_past()
alter table public.profile_showcase_queue add column if not exists past text;
alter table public.profile_showcase_queue add column if not exists day date;    -- the day this copy is about
update public.profile_showcase_queue set day = (taken_at at time zone 'America/New_York')::date where day is null;
alter table public.profile_showcase_queue alter column day set not null;

-- The day a copy is about: its own date, never later than today. One without a usable date counts from when it arrived.
create or replace function public.showcase_day(snap jsonb, arrived timestamptz default now())
returns date language plpgsql stable set search_path = public as $$
begin
  if coalesce(snap ->> 'asOf', '') ~ '^\d{4}-\d{2}-\d{2}$' then return least((snap ->> 'asOf')::date, ny_today()); end if;
  return least((arrived at time zone 'America/New_York')::date, ny_today());
exception when datetime_field_overflow then   -- a February 31
  return ny_today();
end $$;
revoke execute on function public.showcase_day(jsonb, timestamptz) from public, anon, authenticated;

-- The saved trades up to a day, in short. It changes when a trade from before then is added late, corrected or deleted.
create or replace function public.showcase_past(p_user uuid, p_pid text, p_day date)
returns text language sql stable security definer set search_path = public as $$
  select md5(coalesce(string_agg(x, ',' order by x), '')) from (
    select concat_ws('|', left(t ->> 'date', 10), upper(t ->> 'ticker'), t ->> 'action', t ->> 'shares', t ->> 'price', t ->> 'id') as x
    from saved_portfolios sp
    cross join lateral jsonb_array_elements(case when jsonb_typeof(sp.data -> 'transactions') = 'array' then sp.data -> 'transactions' else '[]'::jsonb end) t
    where sp.user_id = p_user and sp.local_id = p_pid and left(t ->> 'date', 10) collate "C" <= p_day::text) z;
$$;
revoke execute on function public.showcase_past(uuid, text, date) from public, anon, authenticated;

-- The first trade date visitors may see.
create or replace function public.activity_since(win text, started timestamptz)
returns date language sql stable set search_path = public as $$
  select case coalesce(win, 'start')
    when 'all' then date '1900-01-01'
    when '30' then ny_today() - 30
    when '90' then ny_today() - 90
    when '365' then ny_today() - 365
    else coalesce((started at time zone 'America/New_York')::date, ny_today()) end;
$$;

-- As before, but a copy without trades stays one (it used to gain an empty list, which made an empty copy look like a real one).
create or replace function public.showcase_trim_trades(snap jsonb, posting boolean, detail text, since date)
returns jsonb language sql stable set search_path = public as $$
  select case
    when jsonb_typeof(snap -> 'trades') is distinct from 'array' then snap
    when not posting then snap - 'trades'
    else jsonb_set(snap, '{trades}', coalesce((
      select jsonb_agg(
               jsonb_strip_nulls(jsonb_build_object(
                 'k', left(x ->> 'k', 40), 't', upper(left(x ->> 't', 12)),
                 's', case when x ->> 's' = 'sell' then 'sell' else 'buy' end,
                 'd', left(x ->> 'd', 10),
                 'new', case when (x ->> 'new')::boolean then true end,
                 'all', case when (x ->> 'all')::boolean then true end,
                 'chg', case when detail = 'percent' and jsonb_typeof(x -> 'chg') = 'number' then round((x ->> 'chg')::numeric) end,
                 'rng', case when detail = 'range' then left(x ->> 'rng', 40) end))
               order by n)
      from jsonb_array_elements(snap -> 'trades') with ordinality y(x, n)
      where n <= 1000 and coalesce(x ->> 'k', '') <> '' and coalesce(x ->> 't', '') <> ''
        and coalesce(x ->> 'd', '') ~ '^\d{4}-\d{2}-\d{2}$' and (x ->> 'd')::date >= coalesce(since, date '1900-01-01')), '[]'::jsonb))
  end;
$$;

-- ---- Publishing ----
-- Runs before the other publish triggers (they fire in name order).
create or replace function public.profile_showcase_checked()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  snap jsonb := new.snapshot;
  base jsonb;
begin
  -- The release step and the check itself write figures that are already settled. A check has just worked them out from the saved trades.
  if coalesce(current_setting('folio.showcase_release', true), '') = 'on' then
    if coalesce(current_setting('folio.showcase_check', true), '') = 'on' then new.past := showcase_past(new.user_id, snap ->> 'pid', showcase_day(snap)); end if;
    return new;
  end if;
  if jsonb_typeof(snap) <> 'object' or snap = '{}'::jsonb then return new; end if;
  snap := (snap - 'checked') || '{"unchecked": true}'::jsonb;
  new.past := showcase_past(new.user_id, snap ->> 'pid', showcase_day(snap));

  -- Figures already checked for the same day, from the same trades, stay until the next check.
  select c.snapshot into base
    from (select s.snapshot, s.past from profile_showcase s where s.user_id = new.user_id
          union all select q.snapshot, q.past from profile_showcase_queue q where q.user_id = new.user_id) c
   where jsonb_typeof(c.snapshot -> 'checked') = 'object' and c.snapshot ->> 'asOf' is not distinct from snap ->> 'asOf' and c.past = new.past
   limit 1;
  if base is not null
     and base ->> 'pid' is not distinct from snap ->> 'pid'
     and base ->> 'bench' is not distinct from snap ->> 'bench'
     and (base ? 'returns') = (snap ? 'returns')
     and (base ? 'value') = (snap ? 'value')
     and coalesce(jsonb_array_length(nullif(base -> 'holdings', 'null'::jsonb)), -1) = coalesce(jsonb_array_length(nullif(snap -> 'holdings', 'null'::jsonb)), -1)
     and (base -> 'checked' ->> 'at')::timestamptz > now() - interval '3 days' then
    snap := (snap - 'unchecked')
         || (select coalesce(jsonb_object_agg(k, base -> k), '{}'::jsonb)
             from unnest(array['checked', 'returns', 'series', 'total', 'positions', 'holdings', 'value', 'gain', 'size']) k where base ? k);
    if jsonb_typeof(base -> 'traits') = 'object' then
      snap := snap || jsonb_build_object(
        'traits', coalesce(snap -> 'traits', '{}'::jsonb) || (select coalesce(jsonb_object_agg(k, base -> 'traits' -> k), '{}'::jsonb) from unnest(array['ret', 'risk', 'def', 'con']) k where base -> 'traits' ? k),
        'radar', coalesce(snap -> 'radar', '{}'::jsonb) || (select coalesce(jsonb_object_agg(k, base -> 'radar' -> k), '{}'::jsonb) from unnest(array['ret', 'risk', 'def', 'con']) k where base -> 'radar' ? k));
    end if;
  end if;
  new.snapshot := snap;
  return new;
end $$;

create or replace function public.profile_showcase_trim()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  incoming jsonb := case when jsonb_typeof(new.snapshot) = 'object' then new.snapshot else '{}'::jsonb end;
  today date := public.ny_today();
  since_d date;
  about date;
  shown date;
  nb jsonb;
begin
  -- "Insert or update" on a row that's there already: the update comes next and does the work, once.
  if tg_op = 'INSERT' and exists (select 1 from public.profile_showcase where user_id = new.user_id) then return new; end if;
  if tg_op = 'UPDATE' then new.user_id := old.user_id; end if;
  new.updated_at := now();
  incoming := public.showcase_trim(incoming, new.show_performance, new.holdings, new.show_values);
  -- First time posting goes on, remember when: "since I started sharing" counts from that day.
  if new.post_activity and new.enabled and new.activity_started_at is null then new.activity_started_at := now(); end if;
  since_d := public.activity_since(new.activity_window, new.activity_started_at);
  incoming := public.showcase_trim_trades(incoming, new.post_activity and new.enabled, new.activity_detail, since_d);
  if pg_column_size(incoming) > 400000 then
    raise exception 'too_large' using errcode = 'P0001', hint = 'The showcase is too large to save.';
  end if;
  if not new.post_activity or not new.enabled then new.activity_base := null; end if;

  if coalesce(current_setting('folio.showcase_release', true), '') = 'on' then
    new.snapshot := incoming;
    if new.post_activity and new.enabled then
      nb := public.showcase_activity(new.user_id, new.activity_base, incoming, new.holdings, new.show_performance, new.released_at, new.delay_days, new.trade_delay_days, since_d);
      if nb is not null then new.activity_base := nb; end if;
    end if;
    return new;
  end if;

  if not new.enabled then
    delete from public.profile_showcase_queue where user_id = new.user_id;
    new.snapshot := incoming;
    new.released_at := now();
    return new;
  end if;

  -- Quarterly: only a snapshot dated at or before the last reportable quarter end goes public, and at
  -- once (it is already old enough). Anything newer is ignored; a too-new snapshot left from another
  -- choice is taken down rather than shown.
  if new.delay_days = 90 then
    delete from public.profile_showcase_queue where user_id = new.user_id;
    if coalesce(incoming ->> 'asOf', '') ~ '^\d{4}-\d{2}-\d{2}$' and (incoming ->> 'asOf')::date <= public.showcase_report_date() then
      new.snapshot := incoming;
      new.released_at := now();
      if new.post_activity then
        nb := public.showcase_activity(new.user_id, new.activity_base, incoming, new.holdings, new.show_performance, now(), new.delay_days, new.trade_delay_days, since_d);
        if nb is not null then new.activity_base := nb; end if;
      end if;
    else
      new.snapshot := case when tg_op = 'UPDATE' and coalesce(old.snapshot ->> 'asOf', '') ~ '^\d{4}-\d{2}-\d{2}$'
                                 and (old.snapshot ->> 'asOf')::date <= public.showcase_report_date()
                            then public.showcase_trim_trades(public.showcase_trim(old.snapshot, new.show_performance, new.holdings, new.show_values),
                                                             new.post_activity and new.enabled, new.activity_detail, since_d)
                            else '{}'::jsonb end;
      new.past := case when tg_op = 'UPDATE' then old.past end;
    end if;
    return new;
  end if;

  if new.delay_days = 0 then
    delete from public.profile_showcase_queue where user_id = new.user_id;
    new.snapshot := incoming;
    new.released_at := now();
    if new.post_activity then
      nb := public.showcase_activity(new.user_id, new.activity_base, incoming, new.holdings, new.show_performance, now(), new.delay_days, new.trade_delay_days, since_d);
      if nb is not null then new.activity_base := nb; end if;
    end if;
    return new;
  end if;

  -- Delayed by days. A copy shows once its own date is that many days back: the portfolio as it was then.
  about := public.showcase_day(incoming);
  -- Another portfolio is shared from now on: waiting copies of the earlier one don't come back.
  if incoming ? 'pid' then delete from public.profile_showcase_queue where user_id = new.user_id and snapshot ->> 'pid' is distinct from incoming ->> 'pid'; end if;
  if incoming <> '{}'::jsonb and about + new.delay_days <= today then
    if tg_op = 'UPDATE' and old.snapshot <> '{}'::jsonb then shown := public.showcase_day(old.snapshot, old.released_at); end if;
    -- Never back to an earlier day, unless what shows now is too new for this wait.
    if shown is null or shown <= about or shown + new.delay_days > today then
      delete from public.profile_showcase_queue where user_id = new.user_id and day <= about;
      new.snapshot := incoming;
      new.released_at := least(now(), (about + time '12:00') at time zone 'America/New_York');
      if new.post_activity then
        nb := public.showcase_activity(new.user_id, new.activity_base, incoming, new.holdings, new.show_performance, new.released_at, new.delay_days, new.trade_delay_days, since_d);
        if nb is not null then new.activity_base := nb; end if;
      end if;
      return new;
    end if;
  elsif incoming <> '{}'::jsonb then
    -- Too new to show: it waits. One for each day, so a later one from the same day takes its place.
    update public.profile_showcase_queue set snapshot = incoming, past = new.past, taken_at = now() where user_id = new.user_id and day = about;
    if not found then
      insert into public.profile_showcase_queue (user_id, snapshot, day, past) values (new.user_id, incoming, about, new.past);
    end if;
  end if;
  -- What shows stays as it was, trimmed to the current choices.
  new.snapshot := public.showcase_trim_trades(
    public.showcase_trim(case when tg_op = 'UPDATE' then old.snapshot else '{}'::jsonb end, new.show_performance, new.holdings, new.show_values),
    new.post_activity, new.activity_detail, since_d);
  new.past := case when tg_op = 'UPDATE' then old.past end;
  if tg_op = 'INSERT' then new.released_at := null; end if;
  return new;
end $$;

-- Shows every waiting copy whose day has come. Run by the scheduled job (and by pg_cron, where it's turned on). Returns how many
-- profiles changed. One run at a time, and a member saving right now is left for the next one, so nobody waits for anybody.
create or replace function public.showcase_release()
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer := 0;
  today date := public.ny_today();
  r record;
  q public.profile_showcase_queue;
begin
  if not pg_try_advisory_xact_lock(hashtext('showcase_release')) then return 0; end if;
  perform set_config('folio.showcase_release', 'on', true);
  for r in
    select s.user_id, s.delay_days, case when s.snapshot <> '{}'::jsonb then public.showcase_day(s.snapshot, s.released_at) end as shown
    from public.profile_showcase s
    where s.enabled and s.delay_days between 1 and 45
      and exists (select 1 from public.profile_showcase_queue w where w.user_id = s.user_id and w.day + s.delay_days <= today)
    for update of s skip locked
  loop
    -- A waiting copy is out of date once a trade from its own time was added late, corrected or deleted: showing it would undo that on
    -- the profile. The newest one never is.
    select w.* into q from public.profile_showcase_queue w
     where w.user_id = r.user_id and w.day + r.delay_days <= today
       and (w.past is null or w.past = public.showcase_past(w.user_id, w.snapshot ->> 'pid', w.day)
            or not exists (select 1 from public.profile_showcase_queue later where later.user_id = w.user_id and later.day > w.day))
     order by w.day desc, w.taken_at desc limit 1;
    if found and (r.shown is null or r.shown <= q.day or r.shown + r.delay_days > today) then
      update public.profile_showcase set snapshot = q.snapshot, past = q.past, released_at = least(now(), (q.day + time '12:00') at time zone 'America/New_York')
       where user_id = r.user_id;
      n := n + 1;
    end if;
    delete from public.profile_showcase_queue w where w.user_id = r.user_id and w.day + r.delay_days <= today;
  end loop;
  -- Trades whose own wait ended since the last run: saving the row again posts them.
  update public.profile_showcase s set released_at = s.released_at
   where s.enabled and s.post_activity and s.trade_delay_days > 0
     and s.activity_base ? 'seen' and (s.activity_base ->> 'pid') is not distinct from (s.snapshot ->> 'pid')
     and exists (select 1 from jsonb_array_elements(public.trades_due(s.snapshot -> 'trades', s.trade_delay_days)) x
                  where not exists (select 1 from public.holding_hidden hh where hh.user_id = s.user_id and hh.ticker = upper(x ->> 't'))
                    and not exists (select 1 from public.profile_activity a where a.user_id = s.user_id
                                    and a.trade_key = coalesce(s.snapshot ->> 'pid', '') || ':' || (x ->> 'k')));
  perform set_config('folio.showcase_release', 'off', true);
  perform public.monthly_report_posts();
  return n;
end $$;
revoke execute on function public.showcase_release() from public, anon, authenticated;
grant execute on function public.showcase_release() to service_role;

-- What the owner sees about their own wait: the day their next update shows, and which portfolio they share (the one chosen last, also
-- while it still waits). by_date tells the page that waits count by date here.
create or replace function public.my_showcase_delay()
returns jsonb language sql stable security definer set search_path = public as $$
  select '{"by_date": true}'::jsonb || coalesce((
    select jsonb_build_object('delay_days', s.delay_days, 'released_at', s.released_at,
             'waiting', (select count(*) from public.profile_showcase_queue q where q.user_id = s.user_id),
             'pid', coalesce((select q.snapshot ->> 'pid' from public.profile_showcase_queue q where q.user_id = s.user_id order by q.day desc limit 1),
                             s.snapshot ->> 'pid', s.activity_base ->> 'pid'),
             'next_day', x.next_day, 'next_at', x.next_day::timestamp at time zone 'America/New_York',
             'latest_at', x.last_day::timestamp at time zone 'America/New_York')
    from public.profile_showcase s
    cross join lateral (select min(q.day) + s.delay_days as next_day, max(q.day) + s.delay_days as last_day
                          from public.profile_showcase_queue q where q.user_id = s.user_id and q.day + s.delay_days > public.ny_today()) x
    where s.user_id = auth.uid()), '{}'::jsonb);
$$;
revoke execute on function public.my_showcase_delay() from public, anon;
grant execute on function public.my_showcase_delay() to authenticated;

-- ---- Checking ----
-- Whether a profile's public copy may be worked out again. One left from a shorter wait may not: that would put newer trades in it.
create or replace function public.showcase_settled(s public.profile_showcase)
returns boolean language sql stable set search_path = public as $$
  select s.delay_days in (0, 90) or showcase_day(s.snapshot, s.released_at) + s.delay_days <= ny_today();
$$;
revoke execute on function public.showcase_settled(public.profile_showcase) from public, anon, authenticated;

-- Everything `proof` needs about one saved portfolio (p_local null: the one the member's profile shows).
create or replace function public.share_facts(p_user uuid, p_local text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  pf saved_portfolios%rowtype;
  me profiles%rowtype;
begin
  select * into me from profiles where id = p_user;
  if p_local is null then
    select sp.* into pf from saved_portfolios sp where sp.id = profile_portfolio(p_user);
  else
    select sp.* into pf from saved_portfolios sp where sp.user_id = p_user and sp.local_id = p_local;
  end if;
  if pf.id is null then return null; end if;
  return jsonb_build_object(
    'local_id', pf.local_id, 'name', pf.name, 'saved_at', pf.updated_at,
    'transactions', case jsonb_typeof(pf.data -> 'transactions') when 'array' then pf.data -> 'transactions' else '[]'::jsonb end,
    'username', me.username, 'display_name', me.display_name,
    'broker', coalesce((verify_portfolio(p_user, pf.id) ->> 'verified')::boolean, false),
    'edits_90', (select coalesce(sum(h.edited + h.backdated + h.removed), 0) from history_edits h where h.portfolio_id = pf.id and h.day >= badge_today() - 90),
    'hidden', (select coalesce(jsonb_agg(h.ticker), '[]'::jsonb) from holding_hidden h where h.user_id = p_user),
    'log', (select coalesce(jsonb_agg(jsonb_build_array(l.day, l.shares) order by l.day), '[]'::jsonb) from holdings_log l where l.portfolio_id = pf.id),
    -- Updates to check: the live profile and any still waiting out their delay.
    'updates', coalesce((select jsonb_agg(u) from (
        select null::bigint as id, s.updated_at as seen, s.snapshot from profile_showcase s
         where s.user_id = p_user and s.enabled and s.snapshot ->> 'pid' = pf.local_id and showcase_settled(s)
        union all
        select q.id, q.taken_at, q.snapshot from profile_showcase_queue q
         where q.user_id = p_user and q.snapshot ->> 'pid' = pf.local_id and (q.snapshot ? 'unchecked' or not q.snapshot ? 'checked'
               or q.taken_at = (select max(taken_at) from profile_showcase_queue where user_id = p_user))
      ) u), '[]'::jsonb));
end $$;
revoke all on function public.share_facts(uuid, text) from public, anon, authenticated;
grant execute on function public.share_facts(uuid, text) to service_role;

-- Members whose shared figures nobody has worked out yet, for the scheduled job, 200 at a time.
create or replace function public.returns_due(p_after uuid default null)
returns table (user_id uuid) language sql stable security definer set search_path = public as $$
  with waiting as materialized (
    select s.user_id as uid, s.snapshot ->> 'pid' as pid from profile_showcase s
     where s.enabled and s.snapshot ? 'pid' and jsonb_typeof(s.snapshot -> 'checked') is distinct from 'object' and showcase_settled(s)
    union
    select q.user_id, q.snapshot ->> 'pid' from profile_showcase_queue q join profile_showcase s on s.user_id = q.user_id
     where s.enabled and jsonb_typeof(q.snapshot -> 'checked') is distinct from 'object')
  select distinct w.uid from waiting w join saved_portfolios sp on sp.id = profile_portfolio(w.uid) and sp.local_id = w.pid
   where p_after is null or w.uid > p_after
   order by w.uid limit 200;
$$;
revoke execute on function public.returns_due(uuid) from public, anon, authenticated;
grant execute on function public.returns_due(uuid) to service_role;

-- ---- What the old way left behind ----
-- Empty copies go. A profile that went blank shows again from its owner's next visit, and remembers which trades it already posted, so
-- the ones made since are news and not history.
do $$ begin
  delete from public.profile_showcase_queue where not snapshot ? 'pid';
  perform set_config('folio.showcase_release', 'on', true);
  update public.profile_showcase s
     set snapshot = '{}'::jsonb, released_at = null,
         activity_base = (select jsonb_build_object('pid', sp.local_id, 'seen', jsonb_agg(substr(a.trade_key, length(sp.local_id) + 2)))
                            from public.profile_activity a
                            join public.saved_portfolios sp on sp.user_id = a.user_id and starts_with(a.trade_key, sp.local_id || ':')
                           where a.user_id = s.user_id group by sp.local_id order by max(a.id) desc limit 1)
   where s.snapshot <> '{}'::jsonb and not s.snapshot ? 'pid';
  perform set_config('folio.showcase_release', 'off', true);
end $$;
