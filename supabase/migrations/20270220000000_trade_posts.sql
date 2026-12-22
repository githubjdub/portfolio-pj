-- Every shared trade is a post of its own.
--   * New trades post one by one and reach followers, as before. Older ones ("how far back") become posts too, quietly:
--     they sit on the profile under their own date, open for upvotes and comments, and never reach feeds or alerts.
--   * Members can hide any of their posts, and hide other people's posts from their own feed.
--   * Pro members can share their trades with Pro members only.
-- Members never touch the tables directly, only through the functions below.
-- Run after 20270219000000_leaderboard.sql. Safe to run more than once.

alter table public.profile_activity add column if not exists trade_key text;                              -- "<portfolio>:<trade>"
alter table public.profile_activity add column if not exists quiet boolean not null default false;       -- history, not news
alter table public.profile_activity add column if not exists hidden_at timestamptz;                      -- hidden by its owner
alter table public.profile_activity add column if not exists day date not null default public.ny_today(); -- the date it sits under

-- Posts that held several trades become one post each. The first trade keeps the post's upvotes and comments.
insert into public.profile_activity (user_id, items, as_of, created_at)
select a.user_id, jsonb_build_array(i - 'recap'), a.as_of, a.created_at
from public.profile_activity a cross join lateral jsonb_array_elements(a.items) with ordinality x(i, n)
where a.kind = 'trades' and jsonb_typeof(a.items) = 'array' and jsonb_array_length(a.items) > 1 and n > 1
  and not exists (select 1 from jsonb_array_elements(a.items) o where coalesce(o ->> 'k', '') not in ('buy', 'sell'))
order by a.id, n;
update public.profile_activity set items = jsonb_build_array((items -> 0) - 'recap')
 where kind = 'trades' and jsonb_typeof(items) = 'array' and (jsonb_array_length(items) > 1 or items -> 0 ? 'recap')
   and not exists (select 1 from jsonb_array_elements(items) o where coalesce(o ->> 'k', '') not in ('buy', 'sell'));
update public.profile_activity a set day = z.d
  from (select id, case when kind = 'trades' and items -> 0 ->> 'd' ~ '^\d{4}-\d{2}-\d{2}$' then (items -> 0 ->> 'd')::date
                        else (created_at at time zone 'America/New_York')::date end as d from public.profile_activity) z
 where z.id = a.id and a.day is distinct from z.d;
create unique index if not exists profile_activity_trade on public.profile_activity (user_id, trade_key) where trade_key is not null;
create index if not exists profile_activity_day on public.profile_activity (user_id, day desc, id desc);

-- Posts someone doesn't want in their own feed.
create table if not exists public.post_hides (
  user_id    uuid not null references auth.users (id) on delete cascade,
  post_id    bigint not null references public.profile_activity (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);
alter table public.post_hides enable row level security;
revoke all on public.post_hides from anon, authenticated;
grant all on public.post_hides to service_role;

-- Who can see a member's trades: everyone, or Pro members only.
alter table public.comment_settings add column if not exists trades_for text not null default 'everyone';
do $$ begin
  alter table public.comment_settings add constraint comment_settings_trades_for check (trades_for in ('everyone', 'pro'));
exception when duplicate_object then null; end $$;

create or replace function public.can_see_trades(p_owner uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select trades_for from public.comment_settings where user_id = p_owner), 'everyone') = 'everyone'
      or p_owner is not distinct from auth.uid() or public.ci_is_pro(auth.uid());
$$;
revoke execute on function public.can_see_trades(uuid) from public, anon, authenticated;

-- Trades that show elsewhere (trade lists, stock pages): the wait is over and their post isn't hidden.
create or replace function public.shown_trades(p_uid uuid, snap jsonb, wait int)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by n), '[]'::jsonb)
  from jsonb_array_elements(public.trades_due(snap -> 'trades', wait)) with ordinality y(x, n)
  where not exists (select 1 from public.profile_activity a where a.user_id = p_uid and a.hidden_at is not null
                    and a.trade_key = coalesce(snap ->> 'pid', '') || ':' || (x ->> 'k'));
