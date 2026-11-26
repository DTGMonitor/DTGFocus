// lib/weather/poll.ts
//
// One polling cycle: fetch every active station, persist what it reported,
// re-score it, and record how the run went.
//
// Readings come from the vendor's five-minute ARCHIVE, re-read over a short
// trailing window every cycle. That makes our rows the same rows the vendor's
// chart and CSV export show, and it means a missed poll heals itself on the
// next one. The live-conditions record is only a fallback for when the archive
// is unavailable or behind. One station's failure never touches another's, the
// audit row is opened before any work starts, and every write is idempotent so
// a retry is always safe.

import {
  AmbientError,
  fetchStationHistory,
  fetchStationRecords,
} from './ambient';
import type { ParsedRecord } from './parse';
import { deriveReadings } from './derive';
import { assessFog, type PreviousState, type Verdict } from './fogIndex';
import { FOG_CONSTANTS } from '@/config/fogConstants';
import {
  fetchLatestAssessment,
  fetchReadings,
  finishPollRun,
  listActiveStations,
  startPollRun,
  toFogReading,
  upsertAssessment,
  upsertReadings,
  type PollOutcome,
  type StationRow,
} from './repository';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Stations polled at once.
 *
 * Three. This is an undocumented endpoint we do not pay for and whose operator
 * has no idea we exist; the polite ceiling matters more than the wall-clock
 * saving. At five-minute intervals even a dozen stations finish comfortably
 * inside the function timeout at this width.
 */
const MAX_CONCURRENT = 3;

/**
 * Archive re-read per cycle. Three hours is 36 rows: small enough to upsert
 * every five minutes, long enough that a run of failed polls leaves no hole.
 */
const ARCHIVE_LOOKBACK_HOURS = 3;

/** Ceiling for a manual backfill. */
export const MAX_LOOKBACK_HOURS = 24 * 60;

/**
 * If the archive's newest row is older than this, it is lagging (or the
 * endpoint has changed under us) and the live record is stored as well, so the
 * fog index is never scored on air older than it has to be.
 */
const ARCHIVE_FRESH_MS = 15 * 60_000;

/** Rows per upsert statement, so a long backfill is not one giant request. */
const UPSERT_CHUNK = 500;

/**
 * The records to store for one station this cycle.
 *
 * Archive first. The live record is fetched only when the archive failed, came
 * back empty, or ends more than ARCHIVE_FRESH_MS ago, so the normal case is
 * still one request per station.
 */
async function fetchForPoll(
  macAddress: string,
  now: Date,
  lookbackHours: number
): Promise<ParsedRecord[]> {
  let archive: ParsedRecord[] = [];

  try {
    const { parsed } = await fetchStationHistory(
      macAddress,
      now.getTime() - lookbackHours * 3_600_000,
      now.getTime()
    );
    archive = parsed;
  } catch {
    // Not fatal: the live record below is the fallback, and its error is the
    // one worth reporting if both fail.
  }

  const newest = archive.length
    ? archive[archive.length - 1].record.dateutc
    : null;
  if (newest !== null && now.getTime() - newest <= ARCHIVE_FRESH_MS) {
    return archive;
  }

  try {
    const { parsed } = await fetchStationRecords(macAddress);
    return [...archive, ...parsed];
  } catch (err) {
    // Lagging archive rows are still worth storing.
    if (archive.length > 0) return archive;
    throw err;
  }
}

/** Errors recorded per run. Enough to diagnose, not enough to bloat the table. */
const MAX_ERROR_SAMPLES = 5;

export interface StationPollResult {
  macAddress: string;
  siteId: number;
  ok: boolean;
  readingsUpserted: number;
  verdict: Verdict | null;
  scoreA: number | null;
  error: string | null;
}

export interface PollReport extends PollOutcome {
  runId: number | null;
  startedAt: string;
  finishedAt: string;
  results: StationPollResult[];
}

/**
 * Run `fn` over `items`, at most `limit` at a time.
 *
 * Workers pull from a shared cursor rather than being handed fixed slices, so
 * one slow station cannot leave the other lanes idle. Rejections are impossible
 * by construction — `fn` here always resolves — but the pool would propagate
 * one if it happened, which is why the per-station handler catches everything
 * itself.
 */
async function mapWithLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  const worker = async (): Promise<void> => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await fn(items[index]);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker)
  );

  return results;
}

/** Turn any thrown value into something worth reading in the audit table. */
function describeError(err: unknown): string {
  if (err instanceof AmbientError) return `${err.kind}: ${err.message}`;
  if (err instanceof Error) return err.message;
  return String(err);
}

/**
 * Poll one station end to end.
 *
 * NEVER THROWS. The caller's whole job is to keep one broken station from
 * costing the others their sample, and it can only do that if the failure
 * stops here.
 */
