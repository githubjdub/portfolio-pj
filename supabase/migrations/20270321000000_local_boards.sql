-- Local leaderboards: the best returns in your region and state, next to its members of Congress. Free for everyone.
--   * A member picks a home state themselves. It is never worked out from where they are, and they can change or remove it.
--     Only they can see it, until their result is on a board: then it shows next to their name on the local boards.
--   * Who is listed follows the Returns board: a public profile, a result Folio confirmed, gains only (board_counted).
--   * Members of Congress come from their public reports (arena_perf). The site puts the two lists together.
--   * The blue ribbon: each month the best confirmed return in every region and state with 3 members in the running wins the
--     Hometown Hero badge, and the first time a blue ribbon for their Foo. It can't be bought, sold or cashed out.
--   * For the ribbon a member counts for one state all month: the one they had when it started, or the first they pick in it.
-- Run after 20270320000000_free_insider_alerts.sql. Safe to run more than once.

-- Two letters. ZZ: outside the 50 states and Washington, D.C.
alter table public.profiles add column if not exists home_state text;
alter table public.board_entries add column if not exists home text;

-- The four regions of the Census Bureau, and everywhere else. The same list is in src/app/03-reference.js.
create or replace function public.home_area(p_state text)
returns text language sql immutable set search_path = public as $$
  select case when p_state = any ('{CT,ME,MA,NH,NJ,NY,PA,RI,VT}') then 'northeast'
              when p_state = any ('{IA,IL,IN,KS,MI,MN,MO,ND,NE,OH,SD,WI}') then 'midwest'
              when p_state = any ('{AL,AR,DC,DE,FL,GA,KY,LA,MD,MS,NC,OK,SC,TN,TX,VA,WV}') then 'south'
              when p_state = any ('{AK,AZ,CA,CO,HI,ID,MT,NM,NV,OR,UT,WA,WY}') then 'west'
              when p_state = 'ZZ' then 'else' end;
$$;
alter table public.profiles drop constraint if exists profiles_home_state_check;
alter table public.profiles add constraint profiles_home_state_check check (home_state is null or home_area(home_state) is not null);

insert into public.avatar_items (slot, id, name, unlock, need, badge, season) values
  ('neck', 'blue_ribbon', 'Blue ribbon', 'badge', 1, 'hometown', null)
on conflict (slot, id) do update set name = excluded.name, unlock = excluded.unlock, need = excluded.need, badge = excluded.badge, season = excluded.season;

-- The ribbon can be switched off in Studio, like the other monthly prizes. It has no Coins.
alter table public.monthly_rewards drop constraint if exists monthly_rewards_id_check;
alter table public.monthly_rewards add constraint monthly_rewards_id_check check (id in ('board', 'checkin', 'ribbon'));
insert into public.monthly_rewards (id, coins, since) values ('ribbon', 0, greatest(date_trunc('month', public.ny_today())::date, date '2027-01-01')) on conflict (id) do nothing;

create table if not exists public.local_wins (
  month    date not null,                   -- its first day
  area     text not null,                   -- a region ('midwest') or a state ('OH')
  user_id  uuid not null references auth.users (id) on delete cascade,
  value    numeric not null,                -- the return, in percent
  total    int not null,                    -- how many were in the running there
  primary key (month, area, user_id)
);
create index if not exists local_wins_user_idx on public.local_wins (user_id);
alter table public.local_wins enable row level security;
revoke all on public.local_wins from anon, authenticated;
grant all on public.local_wins to service_role;

-- ---------------------------------------------------------------------------------------------------
-- Picking a home state
-- ---------------------------------------------------------------------------------------------------
-- A member's state goes into the month when they're entered for it (board_job).
create or replace function public.board_entry_home()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.home := coalesce(new.home, (select p.home_state from public.profiles p where p.id = new.user_id));
  return new;
end $$;
revoke execute on function public.board_entry_home() from public, anon, authenticated;
drop trigger if exists board_entry_home on public.board_entries;
create trigger board_entry_home before insert on public.board_entries for each row execute function public.board_entry_home();

-- The same as before (20270303000000_fair_leaderboard.sql), plus the home state.
create or replace function public.my_leaderboard()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('on', p.on_leaderboard, 'returns', coalesce(p.board_returns,
    exists (select 1 from profile_showcase s where s.user_id = p.id and s.enabled and s.show_performance and s.delay_days = 0)), 'home', p.home_state)
  from public.profiles p where p.id = auth.uid();
