-- Folio's clock. Run after 20270401000000_profile_updates.sql. Safe to run more than once.
--
-- Two jobs run on GitHub: one loads everything from outside and sends the notifications, the other refreshes the previews of shared profile
-- links. GitHub starts its own schedules hours late when it's busy. The database keeps better time, so from now on:
--   * It asks GitHub to start the first one every 20 minutes, and the second one every hour.
--   * Every 5 minutes it shows the profile updates whose wait is over. That needs no job at all.
-- Asking GitHub takes a key, which an admin saves in Studio. It stays in the database's vault: nothing here ever gives it back. Until there is
-- one, and whenever it doesn't work, GitHub's own schedule carries on as before.

do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then create extension if not exists pg_cron; end if;
exception when others then raise notice 'The scheduler isn''t available here (%).', sqlerrm;
end $$;
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then create extension if not exists pg_net with schema extensions; end if;
exception when others then raise notice 'Requests to other sites aren''t available here (%).', sqlerrm;
end $$;

-- What the clock starts. alerts: new filings, news, recaps and notifications. full: the same and the Senate, which takes longer. daily: a year
-- of results for funds and Congress. links: the previews of shared profile links.
create table if not exists public.job_clock (
  job         text primary key check (job in ('alerts', 'full', 'daily', 'links')),
  asked_at    timestamptz,     -- when GitHub was asked to start it
  request     bigint,          -- the number of that question, until its answer has been read
  status      integer,         -- what GitHub answered last: 200 to 299 is yes, 0 is no answer at all
  said        text,            -- and in its own words, when it wasn't a yes
  started_at  timestamptz,     -- when it was last asked and said yes
  key_until   timestamptz      -- when the key stops working, if it does
);
alter table public.job_clock enable row level security;
revoke all on public.job_clock from anon, authenticated;
insert into public.job_clock (job) values ('alerts'), ('full'), ('daily'), ('links') on conflict do nothing;

create or replace function public.clock_key()
returns text language plpgsql security definer set search_path = public as $$
declare found_key text;
begin
  execute 'select decrypted_secret from vault.decrypted_secrets where name = ''folio_clock''' into found_key;
  return nullif(btrim(found_key), '');
exception when others then return null;   -- no vault, so no key
end $$;

-- GitHub's answers arrive a moment after the questions, and the database keeps them for a few hours.
create or replace function public.clock_read(p_at timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  c public.job_clock;
  code integer;
  heads jsonb;
  words text;
  ends timestamptz;
begin
  for c in select * from job_clock where request is not null for update skip locked loop
    code := null; heads := null; words := null; ends := null;
    begin
      execute 'select coalesce(status_code, 0), headers, content from net._http_response where id = $1' into code, heads, words using c.request;
    exception when others then code := null;
    end;
    continue when code is null and c.asked_at > p_at - interval '4 minutes';   -- still on its way
    if code is null then   -- never sent: it isn't sent later either, next to the ones that follow
      begin execute 'delete from net.http_request_queue where id = $1' using c.request; exception when others then null; end;
    end if;
    begin
      select h.value::timestamptz into ends from jsonb_each_text(heads) h where lower(h.key) = 'github-authentication-token-expiration';
    exception when others then ends := null;
    end;
    begin words := left(words::jsonb ->> 'message', 160); exception when others then words := null; end;
    update job_clock set request = null, status = coalesce(code, 0), said = case when code >= 400 then words end, started_at = case when code between 200 and 299 then asked_at else started_at end,
      key_until = case when code between 200 and 299 then ends else key_until end where job = c.job;
  end loop;
end $$;

-- Whether it's time again. After a "no" from GitHub it waits an hour, since asking sooner won't change that. After no answer at all it asks
-- again the next time.
create or replace function public.clock_due(c public.job_clock, p_at timestamptz)
returns boolean language sql stable set search_path = public as $$
  select case
    when c.request is not null or (c.status between 400 and 499 and c.asked_at > p_at - interval '59 minutes') then false
    when c.started_at is null then true
    when c.job = 'daily' then (c.started_at at time zone 'America/New_York')::date < (p_at at time zone 'America/New_York')::date
                              and (p_at at time zone 'America/New_York')::time >= '05:30'   -- done well before the US market opens
    else c.started_at <= p_at - case c.job when 'full' then interval '3 hours 59 minutes' when 'links' then interval '59 minutes' else interval '19 minutes' end
  end;
$$;

create or replace function public.clock_ask(p_job text, p_at timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare
  weekend boolean := extract(isodow from p_at at time zone 'America/New_York') > 5;   -- nothing is filed or traded
  file text := case p_job when 'links' then 'site.yml' else 'congress-insiders.yml' end;
  orders jsonb := case p_job when 'links' then jsonb_build_object('quiet', 'true') else jsonb_build_object('sources', case p_job
    when 'full' then 'recap returns board sec house senate members news' when 'daily' then 'arena'
    else case when weekend then 'recap returns news' else 'recap returns board sec house news' end end) end;
  sent bigint;
begin
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 20000)' into sent
    using 'https://api.github.com/repos/githubjdub/portfolio-pj/actions/workflows/' || file || '/dispatches', jsonb_build_object('ref', 'main', 'inputs', orders),
      jsonb_build_object('Authorization', 'Bearer ' || clock_key(), 'Accept', 'application/vnd.github+json', 'Content-Type', 'application/json', 'User-Agent', 'folio-clock');
  update job_clock set asked_at = p_at, request = sent where job = p_job;
end $$;

-- Every 5 minutes: reads the last answers, and starts what's due.
create or replace function public.clock_tick(p_at timestamptz default now())
returns void language plpgsql security definer set search_path = public as $$
declare
  c public.job_clock;
  everything boolean := false;
begin
  perform clock_read(p_at);
  if clock_key() is null or to_regnamespace('net') is null then return; end if;
  for c in select * from job_clock order by job = 'full' desc, job for update loop
    continue when not clock_due(c, p_at);
    if c.job = 'full' then everything := true; end if;
    -- The full one has everything of the short one.
    continue when c.job = 'alerts' and (everything or exists (select 1 from job_clock f where f.job = 'full' and (f.request is not null or f.started_at > p_at - interval '19 minutes')));
    perform clock_ask(c.job, p_at);
  end loop;
end $$;

-- For a job that GitHub's own schedule starts: whether the clock has been starting it. Then there's nothing left to do.
create or replace function public.clock_on(p_job text default 'alerts')
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from job_clock where (job = p_job or (p_job = 'alerts' and job = 'full'))
    and started_at > now() - case p_job when 'alerts' then interval '45 minutes' when 'links' then interval '2 hours' when 'full' then interval '5 hours' else interval '26 hours' end);
