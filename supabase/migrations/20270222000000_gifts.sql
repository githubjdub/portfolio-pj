-- Gifts: a box a member opens, accepting one thing at a time. Run after 20270221000000_founding_2026.sql. Safe to run more than once.
--
--   * Grand Opening gift (kind 'launch'): the launch Coins and the Founding 2026 badge, for everyone who joins before the offer ends.
--   * Season gift: some of that season's Foo items plus Coins, once per member per season, while the season is on.
--   * Team gift: Coins from an admin with a short note.
--   * Nothing is added to an account until the member accepts it. Accepting twice changes nothing.
--   * Gift Coins sit in the 'promo' ledger bucket like the launch Coins: they can be spent or given, never cashed out.
--   * Monthly Pro Coins don't expire anymore.

create table if not exists public.gifts (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  kind        text not null check (kind in ('launch', 'season', 'team')),
  theme       text not null check (theme ~ '^[a-z0-9_]{2,40}$'),     -- which box: launch, team, or the season's id
  campaign    text not null check (length(campaign) between 3 and 80),   -- one gift per member per campaign, e.g. winter_2026
  note        text check (length(note) <= 200),
  given_by    uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz,
  opened_at   timestamptz,
  done_at     timestamptz,
  taken_back_at timestamptz,
  unique (user_id, campaign)
);
create index if not exists gifts_team_idx on public.gifts (created_at desc) where kind = 'team';

create table if not exists public.gift_parts (
  id          bigint generated always as identity primary key,
  gift_id     bigint not null references public.gifts (id) on delete cascade,
  type        text not null check (type in ('coins', 'badge', 'item')),
  amount      int,
  badge       text,
  slot        text,
  item        text,
  credited    boolean not null default false,   -- already on the account before the gift was made: accepting only ticks it off
  accepted_at timestamptz,
  foreign key (slot, item) references public.avatar_items (slot, id),
  check (case type when 'coins' then coalesce(amount, 0) > 0 when 'badge' then badge is not null else slot is not null and item is not null end)
);
create index if not exists gift_parts_gift_idx on public.gift_parts (gift_id);

-- What each season's gift holds: `picks` items the member doesn't own yet, taken from the front of `items`, plus Coins.
create table if not exists public.season_gifts (
  season      text primary key references public.avatar_seasons (id) on delete cascade,
  coins       int not null default 200 check (coins between 0 and 10000),
  items       text[] not null default '{}',     -- 'slot:item'
  picks       int not null default 3 check (picks between 0 and 10),
  enabled     boolean not null default true
);
insert into public.season_gifts (season, items) values
  ('winter', '{hat:earmuffs,hand:cocoa,scene:first_snow,hand:gingerbread,scene:hot_spring,hand:candy_cane,hand:present}'),
  ('lunar',  '{hand:red_envelope,pet:pet_sheep,scene:lantern_night}'),
  ('spring', '{scene:blossoms}')
on conflict (season) do nothing;

alter table public.gifts enable row level security;
alter table public.gift_parts enable row level security;
alter table public.season_gifts enable row level security;
revoke all on public.gifts, public.gift_parts, public.season_gifts from anon, authenticated;
grant all on public.gifts, public.gift_parts, public.season_gifts to service_role;

-- Makes a gift. parts: [{"type": "coins", "amount": 300}, {"type": "badge", "badge": "…"}, {"type": "item", "slot": "…", "item": "…"}]
-- Returns null if this member already has a gift from the same campaign.
create or replace function public.gift_make(uid uuid, p_kind text, p_theme text, p_campaign text, parts jsonb,
  p_note text default null, p_by uuid default null, p_expires timestamptz default null, p_credited boolean default false)
