-- Trades can wait longer than the portfolio they belong to.
--
-- delay_days (0, 1, 7, 30, 45, 90) says how far behind a member's holdings and returns are. trade_delay_days adds a
-- separate wait for the trades themselves: a trade shows that many days after its date (0: together with the
-- portfolio, as before, and what everyone starts with). Whichever wait is longer wins.
-- The wait is applied here, whenever trades are read: a trade still waiting never leaves the database, whether in
-- trade history, on stock pages, in followers' posts or in Pro alerts. The hourly release posts trades once they're due.
--
-- Also fixed: posts for trades shown 30 or 45 days late, or by quarter, were skipped as "too old" and never sent.

alter table public.profile_showcase add column if not exists trade_delay_days smallint not null default 0;
do $$ begin
  alter table public.profile_showcase add constraint profile_showcase_trade_delay check (trade_delay_days in (0, 1, 7, 30, 45));
exception when duplicate_object then null; end $$;
grant insert (trade_delay_days) on public.profile_showcase to authenticated;
grant update (trade_delay_days) on public.profile_showcase to authenticated;

create or replace function public.ny_today()
returns date language sql stable set search_path = public as $$ select (now() at time zone 'America/New_York')::date; $$;

-- The trades whose wait is over. Dates turn over at midnight in New York.
create or replace function public.trades_due(trades jsonb, wait int)
returns jsonb language sql stable set search_path = public as $$
  select case when jsonb_typeof(trades) <> 'array' or trades is null then '[]'::jsonb
              when coalesce(wait, 0) <= 0 then trades
              else coalesce((select jsonb_agg(x order by n) from jsonb_array_elements(trades) with ordinality y(x, n)
                             where case when coalesce(x ->> 'd', '') ~ '^\d{4}-\d{2}-\d{2}$' then (x ->> 'd')::date + wait <= public.ny_today() else false end), '[]'::jsonb) end;
$$;

-- The publish trigger: as before, telling the posting step about both waits.
create or replace function public.profile_showcase_trim()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  incoming jsonb := case when jsonb_typeof(new.snapshot) = 'object' then new.snapshot else '{}'::jsonb end;
  bucket interval;
  q record;
  nb jsonb;
  since_d date;
