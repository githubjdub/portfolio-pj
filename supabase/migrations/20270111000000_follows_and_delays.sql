-- Following members, and delayed profile updates.
--
-- Following: a signed-in member can follow public profiles: up to 10 on the free plan, 250 on Pro.
-- The limit is checked here, so it holds whatever the page sends. A member who moves from Pro to free
-- keeps everyone they already follow but can't add more until they are under the limit.
--
-- Delays: like members of Congress, who have up to 45 days to report a trade, a member can hold back
-- what their profile shows. New snapshots wait in profile_showcase_queue and replace the public one once
-- they are older than the delay (none, 1 day, 1 week, 30 or 45 days). Everything public reads
-- profile_showcase.snapshot (the profile, the Arena, the badge), so nothing newer reaches anyone else.
-- Turning a detail off (dollar amounts, holdings, performance) or removing the showcase applies at once.

-- ---------------------------------------------------------------------------------------------------
-- Delays
-- ---------------------------------------------------------------------------------------------------
alter table public.profile_showcase add column if not exists delay_days smallint not null default 7;
alter table public.profile_showcase add column if not exists released_at timestamptz;
update public.profile_showcase set released_at = updated_at where released_at is null;
do $$ begin
  alter table public.profile_showcase add constraint profile_showcase_delay_days check (delay_days in (0, 1, 7, 30, 45));
exception when duplicate_object then null; end $$;
grant insert (delay_days) on public.profile_showcase to authenticated;
grant update (delay_days) on public.profile_showcase to authenticated;

-- Snapshots waiting for their delay. One row per stretch of time (an hour, or longer for long delays),
-- so a page that publishes every minute doesn't pile up rows. taken_at is when its data was taken.
create table if not exists public.profile_showcase_queue (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  snapshot   jsonb not null,
  started_at timestamptz not null default now(),
  taken_at   timestamptz not null default now()
);
create index if not exists profile_showcase_queue_user on public.profile_showcase_queue (user_id, taken_at desc);
alter table public.profile_showcase_queue enable row level security;
drop policy if exists "Members read their queued updates" on public.profile_showcase_queue;
create policy "Members read their queued updates" on public.profile_showcase_queue for select to authenticated using (user_id = auth.uid());
revoke all on public.profile_showcase_queue from anon, authenticated;
grant select (id, user_id, started_at, taken_at) on public.profile_showcase_queue to authenticated;
grant all on public.profile_showcase_queue to service_role;

-- The trimming rules on their own, so queued snapshots are trimmed with the owner's current choices
-- when they're released.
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
    snap := snap - 'series' - 'returns' - 'bench' - 'total';
  end if;
  return snap;
end $$;

create or replace function public.profile_showcase_trim()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  incoming jsonb := case when jsonb_typeof(new.snapshot) = 'object' then new.snapshot else '{}'::jsonb end;
  bucket interval;
  q record;
begin
  if tg_op = 'UPDATE' then new.user_id := old.user_id; end if;
  new.updated_at := now();
  incoming := public.showcase_trim(incoming, new.show_performance, new.holdings, new.show_values);
  if pg_column_size(incoming) > 200000 then
    raise exception 'too_large' using errcode = 'P0001', hint = 'The showcase is too large to save.';
  end if;

  if coalesce(current_setting('folio.showcase_release', true), '') = 'on' then
    -- showcase_release() is moving a queued snapshot into place.
    new.snapshot := incoming;
    return new;
  end if;

  if not new.enabled then
    -- Removed from the profile: nothing waits to come back later.
    delete from public.profile_showcase_queue where user_id = new.user_id;
    new.snapshot := incoming;
    new.released_at := now();
    return new;
  end if;

  if new.delay_days = 0 then
    delete from public.profile_showcase_queue where user_id = new.user_id;
    new.snapshot := incoming;
    new.released_at := now();
    return new;
  end if;

  -- Delayed: the public snapshot stays as it was (trimmed to the current choices); the new one waits.
  new.snapshot := public.showcase_trim(case when tg_op = 'UPDATE' then old.snapshot else '{}'::jsonb end,
                                       new.show_performance, new.holdings, new.show_values);
  if tg_op = 'INSERT' then new.released_at := null; end if;
  if incoming = '{}'::jsonb then return new; end if;

  select id, snapshot, started_at into q from public.profile_showcase_queue
   where user_id = new.user_id order by taken_at desc limit 1;
  if found and q.snapshot = incoming then return new; end if; -- nothing new
  if tg_op = 'UPDATE' and old.snapshot = incoming and not found then return new; end if;
  bucket := greatest(interval '1 hour', make_interval(days => new.delay_days) / 30);
  if found and q.started_at > now() - bucket then
    update public.profile_showcase_queue set snapshot = incoming, taken_at = now() where id = q.id;
  else
    insert into public.profile_showcase_queue (user_id, snapshot) values (new.user_id, incoming);
  end if;
  return new;
