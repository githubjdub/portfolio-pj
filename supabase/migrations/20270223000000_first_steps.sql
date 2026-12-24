-- First steps: every member, free or Pro, gets Coins once for adding a first holding and once for sharing a first trade.
-- Members who already did them get theirs the next time they open Folio. Steps finished together arrive as one gift.
--   * Like every gift, the Coins sit in the 'promo' bucket: spend or give, never cashed out.
--   * The email has to be confirmed first, as with the other gifts.
-- Run after 20270222000000_gifts.sql. Safe to run more than once.

alter table public.gifts drop constraint if exists gifts_kind_check;
alter table public.gifts add constraint gifts_kind_check check (kind in ('launch', 'season', 'team', 'step', 'board', 'friend'));   -- 'board' and 'friend' come later; listed so this file can run again

create table if not exists public.first_steps (
  step   text primary key check (step in ('holding', 'trade')),
  coins  int not null check (coins between 0 and 10000),   -- 0 switches the step off
  sort   int not null
);
insert into public.first_steps (step, coins, sort) values ('holding', 100, 1), ('trade', 100, 2) on conflict (step) do nothing;
alter table public.first_steps enable row level security;
revoke all on public.first_steps from anon, authenticated;
grant all on public.first_steps to service_role;

-- Has this member done it? A shared trade counts once its post is up, so one with a delay counts when the delay is over.
create or replace function public.first_step_done(uid uuid, p_step text)
returns boolean language sql stable security definer set search_path = public as $$
  select case p_step
    when 'holding' then exists (select 1 from public.saved_portfolios where user_id = uid and trades > 0)
    when 'trade' then exists (select 1 from public.profile_activity where user_id = uid and kind = 'trades' and hidden_at is null and items -> 0 ->> 'k' in ('buy', 'sell'))
    else false end;
$$;
revoke execute on function public.first_step_done(uuid, text) from public, anon, authenticated;

-- A step's gift is named after the steps in it: step_holding, step_trade or step_holding_trade.
create or replace function public.first_step_given(uid uuid, p_step text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.gifts where user_id = uid and kind = 'step' and p_step = any (string_to_array(theme, '_')));
$$;
revoke execute on function public.first_step_given(uuid, text) from public, anon, authenticated;

create or replace function public.steps_grant(uid uuid)
returns void language plpgsql security definer set search_path = public as $$
declare n int; t text;
begin
  if uid is null or not exists (select 1 from auth.users where id = uid and email_confirmed_at is not null)
     or not exists (select 1 from public.first_steps where coins > 0 and not public.first_step_given(uid, step)) then return; end if;
  perform pg_advisory_xact_lock(hashtext('folio-coins:' || uid::text));   -- two pages asking at once get one gift between them
  select sum(coins), 'step_' || string_agg(step, '_' order by sort) into n, t from public.first_steps
   where coins > 0 and not public.first_step_given(uid, step) and public.first_step_done(uid, step);
  if n is null then return; end if;
  perform public.gift_make(uid, 'step', t, t, jsonb_build_array(jsonb_build_object('type', 'coins', 'amount', n)));
end $$;
revoke execute on function public.steps_grant(uuid) from public, anon, authenticated;

-- The steps and what each is worth. Signed in, also which ones are done.
create or replace function public.first_steps()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', step, 'coins', coins,
           'done', auth.uid() is not null and (public.first_step_given(auth.uid(), step) or public.first_step_done(auth.uid(), step))) order by sort), '[]'::jsonb)
  from public.first_steps where coins > 0;
$$;
revoke execute on function public.first_steps() from public;
grant execute on function public.first_steps() to anon, authenticated, service_role;

-- The gifts waiting for the signed-in member, the biggest welcome first. Same as before, plus the first steps.
create or replace function public.my_gifts()
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then return null; end if;
  perform public.founding_grant(me);
  perform public.season_grant(me);
  perform public.steps_grant(me);
  return coalesce((
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', g.id, 'kind', g.kind, 'theme', g.theme, 'season', s.name, 'note', g.note, 'at', g.created_at, 'ends', g.expires_at))
        || jsonb_build_object('parts', (
             select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', p.id, 'type', p.type, 'amount', p.amount, 'badge', p.badge, 'slot', p.slot, 'item', p.item, 'name', i.name,
               'done', nullif(p.accepted_at is not null, false))) order by p.id)
             from public.gift_parts p left join public.avatar_items i on i.slot = p.slot and i.id = p.item where p.gift_id = g.id))
      order by array_position('{launch,season,team,step}'::text[], g.kind), g.id)
    from public.gifts g left join public.avatar_seasons s on g.kind = 'season' and s.id = g.theme
    where g.user_id = me and g.done_at is null and g.taken_back_at is null and (g.expires_at is null or g.expires_at > now())), '[]'::jsonb);
end $$;
revoke execute on function public.my_gifts() from public, anon;
grant execute on function public.my_gifts() to authenticated;

-- ---------------------------------------------------------------------------------------------------
-- Admins
-- ---------------------------------------------------------------------------------------------------
create or replace function public.admin_first_steps()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.need_admin();
  return (select jsonb_agg(jsonb_build_object('id', s.step, 'coins', s.coins,
            'made', (select count(*) from public.gifts g where g.kind = 'step' and s.step = any (string_to_array(g.theme, '_'))),
            'opened', (select count(g.opened_at) from public.gifts g where g.kind = 'step' and s.step = any (string_to_array(g.theme, '_')))) order by s.sort)
          from public.first_steps s);
end $$;
revoke execute on function public.admin_first_steps() from public, anon;
grant execute on function public.admin_first_steps() to authenticated;

create or replace function public.admin_first_step(p_step text, p_coins int)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public.need_admin();
  if p_coins is null or p_coins not between 0 and 10000 then raise exception 'bad_amount' using errcode = 'P0001', hint = 'Pick between 0 and 10,000 Coins.'; end if;
  update public.first_steps set coins = p_coins where step = p_step;
  if not found then raise exception 'unknown_step' using errcode = 'P0001', hint = 'That step doesn''t exist.'; end if;
end $$;
revoke execute on function public.admin_first_step(text, int) from public, anon;
grant execute on function public.admin_first_step(text, int) to authenticated;