begin
  if tg_op = 'UPDATE' then new.user_id := old.user_id; end if;
  new.updated_at := now();
  incoming := public.showcase_trim(incoming, new.show_performance, new.holdings, new.show_values);
  -- First time posting goes on, remember when: "since I started sharing" counts from that day.
  if new.post_activity and new.enabled and new.activity_started_at is null then new.activity_started_at := now(); end if;
  since_d := public.activity_since(new.activity_window, new.activity_started_at);
  incoming := public.showcase_trim_trades(incoming, new.post_activity and new.enabled, new.activity_detail, since_d);
  if pg_column_size(incoming) > 200000 then
    raise exception 'too_large' using errcode = 'P0001', hint = 'The showcase is too large to save.';
  end if;
  if not new.post_activity or not new.enabled then new.activity_base := null; end if;

  if coalesce(current_setting('folio.showcase_release', true), '') = 'on' then
    new.snapshot := incoming;
    if new.post_activity and new.enabled then
      nb := public.showcase_activity(new.user_id, new.activity_base, incoming, new.holdings, new.show_performance, new.released_at, new.delay_days, new.trade_delay_days);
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
        nb := public.showcase_activity(new.user_id, new.activity_base, incoming, new.holdings, new.show_performance, now(), new.delay_days, new.trade_delay_days);
        if nb is not null then new.activity_base := nb; end if;
      end if;
    else
      new.snapshot := case when tg_op = 'UPDATE' and coalesce(old.snapshot ->> 'asOf', '') ~ '^\d{4}-\d{2}-\d{2}$'
                                 and (old.snapshot ->> 'asOf')::date <= public.showcase_report_date()
                            then public.showcase_trim_trades(public.showcase_trim(old.snapshot, new.show_performance, new.holdings, new.show_values),
                                                             new.post_activity and new.enabled, new.activity_detail, since_d)
                            else '{}'::jsonb end;
    end if;
    return new;
  end if;

  if new.delay_days = 0 then
    delete from public.profile_showcase_queue where user_id = new.user_id;
    new.snapshot := incoming;
    new.released_at := now();
    if new.post_activity then
      nb := public.showcase_activity(new.user_id, new.activity_base, incoming, new.holdings, new.show_performance, now(), new.delay_days, new.trade_delay_days);
      if nb is not null then new.activity_base := nb; end if;
    end if;
    return new;
  end if;

  -- Delayed: the public snapshot stays as it was (trimmed to the current choices); the new one waits.
  new.snapshot := public.showcase_trim_trades(
    public.showcase_trim(case when tg_op = 'UPDATE' then old.snapshot else '{}'::jsonb end, new.show_performance, new.holdings, new.show_values),
    new.post_activity and new.enabled, new.activity_detail, since_d);
  if tg_op = 'INSERT' then new.released_at := null; end if;
  if incoming = '{}'::jsonb then return new; end if;

  select id, snapshot, started_at into q from public.profile_showcase_queue
   where user_id = new.user_id order by taken_at desc limit 1;
  if found and q.snapshot = incoming then return new; end if;
  if tg_op = 'UPDATE' and old.snapshot = incoming and not found then return new; end if;
  bucket := greatest(interval '1 hour', make_interval(days => new.delay_days) / 30);
  if found and q.started_at > now() - bucket then
    update public.profile_showcase_queue set snapshot = incoming, taken_at = now() where id = q.id;
  else
    insert into public.profile_showcase_queue (user_id, snapshot) values (new.user_id, incoming);
  end if;
  return new;
end $$;

drop function if exists public.showcase_activity(uuid, jsonb, jsonb, text, boolean, timestamptz);
create or replace function public.showcase_activity(uid uuid, base jsonb, snap jsonb, mode text, perf boolean, as_of timestamptz, p_delay int, p_wait int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  trades jsonb := public.trades_due(snap -> 'trades', p_wait);
  -- How old a trade may be and still go out as a new post: two weeks after it was due, or the reported quarter.
  oldest date := case when p_delay = 90 and coalesce(snap ->> 'asOf', '') ~ '^\d{4}-\d{2}-\d{2}$' then date_trunc('quarter', (snap ->> 'asOf')::date)::date
                      else public.ny_today() - 14 - greatest(coalesce(p_delay, 0), coalesce(p_wait, 0)) end;
  keys jsonb;
  items jsonb := '[]'::jsonb;
  nb jsonb;
  post_id bigint;
begin
  if snap is null or snap = '{}'::jsonb then return null; end if;
  if base ? 'seen' and (base ->> 'pid') is not distinct from (snap ->> 'pid') then
    -- Trades still waiting stay out of the list, so they're posted when their time comes. Ones already posted stay in it,
    -- so changing a delay never posts a trade twice.
    select coalesce(jsonb_agg(k), '[]'::jsonb) into keys from (
      select k from (select x ->> 'k' as k, 0 as o, n from jsonb_array_elements(trades) with ordinality y(x, n)
                     union all select v, 1, n from jsonb_array_elements_text(base -> 'seen') with ordinality y(v, n)) u
      group by k order by min(o), min(n) limit 1000) z;
  else
    -- Starting out, or another portfolio: everything made before now is history, not news.
    select coalesce(jsonb_agg(x ->> 'k'), '[]'::jsonb) into keys
      from jsonb_array_elements(case when jsonb_typeof(snap -> 'trades') = 'array' then snap -> 'trades' else '[]'::jsonb end) x;
  end if;
  nb := jsonb_build_object('pid', snap ->> 'pid', 'seen', keys);

  if base is null then
    if exists (select 1 from public.profile_activity where user_id = uid) then return nb; end if;
    items := jsonb_build_array(jsonb_build_object('k', 'started'));
  elsif not base ? 'seen' or (base ->> 'pid') is distinct from (snap ->> 'pid') then
    return nb;
  else
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'k', x ->> 's', 't', x ->> 't', 'd', x ->> 'd', 'new', x -> 'new', 'all', x -> 'all', 'chg', x -> 'chg', 'rng', x -> 'rng'))
             order by x ->> 'd', n), '[]'::jsonb)
      into items
    from jsonb_array_elements(trades) with ordinality y(x, n)
    where not (base -> 'seen') ? (x ->> 'k')
      and (x ->> 'd')::date >= oldest; -- older trades show in the history, not as new posts
  end if;

  if jsonb_array_length(items) = 0 then return nb; end if;
  if (select count(*) from public.profile_activity where user_id = uid and created_at > now() - interval '1 day') >= 5 then
    return null;
  end if;
  insert into public.profile_activity (user_id, items, as_of) values (uid, items, coalesce(as_of, now())) returning id into post_id;

  insert into public.ci_alerts (user_id, source, trade_id, ticker, title, body)
  select f.follower, 'member', 'act-' || post_id,
         (select i ->> 't' from jsonb_array_elements(items) i where i ? 't' limit 1),
         case when jsonb_array_length(items) = 1
              then format('%s %s', coalesce(nullif(p.display_name, ''), '@' || p.username), public.activity_text(items))
              else format('%s made %s trades', coalesce(nullif(p.display_name, ''), '@' || p.username), jsonb_array_length(items)) end,
         format('@%s: %s.', p.username, public.activity_text(items))
  from public.profile_follows f
  join public.profiles p on p.id = uid
  where f.followee = uid and f.notify and p.is_public and p.username is not null and public.ci_is_pro(f.follower)
  on conflict do nothing;
  return nb;
