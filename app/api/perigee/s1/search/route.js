import { NO_STORE, currentUser } from "@/lib/perigee/server";
import { outlineProblem, polygonToWkt } from "@/lib/perigee/geo";

/**
 * Sentinel-1 coverage of an outline (the wizard's Coverage and Period steps), from ASF's
 * public search. POST { geometry, start, end } -> tracks with their real pass counts.
 *
 * Free and key-less: this only reads the catalogue. Pairs and HyP3 credits are NOT estimated
 * here - an unknown cost is never shown as a number (Perigee rule); they come from the
 * HyP3 plan in Phase B.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function POST(request) {
  if (!(await currentUser())) return Response.json({ error: "Sign in required" }, { status: 401, headers: NO_STORE });
  const body = await request.json().catch(() => ({}));
  const problem = outlineProblem(body.geometry);
  if (problem) return Response.json({ error: problem }, { status: 400, headers: NO_STORE });
  const end = DATE.test(body.end || "") ? body.end : new Date().toISOString().slice(0, 10);
  const start = DATE.test(body.start || "") ? body.start : new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
  if (start > end) return Response.json({ error: "The period starts after it ends." }, { status: 400, headers: NO_STORE });

  const url = "https://api.daac.asf.alaska.edu/services/search/param?" + new URLSearchParams({
    platform: "S1", processingLevel: "SLC", beamMode: "IW", intersectsWith: polygonToWkt(body.geometry),
    start: `${start}T00:00:00Z`, end: `${end}T23:59:59Z`, output: "geojson", maxResults: "2000",
  });
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) return Response.json({ error: `ASF search failed (${r.status}). Try again shortly.` }, { status: 502, headers: NO_STORE });
  const j = await r.json();

  // One track = relative orbit + direction. A pass = one acquisition day on that track
  // (two adjacent frames on the same day are one pass).
  const tracks = new Map();
  for (const f of j.features || []) {
    const p = f.properties;
    const id = `${p.pathNumber}-${p.flightDirection === "ASCENDING" ? "A" : "D"}`;
    const t = tracks.get(id) || { id, path: p.pathNumber, direction: p.flightDirection?.toLowerCase(), dates: new Set(), frames: new Set(), platforms: new Set() };
    t.dates.add(String(p.startTime).slice(0, 10));
    t.frames.add(p.frameNumber);
    t.platforms.add(p.platform);
    tracks.set(id, t);
  }
  const out = [...tracks.values()].map((t) => {
    const dates = [...t.dates].sort();
    return { id: t.id, path: t.path, direction: t.direction, passes: dates.length, first: dates[0], last: dates.at(-1),
      dates, frames: [...t.frames].sort(), platforms: [...t.platforms].sort() };
  }).sort((a, b) => b.passes - a.passes);

  return Response.json({ start, end, tracks: out, searchedAt: new Date().toISOString(), source: "ASF search (Sentinel-1 IW SLC)" }, { headers: NO_STORE });
}