$$;
revoke execute on function public.shown_trades(uuid, jsonb, int) from public, anon, authenticated;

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
      where n <= 1000 and coalesce(x ->> 'k', '') <> '' and coalesce(x ->> 't', '') <> ''
        and coalesce(x ->> 'd', '') ~ '^\d{4}-\d{2}-\d{2}$' and (x ->> 'd')::date >= coalesce(since, date '1900-01-01')), '[]'::jsonb))
  end;
$$;

create or replace function public.post_items(a public.profile_activity)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  p public.profiles;
  s public.profile_showcase;
  cur jsonb;
  prev jsonb;
  prev_period date;
  gone_items jsonb;
  new_items jsonb;
  out_items jsonb;
begin
  select * into p from profiles where id = a.user_id;
  if p.id is null or p.username is null or not (p.is_public or p.id is not distinct from auth.uid()) then return null; end if;
  select * into s from profile_showcase where user_id = a.user_id;
  if not coalesce(s.enabled, false) then return null; end if;
  if a.hidden_at is not null and a.user_id is distinct from auth.uid() then return null; end if;

  if a.kind = 'trades' then
    if not s.post_activity or not can_see_trades(a.user_id) then return null; end if;
    -- History follows "how far back" and the portfolio being shared.
    if a.quiet and (a.day < activity_since(s.activity_window, s.activity_started_at) or not starts_with(a.trade_key, coalesce(s.snapshot ->> 'pid', '') || ':')) then return null; end if;
    select jsonb_agg(i order by n) into out_items
      from jsonb_array_elements(case when jsonb_typeof(a.items) = 'array' then a.items else '[]'::jsonb end) with ordinality x(i, n)
      where not exists (select 1 from holding_hidden hh where hh.user_id = a.user_id and hh.ticker = upper(i ->> 't'));
    return out_items;
  end if;

  if s.holdings = 'none' or a.period + 21 > ny_today()
     or not exists (select 1 from monthly_report_settings ms where ms.user_id = a.user_id and ms.enabled) then return null; end if;
  select visible_holdings(a.user_id, r.snapshot, s) -> 'holdings' into cur
    from monthly_reports r where r.user_id = a.user_id and r.period = a.period;
  if jsonb_typeof(cur) is distinct from 'array' or jsonb_array_length(cur) = 0 then return null; end if;
  select r.period, visible_holdings(a.user_id, r.snapshot, s) -> 'holdings' into prev_period, prev
    from monthly_reports r where r.user_id = a.user_id and r.period < a.period order by r.period desc limit 1;
  if jsonb_typeof(prev) = 'array' then
    select jsonb_agg(h ->> 't' order by n) into new_items from (select h, n from jsonb_array_elements(cur) with ordinality x(h, n)
      where not exists (select 1 from jsonb_array_elements(prev) q where q ->> 't' = h ->> 't') order by n limit 6) z;
    select jsonb_agg(h ->> 't' order by n) into gone_items from (select h, n from jsonb_array_elements(prev) with ordinality x(h, n)
      where not exists (select 1 from jsonb_array_elements(cur) q where q ->> 't' = h ->> 't') order by n limit 6) z;
  end if;
  return jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('k', 'report', 'p', a.period, 'scope', s.holdings, 'n', jsonb_array_length(cur),
    'top', (select jsonb_agg(jsonb_build_object('t', h -> 't', 'w', h -> 'w') order by n) from jsonb_array_elements(cur) with ordinality x(h, n) where n <= 5),
    'since', case when jsonb_typeof(prev) = 'array' then prev_period end, 'new', new_items, 'gone', gone_items)));
end $$;
revoke execute on function public.post_items(public.profile_activity) from public, anon, authenticated;
grant execute on function public.post_items(public.profile_activity) to service_role;

-- Makes a post for every shared trade that has none yet. p_news: the trades to tell followers about; the rest is history.
-- Returns the ids of the news.
create or replace function public.sync_trade_posts(p_uid uuid, p_snap jsonb, p_wait int, p_since date, p_news jsonb, p_as_of timestamptz)
returns bigint[] language plpgsql security definer set search_path = public set client_min_messages = warning as $$
declare
  pre text := coalesce(p_snap ->> 'pid', '') || ':';
  room int := 30 - (select count(*) from profile_activity where user_id = p_uid and kind = 'trades' and not quiet and created_at > now() - interval '1 day');
  made bigint[];
