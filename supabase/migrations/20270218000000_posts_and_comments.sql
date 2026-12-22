-- Posts people can talk about.
--   * A monthly report becomes a post on the member's profile and in followers' feeds the day it goes public.
--   * Owners can post their recent trades once a day (trades from before they started sharing are never posted by themselves).
--   * Threaded comments on posts, with upvotes (+1 Cred, same limits as posts) and Coin awards on comments too.
--   * Post owners choose who can comment and can remove comments. Members can report comments: three reports hide one
--     until the Folio team looks at it.
-- Members never read or write these tables directly, only through the functions below.
-- Run after 20270217000000_share_card_expiry.sql. Safe to run more than once.

-- ---------------------------------------------------------------------------------------------------
-- Posts
-- ---------------------------------------------------------------------------------------------------
alter table public.profile_activity add column if not exists kind text not null default 'trades';
alter table public.profile_activity add column if not exists period date;
do $$ begin
  alter table public.profile_activity add constraint profile_activity_kind check (kind = 'trades' or (kind = 'report' and period is not null));
exception when duplicate_object then null; end $$;
create unique index if not exists profile_activity_report on public.profile_activity (user_id, period) where kind = 'report';

-- What anyone may see of a post right now, or null when it isn't shared anymore. Reports are read from the report itself,
-- so a correction, a hidden stock or switching reports off shows at once. Hidden stocks leave old trade posts too.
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

  if a.kind = 'trades' then
    if not s.post_activity then return null; end if;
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