returns bigint language plpgsql security definer set search_path = public as $$
declare g bigint;
begin
  insert into public.gifts (user_id, kind, theme, campaign, note, given_by, expires_at)
  values (uid, p_kind, p_theme, p_campaign, p_note, p_by, p_expires) on conflict (user_id, campaign) do nothing returning id into g;
  if g is null then return null; end if;
  insert into public.gift_parts (gift_id, type, amount, badge, slot, item, credited)
  select g, x.p ->> 'type', (x.p ->> 'amount')::int, x.p ->> 'badge', x.p ->> 'slot', x.p ->> 'item', p_credited
  from jsonb_array_elements(parts) with ordinality x (p, n) order by x.n;
  return g;
end $$;
revoke execute on function public.gift_make(uuid, text, text, text, jsonb, text, uuid, timestamptz, boolean) from public, anon, authenticated;

-- The Grand Opening gift, for a member who qualifies and hasn't had it: email confirmed, account made before the offer ends.
create or replace function public.founding_grant(uid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.coin_settings; n int;
begin
  if uid is null or exists (select 1 from public.promo_grants where user_id = uid and promo = 'founding_2026') then return; end if;
  select * into s from public.coin_settings where id = 1;
  if s.id is null or not exists (select 1 from auth.users u where u.id = uid and u.email_confirmed_at is not null and u.created_at < s.promo_ends) then return; end if;
  insert into public.promo_grants (user_id, promo, coins) values (uid, 'founding_2026', s.promo_coins) on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 then return; end if;   -- another request got here first
  perform public.gift_make(uid, 'launch', 'launch', 'founding_2026',
    case when s.promo_coins > 0 then jsonb_build_array(jsonb_build_object('type', 'coins', 'amount', s.promo_coins)) else '[]'::jsonb end
      || jsonb_build_array(jsonb_build_object('type', 'badge', 'badge', 'founding_xxvi')));
end $$;
revoke execute on function public.founding_grant(uuid) from public, anon, authenticated;

-- The gift of every season that's on right now.
create or replace function public.season_grant(uid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  g record; parts jsonb;
  today date := (now() at time zone 'America/New_York')::date;
  mmdd int := to_char(now() at time zone 'America/New_York', 'MMDD')::int;
  first_year int; last_day date;
begin
  if uid is null or not exists (select 1 from auth.users where id = uid and email_confirmed_at is not null) then return; end if;
  for g in select sg.*, s.starts, s.ends from public.season_gifts sg join public.avatar_seasons s on s.id = sg.season
           where sg.enabled and public.avatar_season_open(sg.season) order by s.starts, sg.season loop
    first_year := extract(year from today)::int - case when g.starts > g.ends and mmdd <= g.ends then 1 else 0 end;   -- winter starts the year before it ends
    if exists (select 1 from public.gifts where user_id = uid and campaign = g.season || '_' || first_year) then continue; end if;
    last_day := make_date(first_year + case when g.starts > g.ends then 1 else 0 end, g.ends / 100, g.ends % 100);
    select case when g.coins > 0 then jsonb_build_array(jsonb_build_object('type', 'coins', 'amount', g.coins)) else '[]'::jsonb end
           || coalesce(jsonb_agg(jsonb_build_object('type', 'item', 'slot', x.slot, 'item', x.id) order by x.n), '[]'::jsonb)
      into parts
    from (select i.slot, i.id, w.n from unnest(g.items) with ordinality w (k, n)
          join public.avatar_items i on i.slot = split_part(w.k, ':', 1) and i.id = split_part(w.k, ':', 2)
          where not exists (select 1 from public.avatar_owned o where o.user_id = uid and o.slot = i.slot and o.item = i.id)
          order by w.n limit g.picks) x;
    if parts = '[]'::jsonb then continue; end if;
    perform public.gift_make(uid, 'season', g.season, g.season || '_' || first_year, parts, null, null, (last_day + 1)::timestamp at time zone 'America/New_York');
  end loop;
end $$;
revoke execute on function public.season_grant(uuid) from public, anon, authenticated;

-- Puts one part of a gift on the member's account.
create or replace function public.gift_accept(uid uuid, p_part bigint)
returns void language plpgsql security definer set search_path = public as $$
declare p public.gift_parts; g public.gifts;
begin
  perform pg_advisory_xact_lock(hashtext('folio-coins:' || uid::text));
  select x.* into p from public.gift_parts x join public.gifts y on y.id = x.gift_id where x.id = p_part and y.user_id = uid;
  if p.id is null then raise exception 'no_gift' using errcode = 'P0001', hint = 'That gift isn''t there anymore.'; end if;
  if p.accepted_at is not null then return; end if;
  select * into g from public.gifts where id = p.gift_id for update;
  if g.taken_back_at is not null then raise exception 'no_gift' using errcode = 'P0001', hint = 'That gift isn''t there anymore.'; end if;
  if g.expires_at <= now() then raise exception 'gift_over' using errcode = 'P0001', hint = 'This gift''s season has ended.'; end if;
  update public.gift_parts set accepted_at = now() where id = p.id;
  if not p.credited then
    if p.type = 'coins' then
      insert into public.coin_ledger (user_id, bucket, kind, amount, ref) values (uid, 'promo', 'promo', p.amount, g.campaign) on conflict do nothing;
    elsif p.type = 'badge' then
      insert into public.profile_badges (user_id, badge, level) values (uid, p.badge, 1) on conflict do nothing;
    else
      insert into public.avatar_owned (user_id, slot, item, price) values (uid, p.slot, p.item, 0) on conflict do nothing;
    end if;
  end if;
  update public.gifts set opened_at = coalesce(opened_at, now()),
    done_at = case when exists (select 1 from public.gift_parts where gift_id = g.id and accepted_at is null) then null else now() end where id = g.id;
end $$;
revoke execute on function public.gift_accept(uuid, bigint) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Members
-- ---------------------------------------------------------------------------------------------------
-- The gifts waiting for the signed-in member, the biggest welcome first.
create or replace function public.my_gifts()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return null; end if;
  perform public.founding_grant(me);
  perform public.season_grant(me);
  return coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', g.id, 'kind', g.kind, 'theme', g.theme, 'season', s.name, 'note', g.note, 'at', g.created_at, 'ends', g.expires_at))
        || jsonb_build_object('parts', (
             select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', p.id, 'type', p.type, 'amount', p.amount, 'badge', p.badge, 'slot', p.slot, 'item', p.item, 'name', i.name,
               'done', nullif(p.accepted_at is not null, false))) order by p.id)
             from public.gift_parts p left join public.avatar_items i on i.slot = p.slot and i.id = p.item where p.gift_id = g.id))
      order by array_position('{launch,season,team}'::text[], g.kind), g.id)
    from public.gifts g left join public.avatar_seasons s on g.kind = 'season' and s.id = g.theme
    where g.user_id = me and g.done_at is null and g.taken_back_at is null and (g.expires_at is null or g.expires_at > now())), '[]'::jsonb);
