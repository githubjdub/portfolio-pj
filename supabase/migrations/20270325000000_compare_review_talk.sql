-- Compare, look back and talk:
--   * "Compare with mine" on posts: which stocks you share with a member and how the weights differ, from what their profile shows anyway.
--   * People worth meeting: "Invests like you" and "Owns your stocks", each with the reason.
--   * Saved posts, seen only by whoever saved them.
--   * Weekly reviews: finish three and Foo gets reading glasses. One a week, never for trading or for checking more often.
--   * Members' public trades of the last days in the stocks someone owns, for "My news" on Home.
--   * One discussion on each stock's page. It stays shut until 20 members share their holdings, then opens by itself.
-- Run after 20270324000000_messages.sql. Safe to run more than once.

-- ---------------------------------------------------------------------------------------------------
-- Comparing portfolios
-- ---------------------------------------------------------------------------------------------------
-- What these members show in public, as tickers and percentages. top: they share only their biggest holdings.
create or replace function public.compare_with(p_names text[])
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(x.username, jsonb_build_object('top', x.scope <> 'all', 'as_of', x.as_of, 'list', x.list)) filter (where x.list is not null), '{}'::jsonb) from (
    select p.username, s.holdings as scope, coalesce(s.snapshot ->> 'asOf', s.updated_at::text) as as_of,
           (select jsonb_agg(jsonb_build_object('t', upper(h ->> 't'), 'w', h -> 'w') order by n)
            from jsonb_array_elements(case when jsonb_typeof(v.snap -> 'holdings') = 'array' then v.snap -> 'holdings' else '[]'::jsonb end) with ordinality q(h, n) where n <= 200) as list
    from profiles p join profile_showcase s on s.user_id = p.id cross join lateral (select visible_holdings(p.id, s.snapshot, s) as snap) v
    where auth.uid() is not null and p.username = any (p_names[1:40]) and (p.is_public or p.id = auth.uid()) and s.enabled and s.holdings <> 'none' and not is_blocked(p.id, auth.uid())) x;
$$;
revoke execute on function public.compare_with(text[]) from public, anon;
grant execute on function public.compare_with(text[]) to authenticated;

-- People whose public portfolio overlaps with the one sent along (tickers and percentages; nothing is kept).
-- overlap: how much of the two portfolios is the same, 0 to 100. like: 25 or more, over at least two stocks.
create or replace function public.people_like_you(p_mine jsonb, lim integer default 8)
returns table (kind text, username text, display_name text, is_pro boolean, followers bigint, ret numeric, confirmed boolean, shared text[], shared_n integer, overlap numeric)
language sql stable security definer set search_path = public as $$
  with mine as (
    select upper(left(h ->> 't', 20)) as t, least(greatest(max((h ->> 'w')::numeric), 0), 100) as w
    from jsonb_array_elements(case when jsonb_typeof(p_mine) = 'array' then p_mine else '[]'::jsonb end) with ordinality x(h, n)
    where n <= 200 and h ->> 't' <> '' and h ->> 'w' ~ '^[0-9]{1,3}([.][0-9]{1,12})?$' group by 1
  ), them as materialized (
    select p.id, p.username, p.display_name, p.plan, v.snap -> 'holdings' as list
    from profiles p join profile_showcase s on s.user_id = p.id cross join lateral (select visible_holdings(p.id, s.snapshot, s) as snap) v
    where auth.uid() is not null and p.is_public and p.username is not null and s.enabled and s.holdings <> 'none' and p.id <> auth.uid()
      and not exists (select 1 from profile_follows f where f.follower = auth.uid() and f.followee = p.id)
      and not is_blocked(p.id, auth.uid())
    order by s.updated_at desc limit 1000
  ), same as (
    select b.id, array_agg(b.t order by b.w desc, b.t) as shared, count(*)::int as n, round(sum(b.w), 1) as overlap
    from (select c.id, m.t, least(m.w, max(case when jsonb_typeof(h -> 'w') = 'number' then (h ->> 'w')::numeric else 0 end)) as w
          from them c cross join lateral jsonb_array_elements(case when jsonb_typeof(c.list) = 'array' then c.list else '[]'::jsonb end) h
          join mine m on m.t = upper(h ->> 't') group by c.id, m.t, m.w) b
    group by b.id
  ), best as (
    select distinct on (x.uid) x.uid, x.ret, x.confirmed
    from (select c.user_id as uid, c.value as ret, true as confirmed from board_counted('1Y') c where c.value > 0 and c.as_of >= ny_today() - 10
          union all select s.user_id, s.value, false from shared_returns('1Y') s) x
    where x.uid in (select id from same) order by x.uid, x.confirmed desc
  )
  select case when m.overlap >= 25 and m.n >= 2 then 'like' else 'owns' end, c.username, c.display_name, c.plan = 'pro',
         (select count(*) from profile_follows f where f.followee = c.id), b.ret, coalesce(b.confirmed, false), m.shared[1:3], m.n, m.overlap
  from same m join them c on c.id = m.id left join best b on b.uid = c.id
  order by m.overlap >= 25 and m.n >= 2 desc, m.overlap desc, m.n desc, c.username
  limit least(greatest(coalesce(lim, 8), 1), 20);
