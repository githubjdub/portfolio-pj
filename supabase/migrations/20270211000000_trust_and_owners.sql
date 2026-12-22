-- One trust label for every member, which members own a stock, and the facts for link previews.
-- Run after 20270210000000_avatar_collect.sql. Safe to run more than once.
--
-- Trust has four steps. A member is on the highest one that's true right now:
--   1 typed       the member's own numbers; Folio hasn't recalculated them
--   2 calculated  Folio worked the numbers out from the saved trades and real closing prices (snapshot.checked)
--   3 live        2, and Folio has recorded what the portfolio held each day for 30 days or more, with no changes to
--                 past trades in the last 90 days
--   4 broker      holdings and buy dates match a linked brokerage (the same check as Verified before this)
-- Nothing a page sends can raise it: checks, daily records and edits are all written by the server.

create or replace function public.trust_of(p_user uuid, s public.profile_showcase)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  pid uuid := profile_portfolio(p_user);
  since date;
begin
  if pid is null or s.user_id is null or not s.enabled or coalesce(s.snapshot, '{}'::jsonb) = '{}'::jsonb then return null; end if;
  if exists (select 1 from plaid_items i where i.user_id = p_user)
     and coalesce((verify_portfolio(p_user, pid) ->> 'verified')::boolean, false) then
    return jsonb_build_object('step', 4);
  end if;
  if jsonb_typeof(s.snapshot -> 'checked') is distinct from 'object' then return jsonb_build_object('step', 1); end if;
  select min(l.day) into since from holdings_log l where l.portfolio_id = pid;
  if since <= badge_today() - 30
     and not exists (select 1 from history_edits h where h.portfolio_id = pid and h.day >= badge_today() - 90 and h.edited + h.backdated + h.removed > 0) then
    return jsonb_build_object('step', 3, 'since', since);
  end if;
  return jsonb_build_object('step', 2);
end $$;
revoke all on function public.trust_of(uuid, public.profile_showcase) from public, anon, authenticated;

-- Labels for up to 200 members at once: {"username": {"step": 1-4, "since"}}. Members left out share nothing, or aren't public.
create or replace function public.trust_for(names text[])
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(x.username, x.t) filter (where x.t is not null), '{}'::jsonb)
  from (select p.username, public.trust_of(p.id, s) as t
        from public.profiles p join public.profile_showcase s on s.user_id = p.id
        where p.username = any (select distinct lower(btrim(n)) from unnest(names[1:200]) n)
          and (p.is_public or p.id = auth.uid())) x;
$$;
revoke execute on function public.trust_for(text[]) from public;
grant execute on function public.trust_for(text[]) to anon, authenticated, service_role;

-- ---- Members who own a stock ----
create index if not exists profile_showcase_holdings_idx on public.profile_showcase using gin ((snapshot -> 'holdings') jsonb_path_ops);

