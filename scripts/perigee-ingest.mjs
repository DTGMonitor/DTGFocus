// Push one Perigee water body export package into Supabase.
//
//   node scripts/perigee-ingest.mjs --site <clients.id> --dir <package folder> [--month YYYY-MM] [--dry]
//
// The folder holds what perigee/Perigee/HANDOVER.md calls the export package:
//   facilities.geojson   water edges (properties: facility, date, area_ha, ...)
//   series.json          per-facility series + not_measured + rain_mm
//   scenes.json          Sentinel-2 passes used or refused
//   *.pdf + *.json       the monthly report and its history record (optional)
//
// Uses the service-role key from .env.local, so it must run on a trusted machine
// (the Perigee worker host), never in the browser. Re-running is safe: every table
// is upserted on its natural key. Apply the migration in
// .kiro/specs/perigee-water-body/migrations first.
import fs from "fs";
import path from "path";
import { createClient } from "@supabase/supabase-js";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((a, v, i, all) => {
    if (v.startsWith("--")) a.push([v.slice(2), all[i + 1]?.startsWith("--") || all[i + 1] === undefined ? true : all[i + 1]]);
    return a;
  }, [])
);
if (!args.site || !args.dir) {
  console.error("usage: node scripts/perigee-ingest.mjs --site <id> --dir <folder> [--month YYYY-MM] [--dry]");
  process.exit(2);
}
const siteId = Number(args.site);
const dir = path.resolve(args.dir);
const dry = !!args.dry;

function loadEnv() {
  if (!fs.existsSync(".env.local")) return;
  for (const l of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const i = l.indexOf("=");
    if (i < 1 || l.startsWith("#")) continue;
    const k = l.slice(0, i).trim();
    if (!(k in process.env)) process.env[k] = l.slice(i + 1).trim().replace(/^["']|["']$/g, "");
  }
}
loadEnv();
const readJson = (name) => {
  const p = path.join(dir, name);
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : null;
};

/** series.json has one facility per file in the handover example; accept an array too. */
function seriesList(raw) {
  if (!raw) return [];
  return Array.isArray(raw) ? raw : raw.facilities ? raw.facilities : [raw];
}

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});
const must = async (label, q) => {
  const { data, error } = await q;
  if (error) throw new Error(`${label}: ${error.message}`);
  return data;
};

const series = seriesList(readJson("series.json"));
const edges = readJson("facilities.geojson")?.features ?? [];
const scenes = readJson("scenes.json")?.scenes ?? [];
if (!series.length) throw new Error(`no series.json in ${dir}`);

const edgeKey = (f, d) => `${f}|${d}`;
const edgeByFacilityDate = new Map(edges.map((e) => [edgeKey(e.properties.facility, e.properties.date), e.geometry]));

// Plan first, so --dry shows exactly what would be written.
const plan = { facilities: [], measurements: [], scenes: [], rain: [], reports: [] };
series.forEach((s, idx) => {
  plan.facilities.push({ site_id: siteId, key: s.facility, sort_order: idx });
  for (const r of s.series ?? [])
    plan.measurements.push({
      facility: s.facility, date: r.date, area_ha: r.area_ha ?? null,
      area_uncertainty_ha: r.area_uncertainty_ha ?? null, beach_min_m: r.beach_min_m ?? null,
      beach_uncertainty_m: r.beach_uncertainty_m ?? null, clear_pct: r.clear_pct ?? null,
      quality: r.quality ?? null, reason: null,
      edge_geojson: edgeByFacilityDate.get(edgeKey(s.facility, r.date)) ?? null,
    });
  // An unmeasured date is stored with NULL area and its reason, never 0.
  for (const n of s.not_measured ?? [])
    plan.measurements.push({
      facility: s.facility, date: n.date, area_ha: null, area_uncertainty_ha: null, beach_min_m: null,
      beach_uncertainty_m: null, clear_pct: null, quality: null, reason: n.reason ?? "not measured",
      edge_geojson: null,
    });
  if (s.rain_mm && args.month)
    plan.rain.push({
      site_id: siteId, month: `${args.month}-01`, rain_mm: s.rain_mm.month ?? null,
      antecedent_90d_mm: s.rain_mm.antecedent_90d ?? null, model: s.rain_mm.model ?? null,
    });
});
for (const sc of scenes)
  plan.scenes.push({
    site_id: siteId, date: sc.date, used: !!sc.used, tile_cloud_pct: sc.tile_cloud_pct ?? null,
    facility_clear_pct: sc.facility_clear_pct ?? null, reason: sc.reason ?? null,
  });
// Perigee's rain is per site; keep one row per month even when several series repeat it.
plan.rain = [...new Map(plan.rain.map((r) => [r.month, r])).values()];

const pdfs = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".pdf"));
for (const pdf of pdfs) {
  const hist = readJson(pdf.replace(/\.pdf$/i, ".json")) ?? {};
  const month = hist.month ?? args.month;
  if (!month) { console.warn(`skip ${pdf}: no month (history .json or --month)`); continue; }
  plan.reports.push({
    pdf, row: {
      site_id: siteId, month: `${month}-01`, pdf_name: pdf, template: hist.template ?? null,
      generated_at: hist.generated_at ?? null, automatic: hist.automatic ?? null,
      method_version: hist.method_version ?? null, git_commit: hist.git_commit ?? null,
      facilities: hist.facilities ?? null, scenes_used: hist.scenes_used ?? null,
      scenes_total: hist.scenes_total ?? null,
    },
  });
}

console.log(`site ${siteId}: ${plan.facilities.length} facilities, ${plan.measurements.length} dates, `
  + `${plan.scenes.length} scenes, ${plan.rain.length} rain months, ${plan.reports.length} reports${dry ? " (dry run)" : ""}`);
if (dry) process.exit(0);

const fac = await must("facilities", sb.from("water_facilities")
  .upsert(plan.facilities, { onConflict: "site_id,key" }).select("id,key"));
const idByKey = new Map(fac.map((f) => [f.key, f.id]));

const rows = plan.measurements.map(({ facility, ...m }) => ({ facility_id: idByKey.get(facility), ...m }));
for (let i = 0; i < rows.length; i += 500)
  await must("measurements", sb.from("water_measurements").upsert(rows.slice(i, i + 500), { onConflict: "facility_id,date" }));
if (plan.scenes.length) await must("scenes", sb.from("water_scenes").upsert(plan.scenes, { onConflict: "site_id,date" }));
if (plan.rain.length) await must("rain", sb.from("water_rain").upsert(plan.rain, { onConflict: "site_id,month" }));

for (const { pdf, row } of plan.reports) {
  await must("pdf upload", sb.storage.from("water-reports")
    .upload(`${siteId}/${pdf}`, fs.readFileSync(path.join(dir, pdf)), { contentType: "application/pdf", upsert: true }));
  await must("report row", sb.from("water_reports").upsert(row, { onConflict: "site_id,month" }));
}
console.log("done");
