/**
 * Beach width - the narrowest beach - as the owner's Perigee measures it (METHODS.md
 * "Beach width", services/pond.py + pondmetrics.py):
 *
 *   inputs       the water edge on the date, and a crest line a person has confirmed
 *   formula      at 24 stations spaced evenly along the crest, the distance from the crest
 *                across the beach (perpendicular to the crest, into the pond) to the first
 *                water inside the pond outline; the narrowest is reported, with where it is
 *   uncertainty  95 %, in quadrature: water-edge detection 10 m, image registration 11 m,
 *                the crest (3 m surveyed / 15 m drawn / 30 m traced from imagery), crest
 *                sampling 8 m; rounded up
 *   refuses      with no crest, and with no water inside the outline that a station reaches
 *
 * Not field-validated, and no alarm threshold is the platform's: a person sets one.
 * Pure, so all of it is tested without a network (the PNG decoder is server-only: png.js).
 */
export const STATIONS = 24;
export const EDGE_DETECTION_M = 10, REGISTRATION_M = 11, CREST_SAMPLING_M = 8;
export const CREST_M = { surveyed: 3, drawn: 15, suggested: 30 };
export const CREST_WORDS = {
  surveyed: "surveyed crest line",
  drawn: "crest line drawn on the imagery, not surveyed",
  suggested: "crest line traced from the imagery and accepted, not surveyed",
};
const STEP_M = 2.5, MAX_M = 3000, SIDE_STEP_M = 20;

/** The 95 % interval on a width for this crest source, in metres (rounded up). */
export function widthUncertainty(source) {
  const crest = CREST_M[source] ?? CREST_M.suggested;
  return Math.ceil(Math.sqrt(EDGE_DETECTION_M ** 2 + REGISTRATION_M ** 2 + crest ** 2 + CREST_SAMPLING_M ** 2));
}

/** The caption beside a width: "to the crest" only for a surveyed one. */
export const crestCaption = (source) => (source === "surveyed" ? "To the crest" : "To the provisional crest");

// ---------------------------------------------------------------- local metres

/** A flat frame in metres around a reference latitude (good to well under a metre at pond scale). */
function frameAt(lat0) {
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 110540;
  return { toM: ([lon, lat]) => [lon * kx, lat * ky], toLL: ([x, y]) => [x / kx, y / ky] };
}

function pointInRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** Point in a GeoJSON Polygon (outer ring minus holes). */
export function inPolygon(pt, polygon) {
  const [outer, ...holes] = polygon.coordinates;
  return pointInRing(pt, outer) && !holes.some((h) => pointInRing(pt, h));
}

/** The crest's parts as arrays of [lon, lat] (LineString or MultiLineString). */
export function crestParts(crest) {
  if (!crest) return [];
  if (crest.type === "LineString") return [crest.coordinates];
  if (crest.type === "MultiLineString") return crest.coordinates;
  return [];
}

/**
 * `n` stations spaced evenly by length along every part of the crest, each with the unit
 * normal to the crest there (in local metres). Pure.
 */
export function stationsAlong(crest, n = STATIONS) {
  const parts = crestParts(crest).filter((p) => p.length >= 2);
  if (!parts.length) return [];
  const lat0 = parts[0][0][1];
  const f = frameAt(lat0);
  const segs = [];
  for (const part of parts) {
    const m = part.map(f.toM);
    for (let i = 1; i < m.length; i++) {
      const [x0, y0] = m[i - 1], [x1, y1] = m[i];
      const len = Math.hypot(x1 - x0, y1 - y0);
      if (len > 0) segs.push({ x0, y0, dx: (x1 - x0) / len, dy: (y1 - y0) / len, len });
    }
  }
  const total = segs.reduce((s, g) => s + g.len, 0);
  if (!total) return [];
  const out = [];
  for (let k = 0; k < n; k++) {
    let d = ((k + 0.5) / n) * total;
    const g = segs.find((s) => (d <= s.len ? true : ((d -= s.len), false))) || segs.at(-1);
    const x = g.x0 + g.dx * Math.min(d, g.len), y = g.y0 + g.dy * Math.min(d, g.len);
    out.push({ index: k, m: [x, y], ll: f.toLL([x, y]), normal: [-g.dy, g.dx] });
  }
  return { stations: out, frame: f };
}