-- Does this member post anything: trades, or monthly reports?
create or replace function public.posts_visible(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.activity_visible(uid) or exists (
    select 1 from public.profiles p join public.profile_showcase s on s.user_id = p.id
    join public.monthly_report_settings ms on ms.user_id = p.id and ms.enabled
    where p.id = uid and s.enabled and s.holdings <> 'none' and (p.is_public or p.id = auth.uid()));
$$;
revoke execute on function public.posts_visible(uuid) from public, anon, authenticated;

-- Posts each monthly report the day it goes public, once. Reports that went public more than a week ago stay history.
-- Runs with the hourly release, so nobody has to open the site.
create or replace function public.monthly_report_posts()
returns integer language plpgsql security definer set search_path = public as $$
declare
  r record;
  a public.profile_activity;
  items jsonb;
  who text;
  made integer := 0;
begin
  for r in
    select mr.user_id, mr.period, p.username, p.display_name
    from monthly_reports mr
    join monthly_report_settings ms on ms.user_id = mr.user_id and ms.enabled
    join profile_showcase s on s.user_id = mr.user_id and s.enabled and s.holdings <> 'none'
    join profiles p on p.id = mr.user_id and p.is_public and p.username is not null
    where mr.period + 21 <= ny_today()
      and greatest(mr.period + 21, (mr.filed_at at time zone 'America/New_York')::date) > ny_today() - 7
      and not exists (select 1 from profile_activity x where x.user_id = mr.user_id and x.kind = 'report' and x.period = mr.period)
    order by mr.period
  loop
    insert into profile_activity (user_id, kind, period, items, as_of)
    values (r.user_id, 'report', r.period, jsonb_build_array(jsonb_build_object('k', 'report', 'p', r.period)), now())
    on conflict do nothing returning * into a;
    continue when a.id is null;
    items := post_items(a);
    if items is null then delete from profile_activity where id = a.id; continue; end if;
    who := coalesce(nullif(r.display_name, ''), '@' || r.username);
    insert into ci_alerts (user_id, source, trade_id, ticker, title, body)
    select f.follower, 'member', 'act-' || a.id, null,
           format('%s’s %s report is out', who, to_char(r.period, 'FMMonth')),
           format('@%s’s biggest holdings: %s.', r.username, (select string_agg(format('%s %s%%', h ->> 't', h ->> 'w'), ', ' order by n)
                  from jsonb_array_elements(items -> 0 -> 'top') with ordinality x(h, n) where n <= 3))
    from profile_follows f where f.followee = r.user_id and f.notify and ci_is_pro(f.follower)
    on conflict do nothing;
    made := made + 1;
  end loop;
  return made;
end $$;
revoke execute on function public.monthly_report_posts() from public, anon, authenticated;
grant execute on function public.monthly_report_posts() to service_role;

-- As before, plus the monthly reports.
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
  perform public.monthly_report_posts();
  return n;
end $$;
revoke execute on function public.showcase_release() from public, anon, authenticated;
grant execute on function public.showcase_release() to service_role;

-- The owner's own choice: post trades made in the last 30 days that weren't posted, such as ones from before they started
-- sharing. Once a day. The same waits, hidden stocks and dollar choices apply. trades: [{k,t,s,d,new,all,chg,rng}] from the page.
create or replace function public.post_recent_trades(trades jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  s public.profile_showcase;
  wait int;
  items jsonb;
  keys jsonb;
  pid bigint;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in first.'; end if;
  perform pg_advisory_xact_lock(hashtext('folio-post:' || me::text));
  select * into s from profile_showcase where user_id = me;
  if s.user_id is null or not s.enabled or not s.post_activity then
    raise exception 'off' using errcode = 'P0001', hint = 'Turn on “Share my trades” first.';
  end if;
  if s.delay_days = 90 then raise exception 'quarterly' using errcode = 'P0001', hint = 'Your trades come out with each quarterly report.'; end if;
  if exists (select 1 from profile_activity a where a.user_id = me and a.items -> 0 ? 'recap' and a.created_at > now() - interval '1 day') then
    raise exception 'daily' using errcode = 'P0001', hint = 'You can do this once a day. New trades post by themselves.';
  end if;
  wait := greatest(s.delay_days, s.trade_delay_days);
  with t as (
    select distinct on (x ->> 'k') left(x ->> 'k', 60) as k, upper(x ->> 't') as tk, x ->> 's' as side, (x ->> 'd')::date as d,
           x -> 'new' = 'true'::jsonb as is_new, x -> 'all' = 'true'::jsonb as is_all,
           case when jsonb_typeof(x -> 'chg') = 'number' then round((x ->> 'chg')::numeric) end as chg,
           case when s.activity_detail = 'range' and x ->> 'rng' ~ '^(Up to |Over )?\$[0-9,]{1,12}( – \$[0-9,]{1,12})?$' then x ->> 'rng' end as rng, n
    from jsonb_array_elements(case when jsonb_typeof(trades) = 'array' then trades else '[]'::jsonb end) with ordinality y(x, n)
    where n <= 300 and jsonb_typeof(x) = 'object' and x ->> 's' in ('buy', 'sell') and upper(x ->> 't') ~ '^[A-Z0-9][A-Z0-9.\-]{0,11}$'
      and coalesce(x ->> 'k', '') <> '' and x ->> 'd' ~ '^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d)$|^\d{4}-(0[13-9]|1[0-2])-30$|^\d{4}-(0[13578]|1[02])-31$'
      and x ->> 'd' !~ '-02-29$'
  ), pick as (
    select t.* from t
    where d between ny_today() - 30 - wait and ny_today() - wait
      and not exists (select 1 from holding_hidden hh where hh.user_id = me and hh.ticker = t.tk)
      and not exists (select 1 from profile_activity a, jsonb_array_elements(a.items) i
                      where a.user_id = me and a.kind = 'trades' and i ->> 't' = t.tk and i ->> 'k' = t.side and i ->> 'd' = t.d::text)
    order by d desc, n limit 12
  )
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('k', side, 't', tk, 'd', d, 'new', nullif(is_new, false), 'all', nullif(is_all, false),
           'chg', case when chg between -100 and 1000000 then chg end, 'rng', rng, 'recap', true)) order by d, n), jsonb_agg(k)
    into items, keys from pick;
  if items is null then raise exception 'none' using errcode = 'P0001', hint = 'No trades from the last 30 days are left to post.'; end if;
  insert into profile_activity (user_id, items, as_of) values (me, items, now()) returning id into pid;
  -- Remember them, so widening "how far back" later doesn't post them again.
  if s.activity_base ? 'seen' then
    perform set_config('folio.showcase_release', 'on', true);
    update profile_showcase set activity_base = jsonb_set(activity_base, '{seen}', keys || (activity_base -> 'seen')) where user_id = me;
    perform set_config('folio.showcase_release', 'off', true);
  end if;
  return jsonb_build_object('id', pid, 'posted', jsonb_array_length(items));
end $$;
revoke execute on function public.post_recent_trades(jsonb) from public, anon;
grant execute on function public.post_recent_trades(jsonb) to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Comments
-- ---------------------------------------------------------------------------------------------------
create table if not exists public.post_comments (
  id         bigint generated always as identity primary key,
  post_id    bigint not null references public.profile_activity (id) on delete cascade,
  author     uuid references auth.users (id) on delete set null,       -- null once that account is deleted
  parent_id  bigint references public.post_comments (id) on delete cascade,
  depth      smallint not null default 0 check (depth between 0 and 8),
  body       text not null check (char_length(body) <= 1000),
  created_at timestamptz not null default now(),
  edited_at  timestamptz,
  removed_at timestamptz,
  removed_by text check (removed_by in ('author', 'owner', 'team', 'reports')),
  cleared_at timestamptz                                               -- the team kept it: reports no longer hide it
);
create index if not exists post_comments_post on public.post_comments (post_id, id);
create index if not exists post_comments_parent on public.post_comments (parent_id);
create index if not exists post_comments_author on public.post_comments (author, created_at);

create table if not exists public.comment_reports (
  comment_id bigint not null references public.post_comments (id) on delete cascade,
  reporter   uuid not null references auth.users (id) on delete cascade,
  reason     text not null check (reason in ('spam', 'abuse', 'scam', 'other')),
  created_at timestamptz not null default now(),
  primary key (comment_id, reporter)
);
create index if not exists comment_reports_reporter on public.comment_reports (reporter, created_at);

