import { supabaseServer } from "@/lib/supaBaseServer";
import { cronAuthorised } from "@/lib/perigee/server";
import { measurePonds } from "@/lib/perigee/pondMeasure";

/**
 * Daily pond measuring (pg_cron -> perigee_pond_tick(), perigee-folders migration 001).
 * Same CRON_SECRET as the fog and rainfall polls; a missing secret refuses.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(request) {
  if (!process.env.CRON_SECRET) return Response.json({ error: "CRON_SECRET is not configured; refusing to run." }, { status: 500 });
  if (!cronAuthorised(request)) return Response.json({ error: "Unauthorised" }, { status: 401 });
  try {
    return Response.json({ ponds: await measurePonds(supabaseServer) });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