async function pollStation(
  db: SupabaseClient,
  station: StationRow,
  now: Date,
  lookbackHours: number
): Promise<StationPollResult> {
  const base: StationPollResult = {
    macAddress: station.mac_address,
    siteId: station.site_id,
    ok: false,
    readingsUpserted: 0,
    verdict: null,
    scoreA: null,
    error: null,
  };

  try {
    // 1) The archive's trailing window (or the live record, as a fallback).
    const parsed = await fetchForPoll(station.mac_address, now, lookbackHours);

    // 2) Derive to SI at the station's own coordinates — the solar geometry
    //    belongs to the pyranometer, not to the pit it reports for.
    const { rows } = deriveReadings(
      parsed,
      {
        macAddress: station.mac_address,
        latitude: station.latitude,
        longitude: station.longitude,
      },
      now
    );

    let upserted = 0;
    for (let i = 0; i < rows.length; i += UPSERT_CHUNK) {
      upserted += await upsertReadings(db, rows.slice(i, i + UPSERT_CHUNK));
    }

    // 3) Re-score against the accumulated window. Read back AFTER the upsert
    //    so this cycle's observation is included.
    const since = new Date(
      now.getTime() - FOG_CONSTANTS.windowHours * 3_600_000
    ).toISOString();
    const records = await fetchReadings(db, station.mac_address, since);

    if (records.length === 0) {
      // Nothing stored and nothing readable: no instant to anchor an
      // assessment to, so there is nothing honest to write.
      return { ...base, ok: true, readingsUpserted: upserted };
    }

    const readings = records.map(toFogReading);
    const assessedAt = new Date(records[records.length - 1].observed_at);

    // 4) Prior state for hysteresis, strictly BEFORE the instant being scored,
    //    so a rerun in the same minute cannot read back its own output.
    const previousRow = await fetchLatestAssessment(
      db,
      station.mac_address,
      assessedAt.toISOString()
    );
    const previous: PreviousState | null = previousRow
      ? {
          verdict: previousRow.verdict,
          // Rows written before migration 003 have no raw verdict. Falling
          // back to the published one makes the damping behave as if the
          // previous cycle agreed with itself, which is the conservative
          // reading of missing evidence.
          rawVerdict: previousRow.raw_verdict ?? previousRow.verdict,
        }
      : null;

    const result = assessFog(readings, { evaluatedAt: now, previous });
    await upsertAssessment(db, station.mac_address, assessedAt, result);

    return {
      ...base,
      ok: true,
      readingsUpserted: upserted,
      verdict: result.verdict,
      scoreA: result.status === 'scored' ? result.scoreA : null,
    };
  } catch (err) {
    return { ...base, error: describeError(err) };
  }
}

/**
 * One full polling cycle.
 *
 * `now` is passed in rather than read from the clock so the whole cycle shares
 * a single evaluation instant — otherwise two stations polled seconds apart
 * would report data ages measured against different "nows".
 */
export async function runPoll(
  db: SupabaseClient,
  options: {
    now: Date;
    triggerSource: string;
    /** Archive window to (re)read. Raise it for a one-off backfill. */
    lookbackHours?: number;
  }
): Promise<PollReport> {
  const lookbackHours = Math.min(
    MAX_LOOKBACK_HOURS,
    Math.max(ARCHIVE_LOOKBACK_HOURS, options.lookbackHours ?? 0)
  );
  const startedAt = options.now.toISOString();
  const runId = await startPollRun(db, options.triggerSource);

  let stations: StationRow[];
  try {
    stations = await listActiveStations(db);
  } catch (err) {
    const outcome: PollOutcome = {
      attempted: 0,
      succeeded: 0,
      failed: 0,
      readingsInserted: 0,
      errorSamples: [{ mac: '-', error: describeError(err) }],
    };
    await finishPollRun(db, runId, outcome);
    return {
      ...outcome,
      runId,
      startedAt,
      finishedAt: new Date().toISOString(),
      results: [],
    };
  }

  const results = await mapWithLimit(stations, MAX_CONCURRENT, (station) =>
    pollStation(db, station, options.now, lookbackHours)
  );

  const outcome: PollOutcome = {
    attempted: results.length,
    succeeded: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok).length,
    readingsInserted: results.reduce((s, r) => s + r.readingsUpserted, 0),
    errorSamples: results
      .filter((r) => r.error !== null)
      .slice(0, MAX_ERROR_SAMPLES)
      .map((r) => ({ mac: r.macAddress, error: r.error as string })),
  };

  await finishPollRun(db, runId, outcome);

  return {
    ...outcome,
    runId,
    startedAt,
    finishedAt: new Date().toISOString(),
    results,
  };
}
