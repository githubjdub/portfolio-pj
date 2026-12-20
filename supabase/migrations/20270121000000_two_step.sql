-- Two-step verification for brokerage links (Plaid requires it before members connect financial accounts).
-- Run after 20270120000000_broker_verification.sql. Safe to run more than once.
--   A sign-in counts as verified when either:
--     - the member entered an authenticator-app code (Supabase's built-in TOTP; the session's JWT then says aal2), or
--     - the member entered a 6-digit code emailed by the `two-step` edge function, which records that sign-in
--       (the JWT's session_id) in mfa_sessions. A record lasts 30 days, and signing out ends it.
--   Linking, syncing or unlinking a brokerage needs a verified sign-in, and once a brokerage is linked, so does
--   seeing its data. Everything else in Folio works as before.

create table if not exists public.mfa_email_codes (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  code_hash    text not null,
  session_id   text not null,             -- the code only works in the sign-in that asked for it
  expires_at   timestamptz not null,
  attempts     integer not null default 0,
  sent_at      timestamptz not null default now(),
  window_start timestamptz not null default now(),
  sends        integer not null default 1  -- codes sent since window_start (capped per hour)
);

create table if not exists public.mfa_sessions (
  user_id     uuid not null references auth.users (id) on delete cascade,
  session_id  text not null,
  method      text not null check (method in ('email', 'totp')),
  verified_at timestamptz not null default now(),
  primary key (user_id, session_id)
);

do $$ declare t text; begin
  foreach t in array array['mfa_email_codes', 'mfa_sessions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- Whether the caller's current sign-in passed a second step.
create or replace function public.session_verified()
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
    or exists (select 1 from mfa_sessions m
               where m.user_id = auth.uid() and m.session_id = coalesce(auth.jwt() ->> 'session_id', '-')
                 and m.verified_at > now() - interval '30 days'));
$$;
revoke all on function public.session_verified() from public, anon;
grant execute on function public.session_verified() to authenticated;

-- The same check for the edge functions, which pass the claims from a token they've already validated.
create or replace function public.session_verified_for(p_user uuid, p_session text, p_aal text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_aal, '') = 'aal2'
      or exists (select 1 from mfa_sessions m where m.user_id = p_user and m.session_id = coalesce(p_session, '-')
                   and m.verified_at > now() - interval '30 days');
$$;
revoke all on function public.session_verified_for(uuid, text, text) from public, anon, authenticated;
grant execute on function public.session_verified_for(uuid, text, text) to service_role;

-- my_broker now says whether this sign-in is verified, and holds back brokerage data until it is.
create or replace function public.my_broker()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  ok boolean := public.session_verified();
  linked integer;
begin
  if uid is null then return null; end if;
  select count(*) into linked from plaid_items where user_id = uid;
  if linked > 0 and not ok then
    return jsonb_build_object('items', '[]'::jsonb, 'hidden', '[]'::jsonb, 'check', null,
                              'mfa', jsonb_build_object('verified', false, 'required', true, 'linked', linked));
  end if;
  return jsonb_build_object(
    'mfa', jsonb_build_object('verified', ok, 'required', linked > 0, 'linked', linked),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'institution', i.institution_name, 'status', i.status, 'error', i.error,
                         'synced_at', i.last_synced_at, 'history_from', i.history_from,
                         'accounts', (select coalesce(jsonb_agg(jsonb_build_object('name', a.name, 'mask', a.mask, 'subtype', a.subtype)), '[]'::jsonb)
                                      from broker_accounts a where a.item = i.id)) order by i.created_at)
                       from plaid_items i where i.user_id = uid), '[]'::jsonb),
    'hidden', coalesce((select jsonb_agg(h.ticker order by h.ticker) from holding_hidden h where h.user_id = uid), '[]'::jsonb),
    'check', verify_portfolio(uid, profile_portfolio(uid)));
end $$;
revoke all on function public.my_broker() from public, anon;
grant execute on function public.my_broker() to authenticated;

-- Hiding a ticker changes what visitors see, so it also needs a verified sign-in once a brokerage is linked.
create or replace function public.set_holding_hidden(p_ticker text, p_hidden boolean)
returns void language plpgsql security definer set search_path = public as $$
declare t text := upper(btrim(coalesce(p_ticker, '')));
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if exists (select 1 from plaid_items where user_id = auth.uid()) and not public.session_verified() then
    raise exception 'two_step' using errcode = '42501', hint = 'Confirm it''s you first.';
  end if;
  if t !~ '^[A-Z0-9.\-]{1,12}$' then raise exception 'Not a ticker' using errcode = '22023'; end if;
  if p_hidden then
    if (select count(*) from holding_hidden where user_id = auth.uid()) >= 500 then return; end if;
    insert into holding_hidden (user_id, ticker) values (auth.uid(), t) on conflict do nothing;
  else
    delete from holding_hidden where user_id = auth.uid() and ticker = t;
  end if;
end $$;
revoke all on function public.set_holding_hidden(text, boolean) from public, anon;
grant execute on function public.set_holding_hidden(text, boolean) to authenticated;