begin
  create temp table if not exists _tp (key text primary key, d date, item jsonb, news boolean, n bigint) on commit drop;
  truncate _tp;
  insert into _tp
  select pre || (x ->> 'k'), (x ->> 'd')::date,
         jsonb_strip_nulls(jsonb_build_object('k', x ->> 's', 't', x ->> 't', 'd', x ->> 'd', 'new', x -> 'new', 'all', x -> 'all', 'chg', x -> 'chg', 'rng', x -> 'rng')),
         p_news ? (x ->> 'k'), n
  from jsonb_array_elements(trades_due(p_snap -> 'trades', p_wait)) with ordinality y(x, n)
  where not exists (select 1 from holding_hidden hh where hh.user_id = p_uid and hh.ticker = upper(x ->> 't'))
  on conflict do nothing;

  -- Posts from before trades had keys: same stock, side and date, one for one.
  update profile_activity a set trade_key = m.key
    from (select t.key, e.id from
            (select key, item ->> 't' as t, item ->> 'k' as k, d, row_number() over (partition by item ->> 't', item ->> 'k', d order by n desc) as r from _tp
              where not exists (select 1 from profile_activity q where q.user_id = p_uid and q.trade_key = _tp.key)) t
          join (select id, items -> 0 ->> 't' as t, items -> 0 ->> 'k' as k, day as d, row_number() over (partition by items -> 0 ->> 't', items -> 0 ->> 'k', day order by id) as r
                  from profile_activity where user_id = p_uid and kind = 'trades' and trade_key is null and items -> 0 ? 't') e using (t, k, d, r)) m
   where a.id = m.id;

  -- History follows the portfolio: corrected trades are corrected, deleted ones go, unless people already joined in.
  update profile_activity a set items = jsonb_build_array(t.item), day = t.d
    from _tp t where a.user_id = p_uid and a.quiet and a.trade_key = t.key and a.items -> 0 is distinct from t.item;
  delete from profile_activity a
   where a.user_id = p_uid and a.quiet and a.hidden_at is null and starts_with(a.trade_key, pre)
     and a.day >= (select case when count(*) >= 300 then min((x ->> 'd')::date) + 1 else coalesce(p_since, date '1900-01-01') end
                     from jsonb_array_elements(case when jsonb_typeof(p_snap -> 'trades') = 'array' then p_snap -> 'trades' else '[]'::jsonb end) x)
     and not exists (select 1 from jsonb_array_elements(case when jsonb_typeof(p_snap -> 'trades') = 'array' then p_snap -> 'trades' else '[]'::jsonb end) x where pre || (x ->> 'k') = a.trade_key)
     and not exists (select 1 from post_comments c where c.post_id = a.id)
     and not exists (select 1 from cred_votes v where v.author = p_uid and v.target = 'p:' || a.id)
     and not exists (select 1 from coin_awards w where w.recipient = p_uid and w.target = 'p:' || a.id);

  -- At most 30 a day reach followers. A busier day still shows in full on the profile.
  with fresh as (select t.*, row_number() over (partition by t.news order by t.d, t.n desc) as r from _tp t
                  where not exists (select 1 from profile_activity a where a.user_id = p_uid and a.trade_key = t.key)),
  ins as (insert into profile_activity (user_id, items, as_of, day, trade_key, quiet)
          select p_uid, jsonb_build_array(item), coalesce(p_as_of, now()), d, key, not (news and r <= room) from fresh order by d, n desc
          on conflict do nothing returning id, quiet)
  select array_agg(id order by id) filter (where not quiet) into made from ins;
  return made;
end $$;
revoke execute on function public.sync_trade_posts(uuid, jsonb, int, date, jsonb, timestamptz) from public, anon, authenticated;

