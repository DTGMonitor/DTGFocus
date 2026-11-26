import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { NO_STORE, cdseAccessToken } from "@/lib/perigee/server";
import { sceneBounds, sceneSize } from "@/lib/perigee/geo";

/**
 * One pond, on one Sentinel-2 date - the picture Perigee shows for a pond (its Map backdrop
 * and the report's monthly grid). GET ?facility=<id>&date=YYYY-MM-DD[&width=640][&layer=]
 *
 *   layer=true   the true-colour image alone
 *   layer=water  the measured water alone: blue where water, transparent elsewhere, on the
 *                same frame, so the page lays it over the image at any transparency and draws
 *                its edge (the report's water-edge outline)
 *   (default)    true colour with the water tinted in
 *
 * The water is Perigee's own rule, the same one that measured the area (services/pond.py):
 * MNDWI and NDWI both above 0 on ground that is not cloud, shadow, cirrus or no-data. So
 * the tint shows exactly the pixels the area was counted from.
 *
 * Access: the facility is read with the signed-in user's own session, so RLS decides - a
 * user who cannot see the pond cannot get its picture. Copernicus data is open, so the
 * browser may keep the image for a day.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WATER_ONLY = `//VERSION=3
function setup() { return { input: ["B03", "B08", "B11", "SCL", "dataMask"], output: { bands: 4 } }; }
function evaluatePixel(s) {
  var ground = s.dataMask === 1 && [0, 3, 8, 9, 10].indexOf(s.SCL) < 0;
  var mndwi = (s.B03 - s.B11) / (s.B03 + s.B11), ndwi = (s.B03 - s.B08) / (s.B03 + s.B08);
  return ground && mndwi > 0 && ndwi > 0 ? [0.25, 0.55, 1.0, 1] : [0, 0, 0, 0];
}`;

const EVALSCRIPT = (water) => `//VERSION=3
function setup() { return { input: ["B02", "B03", "B04", "B08", "B11", "SCL", "dataMask"], output: { bands: 4 } }; }
function evaluatePixel(s) {
  var r = 2.5 * s.B04, g = 2.5 * s.B03, b = 2.5 * s.B02;
  ${water ? `var ground = [0, 3, 8, 9, 10].indexOf(s.SCL) < 0;
  var mndwi = (s.B03 - s.B11) / (s.B03 + s.B11), ndwi = (s.B03 - s.B08) / (s.B03 + s.B08);
  if (ground && mndwi > 0 && ndwi > 0) { r = 0.45 * r + 0.55 * 0.20; g = 0.45 * g + 0.55 * 0.47; b = 0.45 * b + 0.55 * 0.95; }` : ""}
  return [r, g, b, s.dataMask];
}`;

export async function GET(request) {
  const q = new URL(request.url).searchParams;
  const facility = Number.parseInt(q.get("facility") || "", 10);
  const date = q.get("date") || "";
  const width = Math.min(Math.max(Number.parseInt(q.get("width") || "640", 10) || 640, 64), 1200);
  const layer = q.get("layer") || (q.get("water") === "0" ? "true" : "tinted");
  if (!["true", "water", "tinted"].includes(layer)) return new Response("layer must be true, water or tinted", { status: 400, headers: NO_STORE });
  if (!Number.isInteger(facility) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return new Response("facility and date are required", { status: 400, headers: NO_STORE });
  }

  const store = await cookies();
  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: { getAll: () => store.getAll(), setAll: () => {} },
  });
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) return new Response("Sign in required", { status: 401, headers: NO_STORE });
  const { data: pond } = await supabase.from("water_facilities").select("id, outline_geojson").eq("id", facility).maybeSingle();
  if (!pond) return new Response("Pond not found", { status: 404, headers: NO_STORE });
  if (!pond.outline_geojson) return new Response("This pond has no outline, so no scene can be framed", { status: 409, headers: NO_STORE });

  const token = await cdseAccessToken();
  if (!token) return new Response("Copernicus Data Space is not configured", { status: 503, headers: NO_STORE });
  const bounds = sceneBounds(pond.outline_geojson);
  const size = sceneSize(bounds, width);
  const [[w, s], [e, n]] = bounds;
  const r = await fetch("https://sh.dataspace.copernicus.eu/api/v1/process", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "image/png" },
    body: JSON.stringify({
      input: {
        bounds: { bbox: [w, s, e, n], properties: { crs: "http://www.opengis.net/def/crs/OGC/1.3/CRS84" } },
        data: [{ type: "sentinel-2-l2a", dataFilter: { timeRange: { from: `${date}T00:00:00Z`, to: `${date}T23:59:59Z` }, mosaickingOrder: "leastCC" } }],
      },
      output: { width: size.width, height: size.height, responses: [{ identifier: "default", format: { type: "image/png" } }] },
      evalscript: layer === "water" ? WATER_ONLY : EVALSCRIPT(layer === "tinted"),
    }),
    cache: "no-store",
  });
  if (!r.ok) return new Response(`Copernicus error ${r.status}`, { status: r.status === 429 ? 429 : 502, headers: NO_STORE });
  return new Response(r.body, { status: 200, headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=86400" } });
}