$$;
revoke execute on function public.people_like_you(jsonb, integer) from public, anon;
grant execute on function public.people_like_you(jsonb, integer) to authenticated;

-- As before (20270317000000_share_and_earn.sql). A report's biggest holdings now also carry their share in the report before ("was").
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
  r record;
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

  select m.public_on, m.pace, visible_holdings(a.user_id, m.snapshot, s) -> 'holdings' as holdings into r
    from member_reports m where m.user_id = a.user_id and m.period = a.period;
  cur := r.holdings;
  if r.public_on is null or r.public_on > ny_today() or jsonb_typeof(cur) is distinct from 'array' or jsonb_array_length(cur) = 0 then return null; end if;
  select m.period, visible_holdings(a.user_id, m.snapshot, s) -> 'holdings' into prev_period, prev
    from member_reports m where m.user_id = a.user_id and m.period < a.period order by m.period desc limit 1;
  if jsonb_typeof(prev) = 'array' then
    select jsonb_agg(h ->> 't' order by n) into new_items from (select h, n from jsonb_array_elements(cur) with ordinality x(h, n)
      where not exists (select 1 from jsonb_array_elements(prev) q where q ->> 't' = h ->> 't') order by n limit 6) z;
    select jsonb_agg(h ->> 't' order by n) into gone_items from (select h, n from jsonb_array_elements(prev) with ordinality x(h, n)
      where not exists (select 1 from jsonb_array_elements(cur) q where q ->> 't' = h ->> 't') order by n limit 6) z;
  end if;
  return jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('k', 'report', 'p', a.period, 'q', case when r.pace = 'quarter' then true end, 'scope', s.holdings, 'n', jsonb_array_length(cur),
    'top', (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('t', h -> 't', 'w', h -> 'w',
              'was', case when jsonb_typeof(prev) = 'array' then (select q -> 'w' from jsonb_array_elements(prev) q where q ->> 't' = h ->> 't' limit 1) end)) order by n) from jsonb_array_elements(cur) with ordinality x(h, n) where n <= 5),
    'since', case when jsonb_typeof(prev) = 'array' then prev_period end, 'new', new_items, 'gone', gone_items)));
end $$;
revoke execute on function public.post_items(public.profile_activity) from public, anon, authenticated;
grant execute on function public.post_items(public.profile_activity) to service_role;

