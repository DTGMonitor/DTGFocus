"use client";
import React from "react";
import { btn, cardStyle } from "./theme";
import { ValueList, Dot } from "./ui";
import PondChart from "./PondChart";
import PondScenes from "./PondScenes";
import { crestCaption, widthVerdict } from "@/lib/perigee/beach";

/**
 * Pond details (Perigee `ponddetails`): reached from the Map's Ponding panel, not a tab.
 * Per facility: latest measured area with its uncertainty, beach, clear share and quality,
 * and the reason when the newest date could not be measured. Then the series, the scenes by
 * month (the owner's 3 × 2 grid from the water body report), the scenes used or refused, and
 * every measurement. Sentinel-2 L2A, optical: cloud stops a reading.
 */
const fmt = (v, d = 1) => (v == null ? null : Number(v).toFixed(d));
const h3 = (t) => ({ margin: "0 0 10px", fontSize: 15, fontWeight: 600, color: t.text });
const th = (t) => ({ textAlign: "left", fontWeight: 400, color: t.sub, fontSize: 12, padding: "6px 10px", borderBottom: `1px solid ${t.border}`, position: "sticky", top: 0, background: t.card });
const td = (t) => ({ padding: "6px 10px", borderBottom: `1px solid ${t.border}`, fontSize: 13 });

export default function PondDetails({ t, pond, views, folderName, onBack }) {
  const card = cardStyle(t);
  if (pond?.status !== "ready" || !views)
    return <div style={{ padding: 24, color: t.sub }}>{pond?.status === "error" ? "Could not load the pond data." : "Loading pond…"}</div>;
  const byFacility = Object.fromEntries(pond.facilities.map((f) => [f.id, f]));
  const rows = [...pond.measurements].reverse();

  return (
    <div style={{ flex: 1, overflow: "auto", padding: 24, display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <button style={btn(t, "text")} onClick={onBack}>‹ Map</button>
        <span style={{ fontSize: 18, fontWeight: 600 }}>Pond details</span>
        <span style={{ color: t.sub, fontSize: 13 }}>{folderName} · Sentinel-2 L2A, optical · area in hectares</span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 16 }}>
        {views.latest.map(({ f, measured, last, count, beach, prevBeach }) => (
          <div key={f.id} style={card} data-testid="pond-facility">
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 600 }}><Dot color={f.color} size={10} />{f.key}</div>
            {measured ? (
              <div style={{ fontSize: 28, fontWeight: 600, margin: "6px 0 2px" }}>
                {fmt(measured.area_ha)} <span style={{ fontSize: 14, fontWeight: 400 }}>ha</span>
                {measured.area_uncertainty_ha != null && <span style={{ fontSize: 13, color: t.sub, fontWeight: 400 }}> ± {fmt(measured.area_uncertainty_ha)}</span>}
              </div>
            ) : <div style={{ color: t.warn, margin: "6px 0" }}>No measured date yet</div>}
            <ValueList t={t} rows={[
              ["Measured", measured?.date],
              ["Narrowest beach", beach ? `${fmt(beach.beach_min_m, 0)} m ± ${fmt(beach.beach_uncertainty_m, 0)} · ${beach.date}` : !f.crest_geojson ? "No crest line yet" : measured && Number(measured.area_ha) === 0 ? `Dry on ${measured.date}: no water to measure to` : "No water reached from the crest"],
              ...(beach ? [["", crestCaption(f.crest_source)], ["Since the last width", widthVerdict(beach, prevBeach, f.smallest_change_m)?.words ?? "First width"]] : []),
              ["Clear over facility", measured?.clear_pct != null ? `${fmt(measured.clear_pct, 0)} %` : null],
              ["Quality", measured?.quality],
              ["Dates on record", count],
              ["Crest", f.crest_note],
            ]} />
            {last && last.area_ha == null && (
              <div style={{ marginTop: 10, background: t.warnBg, color: t.warnText, borderRadius: 8, padding: "8px 10px", fontSize: 12 }}>
                {last.date}: not measured{last.reason ? ` — ${last.reason}` : ""}
              </div>
            )}
          </div>
        ))}
      </div>

      <div style={{ ...card, height: 320, display: "flex", flexDirection: "column" }}>
        <h3 style={h3(t)}>Water area and monthly rainfall</h3>
        <div style={{ flex: 1, minHeight: 0 }}><PondChart t={t} views={views} facilities={pond.facilities} /></div>
        {views.rainSource && <div style={{ fontSize: 11, color: t.sub, marginTop: 6 }}>Rainfall: {views.rainSource}</div>}
      </div>

      <div style={card}>
        <h3 style={h3(t)}>Water extent by month</h3>
        <PondScenes t={t} facilities={pond.facilities} measurements={pond.measurements} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(320px, 1fr) minmax(420px, 1.4fr)", gap: 16, alignItems: "start" }}>
        <div style={card}>
          <h3 style={h3(t)}>Scenes</h3>
          {!pond.scenes.length ? <div style={{ color: t.sub, fontSize: 13 }}>No scene list yet. Perigee records which Sentinel-2 passes were used or refused, and why.</div> : (
            <div style={{ maxHeight: 360, overflow: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr>{["Date", "Used", "Tile cloud", "Clear over facility", "Reason"].map((x) => <th key={x} style={th(t)}>{x}</th>)}</tr></thead>
                <tbody>
                  {pond.scenes.map((s) => (
                    <tr key={s.date}>
                      <td style={td(t)}>{s.date}</td>
                      <td style={{ ...td(t), color: s.used ? t.ok : t.warn }}>{s.used ? "Used" : "Refused"}</td>
                      <td style={td(t)}>{s.tile_cloud_pct != null ? `${fmt(s.tile_cloud_pct, 0)} %` : "–"}</td>
                      <td style={td(t)}>{s.facility_clear_pct != null ? `${fmt(s.facility_clear_pct, 0)} %` : "–"}</td>
                      <td style={{ ...td(t), color: t.sub }}>{s.reason || ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
        <div style={card}>
          <h3 style={h3(t)}>Every measurement</h3>
          <div style={{ maxHeight: 360, overflow: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr>{["Date", "Facility", "Area ha", "±", "Beach m", "Clear", "Quality / reason"].map((x) => <th key={x} style={th(t)}>{x}</th>)}</tr></thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={`${m.facility_id}-${m.date}`}>
                    <td style={td(t)}>{m.date}</td>
                    <td style={td(t)}>{byFacility[m.facility_id]?.key}</td>
                    <td style={{ ...td(t), textAlign: "right" }}>{m.area_ha != null ? fmt(m.area_ha) : <span style={{ color: t.warn }}>not measured</span>}</td>
                    <td style={{ ...td(t), textAlign: "right", color: t.sub }}>{fmt(m.area_uncertainty_ha) ?? "–"}</td>
                    <td style={{ ...td(t), textAlign: "right" }}>{fmt(m.beach_min_m, 0) ?? "–"}</td>
                    <td style={{ ...td(t), textAlign: "right" }}>{m.clear_pct != null ? `${fmt(m.clear_pct, 0)} %` : "–"}</td>
                    <td style={{ ...td(t), color: t.sub }}>{m.area_ha == null && m.reason ? m.reason : m.quality || ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
