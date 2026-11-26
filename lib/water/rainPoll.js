/**
 * Monthly rainfall for the water body monitor, from Meteostat daily precipitation.
 *
 * Replaces the hand-typed "Rainfall (mm)" on the admin upload form. For every site that has
 * a water facility, totals each month's daily precipitation at the site's coordinates and
 * upserts `water_rain`. Rules (Perigee: never invent values):
 *   - a day Meteostat has no value for is missing, never 0;
 *   - a month with no data days is NULL; a partial month keeps its day count;
 *   - the 90-day antecedent total is stored only when all 90 days have data.
 */

const DAY = 86400000;
const iso = (d) => d.toISOString().slice(0, 10);
const monthStart = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
const addMonths = (d, n) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
const round1 = (v) => Math.round(v * 10) / 10;

/** Today's date at the site (its calendar, not UTC's), as a UTC-midnight Date. */
function siteToday(timeZone) {
  let s;
  try { s = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }
  catch { s = iso(new Date()); }
  return new Date(`${s}T00:00:00Z`);
}

async function meteostatDaily(lat, lon, start, end) {
  const days = new Map();
  const stations = new Set();
  // Meteostat limits one daily request's span, so ask a year at a time.
  for (let from = start; from <= end; from = new Date(from.getTime() + 365 * DAY)) {
    const to = new Date(Math.min(end.getTime(), from.getTime() + 364 * DAY));
    const r = await fetch(
      `https://meteostat.p.rapidapi.com/point/daily?lat=${lat}&lon=${lon}&start=${iso(from)}&end=${iso(to)}&units=metric`,
      { headers: { "X-RapidAPI-Key": process.env.METEOSTAT_API_KEY, "X-RapidAPI-Host": process.env.METEOSTAT_HOST }, cache: "no-store" },
    );
    if (!r.ok) throw new Error(`Meteostat ${r.status}`);
    const j = await r.json();
    for (const s of j.meta?.stations || []) stations.add(s);
    for (const d of j.data || []) days.set(String(d.date).slice(0, 10), d.prcp == null ? null : Number(d.prcp));
  }
  return { days, stations: [...stations] };
}

/** The rows for one site: one per month from `first` to the site's current month. */
export function monthlyRows(siteId, days, stations, first, today) {
  const source = `Meteostat daily${stations.length ? ` (station ${stations.join(", ")})` : ""}`;
  const sumRange = (from, to) => {
    let sum = 0, n = 0, total = 0;
    for (let t = from.getTime(); t <= to.getTime(); t += DAY) {
      total++;
      const v = days.get(iso(new Date(t)));
      if (v != null) { sum += v; n++; }
    }
    return { sum, n, total };
  };
  const rows = [];
  for (let m = first; m <= today; m = addMonths(m, 1)) {
    const monthEnd = new Date(Math.min(addMonths(m, 1).getTime() - DAY, today.getTime()));
    const month = sumRange(m, monthEnd);
    const ante = sumRange(new Date(monthEnd.getTime() - 89 * DAY), monthEnd);
    rows.push({
      site_id: siteId,
      month: iso(m),
      rain_mm: month.n ? round1(month.sum) : null,
      days_with_data: month.n,
      days_in_period: month.total,
      antecedent_90d_mm: ante.n === 90 ? round1(ante.sum) : null,
      model: "meteostat",
      source,
      updated_at: new Date().toISOString(),
    });
  }
  return rows;
}

/**
 * @param supabase service-role client
 * @param opts { months: how many months back to refresh (default 2: this and last),
 *               siteId?: one site only, replaceLegacy?: overwrite hand-entered rows }
 */
export async function runRainPoll(supabase, { months = 2, siteId = null, replaceLegacy = false } = {}) {
  if (!process.env.METEOSTAT_API_KEY || !process.env.METEOSTAT_HOST) throw new Error("METEOSTAT_API_KEY / METEOSTAT_HOST are not set");

  const { data: facilities, error: fe } = await supabase.from("water_facilities").select("site_id");
  if (fe) throw new Error(`water_facilities: ${fe.message}`);
  let siteIds = [...new Set((facilities || []).map((f) => f.site_id))];
  if (siteId != null) siteIds = siteIds.filter((id) => id === siteId);
  if (!siteIds.length) return { sites: [] };

  const { data: sites, error: se } = await supabase.from("clients").select("id, site_name, latitude, longitude, timezone").in("id", siteIds);
  if (se) throw new Error(`clients: ${se.message}`);

  const results = [];
  for (const s of sites) {
    try {
      if (s.latitude == null || s.longitude == null) throw new Error("site has no coordinates in clients");
      const today = siteToday(s.timezone || "UTC");
      const first = addMonths(monthStart(today), -(months - 1));
      const { days, stations } = await meteostatDaily(s.latitude, s.longitude, new Date(first.getTime() - 89 * DAY), today);
      let rows = monthlyRows(s.id, days, stations, first, today);

      let keptLegacy = 0;
      if (!replaceLegacy) {
        const { data: legacy } = await supabase.from("water_rain").select("month").eq("site_id", s.id).eq("model", "legacy");
        const keep = new Set((legacy || []).map((r) => r.month));
        keptLegacy = rows.filter((r) => keep.has(r.month)).length;
        rows = rows.filter((r) => !keep.has(r.month));
      }
      if (rows.length) {
        const { error } = await supabase.from("water_rain").upsert(rows, { onConflict: "site_id,month" });
        if (error) throw new Error(`water_rain: ${error.message}`);
      }
      results.push({ site: s.site_name, ok: true, months: rows.length, keptLegacy, stations });
    } catch (e) {
      results.push({ site: s.site_name, ok: false, error: e.message });
    }
  }
  return { sites: results };
}
