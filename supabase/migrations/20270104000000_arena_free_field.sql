-- In the Arena, by plan:
--   Free members (signed in) compare with other free members who share performance on a public profile.
--   Pro members (and admins) compare with everyone: free members, Pro members, Congress and hedge funds.
-- arena_members(period, tier): tier 'free' lists public free members, tier 'pro' public Pro members.
-- arena_summary is removed: group spreads for Congress, funds and Pro members are Pro-only now,
-- and Pro members get the full lists anyway.
-- Safe to run more than once.

drop function if exists public.arena_summary(text);
drop function if exists public.arena_members(text);
drop function if exists public.arena_members(text, text);

create or replace function public.arena_members(p_period text default '1Y', p_tier text default 'pro')
returns table (username text, display_name text, ret numeric, updated_at timestamptz, is_me boolean, radar jsonb)
language sql stable security definer set search_path = public as $$
  select p.username, p.display_name, (s.snapshot -> 'returns' -> p_period ->> 'p')::numeric,
         s.updated_at, p.id = auth.uid(),
         case when jsonb_typeof(s.snapshot -> 'radar') = 'object' then s.snapshot -> 'radar' end
  from public.profiles p
  join public.profile_showcase s on s.user_id = p.id
  where p_period in ('3M', 'YTD', '1Y')
    and auth.uid() is not null
    and (
      (p_tier = 'free' and not (p.plan = 'pro' or coalesce(p.is_admin, false)))
      or (p_tier = 'pro' and (p.plan = 'pro' or coalesce(p.is_admin, false)) and public.ci_is_pro(auth.uid()))
    )
    and p.is_public and p.username is not null
    and s.enabled and s.show_performance
    and s.updated_at > now() - interval '30 days'
    and jsonb_typeof(s.snapshot -> 'returns' -> p_period -> 'p') = 'number'
  order by 3 desc
  limit 2000;
$$;
revoke execute on function public.arena_members(text, text) from public, anon;
grant execute on function public.arena_members(text, text) to authenticated, service_role;