end $$;
revoke execute on function public.my_gifts() from public, anon;
grant execute on function public.my_gifts() to authenticated;

create or replace function public.accept_gift_part(p_part bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to open your gift.'; end if;
  perform public.gift_accept(me, p_part);
  return (select jsonb_build_object('part', p_part, 'coins', b.gift + b.earned) from public.coin_balances(me) b);
end $$;
revoke execute on function public.accept_gift_part(bigint) from public, anon;
grant execute on function public.accept_gift_part(bigint) to authenticated;

-- What the banner and the sign-up window promise: the launch gift, and the season's gift if one is on.
create or replace function public.founding_offer()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('open', now() < promo_ends, 'ends', promo_ends, 'coins', promo_coins, 'season',
    (select jsonb_build_object('id', s.id, 'coins', g.coins, 'items', least(g.picks, cardinality(g.items)))
     from public.season_gifts g join public.avatar_seasons s on s.id = g.season
     where g.enabled and public.avatar_season_open(s.id) order by s.starts, s.id limit 1))
  from public.coin_settings where id = 1;
$$;
revoke execute on function public.founding_offer() from public;
grant execute on function public.founding_offer() to anon, authenticated, service_role;

-- Pages that were open before the gift screen existed still call this. It accepts the whole launch gift at once, as it always did.
create or replace function public.founding_welcome()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); g bigint; p record;
begin
  if me is null then return null; end if;
  perform public.founding_grant(me);
  select id into g from public.gifts where user_id = me and campaign = 'founding_2026' and done_at is null and taken_back_at is null;
  if g is null then return null; end if;
  for p in select id from public.gift_parts where gift_id = g and accepted_at is null loop perform public.gift_accept(me, p.id); end loop;
  return jsonb_build_object('coins', coalesce((select sum(amount) from public.gift_parts where gift_id = g and type = 'coins'), 0));
