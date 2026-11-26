/**
 * Water body images (True Color / False Color / MNDWI) in `water_images` (migration
 * perigee-water-body/004). The files stay in the private 'Insar' bucket; rows point at them.
 * Used by the admin upload form, the water body report generator and Perigee.
 */
export const WATER_BUCKET = "Insar";
export const KIND_BY_SUBCATEGORY = { "True Color": "true_color", "False Color": "false_color", MNDWI: "mndwi" };
export const KIND_LABEL = { true_color: "True colour", false_color: "False colour", mndwi: "MNDWI" };
const LEGACY_KEYS = { tsf7: "TSF 7", tsf8: "TSF 8" };

/**
 * Rows for the Monthly InSAR Water Body Report template, in the shape it was written for
 * (one per MNDWI image: date, tsf7/tsf8 in km², rainfall in mm, signed image URL), built
 * from water_images + water_measurements + water_rain instead of client_images.
 * A missing area or rainfall stays null; it is never filled in.
 */
export async function waterReportRows(supabase, siteId, startDate, endDate) {
  const [img, fac, rain] = await Promise.all([
    supabase.from("water_images").select("date, path, bucket").eq("site_id", siteId).eq("kind", "mndwi")
      .gte("date", startDate).lte("date", endDate).order("date"),
    supabase.from("water_facilities").select("id, key").eq("site_id", siteId).in("key", Object.values(LEGACY_KEYS)),
    supabase.from("water_rain").select("month, rain_mm").eq("site_id", siteId),
  ]);
  const err = img.error || fac.error || rain.error;
  if (err) throw err;
  const ids = (fac.data || []).map((f) => f.id);
  const meas = ids.length
    ? await supabase.from("water_measurements").select("facility_id, date, area_ha").in("facility_id", ids).gte("date", startDate).lte("date", endDate)
    : { data: [] };
  if (meas.error) throw meas.error;

  const keyOf = Object.fromEntries((fac.data || []).map((f) => [f.id, f.key]));
  const km2 = (date, key) => {
    const m = (meas.data || []).find((x) => x.date === date && keyOf[x.facility_id] === key);
    return m?.area_ha == null ? null : Number(m.area_ha) / 100;
  };
  const rainFor = (date) => {
    const r = (rain.data || []).find((x) => x.month === `${date.slice(0, 7)}-01`);
    return r?.rain_mm == null ? null : Number(r.rain_mm);
  };

  return Promise.all((img.data || []).map(async (i) => {
    const { data } = await supabase.storage.from(i.bucket || WATER_BUCKET).createSignedUrl(i.path, 3600);
    return {
      type: "insar", category: "waterbody", subcategory: "MNDWI", client_id: Number(siteId),
      date: i.date, image_url: i.path, fullImageUrl: data?.signedUrl || null,
      tsf7: km2(i.date, LEGACY_KEYS.tsf7), tsf8: km2(i.date, LEGACY_KEYS.tsf8), rainfall: rainFor(i.date),
    };
  }));
}

/** Existing water_images rows for these storage paths, keyed by path (client_images-like shape). */
export async function existingWaterImages(supabase, siteId, paths) {
  if (!paths.length) return {};
  const { data, error } = await supabase.from("water_images")
    .select("id, path, kind, date, uploaded_at, uploaded_by").eq("site_id", siteId).in("path", paths);
  if (error) throw error;
  return Object.fromEntries((data || []).map((r) => [r.path, {
    id: r.id, image_url: r.path, date: r.date, uploaded_at: r.uploaded_at, uploadedby: r.uploaded_by, table: "water_images",
  }]));
}

/**
 * Record one uploaded image (the file is already in storage at `path`). For an MNDWI image,
 * the TSF 7 / TSF 8 areas typed on the form (km²) become water_measurements (ha); an empty
 * field writes nothing rather than 0.
 */
export async function saveWaterImage(supabase, { siteId, path, metadata }) {
  const kind = KIND_BY_SUBCATEGORY[metadata.subcategory];
  if (!kind) throw new Error(`Not a water body image: ${metadata.subcategory}`);
  if (!metadata.date) throw new Error("The image needs a date (file name must start with YYYY-MM).");

  const { error } = await supabase.from("water_images").upsert({
    site_id: Number(siteId), date: metadata.date, kind, bucket: WATER_BUCKET, path,
    size: metadata.size || null, uploaded_by: metadata.uploadedby || null, uploaded_at: new Date().toISOString(),
  }, { onConflict: "site_id,date,kind" });
  if (error) throw error;

  if (kind !== "mndwi") return;
  const areas = Object.entries(LEGACY_KEYS)
    .map(([field, key], i) => ({ key, sort_order: i, km2: metadata[field] === "" || metadata[field] == null ? null : Number(metadata[field]) }))
    .filter((a) => a.km2 != null && !Number.isNaN(a.km2));
  if (!areas.length) return;

  const { error: fe } = await supabase.from("water_facilities")
    .upsert(areas.map((a) => ({ site_id: Number(siteId), key: a.key, sort_order: a.sort_order })), { onConflict: "site_id,key", ignoreDuplicates: true });
  if (fe) throw fe;
  const { data: facilities, error: ge } = await supabase.from("water_facilities")
    .select("id, key").eq("site_id", siteId).in("key", areas.map((a) => a.key));
  if (ge) throw ge;

  const rows = areas.map((a) => ({
    facility_id: facilities.find((f) => f.key === a.key)?.id,
    date: metadata.date,
    area_ha: Math.round(a.km2 * 100 * 100) / 100,
    quality: "manual upload (MNDWI)",
  })).filter((r) => r.facility_id);
  const { error: me } = await supabase.from("water_measurements").upsert(rows, { onConflict: "facility_id,date" });
  if (me) throw me;
}