-- Runs when a snapshot goes public: posts new trades one by one, and tells followers who asked once.
drop function if exists public.showcase_activity(uuid, jsonb, jsonb, text, boolean, timestamptz, int, int);
create or replace function public.showcase_activity(uid uuid, base jsonb, snap jsonb, mode text, perf boolean, as_of timestamptz, p_delay int, p_wait int, p_since date)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  trades jsonb := public.trades_due(snap -> 'trades', p_wait);
  -- How old a trade may be and still go out as news: two weeks after it was due, or the reported quarter.
  oldest date := case when p_delay = 90 and coalesce(snap ->> 'asOf', '') ~ '^\d{4}-\d{2}-\d{2}$' then date_trunc('quarter', (snap ->> 'asOf')::date)::date
                      else public.ny_today() - 14 - greatest(coalesce(p_delay, 0), coalesce(p_wait, 0)) end;
  keys jsonb;
  news jsonb := '[]'::jsonb;
  items jsonb;
  made bigint[];
begin
  if snap is null or snap = '{}'::jsonb then return null; end if;
  if base ? 'seen' and (base ->> 'pid') is not distinct from (snap ->> 'pid') then
    -- Trades still waiting stay out of the list, so they're news when their time comes. Ones already posted stay in it,
    -- so changing a delay never posts a trade twice.
    select coalesce(jsonb_agg(k), '[]'::jsonb) into keys from (
      select k from (select x ->> 'k' as k, 0 as o, n from jsonb_array_elements(trades) with ordinality y(x, n)
                     union all select v, 1, n from jsonb_array_elements_text(base -> 'seen') with ordinality y(v, n)) u
      group by k order by min(o), min(n) limit 2000) z;
    select coalesce(jsonb_agg(x -> 'k'), '[]'::jsonb) into news from jsonb_array_elements(trades) x
     where not (base -> 'seen') ? (x ->> 'k') and (x ->> 'd')::date >= oldest;
  else
    -- Starting out, or another portfolio: everything made before now is history, not news.
    select coalesce(jsonb_agg(x ->> 'k'), '[]'::jsonb) into keys
      from jsonb_array_elements(case when jsonb_typeof(snap -> 'trades') = 'array' then snap -> 'trades' else '[]'::jsonb end) x;
    if base is null and not exists (select 1 from public.profile_activity where user_id = uid) then
      insert into public.profile_activity (user_id, items, as_of) values (uid, '[{"k":"started"}]', coalesce(as_of, now())) returning array[id] into made;
    end if;
  end if;
  made := coalesce(public.sync_trade_posts(uid, snap, p_wait, p_since, news, as_of), made);
  if made is null then return jsonb_build_object('pid', snap ->> 'pid', 'seen', keys); end if;

  select jsonb_agg(a.items -> 0 order by a.id) into items from public.profile_activity a where a.id = any (made);
  insert into public.ci_alerts (user_id, source, trade_id, ticker, title, body)
  select f.follower, 'member', 'act-' || made[1], items -> 0 ->> 't',
         case when jsonb_array_length(items) = 1
              then format('%s %s', coalesce(nullif(p.display_name, ''), '@' || p.username), public.activity_text(items))
              else format('%s made %s trades', coalesce(nullif(p.display_name, ''), '@' || p.username), jsonb_array_length(items)) end,
         format('@%s: %s.', p.username, public.activity_text(items))
  from public.profile_follows f
  join public.profiles p on p.id = uid
  where f.followee = uid and f.notify and p.is_public and p.username is not null and public.ci_is_pro(f.follower)
  on conflict do nothing;
  return jsonb_build_object('pid', snap ->> 'pid', 'seen', keys);
end $$;
revoke execute on function public.showcase_activity(uuid, jsonb, jsonb, text, boolean, timestamptz, int, int, date) from public, anon, authenticated;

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
                  where not exists (select 1 from public.holding_hidden hh where hh.user_id = s.user_id and hh.ticker = upper(x ->> 't'))
                    and not exists (select 1 from public.profile_activity a where a.user_id = s.user_id
                                    and a.trade_key = coalesce(s.snapshot ->> 'pid', '') || ':' || (x ->> 'k')));
  perform set_config('folio.showcase_release', 'off', true);
  perform public.monthly_report_posts();
  return n;
end $$;
revoke execute on function public.showcase_release() from public, anon, authenticated;
grant execute on function public.showcase_release() to service_role;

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
    cross join lateral jsonb_array_elements(public.shown_trades(p.id, s.snapshot, s.trade_delay_days)) x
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