end $$;
revoke execute on function public.founding_welcome() from public, anon;
grant execute on function public.founding_welcome() to authenticated;

-- Monthly Pro Coins, without the step that took unused ones away.
create or replace function public.coin_grant_stipend(uid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  s public.coin_settings;
  m text := 'stipend:' || to_char(now() at time zone 'America/New_York', 'YYYY-MM');
begin
  perform public.founding_grant(uid);
  select * into s from public.coin_settings where id = 1;
  if s.id is null or s.stipend <= 0 or uid is null then return; end if;
  if not exists (select 1 from public.profiles where id = uid and plan = 'pro') then return; end if;
  if exists (select 1 from public.coin_ledger where user_id = uid and kind = 'stipend' and ref = m) then return; end if;
  insert into public.coin_ledger (user_id, bucket, kind, amount, ref) values (uid, 'gift', 'stipend', s.stipend, m) on conflict do nothing;
end $$;
revoke execute on function public.coin_grant_stipend(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Admins
-- ---------------------------------------------------------------------------------------------------
create or replace function public.need_admin()
returns uuid language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.profiles where id = auth.uid() and is_admin) then raise exception 'admins only' using errcode = '42501'; end if;
  return auth.uid();
end $$;
revoke execute on function public.need_admin() from public, anon, authenticated;

-- Gives Coins to one or more members. p_key comes from the page, so pressing Send twice still sends one gift each.
create or replace function public.admin_give_coins(p_users uuid[], p_coins int, p_note text, p_key uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  me uuid := public.need_admin();
  note text := nullif(btrim(regexp_replace(coalesce(p_note, ''), '[[:space:][:cntrl:]]+', ' ', 'g')), '');
  u record; n int := 0; g bigint;
begin
  if p_coins is null or p_coins not between 1 and 10000 then raise exception 'bad_amount' using errcode = 'P0001', hint = 'Give between 1 and 10,000 Coins.'; end if;
  if length(note) > 200 then raise exception 'long_note' using errcode = 'P0001', hint = 'Keep the note under 200 characters.'; end if;
  if p_key is null or coalesce(cardinality(p_users), 0) not between 1 and 50 then raise exception 'bad_users' using errcode = 'P0001', hint = 'Pick between 1 and 50 members.'; end if;
  if exists (select 1 from unnest(p_users) x (id) where not exists (select 1 from public.profiles where profiles.id = x.id)) then
    raise exception 'bad_users' using errcode = 'P0001', hint = 'One of those accounts doesn''t exist anymore. Refresh and try again.';
  end if;
  for u in select distinct p.id, p.email from public.profiles p where p.id = any (p_users) loop
    g := public.gift_make(u.id, 'team', 'team', 'team:' || p_key, jsonb_build_array(jsonb_build_object('type', 'coins', 'amount', p_coins)), note, me);
    if g is null then continue; end if;
    n := n + 1;
    insert into public.admin_actions (admin_id, admin_email, target_user_id, target_email, action, detail)
    values (me, (select email from public.profiles where id = me), u.id, u.email, 'give_coins', jsonb_strip_nulls(jsonb_build_object('coins', p_coins, 'note', note, 'gift', g)));
  end loop;
  return jsonb_build_object('sent', n);
end $$;
revoke execute on function public.admin_give_coins(uuid[], int, text, uuid) from public, anon;
grant execute on function public.admin_give_coins(uuid[], int, text, uuid) to authenticated;

-- Only while nobody has opened it.
create or replace function public.admin_take_back_gift(p_gift bigint)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := public.need_admin(); g public.gifts;
begin
  update public.gifts set taken_back_at = now() where id = p_gift and kind = 'team' and opened_at is null and taken_back_at is null returning * into g;
  if g.id is null then raise exception 'opened' using errcode = 'P0001', hint = 'That gift has already been opened, so it can''t be taken back.'; end if;
  insert into public.admin_actions (admin_id, admin_email, target_user_id, target_email, action, detail)
  select me, (select email from public.profiles where id = me), g.user_id, p.email, 'take_back_gift',
         jsonb_build_object('coins', (select sum(amount) from public.gift_parts where gift_id = g.id), 'gift', g.id)
  from public.profiles p where p.id = g.user_id;
end $$;
revoke execute on function public.admin_take_back_gift(bigint) from public, anon;
grant execute on function public.admin_take_back_gift(bigint) to authenticated;

create or replace function public.admin_season_gift(p_season text, p_coins int default null, p_enabled boolean default null)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := public.need_admin();
begin
  if p_coins is not null and p_coins not between 0 and 10000 then raise exception 'bad_amount' using errcode = 'P0001', hint = 'Pick between 0 and 10,000 Coins.'; end if;
  update public.season_gifts set coins = coalesce(p_coins, coins), enabled = coalesce(p_enabled, enabled) where season = p_season;
  if not found then raise exception 'unknown_season' using errcode = 'P0001', hint = 'That season doesn''t have a gift.'; end if;
end $$;
revoke execute on function public.admin_season_gift(text, int, boolean) from public, anon;
grant execute on function public.admin_season_gift(text, int, boolean) to authenticated;

-- Everything Studio shows about gifts.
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
    'seasons', (select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'starts', s.starts, 'ends', s.ends, 'open', public.avatar_season_open(s.id), 'coins', sg.coins, 'enabled', sg.enabled,
                  'items', coalesce((select jsonb_agg(jsonb_build_object('slot', i.slot, 'item', i.id, 'name', i.name) order by w.n) from unnest(sg.items) with ordinality w (k, n)
                             join public.avatar_items i on i.slot = split_part(w.k, ':', 1) and i.id = split_part(w.k, ':', 2) where w.n <= sg.picks), '[]'::jsonb),
                  'made', (select count(*) from public.gifts where kind = 'season' and theme = s.id), 'opened', (select count(opened_at) from public.gifts where kind = 'season' and theme = s.id)) order by s.starts < 1000, s.starts)
                from public.season_gifts sg join public.avatar_seasons s on s.id = sg.season));
