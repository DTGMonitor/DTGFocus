-- Migration 002: carry the legacy water body figures into the Perigee tables.
--
-- WHY
--
-- Before Perigee, the monthly figures lived in `client_images` (subcategory 'MNDWI'):
-- one row per month with `tsf7` / `tsf8` in km2 and `rainfall` in mm. Switching the
-- page to water_* tables would otherwise make that history vanish. Today only
-- client_id 1 has such rows.
--
-- HOW THE OLD VALUES ARE READ
--
--   * km2 -> ha (x100).
--   * A legacy 0 meant "Dry" on the old chart (a month measured with no water), so it
--     is kept as 0 with quality 'legacy'. Perigee rows never write 0 for an
--     unmeasured date; only these pre-Perigee rows do.
--   * No uncertainty or cloud cover was recorded, so those stay NULL rather than
--     being invented.
--   * Facility keys are 'TSF 7' and 'TSF 8', the names the old chart used.
--
-- Requires 001_water_body.sql. Idempotent; never overwrites a row Perigee has
-- already written for the same facility and date. Apply by hand in the SQL editor.

begin;

insert into water_facilities (site_id, key, sort_order)
select distinct ci.client_id, f.key, f.ord
from client_images ci
cross join (values ('TSF 7', 0), ('TSF 8', 1)) as f(key, ord)
where ci.subcategory = 'MNDWI'
  and ((f.key = 'TSF 7' and ci.tsf7 is not null) or (f.key = 'TSF 8' and ci.tsf8 is not null))
on conflict (site_id, key) do nothing;

insert into water_measurements (facility_id, date, area_ha, quality)
select wf.id, ci.date,
       round((case wf.key when 'TSF 7' then ci.tsf7 else ci.tsf8 end) * 100, 2),
       'legacy (pre-Perigee)'
from client_images ci
join water_facilities wf
  on wf.site_id = ci.client_id and wf.key in ('TSF 7', 'TSF 8')
where ci.subcategory = 'MNDWI'
  and (case wf.key when 'TSF 7' then ci.tsf7 else ci.tsf8 end) is not null
on conflict (facility_id, date) do nothing;

insert into water_rain (site_id, month, rain_mm, model)
select ci.client_id, date_trunc('month', ci.date)::date, max(ci.rainfall), 'legacy'
from client_images ci
where ci.subcategory = 'MNDWI' and ci.rainfall is not null
group by ci.client_id, date_trunc('month', ci.date)
on conflict (site_id, month) do nothing;

commit;

-- Revert (only the legacy rows):
--   delete from water_measurements where quality = 'legacy (pre-Perigee)';
--   delete from water_rain where model = 'legacy';