-- A member's shared trades, without ones still waiting or hidden. {"locked": true} when they're for Pro members.
create or replace function public.public_trades(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not public.activity_visible(p.id) then null
              when not public.can_see_trades(p.id) then jsonb_build_object('locked', true)
              else jsonb_build_object(
      'trades', public.shown_trades(p.id, s.snapshot, s.trade_delay_days),
      'window', s.activity_window, 'started', s.activity_started_at, 'detail', s.activity_detail,
      'as_of', s.snapshot ->> 'asOf', 'delay_days', s.delay_days, 'trade_delay_days', s.trade_delay_days) end
  from public.profiles p join public.profile_showcase s on s.user_id = p.id
  where p.username = lower(btrim(coalesce(name, ''))) and (p.is_public or p.id = auth.uid());
$$;
revoke all on function public.public_trades(text) from public;
grant execute on function public.public_trades(text) to anon, authenticated, service_role;

-- A profile's posts, by date, newest first. p_side: only buys or only sells. p_to: posts up to a date.
-- p_hidden: the owner's hidden ones. "locked": how many trade posts are for Pro members only.
drop function if exists public.member_activity(text, bigint, integer);
create or replace function public.member_activity(name text, before_id bigint default null, lim integer default 10, p_side text default null, p_to date default null, p_hidden boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid;
  s public.profile_showcase;
  mine boolean;
  see boolean;
  reports boolean;
  since date;
  pre text;
  cur public.profile_activity;
  n int := least(greatest(coalesce(lim, 10), 1), 50);
  tot jsonb;
  page jsonb;
begin
  select id into uid from profiles where username = lower(btrim(coalesce(name, '')));
  if uid is null or not posts_visible(uid) then return jsonb_build_object('posting', false, 'posts', '[]'::jsonb); end if;
  select * into s from profile_showcase where user_id = uid;
  mine := uid is not distinct from auth.uid();
  see := can_see_trades(uid);
  reports := s.holdings <> 'none' and exists (select 1 from monthly_report_settings ms where ms.user_id = uid and ms.enabled);
  since := activity_since(s.activity_window, s.activity_started_at);
  pre := coalesce(s.snapshot ->> 'pid', '') || ':';
  if before_id is not null then select a.* into cur from profile_activity a where a.id = before_id and a.user_id = uid; end if;

  -- The same rules as post_items, once for the whole profile, so a long history stays quick.
  with base as materialized (
    select a.id, a.day, a.kind, a.hidden_at, a.items -> 0 ->> 'k' as k from profile_activity a
    where a.user_id = uid and case a.kind when 'report' then reports else
        s.post_activity and a.items -> 0 ->> 'k' <> 'started'
        and (not a.quiet or (a.day >= since and starts_with(a.trade_key, pre)))
        and not exists (select 1 from holding_hidden hh where hh.user_id = uid and hh.ticker = upper(a.items -> 0 ->> 't')) end
  ), open_ as (select * from base where hidden_at is null and (see or kind = 'report'))
  select jsonb_build_object(
      'total', jsonb_build_object('buy', (select count(*) from open_ where k = 'buy'), 'sell', (select count(*) from open_ where k = 'sell'), 'report', (select count(*) from open_ where kind = 'report')),
      'years', (select coalesce(jsonb_agg(y order by y desc), '[]'::jsonb) from (select distinct extract(year from day)::int as y from open_) q),
      'first', (select min(day) from open_ where kind = 'trades'),
      'hidden', case when mine then (select count(*) from base where hidden_at is not null) end,
      'locked', case when not see then (select count(*) from base where kind = 'trades' and hidden_at is null) end),
    (select jsonb_agg(z.id order by z.day desc, z.id desc) from (
       select b.id, b.day from base b
       where case when coalesce(p_hidden, false) and mine then b.hidden_at is not null else b.hidden_at is null and (see or b.kind = 'report') end
         and (p_side is null or b.k = p_side) and (p_to is null or b.day <= p_to)
         and (before_id is null or (b.day, b.id) < (cur.day, cur.id))
       order by b.day desc, b.id desc limit n + 1) z)
    into tot, page;

  return jsonb_strip_nulls(tot) || jsonb_build_object(
    'v', 2, 'posting', true, 'trades', activity_visible(uid), 'more', coalesce(jsonb_array_length(page), 0) > n,
    'audience', coalesce((select trades_for from comment_settings where user_id = uid), 'everyone'),
    'started', (select min(a.created_at) from profile_activity a where a.user_id = uid and a.items -> 0 ->> 'k' = 'started' and s.post_activity),
    'posts', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', a.id, 'items', v.items, 'as_of', a.as_of, 'created_at', a.created_at, 'day', a.day,
                'quiet', nullif(a.quiet, false), 'hidden', case when a.hidden_at is not null then true end)) order by a.day desc, a.id desc)
      from jsonb_array_elements(coalesce(page, '[]'::jsonb)) with ordinality q(i, r) join profile_activity a on a.id = i::text::bigint
      cross join lateral (select post_items(a) as items) v where r <= n and v.items is not null), '[]'::jsonb));