end $$;
revoke execute on function public.showcase_activity(uuid, jsonb, jsonb, text, boolean, timestamptz, int, int) from public, anon, authenticated;

-- A member's shared trade history, without trades still waiting.
create or replace function public.public_trades(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.activity_visible(p.id) then jsonb_build_object(
      'trades', public.trades_due(s.snapshot -> 'trades', s.trade_delay_days),
      'window', s.activity_window, 'started', s.activity_started_at, 'detail', s.activity_detail,
      'as_of', s.snapshot ->> 'asOf', 'delay_days', s.delay_days, 'trade_delay_days', s.trade_delay_days)
    else null end
  from public.profiles p join public.profile_showcase s on s.user_id = p.id
  where p.username = lower(btrim(coalesce(name, ''))) and (p.is_public or p.id = auth.uid());
$$;
revoke all on function public.public_trades(text) from public;
grant execute on function public.public_trades(text) to anon, authenticated, service_role;

-- Members who own a stock: buys and sells follow the trade wait too.
create or replace function public.stock_members(p_ticker text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  tk text := upper(left(btrim(coalesce(p_ticker, '')), 12));
  pro boolean := coalesce(ci_is_pro(auth.uid()), false);
  owners jsonb;
  moves jsonb;
begin
  if tk = '' then return null; end if;
  with own as (
    select p.id, p.username, p.display_name, s.delay_days, s.snapshot ->> 'asOf' as as_of, h.x as pos, coalesce(b.tier, '') as tier,
           exists (select 1 from profile_follows f where f.follower = me and f.followee = p.id) as followed
    from profile_showcase s
    join profiles p on p.id = s.user_id
    cross join lateral (select x from jsonb_array_elements(visible_holdings(p.id, s.snapshot, s) -> 'holdings') x where upper(x ->> 't') = tk limit 1) h
    left join cred_board() b on b.user_id = p.id
    where s.enabled and s.holdings <> 'none' and p.is_public and p.username is not null and p.id is distinct from me
      and (s.snapshot -> 'holdings') @> jsonb_build_array(jsonb_build_object('t', tk))
  ), ranked as (
    select o.*, row_number() over (order by followed desc, case tier when 'top_voice' then 0 when 'trusted' then 1 else 2 end,
                                   case when jsonb_typeof(pos -> 'w') = 'number' then (pos ->> 'w')::numeric end desc nulls last, username) as n
    from own o
  )
  select jsonb_build_object('total', (select count(*) from ranked), 'members', coalesce(jsonb_agg(jsonb_build_object(
           'username', username, 'display_name', display_name, 'w', pos -> 'w', 'delay_days', delay_days, 'as_of', as_of,
           'tier', nullif(tier, ''), 'followed', followed) order by n), '[]'::jsonb))
    into owners from ranked where n <= case when pro then 50 else 3 end;

  with t as (
    select p.username, p.display_name, x ->> 's' as side, (x ->> 'd')::date as d,
           coalesce((x ->> 'new')::boolean, false) as is_new, coalesce((x ->> 'all')::boolean, false) as is_all
    from profile_showcase s
    join profiles p on p.id = s.user_id
    cross join lateral jsonb_array_elements(public.trades_due(s.snapshot -> 'trades', s.trade_delay_days)) x
    where s.enabled and s.post_activity and p.is_public and p.username is not null and p.id is distinct from me
      and upper(x ->> 't') = tk and coalesce(x ->> 'd', '') ~ '^\d{4}-\d{2}-\d{2}$' and (x ->> 'd')::date >= current_date - 90
      and not exists (select 1 from holding_hidden hh where hh.user_id = p.id and hh.ticker = tk)
  )
  select jsonb_build_object('members', (select count(distinct username) from t), 'list', case when pro then coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'username', username, 'display_name', display_name, 'side', side, 'd', d, 'new', nullif(is_new, false), 'all', nullif(is_all, false))) order by d desc, username)
           from (select * from t order by d desc, username limit 12) y), '[]'::jsonb) end)
    into moves;
  return owners || jsonb_build_object('moves', moves, 'pro', pro);
