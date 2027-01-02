-- "Approve followers": a member can have people ask before they follow.
-- profile_follows keeps meaning "follows for real", so whatever reads it (what's for followers only, messages, comments, boards, the feed)
-- stays right without a change. Whoever asked is only in follow_requests, and sees nothing more, until the member says yes or follows them back.
-- Nobody's choice changes: anyone can follow a member, as before, until that member picks otherwise. Whoever follows today stays.

create table if not exists public.follow_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  approve boolean not null default false
);
create table if not exists public.follow_requests (
  follower    uuid not null references auth.users (id) on delete cascade,
  followee    uuid not null references auth.users (id) on delete cascade,
  asked_at    timestamptz not null default now(),
  -- waiting; yes or no, as the member answered; withdrawn: whoever asked took it back. Everything but the waiting ones goes after a month.
  state       text not null default 'waiting' check (state in ('waiting', 'yes', 'no', 'withdrawn')),
  answered_at timestamptz,
  told        boolean not null default false,   -- their phone was told once
  primary key (follower, followee),
  check (follower <> followee)
);
create index if not exists follow_requests_followee on public.follow_requests (followee);
alter table public.follow_settings enable row level security;
alter table public.follow_requests enable row level security;
revoke all on public.follow_settings, public.follow_requests from anon, authenticated;
grant all on public.follow_settings, public.follow_requests to service_role;

create or replace function public.approves_followers(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from follow_settings where user_id = uid and approve);
$$;
-- Whether an earlier request still counts. A no isn't told to whoever asked: for them it stays "Requested" for 30 days, and asking again in that
-- time doesn't reach the member.
create or replace function public.follow_asked(r public.follow_requests)
returns boolean language sql stable set search_path = public as $$
  select coalesce(r.state = 'waiting' or (r.state = 'no' and r.answered_at > now() - interval '30 days'), false);
