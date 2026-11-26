import { supabaseServer } from "@/lib/supaBaseServer";
import { NO_STORE, currentUserIsAdmin } from "@/lib/perigee/server";
import { measurePonds } from "@/lib/perigee/pondMeasure";

/**
 * "Measure now" for one tailings folder (admins). POST { folderId, days? }.
 * Measures the folder's ponds from their newest automatic date (or `days` back, max 365).
 * Free: Copernicus statistics only; nothing here can spend an ASF credit.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request) {
  if (!(await currentUserIsAdmin())) return Response.json({ error: "Only an admin can measure." }, { status: 403, headers: NO_STORE });
  const body = await request.json().catch(() => ({}));
  if (typeof body.folderId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.folderId)) {
    return Response.json({ error: "folderId is required" }, { status: 400, headers: NO_STORE });
  }
  const days = Math.min(Math.max(Number.parseInt(body.days ?? 180, 10) || 180, 1), 365);

  const { data: ponds, error } = await supabaseServer.from("water_facilities").select("id").eq("folder_id", body.folderId);
  if (error) return Response.json({ error: error.message }, { status: 500, headers: NO_STORE });
  if (!ponds?.length) return Response.json({ error: "This folder has no pond outline." }, { status: 404, headers: NO_STORE });
  try {
    const result = await measurePonds(supabaseServer, { facilityIds: ponds.map((p) => p.id), backfillDays: days });
    return Response.json({ ponds: result }, { headers: NO_STORE });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 500, headers: NO_STORE });
  }
}