end $$;
revoke execute on function public.admin_gifts() from public, anon;
grant execute on function public.admin_gifts() to authenticated;

-- The leaderboard's Coins board: an award counts once the account that gave it is a week old.
create or replace function public.leaderboard_values(p_board text, p_period text)
returns table (user_id uuid, value numeric, extra integer, as_of date)
language plpgsql stable security definer set search_path = public as $$
declare since timestamptz := case when p_period = '30D' then now() - interval '30 days' else '-infinity'::timestamptz end;
begin
  if p_board = 'returns' then
    return query
      with s as (
        select sc.user_id as uid, (sc.snapshot -> 'returns' -> p_period ->> 'p')::numeric as ret,
               case when sc.snapshot -> 'series' -> 0 ->> 0 ~ '^\d{4}-(0[1-9]|1[0-2])-([01]\d|2[0-8])' then to_date(left(sc.snapshot -> 'series' -> 0 ->> 0, 10), 'YYYY-MM-DD')
                    when sc.snapshot -> 'series' -> 0 ->> 0 ~ '^\d{4}-(0[1-9]|1[0-2])' then to_date(left(sc.snapshot -> 'series' -> 0 ->> 0, 7) || '-28', 'YYYY-MM-DD') end as first_day,
               case when sc.snapshot -> 'series' -> -1 ->> 0 ~ '^\d{4}-(0[1-9]|1[0-2])-([01]\d|2[0-8])' then to_date(left(sc.snapshot -> 'series' -> -1 ->> 0, 10), 'YYYY-MM-DD')
                    when sc.snapshot -> 'series' -> -1 ->> 0 ~ '^\d{4}-(0[1-9]|1[0-2])' then to_date(left(sc.snapshot -> 'series' -> -1 ->> 0, 7) || '-28', 'YYYY-MM-DD') end as last_day
        from profile_showcase sc
        where sc.enabled and sc.show_performance
          and jsonb_typeof(sc.snapshot -> 'checked') = 'object'                       -- worked out by Folio, not typed in
          and jsonb_typeof(sc.snapshot -> 'returns' -> p_period -> 'p') = 'number'
          and jsonb_typeof(sc.snapshot -> 'series') = 'array'
      )
      select s.uid, s.ret, null::integer, s.last_day from s
      where s.last_day >= ny_today() - 140                                             -- a quarterly report is up to 138 days old
        and case p_period when '1Y' then s.last_day - s.first_day >= 358               -- the full period, with a week of slack
                          when 'YTD' then s.first_day < date_trunc('year', s.last_day)::date and extract(year from s.last_day) = extract(year from ny_today())
                          else true end;                                               -- 3Y is only there with three full years
  elsif p_board = 'cred' then
    return query select b.user_id, (case when p_period = '30D' then b.month else b.cred end)::numeric, b.cred, null::date from cred_board() b;
  elsif p_board = 'posts' then
    return query
      select l.user_id, count(*)::numeric, count(distinct l.ref)::integer, null::date
      from cred_ledger l join profile_activity a on a.user_id = l.user_id and l.ref = 'p:' || a.id
      where l.kind = 'upvote' and l.at > since and posts_visible(a.user_id)
      group by l.user_id;
  elsif p_board = 'coins' then
    return query
      select a.recipient, sum(a.amount)::numeric, count(distinct a.giver)::integer, null::date
      from coin_awards a join profiles g on g.id = a.giver
      where a.created_at > since and g.created_at < now() - interval '7 days'            -- gift Coins from a brand-new account don't lift anyone's place
      group by a.recipient;
  elsif p_board = 'followers' then
    return query
      select f.followee, count(*)::numeric, null::integer, null::date
      from profile_follows f join profiles fp on fp.id = f.follower
      where f.created_at > since and f.created_at > fp.created_at + interval '5 minutes'
      group by f.followee;
  end if;
end $$;
revoke all on function public.leaderboard_values(text, text) from public, anon, authenticated;

-- Members who already got the launch Coins and badge but haven't been shown them yet still get to open the box. Nothing is added twice.
do $$ declare u record; begin
  for u in select user_id, coins from public.promo_grants where promo = 'founding_2026' and seen_at is null loop
    perform public.gift_make(u.user_id, 'launch', 'launch', 'founding_2026',
      case when u.coins > 0 then jsonb_build_array(jsonb_build_object('type', 'coins', 'amount', u.coins)) else '[]'::jsonb end
        || jsonb_build_array(jsonb_build_object('type', 'badge', 'badge', 'founding_xxvi')), p_credited => true);
  end loop;
end $$;
