import { supabaseServer } from "@/lib/supaBaseServer";
import { NO_STORE, currentUserIsAdmin } from "@/lib/perigee/server";

/**
 * Delete a Perigee folder (admins). DELETE { folderId, confirmName }.
 *
 * Removes the folder's stored files (collected HyP3 pairs and published builds, under
 * <site>/<folder>/ in the private 'perigee' bucket), then the folder row. The database
 * cascades the rest: its ponds and their measurements, plans, HyP3 job records and builds.
 * `confirmName` must be the folder's exact name - the screen asks for it to be typed.
 *
 * Credits already spent at HyP3 are not refunded; the jobs simply stop being tracked here.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const fail = (error, status = 400) => Response.json({ error }, { status, headers: NO_STORE });

/** Every object under a prefix (Storage lists one level at a time; folders have no id). */
async function listAll(bucket, prefix) {
  const out = [];
  const walk = async (dir) => {
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await bucket.list(dir, { limit: 1000, offset });
      if (error) throw new Error(error.message);
      for (const item of data || []) {
        const path = `${dir}/${item.name}`;
        if (item.id) out.push(path); else await walk(path);
      }
      if (!data || data.length < 1000) break;
    }
  };
  await walk(prefix);
  return out;
}

export async function DELETE(request) {
  if (!(await currentUserIsAdmin())) return fail("Only an admin can delete a folder.", 403);
  const b = await request.json().catch(() => ({}));
  if (!/^[0-9a-f-]{36}$/i.test(b.folderId || "")) return fail("folderId is required");

  const { data: folder } = await supabaseServer.from("perigee_folders").select("id, site_id, name").eq("id", b.folderId).maybeSingle();
  if (!folder) return fail("Folder not found.", 404);
  if (typeof b.confirmName !== "string" || b.confirmName.trim() !== folder.name) return fail("The typed name does not match the folder. Nothing was deleted.");

  const bucket = supabaseServer.storage.from("perigee");
  let removed = 0;
  try {
    const paths = await listAll(bucket, `${folder.site_id}/${folder.id}`);
    for (let i = 0; i < paths.length; i += 100) {
      const { error } = await bucket.remove(paths.slice(i, i + 100));
      if (error) throw new Error(error.message);
      removed += Math.min(100, paths.length - i);
    }
  } catch (e) {
    return fail(`The folder's stored files could not all be removed (${removed} were): ${e.message}. The folder was not deleted; try again.`, 502);
  }

  const { error } = await supabaseServer.from("perigee_folders").delete().eq("id", folder.id);
  if (error) return fail(`The files were removed but the folder was not: ${error.message}`, 500);
  return Response.json({ deleted: folder.id, filesRemoved: removed }, { headers: NO_STORE });
}
