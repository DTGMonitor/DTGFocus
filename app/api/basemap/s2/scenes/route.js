import { NO_STORE, currentUser, cdseAccessToken } from "@/lib/perigee/server";

/**
 * Sentinel-2 L2A acquisition dates over a map view, with cloud cover, from the Copernicus
 * Data Space catalogue. GET ?bbox=w,s,e,n[&days=180][&maxCloud=60]
 *
 * Cloud cover is the catalogue's figure for each whole Sentinel-2 granule (about 110 km
 * across), not for the site: a granule at 40 % can be clear over the pit. The response says
 * so rather than letting the number pass for a site measurement.
 */
export const dynamic = "force-dynamic";

const MAX_SPAN_DEG = 1;

export async function GET(request) {
  if (!(await currentUser())) return Response.json({ error: "Sign in required" }, { status: 401, headers: NO_STORE });

  const q = new URL(request.url).searchParams;
  const bbox = (q.get("bbox") || "").split(",").map(Number);
  const [w, s, e, n] = bbox;
  if (bbox.length !== 4 || !bbox.every(Number.isFinite) || w < -180 || e > 180 || s < -90 || n > 90 || e <= w || n <= s) {
    return Response.json({ error: "bbox must be w,s,e,n in degrees" }, { status: 400, headers: NO_STORE });
  }
  if (e - w > MAX_SPAN_DEG || n - s > MAX_SPAN_DEG) {
    return Response.json({ error: "Zoom in to a site to list Sentinel-2 dates." }, { status: 400, headers: NO_STORE });
  }
  const days = Math.min(Math.max(Number.parseInt(q.get("days") || "180", 10) || 180, 1), 730);
  const maxCloud = Math.min(Math.max(Number(q.get("maxCloud") ?? 60), 0), 100);

  const token = await cdseAccessToken();
  if (!token) return Response.json({ error: "Copernicus Data Space is not configured or refused the key." }, { status: 503, headers: NO_STORE });

  const to = new Date();
  const from = new Date(to.getTime() - days * 86400000);
  const byDate = new Map();
  let next;
  for (let page = 0; page < 5; page++) {
    const r = await fetch("https://sh.dataspace.copernicus.eu/api/v1/catalog/1.0.0/search", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        collections: ["sentinel-2-l2a"],
        bbox: [w, s, e, n],
        datetime: `${from.toISOString()}/${to.toISOString()}`,
        filter: `eo:cloud_cover <= ${maxCloud}`,
        "filter-lang": "cql2-text",
        limit: 100,
        ...(next != null ? { next } : {}),
        fields: { include: ["properties.datetime", "properties.eo:cloud_cover"], exclude: ["geometry", "assets", "links", "bbox"] },
      }),
      cache: "no-store",
    });
    if (!r.ok) return Response.json({ error: `Copernicus catalogue error ${r.status}` }, { status: 502, headers: NO_STORE });
    const j = await r.json();
    for (const f of j.features || []) {
      const date = String(f.properties.datetime).slice(0, 10);
      const c = f.properties["eo:cloud_cover"];
      const d = byDate.get(date) || { date, cloudMin: c, cloudMax: c, granules: 0 };
      d.cloudMin = Math.min(d.cloudMin, c);
      d.cloudMax = Math.max(d.cloudMax, c);
      d.granules += 1;
      byDate.set(date, d);
    }
    next = j.context?.next;
    if (next == null) break;
  }

  const scenes = [...byDate.values()]
    .map((d) => ({ ...d, cloudMin: Math.round(d.cloudMin), cloudMax: Math.round(d.cloudMax) }))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  return Response.json(
    { scenes, days, maxCloud, cloudNote: "Cloud % is for the whole Sentinel-2 granule, not the site." },
    { headers: NO_STORE },
  );
}