end $$;

drop trigger if exists profile_showcase_trim on public.profile_showcase;
create trigger profile_showcase_trim before insert or update on public.profile_showcase
  for each row execute function public.profile_showcase_trim();

-- Moves every snapshot that has waited out its delay into place. Run by the scheduled job (and by
-- pg_cron, where it's turned on). Returns how many profiles changed.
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

-- Release on the hour from the database too, where pg_cron is turned on. Without it the scheduled
-- GitHub job does it.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('folio-showcase-release', '7 * * * *', 'select public.showcase_release()');
  end if;
exception when others then null; end $$;

-- What the owner sees about their own delay: when the next update goes public.
create or replace function public.my_showcase_delay()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'delay_days', s.delay_days,
    'released_at', s.released_at,
    'waiting', (select count(*) from public.profile_showcase_queue q where q.user_id = s.user_id),
    'next_at', (select min(q.taken_at) + make_interval(days => s.delay_days) from public.profile_showcase_queue q where q.user_id = s.user_id),
    'latest_at', (select max(q.taken_at) + make_interval(days => s.delay_days) from public.profile_showcase_queue q where q.user_id = s.user_id))
  from public.profile_showcase s where s.user_id = auth.uid();
$$;
revoke execute on function public.my_showcase_delay() from public, anon;
grant execute on function public.my_showcase_delay() to authenticated;