-- ---------------------------------------------------------------------------------------------------
-- Saved posts
-- ---------------------------------------------------------------------------------------------------
create table if not exists public.post_saves (
  user_id    uuid not null references auth.users (id) on delete cascade,
  post_id    bigint not null references public.profile_activity (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);
create index if not exists post_saves_post on public.post_saves (post_id);
alter table public.post_saves enable row level security;
revoke all on public.post_saves from anon, authenticated;
grant all on public.post_saves to service_role;

create or replace function public.post_save(p_post bigint, p_on boolean default true)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  a public.profile_activity;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to save posts.'; end if;
  if not coalesce(p_on, true) then delete from post_saves where user_id = me and post_id = p_post; return false; end if;
  select * into a from profile_activity where id = p_post;
  if a.id is null or post_items(a) is null then raise exception 'not_found' using errcode = 'P0001', hint = 'That post isn’t shared anymore.'; end if;
  if (select count(*) from post_saves where user_id = me) >= 500 then raise exception 'limit' using errcode = 'P0001', hint = 'You have 500 saved posts. Remove one first.'; end if;
  insert into post_saves (user_id, post_id) values (me, a.id) on conflict do nothing;
  return true;
end $$;
revoke execute on function public.post_save(bigint, boolean) from public, anon;
grant execute on function public.post_save(bigint, boolean) to authenticated;

-- My saved posts, the last saved first, in the shape of my_feed. One that isn't shared anymore stays out.
create or replace function public.saved_posts(lim integer default 100)
returns table (id bigint, username text, display_name text, is_pro boolean, items jsonb, as_of timestamptz, created_at timestamptz, delay_days smallint)
language sql stable security definer set search_path = public as $$
  select x.id, x.username, x.display_name, x.is_pro, x.items, x.as_of, x.created_at, x.delay_days
  from (select a.id, p.username, p.display_name, p.plan = 'pro' as is_pro, post_items(a) as items, a.as_of, a.created_at, s.delay_days, v.created_at as saved
        from post_saves v join profile_activity a on a.id = v.post_id join profiles p on p.id = a.user_id join profile_showcase s on s.user_id = a.user_id
        where v.user_id = auth.uid() and not is_blocked(a.user_id, auth.uid())) x
  where x.items is not null order by x.saved desc, x.id desc limit least(greatest(coalesce(lim, 100), 1), 100);
$$;
revoke execute on function public.saved_posts(integer) from public, anon;
grant execute on function public.saved_posts(integer) to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Weekly reviews
-- ---------------------------------------------------------------------------------------------------
insert into public.avatar_items (slot, id, name, unlock, need, badge, season) values
  ('eyewear', 'reading_navy', 'Navy reading glasses', 'badge', 1, 'look_back', null)
on conflict (slot, id) do update set name = excluded.name, unlock = excluded.unlock, need = excluded.need, badge = excluded.badge, season = excluded.season;

create table if not exists public.weekly_reviews (
  user_id    uuid not null references auth.users (id) on delete cascade,
  week       date not null check (extract(isodow from week) = 1),   -- the Monday of the week looked back on
  created_at timestamptz not null default now(),
  primary key (user_id, week)
);
alter table public.weekly_reviews enable row level security;
revoke all on public.weekly_reviews from anon, authenticated;
grant all on public.weekly_reviews to service_role;

-- How many weeks I've looked back on, and whether the last finished one is among them. p_done marks that one: it counts once, however often it's sent.
create or replace function public.week_review(p_done boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  monday date := ny_today() - 5 - ((extract(dow from ny_today())::int + 1) % 7);   -- the last finished week, from Saturday on
begin
  if me is null then return null; end if;
  if coalesce(p_done, false) then
    if not first_step_done(me, 'holding') then raise exception 'holding' using errcode = 'P0001', hint = 'Add a stock you own first.'; end if;
    insert into weekly_reviews (user_id, week) values (me, monday) on conflict do nothing;
  end if;
  return (select jsonb_build_object('week', monday, 'done', coalesce(bool_or(week = monday), false), 'n', count(*), 'need', 3) from weekly_reviews where user_id = me);
end $$;
revoke execute on function public.week_review(boolean) from public, anon;
grant execute on function public.week_review(boolean) to authenticated;

-- Before: 20270321000000_local_boards.sql. Look Back: weekly reviews finished, 3, then 12, 26 and 52.
create or replace function public.refresh_my_badges()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  st jsonb;
  ups jsonb;
begin
  if uid is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  perform founding_grant(uid);
  st := badge_status(uid) || (select jsonb_build_object('plus_one', jsonb_build_object('level', badge_lvl(n, '{1,3,10,25}'), 'value', n, 'next', badge_next(n, '{1,3,10,25}')))
                              from (select count(*) n from friend_invites where inviter = uid and done_at is not null) f)
                          || (select jsonb_build_object('hometown', jsonb_build_object('level', badge_lvl(n, '{1,3,6,12}'), 'value', n, 'next', badge_next(n, '{1,3,6,12}')))
                              from (select count(distinct month) n from local_wins where user_id = uid) w)
                          || (select jsonb_build_object('look_back', jsonb_build_object('level', badge_lvl(n, '{3,12,26,52}'), 'value', n, 'next', badge_next(n, '{3,12,26,52}')))
                              from (select count(*) n from weekly_reviews where user_id = uid) r);
  with want as (
    select k badge, (v ->> 'level')::int lvl from jsonb_each(st) e(k, v)
    where k <> 'bug_hunter' and (v ->> 'level')::int > 0
  ),
  prev as (select b.badge, b.level from profile_badges b where b.user_id = uid),
  ins as (
    insert into profile_badges (user_id, badge, level)
    select uid, w.badge, least(w.lvl, 99) from want w
    on conflict (user_id, badge) do update set level = excluded.level, updated_at = now()
      where profile_badges.level < excluded.level
    returning badge, level
  )
  select coalesce(jsonb_agg(jsonb_build_object('badge', i.badge, 'level', i.level, 'from', coalesce(p.level, 0))), '[]'::jsonb)
    into ups from ins i left join prev p on p.badge = i.badge;
  return jsonb_build_object('earned', badge_map(uid), 'progress', st, 'new', ups);
end $$;
revoke execute on function public.refresh_my_badges() from public, anon;
grant execute on function public.refresh_my_badges() to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Stock discussions
-- ---------------------------------------------------------------------------------------------------
-- A comment belongs to a post or to a stock.
alter table public.post_comments alter column post_id drop not null;
alter table public.post_comments add column if not exists ticker text;
alter table public.post_comments drop constraint if exists post_comments_place;
alter table public.post_comments add constraint post_comments_place check ((post_id is null) <> (ticker is null) and (ticker is null or ticker ~ '^[A-Z][A-Z0-9.-]{0,11}$'));
create index if not exists post_comments_ticker on public.post_comments (ticker, id) where ticker is not null;

-- Members who share their holdings with everyone.
create or replace function public.talk_sharing()
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int from profiles p join profile_showcase s on s.user_id = p.id where p.is_public and p.username is not null and s.enabled and s.holdings <> 'none';
$$;
-- Open once 20 of them do. It stays open after the first comment, so a conversation never disappears.
create or replace function public.talk_open()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from post_comments where ticker is not null) or talk_sharing() >= 20;
$$;
revoke execute on function public.talk_sharing() from public, anon, authenticated;
revoke execute on function public.talk_open() from public, anon, authenticated;

-- One stock's discussion, oldest first, like post_thread. While it's shut, only the team hears how far along it is.
-- holds: whoever wrote it shows this stock in their public portfolio.
create or replace function public.stock_talk(p_ticker text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  tk text := upper(btrim(coalesce(p_ticker, '')));
  adm boolean := coalesce((select is_admin from profiles where id = me), false);
begin
  if tk !~ '^[A-Z][A-Z0-9.-]{0,11}$' then return null; end if;
  if not talk_open() then return jsonb_build_object('open', false) || case when adm then jsonb_build_object('sharing', talk_sharing(), 'need', 20) else '{}'::jsonb end; end if;
  return jsonb_build_object('open', true, 'admin', adm,
    'gate', case when me is null then 'sign_in' when not exists (select 1 from profiles where id = me and username is not null) then 'username' else 'ok' end,
    'total', (select count(*) from post_comments where ticker = tk and removed_by is null),
    'comments', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'id', c.id, 'parent', c.parent_id, 'depth', c.depth, 'at', c.created_at, 'gone', c.gone,
        'u', case when c.gone is null then p.username end,
        'name', case when c.gone is null then p.display_name end,
        'body', case when c.gone is null then c.body end,
        'edited', case when c.gone is null and c.edited_at is not null then true end,
        'holds', case when c.gone is null and p.is_public and s.enabled and s.holdings <> 'none'
                       and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(v.list) = 'array' then v.list else '[]'::jsonb end) h where upper(h ->> 't') = tk) then true end,
        'votes', case when c.gone is null then (select count(*) from cred_votes z where z.author = c.author and z.target = 'c:' || c.id) end,
        'mine', case when exists (select 1 from cred_votes z where z.author = c.author and z.target = 'c:' || c.id and z.voter = me) then true end,
        'coins', case when c.gone is null then (select coalesce(sum(w.amount), 0) from coin_awards w where w.recipient = c.author and w.target = 'c:' || c.id) end,
        'awards', case when c.gone is null then (select count(*) from coin_awards w where w.recipient = c.author and w.target = 'c:' || c.id) end)) order by c.id)
      from (select x.*, case when x.removed_by is null and exists (select 1 from member_blocks b where b.blocker = me and b.blocked = x.author) then 'blocked' else x.removed_by end as gone
            from post_comments x where x.ticker = tk and (x.removed_by is null or exists (select 1 from post_comments k where k.parent_id = x.id))
            order by x.id desc limit 500) c
      left join profiles p on p.id = c.author left join profile_showcase s on s.user_id = c.author
      left join lateral (select visible_holdings(c.author, s.snapshot, s) -> 'holdings' as list) v on s.user_id is not null), '[]'::jsonb));
