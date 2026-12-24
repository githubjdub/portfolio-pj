-- Celebrations for the whole year. New Year, Valentine's Day, St. Patrick's Day, Earth Day, Wall Street's birthday, Summer,
-- Independence Day, Fall, the Moon Festival, Halloween, Diwali and Thanksgiving join Winter, Lunar New Year and Spring.
-- Each one opens by itself on its first day and closes after its last (New York time). While it's on, everyone who logs in
-- finds its gift: Coins and three things for their Foo to keep. Admins change the Coins, or turn one off, in Studio.
-- Names, dates and items are the same as in avatar/src/catalog.js. Safe to run again: settings made in Studio stay.

-- `day` is the holiday itself, like 214 for February 14. Some holidays move, so `years` holds their first day, last day and
-- the day itself for a given year: {"2027": [908, 919, 915]}. In a year without an entry, the wider usual dates count.
alter table public.avatar_seasons add column if not exists day int, add column if not exists years jsonb;

insert into public.avatar_seasons (id, name, starts, ends, day, years) values
  ('newyear', 'New Year', 1228, 105, 101, null),
  ('lunar', 'Lunar New Year', 110, 220, null, '{"2027":[110,220,206]}'),
  ('valentine', 'Valentine''s Day', 207, 216, 214, null),
  ('patrick', 'St. Patrick''s Day', 310, 320, 317, null),
  ('earth', 'Earth Day', 416, 425, 422, null),
  ('market', 'Wall Street''s birthday', 510, 520, 517, null),
  ('summer', 'Summer', 601, 831, null, null),
  ('july', 'Independence Day', 628, 706, 704, null),
  ('fall', 'Fall', 901, 1130, null, null),
  ('moon', 'Moon Festival', 905, 1008, null, '{"2027":[908,919,915]}'),
  ('halloween', 'Halloween', 1015, 1102, 1031, null),
  ('diwali', 'Diwali', 1014, 1116, null, '{"2027":[1021,1103,1029]}'),
  ('thanks', 'Thanksgiving', 1115, 1128, null, '{"2027":[1115,1128,1125]}')
on conflict (id) do update set name = excluded.name, starts = excluded.starts, ends = excluded.ends, day = excluded.day, years = excluded.years;

