import { timingSafeEqual } from "node:crypto";
import { supabaseServer } from "@/lib/supaBaseServer";
import { runRainPoll } from "@/lib/water/rainPoll";

/**
 * Daily rainfall poll for the water body monitor (pg_cron -> water_rain_tick(), migration
 * perigee-water-body/003). Same CRON_SECRET as /api/weather/poll; a missing secret refuses.
 *
 *   ?months=24        backfill that many months (default 2: this month and last; max 36)
 *   ?site=<clients.id> one site only
 *   ?replaceLegacy=1  also overwrite hand-entered (model = 'legacy') months
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorised(request) {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  const header = request.headers.get("authorization") || "";
  const provided = (header.startsWith("Bearer ") ? header.slice(7) : "") || request.headers.get("x-cron-secret") || "";
  const a = Buffer.from(provided), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function handle(request) {
  if (!process.env.CRON_SECRET) return Response.json({ error: "CRON_SECRET is not configured; refusing to run." }, { status: 500 });
  if (!authorised(request)) return Response.json({ error: "Unauthorised" }, { status: 401 });

  const q = new URL(request.url).searchParams;
  const months = Math.min(Math.max(Number.parseInt(q.get("months") || "2", 10) || 2, 1), 36);
  const site = q.get("site") ? Number.parseInt(q.get("site"), 10) : null;
  try {
    const result = await runRainPoll(supabaseServer, { months, siteId: Number.isInteger(site) ? site : null, replaceLegacy: q.get("replaceLegacy") === "1" });
    return Response.json({ months, ...result });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
