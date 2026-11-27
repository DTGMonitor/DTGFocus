"use client";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { hasScene } from "./PondScenes";

/**
 * Pond (water body) data for Perigee, read from the water_* tables.
 *
 * Perigee has no separate water body page: a tailings folder carries its Pond, which shows as
 * the Ponding layer on the Map, a Pond subject in Analysis, the Pond details screen and the
 * monthly water body reports (perigee shell.js: "The Pond tab is gone").
 *
 * Folders: one per site that has a water facility. RLS (water_can_read_site) returns only the
 * signed-in user's own site, or every site for an admin, so client separation holds here
 * without any filtering in the browser.
 */
export const POND_COLORS = ["#0B6E78", "#E0A526", "#7A5E2E", "#2E6EB8", "#9F4F96"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthLabel = (iso) => (iso ? `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : "");
/** Last day of the month of an ISO date, as YYYY-MM-DD. */
export function monthEnd(iso) {
  const y = Number(iso.slice(0, 4)), m = Number(iso.slice(5, 7));
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/**
 * Everything the Pond views need for one tailings folder. `status`: idle | loading | ready |
 * error. A wizard folder sees only its own ponds; the legacy "<site> tailings" folder sees the
 * ponds that belong to no folder. Bump `refresh` to reload (e.g. after Measure now).
 */
export function usePondSite(folder, refresh = 0) {
  const siteId = folder?.kind === "tsf" ? folder.siteId : null;
  const folderId = folder?.legacy ? null : folder?.id ?? null;
  const key = siteId ? `${folder.id}#${refresh}` : null;
  const [state, setState] = useState({ key: null, status: "idle" });
  useEffect(() => {
    if (!key) return undefined;
    let live = true;
    (async () => {
      const [f, sc, r, rp, shared] = await Promise.all([
        // "*": folder_id / outline_geojson exist only after perigee-folders 001.
        supabase.from("water_facilities").select("*").eq("site_id", siteId).order("sort_order"),
        supabase.from("water_scenes").select("*").eq("site_id", siteId).order("date", { ascending: false }),
        supabase.from("water_rain").select("*").eq("site_id", siteId).order("month"),
        supabase.from("water_reports").select("*").eq("site_id", siteId).order("month", { ascending: false }),
        // InSAR reports stay in the shared `reports` table the engineers use for every report.
        supabase.from("reports").select("id, title, filename, category, status, date, created_at")
          .eq("client_id", siteId).eq("type", "insar").order("created_at", { ascending: false }),
      ]);
      const err = f.error || sc.error || r.error || rp.error;
      if (err) throw err;
      const mine = (f.data || []).filter((x) => (folderId ? x.folder_id === folderId : !x.folder_id));
      const ids = mine.map((x) => x.id);
      const m = ids.length
        ? await supabase.from("water_measurements")
          .select("facility_id, date, area_ha, area_uncertainty_ha, beach_min_m, beach_uncertainty_m, clear_pct, quality, reason, edge_geojson")
          .in("facility_id", ids).order("date")
        : { data: [] };
      if (m.error) throw m.error;
      if (live) setState({
        key, siteId, status: "ready",
        facilities: mine.map((x, i) => ({ ...x, color: POND_COLORS[i % POND_COLORS.length] })),
        measurements: m.data || [], scenes: sc.data || [], rain: r.data || [], reports: rp.data || [],
        sharedReports: shared.error ? [] : shared.data || [],
      });
    })().catch(() => { if (live) setState({ key, status: "error" }); });
    return () => { live = false; };
  }, [key, siteId, folderId]);
  // A result for another folder is stale: report loading until this one's arrives. A refresh
  // keeps showing the previous result for the same folder meanwhile.
  if (!key) return { status: "idle" };
  if (state.key === key) return state;
  return state.key?.split("#")[0] === folder.id && state.status === "ready" ? state : { status: "loading" };
}

/** Derived views of one site's pond data. */
export function usePondViews(pond) {
  return useMemo(() => {
    if (pond?.status !== "ready") return null;
    const { facilities, measurements, rain } = pond;

    // One chart row per date; an unmeasured date stays undefined (a gap, never 0).
    const byDate = new Map();
    for (const m of measurements) {
      const f = facilities.find((x) => x.id === m.facility_id);
      if (!f) continue;
      const row = byDate.get(m.date) || { date: m.date };
      if (m.area_ha != null) row[`a${f.id}`] = Number(m.area_ha);
      if (m.beach_min_m != null) row[`b${f.id}`] = Number(m.beach_min_m);
      byDate.set(m.date, row);
    }
    // A month's rain is drawn on that month's last water date, so the bar and the area it
    // explains share one x position; a month with no water date falls on its last day.
    const measuredDates = [...byDate.keys()].sort();
    for (const r of rain) {
      const ym = r.month.slice(0, 7);
      const at = measuredDates.filter((d) => d.startsWith(ym)).at(-1) || monthEnd(r.month);
      const row = byDate.get(at) || { date: at };
      if (r.rain_mm != null) row.rain = Number(r.rain_mm);
      row.rainMonth = monthLabel(r.month);
      if (r.days_in_period != null && r.days_with_data != null && r.days_with_data < r.days_in_period)
        row.rainNote = `${r.days_with_data} of ${r.days_in_period} days measured`;
      byDate.set(at, row);
    }
    const chart = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));

    const latest = facilities.map((f) => {
      const own = measurements.filter((m) => m.facility_id === f.id);
      const widths = own.filter((m) => m.beach_min_m != null);
      const measured = [...own].reverse().find((m) => m.area_ha != null) || null;
      // The width belongs to the newest measured date. An older width is not carried forward:
      // a pond that has since dried, or pulled away from the crest, has no current width.
      const beach = measured?.beach_min_m != null ? measured : null;
      return { f, measured, last: own[own.length - 1] || null, count: own.length,
        beach, prevBeach: beach ? widths.filter((m) => m.date < beach.date).pop() || null : null };
    });

    const dates = [...new Set(measurements.map((m) => m.date))].sort();
    const edgeDates = [...new Set(measurements.filter((m) => m.edge_geojson).map((m) => m.date))].sort();

    const auto = [...rain].reverse().find((r) => r.source);
    const rainSource = [auto?.source, rain.some((r) => r.model === "legacy") && "earlier months entered by hand"].filter(Boolean).join(" · ");
    const hasBeach = measurements.some((m) => m.beach_min_m != null);
    // Every date measured from an image, for a pond with an outline: what the Map can show a
    // scene for. A hand-entered area has no Sentinel-2 image behind its date.
    const sceneDates = [...new Set(measurements.filter((m) => hasScene(m) && facilities.find((x) => x.id === m.facility_id)?.outline_geojson).map((m) => m.date))].sort();
    return { chart, latest, dates, edgeDates, rainSource, hasBeach, sceneDates };
  }, [pond]);
}