create table if not exists public.comment_settings (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  who        text not null default 'everyone' check (who in ('everyone', 'followers', 'off')),
  updated_at timestamptz not null default now()
);

do $$ declare t text; begin
  foreach t in array array['post_comments', 'comment_reports', 'comment_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- A deleted account takes its words with it; replies from other people stay in place.
create or replace function public.post_comments_orphan()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.author is null and old.author is not null then
    new.body := ''; new.removed_by := coalesce(new.removed_by, 'author'); new.removed_at := coalesce(new.removed_at, now());
  end if;
  return new;
end $$;
drop trigger if exists post_comments_orphan on public.post_comments;
create trigger post_comments_orphan before update of author on public.post_comments for each row execute function public.post_comments_orphan();

-- Upvotes and awards can now be on a comment: 'c:<comment id>'.
alter table public.cred_votes drop constraint if exists cred_votes_target_check;
alter table public.cred_votes add constraint cred_votes_target_check check (target ~ '^([pc]:[0-9]{1,18}|f:[0-9]{4}-[0-9]{2}-[0-9]{2})$');
alter table public.coin_awards drop constraint if exists coin_awards_target_check;
alter table public.coin_awards add constraint coin_awards_target_check check (target ~ '^([pc]:[0-9]{1,18}|f:[0-9]{4}-[0-9]{2}-[0-9]{2})$');
alter table public.ci_alerts drop constraint if exists ci_alerts_source_check;
alter table public.ci_alerts add constraint ci_alerts_source_check check (source in ('insider', 'congress', 'fund', 'member', 'comment'));

create or replace function public.cred_vote(name text, target text, on_off boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  them uuid;
  t text := btrim(coalesce(target, ''));
  ok boolean;
  today_votes int;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to upvote.'; end if;
  if t !~ '^([pc]:[0-9]{1,18}|f:[0-9]{4}-[0-9]{2}-[0-9]{2})$' then
    raise exception 'bad_target' using errcode = 'P0001', hint = 'That can''t be upvoted.';
  end if;
  select id into them from public.profiles where username = lower(btrim(coalesce(name, ''))) and (is_public or left(t, 2) = 'c:');
  if them is null then raise exception 'not_found' using errcode = 'P0001', hint = 'That profile is private or doesn''t exist.'; end if;
  if them = me then raise exception 'self' using errcode = 'P0001', hint = 'You can''t upvote yourself.'; end if;

  if not coalesce(on_off, true) then
    delete from public.cred_votes v where v.voter = me and v.author = them and v.target = t;
  else
    if not public.cred_voter_ok(me) then
      raise exception 'not_yet' using errcode = 'P0001',
        hint = 'Upvoting opens once you have a username, your account is a week old and you''ve added a trade.';
    end if;
    if left(t, 2) = 'p:' then
      select exists (select 1 from public.profile_activity a where a.id = substr(t, 3)::bigint and a.user_id = them
                     and public.post_items(a) is not null) into ok;
    elsif left(t, 2) = 'c:' then
      select exists (select 1 from public.post_comments c join public.profile_activity a on a.id = c.post_id
                     where c.id = substr(t, 3)::bigint and c.author = them and c.removed_by is null and public.post_items(a) is not null) into ok;
    else
      select exists (select 1 from public.profile_filings f join public.profile_showcase s on s.user_id = f.user_id
                     where f.user_id = them and f.period = substr(t, 3)::date and s.enabled and s.holdings <> 'none') into ok;
    end if;
    if not ok then raise exception 'not_found' using errcode = 'P0001', hint = 'That post isn''t shared anymore.'; end if;
    perform pg_advisory_xact_lock(hashtext('folio-vote:' || me::text));
    select count(*) into today_votes from public.cred_votes where voter = me and created_at > now() - interval '1 day';
    if today_votes >= 200 then
      raise exception 'vote_limit' using errcode = 'P0001', hint = 'That''s 200 upvotes today. Try again tomorrow.';
    end if;
    insert into public.cred_votes (voter, author, target) values (me, them, t) on conflict do nothing;
  end if;
  return jsonb_build_object('target', t, 'voted', coalesce(on_off, true),
    'count', (select count(*) from public.cred_votes v where v.author = them and v.target = t));
end $$;
revoke execute on function public.cred_vote(text, text, boolean) from public, anon;
grant execute on function public.cred_vote(text, text, boolean) to authenticated;

create or replace function public.coin_award(name text, target text, amount int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  them uuid;
  t text := btrim(coalesce(target, ''));
  s public.coin_settings;
  ok boolean;
  g int; e int;
  from_gift int;
  given int;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to award Coins.'; end if;
  select * into s from public.coin_settings where id = 1;
  if not coalesce(s.awards_enabled, false) then raise exception 'off' using errcode = 'P0001', hint = 'Coin awards are paused right now.'; end if;
  if amount is null or not (amount = any (s.sizes)) then raise exception 'bad_amount' using errcode = 'P0001', hint = 'Pick one of the award sizes.'; end if;
  if t !~ '^([pc]:[0-9]{1,18}|f:[0-9]{4}-[0-9]{2}-[0-9]{2})$' then
    raise exception 'bad_target' using errcode = 'P0001', hint = 'That can''t be awarded.';
  end if;
  if not exists (select 1 from public.profiles where id = me and username is not null) then
    raise exception 'username' using errcode = 'P0001', hint = 'Pick a username first.';
  end if;
  select id into them from public.profiles where username = lower(btrim(coalesce(name, ''))) and (is_public or left(t, 2) = 'c:');
  if them is null then raise exception 'not_found' using errcode = 'P0001', hint = 'That profile is private or doesn''t exist.'; end if;
  if them = me then raise exception 'self' using errcode = 'P0001', hint = 'You can''t award yourself.'; end if;
  if left(t, 2) = 'p:' then
    select exists (select 1 from public.profile_activity a where a.id = substr(t, 3)::bigint and a.user_id = them
                     and public.post_items(a) is not null) into ok;
  elsif left(t, 2) = 'c:' then
    select exists (select 1 from public.post_comments c join public.profile_activity a on a.id = c.post_id
                   where c.id = substr(t, 3)::bigint and c.author = them and c.removed_by is null and public.post_items(a) is not null) into ok;
  else
    select exists (select 1 from public.profile_filings f join public.profile_showcase sc on sc.user_id = f.user_id
                   where f.user_id = them and f.period = substr(t, 3)::date and sc.enabled and sc.holdings <> 'none') into ok;
  end if;
  if not ok then raise exception 'not_found' using errcode = 'P0001', hint = 'That post isn''t shared anymore.'; end if;

  perform public.coin_grant_stipend(me);
  perform pg_advisory_xact_lock(hashtext('folio-coins:' || me::text));

  if (select count(*) from public.coin_awards where giver = me and created_at > now() - interval '1 day') >= s.daily_awards then
    raise exception 'award_limit' using errcode = 'P0001', hint = format('That''s %s awards today. Try again tomorrow.', s.daily_awards);
  end if;
  select coalesce(sum(a.amount), 0) into given from public.coin_awards a
  where a.giver = me and a.recipient = them and a.created_at >= public.coin_month_start();
  if given + amount > s.pair_cap then
    raise exception 'pair_cap' using errcode = 'P0001',
      hint = format('You can give one member up to %s Coins a month. %s left for them this month.', s.pair_cap, greatest(s.pair_cap - given, 0));
  end if;
  select b.gift, b.earned into g, e from public.coin_balances(me) b;
  if g + e < amount then
    raise exception 'balance' using errcode = 'P0001',
      hint = case when g + e = 0 then 'You have no Coins to give. Pro members get Coins every month.' else format('You have %s Coins to give.', g + e) end;
  end if;

  from_gift := least(g, amount);
  insert into public.coin_awards (giver, recipient, target, amount) values (me, them, t, amount);
  if from_gift > 0 then
    insert into public.coin_ledger (user_id, bucket, kind, amount, other, ref) values (me, 'gift', 'award_sent', -from_gift, them, t);
  end if;
  if amount > from_gift then
    insert into public.coin_ledger (user_id, bucket, kind, amount, other, ref) values (me, 'earned', 'award_sent', -(amount - from_gift), them, t);
  end if;
  insert into public.coin_ledger (user_id, bucket, kind, amount, other, ref, available_at)
  values (them, 'earned', 'award_received', amount, me, t, now() + make_interval(days => s.hold_days));

  return jsonb_build_object('target', t, 'amount', amount,
    'coins', (select coalesce(sum(a.amount), 0) from public.coin_awards a where a.recipient = them and a.target = t),
    'awards', (select count(*) from public.coin_awards a where a.recipient = them and a.target = t),
    'balance', (select b.gift + b.earned from public.coin_balances(me) b));
end $$;
revoke execute on function public.coin_award(text, text, int) from public, anon;
grant execute on function public.coin_award(text, text, int) to authenticated;

-- Null when a comment is fine to post, else a message for the person writing it. Same word list as names and bios, but word
-- by word: in a sentence "anyone who really" must not count as a blocked word. Dividend talk ("cum-dividend") is fine.
create or replace function public.comment_problem(txt text)
returns text language plpgsql stable security definer set search_path = public as $$
declare
  t text := regexp_replace(coalesce(txt, ''), '\mcum[\s-]*(div|rights|coupon)', '\1', 'gi');
  p text;
begin
  if char_length(btrim(coalesce(txt, ''))) = 0 then return 'Write something first.'; end if;
  if char_length(txt) > 1000 then return 'Comments can have up to 1,000 characters.'; end if;
  if exists (select 1 from regexp_split_to_table(regexp_replace(name_normalize(t), '[^a-z]+', ' ', 'g'), ' ') w
             join blocked_terms b on (b.match = 'anywhere' and w ~ term_pattern(b.term))
                                  or (b.match = 'word' and w ~ ('^' || term_pattern(b.term) || '(e?s|ers?|ing)?$'))
             where w <> '') then
    return 'Please keep it friendly: one of those words isn’t allowed on Folio.';
  end if;
  p := bio_link_problem(txt);
  return regexp_replace(p, '^Bios', 'Comments');
end $$;
revoke execute on function public.comment_problem(text) from public, anon, authenticated;

-- Whether I can comment on a member's posts: 'ok', or why not.
create or replace function public.comment_gate(p_owner uuid)
returns text language sql stable security definer set search_path = public as $$
  select case
    when coalesce((select who from public.comment_settings where user_id = p_owner), 'everyone') = 'off' then 'off'
    when auth.uid() is null then 'sign_in'
    when not exists (select 1 from public.profiles where id = auth.uid() and username is not null) then 'username'
    when auth.uid() = p_owner then 'ok'
    when (select who from public.comment_settings where user_id = p_owner) = 'followers'
         and not exists (select 1 from public.profile_follows f where f.follower = auth.uid() and f.followee = p_owner) then 'followers'
    else 'ok' end;
$$;
revoke execute on function public.comment_gate(uuid) from public, anon, authenticated;

-- How many comments a post shows.
create or replace function public.comment_count(p_post bigint)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int from public.post_comments where post_id = p_post and removed_by is null;
$$;
revoke execute on function public.comment_count(bigint) from public, anon, authenticated;

-- The same for posts on screen (up to 100): {"<post id>": n}. Posts that aren't shared are left out.
create or replace function public.comment_counts(p_posts bigint[])
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(a.id::text, public.comment_count(a.id)), '{}'::jsonb)
  from public.profile_activity a
  where a.id = any (p_posts[1:100]) and public.post_items(a) is not null;
$$;
revoke execute on function public.comment_counts(bigint[]) from public;
grant execute on function public.comment_counts(bigint[]) to anon, authenticated, service_role;

-- One post with its comments, oldest first (the page sorts and nests them). Anyone can read public posts.
-- A removed comment keeps its place only while replies hang from it, and never carries its words or its author.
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
               'items', items, 'as_of', a.as_of, 'created_at', a.created_at) from profiles p where p.id = a.user_id),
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