end $$;
revoke execute on function public.stock_members(text) from public;
grant execute on function public.stock_members(text) to anon, authenticated, service_role;

create or replace function public.showcase_release()
returns integer language plpgsql security definer set search_path = public as $$
declare
  n integer := 0;
  r record;
begin
  perform set_config('folio.showcase_release', 'on', true);
  for r in
    select distinct on (q.user_id) q.user_id, q.snapshot, q.taken_at
    from public.profile_showcase_queue q
    join public.profile_showcase s on s.user_id = q.user_id
    where q.taken_at <= now() - make_interval(days => s.delay_days)
    order by q.user_id, q.taken_at desc
  loop
    update public.profile_showcase set snapshot = r.snapshot, released_at = r.taken_at where user_id = r.user_id;
    delete from public.profile_showcase_queue where user_id = r.user_id and taken_at <= r.taken_at;
    n := n + 1;
  end loop;
  -- Trades whose own wait ended since the last run: saving the row again posts them.
  update public.profile_showcase s set released_at = s.released_at
   where s.enabled and s.post_activity and s.trade_delay_days > 0
     and s.activity_base ? 'seen' and (s.activity_base ->> 'pid') is not distinct from (s.snapshot ->> 'pid')
     and exists (select 1 from jsonb_array_elements(public.trades_due(s.snapshot -> 'trades', s.trade_delay_days)) x
                  where not (s.activity_base -> 'seen') ? (x ->> 'k')
                    and (x ->> 'd')::date >= public.ny_today() - 14 - greatest(s.delay_days, s.trade_delay_days));
  perform set_config('folio.showcase_release', 'off', true);
  return n;
end $$;
revoke execute on function public.showcase_release() from public, anon, authenticated;
grant execute on function public.showcase_release() to service_role;
