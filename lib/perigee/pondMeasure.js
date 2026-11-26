import { cdseAccessToken } from "./server";
import { polygonAreaHa, sceneBounds } from "./geo";
import { measureSpokes, narrowest } from "./beach";
import { decodePng } from "./png";

/**
 * Automatic water area for one pond, per Sentinel-2 date, from the Copernicus Data Space
 * Statistical API. Perigee's own rules (services/pond.py), applied per 10 m pixel:
 *
 *   ground  = data present and SCL not in {0 no data, 3 cloud shadow, 8/9 cloud, 10 cirrus}
 *   water   = ground and MNDWI > 0 and NDWI > 0      (both indices must agree)
 *   clear % = share of the outline that is ground
 *   a date under 70 % clear gets NO area: a row with area_ha NULL and the reason
 *   scenes cloudier than 80 % over the whole tile are not opened at all
 *
 * The area is water pixels' share of the outline times the outline's area. This is a
 * simpler method than Perigee's full one (no beach width, no turbid-water rule, no
 * uncertainty), so every row says so in `quality`.
 */
export const MIN_CLEAR_PCT = 70;
export const TILE_CLOUD_LIMIT_PCT = 80;
export const METHOD = "automatic · Sentinel-2 MNDWI+NDWI > 0 (Copernicus statistics)";
const DAY = 86400000;

const EVALSCRIPT = `//VERSION=3
function setup() {
  return { input: [{ bands: ["B03", "B08", "B11", "SCL", "dataMask"] }],
    output: [{ id: "water", bands: 1, sampleType: "UINT8" }, { id: "clear", bands: 1, sampleType: "UINT8" }, { id: "dataMask", bands: 1 }] };
}
function evaluatePixel(s) {
  var ground = s.dataMask === 1 && [0, 3, 8, 9, 10].indexOf(s.SCL) < 0;
  var mndwi = (s.B03 - s.B11) / (s.B03 + s.B11);
  var ndwi = (s.B03 - s.B08) / (s.B03 + s.B08);
  return { water: [ground && mndwi > 0 && ndwi > 0 ? 1 : 0], clear: [ground ? 1 : 0], dataMask: [s.dataMask] };
}`;

const iso = (d) => d.toISOString().slice(0, 10);

