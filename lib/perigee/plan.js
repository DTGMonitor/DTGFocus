/**
 * Planning HyP3 work for a folder (Perigee processing/hyp3.py + services/newfolder.py):
 *
 *   bursts   ASF burst catalogue over the outline on one track; the burst set is the one most
 *            dates share; a date missing any of those bursts is excluded, with its reason.
 *   pairs    each pass with the next `depth` passes (Perigee's network, depth 2 or 3).
 *   names    dtg-<folder 8>-<ref>_<sec>: deterministic, so a pair already bought is
 *            recognised and never bought twice.
 *   cost     priced by HyP3 itself (validate_only) - never estimated here.
 */
import { polygonToWkt } from "./geo";

export const LOOKS = { "5x1": 20, "10x2": 40, "20x4": 80 };
export const MAX_BURSTS = 15;
/** Perigee's hyp3.max_credits_per_job: one submission never crosses this. */
export const MAX_CREDITS_PER_SUBMISSION = 50;
export const PLAN_TTL_HOURS = 24;

/** Burst granules over an outline on one track, grouped by acquisition date (UTC). */
export async function searchBursts(outline, { path, direction }, start, end) {
  const q = new URLSearchParams({
    dataset: "SLC-BURST", intersectsWith: polygonToWkt(outline), relativeOrbit: String(path),
    flightDirection: direction.toUpperCase(), polarization: "VV",
    start: `${start}T00:00:00Z`, end: `${end}T23:59:59Z`, output: "geojson", maxResults: "5000",
  });
  const r = await fetch(`https://api.daac.asf.alaska.edu/services/search/param?${q}`, { cache: "no-store" });
  if (!r.ok) throw new Error(`ASF burst search failed (${r.status}). Try again shortly.`);
  const j = await r.json();
  const byDate = {};
  for (const f of j.features || []) {
    const p = f.properties, b = p.burst || {};
    if (!b.fullBurstID || !p.fileID) continue;
    (byDate[String(p.startTime).slice(0, 10)] ||= {})[b.fullBurstID] = p.fileID;
  }
  return byDate;
}

/** The burst set most dates share, and which dates have all of it. Pure. */
export function chooseBursts(byDate) {
  const counts = new Map();
  for (const ids of Object.values(byDate)) {
    const key = Object.keys(ids).sort().join(",");
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0].split(",").length - a[0].split(",").length)[0];
  const burstIds = best ? best[0].split(",").filter(Boolean) : [];
  const used = [], excluded = [];
  for (const date of Object.keys(byDate).sort()) {
    const missing = burstIds.filter((id) => !byDate[date][id]);
    if (missing.length) excluded.push({ date, reason: `missing burst ${missing.join(", ")}` });
    else used.push(date);
  }
  return { burstIds, used, excluded };
}

/** Each date with the next `depth` dates. Pure. */
export function buildNetwork(dates, depth) {
  const pairs = [];
  for (let i = 0; i < dates.length; i++) {
    for (let k = 1; k <= depth && i + k < dates.length; k++) pairs.push([dates[i], dates[i + k]]);
  }
  return pairs;
}

export const jobName = (folderId, ref, sec) => `dtg-${folderId.slice(0, 8)}-${ref.replace(/-/g, "")}_${sec.replace(/-/g, "")}`;

/** HyP3 job definitions for the pairs, in burst order so reference and secondary line up. */
export function hyp3Jobs({ folderId, byDate, burstIds, pairs, looks }) {
  return pairs.map(([ref, sec]) => ({
    job_type: "INSAR_ISCE_MULTI_BURST",
    name: jobName(folderId, ref, sec),
    job_parameters: {
      reference: burstIds.map((id) => byDate[ref][id]),
      secondary: burstIds.map((id) => byDate[sec][id]),
      looks, apply_water_mask: false,
    },
  }));
}

/** Split priced jobs into submissions of at most MAX_CREDITS_PER_SUBMISSION credits. Pure. */
export function intoSubmissions(jobs) {
  const out = [];
  let cur = [], sum = 0;
  for (const j of jobs) {
    const c = Number(j.credits) || 0;
    if (cur.length && sum + c > MAX_CREDITS_PER_SUBMISSION) { out.push(cur); cur = []; sum = 0; }
    cur.push(j); sum += c;
  }
  if (cur.length) out.push(cur);
  return out;
}
