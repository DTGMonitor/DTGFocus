-- Migration 003: monthly rainfall for the water body monitor, filled automatically.
--
-- WHAT CHANGES
--
-- Until now rainfall reached `water_rain` only by hand: the admin upload form asked for
-- "Rainfall (mm)" beside each MNDWI image, and migration 002 copied those numbers in with
-- model = 'legacy'. From here a daily job fills it from Meteostat (the same daily station
-- data the Rainfall page already uses):
--
--   pg_cron (daily 00:30 UTC) -> water_rain_tick() -> POST /api/water/rain/poll
--   -> Meteostat daily precipitation for every site with a water facility
--   -> water_rain upsert (this month and last month; backfill on request)
--
-- Meteosource is not used: its plan here is current conditions and forecast only, with
-- no daily history to total.
--
-- HONESTY COLUMNS (Perigee rule: never invent values)
--
--   days_with_data / days_in_period  A month with missing station days is a floor, not a
--                                    fact. The chart says "n of N days" instead of
--                                    pretending the total is complete.
--   rain_mm NULL                     No day had data. Never 0.
--   antecedent_90d_mm NULL           Unless all 90 days before the month end had data.
--   source                           Which Meteostat station(s) the figure came from.
--
-- Hand-entered rows (model = 'legacy') are left alone unless the poll is called with
-- ?replaceLegacy=1.
--
-- SCHEDULING REUSES THE FOG POLL'S VAULT SECRETS (migration 005/006): the cron secret is
-- the same CRON_SECRET, and the URL is derived from `fog_poll_url` so a domain change is
-- fixed in one place.
--
-- NOT APPLIED BY THE BUILD. Run in the Supabase SQL editor. Idempotent.

begin;

alter table water_rain add column if not exists days_with_data int;
alter table water_rain add column if not exists days_in_period int;
alter table water_rain add column if not exists source text;
alter table water_rain add column if not exists updated_at timestamptz default now();

create or replace function water_rain_tick()
returns bigint
language plpgsql
security definer
set search_path = public, extensions, net, vault
as $$
declare
  v_url        text;
  v_secret     text;
  v_request_id bigint;
begin
  select regexp_replace(decrypted_secret, '/api/.*$', '/api/water/rain/poll?source=pg_cron')
    into v_url from vault.decrypted_secrets where name = 'fog_poll_url';
  select decrypted_secret into v_secret
    from vault.decrypted_secrets where name = 'fog_cron_secret';

  if v_url is null then
    raise exception 'Vault secret "fog_poll_url" is missing - see fog-monitoring migration 005';
  end if;
  if v_secret is null then
    raise exception 'Vault secret "fog_cron_secret" is missing - see fog-monitoring migration 005';
  end if;

  select net.http_post(
    url     := v_url,
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_secret,
                                  'Content-Type',  'application/json'),
    body    := '{}'::jsonb,
    timeout_milliseconds := 60000
  ) into v_request_id;
  return v_request_id;
end;
$$;

revoke all on function water_rain_tick() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule('water-rain')
    where exists (select 1 from cron.job where jobname = 'water-rain');
  -- 00:30 UTC: after the Australian and Indonesian days have closed, so yesterday is final.
  perform cron.schedule('water-rain', '30 0 * * *', 'select water_rain_tick()');
end;
$$;

commit;

-- Run it once now instead of waiting for tonight (returns a pg_net request id):
--   select water_rain_tick();
-- A few seconds later:
--   select site_id, month, rain_mm, days_with_data, days_in_period, source
--   from water_rain order by site_id, month desc limit 20;
-- Did the request reach the route?
--   select created, status_code, left(content, 300) from net._http_response
--   order by created desc limit 5;
--
-- Revert:
--   select cron.unschedule('water-rain');
--   drop function if exists water_rain_tick();
--   alter table water_rain drop column if exists days_with_data, drop column if exists days_in_period,
--     drop column if exists source, drop column if exists updated_at;