/**
 * The spokes for one date. `mask` = { width, height, bounds:[[w,s],[e,n]], water(row,col) }.
 * Each station walks across the beach into the pond (the side of the crest the pond outline
 * is on) until it meets water inside the outline. Pure.
 */
export function measureSpokes(mask, crest, outline) {
  const found = stationsAlong(crest);
  if (!found.stations?.length) return [];
  const { stations, frame } = found;
  const [[w, s], [e, n]] = mask.bounds;
  const waterAt = ([lon, lat]) => {
    if (lon < w || lon > e || lat < s || lat > n) return false;
    const col = Math.min(mask.width - 1, Math.floor(((lon - w) / (e - w)) * mask.width));
    const row = Math.min(mask.height - 1, Math.floor(((n - lat) / (n - s)) * mask.height));
    return mask.water(row, col);
  };
  const spokes = [];
  for (const st of stations) {
    // Into the pond: the side of the crest that has more of the outline along the spoke. A
    // crest is rarely drawn exactly on the outline's edge: it may sit well inside it or just
    // outside, so "which side is inside the outline a few metres along" cannot decide (inside
    // on both sides, it used to send the spoke away from the pond and find no water).
    const reach = (sg) => {
      let inside = 0;
      for (let d = SIDE_STEP_M; d <= MAX_M; d += SIDE_STEP_M) if (inPolygon(frame.toLL([st.m[0] + sg * d * st.normal[0], st.m[1] + sg * d * st.normal[1]]), outline)) inside++;
      return inside;
    };
    const [left, right] = [reach(1), reach(-1)];
    if (!left && !right) continue;
    const side = left >= right ? 1 : -1;
    for (let d = 0; d <= MAX_M; d += STEP_M) {
      const ll = frame.toLL([st.m[0] + side * d * st.normal[0], st.m[1] + side * d * st.normal[1]]);
      if (inPolygon(ll, outline) && waterAt(ll)) {
        spokes.push({ station: st.index, metres: d, crest: st.ll, water: ll });
        break;
      }
    }
  }
  return spokes;
}

/** The narrowest beach from a date's spokes, with its interval and where it is; or null. */
export function narrowest(spokes, source) {
  if (!spokes.length) return null;
  const best = spokes.reduce((a, b) => (b.metres < a.metres ? b : a));
  return {
    beach_min_m: Math.round(best.metres * 10) / 10,
    beach_uncertainty_m: widthUncertainty(source),
    beach_where: { crest: best.crest, water: best.water, station: best.station, stations: spokes.length },
  };
}

/**
 * Compare this date's width with the previous one (pondmetrics: change / no change /
 * indeterminate). "No change" only against a smallest change of interest a person set.
 */
export function widthVerdict(cur, prev, smallestChangeM = null) {
  if (cur?.beach_min_m == null || prev?.beach_min_m == null) return null;
  const diff = Number(cur.beach_min_m) - Number(prev.beach_min_m);
  const resolvable = Math.hypot(Number(cur.beach_uncertainty_m) || 0, Number(prev.beach_uncertainty_m) || 0);
  if (Math.abs(diff) > resolvable) return { result: "change", diff, resolvable, words: `${diff < 0 ? "Narrower" : "Wider"} by ${Math.abs(diff).toFixed(0)} m` };
  if (smallestChangeM != null && Math.abs(diff) + resolvable < Number(smallestChangeM)) return { result: "no change", diff, resolvable, words: `No change of ${smallestChangeM} m or more` };
  return { result: "indeterminate", diff, resolvable, words: `Within ±${resolvable.toFixed(0)} m: cannot tell` };
}
