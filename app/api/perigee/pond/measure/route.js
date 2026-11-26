import { supabaseServer } from "@/lib/supaBaseServer";
import { NO_STORE, currentUserIsAdmin } from "@/lib/perigee/server";
import { measurePonds } from "@/lib/perigee/pondMeasure";

/**
 * "Measure now" for one tailings folder (admins). POST { folderId, facilityId?, reset?, days? }.
 * Measures the folder's ponds (or one of them) from their newest automatic date, or `days`
 * back (max 365). `reset` first removes that pond's automatic rows - used after its outline
 * is redrawn, so no area measured inside the old outline is left in the series.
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

  let q = supabaseServer.from("water_facilities").select("id").eq("folder_id", body.folderId);
  const one = body.facilityId != null ? Number.parseInt(body.facilityId, 10) : null;
  if (one != null) q = q.eq("id", one); // one pond of this folder only
  const { data: ponds, error } = await q;
  if (error) return Response.json({ error: error.message }, { status: 500, headers: NO_STORE });
  if (!ponds?.length) return Response.json({ error: "This folder has no pond outline." }, { status: 404, headers: NO_STORE });
  const ids = ponds.map((p) => p.id);
  try {
    // After an outline changes, its automatic areas describe the old outline: they are
    // removed and measured again. Hand-entered (legacy) rows are never touched.
    if (body.reset === true) {
      const { error: de } = await supabaseServer.from("water_measurements").delete().in("facility_id", ids).like("quality", "automatic%");
      if (de) throw new Error(`Could not clear the old automatic measurements: ${de.message}`);
    }
    const result = await measurePonds(supabaseServer, { facilityIds: ids, backfillDays: days });
    return Response.json({ ponds: result }, { headers: NO_STORE });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 500, headers: NO_STORE });
  }
}