$$;
revoke execute on function public.my_leaderboard() from public, anon;
grant execute on function public.my_leaderboard() to authenticated;

-- Null takes it off again.
create or replace function public.set_home_state(p_state text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); s text := nullif(upper(btrim(p_state)), '');
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in first.'; end if;
  if s is not null and public.home_area(s) is null then raise exception 'bad_state' using errcode = 'P0001', hint = 'Pick a state from the list.'; end if;
  update public.profiles set home_state = s where id = me;
  update public.board_entries set home = s where user_id = me and month = date_trunc('month', public.ny_today())::date and home is null;
  return public.my_leaderboard();
end $$;
revoke execute on function public.set_home_state(text) from public, anon;
grant execute on function public.set_home_state(text) to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- The race for the ribbon
-- ---------------------------------------------------------------------------------------------------
-- Everyone with a confirmed result for a month who picked a state, in their state and in its region, best first. A tie shares a place.
create or replace function public.local_standing(p_month date)
returns table (area text, user_id uuid, value numeric, place int, total int)
language sql stable security definer set search_path = public as $$
  select a.area, c.user_id, c.value, (rank() over (partition by a.area order by c.value desc))::int, (count(*) over (partition by a.area))::int
  from board_counted('M') c
  join board_entries e on e.user_id = c.user_id and e.month = p_month
  join profiles p on p.id = c.user_id and p.home_state is not null
  cross join lateral unnest(case when e.home = 'ZZ' then array['else'] else array[e.home, home_area(e.home)] end) a(area)
  where date_trunc('month', c.as_of)::date = p_month and a.area is not null;
$$;
revoke execute on function public.local_standing(date) from public, anon, authenticated;

-- The same as before (20270303000000_fair_leaderboard.sql), plus who won the ribbons.
create or replace function public.board_close(p_month date default null)
returns int language plpgsql security definer set search_path = public as $$
declare r public.monthly_rewards; n int;
begin
  if p_month is null or extract(day from p_month) <> 1 or p_month >= date_trunc('month', public.ny_today())::date then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('folio-board'));
  select * into r from public.monthly_rewards where id = 'board';
  if r.id is null or r.since > p_month or exists (select 1 from public.board_months where month = p_month) then return 0; end if;
  insert into public.board_months (month, coins, share) values (p_month, case when r.enabled then r.coins else 0 end, r.share);
  insert into public.board_results (month, user_id, place, value, source, coins)
  select p_month, s.user_id, s.place, s.value, s.src, case when r.enabled and s.total >= 3 and s.place <= ceil(s.total * r.share / 100.0) then r.coins else 0 end
  from public.board_standing(p_month) s;
  insert into public.local_wins (month, area, user_id, value, total)
  select p_month, s.area, s.user_id, s.value, s.total from public.local_standing(p_month) s
  where s.place = 1 and s.total >= 3 and exists (select 1 from public.monthly_rewards w where w.id = 'ribbon' and w.enabled and w.since <= p_month)
  on conflict do nothing;
  update public.board_months b set total = x.total, winners = x.winners
  from (select count(*) as total, count(*) filter (where coins > 0) as winners from public.board_results where month = p_month) x
  where b.month = p_month returning b.winners into n;
  return n;
end $$;
revoke execute on function public.board_close(date) from public, anon, authenticated;
grant execute on function public.board_close(date) to service_role;