insert into public.avatar_items (slot, id, name, unlock, need, badge, season) values
  ('hat', 'midnight_hat', 'Midnight top hat', 'season', 0, null, 'newyear'),
  ('hand', 'party_popper', 'Party popper', 'season', 0, null, 'newyear'),
  ('scene', 'fireworks', 'Midnight fireworks', 'season', 0, null, 'newyear'),
  ('hat', 'heart_band', 'Heart headband', 'season', 0, null, 'valentine'),
  ('hand', 'choc_box', 'Box of chocolates', 'season', 0, null, 'valentine'),
  ('pet', 'pet_lovebirds', 'Lovebirds', 'season', 0, null, 'valentine'),
  ('hand', 'egg_basket', 'Basket of painted eggs', 'season', 0, null, 'spring'),
  ('pet', 'pet_chick', 'Little chick', 'season', 0, null, 'spring'),
  ('hat', 'lucky_hat', 'Lucky green hat', 'season', 0, null, 'patrick'),
  ('hand', 'pot_gold', 'Pot of gold', 'season', 0, null, 'patrick'),
  ('scene', 'rainbow', 'End of the rainbow', 'season', 0, null, 'patrick'),
  ('hand', 'sapling', 'Little sapling', 'season', 0, null, 'earth'),
  ('pet', 'pet_earth', 'Tiny Earth', 'season', 0, null, 'earth'),
  ('scene', 'meadow', 'Wildflower meadow', 'season', 0, null, 'earth'),
  ('hat', 'tricorn', 'Broker''s tricorn', 'season', 0, null, 'market'),
  ('hand', 'candle_cake', 'Candlestick cupcake', 'season', 0, null, 'market'),
  ('scene', 'buttonwood', 'Under the buttonwood', 'season', 0, null, 'market'),
  ('hat', 'sunflower', 'Sunflower', 'season', 0, null, 'summer'),
  ('hand', 'watermelon', 'Watermelon slice', 'season', 0, null, 'summer'),
  ('scene', 'lemonade_stand', 'Lemonade stand', 'season', 0, null, 'summer'),
  ('hat', 'star_hat', 'Star-spangled top hat', 'season', 0, null, 'july'),
  ('hand', 'sparkler', 'Sparkler', 'season', 0, null, 'july'),
  ('scene', 'lake_fireworks', 'Fireworks over the lake', 'season', 0, null, 'july'),
  ('hand', 'caramel_apple', 'Caramel apple', 'season', 0, null, 'fall'),
  ('pet', 'pet_squirrel', 'Little squirrel', 'season', 0, null, 'fall'),
  ('scene', 'falling_leaves', 'Falling leaves', 'season', 0, null, 'fall'),
  ('hand', 'mooncake', 'Mooncake', 'season', 0, null, 'moon'),
  ('pet', 'pet_moonrabbit', 'Moon rabbit', 'season', 0, null, 'moon'),
  ('scene', 'full_moon', 'Full moon', 'season', 0, null, 'moon'),
  ('hand', 'candy_bucket', 'Candy bucket', 'season', 0, null, 'halloween'),
  ('pet', 'pet_bat', 'Little bat', 'season', 0, null, 'halloween'),
  ('scene', 'spooky_hill', 'Spooky hill', 'season', 0, null, 'halloween'),
  ('neck', 'marigolds', 'Marigold garland', 'season', 0, null, 'diwali'),
  ('hand', 'diya', 'Diya lamp', 'season', 0, null, 'diwali'),
  ('scene', 'night_of_lamps', 'Night of lamps', 'season', 0, null, 'diwali'),
  ('hat', 'leaf_crown', 'Autumn leaf crown', 'season', 0, null, 'thanks'),
  ('hand', 'pumpkin_pie', 'Slice of pumpkin pie', 'season', 0, null, 'thanks'),
  ('pet', 'pet_turkey', 'Little turkey', 'season', 0, null, 'thanks')
on conflict (slot, id) do update set name = excluded.name, unlock = excluded.unlock, need = excluded.need, badge = excluded.badge, season = excluded.season;

-- What each gift holds. The four long seasons give 200 Coins, the shorter celebrations 100.
insert into public.season_gifts (season, coins, items) values
  ('newyear', 100, '{scene:fireworks,hand:party_popper,hat:midnight_hat}'),
  ('valentine', 100, '{pet:pet_lovebirds,hand:choc_box,hat:heart_band}'),
  ('patrick', 100, '{scene:rainbow,hand:pot_gold,hat:lucky_hat}'),
  ('earth', 100, '{pet:pet_earth,hand:sapling,scene:meadow}'),
  ('market', 100, '{scene:buttonwood,hand:candle_cake,hat:tricorn}'),
  ('summer', 200, '{scene:lemonade_stand,hand:watermelon,hat:sunflower}'),
  ('july', 100, '{scene:lake_fireworks,hand:sparkler,hat:star_hat}'),
  ('fall', 200, '{scene:falling_leaves,pet:pet_squirrel,hand:caramel_apple}'),
  ('moon', 100, '{scene:full_moon,pet:pet_moonrabbit,hand:mooncake}'),
  ('halloween', 100, '{scene:spooky_hill,pet:pet_bat,hand:candy_bucket}'),
  ('diwali', 100, '{scene:night_of_lamps,hand:diya,neck:marigolds}'),
  ('thanks', 100, '{pet:pet_turkey,hand:pumpkin_pie,hat:leaf_crown}')
on conflict (season) do nothing;
update public.season_gifts set items = '{scene:blossoms,hand:egg_basket,pet:pet_chick}' where season = 'spring' and items = '{scene:blossoms}';