create or replace function public.comment_add(p_post bigint, p_body text, p_parent bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  a public.profile_activity;
  par public.post_comments;
  gate text;
  txt text := btrim(regexp_replace(regexp_replace(replace(coalesce(p_body, ''), E'\r', ''), '[\x01-\x08\x0B-\x1F\x7F\u200B-\u200F\u202A-\u202E\u2066-\u2069]', '', 'g'), '\n{3,}', E'\n\n', 'g'), E' \n\t');
  problem text;
  fresh boolean;
  today int;
  cid bigint;
  my_name text;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to comment.'; end if;
  select * into a from profile_activity where id = p_post;
  if a.id is null or post_items(a) is null then raise exception 'not_found' using errcode = 'P0001', hint = 'That post isn’t shared anymore.'; end if;
  gate := comment_gate(a.user_id);
  if gate <> 'ok' then
    raise exception '%', gate using errcode = 'P0001', hint = case gate
      when 'username' then 'Pick a username first, so people know who’s talking.'
      when 'followers' then 'Only followers can comment on this member’s posts.'
      else 'Comments are off for this member’s posts.' end;
  end if;
  problem := comment_problem(txt);
  if problem is not null then raise exception 'text' using errcode = 'P0001', hint = problem; end if;

  perform pg_advisory_xact_lock(hashtext('folio-comment:' || me::text));
  fresh := exists (select 1 from profiles where id = me and created_at > now() - interval '7 days');
  if fresh and me <> a.user_id and txt ~* '(https?://|www\.)' then
    raise exception 'links' using errcode = 'P0001', hint = 'You can add links once your account is a week old.';
  end if;
  select count(*) into today from post_comments where author = me and created_at > now() - interval '1 day';
  if today >= (case when fresh then 20 else 100 end) then
    raise exception 'limit' using errcode = 'P0001', hint = 'That’s a lot of comments for one day. Try again tomorrow.';
  end if;
  if (select count(*) from post_comments where author = me and created_at > now() - interval '1 minute') >= 6 then
    raise exception 'slow' using errcode = 'P0001', hint = 'You’re commenting fast. Give it a minute.';
  end if;

  if p_parent is not null then
    select * into par from post_comments where id = p_parent and post_id = a.id;
    if par.id is null or par.removed_by is not null then raise exception 'gone' using errcode = 'P0001', hint = 'That comment was removed.'; end if;
  end if;
  if exists (select 1 from post_comments where author = me and post_id = a.id and parent_id is not distinct from par.id
             and body = txt and removed_by is null and created_at > now() - interval '10 minutes') then
    raise exception 'twice' using errcode = 'P0001', hint = 'You already said that here.';
  end if;

  -- At the deepest level a reply sits next to the comment it answers.
  insert into post_comments (post_id, author, parent_id, depth, body)
  values (a.id, me, case when par.depth = 8 then par.parent_id else par.id end, case when par.id is null then 0 else least(par.depth + 1, 8) end, txt)
  returning id into cid;

  select coalesce(nullif(display_name, ''), '@' || username) into my_name from profiles where id = me;
  insert into ci_alerts (user_id, source, trade_id, title, body)
  select u, 'comment', format('cmt-%s-%s', cid, a.id),
         case when reply then my_name || ' replied to you' else my_name || ' commented on your post' end,
         case when char_length(txt) > 160 then left(txt, 157) || '…' else txt end
  from (select par.author as u, true as reply where par.author is not null
        union all select a.user_id, false where a.user_id is distinct from par.author) x
  where u <> me
  on conflict do nothing;
  return jsonb_build_object('id', cid);
end $$;
revoke execute on function public.comment_add(bigint, text, bigint) from public, anon;
grant execute on function public.comment_add(bigint, text, bigint) to authenticated;

create or replace function public.comment_edit(p_id bigint, p_body text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  txt text := btrim(regexp_replace(regexp_replace(replace(coalesce(p_body, ''), E'\r', ''), '[\x01-\x08\x0B-\x1F\x7F\u200B-\u200F\u202A-\u202E\u2066-\u2069]', '', 'g'), '\n{3,}', E'\n\n', 'g'), E' \n\t');
  c public.post_comments;
  problem text;
begin
  select * into c from post_comments where id = p_id and author = me and removed_by is null for update;
  if me is null or c.id is null then raise exception 'not_found' using errcode = 'P0001', hint = 'You can only edit your own comments.'; end if;
  problem := comment_problem(txt);
  if problem is not null then raise exception 'text' using errcode = 'P0001', hint = problem; end if;
  if txt ~* '(https?://|www\.)' and exists (select 1 from profiles where id = me and created_at > now() - interval '7 days') then
    raise exception 'links' using errcode = 'P0001', hint = 'You can add links once your account is a week old.';
  end if;
  if txt = c.body then return true; end if;
  update post_comments set body = txt, edited_at = now() where id = c.id;
  update ci_alerts set body = case when char_length(txt) > 160 then left(txt, 157) || '…' else txt end where source = 'comment' and trade_id = format('cmt-%s-%s', c.id, c.post_id);
  return true;
end $$;
revoke execute on function public.comment_edit(bigint, text) from public, anon;
grant execute on function public.comment_edit(bigint, text) to authenticated;

-- Takes a comment down: its author, the owner of the post, or the Folio team.
create or replace function public.comment_remove(p_id bigint)
returns text language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  c public.post_comments;
  owner_id uuid;
  how text;
begin
  select * into c from post_comments where id = p_id for update;
  select user_id into owner_id from profile_activity where id = c.post_id;
  how := case when me is null or c.id is null then null
              when c.author = me then 'author'
              when owner_id = me then 'owner'
              when exists (select 1 from profiles where id = me and is_admin) then 'team' end;
  if how is null then raise exception 'not_yours' using errcode = 'P0001', hint = 'You can’t remove that comment.'; end if;
  if c.removed_by is null or how = 'team' then
    -- What its author takes back is erased. What others remove is kept, out of sight, in case of a dispute.
    update post_comments set removed_by = how, removed_at = now(), body = case when how = 'author' then '' else body end where id = c.id;
  elsif how = 'author' then
    update post_comments set body = '' where id = c.id;
  end if;
  delete from ci_alerts where source = 'comment' and trade_id = format('cmt-%s-%s', c.id, c.post_id);
  if how = 'team' then
    insert into admin_actions (admin_id, admin_email, target_user_id, target_email, action, detail)
    select me, (select email from profiles where id = me), c.author, (select email from profiles where id = c.author), 'remove_comment',
           jsonb_build_object('comment', c.id, 'post', c.post_id, 'text', left(c.body, 200));
  end if;
  return how;
end $$;
revoke execute on function public.comment_remove(bigint) from public, anon;
grant execute on function public.comment_remove(bigint) to authenticated;

create or replace function public.comment_report(p_id bigint, p_reason text default 'other')
returns boolean language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  c public.post_comments;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to report a comment.'; end if;
  select * into c from post_comments where id = p_id;
  if c.id is null or c.removed_by is not null then return true; end if;
  if c.author = me then raise exception 'self' using errcode = 'P0001', hint = 'That’s your own comment. You can delete it instead.'; end if;
  if (select count(*) from comment_reports where reporter = me and created_at > now() - interval '1 day') >= 30 then
    raise exception 'limit' using errcode = 'P0001', hint = 'Thanks. That’s enough reports for one day.';
  end if;
  insert into comment_reports (comment_id, reporter, reason)
  values (c.id, me, case when p_reason in ('spam', 'abuse', 'scam') then p_reason else 'other' end) on conflict do nothing;
  -- Reports from established members hide a comment until the team has looked.
  if c.cleared_at is null and (select count(*) from comment_reports r where r.comment_id = c.id and cred_voter_ok(r.reporter)) >= 3 then
    update post_comments set removed_by = 'reports', removed_at = now() where id = c.id and removed_by is null;
  end if;
  return true;
end $$;
revoke execute on function public.comment_report(bigint, text) from public, anon;
grant execute on function public.comment_report(bigint, text) to authenticated;

-- Who can comment on my posts.
create or replace function public.my_comment_settings()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is not null then
    jsonb_build_object('who', coalesce((select who from public.comment_settings where user_id = auth.uid()), 'everyone')) end;
$$;
create or replace function public.set_comment_settings(p_who text)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in first.'; end if;
  if coalesce(p_who, '') not in ('everyone', 'followers', 'off') then raise exception 'bad' using errcode = 'P0001', hint = 'Pick who can comment.'; end if;
  insert into public.comment_settings (user_id, who) values (auth.uid(), p_who)
  on conflict (user_id) do update set who = excluded.who, updated_at = now();
  return public.my_comment_settings();
end $$;
revoke execute on function public.my_comment_settings() from public, anon;
revoke execute on function public.set_comment_settings(text) from public, anon;
grant execute on function public.my_comment_settings() to authenticated;
grant execute on function public.set_comment_settings(text) to authenticated;

-- Studio: reported comments waiting for a look, and the decision.
create or replace function public.admin_comment_reports()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then raise exception 'admins only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'week', (select count(*) from post_comments where created_at > now() - interval '7 days'),
    'people', (select count(distinct author) from post_comments where created_at > now() - interval '7 days'),
    'list', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'post', c.post_id, 'u', p.username, 'body', c.body, 'at', c.created_at,
                 'hidden', c.removed_by is not null, 'reports', r.n, 'reasons', r.why) order by r.n desc, r.latest desc)
      from (select comment_id, count(*) as n, max(created_at) as latest, array_agg(distinct reason) as why from comment_reports group by comment_id) r
      join post_comments c on c.id = r.comment_id
      left join profiles p on p.id = c.author
      where (c.removed_by is null or c.removed_by = 'reports') and (c.cleared_at is null or r.latest > c.cleared_at)), '[]'::jsonb));
