-- Results first: wherever Folio suggests whom to follow, the best results come before the biggest names, and only results Folio
-- worked out itself count.
--   * People to follow (feed_suggestions): members who are up over the past year, best first. A result confirmed on the leaderboard comes
--     before one worked out from saved trades. Everyone else comes after them, most followed first, as before.
--   * Member portfolios by return (member_portfolios): full years worked out by Folio come first. Numbers a member typed in, and histories
--     shorter than a year, come after them. since: the first day of the history, so the site can say which it is.
-- Run after 20270311000000_friend_coins.sql. Safe to run more than once.

-- ret: the past year, and never a typed-in number. confirmed: it's the leaderboard's own result, which lists gains only, so a loss there
-- stays private.
drop function if exists public.feed_suggestions(integer);
create function public.feed_suggestions(lim integer default 6)
returns table (username text, display_name text, is_pro boolean, followers bigint, ret numeric, confirmed boolean)
language sql stable security definer set search_path = public as $$
  with best as (
    select distinct on (x.uid) x.uid, x.ret, x.confirmed
    from (select c.user_id as uid, c.value as ret, true as confirmed from public.board_counted('1Y') c where c.value > 0 and c.as_of >= public.ny_today() - 10
          union all select s.user_id, s.value, false from public.shared_returns('1Y') s) x
    order by x.uid, x.confirmed desc
  )
  select p.username, p.display_name, p.plan = 'pro',
         (select count(*) from public.profile_follows f where f.followee = p.id),
         b.ret, coalesce(b.confirmed, false)
  from public.profiles p join public.profile_showcase s on s.user_id = p.id left join best b on b.uid = p.id
  where p.is_public and p.username is not null and s.enabled and s.post_activity
    and p.id is distinct from auth.uid()
    and not exists (select 1 from public.profile_follows f where f.follower = auth.uid() and f.followee = p.id)
  order by coalesce(b.ret > 0, false) desc, coalesce(b.confirmed, false) desc, case when b.ret > 0 then b.ret end desc nulls last, 4 desc, s.updated_at desc
  limit least(greatest(coalesce(lim, 6), 1), 20);
$$;
revoke execute on function public.feed_suggestions(integer) from public;
grant execute on function public.feed_suggestions(integer) to anon, authenticated, service_role;

-- As before, with since and one more line in the order.
create or replace function public.member_portfolios(p_sort text default 'followers', p_limit int default 30, p_offset int default 0, p_quarterly boolean default false)
returns jsonb language sql stable security definer set search_path = public as $$
  with b as (select * from public.cred_board()),
  m as (
    select p.id as uid, p.username, p.display_name, p.plan = 'pro' as is_pro, s.delay_days, s.show_performance,
           coalesce(s.released_at, s.updated_at) as updated_at,
           public.visible_holdings(p.id, s.snapshot, s) as snap,
           (select count(*) from public.profile_follows f where f.followee = p.id)::int as followers,
           (select count(*) from public.profile_filings f where f.user_id = p.id)::int as filings,
           coalesce(b.cred, 0) as cred, coalesce(b.month, 0) as cred_month, b.tier
    from public.profiles p join public.profile_showcase s on s.user_id = p.id
    left join b on b.user_id = p.id
    where p.is_public and p.username is not null and s.enabled and s.holdings <> 'none'
      and jsonb_typeof(s.snapshot -> 'holdings') = 'array' and jsonb_array_length(s.snapshot -> 'holdings') > 0
      and (not coalesce(p_quarterly, false) or s.delay_days = 90)
  ),
  r as (
    select m.*, case when m.show_performance and jsonb_typeof(m.snap -> 'returns' -> '1Y' -> 'p') = 'number' then (m.snap -> 'returns' -> '1Y' ->> 'p')::numeric end as ret_1y,
           case m.tier when 'top_voice' then 2 when 'trusted' then 1 else 0 end as boost
    from m
  )
  select jsonb_build_object(
    'total', (select count(*) from r),
    'members', coalesce((select jsonb_agg(x) from (
      select jsonb_build_object(
               'username', username, 'display_name', display_name, 'is_pro', is_pro, 'delay_days', delay_days,
               'as_of', snap ->> 'asOf', 'quarter', snap ->> 'quarter', 'updated_at', updated_at,
               'positions', snap -> 'positions', 'followers', followers, 'filings', filings, 'ret_1y', ret_1y, 'since', snap -> 'series' -> 0 ->> 0,
               'cred', cred, 'tier', tier,
               'total', case when show_performance then snap -> 'total' end,
               'size', snap -> 'size', 'value', snap -> 'value',
               'top', (select coalesce(jsonb_agg(jsonb_build_object('t', h -> 't', 'w', h -> 'w') order by n), '[]'::jsonb)
                       from jsonb_array_elements(snap -> 'holdings') with ordinality q(h, n) where n <= 5)) as x
      from r left join public.shared_returns('1Y') w on w.user_id = r.uid
      order by case when p_sort = 'return' then ret_1y is not null and w.user_id is not null end desc nulls last,
               case when p_sort = 'return' then ret_1y end desc nulls last,
               case when p_sort = 'recent' then updated_at end desc nulls last,
               case when p_sort = 'cred' then cred_month end desc nulls last,
               case when coalesce(p_sort, 'followers') = 'followers' then boost end desc nulls last,
               followers desc, updated_at desc
      limit least(greatest(coalesce(p_limit, 30), 1), 100) offset greatest(coalesce(p_offset, 0), 0)) y), '[]'::jsonb));
$$;
revoke execute on function public.member_portfolios(text, int, int, boolean) from public;
grant execute on function public.member_portfolios(text, int, int, boolean) to anon, authenticated, service_role;
