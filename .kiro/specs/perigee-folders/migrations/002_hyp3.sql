-- Perigee Phase B: plan, confirm and track ASF HyP3 processing for a folder.
--
--   perigee_plans   One priced plan: a track, a resolution (looks), a pairing depth, the bursts
--                   over the outline and the interferogram pairs. Priced by HyP3 itself
--                   (validate_only), so the total is ASF's figure, not a table lookup.
--                   status: planned -> submitting -> submitted -> complete
--                           (or partial / failed / expired). A plan older than 24 h must be
--                           re-planned before it can be confirmed.
--   perigee_jobs    One HyP3 job per pair, written as soon as ASF accepts it, so a job that
--                   has cost credits is never forgotten or bought twice. The name is unique:
--                   dtg-<folder>-<ref>_<sec>.
--   perigee_hyp3_tick()  pg_cron every 30 min -> POST /api/perigee/hyp3/poll (job status).
--
-- SPENDING (Perigee rules): nothing is submitted without the exact total typed; the server
-- re-checks plan age, the typed total, the remaining credits and PERIGEE_MAX_CREDITS_PER_PLAN
-- (default 1000) before it sends anything, and each submission stays under 50 credits.
--
-- Requires perigee-folders 001. NOT APPLIED BY THE BUILD; idempotent.

begin;

create table if not exists perigee_plans (
  id                uuid primary key default gen_random_uuid(),
  folder_id         uuid not null references perigee_folders (id) on delete cascade,
  track             text not null,            -- e.g. '98-A' (relative orbit + direction)
  looks             text not null check (looks in ('5x1', '10x2', '20x4')),
  depth             int  not null check (depth in (2, 3)),
  burst_ids         text[] not null,
  dates_used        date[] not null,
  dates_excluded    jsonb not null default '[]'::jsonb,   -- [{date, reason}]
  jobs              jsonb not null,           -- [{name, ref, sec, reference[], secondary[], credits}]
  new_pairs         int  not null,
  reused_pairs      int  not null default 0,
  total_credits     int  not null,
  remaining_before  numeric,
  status            text not null default 'planned'
                    check (status in ('planned', 'submitting', 'submitted', 'partial', 'failed', 'complete', 'expired')),
  error             text,
  created_by        uuid default auth.uid(),
  created_at        timestamptz not null default now(),
  confirmed_by      uuid,
  confirmed_at      timestamptz
);
create index if not exists perigee_plans_folder_idx on perigee_plans (folder_id, created_at desc);

create table if not exists perigee_jobs (
  id               uuid primary key default gen_random_uuid(),
  plan_id          uuid references perigee_plans (id) on delete set null,
  folder_id        uuid not null references perigee_folders (id) on delete cascade,
  name             text not null unique,
  ref_date         date not null,
  sec_date         date not null,
  hyp3_job_id      uuid not null unique,
  status_code      text not null,             -- PENDING | RUNNING | SUCCEEDED | FAILED
  credit_cost      numeric,
  request_time     timestamptz,
  expiration_time  timestamptz,
  files            jsonb,                     -- [{filename, size, url}] once SUCCEEDED
  browse_images    jsonb,
  processing_times jsonb,
  updated_at       timestamptz not null default now()
);
create index if not exists perigee_jobs_folder_idx on perigee_jobs (folder_id);
create index if not exists perigee_jobs_open_idx on perigee_jobs (status_code) where status_code in ('PENDING', 'RUNNING');

-- Read: whoever can read the folder's site. Write: the service role only (the routes check
-- the admin and the typed total first) - no browser can insert a plan or a job.
alter table perigee_plans enable row level security;
alter table perigee_jobs  enable row level security;
drop policy if exists perigee_plans_read on perigee_plans;
create policy perigee_plans_read on perigee_plans for select to authenticated using (
  exists (select 1 from perigee_folders f where f.id = folder_id and water_can_read_site(f.site_id)));
drop policy if exists perigee_jobs_read on perigee_jobs;
create policy perigee_jobs_read on perigee_jobs for select to authenticated using (
  exists (select 1 from perigee_folders f where f.id = folder_id and water_can_read_site(f.site_id)));

create or replace function perigee_hyp3_tick()
returns bigint
language plpgsql
security definer
set search_path = public, extensions, net, vault
as $$
declare v_url text; v_secret text; v_request_id bigint;
begin
  -- Nothing to ask ASF about: no request at all.
  if not exists (select 1 from perigee_jobs where status_code in ('PENDING', 'RUNNING')) then
    return null;
  end if;
  select regexp_replace(decrypted_secret, '/api/.*$', '/api/perigee/hyp3/poll?source=pg_cron')
    into v_url from vault.decrypted_secrets where name = 'fog_poll_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'fog_cron_secret';
  if v_url is null or v_secret is null then
    raise exception 'Vault secrets fog_poll_url / fog_cron_secret are missing - see fog-monitoring migration 005';
  end if;
  select net.http_post(url := v_url,
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret, 'Content-Type', 'application/json'),
    body := '{}'::jsonb, timeout_milliseconds := 60000) into v_request_id;
  return v_request_id;
end;
$$;
revoke all on function perigee_hyp3_tick() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule('perigee-hyp3') where exists (select 1 from cron.job where jobname = 'perigee-hyp3');
  perform cron.schedule('perigee-hyp3', '*/30 * * * *', 'select perigee_hyp3_tick()');
end;
$$;

commit;

-- Revert:
--   select cron.unschedule('perigee-hyp3'); drop function if exists perigee_hyp3_tick();
--   drop table if exists perigee_jobs, perigee_plans;