end $$;
create or replace function public.admin_comment_keep(p_id bigint)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then raise exception 'admins only' using errcode = '42501'; end if;
  update post_comments set cleared_at = now(), removed_by = case when removed_by = 'reports' then null else removed_by end,
         removed_at = case when removed_by = 'reports' then null else removed_at end where id = p_id;
  return found;
end $$;
revoke execute on function public.admin_comment_reports() from public, anon;
revoke execute on function public.admin_comment_keep(bigint) from public, anon;
grant execute on function public.admin_comment_reports() to authenticated;
grant execute on function public.admin_comment_keep(bigint) to authenticated;

-- Members are told when the team removes a comment of theirs.
create or replace function public.my_account_activity()
returns table (id bigint, action text, detail jsonb, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.action,
         jsonb_strip_nulls(case a.action
           when 'set_plan' then jsonb_build_object('from', a.detail->'from', 'to', a.detail->'to', 'interval', a.detail->'interval', 'note', a.detail->'note')
           when 'set_username' then jsonb_build_object('from', a.detail->'from', 'to', a.detail->'to', 'note', a.detail->'note')
           when 'moderate_profile' then jsonb_build_object('cleared', a.detail->'cleared', 'made_private', a.detail->'made_private', 'note', a.detail->'note')
           when 'remove_comment' then jsonb_build_object('text', a.detail->'text')
           else jsonb_build_object('trades_before', a.detail->'trades_before', 'trades_after', a.detail->'trades_after', 'note', a.detail->'note')
         end),
         a.created_at
  from public.admin_actions a
  where auth.uid() is not null
    and a.target_user_id = auth.uid()
    and a.admin_id is distinct from auth.uid()
    and a.action in ('edit_portfolio', 'set_plan', 'set_username', 'moderate_profile', 'remove_comment')
  order by a.created_at desc
  limit 50;
$$;

-- ---------------------------------------------------------------------------------------------------
-- Reading posts: your own are in your feed too now.
-- ---------------------------------------------------------------------------------------------------
create or replace function public.my_feed(before_id bigint default null, lim integer default 30)
returns table (id bigint, username text, display_name text, is_pro boolean, items jsonb, as_of timestamptz, created_at timestamptz, delay_days smallint)
language sql stable security definer set search_path = public as $$
  select x.id, x.username, x.display_name, x.is_pro, x.items, x.as_of, x.created_at, x.delay_days
  from (
    select a.id, p.username, p.display_name, p.plan = 'pro' as is_pro, v.items, a.as_of, a.created_at, s.delay_days
    from public.profile_activity a
    join public.profiles p on p.id = a.user_id
    join public.profile_showcase s on s.user_id = a.user_id
    cross join lateral (select public.post_items(a) as items) v
    where auth.uid() is not null
      and (a.user_id = auth.uid() or (p.is_public and a.user_id in (select f.followee from public.profile_follows f where f.follower = auth.uid())))
      and (before_id is null or a.id < before_id)
      and a.created_at > now() - interval '90 days'
      and v.items is not null
    order by a.id desc
    limit least(greatest(coalesce(lim, 30), 1), 100)) x
  order by x.id desc;
$$;
revoke execute on function public.my_feed(bigint, integer) from public, anon;
grant execute on function public.my_feed(bigint, integer) to authenticated;

create or replace function public.member_activity(name text, before_id bigint default null, lim integer default 10)
returns jsonb language sql stable security definer set search_path = public as $$
  with m as (select id from public.profiles where username = lower(btrim(coalesce(name, ''))))
  select case when public.posts_visible((select id from m)) then jsonb_build_object(
    'posting', true, 'trades', public.activity_visible((select id from m)),
    'posts', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'items', x.items, 'as_of', x.as_of, 'created_at', x.created_at) order by x.id desc)
      from (select a.id, v.items, a.as_of, a.created_at from public.profile_activity a cross join lateral (select public.post_items(a) as items) v
            where a.user_id = (select id from m) and (before_id is null or a.id < before_id) and v.items is not null
            order by a.id desc limit least(greatest(coalesce(lim, 10), 1), 50)) x), '[]'::jsonb))
  else jsonb_build_object('posting', false, 'posts', '[]'::jsonb) end;