-- Public showcase: the released snapshot, dated by when its data was taken, plus the delay.
create or replace function public.public_showcase(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select s.snapshot || jsonb_build_object(
           'show', jsonb_build_object('performance', s.show_performance, 'holdings', s.holdings, 'values', s.show_values),
           'updated_at', coalesce(s.released_at, s.updated_at),
           'delay_days', s.delay_days)
  from public.profiles p
  join public.profile_showcase s on s.user_id = p.id
  where p.username = lower(btrim(coalesce(name, '')))
    and (p.is_public or p.id = auth.uid())
    and s.enabled
    and s.snapshot <> '{}'::jsonb;
$$;
revoke execute on function public.public_showcase(text) from public;
grant execute on function public.public_showcase(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------
-- Following
-- ---------------------------------------------------------------------------------------------------
create table if not exists public.profile_follows (
  follower   uuid not null references auth.users (id) on delete cascade,
  followee   uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower, followee),
  check (follower <> followee)
);
create index if not exists profile_follows_followee on public.profile_follows (followee);
alter table public.profile_follows enable row level security;
revoke all on public.profile_follows from anon, authenticated;
grant all on public.profile_follows to service_role;

create or replace function public.follow_limit(uid uuid)
returns integer language sql stable security definer set search_path = public as $$
  select case when (select plan from public.profiles where id = uid) = 'pro' then 250 else 10 end;
$$;
revoke execute on function public.follow_limit(uuid) from public, anon, authenticated;
grant execute on function public.follow_limit(uuid) to service_role;

create or replace function public.follow_member(name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  them uuid;
  cap integer;
  have integer;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to follow people.'; end if;
  select id into them from public.profiles where username = lower(btrim(coalesce(name, ''))) and is_public;
  if them is null then raise exception 'not_found' using errcode = 'P0001', hint = 'That profile is private or doesn''t exist.'; end if;
  if them = me then raise exception 'self' using errcode = 'P0001', hint = 'You can''t follow yourself.'; end if;
  perform pg_advisory_xact_lock(hashtext('folio-follow:' || me::text));
  if exists (select 1 from public.profile_follows where follower = me and followee = them) then
    return jsonb_build_object('following', true, 'count', (select count(*) from public.profile_follows where follower = me), 'limit', public.follow_limit(me));
  end if;
  cap := public.follow_limit(me);
  select count(*) into have from public.profile_follows where follower = me;
  if have >= cap then
    raise exception 'follow_limit' using errcode = 'P0001',
      hint = format('You''re following %s of %s people.', have, cap), detail = cap::text;
  end if;
  insert into public.profile_follows (follower, followee) values (me, them);
  return jsonb_build_object('following', true, 'count', have + 1, 'limit', cap);
end $$;

create or replace function public.unfollow_member(name text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in first.'; end if;
  delete from public.profile_follows f using public.profiles p
   where f.follower = me and f.followee = p.id and p.username = lower(btrim(coalesce(name, '')));
  return jsonb_build_object('following', false, 'count', (select count(*) from public.profile_follows where follower = me), 'limit', public.follow_limit(me));
end $$;

-- Counts for a public profile, and whether the viewer follows it. Only public profiles are counted.
create or replace function public.member_follow_info(name text)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'followers', (select count(*) from public.profile_follows f join public.profiles q on q.id = f.follower where f.followee = p.id),
    'following', (select count(*) from public.profile_follows f join public.profiles q on q.id = f.followee where f.follower = p.id and q.is_public),
    'i_follow', exists (select 1 from public.profile_follows f where f.follower = auth.uid() and f.followee = p.id))
  from public.profiles p
  where p.username = lower(btrim(coalesce(name, ''))) and (p.is_public or p.id = auth.uid());
$$;

-- The people I follow, with their latest public return. A profile that went private stays on the
-- list (so it can be removed) but shows nothing.
create or replace function public.my_following()
returns table (username text, display_name text, is_public boolean, followed_at timestamptz,
               period text, ret numeric, updated_at timestamptz, delay_days smallint)
language sql stable security definer set search_path = public as $$
  select p.username,
         case when p.is_public then p.display_name end,
         p.is_public, f.created_at,
         case when ok then case when jsonb_typeof(s.snapshot -> 'returns' -> '1Y' -> 'p') = 'number' then '1Y'
                                when jsonb_typeof(s.snapshot -> 'returns' -> 'YTD' -> 'p') = 'number' then 'YTD' end end,
         case when ok then coalesce((s.snapshot -> 'returns' -> '1Y' ->> 'p')::numeric, (s.snapshot -> 'returns' -> 'YTD' ->> 'p')::numeric) end,
         case when ok then coalesce(s.released_at, s.updated_at) end,
         case when ok then s.delay_days end
  from public.profile_follows f
  join public.profiles p on p.id = f.followee
  left join public.profile_showcase s on s.user_id = p.id
  cross join lateral (select p.is_public and coalesce(s.enabled and s.show_performance, false) as ok) v
  where f.follower = auth.uid()
  order by f.created_at desc;
$$;

create or replace function public.my_follow_limit()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('count', (select count(*) from public.profile_follows where follower = auth.uid()), 'limit', public.follow_limit(auth.uid()));
$$;

revoke execute on function public.follow_member(text), public.unfollow_member(text), public.my_following(), public.my_follow_limit() from public, anon;
grant execute on function public.follow_member(text), public.unfollow_member(text), public.my_following(), public.my_follow_limit() to authenticated;
revoke execute on function public.member_follow_info(text) from public;
grant execute on function public.member_follow_info(text) to anon, authenticated, service_role;