end $$;
revoke execute on function public.stock_talk(text) from public;
grant execute on function public.stock_talk(text) to anon, authenticated, service_role;

-- The same rules as comment_add. Only a reply lets someone know.
create or replace function public.stock_talk_add(p_ticker text, p_body text, p_parent bigint default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  tk text := upper(btrim(coalesce(p_ticker, '')));
  par public.post_comments;
  txt text := btrim(regexp_replace(regexp_replace(replace(coalesce(p_body, ''), E'\r', ''), '[\x01-\x08\x0B-\x1F\x7F\u200B-\u200F\u202A-\u202E\u2066-\u2069]', '', 'g'), '\n{3,}', E'\n\n', 'g'), E' \n\t');
  problem text;
  fresh boolean;
  cid bigint;
  my_name text;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to join in.'; end if;
  if tk !~ '^[A-Z][A-Z0-9.-]{0,11}$' or not talk_open() then raise exception 'not_found' using errcode = 'P0001', hint = 'This discussion isn’t open yet.'; end if;
  select coalesce(nullif(display_name, ''), '@' || username) into my_name from profiles where id = me and username is not null;
  if my_name is null then raise exception 'username' using errcode = 'P0001', hint = 'Pick a username first, so people know who’s talking.'; end if;
  problem := comment_problem(txt);
  if problem is not null then raise exception 'text' using errcode = 'P0001', hint = problem; end if;

  perform pg_advisory_xact_lock(hashtext('folio-comment:' || me::text));
  fresh := exists (select 1 from profiles where id = me and created_at > now() - interval '7 days');
  if fresh and txt ~* '(https?://|www\.)' then raise exception 'links' using errcode = 'P0001', hint = 'You can add links once your account is a week old.'; end if;
  if (select count(*) from post_comments where author = me and created_at > now() - interval '1 day') >= (case when fresh then 20 else 100 end) then
    raise exception 'limit' using errcode = 'P0001', hint = 'That’s a lot of comments for one day. Try again tomorrow.';
  end if;
  if (select count(*) from post_comments where author = me and created_at > now() - interval '1 minute') >= 6 then
    raise exception 'slow' using errcode = 'P0001', hint = 'You’re commenting fast. Give it a minute.';
  end if;
  if p_parent is not null then
    select * into par from post_comments where id = p_parent and ticker = tk;
    if par.id is null or par.removed_by is not null or is_blocked(par.author, me) then raise exception 'gone' using errcode = 'P0001', hint = 'That comment was removed.'; end if;
  end if;
  if exists (select 1 from post_comments where author = me and ticker = tk and parent_id is not distinct from par.id
             and body = txt and removed_by is null and created_at > now() - interval '10 minutes') then
    raise exception 'twice' using errcode = 'P0001', hint = 'You already said that here.';
  end if;

  insert into post_comments (ticker, author, parent_id, depth, body)
  values (tk, me, case when par.depth = 8 then par.parent_id else par.id end, case when par.id is null then 0 else least(par.depth + 1, 8) end, txt)
  returning id into cid;
  if par.author is not null and par.author <> me then
    insert into ci_alerts (user_id, source, trade_id, title, body)
    values (par.author, 'comment', format('cmt-%s-%s', cid, tk), my_name || ' replied to you about ' || tk, case when char_length(txt) > 160 then left(txt, 157) || '…' else txt end)
    on conflict do nothing;
  end if;
  return jsonb_build_object('id', cid);
end $$;
revoke execute on function public.stock_talk_add(text, text, bigint) from public, anon;
grant execute on function public.stock_talk_add(text, text, bigint) to authenticated;

-- As before, and now for comments on a stock too: upvotes, awards, editing, removing and the team's list of reports.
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
      select exists (select 1 from public.post_comments c left join public.profile_activity a on a.id = c.post_id
                     where c.id = substr(t, 3)::bigint and c.author = them and c.removed_by is null and (c.ticker is not null or public.post_items(a) is not null)) into ok;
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
  from_gift int; from_promo int; from_earned int;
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
    select exists (select 1 from public.post_comments c left join public.profile_activity a on a.id = c.post_id
                   where c.id = substr(t, 3)::bigint and c.author = them and c.removed_by is null and (c.ticker is not null or public.post_items(a) is not null)) into ok;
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

  select x.gift, x.promo, x.earned into from_gift, from_promo, from_earned from public.coin_split(me, amount) x;
  insert into public.coin_awards (giver, recipient, target, amount) values (me, them, t, amount);
  if from_gift > 0 then
    insert into public.coin_ledger (user_id, bucket, kind, amount, other, ref) values (me, 'gift', 'award_sent', -from_gift, them, t);
  end if;
  if from_promo > 0 then
    insert into public.coin_ledger (user_id, bucket, kind, amount, other, ref) values (me, 'promo', 'award_sent', -from_promo, them, t);
  end if;
  if from_earned > 0 then
    insert into public.coin_ledger (user_id, bucket, kind, amount, other, ref) values (me, 'earned', 'award_sent', -from_earned, them, t);
  end if;
  -- Launch Coins stay launch Coins when they change hands.
  insert into public.coin_ledger (user_id, bucket, kind, amount, other, ref, available_at)
  select them, v.bucket, 'award_received', v.n, me, t, now() + make_interval(days => s.hold_days)
  from (values ('promo', from_promo), ('earned', amount - from_promo)) v (bucket, n) where v.n > 0;

  return jsonb_build_object('target', t, 'amount', amount,
    'coins', (select coalesce(sum(a.amount), 0) from public.coin_awards a where a.recipient = them and a.target = t),
    'awards', (select count(*) from public.coin_awards a where a.recipient = them and a.target = t),
    'balance', (select b.gift + b.earned from public.coin_balances(me) b));
end $$;
revoke execute on function public.coin_award(text, text, int) from public, anon;
grant execute on function public.coin_award(text, text, int) to authenticated;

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
  update ci_alerts set body = case when char_length(txt) > 160 then left(txt, 157) || '…' else txt end where source = 'comment' and trade_id = format('cmt-%s-%s', c.id, coalesce(c.post_id::text, c.ticker));
  return true;
end $$;
revoke execute on function public.comment_edit(bigint, text) from public, anon;
grant execute on function public.comment_edit(bigint, text) to authenticated;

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
  delete from ci_alerts where source = 'comment' and trade_id = format('cmt-%s-%s', c.id, coalesce(c.post_id::text, c.ticker));
  if how = 'team' then
    insert into admin_actions (admin_id, admin_email, target_user_id, target_email, action, detail)
    select me, (select email from profiles where id = me), c.author, (select email from profiles where id = c.author), 'remove_comment',
           jsonb_build_object('comment', c.id, 'post', c.post_id, 'text', left(c.body, 200));
  end if;
  return how;
end $$;
revoke execute on function public.comment_remove(bigint) from public, anon;
grant execute on function public.comment_remove(bigint) to authenticated;

create or replace function public.admin_comment_reports()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then raise exception 'admins only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'week', (select count(*) from post_comments where created_at > now() - interval '7 days'),
    'people', (select count(distinct author) from post_comments where created_at > now() - interval '7 days'),
    'list', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'post', c.post_id, 'stock', c.ticker, 'u', p.username, 'body', c.body, 'at', c.created_at,
                 'hidden', c.removed_by is not null, 'reports', r.n, 'reasons', r.why) order by r.n desc, r.latest desc)
      from (select comment_id, count(*) as n, max(created_at) as latest, array_agg(distinct reason) as why from comment_reports group by comment_id) r
      join post_comments c on c.id = r.comment_id
      left join profiles p on p.id = c.author
      where (c.removed_by is null or c.removed_by = 'reports') and (c.cleared_at is null or r.latest > c.cleared_at)), '[]'::jsonb));
