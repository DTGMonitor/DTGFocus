import { NO_STORE, currentUser, tileXYZ } from "@/lib/perigee/server";

/**
 * Mapbox satellite tiles for the Perigee map, fetched here so the token never reaches the
 * browser (Perigee rule: no secret is ever displayed, not even in the network tab).
 *
 * - Signed-in DTG Focus users only, so the route cannot be used as a free tile relay.
 * - Screen only: the response says no-store, and nothing here writes the tile anywhere.
 *   Exports must never draw this basemap (Mapbox terms cover viewing, not redistribution).
 * - The upstream URL is fixed below and never built from the request beyond z/x/y integers.
 *
 * Off until MAPBOX_ACCESS_TOKEN is set (Vercel > Project > Settings > Environment Variables).
 */
export const dynamic = "force-dynamic";

export async function GET(_request, { params }) {
  const token = process.env.MAPBOX_ACCESS_TOKEN;
  if (!token) return new Response("Mapbox basemap is not configured", { status: 404, headers: NO_STORE });
  if (!(await currentUser())) return new Response("Sign in required", { status: 401, headers: NO_STORE });

  const t = tileXYZ(await params);
  if (!t) return new Response("Bad tile", { status: 400, headers: NO_STORE });
  const [Z, X, Y] = t;

  const upstream = await fetch(
    `https://api.mapbox.com/styles/v1/mapbox/satellite-v9/tiles/512/${Z}/${X}/${Y}?access_token=${encodeURIComponent(token)}`,
    { cache: "no-store" },
  );
  if (!upstream.ok) return new Response("Tile unavailable", { status: upstream.status === 404 ? 404 : 502, headers: NO_STORE });

  return new Response(upstream.body, {
    status: 200,
    headers: { ...NO_STORE, "Content-Type": upstream.headers.get("content-type") || "image/jpeg" },
  });
}