$$;
-- How many people someone asked to follow. Each one holds a place under their follow limit, so a yes never fails.
create or replace function public.follow_asks(uid uuid)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int from follow_requests r where r.follower = uid and follow_asked(r) and approves_followers(r.followee);
$$;
-- A yes: whoever asked follows from now on, also when the first answer was no.
create or replace function public.follow_let_in(p_follower uuid, p_followee uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update follow_requests r set state = 'yes', answered_at = now(), told = false where r.follower = p_follower and r.followee = p_followee and follow_asked(r);
  if not found then return false; end if;
  insert into profile_follows (follower, followee) values (p_follower, p_followee) on conflict do nothing;
  return true;
end $$;
-- Where someone stands after following, asking or stopping.
create or replace function public.follow_numbers(uid uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('count', follow_count(uid), 'asked', follow_asks(uid), 'limit', follow_limit(uid));
$$;
revoke execute on function public.approves_followers(uuid), public.follow_asked(public.follow_requests), public.follow_asks(uuid), public.follow_let_in(uuid, uuid), public.follow_numbers(uuid) from public, anon, authenticated;

-- As before, with two additions. Following someone who asked is a yes to them. And members who approve their followers get a
-- request instead of a follower.
create or replace function public.follow_member(name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  them uuid;
  cap integer;
  have integer;
  asks boolean;
  let_in boolean;
  was public.follow_requests;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to follow people.'; end if;
  select id into them from public.profiles where username = lower(btrim(coalesce(name, ''))) and is_public;
  if them is null then raise exception 'not_found' using errcode = 'P0001', hint = 'That profile is private or doesn''t exist.'; end if;
  if them = me then raise exception 'self' using errcode = 'P0001', hint = 'You can''t follow yourself.'; end if;
  if exists (select 1 from public.member_blocks where blocker = me and blocked = them) then raise exception 'blocked' using errcode = 'P0001', hint = 'You blocked this member. Unblock them first.'; end if;
  if exists (select 1 from public.member_blocks where blocker = them and blocked = me) then raise exception 'blocked' using errcode = 'P0001', hint = 'You can’t follow this member.'; end if;
  perform pg_advisory_xact_lock(hashtext('folio-follow:' || me::text));
  let_in := public.follow_let_in(them, me);
  if exists (select 1 from public.profile_follows where follower = me and followee = them) then
    return public.follow_numbers(me) || jsonb_build_object('following', true, 'let_in', let_in);
  end if;
  asks := public.approves_followers(them);
  if asks then
    if not exists (select 1 from public.profiles where id = me and username is not null) then raise exception 'username' using errcode = 'P0001', hint = 'Pick a username first, so they can see who’s asking.'; end if;
    select * into was from public.follow_requests where follower = me and followee = them;
    if public.follow_asked(was) then return public.follow_numbers(me) || jsonb_build_object('following', false, 'requested', true, 'let_in', let_in); end if;
  end if;
  cap := public.follow_limit(me);
  have := public.follow_count(me) + public.follow_asks(me);
  if have >= cap then
    raise exception 'follow_limit' using errcode = 'P0001',
      hint = format('You''re following %s of %s people.', have, cap), detail = cap::text;
  end if;
  if asks then
    -- Taken back after a no, and asked again within the month: it still counts as answered.
    insert into public.follow_requests as r (follower, followee) values (me, them)
    on conflict (follower, followee) do update set asked_at = now(), told = r.told and r.state = 'withdrawn',
      state = case when r.state = 'withdrawn' and r.answered_at > now() - interval '30 days' then 'no' else 'waiting' end,
      answered_at = case when r.state = 'withdrawn' and r.answered_at > now() - interval '30 days' then r.answered_at end;
    return public.follow_numbers(me) || jsonb_build_object('following', false, 'requested', true, 'let_in', let_in);
  end if;
  insert into public.profile_follows (follower, followee) values (me, them);
  delete from public.follow_requests where follower = me and followee = them;
  return public.follow_numbers(me) || jsonb_build_object('following', true, 'let_in', let_in);
end $$;

-- As before, and it takes back a request. The request goes first: when its yes arrives at the same moment, the follow it made goes too.
create or replace function public.unfollow_member(name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); them uuid;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in first.'; end if;
  select id into them from public.profiles where username = lower(btrim(coalesce(name, '')));
  update public.follow_requests set state = 'withdrawn' where follower = me and followee = them and state in ('waiting', 'no');
  delete from public.follow_requests where follower = me and followee = them and state = 'yes';
  delete from public.profile_follows where follower = me and followee = them;
  return public.follow_numbers(me) || jsonb_build_object('following', false);
end $$;

create or replace function public.my_follow_limit()
returns jsonb language sql stable security definer set search_path = public as $$
  select public.follow_numbers(auth.uid());
$$;

-- ---- What a member sees of it ----
-- Whether they approve their followers, who waits for an answer, whom they asked themselves, and who said yes to them in the past four weeks.
create or replace function public.my_follow_requests()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is not null then jsonb_build_object(
    'approve', approves_followers(auth.uid()),
    'waiting', coalesce((select jsonb_agg(jsonb_build_object('u', x.username, 'name', x.name, 'public', x.is_public, 'pro', x.pro, 'at', x.asked_at, 'back', x.back) order by x.asked_at desc, x.username) from (
        select p.username, case when p.is_public then nullif(p.display_name, '') end as name, p.is_public, p.plan = 'pro' as pro, r.asked_at,
               exists (select 1 from profile_follows f where f.follower = auth.uid() and f.followee = p.id) as back
        from follow_requests r join profiles p on p.id = r.follower where r.followee = auth.uid() and r.state = 'waiting' and p.username is not null
        order by r.asked_at desc limit 200) x), '[]'::jsonb),
    'asked', coalesce((select jsonb_agg(jsonb_build_object('u', p.username, 'name', case when p.is_public then nullif(p.display_name, '') end, 'at', r.asked_at) order by r.asked_at desc, p.username)
        from follow_requests r join profiles p on p.id = r.followee where r.follower = auth.uid() and follow_asked(r) and approves_followers(r.followee) and p.username is not null), '[]'::jsonb),
    'yes', coalesce((select jsonb_agg(jsonb_build_object('u', p.username, 'name', case when p.is_public then nullif(p.display_name, '') end, 'at', r.answered_at) order by r.answered_at desc, p.username)
        from follow_requests r join profiles p on p.id = r.followee join profile_follows f on f.follower = r.follower and f.followee = r.followee
        where r.follower = auth.uid() and r.state = 'yes' and r.answered_at > now() - interval '28 days' and p.username is not null), '[]'::jsonb)) end;
$$;

-- The answer: 'yes', 'no', or 'wait' to put back a no.
create or replace function public.answer_follow(p_name text, p_answer text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  them uuid;
  did boolean;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in first.'; end if;
  if coalesce(p_answer, '') not in ('yes', 'no', 'wait') then raise exception 'bad' using errcode = 'P0001', hint = 'Say yes or no.'; end if;
  select id into them from profiles where username = lower(btrim(coalesce(p_name, '')));
  if p_answer = 'yes' then did := follow_let_in(them, me);
  elsif p_answer = 'no' then update follow_requests set state = 'no', answered_at = now() where follower = them and followee = me and state = 'waiting'; did := found;
  else update follow_requests set state = 'waiting', answered_at = null where follower = them and followee = me and state = 'no'; did := found; end if;
  if not did then raise exception 'gone' using errcode = 'P0001', hint = 'They took their request back.'; end if;
  return my_follow_requests();
end $$;

-- On: people ask from now on. p_keep: what was for everyone (returns, holdings, trades) is for followers from now on, like a private page
-- elsewhere. p_public: the page was private, and people can find it again, which comes last.
-- Off: nobody has to ask anymore, so whoever is waiting follows right away.
create or replace function public.set_follow_approval(p_on boolean, p_keep boolean default false, p_public boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in first.'; end if;
  insert into follow_settings (user_id, approve) values (me, coalesce(p_on, false)) on conflict (user_id) do update set approve = excluded.approve;
  if coalesce(p_on, false) and coalesce(p_keep, false) then
    update profile_showcase s set followers_perf = s.followers_perf or s.show_performance, show_performance = false,
           followers_holdings = case when s.holdings <> 'none' then s.holdings else s.followers_holdings end, holdings = 'none'
     where s.user_id = me and (s.show_performance or s.holdings <> 'none');
    insert into comment_settings (user_id, trades_for) values (me, 'followers') on conflict (user_id) do update set trades_for = 'followers', updated_at = now();
    -- A place on the Returns board shows the percentage to everyone. Without this it counts again once the returns are public again.
    update profiles set board_returns = null where id = me and board_returns;
  end if;
  if not coalesce(p_on, false) then
    insert into profile_follows (follower, followee) select r.follower, me from follow_requests r where r.followee = me and r.state = 'waiting' on conflict do nothing;
    update follow_requests set state = 'yes', answered_at = now(), told = false where followee = me and state = 'waiting';
    delete from follow_requests where followee = me and state in ('no', 'withdrawn');
  end if;
  if coalesce(p_public, false) then update profiles set is_public = true where id = me and not is_public; end if;
  return my_follow_requests();
end $$;

-- Someone stops following me. They aren't told, and can ask (or follow) again; blocking them ends that. Without a name: everyone whose profile is
-- private or not finished, who are counted in the list but not named.
create or replace function public.remove_follower(p_name text default null)
returns integer language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); n integer;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in first.'; end if;
  with gone as (
    delete from profile_follows f using profiles p
     where f.followee = me and p.id = f.follower and case when p_name is null then not p.is_public or p.username is null else p.username = lower(btrim(p_name)) end
    returning f.follower)
  , tidy as (delete from follow_requests r using gone g where r.follower = g.follower and r.followee = me returning 1)
  select count(*)::int into n from gone;
  return n;
end $$;

-- As before, and: whether they approve their followers, whether I asked, and whether they're waiting for my answer.
create or replace function public.member_follow_info(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'followers', (select count(*) from public.profile_follows f join public.profiles q on q.id = f.follower where f.followee = p.id),
    'following', (select count(*) from public.profile_follows f join public.profiles q on q.id = f.followee where f.follower = p.id and q.is_public and q.username is not null),
    'i_follow', exists (select 1 from public.profile_follows f where f.follower = auth.uid() and f.followee = p.id),
    'notify', exists (select 1 from public.profile_follows f where f.follower = auth.uid() and f.followee = p.id and f.notify),
    'follows_me', exists (select 1 from public.profile_follows f where f.follower = p.id and f.followee = auth.uid()),
    'approve', public.approves_followers(p.id),
    'asked', public.approves_followers(p.id) and exists (select 1 from public.follow_requests r where r.follower = auth.uid() and r.followee = p.id and public.follow_asked(r)),
    'asks', exists (select 1 from public.follow_requests r where r.follower = p.id and r.followee = auth.uid() and r.state = 'waiting'),
    'blocked', exists (select 1 from public.member_blocks b where b.blocker = auth.uid() and b.blocked = p.id),
    'message', case when auth.uid() is null or auth.uid() = p.id then null else public.dm_gate(auth.uid(), p.id) end,
    'posting', public.posts_visible(p.id))
  from public.profiles p
  where p.username = lower(btrim(coalesce(name, ''))) and (p.is_public or p.id = auth.uid());
$$;

-- As before. With approval on, who follows whom is for the people let in; everyone else sees the numbers.
create or replace function public.member_follow_list(name text, which text, lim integer default 50, skip integer default 0)
returns jsonb language sql stable security definer set search_path = public as $$
  with owner as (
    select p.id, public.approves_followers(p.id) and not public.follows_member(p.id) as closed from public.profiles p
    where p.username = lower(btrim(coalesce(name, ''))) and (p.is_public or p.id = auth.uid())
  ),
  edges as (
    select case when which = 'followers' then f.follower else f.followee end as uid, f.created_at
    from public.profile_follows f cross join owner o
    where (which = 'followers' and f.followee = o.id)
       or (which = 'following' and f.follower = o.id
           and exists (select 1 from public.profiles n where n.id = f.followee and n.username is not null))
  ),
  shown as (
    select q.username, q.display_name, q.plan = 'pro' as is_pro, e.created_at,
           exists (select 1 from public.profile_follows m where m.follower = auth.uid() and m.followee = q.id) as i_follow,
           coalesce(q.id = auth.uid(), false) as is_me
    from edges e join public.profiles q on q.id = e.uid
    where q.is_public and q.username is not null
  )
  select case when not exists (select 1 from owner) then null when (select closed from owner) then '{"total": 0, "hidden": 0, "people": [], "closed": true}'::jsonb else jsonb_build_object(
    'total', (select count(*) from shown),
    'hidden', (select count(*) from edges) - (select count(*) from shown),
    'people', coalesce((select jsonb_agg(to_jsonb(x) - 'created_at' order by x.created_at desc, x.username)
                        from (select * from shown order by created_at desc, username
                              limit least(greatest(coalesce(lim, 50), 1), 100) offset greatest(coalesce(skip, 0), 0)) x), '[]'::jsonb))
  end
  where which in ('followers', 'following');
$$;

-- ---- The rest of Folio respects it too ----
-- As before, and a block ends requests as well.
create or replace function public.member_block(p_name text, p_on boolean default true)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  p public.profiles := dm_person(p_name);
begin
  if not coalesce(p_on, true) then delete from member_blocks where blocker = uid and blocked = p.id; return false; end if;
  if (select count(*) from member_blocks where blocker = uid) >= 1000 then raise exception 'limit' using errcode = 'P0001', hint = 'That’s the most people you can block.'; end if;
  insert into member_blocks (blocker, blocked) values (uid, p.id) on conflict do nothing;
  delete from profile_follows where (follower = uid and followee = p.id) or (follower = p.id and followee = uid);
  delete from follow_requests where (follower = uid and followee = p.id) or (follower = p.id and followee = uid);
  return true;
end $$;

-- As before, but a new member doesn't follow someone who approves their followers by themselves.
create or replace function public.auto_follow_creators()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- The new member follows the creators (as before)...
  insert into public.profile_follows (follower, followee)
  select new.id, p.id from public.profiles p
   where p.auto_follow and p.is_public and p.username is not null and p.id <> new.id and not public.approves_followers(p.id)
  on conflict do nothing;
  -- ...and the creators follow the new member back.
  insert into public.profile_follows (follower, followee)
  select p.id, new.id from public.profiles p
   where p.auto_follow and p.id <> new.id
  on conflict do nothing;
  return new;
exception when others then
  return new; -- never let this block a sign-up
end $$;

-- As before, and asking counts as following for the first steps.
create or replace function public.checklist_did(uid uuid, p_step text)
returns boolean language sql stable security definer set search_path = public as $$
  select case p_step
    when 'holding' then public.first_step_done(uid, 'holding') or public.first_step_given(uid, 'holding')
    when 'follow' then exists (select 1 from public.profile_follows where follower = uid) or exists (select 1 from public.follow_requests where follower = uid)
                    or exists (select 1 from public.ci_watch where user_id = uid and kind <> 'ticker')          -- a member of Congress or a fund
    when 'watch' then exists (select 1 from public.ci_watch where user_id = uid and kind = 'ticker' and label is distinct from 'From my portfolio')   -- those follow along by themselves
                   or exists (select 1 from public.user_settings where user_id = uid
                              and case when jsonb_typeof(data -> 'watchlist') = 'array' then jsonb_array_length(data -> 'watchlist') > 0 else false end)
    when 'look' then exists (select 1 from public.member_avatars where user_id = uid)
    else false end;
$$;

-- As before, and answered or withdrawn requests go after a month.
create or replace function public.ci_prune_alerts()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  delete from dm_reports where decided_at < now() - interval '1 year';
  delete from syndicate_reports where decided_at < now() - interval '1 year';
  delete from syndicate_requests where declined_at < now() - interval '30 days' or created_at < now() - interval '60 days';
  delete from board_mix x where not exists (select 1 from syndicate_members m where m.user_id = x.user_id and m.show_own);
  delete from syndicate_said where day < ny_today() - 8;
  delete from follow_requests where state <> 'waiting' and coalesce(answered_at, asked_at) < now() - interval '30 days';
  delete from ci_alerts where (read_at is not null and read_at < now() - interval '14 days') or (read_at is null and created_at < now() - interval '28 days');
  get diagnostics n = row_count;
  return n;
end $$;

-- Phones: someone asks to follow a member (ask), or said yes to them (yes). Each is told once, a minute later at the earliest. Runs with the
-- scheduled job, for members who have notifications on.
create or replace function public.follow_to_push()
returns table (user_id uuid, kind text, who jsonb, n integer) language sql security definer set search_path = public as $$
  with asked as (
    update follow_requests r set told = true where r.state = 'waiting' and not r.told and r.asked_at between now() - interval '2 days' and now() - interval '1 minute' returning r.follower, r.followee
  ), said as (
    update follow_requests r set told = true where r.state = 'yes' and not r.told and r.answered_at between now() - interval '2 days' and now() - interval '1 minute' returning r.follower, r.followee
  ), both_ as (
    select a.followee as user_id, 'ask' as kind, a.follower as other from asked a union all select s.follower, 'yes', s.followee from said s
  )
  select b.user_id, b.kind, jsonb_agg(jsonb_build_object('u', p.username, 'name', coalesce(case when p.is_public then nullif(p.display_name, '') end, '@' || p.username)) order by p.username), count(*)::int
  from both_ b join profiles p on p.id = b.other where p.username is not null group by b.user_id, b.kind;
$$;
revoke execute on function public.follow_to_push() from public, anon, authenticated;
grant execute on function public.follow_to_push() to service_role;

do $$ declare f text; begin
  foreach f in array array['my_follow_requests()', 'answer_follow(text, text)', 'set_follow_approval(boolean, boolean, boolean)', 'remove_follower(text)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
