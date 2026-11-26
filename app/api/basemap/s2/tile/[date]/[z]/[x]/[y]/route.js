import { NO_STORE, currentUser, cdseAccessToken, tileXYZ, tileBounds3857 } from "@/lib/perigee/server";

/**
 * One Sentinel-2 L2A true-colour tile for one acquisition date, rendered by the Copernicus
 * Data Space Process API. Copernicus data is open (free to use and redistribute with
 * attribution), so the browser may keep the tile for a day; every request still spends a
 * little of the account's free monthly quota, which is why zoom is limited to 9-14
 * (10 m pixels: deeper zooms reuse the z14 tile).
 */
export const dynamic = "force-dynamic";

const MIN_Z = 9, MAX_Z = 14;
const EVALSCRIPT = `//VERSION=3
function setup() { return { input: ["B04", "B03", "B02", "dataMask"], output: { bands: 4 } }; }
function evaluatePixel(s) { return [2.5 * s.B04, 2.5 * s.B03, 2.5 * s.B02, s.dataMask]; }`;

export async function GET(_request, { params }) {
  if (!(await currentUser())) return new Response("Sign in required", { status: 401, headers: NO_STORE });

  const p = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date) || Number.isNaN(Date.parse(p.date))) {
    return new Response("Bad date", { status: 400, headers: NO_STORE });
  }
  const t = tileXYZ(p, MAX_Z);
  if (!t || t[0] < MIN_Z) return new Response("Zoom out of range", { status: 400, headers: NO_STORE });

  const token = await cdseAccessToken();
  if (!token) return new Response("Copernicus Data Space is not configured", { status: 503, headers: NO_STORE });

  const r = await fetch("https://sh.dataspace.copernicus.eu/api/v1/process", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", Accept: "image/png" },
    body: JSON.stringify({
      input: {
        bounds: { bbox: tileBounds3857(...t), properties: { crs: "http://www.opengis.net/def/crs/EPSG/0/3857" } },
        data: [{
          type: "sentinel-2-l2a",
          dataFilter: { timeRange: { from: `${p.date}T00:00:00Z`, to: `${p.date}T23:59:59Z` }, mosaickingOrder: "leastCC" },
        }],
      },
      output: { width: 256, height: 256, responses: [{ identifier: "default", format: { type: "image/png" } }] },
      evalscript: EVALSCRIPT,
    }),
    cache: "no-store",
  });
  if (!r.ok) return new Response(`Copernicus error ${r.status}`, { status: r.status === 429 ? 429 : 502, headers: NO_STORE });

  return new Response(r.body, {
    status: 200,
    headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=86400" },
  });
}