-- The dates a season is in on a given day, or its next ones after that day, and the holiday itself. First and last day are included.
create or replace function public.season_window(p_season text, p_day date default (now() at time zone 'America/New_York')::date, out first_day date, out last_day date, out the_day date)
language sql stable security definer set search_path = public as $$
  select make_date(y, s / 100, s % 100), z, make_date(y + case when d < s then 1 else 0 end, d / 100, d % 100) from (
    select y, w.s, w.d, make_date(y + case when w.e < w.s then 1 else 0 end, w.e / 100, w.e % 100) as z
    from public.avatar_seasons t cross join generate_series(extract(year from p_day)::int - 1, extract(year from p_day)::int + 1) y
    cross join lateral (select coalesce((t.years -> y::text ->> 0)::int, t.starts) as s, coalesce((t.years -> y::text ->> 1)::int, t.ends) as e, coalesce((t.years -> y::text ->> 2)::int, t.day) as d) w
    where t.id = p_season) x
  where z >= p_day order by z limit 1;
$$;
revoke execute on function public.season_window(text, date) from public, anon, authenticated;

create or replace function public.avatar_season_open(p_season text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select first_day from public.season_window(p_season)) <= (now() at time zone 'America/New_York')::date, false);
$$;
revoke execute on function public.avatar_season_open(text) from public, anon, authenticated;

-- The gift of every season that's on right now. One per member each time it comes around. Where two overlap, the one whose day
-- is closest goes first: Halloween on Halloween, Diwali on Diwali, and the long seasons after both.
create or replace function public.season_grant(uid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare g record; parts jsonb; today date := (now() at time zone 'America/New_York')::date;
begin
  if uid is null or not exists (select 1 from auth.users where id = uid and email_confirmed_at is not null) then return; end if;
  for g in select sg.*, sg.season || '_' || extract(year from w.first_day)::int as campaign, w.last_day
           from public.season_gifts sg cross join lateral public.season_window(sg.season, today) w
           where sg.enabled and w.first_day <= today order by abs(w.the_day - today), w.last_day, sg.season loop
    if exists (select 1 from public.gifts where user_id = uid and campaign = g.campaign) then continue; end if;
    select case when g.coins > 0 then jsonb_build_array(jsonb_build_object('type', 'coins', 'amount', g.coins)) else '[]'::jsonb end
           || coalesce(jsonb_agg(jsonb_build_object('type', 'item', 'slot', x.slot, 'item', x.id) order by x.n), '[]'::jsonb)
      into parts
    from (select i.slot, i.id, w.n from unnest(g.items) with ordinality w (k, n)
          join public.avatar_items i on i.slot = split_part(w.k, ':', 1) and i.id = split_part(w.k, ':', 2)
          where not exists (select 1 from public.avatar_owned o where o.user_id = uid and o.slot = i.slot and o.item = i.id)
          order by w.n limit g.picks) x;
    if parts = '[]'::jsonb then continue; end if;
    perform public.gift_make(uid, 'season', g.season, g.campaign, parts, null, null, (g.last_day + 1)::timestamp at time zone 'America/New_York');
  end loop;
end $$;
revoke execute on function public.season_grant(uuid) from public, anon, authenticated;

-- What the banner and the sign-up window promise: the launch gift, the gifts of the seasons that are on, and the monthly Coins.
create or replace function public.founding_offer()
returns jsonb language sql stable security definer set search_path = public as $$
  with s as (
    select s.id, g.coins, least(g.picks, cardinality(g.items)) as items, (w.last_day + 1)::timestamp at time zone 'America/New_York' as ends,
           row_number() over (order by abs(w.the_day - t.today), w.last_day, s.id) as n
    from (select (now() at time zone 'America/New_York')::date as today) t
    cross join public.season_gifts g join public.avatar_seasons s on s.id = g.season cross join lateral public.season_window(s.id) w
    where g.enabled and w.first_day <= t.today)
  select jsonb_build_object('open', now() < c.promo_ends, 'ends', c.promo_ends, 'coins', c.promo_coins,
    'season', (select jsonb_build_object('id', id, 'coins', coins, 'items', items) from s where n = 1),
    'seasons', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'coins', coins, 'items', items, 'ends', ends) order by n) from s), '[]'::jsonb),
    'board', (select jsonb_build_object('coins', m.coins, 'share', m.share) from public.monthly_rewards m where m.id = 'board' and m.enabled and m.coins > 0),
    'checkin', (select m.coins from public.monthly_rewards m where m.id = 'checkin' and m.enabled and m.coins > 0))
  from public.coin_settings c where c.id = 1;
