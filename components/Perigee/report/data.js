/**
 * The figures for one month's Water Body Report (the owner's design, design/report-waterbody/
 * SPEC.md "Data fields"), from the water_* tables only. Pure: no fetching, no rendering.
 *
 * Rules carried over from the owner's renderer (export/waterreportv2.py):
 *   - an absent figure is absent ("Not available"), never a zero or an invented value;
 *   - a facility with no water on every date reads "Dry" (SPEC automation rule 1);
 *   - the beach width names its crest as provisional unless it was surveyed;
 *   - no client logo; the client is named once, as text, on the cover.
 */
import { crestCaption, widthVerdict, CREST_WORDS } from "@/lib/perigee/beach";
import { hasScene } from "../PondScenes";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthName = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const shortName = (ym) => SHORT[Number(ym.slice(5, 7)) - 1];
const longDate = (d) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
export const addMonth = (ym, k) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + k, 1)).toISOString().slice(0, 7);
const lastDay = (ym) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate();
const ha = (v) => (v == null ? null : Number(v).toFixed(1));

/** Months that have any measurement, oldest first: what a report can be made for. */
export const reportMonths = (measurements) => [...new Set(measurements.map((m) => m.date.slice(0, 7)))].sort();

export function buildWaterReport({ site, folder, pond, month, preparedBy = "DTG Monitoring Engineer" }) {
  const { measurements, rain } = pond;
  const sorted = [...measurements].sort((a, b) => a.date.localeCompare(b.date));
  const months = Array.from({ length: 6 }, (_, i) => addMonth(month, i - 5));
  const prevMonth = addMonth(month, -1);
  const newestIn = (fid, ym) => sorted.filter((m) => m.facility_id === fid && m.date.startsWith(ym) && m.area_ha != null).pop() || null;

  const ponds = pond.facilities.map((f) => {
    const own = sorted.filter((m) => m.facility_id === f.id);
    const cur = newestIn(f.id, month), prev = newestIn(f.id, prevMonth);
    const measured = own.filter((m) => m.area_ha != null && m.date.slice(0, 7) <= month);
    const dry = measured.length > 0 && measured.every((m) => Number(m.area_ha) === 0);
    const widths = own.filter((m) => m.beach_min_m != null && m.date.slice(0, 7) <= month);
    const beach = widths.filter((m) => m.date.startsWith(month)).pop() || null;
    const prevBeach = beach ? widths.filter((m) => m.date < beach.date).pop() || null : null;
    return {
      f, cur, prev, dry, beach, prevBeach,
      delta: cur && prev ? Number(cur.area_ha) - Number(prev.area_ha) : null,
      values: months.map((ym) => newestIn(f.id, ym)),
    };
  });
  // The main facility: the first with a measured, wet area this month (SPEC rule 2).
  const main = ponds.find((p) => p.cur && !p.dry) || ponds[0];
  const ordered = [main, ...ponds.filter((p) => p !== main)];
  const keys = ordered.map((p) => p.f.key);
  const facilities = keys.length > 1 ? `${keys.slice(0, -1).join(", ")} and ${keys.at(-1)}` : keys[0] || "";

  const monthRows = sorted.filter((m) => m.date.startsWith(month));
  const dates = [...new Set(monthRows.map((m) => m.date))];
  const clear = [...new Set(monthRows.filter((m) => m.area_ha != null).map((m) => m.date))];
  const latest = monthRows.filter((m) => m.area_ha != null).pop() || null;
  const automatic = monthRows.some((m) => String(m.quality || "").startsWith("automatic"));
  const rainOf = (ym) => rain.find((r) => r.month === `${ym}-01`) || null;
  const thisRain = rainOf(month);

  const sentence = (() => {
    const parts = [];
    if (main.dry) parts.push(`${main.f.key} was dry`);
    else if (main.cur && main.delta != null) {
      const d = Math.abs(main.delta).toFixed(1);
      parts.push(main.delta < -0.05 ? `the ${main.f.key} pond area decreased by ${d} ha to ${ha(main.cur.area_ha)} ha`
        : main.delta > 0.05 ? `the ${main.f.key} pond area increased by ${d} ha to ${ha(main.cur.area_ha)} ha`
          : `the ${main.f.key} pond area held at ${ha(main.cur.area_ha)} ha`);
    } else if (main.cur) parts.push(`the ${main.f.key} pond measured ${ha(main.cur.area_ha)} ha, with no measurement in ${MONTHS[Number(prevMonth.slice(5, 7)) - 1]} to compare`);
    else parts.push(`no clear Sentinel-2 image measured ${main.f.key}`);
    for (const p of ordered.slice(1)) parts.push(p.dry ? `${p.f.key} remained dry` : p.cur ? `${p.f.key} measured ${ha(p.cur.area_ha)} ha` : `${p.f.key} had no clear image`);
    if (main.beach) parts.push(`the narrowest beach at ${main.f.key} was ${Math.round(main.beach.beach_min_m)} m`);
    return `During the reporting period ${parts.join(", ")}.`;
  })();

  const areaCard = (p, highlight) => ({
    label: `${p.f.key} · Pond area`, highlight,
    value: p.dry ? "Dry" : p.cur ? ha(p.cur.area_ha) : "Not available", unit: p.dry || !p.cur ? "" : "ha",
    note: p.dry ? "No water on any measured date" : !p.cur ? "No clear image this month"
      : [p.delta != null ? `${p.delta < -0.05 ? "Down" : p.delta > 0.05 ? "Up" : "No change"}${Math.abs(p.delta) >= 0.05 ? ` ${Math.abs(p.delta).toFixed(1)} ha` : ""} since ${shortName(prevMonth)}` : "First month measured",
        p.cur.area_uncertainty_ha != null ? `±${ha(p.cur.area_uncertainty_ha)}` : null].filter(Boolean).join(" · "),
  });
  const beachPond = ordered.find((p) => p.beach) || null;
  const kpis = [
    areaCard(main, !main.dry && !!main.cur),
    ...ordered.slice(1, 2).map((p) => areaCard(p, false)),
    beachPond ? {
      label: `${beachPond.f.key} · Narrowest beach`, value: String(Math.round(beachPond.beach.beach_min_m)), unit: "m",
      note: [`±${Math.round(beachPond.beach.beach_uncertainty_m)}`, crestCaption(beachPond.f.crest_source).toLowerCase(),
        widthVerdict(beachPond.beach, beachPond.prevBeach, beachPond.f.smallest_change_m)?.words].filter(Boolean).join(" · "),
    } : null,
    { label: `Rain · ${shortName(month)}`, value: thisRain?.rain_mm != null ? Number(thisRain.rain_mm).toFixed(1) : "Not available", unit: thisRain?.rain_mm != null ? "mm" : "",
      note: thisRain?.days_in_period != null ? `${thisRain.days_with_data} of ${thisRain.days_in_period} days measured` : "Monthly total" },
  ].filter(Boolean).slice(0, 4);

  const grid = ordered.map((p) => ({
    facility: p.f,
    cells: months.map((ym, i) => {
      // The image is of the newest date measured from Sentinel-2, and the cell quotes that
      // date's area: a hand-entered area has no image behind its date.
      const inMonth = sorted.filter((m) => m.facility_id === p.f.id && m.date.startsWith(ym));
      const v = inMonth.filter(hasScene).pop(), typed = p.values[i];
      return v && p.f.outline_geojson
        ? { month: ym, tag: MONTHS[Number(ym.slice(5, 7)) - 1], date: v.date, value: p.dry ? "Dry" : `${ha(v.area_ha)} ha`, current: ym === month }
        : { month: ym, tag: MONTHS[Number(ym.slice(5, 7)) - 1], empty: true, current: ym === month,
          note: v ? `${ha(v.area_ha)} ha · no outline to frame an image` : typed ? `${ha(typed.area_ha)} ha entered by hand · no image` : inMonth.length ? "Too cloudy" : "No image" };
    }),
  }));

  const series = months.map((ym, i) => {
    const row = { month: shortName(ym), rain: rainOf(ym)?.rain_mm != null ? Number(rainOf(ym).rain_mm) : null, current: ym === month };
    for (const p of ordered) row[`p${p.f.id}`] = p.values[i] ? Number(p.values[i].area_ha) : null;
    return row;
  });
  const peaks = ordered.flatMap((p) => p.values.map((v, i) => (v && !p.dry ? { p, v: Number(v.area_ha), ym: months[i] } : null)).filter(Boolean));
  const peak = peaks.sort((a, b) => b.v - a.v)[0] || null;
  const second = ordered[1] || null;

  const crestWords = ordered.filter((p) => p.f.crest_geojson && p.f.crest_source !== "surveyed").map((p) => `${p.f.key}: ${CREST_WORDS[p.f.crest_source] || CREST_WORDS.suggested}`);

  return {
    site: site.name, client: site.client || site.name, facilities, keys, month, monthLabel: monthName(month),
    period: `1 – ${lastDay(month)} ${monthName(month)}`, dataTo: latest ? longDate(latest.date) : "Not available",
    reportType: "Water Body Report", pageTotal: 5 + ordered.length,
    summary: sentence, kpis,
    details: [
      ["Type", "Water body (optical)"],
      ["Method", automatic ? "MNDWI and NDWI agree, automatic" : monthRows.length ? "Entered by hand (before Perigee)" : "Not available"],
      ["Prepared by", preparedBy],
      ["Platform", "Perigee™, part of DTG Focus™"],
    ],
    availability: [
      ["Clear scenes", dates.length ? `${clear.length} of ${dates.length} this month` : "No scene this month"],
      ["Latest image", latest ? longDate(latest.date) : "Not available"],
      ["Satellite", "Sentinel-2 L2A, 10 m"],
      ["Latest image cloud-free", latest?.clear_pct != null ? `${Number(latest.clear_pct).toFixed(0)} % of the pond` : "Not available"],
    ],
    grid, series, ponds: ordered.map((p) => ({ id: p.f.id, key: p.f.key, color: p === main ? "#073C4A" : "#5E8C96", dry: p.dry })),
    trend: [
      ["Peak this period", peak ? `${peak.v.toFixed(1)} ha` : "Not available", peak ? `${peak.p.f.key} · ${monthName(peak.ym)}` : ""],
      ["Current", main.dry ? "Dry" : main.cur ? `${ha(main.cur.area_ha)} ha` : "Not available",
        `${main.f.key}${main.delta != null ? ` · ${main.delta < 0 ? "down" : "up"} ${Math.abs(main.delta).toFixed(1)} ha` : ""}`],
      [second ? `${second.f.key} status` : "Second facility", second ? (second.dry ? "Dry" : second.cur ? `${ha(second.cur.area_ha)} ha` : "No clear image") : "Not applicable", ""],
    ],
    scenes: dates.map((d) => {
      const rows = monthRows.filter((m) => m.date === d);
      const cf = rows.map((m) => m.clear_pct).filter((v) => v != null);
      return { date: d, clear: cf.length ? `${Math.min(...cf).toFixed(0)} %` : "Not available", used: rows.some((m) => m.area_ha != null) };
    }),
    method: [
      ["Water", "Sentinel-2 L2A at 10 m. Water is where MNDWI and NDWI agree, with the scene classification's cloud, cirrus and shadow removed as not-ground. The area is the water's share of the pond outline; a date under 70 % cloud-free is not measured."],
      ["Beach width", `The shortest distance from the water edge to the crest line, across the beach at 24 stations along the crest.${crestWords.length ? ` ${crestWords.join("; ")}.` : ""}${beachPond ? "" : " No crest line is set, so no width is reported."}`],
      ["Rain", `${(rain.find((r) => r.source)?.source) || "No rainfall source"}. Monthly totals; a month with missing station days states how many were measured.`],
      ["Uncertainty", "Beach widths carry a 95 % interval combining edge detection, registration, the crest line and sampling. The automatic area method does not compute an interval, so none is printed rather than an estimated one."],
    ],
    folderName: folder.name,
  };
}