/** Rows for one facility between two dates (inclusive). Pure apart from the HTTP call. */
export async function measurePond(outline, from, to) {
  const token = await cdseAccessToken();
  if (!token) throw new Error("Copernicus Data Space is not configured (CDSE_CLIENT_ID / CDSE_CLIENT_SECRET).");
  const r = await fetch("https://sh.dataspace.copernicus.eu/api/v1/statistics", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      input: {
        bounds: { geometry: outline, properties: { crs: "http://www.opengis.net/def/crs/OGC/1.3/CRS84" } },
        data: [{ type: "sentinel-2-l2a", dataFilter: { maxCloudCoverage: TILE_CLOUD_LIMIT_PCT, mosaickingOrder: "leastCC" } }],
      },
      aggregation: {
        timeRange: { from: `${iso(from)}T00:00:00Z`, to: `${iso(to)}T23:59:59Z` },
        aggregationInterval: { of: "P1D" },
        evalscript: EVALSCRIPT,
        resx: 0.00009, resy: 0.00009, // about 10 m
      },
    }),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`Copernicus statistics ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  return readStatistics(j, polygonAreaHa(outline));
}

/** Turn a Statistical API response into measurement rows. Exported for tests. */
export function readStatistics(j, outlineHa) {
  const rows = [];
  for (const d of j.data || []) {
    const w = d.outputs?.water?.bands?.B0?.stats, c = d.outputs?.clear?.bands?.B0?.stats;
    if (!w || !c || !c.sampleCount || c.noDataCount >= c.sampleCount) continue; // no image that day
    const date = String(d.interval.from).slice(0, 10);
    const clearPct = Math.round(c.mean * 1000) / 10;
    if (clearPct < MIN_CLEAR_PCT) {
      rows.push({ date, area_ha: null, clear_pct: clearPct, quality: METHOD, reason: `cloud over the pond (${clearPct} % clear, needs ${MIN_CLEAR_PCT} %)` });
      continue;
    }
    rows.push({
      date,
      area_ha: Math.round(w.mean * outlineHa * 100) / 100,
      clear_pct: clearPct,
      quality: clearPct < 98 ? `${METHOD} · ${clearPct} % of the pond cloud-free` : METHOD,
      reason: null,
    });
  }
  return rows;
}

/** The measured water on one date as a 10 m grid over the pond's frame (1 = water). */
const WATER_MASK = `//VERSION=3
function setup() { return { input: ["B03", "B08", "B11", "SCL", "dataMask"], output: { bands: 1, sampleType: "UINT8" } }; }
function evaluatePixel(s) {
  var ground = s.dataMask === 1 && [0, 3, 8, 9, 10].indexOf(s.SCL) < 0;
  var mndwi = (s.B03 - s.B11) / (s.B03 + s.B11), ndwi = (s.B03 - s.B08) / (s.B03 + s.B08);
  return [ground && mndwi > 0 && ndwi > 0 ? 1 : 0];
}`;

export async function waterMask(outline, date) {
  const token = await cdseAccessToken();
  if (!token) throw new Error("Copernicus Data Space is not configured.");
  const bounds = sceneBounds(outline);
  const [[w, s], [e, n]] = bounds;
  const lat = (s + n) / 2;
  const width = Math.min(2500, Math.max(16, Math.round(((e - w) * 111320 * Math.cos((lat * Math.PI) / 180)) / 10)));
  const height = Math.min(2500, Math.max(16, Math.round(((n - s) * 110540) / 10)));
  const r = await fetch("https://sh.dataspace.copernicus.eu/api/v1/process", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "image/png" },
    body: JSON.stringify({
      input: {
        bounds: { bbox: [w, s, e, n], properties: { crs: "http://www.opengis.net/def/crs/OGC/1.3/CRS84" } },
        data: [{ type: "sentinel-2-l2a", dataFilter: { timeRange: { from: `${date}T00:00:00Z`, to: `${date}T23:59:59Z` }, mosaickingOrder: "leastCC" } }],
      },
      output: { width, height, responses: [{ identifier: "default", format: { type: "image/png" } }] },
      evalscript: WATER_MASK,
    }),
    cache: "no-store",
  });
  if (!r.ok) throw new Error(`Copernicus water mask ${r.status}`);
  const png = decodePng(Buffer.from(await r.arrayBuffer()));
  return { width: png.width, height: png.height, bounds, water: (row, col) => png.data[(row * png.width + col) * png.channels] > 0 };
}

/** The narrowest beach on one date for a pond with a crest; null when it cannot be measured. */
export async function beachOn(facility, date) {
  if (!facility.crest_geojson || !facility.outline_geojson) return null;
  const mask = await waterMask(facility.outline_geojson, date);
  return narrowest(measureSpokes(mask, facility.crest_geojson, facility.outline_geojson), facility.crest_source || "suggested");
}

/**
 * Measure every pond with an outline (or only `facilityIds`), from the day after its newest
 * stored date, or `backfillDays` back for a new pond, up to today. Writes water_measurements
 * and water_scenes with the given (service-role) client.
 */
export async function measurePonds(db, { facilityIds = null, backfillDays = 180 } = {}) {
  let q = db.from("water_facilities").select("*").not("outline_geojson", "is", null);
  if (facilityIds) q = q.in("id", facilityIds);
  const { data: facilities, error } = await q;
  if (error) throw new Error(`water_facilities: ${error.message}`);

  const today = new Date();
  const out = [];
  for (const f of facilities || []) {
    try {
      const { data: last } = await db.from("water_measurements").select("date")
        .eq("facility_id", f.id).like("quality", "automatic%").order("date", { ascending: false }).limit(1);
      const from = last?.[0]?.date ? new Date(new Date(last[0].date).getTime() + DAY) : new Date(today.getTime() - backfillDays * DAY);
      if (from > today) { out.push({ pond: f.key, ok: true, dates: 0 }); continue; }

      const rows = await measurePond(f.outline_geojson, from, today);
      // The narrowest beach, where the pond has a crest a person confirmed. A date whose
      // width cannot be measured keeps its area; the width is simply absent, never 0.
      if (f.crest_geojson) {
        for (const row of rows.filter((x) => x.area_ha != null)) {
          try { Object.assign(row, (await beachOn(f, row.date)) || { beach_min_m: null, beach_uncertainty_m: null, beach_where: null }); }
          catch { /* the area stands without a width for this date */ }
        }
      }
      if (rows.length) {
        const { error: me } = await db.from("water_measurements")
          .upsert(rows.map((r) => ({ facility_id: f.id, ...r })), { onConflict: "facility_id,date" });
        if (me) throw new Error(`water_measurements: ${me.message}`);
        const { error: se } = await db.from("water_scenes").upsert(rows.map((r) => ({
          site_id: f.site_id, date: r.date, used: r.area_ha != null, facility_clear_pct: r.clear_pct, reason: r.reason,
        })), { onConflict: "site_id,date" });
        if (se) throw new Error(`water_scenes: ${se.message}`);
      }
      out.push({ pond: f.key, ok: true, dates: rows.length, measured: rows.filter((r) => r.area_ha != null).length });
    } catch (e) {
      out.push({ pond: f.key, ok: false, error: e.message });
    }
  }
  return out;
}