-- The gift for a first win. Every win after it raises the badge a step (refresh_my_badges).
create or replace function public.ribbon_grant(uid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m date;
begin
  if uid is null or exists (select 1 from public.gifts where user_id = uid and theme = 'ribbon') then return; end if;
  select min(w.month) into m from public.local_wins w where w.user_id = uid;
  if m is null or not exists (select 1 from auth.users where id = uid and email_confirmed_at is not null) then return; end if;
  perform public.gift_make(uid, 'board', 'ribbon', 'ribbon_' || to_char(m, 'YYYY_MM'), '[{"type": "item", "slot": "neck", "item": "blue_ribbon"}]');
end $$;
revoke execute on function public.ribbon_grant(uuid) from public, anon, authenticated;

-- This month's race for everyone, by area: how many are in the running (counted up to 3, because in a small group more would
-- give away who is down), who leads once there are 3, and your own place. Then who won last month. Null while it's switched off.
create or replace function public.local_ribbon()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.monthly_rewards; first date; m date := date_trunc('month', public.ny_today())::date; soon boolean;
begin
  select * into r from public.monthly_rewards where id = 'ribbon';
  if r.id is null or not r.enabled then return null; end if;
  select greatest(r.since, b.since) into first from public.monthly_rewards b where b.id = 'board';
  soon := first > m; m := greatest(m, first);
  return jsonb_strip_nulls(jsonb_build_object(
    'month', to_char(m, 'YYYY-MM'), 'starts', case when soon then m end, 'ends', (m + interval '1 month')::timestamp at time zone 'America/New_York', 'open_at', 3,
    'mine', (select e.home from public.board_entries e where e.user_id = me and e.month = m),
    'areas', (select jsonb_object_agg(x.area, x.o) from (
        select s.area, jsonb_strip_nulls(jsonb_build_object('n', least(max(s.total), 3),
                 'place', case when max(s.total) >= 3 then max(s.place) filter (where s.user_id = me) end,
                 'lead', case when max(s.total) >= 3 then (array_agg(jsonb_build_object('username', p.username, 'display_name', p.display_name, 'value', s.value) order by s.place, p.username)
                                                          filter (where s.place = 1 and s.value > 0))[1] end)) as o
        from public.local_standing(m) s join public.profiles p on p.id = s.user_id group by s.area) x),
    'last', (select jsonb_build_object('month', to_char(max(w.month), 'YYYY-MM'), 'areas', jsonb_object_agg(w.area, w.o)) from (
        select w.month, w.area, (array_agg(case when board_in(p) and w.value > 0 then jsonb_build_object('username', p.username, 'display_name', p.display_name, 'value', w.value) else '{}'::jsonb end order by p.username))[1] as o
        from public.local_wins w join public.profiles p on p.id = w.user_id where w.month = (m - interval '1 month')::date group by w.month, w.area) w having count(*) > 0)));
end $$;
revoke execute on function public.local_ribbon() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------
-- The local boards
-- ---------------------------------------------------------------------------------------------------
-- {"home": your state, "counts": members listed per state, "rows": the best 50 of each state and you, "ribbon"}. The site cuts it by
-- region and state and adds the members of Congress. A loss isn't listed or counted, as on the board of the people you follow.
create or replace function public.local_board(p_period text default '1Y')
returns jsonb language sql stable security definer set search_path = public as $$
  with v as materialized (
    select c.user_id, c.value, c.as_of, c.src, p.username, p.display_name, p.home_state as state,
           row_number() over (partition by p.home_state order by c.value desc, p.username) as n
    from board_counted(case when p_period in ('YTD', '1Y', '3Y') then p_period else '1Y' end) c join profiles p on p.id = c.user_id
    where p.home_state is not null and c.value > 0 and c.as_of >= ny_today() - 10
  )
  select jsonb_strip_nulls(jsonb_build_object(
    'period', case when p_period in ('YTD', '1Y', '3Y') then p_period else '1Y' end, 'open_at', 3,
    'home', (select p.home_state from profiles p where p.id = auth.uid()),
    'counts', (select jsonb_object_agg(k.state, k.n) from (select v.state, count(*) as n from v group by v.state) k),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('username', v.username, 'display_name', v.display_name, 'state', v.state, 'value', v.value, 'as_of', v.as_of, 'src', v.src, 'tier', c.tier,
                               'is_me', case when v.user_id = auth.uid() then true end) order by v.value desc, v.username)
                      from v left join cred_board() c on c.user_id = v.user_id where v.n <= 50 or v.user_id = auth.uid()), '[]'::jsonb),
    'ribbon', local_ribbon()));