/** Water edges for one date as a GeoJSON FeatureCollection (WGS84, lon first). */
export function edgesFor(pond, date) {
  if (pond?.status !== "ready" || !date) return null;
  const features = pond.measurements.filter((m) => m.date === date && m.edge_geojson).map((m) => {
    const f = pond.facilities.find((x) => x.id === m.facility_id);
    return { type: "Feature", properties: { key: f?.key, color: f?.color || POND_COLORS[0] }, geometry: m.edge_geojson };
  });
  return features.length ? { type: "FeatureCollection", features } : null;
}

/** [[w,s],[e,n]] around a FeatureCollection, or null. */
export function featureBounds(fc) {
  if (!fc) return null;
  let [w, s, e, n] = [180, 90, -180, -90];
  const walk = (c) => {
    if (typeof c[0] === "number") { w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); n = Math.max(n, c[1]); }
    else c.forEach(walk);
  };
  fc.features.forEach((f) => walk(f.geometry.coordinates));
  return w <= e ? [[w, s], [e, n]] : null;
}

/** The site's InSAR reports from the shared `reports` table ('Reports' bucket), Perigee-shaped. */
function sharedReports(pond) {
  return (pond.sharedReports || []).map((r) => {
    const water = /water/i.test(`${r.category} ${r.title} ${r.filename}`);
    const bulletin = /bulletin/i.test(`${r.title} ${r.filename}`);
    return {
      id: `report-${r.id}`,
      deleteRef: { source: "shared", id: r.id },
      title: r.title || String(r.filename).split("/").pop(),
      folder: water ? "Water body" : "Deformation",
      type: water ? "Water body" : bulletin ? "Bulletin" : "Monthly deformation",
      status: "sent",
      automatic: false,
      period: r.date,
      created: r.created_at || r.date,
      signPdf: async () => {
        const { data, error } = await supabase.storage.from("Reports").createSignedUrl(r.filename, 300);
        if (error) throw error;
        return data.signedUrl;
      },
    };
  });
}

/** InSAR reports in the Reports tab's shape; each PDF is signed on demand (private buckets). */
export function pondReports(pond, folderName) {
  if (pond?.status !== "ready") return [];
  return [...sharedReports(pond), ...pond.reports.map((r) => ({
    id: `water-${r.id}`,
    deleteRef: { source: "water", id: r.id },
    title: `Water body · ${monthLabel(r.month)}`,
    folder: folderName ? `Water body · ${folderName}` : "Water body",
    type: "Water body",
    status: "sent",
    automatic: !!r.automatic,
    period: monthLabel(r.month),
    created: r.generated_at || r.month,
    signPdf: async () => {
      const { data, error } = await supabase.storage.from("water-reports").createSignedUrl(`${r.site_id}/${r.pdf_name}`, 300);
      if (error) throw error;
      return data.signedUrl;
    },
  }))];
}
