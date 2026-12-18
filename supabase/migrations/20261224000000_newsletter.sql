-- Newsletters admins send to subscribers (profiles.marketing_opt_in), from Studio.
-- email_campaigns holds what was sent and how far it got; email_deliveries records each person,
-- so a campaign that is sent over several calls never reaches anyone twice.
-- Only the service role (the newsletter edge function) reads or writes these tables.

create table if not exists public.email_campaigns (
  id            uuid primary key default gen_random_uuid(),
  subject       text not null check (char_length(subject) between 1 and 150),
  preheader     text not null default '' check (char_length(preheader) <= 200),
  body          text not null check (char_length(body) between 1 and 20000),
  cta_label     text check (cta_label is null or char_length(cta_label) <= 40),
  cta_url       text check (cta_url is null or char_length(cta_url) <= 500),
  status        text not null default 'sending' check (status in ('sending', 'paused', 'sent')),
  recipients    integer not null default 0 check (recipients >= 0),
  sent_count    integer not null default 0 check (sent_count >= 0),
  failed_count  integer not null default 0 check (failed_count >= 0),
  sent_by       uuid references auth.users (id) on delete set null,
  sent_by_email text,
  locked_until  timestamptz,
  last_error    text,
  created_at    timestamptz not null default now(),
  finished_at   timestamptz
);
create index if not exists email_campaigns_created_idx on public.email_campaigns (created_at desc);

create table if not exists public.email_deliveries (
  campaign_id uuid not null references public.email_campaigns (id) on delete cascade,
  user_id     uuid not null,
  email       text not null,
  status      text not null default 'sent' check (status in ('sent', 'failed')),
  resend_id   text,
  error       text,
  sent_at     timestamptz not null default now(),
  primary key (campaign_id, user_id)
);

alter table public.email_campaigns enable row level security;
alter table public.email_deliveries enable row level security;
revoke all on public.email_campaigns, public.email_deliveries from anon, authenticated;
grant all on public.email_campaigns, public.email_deliveries to service_role;

-- Subscribers who haven't been sent a campaign yet, a page at a time.
create or replace function public.newsletter_pending(p_campaign uuid, p_limit integer default 100)
returns table (id uuid, email text, display_name text)
language sql stable security definer set search_path = public as $$
  select p.id, p.email, p.display_name
  from public.profiles p
  where p.marketing_opt_in
    and p.email is not null
    and p.email_confirmed_at is not null
    and not exists (select 1 from public.email_deliveries d where d.campaign_id = p_campaign and d.user_id = p.id)
  order by p.id
  limit greatest(0, least(coalesce(p_limit, 100), 1000));
$$;
revoke all on function public.newsletter_pending(uuid, integer) from public, anon, authenticated;
grant execute on function public.newsletter_pending(uuid, integer) to service_role;
