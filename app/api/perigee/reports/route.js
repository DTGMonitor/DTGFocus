import { supabaseServer } from "@/lib/supaBaseServer";
import { NO_STORE, currentUserIsAdmin } from "@/lib/perigee/server";

/**
 * Delete a report from Perigee's Reports tab (admins). DELETE { source, id }.
 *
 *   source "shared"  a row in `reports` (type insar) and its PDF in the 'Reports' bucket -
 *                    the same two things the engineers' report list removes.
 *   source "water"   a row in `water_reports` and its PDF in the 'water-reports' bucket.
 *
 * The file goes first: a record without its file is visible and broken, a file without its
 * record is invisible. Nothing outside these two kinds can be deleted from here.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (error, status = 400) => Response.json({ error }, { status, headers: NO_STORE });

export async function DELETE(request) {
  if (!(await currentUserIsAdmin())) return fail("Only an admin can delete a report.", 403);
  const b = await request.json().catch(() => ({}));
  const id = Number.parseInt(b.id, 10);
  if (!Number.isInteger(id)) return fail("id is required");

  if (b.source === "shared") {
    const { data: row } = await supabaseServer.from("reports").select("id, filename, type").eq("id", id).maybeSingle();
    if (!row || row.type !== "insar") return fail("Report not found.", 404);
    const { error: se } = await supabaseServer.storage.from("Reports").remove([row.filename]);
    if (se) return fail(`The PDF could not be removed: ${se.message}. Nothing was deleted.`, 502);
    const { error: de } = await supabaseServer.from("reports").delete().eq("id", id);
    if (de) return fail(`The PDF was removed but its record was not: ${de.message}`, 500);
    return Response.json({ deleted: id }, { headers: NO_STORE });
  }
  if (b.source === "water") {
    const { data: row } = await supabaseServer.from("water_reports").select("id, site_id, pdf_name").eq("id", id).maybeSingle();
    if (!row) return fail("Report not found.", 404);
    const { error: se } = await supabaseServer.storage.from("water-reports").remove([`${row.site_id}/${row.pdf_name}`]);
    if (se) return fail(`The PDF could not be removed: ${se.message}. Nothing was deleted.`, 502);
    const { error: de } = await supabaseServer.from("water_reports").delete().eq("id", id);
    if (de) return fail(`The PDF was removed but its record was not: ${de.message}`, 500);
    return Response.json({ deleted: id }, { headers: NO_STORE });
  }
  return fail("source must be 'shared' or 'water'.");
}