end $$;
revoke execute on function public.member_activity(text, bigint, integer, text, date, boolean) from public;
grant execute on function public.member_activity(text, bigint, integer, text, date, boolean) to anon, authenticated, service_role;

-- News from the people you follow and yourself, newest first. History and hidden posts stay out.
create or replace function public.my_feed(before_id bigint default null, lim integer default 30)
returns table (id bigint, username text, display_name text, is_pro boolean, items jsonb, as_of timestamptz, created_at timestamptz, delay_days smallint)
language sql stable security definer set search_path = public as $$
  with n as (select least(greatest(coalesce(lim, 30), 1), 100) as n), cur as (select a.created_at, a.id from public.profile_activity a where a.id = before_id),
  near as materialized (
    select a as post, p.username, p.display_name, p.plan = 'pro' as is_pro, s.delay_days
    from public.profile_activity a
    join public.profiles p on p.id = a.user_id
    join public.profile_showcase s on s.user_id = a.user_id and s.enabled
    where auth.uid() is not null and not a.quiet and a.hidden_at is null
      and (a.user_id = auth.uid() or (p.is_public and a.user_id in (select f.followee from public.profile_follows f where f.follower = auth.uid())))
      and (a.kind = 'report' or (s.post_activity and public.can_see_trades(a.user_id)))
      and not exists (select 1 from public.post_hides h where h.user_id = auth.uid() and h.post_id = a.id)
      and (before_id is null or (a.created_at, a.id) < (select c.created_at, c.id from cur c))
      and a.created_at > now() - interval '90 days'
    order by a.created_at desc, a.id desc limit (select n * 2 from n))
  select (x.post).id, x.username, x.display_name, x.is_pro, v.items, (x.post).as_of, (x.post).created_at, x.delay_days
  from near x cross join lateral (select public.post_items(x.post) as items) v
  where v.items is not null
  order by (x.post).created_at desc, (x.post).id desc limit (select n from n);
$$;
revoke execute on function public.my_feed(bigint, integer) from public, anon;
grant execute on function public.my_feed(bigint, integer) to authenticated;

-- Your own post: hidden from everyone, wherever that trade shows. Someone else's: only out of your feed.
create or replace function public.post_hide(p_post bigint, p_on boolean default true)
returns text language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  a public.profile_activity;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in first.'; end if;
  select * into a from profile_activity where id = p_post;
  if a.id is null or (a.user_id <> me and post_items(a) is null) then raise exception 'not_found' using errcode = 'P0001', hint = 'That post isn’t shared anymore.'; end if;
  if a.user_id = me then
    update profile_activity set hidden_at = case when coalesce(p_on, true) then coalesce(hidden_at, now()) end where id = a.id;
    if coalesce(p_on, true) then delete from ci_alerts where source = 'member' and trade_id = 'act-' || a.id; end if;
    return 'mine';
  elsif coalesce(p_on, true) then insert into post_hides (user_id, post_id) values (me, a.id) on conflict do nothing;
  else delete from post_hides where user_id = me and post_id = a.id; end if;
  return 'feed';
end $$;
revoke execute on function public.post_hide(bigint, boolean) from public, anon;
grant execute on function public.post_hide(bigint, boolean) to authenticated;

