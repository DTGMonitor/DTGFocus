"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

/**
 * Perigee folders the signed-in user may see:
 *   - real folders from `perigee_folders` (made with the New folder wizard), and
 *   - one "<site> tailings" folder per site whose ponds predate folders (water_facilities
 *     with no folder_id: the hand-uploaded history), so that history stays reachable.
 * RLS returns only the user's own site, or every site for an admin.
 *
 * Folder: { id, name, kind:'wall'|'dump'|'tsf', siteId, outline?, periodStart?, periodEnd?,
 *           coverage?, settings?, status?, legacy? }
 */
export function usePerigeeFolders() {
  const [state, setState] = useState({ folders: [], version: 0 });
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let live = true;
    (async () => {
      const real = await supabase.from("perigee_folders").select("*").order("created_at");
      const folders = (real.error ? [] : real.data || []).map((f) => ({
        id: f.id, name: f.name, kind: f.kind, siteId: f.site_id, outline: f.outline, periodStart: f.period_start,
        periodEnd: f.period_end, coverage: f.coverage, settings: f.settings || {}, status: f.status,
      }));

      // Ponds that belong to no folder (before perigee-folders 001, folder_id does not exist).
      const fac = await supabase.from("water_facilities").select("*");
      const loose = (fac.data || []).filter((x) => !x.folder_id);
      const siteIds = [...new Set(loose.map((x) => x.site_id))];
      if (siteIds.length) {
        const s = await supabase.from("clients").select("id, site_name").in("id", siteIds).order("site_name");
        for (const c of s.data || []) folders.push({ id: `pond-${c.id}`, name: `${c.site_name} tailings`, kind: "tsf", siteId: c.id, legacy: true });
      }
      if (live) setState({ folders, version });
    })().catch(() => {});
    return () => { live = false; };
  }, [version]);

  return { folders: state.folders, reload, loadedVersion: state.version, version };
}