$$;
revoke execute on function public.local_board(text) from public;
grant execute on function public.local_board(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------------------------------
-- The same as before, plus the ribbon
-- ---------------------------------------------------------------------------------------------------
-- Before: 20270309000000_next_gift.sql. local: your state, and your place in its region this month once 3 are in the running.
create or replace function public.my_month()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is not null then jsonb_build_object('prize', public.board_prize(), 'check', public.my_check_in(), 'rival', public.rival_of(auth.uid()), 'gift', public.next_gift(),
    'local', (select jsonb_strip_nulls(jsonb_build_object('home', p.home_state, 'area', x.area, 'place', x.place))
              from public.profiles p left join lateral (
                select s.area, s.place from public.local_standing(date_trunc('month', public.ny_today())::date) s
                where s.user_id = p.id and s.total >= 3 and length(s.area) > 2 and exists (select 1 from public.monthly_rewards w where w.id = 'ribbon' and w.enabled)) x on true
              where p.id = auth.uid())) end;
$$;
revoke execute on function public.my_month() from public, anon;
grant execute on function public.my_month() to authenticated;

-- Before: 20270310000000_bring_a_friend.sql. A ribbon's gift says which month and where: areas, the region first.
create or replace function public.my_gifts()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return null; end if;
  perform public.founding_grant(me);
  perform public.season_grant(me);
  perform public.steps_grant(me);
  perform public.board_grant(me);
  perform public.ribbon_grant(me);
  perform public.friend_grant(me);
  return coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', g.id, 'kind', g.kind, 'theme', g.theme, 'season', s.name, 'note', g.note, 'at', g.created_at, 'ends', g.expires_at,
          'month', coalesce(to_char(r.month, 'YYYY-MM'), case when g.theme = 'ribbon' then replace(substr(g.campaign, 8), '_', '-') end), 'place', r.place, 'total', b.total,
          'areas', case when g.theme = 'ribbon' then (select jsonb_agg(w.area order by length(w.area) desc) from public.local_wins w where w.user_id = me and to_char(w.month, 'YYYY_MM') = substr(g.campaign, 8)) end))
        || jsonb_build_object('parts', (
             select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', p.id, 'type', p.type, 'amount', p.amount, 'badge', p.badge, 'slot', p.slot, 'item', p.item, 'name', i.name,
               'done', nullif(p.accepted_at is not null, false))) order by p.id)
             from public.gift_parts p left join public.avatar_items i on i.slot = p.slot and i.id = p.item where p.gift_id = g.id))
      order by array_position('{launch,board,season,team,friend,step}'::text[], g.kind), g.id)
    from public.gifts g
    left join public.avatar_seasons s on g.kind = 'season' and s.id = g.theme
    left join public.board_results r on g.kind = 'board' and r.user_id = g.user_id and g.campaign = 'board_' || to_char(r.month, 'YYYY_MM')
    left join public.board_months b on b.month = r.month
    where g.user_id = me and g.done_at is null and g.taken_back_at is null and (g.expires_at is null or g.expires_at > now())), '[]'::jsonb);
end $$;
revoke execute on function public.my_gifts() from public, anon;
grant execute on function public.my_gifts() to authenticated;

-- Before: 20270310000000_bring_a_friend.sql. Hometown Hero: a month won in your region or state, then 3, 6 and 12 of them.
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
                              from (select count(distinct month) n from local_wins where user_id = uid) w);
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

-- Before: 20270303000000_fair_leaderboard.sql.
create or replace function public.admin_monthly()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.need_admin();
  return (select jsonb_object_agg(r.id, jsonb_build_object('coins', r.coins, 'share', r.share, 'enabled', r.enabled, 'since', to_char(r.since, 'YYYY-MM')) || case r.id
      when 'board' then jsonb_build_object('broker_only', r.broker_only, 'max_one', r.max_one,
        'total', (select count(*) from public.board_counted('M')),
        'linked', (select count(*) from public.board_perf b where b.period = 'M' and b.src = 'broker'),   -- who'd be left with "Linked brokerage only"
        'as_of', (select max(b.as_of) from public.board_perf b),
        'made', (select count(*) from public.gifts where kind = 'board' and theme = 'board'), 'opened', (select count(opened_at) from public.gifts where kind = 'board' and theme = 'board'),
        'months', coalesce((select jsonb_agg(jsonb_build_object('month', to_char(b.month, 'YYYY-MM'), 'total', b.total, 'winners', b.winners, 'coins', b.coins) order by b.month desc)
                            from (select * from public.board_months order by month desc limit 6) b), '[]'::jsonb))
      when 'ribbon' then jsonb_build_object('picked', (select count(*) from public.profiles where home_state is not null),
        'racing', (select count(distinct s.area) from public.local_standing(date_trunc('month', public.ny_today())::date) s where s.total >= 3),
        'last', (select jsonb_build_object('month', to_char(w.month, 'YYYY-MM'), 'winners', count(distinct w.user_id)) from public.local_wins w group by w.month order by w.month desc limit 1))
      else jsonb_build_object('this_month', (select count(*) from public.check_ins where month = date_trunc('month', public.ny_today())::date), 'ever', (select count(*) from public.check_ins)) end)
    from public.monthly_rewards r);
end $$;
revoke execute on function public.admin_monthly() from public, anon;
grant execute on function public.admin_monthly() to authenticated;
