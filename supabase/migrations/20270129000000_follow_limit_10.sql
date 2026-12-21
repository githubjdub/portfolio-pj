-- ---------------------------------------------------------------------------------------------------
-- Following people: free members are back to 10 (Pro stays at 250).
-- People already following more than 10 keep those follows; they just can't add new ones until
-- they're under the limit.
-- ---------------------------------------------------------------------------------------------------
create or replace function public.follow_limit(uid uuid)
returns integer language sql stable security definer set search_path = public as $$
  select case when (select plan from public.profiles where id = uid) = 'pro' then 250 else 10 end;
$$;
revoke execute on function public.follow_limit(uuid) from public, anon, authenticated;
grant execute on function public.follow_limit(uuid) to service_role;
