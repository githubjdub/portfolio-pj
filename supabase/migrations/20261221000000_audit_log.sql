-- Admin audit log. Run after 20261220000000_admin_tools_and_email.sql. Safe to run again.
--  * Every entry now records which admin did it (admin_email), even if that admin is removed later.
--  * Entries can't be edited or deleted once written, not even by the server.
--  * Signed-in users can read the changes admins made to their own account (my_account_activity),
--    without learning which admin made them.

alter table public.admin_actions add column if not exists admin_email text;

-- Fill in the admin for entries written before this column existed (before the lock below goes on).
drop trigger if exists admin_actions_append_only on public.admin_actions;
drop trigger if exists admin_actions_no_truncate on public.admin_actions;
update public.admin_actions a set admin_email = p.email
from public.profiles p
where p.id = a.admin_id and a.admin_email is null;

create index if not exists admin_actions_time_idx  on public.admin_actions (created_at desc);
create index if not exists admin_actions_admin_idx on public.admin_actions (admin_id, created_at desc);

create or replace function public.admin_actions_append_only()
returns trigger language plpgsql as $$
begin
  raise exception 'Admin log entries can''t be changed or deleted.' using errcode = '42501';
end;
$$;

create trigger admin_actions_append_only
  before update or delete on public.admin_actions
  for each row execute function public.admin_actions_append_only();
create trigger admin_actions_no_truncate
  before truncate on public.admin_actions
  for each statement execute function public.admin_actions_append_only();

-- What the Folio team changed on the caller's account, newest first. Only changes the user can act on
-- are shown (holdings and plan), with the admin's note if they left one. The admin's identity stays private.
create or replace function public.my_account_activity()
returns table (id bigint, action text, detail jsonb, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.id, a.action,
         jsonb_strip_nulls(case a.action
           when 'set_plan' then jsonb_build_object('from', a.detail->'from', 'to', a.detail->'to', 'interval', a.detail->'interval', 'note', a.detail->'note')
           else jsonb_build_object('trades_before', a.detail->'trades_before', 'trades_after', a.detail->'trades_after', 'note', a.detail->'note')
         end),
         a.created_at
  from public.admin_actions a
  where auth.uid() is not null
    and a.target_user_id = auth.uid()
    and a.admin_id is distinct from auth.uid()
    and a.action in ('edit_portfolio', 'set_plan')
  order by a.created_at desc
  limit 50;
$$;
revoke execute on function public.my_account_activity() from public, anon;
grant execute on function public.my_account_activity() to authenticated;
