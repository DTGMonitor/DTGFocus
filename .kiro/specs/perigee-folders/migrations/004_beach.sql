-- Perigee: beach width (the narrowest beach), as the owner measures it.
--
--   water_facilities.crest_geojson   the dam crest: a LineString or MultiLineString (WGS84)
--   water_facilities.crest_source    how well it is known: 'surveyed' (3 m), 'drawn' on the
--                                    imagery (15 m) or 'suggested' from the imagery and
--                                    accepted (30 m) - the crest part of the uncertainty
--   water_facilities.smallest_change_m  the smallest change of interest a person set; without
--                                    it a small difference is "indeterminate", never
--                                    "no change" (Perigee pondmetrics.beach_width)
--   water_measurements.beach_where   where the narrowest beach is: {crest:[lon,lat],
--                                    water:[lon,lat], station, stations}
--
-- beach_min_m and beach_uncertainty_m already exist (perigee-water-body 001).
-- NOT APPLIED BY THE BUILD; idempotent.

begin;

alter table water_facilities add column if not exists crest_geojson jsonb;
alter table water_facilities add column if not exists crest_source text;
alter table water_facilities add column if not exists smallest_change_m numeric;
alter table water_facilities add column if not exists crest_updated_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'water_facilities_crest_source_check') then
    alter table water_facilities add constraint water_facilities_crest_source_check
      check (crest_source is null or crest_source in ('surveyed', 'drawn', 'suggested'));
  end if;
end;
$$;

alter table water_measurements add column if not exists beach_where jsonb;

commit;

-- Revert:
--   alter table water_measurements drop column if exists beach_where;
--   alter table water_facilities drop constraint if exists water_facilities_crest_source_check,
--     drop column if exists crest_geojson, drop column if exists crest_source,
--     drop column if exists smallest_change_m, drop column if exists crest_updated_at;
