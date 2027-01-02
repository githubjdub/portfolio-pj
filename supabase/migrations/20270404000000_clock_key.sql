-- Saving the clock's key in Studio. Run after 20270403000000_chat_limit.sql. Safe to run more than once.
-- The database refuses requests from the site that change every row without a "where" (safeupdate), so "Save and start" and "Try again" failed.
-- Nothing else is different. Who may call it stays as it was.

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
    update job_clock set request = null, status = null, said = null, asked_at = null, started_at = null, key_until = null where job is not null;   -- requests from the site may not change a whole table without a "where"
    begin
      perform clock_tick();
    exception when others then null;   -- it asks by itself within 5 minutes
    end;
  end if;
  return clock_state() || jsonb_build_object('repo', 'githubjdub/portfolio-pj');   -- for the links in the steps. The site's own files don't name it.
end $$;
