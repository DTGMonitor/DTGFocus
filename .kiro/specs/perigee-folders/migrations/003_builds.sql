-- Perigee Phase C: collect HyP3 pairs and build each folder's time series (MintPy).
--
-- The worker runs on GitHub Actions (.github/workflows/perigee-worker.yml, every 6 h and on
-- demand) with the service role. Two jobs:
--
--   COLLECT  every SUCCEEDED HyP3 pair is downloaded once, cut to the folder outline plus a
--            1.5 km margin, and kept in the private 'perigee' bucket:
--            <site_id>/<folder_id>/pairs/<product>/...  HyP3 deletes its products after
--            about two weeks; the clipped copy is what every later build reads.
--   BUILD    when a folder has collected pairs that no finished build used, and nothing is
--            still processing at HyP3, MintPy runs and the results are published under
--            <site_id>/<folder_id>/builds/<build_id>/ :
--              meta.json      grid, dates, reference point, statistics, method
--              velocity.png   coloured map (EPSG:4326), signal.png (temporal coherence)
--              velocity.bin   Float32 grid, mm/yr      signal.bin  Float32 grid, 0-1
--              series.bin     Float32 [date][row][col], mm, relative to the first date
--            Sign (Perigee rule 4): positive = motion toward the satellite, line of sight.
--
-- Requires perigee-folders 002. NOT APPLIED BY THE BUILD; idempotent.

begin;

alter table perigee_jobs add column if not exists archived_at   timestamptz;
alter table perigee_jobs add column if not exists archive_path  text;
alter table perigee_jobs add column if not exists archive_error text;

create table if not exists perigee_builds (
  id           uuid primary key default gen_random_uuid(),
  folder_id    uuid not null references perigee_folders (id) on delete cascade,
  track        text not null,
  status       text not null default 'running' check (status in ('running', 'done', 'failed')),
  job_ids      uuid[] not null,            -- the perigee_jobs this build used
  pairs        int,
  dates        int,
  prefix       text,                       -- storage prefix of the published files
  stats        jsonb,
  method       jsonb,
  error        text,
  log_tail     text,
  run_url      text,                       -- the GitHub Actions run, for the log
  started_at   timestamptz not null default now(),
  finished_at  timestamptz
);
create index if not exists perigee_builds_folder_idx on perigee_builds (folder_id, started_at desc);

alter table perigee_builds enable row level security;
drop policy if exists perigee_builds_read on perigee_builds;
create policy perigee_builds_read on perigee_builds for select to authenticated using (
  exists (select 1 from perigee_folders f where f.id = folder_id and water_can_read_site(f.site_id)));

-- Private bucket; a user reads only their own site's folder (first path segment = site id).
insert into storage.buckets (id, name, public) values ('perigee', 'perigee', false)
on conflict (id) do nothing;
drop policy if exists perigee_objects_read on storage.objects;
create policy perigee_objects_read on storage.objects for select to authenticated using (
  bucket_id = 'perigee' and water_can_read_site(nullif(split_part(name, '/', 1), '')::bigint));

commit;

-- Revert:
--   drop policy if exists perigee_objects_read on storage.objects;
--   drop table if exists perigee_builds;
--   alter table perigee_jobs drop column if exists archived_at, drop column if exists archive_path,
--     drop column if exists archive_error;