-- Public members whose shared holdings include one stock, and their shared buys and sells of it in the last 90 days.
-- It reads only what their profile already shows: the released snapshot (after any delay), trimmed to their choices,
-- without hidden stocks. Someone sharing only their top 5 isn't listed for a sixth.
-- Everyone sees how many own it and the first 3. Pro sees up to 50, and who bought or sold.
create or replace function public.stock_members(p_ticker text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  tk text := upper(left(btrim(coalesce(p_ticker, '')), 12));
  pro boolean := coalesce(ci_is_pro(auth.uid()), false);
  owners jsonb;
  moves jsonb;
begin
  if tk = '' then return null; end if;
  with own as (
    select p.id, p.username, p.display_name, s.delay_days, s.snapshot ->> 'asOf' as as_of, h.x as pos, coalesce(b.tier, '') as tier,
           exists (select 1 from profile_follows f where f.follower = me and f.followee = p.id) as followed
    from profile_showcase s
    join profiles p on p.id = s.user_id
    cross join lateral (select x from jsonb_array_elements(visible_holdings(p.id, s.snapshot, s) -> 'holdings') x where upper(x ->> 't') = tk limit 1) h
    left join cred_board() b on b.user_id = p.id
    where s.enabled and s.holdings <> 'none' and p.is_public and p.username is not null and p.id is distinct from me
      and (s.snapshot -> 'holdings') @> jsonb_build_array(jsonb_build_object('t', tk))
  ), ranked as (
    select o.*, row_number() over (order by followed desc, case tier when 'top_voice' then 0 when 'trusted' then 1 else 2 end,
                                   case when jsonb_typeof(pos -> 'w') = 'number' then (pos ->> 'w')::numeric end desc nulls last, username) as n
    from own o
  )
  select jsonb_build_object('total', (select count(*) from ranked), 'members', coalesce(jsonb_agg(jsonb_build_object(
           'username', username, 'display_name', display_name, 'w', pos -> 'w', 'delay_days', delay_days, 'as_of', as_of,
           'tier', nullif(tier, ''), 'followed', followed) order by n), '[]'::jsonb))
    into owners from ranked where n <= case when pro then 50 else 3 end;

  with t as (
    select p.username, p.display_name, x ->> 's' as side, (x ->> 'd')::date as d,
           coalesce((x ->> 'new')::boolean, false) as is_new, coalesce((x ->> 'all')::boolean, false) as is_all
    from profile_showcase s
    join profiles p on p.id = s.user_id
    cross join lateral jsonb_array_elements(case when jsonb_typeof(s.snapshot -> 'trades') = 'array' then s.snapshot -> 'trades' else '[]'::jsonb end) x
    where s.enabled and s.post_activity and p.is_public and p.username is not null and p.id is distinct from me
      and upper(x ->> 't') = tk and coalesce(x ->> 'd', '') ~ '^\d{4}-\d{2}-\d{2}$' and (x ->> 'd')::date >= current_date - 90
      and not exists (select 1 from holding_hidden hh where hh.user_id = p.id and hh.ticker = tk)
  )
  select jsonb_build_object('members', (select count(distinct username) from t), 'list', case when pro then coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'username', username, 'display_name', display_name, 'side', side, 'd', d, 'new', nullif(is_new, false), 'all', nullif(is_all, false))) order by d desc, username)
           from (select * from t order by d desc, username limit 12) y), '[]'::jsonb) end)
    into moves;
  return owners || jsonb_build_object('moves', moves, 'pro', pro);
end $$;
revoke execute on function public.stock_members(text) from public;
grant execute on function public.stock_members(text) to anon, authenticated, service_role;

-- ---- Link previews ----
-- What the preview of folioanalyzer.com/u/<username> shows, for the job that draws them (scripts/link-previews). Only
-- what a signed-out visitor sees on that profile, and never dollar amounts. Server only, so it can't be used to list members.
create or replace function public.link_previews(p_limit int default 500, p_offset int default 0)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'username', q.username, 'name', q.display_name, 'look', public.avatar_shown(q.id), 'trust', public.trust_of(q.id, q.s),
           'returns', q.snap -> 'returns', 'bench', q.snap -> 'bench', 'total', q.snap -> 'total', 'series', q.snap -> 'series', 'positions', q.snap -> 'positions',
           'top', (select jsonb_agg(jsonb_build_object('t', h -> 't', 'w', h -> 'w') order by n) from jsonb_array_elements(
                     case when jsonb_typeof(q.snap -> 'holdings') = 'array' then q.snap -> 'holdings' else '[]'::jsonb end) with ordinality z(h, n) where n <= 4))) order by q.at desc nulls last, q.username), '[]'::jsonb)
  from (select p.id, p.username, nullif(p.display_name, '') as display_name, s as s, s.updated_at as at,
               case when s.enabled then public.visible_holdings(p.id, s.snapshot, s) else '{}'::jsonb end as snap
        from public.profiles p left join public.profile_showcase s on s.user_id = p.id
        where p.is_public and p.username is not null
        order by s.updated_at desc nulls last, p.username
        limit least(greatest(coalesce(p_limit, 500), 1), 1000) offset greatest(coalesce(p_offset, 0), 0)) q;
$$;
revoke all on function public.link_previews(int, int) from public, anon, authenticated;
grant execute on function public.link_previews(int, int) to service_role;