$$;

-- How it's doing, for Studio and for the check of the data. problem: 'refused' when GitHub says no, 'stopped' when the database doesn't ask
-- anymore, 'silent' when GitHub hasn't answered for two hours, 'soon' when the key stops working within two weeks.
create or replace function public.clock_state()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  has_key boolean := clock_key() is not null;
  latest public.job_clock;
  started timestamptz;
  ends timestamptz;
begin
  perform clock_read();
  select * into latest from job_clock where job in ('alerts', 'full') order by asked_at desc nulls last limit 1;
  select max(started_at) filter (where job in ('alerts', 'full')), (array_agg(key_until order by started_at desc nulls last))[1] into started, ends from job_clock;
  return jsonb_strip_nulls(jsonb_build_object('key', has_key,
    'ready', exists (select 1 from pg_extension where extname = 'pg_cron') and exists (select 1 from pg_extension where extname = 'pg_net'),
    'waiting', latest.request is not null, 'status', case when latest.request is null then latest.status end, 'said', case when latest.request is null then latest.said end, 'last', started, 'until', ends,
    'problem', case when not has_key or latest.request is not null then null when latest.status between 400 and 499 then 'refused'
      when latest.asked_at is null or latest.asked_at < now() - interval '45 minutes' then 'stopped'
      when coalesce(started, '-infinity') < now() - interval '2 hours' then 'silent' when ends < now() + interval '14 days' then 'soon' end));
end $$;

-- Studio: how it's doing. With a key it saves that one in place of the one before. Both a new key and p_again ask GitHub right away.
create or replace function public.admin_clock(p_key text default null, p_again boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  typed text := regexp_replace(p_key, '\s', '', 'g');
  had uuid;
begin
  perform need_admin();
  if typed is not null then
    if typed ~ '^gh[a-z]_' then raise exception 'key' using errcode = 'P0001', hint = 'That’s GitHub’s older kind of key, which can do far more than start a job. Make one with the link in step 1.'; end if;
    if typed !~ '^github_pat_[A-Za-z0-9_]{20,250}$' then raise exception 'key' using errcode = 'P0001', hint = 'That isn’t a whole key from GitHub. It starts with github_pat_.'; end if;
    begin
      execute 'select id from vault.secrets where name = ''folio_clock''' into had;
      if had is null then execute 'select vault.create_secret($1, ''folio_clock'', ''Lets Folio''''s clock start its jobs on GitHub'')' using typed;
      else execute 'select vault.update_secret($1, $2)' using had, typed; end if;
    exception when others then raise exception 'vault' using errcode = 'P0001', hint = 'The database couldn’t keep the key. Try again in a minute.';
    end;
  end if;
  if typed is not null or p_again then
    update job_clock set request = null, status = null, said = null, asked_at = null, started_at = null, key_until = null;
    begin
      perform clock_tick();
    exception when others then null;   -- it asks by itself within 5 minutes
    end;
  end if;
  return clock_state() || jsonb_build_object('repo', 'githubjdub/portfolio-pj');   -- for the links in the steps. The site's own files don't name it.
end $$;

revoke execute on function public.clock_key(), public.clock_read(timestamptz), public.clock_due(public.job_clock, timestamptz), public.clock_ask(text, timestamptz),
  public.clock_tick(timestamptz), public.clock_on(text), public.clock_state(), public.admin_clock(text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.clock_on(text), public.clock_state() to service_role;
grant execute on function public.admin_clock(text, boolean) to authenticated;

-- A job with the same name takes the place of the one before. What the scheduler notes about each run is kept for two weeks.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('folio-clock', '2-57/5 * * * *', 'select public.clock_tick()');
    perform cron.schedule('folio-showcase-release', '4-59/5 * * * *', 'select public.showcase_release()');
    perform cron.schedule('folio-clock-notes', '53 9 * * *', 'delete from cron.job_run_details where end_time < now() - interval ''14 days'' and jobid in (select jobid from cron.job where jobname like ''folio-%'')');
  end if;
exception when others then raise notice 'The clock couldn''t be set (%).', sqlerrm;
end $$;