$$;
revoke execute on function public.member_activity(text, bigint, integer) from public;
grant execute on function public.member_activity(text, bigint, integer) to anon, authenticated, service_role;

-- 'posting' also covers members who only publish monthly reports.
create or replace function public.member_follow_info(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'followers', (select count(*) from public.profile_follows f join public.profiles q on q.id = f.follower where f.followee = p.id),
    'following', (select count(*) from public.profile_follows f join public.profiles q on q.id = f.followee where f.follower = p.id and q.is_public and q.username is not null),
    'i_follow', exists (select 1 from public.profile_follows f where f.follower = auth.uid() and f.followee = p.id),
    'notify', exists (select 1 from public.profile_follows f where f.follower = auth.uid() and f.followee = p.id and f.notify),
    'posting', public.posts_visible(p.id))
  from public.profiles p
  where p.username = lower(btrim(coalesce(name, ''))) and (p.is_public or p.id = auth.uid());
$$;

-- Phones: comment alerts go out with the member alerts.
create or replace function public.ci_member_alerts_to_push()
returns table (alert_id bigint, user_id uuid, title text, body text, ticker text)
language sql stable security definer set search_path = public as $$
  select a.id, a.user_id, a.title, a.body, a.ticker from public.ci_alerts a
  where a.source in ('member', 'comment') and a.pushed_at is null and a.created_at > now() - interval '2 days'
  order by a.id limit 500;
