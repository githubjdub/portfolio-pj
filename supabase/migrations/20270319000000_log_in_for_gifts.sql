-- Celebration gifts are for members who log in at least once while the celebration is on, and once is enough: the gift is made
-- then and waits until they open it. Before this, the Grand Opening gift was still there for a first log-in months later, and a
-- celebration's gift was gone after its last day even for a member who had logged in.

create or replace function public.founding_grant(uid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare s public.coin_settings; n int;
begin
  if uid is null or exists (select 1 from public.promo_grants where user_id = uid and promo = 'founding_2026') then return; end if;
  select * into s from public.coin_settings where id = 1;
  -- Whoever signs up in its last three days has three more to confirm their email.
  if s.id is null or not exists (select 1 from auth.users u where u.id = uid and u.email_confirmed_at is not null and u.created_at < s.promo_ends
    and (now() < s.promo_ends or (u.created_at >= s.promo_ends - interval '3 days' and now() < s.promo_ends + interval '3 days'))) then return; end if;
  insert into public.promo_grants (user_id, promo, coins) values (uid, 'founding_2026', s.promo_coins) on conflict do nothing;
  get diagnostics n = row_count;
  if n = 0 then return; end if;   -- another request got here first
  perform public.gift_make(uid, 'launch', 'launch', 'founding_2026',
    case when s.promo_coins > 0 then jsonb_build_array(jsonb_build_object('type', 'coins', 'amount', s.promo_coins)) else '[]'::jsonb end
      || jsonb_build_array(jsonb_build_object('type', 'badge', 'badge', 'founding_xxvi')));
end $$;
revoke execute on function public.founding_grant(uuid) from public, anon, authenticated;

-- Same as before, without the last day to open it. Things already waiting in another gift aren't given twice.
create or replace function public.season_grant(uid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare g record; parts jsonb; today date := (now() at time zone 'America/New_York')::date;
begin
  if uid is null or not exists (select 1 from auth.users where id = uid and email_confirmed_at is not null) then return; end if;
  for g in select sg.*, sg.season || '_' || extract(year from w.first_day)::int as campaign
           from public.season_gifts sg cross join lateral public.season_window(sg.season, today) w
           where sg.enabled and w.first_day <= today order by abs(w.the_day - today), w.last_day, sg.season loop
    if exists (select 1 from public.gifts where user_id = uid and campaign = g.campaign) then continue; end if;
    select case when g.coins > 0 then jsonb_build_array(jsonb_build_object('type', 'coins', 'amount', g.coins)) else '[]'::jsonb end
           || coalesce(jsonb_agg(jsonb_build_object('type', 'item', 'slot', x.slot, 'item', x.id) order by x.n), '[]'::jsonb)
      into parts
    from (select i.slot, i.id, w.n from unnest(g.items) with ordinality w (k, n)
          join public.avatar_items i on i.slot = split_part(w.k, ':', 1) and i.id = split_part(w.k, ':', 2)
          where not exists (select 1 from public.avatar_owned o where o.user_id = uid and o.slot = i.slot and o.item = i.id)
            and not exists (select 1 from public.gift_parts p join public.gifts y on y.id = p.gift_id
                            where y.user_id = uid and y.taken_back_at is null and p.accepted_at is null and p.slot = i.slot and p.item = i.id)
          order by w.n limit g.picks) x;
    if parts = '[]'::jsonb then continue; end if;
    perform public.gift_make(uid, 'season', g.season, g.campaign, parts);
  end loop;
end $$;
revoke execute on function public.season_grant(uuid) from public, anon, authenticated;

-- The gifts of the celebration that's on now, for everyone who has already logged in.
update public.gifts set expires_at = null where kind = 'season' and done_at is null and taken_back_at is null and expires_at > now();
