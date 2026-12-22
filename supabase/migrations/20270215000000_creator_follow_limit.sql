-- The creator's account has no follow limit.
--
-- An account with auto_follow on (admins only, set in Studio) follows every new member automatically, which would use
-- up its own limit after a few sign-ups. For that account the limit is null, and follow_member never refuses on null.
-- Everyone else keeps 10 on the free plan and 250 on Pro. Turning auto_follow off brings the normal limit back.
--
-- Safe to run again.
create or replace function public.follow_limit(uid uuid)
returns integer language sql stable security definer set search_path = public as $$
  select case when (select auto_follow from public.profiles where id = uid) then null
              when (select plan from public.profiles where id = uid) = 'pro' then 250
              else 10 end;
$$;
revoke execute on function public.follow_limit(uuid) from public, anon, authenticated;
grant execute on function public.follow_limit(uuid) to service_role;