end $$;
revoke execute on function public.admin_comment_reports() from public, anon;
grant execute on function public.admin_comment_reports() to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- My news: what other members traded in these stocks
-- ---------------------------------------------------------------------------------------------------
-- The same rows as my_feed(), from everyone who shares their trades in public, for the last three days. A member's own delay, hidden posts
-- and hidden stocks count here too: a post is only here once it can be read on their profile.
create or replace function public.stock_posts(p_tickers text[])
returns table (id bigint, username text, display_name text, is_pro boolean, items jsonb, as_of timestamptz, created_at timestamptz, delay_days smallint)
language sql stable security definer set search_path = public as $$
  with mine as (select array(select distinct upper(btrim(x)) from unnest(p_tickers[1:150]) x where nullif(btrim(x), '') is not null) as t),
  near as materialized (
    select a as post, p.username, p.display_name, p.plan = 'pro' as is_pro, s.delay_days
    from profile_activity a
    join profiles p on p.id = a.user_id and p.is_public and p.username is not null
    join profile_showcase s on s.user_id = a.user_id and s.enabled and s.post_activity
    cross join mine
    where auth.uid() is not null and a.user_id <> auth.uid() and a.kind = 'trades' and not a.quiet and a.hidden_at is null
      and a.created_at > now() - interval '3 days'
      and exists (select 1 from jsonb_array_elements(case when jsonb_typeof(a.items) = 'array' then a.items else '[]'::jsonb end) i where upper(i ->> 't') = any (mine.t))
      and can_see_trades(a.user_id)
      and not is_blocked(a.user_id, auth.uid()) and not is_blocked(auth.uid(), a.user_id)
      and not exists (select 1 from post_hides h where h.user_id = auth.uid() and h.post_id = a.id)
    order by a.created_at desc, a.id desc limit 60)
  select (x.post).id, x.username, x.display_name, x.is_pro, v.items, (x.post).as_of, (x.post).created_at, x.delay_days
  from near x cross join mine cross join lateral (select post_items(x.post) as items) v
  where exists (select 1 from jsonb_array_elements(v.items) i where upper(i ->> 't') = any (mine.t))
  order by (x.post).created_at desc, (x.post).id desc limit 40;
$$;
revoke execute on function public.stock_posts(text[]) from public, anon;
grant execute on function public.stock_posts(text[]) to authenticated;
