-- Perigee folders, Phase A: create an area, see its coverage, measure its pond.
--
-- WHAT THIS ADDS
--
--   perigee_folders        One row per Perigee folder (the owner's "New folder" wizard:
--                          Location, Coverage, Period, Settings, Review). Holds the drawn
--                          outline, the kind (wall / dump / tsf), the period and the
--                          coverage the wizard found. Creating a folder spends nothing.
--   water_facilities       + folder_id, outline_geojson: a tailings folder's pond, with the
--                          outline its water area is measured inside.
--   perigee_pond_tick()    Daily pg_cron job -> POST /api/perigee/pond/poll, which measures
--                          new Sentinel-2 dates for every pond with an outline (Copernicus
--                          Statistical API; Perigee's own rules: MNDWI and NDWI both > 0,
--                          cloud classes excluded, no area under 70 % clear).
--
-- WHO MAY WRITE: admins (user_sites.role = 'admin'), as for the other water_* tables.
-- Everyone reads only their own site (water_can_read_site).
--
-- Requires perigee-water-body 001 (water_can_read_site). Scheduling reuses the fog poll's
-- Vault secrets like perigee-water-body 003. NOT APPLIED BY THE BUILD; idempotent.

begin;

create or replace function water_is_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from user_sites us where us.user_id = auth.uid() and us.role = 'admin');
$$;

create table if not exists perigee_folders (
  id            uuid primary key default gen_random_uuid(),
  site_id       bigint not null references clients (id) on delete cascade,
  name          text   not null,
  kind          text   not null check (kind in ('wall', 'dump', 'tsf')),
  outline       jsonb  not null,          -- GeoJSON Polygon, WGS84, longitude first
  period_start  date,
  period_end    date,                     -- NULL = ongoing
  coverage      jsonb,                    -- Sentinel-1 tracks the wizard found (ASF search)
  settings      jsonb  not null default '{}'::jsonb,
  status        text   not null default 'created'
                check (status in ('created', 'planned', 'processing', 'published', 'archived')),
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (site_id, name)
);
create index if not exists perigee_folders_site_idx on perigee_folders (site_id);

alter table perigee_folders enable row level security;
drop policy if exists perigee_folders_read on perigee_folders;
create policy perigee_folders_read on perigee_folders
  for select to authenticated using (water_can_read_site(site_id));
drop policy if exists perigee_folders_admin_write on perigee_folders;
create policy perigee_folders_admin_write on perigee_folders
  for all to authenticated using (water_is_admin()) with check (water_is_admin());

alter table water_facilities add column if not exists folder_id uuid references perigee_folders (id) on delete cascade;
alter table water_facilities add column if not exists outline_geojson jsonb;
alter table water_facilities add column if not exists area_ha numeric;      -- the outline's own area

-- Admin writes on the pond tables (also created by perigee-water-body 004; repeated so this
-- migration stands on its own).
do $$
declare t text;
begin
  foreach t in array array['water_facilities', 'water_measurements', 'water_scenes'] loop
    execute format('drop policy if exists %I on %I', t || '_admin_write', t);
    execute format('create policy %I on %I for all to authenticated using (water_is_admin()) with check (water_is_admin())',
                   t || '_admin_write', t);
  end loop;
end;
$$;

-- Daily pond measuring (02:00 UTC, after the day's Sentinel-2 products are published).
create or replace function perigee_pond_tick()
returns bigint
language plpgsql
security definer
set search_path = public, extensions, net, vault
as $$
declare
  v_url text; v_secret text; v_request_id bigint;
begin
  select regexp_replace(decrypted_secret, '/api/.*$', '/api/perigee/pond/poll?source=pg_cron')
    into v_url from vault.decrypted_secrets where name = 'fog_poll_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'fog_cron_secret';
  if v_url is null or v_secret is null then
    raise exception 'Vault secrets fog_poll_url / fog_cron_secret are missing - see fog-monitoring migration 005';
  end if;
  select net.http_post(
    url := v_url,
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret, 'Content-Type', 'application/json'),
    body := '{}'::jsonb, timeout_milliseconds := 60000
  ) into v_request_id;
  return v_request_id;
end;
$$;
revoke all on function perigee_pond_tick() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule('perigee-pond') where exists (select 1 from cron.job where jobname = 'perigee-pond');
  perform cron.schedule('perigee-pond', '0 2 * * *', 'select perigee_pond_tick()');
end;
$$;

commit;

-- Check:  select * from perigee_folders;   select jobname, schedule from cron.job;
-- Run the pond measuring now:  select perigee_pond_tick();
--
-- Revert:
--   select cron.unschedule('perigee-pond'); drop function if exists perigee_pond_tick();
--   alter table water_facilities drop column if exists folder_id, drop column if exists outline_geojson,
--     drop column if exists area_ha;
--   drop table if exists perigee_folders;