create or replace function public.my_comment_settings()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is not null then jsonb_build_object(
    'who', coalesce((select who from public.comment_settings where user_id = auth.uid()), 'everyone'),
    'trades_for', coalesce((select trades_for from public.comment_settings where user_id = auth.uid()), 'everyone')) end;
$$;
-- Choosing "Pro members" takes Pro. A choice made on Pro stays after it ends, so nothing goes public by itself.
create or replace function public.set_trade_audience(p_who text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in first.'; end if;
  if coalesce(p_who, '') not in ('everyone', 'pro') then raise exception 'bad' using errcode = 'P0001', hint = 'Pick who can see your trades.'; end if;
  if p_who = 'pro' and not public.ci_is_pro(auth.uid()) then raise exception 'pro' using errcode = 'P0001', hint = 'Sharing with Pro members only is part of Pro.'; end if;
  insert into public.comment_settings (user_id, trades_for) values (auth.uid(), p_who)
  on conflict (user_id) do update set trades_for = excluded.trades_for, updated_at = now();
  return public.my_comment_settings();
end $$;
revoke execute on function public.my_comment_settings() from public, anon;
revoke execute on function public.set_trade_audience(text) from public, anon;
grant execute on function public.my_comment_settings() to authenticated;
grant execute on function public.set_trade_audience(text) to authenticated;

create or replace function public.post_thread(p_post bigint)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  a public.profile_activity;
  items jsonb;
  adm boolean;
begin
  select * into a from profile_activity where id = p_post;
  if a.id is null then return null; end if;
  items := post_items(a);
  if items is null then return null; end if;
  adm := coalesce((select is_admin from profiles where id = me), false);
  return jsonb_build_object(
    'post', (select jsonb_build_object('id', a.id, 'username', p.username, 'display_name', p.display_name, 'is_pro', p.plan = 'pro',
               'items', items, 'as_of', a.as_of, 'created_at', a.created_at, 'quiet', a.quiet, 'hidden', a.hidden_at is not null) from profiles p where p.id = a.user_id),
    'gate', comment_gate(a.user_id), 'admin', adm, 'total', comment_count(a.id),
    'comments', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', c.id, 'parent', c.parent_id, 'depth', c.depth, 'at', c.created_at, 'gone', c.removed_by,
        'u', case when c.removed_by is null then p.username end,
        'name', case when c.removed_by is null then p.display_name end,
        'body', case when c.removed_by is null then c.body end,
        'edited', case when c.removed_by is null and c.edited_at is not null then true end,
        'votes', case when c.removed_by is null then (select count(*) from cred_votes v where v.author = c.author and v.target = 'c:' || c.id) end,
        'mine', case when exists (select 1 from cred_votes v where v.author = c.author and v.target = 'c:' || c.id and v.voter = me) then true end,
        'coins', case when c.removed_by is null then (select coalesce(sum(w.amount), 0) from coin_awards w where w.recipient = c.author and w.target = 'c:' || c.id) end,
        'awards', case when c.removed_by is null then (select count(*) from coin_awards w where w.recipient = c.author and w.target = 'c:' || c.id) end)) order by c.id)
      from (select x.* from post_comments x where x.post_id = a.id
              and (x.removed_by is null or exists (select 1 from post_comments k where k.parent_id = x.id))
            order by x.id limit 500) c
      left join profiles p on p.id = c.author), '[]'::jsonb));
end $$;
revoke execute on function public.post_thread(bigint) from public;
grant execute on function public.post_thread(bigint) to anon, authenticated, service_role;

-- Not needed anymore: every shared trade posts by itself, as far back as its owner picked.
drop function if exists public.post_recent_trades(jsonb);

-- Posts for the trades members already share.
do $$ declare r record; begin
  for r in select user_id, snapshot, trade_delay_days, public.activity_since(activity_window, activity_started_at) as since from public.profile_showcase
            where enabled and post_activity and jsonb_typeof(snapshot -> 'trades') = 'array' loop
    perform public.sync_trade_posts(r.user_id, r.snapshot, r.trade_delay_days, r.since, '[]'::jsonb, now());
  end loop;
end $$;
