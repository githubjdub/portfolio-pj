-- Activity history: members choose how far back visitors can see their buys and sells, and nothing is
-- lost when they stop sharing.
--
-- activity_window: 'start' (from the day they first turned posting on), '30', '90', '365' or 'all'.
-- The page publishes trades in that window (up to 300); the database trims anything older again.
-- Turning posting off hides trades and posts from visitors; it deletes nothing. Turning it back on shows
-- them again and doesn't post a second "started sharing" or flood followers with old trades.
-- Posts are no longer deleted after 90 days (they go with the account). Followers' feeds still only
-- show the last 90 days.

alter table public.profile_showcase add column if not exists activity_window text not null default 'start';
alter table public.profile_showcase add column if not exists activity_started_at timestamptz;
do $$ begin
  alter table public.profile_showcase add constraint profile_showcase_activity_window check (activity_window in ('start', '30', '90', '365', 'all'));
exception when duplicate_object then null; end $$;
grant insert (activity_window) on public.profile_showcase to authenticated;
grant update (activity_window) on public.profile_showcase to authenticated;

-- Members already posting: their history starts with their first post (or now).
update public.profile_showcase s
   set activity_started_at = coalesce((select min(a.created_at) from public.profile_activity a where a.user_id = s.user_id), now())
 where s.activity_started_at is null and (s.post_activity or exists (select 1 from public.profile_activity a where a.user_id = s.user_id));

-- The first trade date visitors may see.
create or replace function public.activity_since(win text, started timestamptz)
returns date language sql stable set search_path = public as $$
  select case coalesce(win, 'start')
    when 'all' then date '1900-01-01'
    when '30' then (now() at time zone 'UTC')::date - 30
    when '90' then (now() at time zone 'UTC')::date - 90
    when '365' then (now() at time zone 'UTC')::date - 365
    else coalesce((started at time zone 'UTC')::date, (now() at time zone 'UTC')::date) end;
$$;

-- Trades kept in a snapshot: only while posting is on, only from `since`, only the fields chosen, at most 300.
create or replace function public.showcase_trim_trades(snap jsonb, posting boolean, detail text, since date)
returns jsonb language sql stable set search_path = public as $$
  select case
    when jsonb_typeof(snap -> 'trades') <> 'array' then snap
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
      where n <= 300 and coalesce(x ->> 'k', '') <> '' and coalesce(x ->> 't', '') <> ''
        and coalesce(x ->> 'd', '') ~ '^\d{4}-\d{2}-\d{2}$' and (x ->> 'd')::date >= coalesce(since, date '1900-01-01')), '[]'::jsonb))
  end;
$$;

-- The publish trigger: as before, with the trade window.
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
      nb := public.showcase_activity(new.user_id, new.activity_base, incoming, new.holdings, new.show_performance, new.released_at);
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
        nb := public.showcase_activity(new.user_id, new.activity_base, incoming, new.holdings, new.show_performance, now());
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
      nb := public.showcase_activity(new.user_id, new.activity_base, incoming, new.holdings, new.show_performance, now());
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

-- Posts: "started sharing" only the very first time. After a pause, the baseline is set quietly so
-- followers aren't sent trades made while it was off (those still show in the profile's history).
create or replace function public.showcase_activity(uid uuid, base jsonb, snap jsonb, mode text, perf boolean, as_of timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  trades jsonb := case when jsonb_typeof(snap -> 'trades') = 'array' then snap -> 'trades' else '[]'::jsonb end;
  keys jsonb;
  items jsonb := '[]'::jsonb;
  nb jsonb;
  post_id bigint;
begin
  if snap is null or snap = '{}'::jsonb then return null; end if;
  select coalesce(jsonb_agg(x ->> 'k'), '[]'::jsonb) into keys from jsonb_array_elements(trades) x;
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
      and (x ->> 'd') >= to_char(now() - interval '14 days', 'YYYY-MM-DD'); -- older trades show in the history, not as new posts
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
revoke execute on function public.showcase_activity(uuid, jsonb, jsonb, text, boolean, timestamptz) from public, anon, authenticated;

-- A member's shared trade history for their profile: the released snapshot's trades (already past their
-- delay and window, hidden tickers removed), plus when they started sharing and the window they chose.
create or replace function public.public_trades(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.activity_visible(p.id) then jsonb_build_object(
      'trades', case when jsonb_typeof(s.snapshot -> 'trades') = 'array' then s.snapshot -> 'trades' else '[]'::jsonb end,
      'window', s.activity_window, 'started', s.activity_started_at, 'detail', s.activity_detail,
      'as_of', s.snapshot ->> 'asOf', 'delay_days', s.delay_days)
    else null end
  from public.profiles p join public.profile_showcase s on s.user_id = p.id
  where p.username = lower(btrim(coalesce(name, ''))) and (p.is_public or p.id = auth.uid());
$$;
revoke all on function public.public_trades(text) from public;
grant execute on function public.public_trades(text) to anon, authenticated, service_role;

-- One member's posts for their profile: all of them now (followers' feeds still stop at 90 days).
create or replace function public.member_activity(name text, before_id bigint default null, lim integer default 10)
returns jsonb language sql stable security definer set search_path = public as $$
  with m as (select id from public.profiles where username = lower(btrim(coalesce(name, ''))))
  select case when public.activity_visible((select id from m)) then jsonb_build_object(
    'posting', true,
    'posts', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'items', a.items, 'as_of', a.as_of, 'created_at', a.created_at) order by a.id desc)
      from (select * from public.profile_activity a where a.user_id = (select id from m)
              and (before_id is null or a.id < before_id)
            order by a.id desc limit least(greatest(coalesce(lim, 10), 1), 50)) a), '[]'::jsonb))
  else jsonb_build_object('posting', false, 'posts', '[]'::jsonb) end;
$$;
revoke execute on function public.member_activity(text, bigint, integer) from public;
grant execute on function public.member_activity(text, bigint, integer) to anon, authenticated, service_role;

-- The release step no longer deletes old posts.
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
  perform set_config('folio.showcase_release', 'off', true);
  return n;
end $$;
revoke execute on function public.showcase_release() from public, anon, authenticated;
grant execute on function public.showcase_release() to service_role;
