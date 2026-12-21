-- Studio: how Cred is spread across members, to set tiers and a future Coins cash-out bar from real data.
-- Run after 20270130000000_cred.sql. Safe to run more than once. Admins only.
create or replace function public.admin_cred_stats()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare out jsonb;
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_admin) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  with b as (select * from public.cred_board()),
       e as (select * from b where b.month > 0)
  select jsonb_build_object(
    'members', (select count(*) from profiles where username is not null),
    'pro', (select count(*) from profiles where plan = 'pro'),
    'earning', (select count(*) from e),
    'with_cred', (select count(*) from b where b.cred > 0),
    'upvotes_30d', (select count(*) from cred_votes where created_at > now() - interval '30 days'),
    'voters_30d', (select count(distinct voter) from cred_votes where created_at > now() - interval '30 days'),
    'can_vote', (select count(*) from profiles p where public.cred_voter_ok(p.id)),
    'tiers', jsonb_build_object(
      'contributor', (select count(*) from b where tier = 'contributor'),
      'trusted', (select count(*) from b where tier = 'trusted'),
      'top_voice', (select count(*) from b where tier = 'top_voice')),
    -- 30-day Cred at each mark, among members who earned any this month. "p85" = more than 85% of them.
    'marks', (select jsonb_build_object(
        'p50', percentile_disc(0.50) within group (order by month),
        'p85', percentile_disc(0.85) within group (order by month),
        'p90', percentile_disc(0.90) within group (order by month),
        'p95', percentile_disc(0.95) within group (order by month),
        'p98', percentile_disc(0.98) within group (order by month),
        'max', max(month)) from e),
    'months', (select coalesce(jsonb_agg(month order by month desc), '[]'::jsonb) from (select month from e order by month desc limit 5000) x),
    'top', (select coalesce(jsonb_agg(jsonb_build_object('username', p.username, 'display_name', p.display_name,
                     'cred', b.cred, 'month', b.month, 'tier', b.tier, 'pro', p.plan = 'pro', 'joined', p.created_at) order by b.month desc, b.cred desc), '[]'::jsonb)
            from (select * from b where b.month > 0 or b.cred > 0 order by b.month desc, b.cred desc limit 15) b join profiles p on p.id = b.user_id),
    'adjustments', (select coalesce(jsonb_agg(jsonb_build_object('username', p.username, 'amount', a.amount, 'reason', a.reason, 'at', a.created_at) order by a.created_at desc), '[]'::jsonb)
            from (select * from cred_adjustments order by created_at desc limit 10) a join profiles p on p.id = a.user_id)
  ) into out;
  return out;
end $$;
revoke execute on function public.admin_cred_stats() from public, anon;
grant execute on function public.admin_cred_stats() to authenticated;