$$;
revoke execute on function public.ci_member_alerts_to_push() from public, anon, authenticated;
grant execute on function public.ci_member_alerts_to_push() to service_role;

-- Reports that went public in the past week become posts right away.
select public.monthly_report_posts();

-- A shared profile's holdings come back in the order they were published, biggest first. Leaving out hidden stocks
-- could shuffle them.
create or replace function public.public_showcase(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select (s.snapshot - 'trades' - 'holdings') || jsonb_build_object(
           'show', jsonb_build_object('performance', s.show_performance, 'holdings', s.holdings, 'values', s.show_values),
           'updated_at', coalesce(s.released_at, s.updated_at),
           'delay_days', s.delay_days)
         || case when jsonb_typeof(s.snapshot -> 'holdings') = 'array' then jsonb_build_object('holdings',
              coalesce((select jsonb_agg(h order by n) from jsonb_array_elements(s.snapshot -> 'holdings') with ordinality q(h, n)
                        where not exists (select 1 from holding_hidden hh where hh.user_id = p.id and hh.ticker = upper(h ->> 't'))), '[]'::jsonb))
            else '{}'::jsonb end
  from public.profiles p
  join public.profile_showcase s on s.user_id = p.id
  where p.username = lower(btrim(coalesce(name, '')))
    and (p.is_public or p.id = auth.uid())
    and s.enabled
    and s.snapshot <> '{}'::jsonb;
$$;
revoke execute on function public.public_showcase(text) from public;
grant execute on function public.public_showcase(text) to anon, authenticated, service_role;
