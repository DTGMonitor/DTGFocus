-- Migration 011: readings come from the vendor's five-minute archive.
--
-- WHAT WAS WRONG
-- --------------
-- The poll used to store the station's LIVE record. pg_cron fires on the
-- five-minute mark, and at that instant the newest upload is the previous
-- minute's, so nearly every stored row sat at :x4 / :x9. The vendor's chart and
-- CSV export are a different sample: one row per five-minute slot, at :x0 / :x5.
-- Same gauge, same counter, different instants — and in a storm that is a
-- millimetre or two on Daily Rain and a different Rain Rate on every row.
-- Compared against the vendor export for 25-26 Nov 2026:
--
--     vendor  19:20  daily  3.1 mm   rate 18.6 mm/h
--     ours    19:19  daily  2.49 mm  rate 15.01 mm/h
--
-- The poll now reads the archive (`/device-data`), which IS the vendor's
-- series: 499 of 499 overlapping rows identical. Two things remain for the
-- database, and this file does both.
--
-- ORDER MATTERS
--   1. Deploy the code.
--   2. Backfill once:  GET /api/weather/poll?source=backfill&backfillHours=1440
--      (with the cron secret). Repeat with a smaller number if it times out.
--   3. Run this file.
--
-- Step 3 before step 2 is harmless: the delete below only touches a stretch the
-- archive already covers, so with no archive rows it removes nothing.
--
-- Idempotent. Safe to run repeatedly in the Supabase SQL Editor.

-- ---------------------------------------------------------------------------
-- 1) Poll two minutes after the slot, not on it.
--
-- The archive row for slot T is written about a minute after T. Polling on the
-- mark would always find the newest row five minutes old; polling at T+2 finds
-- it two minutes old, which keeps the data-age badge honest and leaves a full
-- missed poll of headroom before the 15-minute staleness limit.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM cron.unschedule('fog-poll')
    WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'fog-poll');

  PERFORM cron.schedule('fog-poll', '2-59/5 * * * *', 'SELECT fog_poll_tick()');
END;
$$;

-- ---------------------------------------------------------------------------
-- 2) Remove the superseded live samples.
--
-- An archive row carries the vendor's `_id` in `raw`; a live-record row does
-- not. Within the span the archive now covers for a station, the live rows are
-- the off-grid duplicates described above, and leaving them in would keep two
-- interleaved samplings in every chart and table.
--
-- Live rows OUTSIDE that span are kept: before the archive's reach they are the
-- only record there is, and after it they are the poll's own fallback.
--
-- Preview first if you want the count:
--
--   SELECT r.mac_address, count(*)
--     FROM weather_readings r
--     JOIN (SELECT mac_address, min(observed_at) lo, max(observed_at) hi
--             FROM weather_readings WHERE raw ? '_id' GROUP BY 1) a
--       ON a.mac_address = r.mac_address
--    WHERE NOT (r.raw ? '_id') AND r.observed_at BETWEEN a.lo AND a.hi
--    GROUP BY 1;
-- ---------------------------------------------------------------------------
WITH covered AS (
  SELECT mac_address, min(observed_at) AS lo, max(observed_at) AS hi
    FROM weather_readings
   WHERE raw ? '_id'
   GROUP BY mac_address
)
DELETE FROM weather_readings r
 USING covered c
 WHERE r.mac_address = c.mac_address
   AND NOT (r.raw ? '_id')
   AND r.observed_at BETWEEN c.lo AND c.hi;

-- Verify:
--   SELECT * FROM cron.job WHERE jobname = 'fog-poll';
--   SELECT observed_at, rain_daily_mm, rain_rate_mmh
--     FROM weather_readings
--    WHERE mac_address = 'C8:C9:A3:0F:C7:FD'
--    ORDER BY observed_at DESC LIMIT 12;   -- every row on :x0 / :x5