$$;
revoke execute on function public.founding_offer() from public;
grant execute on function public.founding_offer() to anon, authenticated, service_role;

-- Same as before, except that a season's last day comes from its real dates this year.
create or replace function public.my_avatar()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return null; end if;
  perform public.coin_grant_stipend(me);
  return (select jsonb_build_object(
    'look', public.avatar_shown(me), 'hands', 2,
    'pro', p.plan = 'pro', 'admin', p.is_admin,
    'cred', greatest(0, coalesce((select sum(amount) from public.cred_ledger where user_id = me), 0)),
    'coins', b.gift + b.earned,
    'badges', coalesce((select jsonb_object_agg(badge, level) from public.profile_badges where user_id = me), '{}'::jsonb),
    'owned', coalesce((select jsonb_agg(slot || ':' || item) from public.avatar_owned where user_id = me), '[]'::jsonb),
    'ready', coalesce((select jsonb_agg(jsonb_build_object('slot', r.slot, 'id', r.id, 'name', r.name, 'by', r.unlock, 'need', r.need, 'badge', r.badge, 'season', r.season,
        'ends', to_char((select last_day from public.season_window(r.season)), 'MMDD')::int)
      order by r.unlock <> 'season', r.unlock <> 'badge', r.need, r.name) from public.avatar_ready(me) r), '[]'::jsonb))
  from public.profiles p, public.coin_balances(me) b where p.id = me);
end $$;
revoke execute on function public.my_avatar() from public, anon;
grant execute on function public.my_avatar() to authenticated;

-- For Studio: every gift Folio gives by itself, and the celebrations in the order they come up, each with its next dates.
create or replace function public.admin_gifts()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.need_admin();
  return jsonb_build_object(
    'team', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', g.id, 'email', p.email, 'username', p.username, 'coins', (select sum(amount) from public.gift_parts where gift_id = g.id),
                 'note', g.note, 'at', g.created_at, 'opened', g.opened_at, 'back', g.taken_back_at)) order by g.id desc)
               from (select * from public.gifts where kind = 'team' order by id desc limit 30) g left join public.profiles p on p.id = g.user_id), '[]'::jsonb),
    'launch', (select jsonb_build_object('coins', c.promo_coins, 'ends', c.promo_ends, 'made', (select count(*) from public.gifts where kind = 'launch'),
                 'opened', (select count(opened_at) from public.gifts where kind = 'launch')) from public.coin_settings c where c.id = 1),
    'seasons', (select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'starts', s.starts, 'ends', s.ends, 'from', w.first_day, 'to', w.last_day, 'day', w.the_day,
                  'open', w.first_day <= (now() at time zone 'America/New_York')::date, 'coins', sg.coins, 'enabled', sg.enabled,
                  'items', coalesce((select jsonb_agg(jsonb_build_object('slot', i.slot, 'item', i.id, 'name', i.name) order by w.n) from unnest(sg.items) with ordinality w (k, n)
                             join public.avatar_items i on i.slot = split_part(w.k, ':', 1) and i.id = split_part(w.k, ':', 2) where w.n <= sg.picks), '[]'::jsonb),
                  'made', (select count(*) from public.gifts where kind = 'season' and theme = s.id), 'opened', (select count(opened_at) from public.gifts where kind = 'season' and theme = s.id)) order by w.first_day, s.id)
                from public.season_gifts sg join public.avatar_seasons s on s.id = sg.season cross join lateral public.season_window(s.id) w));
end $$;
revoke execute on function public.admin_gifts() from public, anon;
grant execute on function public.admin_gifts() to authenticated;
