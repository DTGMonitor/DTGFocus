/**
 * Which keyed basemaps this deployment has configured. Booleans only: the keys stay here.
 * The Perigee map offers a keyed basemap only when it is configured, as Perigee does.
 */
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    {
      mapbox: !!process.env.MAPBOX_ACCESS_TOKEN,
      cdse: !!(process.env.CDSE_CLIENT_ID && process.env.CDSE_CLIENT_SECRET),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
