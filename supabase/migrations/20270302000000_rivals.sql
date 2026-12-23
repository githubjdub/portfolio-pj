-- Rivals: pick one member, fund or member of Congress, and see each month who did better.
--
--   * One rival at a time. Only you see who it is.
--   * A member can be picked while their public profile shows their returns, and their months come from that same profile.
--   * Members of Congress are free for everyone (see 20270227000000_congress_free.sql). Funds follow the Arena's rules: the five
--     well-known ones for everyone, the full list with Pro.
--   * Your own months are worked out in your browser and never leave it.
-- Run after 20270301000000_monthly_coins.sql. Safe to run more than once.

-- The last few months of every fund and member of Congress, estimated each night with the Arena (scripts/ci-ingest).
create table if not exists public.arena_months (
  kind        text not null check (kind in ('congress', 'fund')),
  key         text not null,
  name        text not null,
  months      jsonb not null,      -- [{"m": "2026-12", "to": "2026-12-22", "est": 2.4, "low": 1.9, "high": 3.1}], oldest first
  updated_at  timestamptz not null default now(),
  primary key (kind, key)
);

create table if not exists public.rivals (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('member', 'fund', 'congress')),
  member     uuid references auth.users (id) on delete cascade,
  key        text,                 -- a fund or a member of Congress, as in arena_perf
  name       text not null,        -- as it was when they were picked
  picked_at  timestamptz not null default now(),
  check (case kind when 'member' then member is not null and member <> user_id else key is not null end)
);

alter table public.arena_months enable row level security;
alter table public.rivals enable row level security;
revoke all on public.arena_months, public.rivals from anon, authenticated;
grant all on public.arena_months, public.rivals to service_role;

-- Can this member see this fund's numbers? Pro sees them all, everyone sees the Arena's five well-known ones.
create or replace function public.fund_open(uid uuid, p_key text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.ci_is_pro(uid) or exists (select 1 from public.arena_benchmarks('1Y') b where b.key = p_key);
$$;
revoke execute on function public.fund_open(uuid, text) from public, anon, authenticated;

-- A member's rival with what there is to compare, or why there's nothing right now. A member's returns arrive as the chart on
-- their public profile ("series"), everyone else's as estimates per month ("months").
create or replace function public.rival_of(uid uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r public.rivals; p public.profiles; s public.profile_showcase; a public.arena_months; base jsonb; line jsonb;
begin
  select * into r from public.rivals where user_id = uid;
  if r.user_id is null then return null; end if;
  base := jsonb_strip_nulls(jsonb_build_object('kind', r.kind, 'key', r.key, 'name', r.name, 'since', to_char(r.picked_at at time zone 'America/New_York', 'YYYY-MM-DD')));
  if r.kind = 'member' then
    select * into p from public.profiles where id = r.member;
    if not p.is_public or p.username is null then return base || '{"why": "private"}'; end if;
    base := base || jsonb_build_object('username', p.username, 'name', coalesce(nullif(btrim(p.display_name), ''), '@' || p.username));
    select * into s from public.profile_showcase where user_id = r.member;
    if s.user_id is null or not s.enabled or not s.show_performance or jsonb_typeof(s.snapshot -> 'series') is distinct from 'array' then return base || '{"why": "off"}'; end if;
    select jsonb_agg(x.v order by x.n) into line from jsonb_array_elements(s.snapshot -> 'series') with ordinality x (v, n)
     where x.v ->> 0 >= to_char(public.ny_today() - 270, 'YYYY-MM-DD');   -- a quarterly report's last four months can be this old
    return base || jsonb_build_object('series', coalesce(line, '[]'::jsonb));
  end if;
  if r.kind = 'fund' and not public.fund_open(uid, r.key) then return base || '{"why": "pro"}'; end if;
  select * into a from public.arena_months where kind = r.kind and key = r.key;
  return base || case when a.key is null then '{"why": "soon"}'::jsonb else jsonb_build_object('months', a.months) end;
end $$;
revoke execute on function public.rival_of(uuid) from public, anon, authenticated;

-- Picks a rival, or none with a null kind. p_key: a username, or a fund's or member of Congress's key from the Arena.
create or replace function public.set_rival(p_kind text, p_key text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); k text := btrim(coalesce(p_key, '')); who uuid; n text; shows boolean;
begin
  if me is null then raise exception 'sign_in' using errcode = 'P0001', hint = 'Sign in to pick a rival.'; end if;
  if p_kind is null then delete from public.rivals where user_id = me; return null; end if;
  if p_kind = 'member' then
    select p.id, coalesce(nullif(btrim(p.display_name), ''), '@' || p.username), coalesce(s.enabled and s.show_performance and jsonb_typeof(s.snapshot -> 'series') = 'array', false) into who, n, shows
    from public.profiles p left join public.profile_showcase s on s.user_id = p.id
    where p.username = lower(ltrim(k, '@')) and p.is_public;
    if who is null then raise exception 'not_found' using errcode = 'P0001', hint = 'No public profile has that username.'; end if;
    if who = me then raise exception 'self' using errcode = 'P0001', hint = 'That’s you. Pick someone else.'; end if;
    if not shows then raise exception 'off' using errcode = 'P0001', hint = 'They aren’t sharing their returns right now, so there’s nothing to compare.'; end if;
    k := null;
  elsif p_kind in ('fund', 'congress') then
    select a.name into n from public.arena_perf a where a.kind = p_kind and a.key = k limit 1;
    if n is null then raise exception 'not_found' using errcode = 'P0001', hint = 'Folio doesn’t have an estimate for them right now.'; end if;
    if p_kind = 'fund' and not public.fund_open(me, k) then raise exception 'pro' using errcode = 'P0001', hint = 'That fund is part of Pro.'; end if;
  else raise exception 'bad_kind' using errcode = 'P0001', hint = 'Pick a member, a fund or a member of Congress.'; end if;
  insert into public.rivals (user_id, kind, member, key, name) values (me, p_kind, who, k, n)
  on conflict (user_id) do update set kind = excluded.kind, member = excluded.member, key = excluded.key, name = excluded.name, picked_at = now();
  return public.rival_of(me);
end $$;
revoke execute on function public.set_rival(text, text) from public, anon;
grant execute on function public.set_rival(text, text) to authenticated;

-- The month in one request, now with the rival.
create or replace function public.my_month()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when auth.uid() is not null then jsonb_build_object('prize', public.board_prize(), 'check', public.my_check_in(), 'rival', public.rival_of(auth.uid())) end;
$$;
revoke execute on function public.my_month() from public, anon;
grant execute on function public.my_month() to authenticated;
