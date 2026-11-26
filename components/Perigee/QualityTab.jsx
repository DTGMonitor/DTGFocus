"use client";
import React from "react";
import { FiAlertCircle, FiCheckCircle, FiInfo, FiChevronRight, FiArrowUpRight } from "react-icons/fi";
import { btn, cardStyle } from "./theme";
import { ValueList, Dot } from "./ui";
import Map, { Source, Layer } from "react-map-gl/maplibre";
import { basemapStyle } from "./basemaps";

/** The folder's backdrop with its published layer over it: coloured = measured, clear = not. */
function CoverageMap({ t, url, bounds }) {
  const style = React.useMemo(() => basemapStyle("s2cloudless", t.map, t.dark), [t.map, t.dark]);
  const [[w, s], [e, n]] = bounds;
  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <Map mapStyle={style} interactive={false} attributionControl={false} maplibreLogo={false} initialViewState={{ bounds, fitBoundsOptions: { padding: 8 } }}>
        <Source id="coverage" type="image" url={url} coordinates={[[w, n], [e, n], [e, s], [w, s]]}>
          <Layer id="coverage-raster" type="raster" paint={{ "raster-resampling": "nearest" }} />
        </Source>
      </Map>
    </div>
  );
}

/**
 * Quality tab (spec v9 section 3, mockup 3_quality/Q_final): status card (grade, grade bar,
 * updated / span / satellite) · coverage ring · coverage map, then Improve quality +
 * Provenance (left) and All checks + Site history (right). Every grade carries its reasons;
 * a low grade is never hidden (Perigee rule 2).
 */
const show = (v) => (v == null || v === "" ? "–" : v);
export const GRADES = [
  ["optimal", "Optimal"], ["acceptable", "Acceptable"], ["suboptimal", "Sub-optimal"], ["critical", "Critical"],
];
export function gradeColor(t, g) {
  const k = String(g || "").toLowerCase().replace(/[^a-z]/g, "");
  return { optimal: t.ok, acceptable: t.dark ? "#B5B33A" : "#8A8A16", suboptimal: t.warn, critical: t.err }[k] || t.sub;
}

function StateIcon({ t, status, size = 18 }) {
  const c = gradeColor(t, status);
  const Icon = /optimal|acceptable/i.test(status) && !/sub/i.test(status) ? FiCheckCircle : status ? FiAlertCircle : FiInfo;
  return <Icon size={size} color={c} style={{ flexShrink: 0 }} />;
}

function Ring({ t, pct }) {
  const r = 50, c = 2 * Math.PI * r;
  return (
    <svg width={124} height={124} viewBox="0 0 124 124" role="img" aria-label={pct == null ? "Coverage unknown" : `Coverage ${pct}%`}>
      <circle cx={62} cy={62} r={r} fill="none" stroke={t.border2} strokeWidth={9} />
      {pct != null && <circle cx={62} cy={62} r={r} fill="none" stroke="#3FB8C8" strokeWidth={9}
        strokeDasharray={`${(pct / 100) * c} ${c}`} transform="rotate(-90 62 62)" strokeLinecap="round" />}
      <text x={62} y={64} textAnchor="middle" fontSize={22} fontWeight={600} fill={t.text}>{pct == null ? "[n]" : `${pct} %`}</text>
      <text x={62} y={82} textAnchor="middle" fontSize={11} fill={t.sub}>measured</text>
    </svg>
  );
}

const h3 = (t) => ({ margin: "0 0 10px", fontSize: 15, fontWeight: 600, color: t.text });
const Count = ({ t, n }) => <span style={{ color: t.sub, fontWeight: 400 }}> · {n}</span>;

export default function QualityTab({ t, data, onOpenMap }) {
  const q = data.quality;
  const card = cardStyle(t);
  const counts = q?.counts || {};
  const total = GRADES.reduce((s, [k]) => s + (Number(counts[k]) || 0), 0);
  return (
    <div style={{ flex: 1, overflow: "auto", padding: 24, display: "grid", gridTemplateColumns: "minmax(380px, 520px) 1fr", gap: 16, alignContent: "start" }}>
      {/* Left column */}
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div data-testid="quality-status" style={{ ...card, borderColor: q?.grade ? gradeColor(t, q.grade) : t.border, boxShadow: q?.grade ? `0 0 0 3px ${t.warnBg}` : "none" }}>
          <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
            <StateIcon t={t} status={q?.grade} size={40} />
            <div>
              <div style={{ fontSize: 12, color: t.sub }}>{q?.folderName ? `${q.folderName} · ` : ""}InSAR data quality</div>
              <div style={{ fontSize: 26, fontWeight: 600, color: gradeColor(t, q?.grade) }}>{q?.grade || "Not graded yet"}</div>
            </div>
          </div>
          <p style={{ fontSize: 14, margin: "12px 0", lineHeight: 1.5 }}>{q?.summary || "No checks have run for this folder."}</p>
          <div style={{ display: "flex", height: 10, borderRadius: 5, overflow: "hidden", background: t.raised, gap: 2 }}>
            {total > 0 && GRADES.map(([k]) => counts[k] > 0 && <span key={k} style={{ flex: counts[k], background: gradeColor(t, k) }} />)}
          </div>
          <div style={{ display: "flex", gap: 14, fontSize: 12, margin: "8px 0 14px", flexWrap: "wrap" }}>
            {GRADES.map(([k, l]) => (
              <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                <Dot color={gradeColor(t, k)} size={9} />{l} <b>{show(counts[k])}</b>
              </span>
            ))}
          </div>
          <ValueList t={t} rows={[["Updated", q?.updated], ["Data span", q?.span], ["Satellite", q?.satellite]]} />
        </div>

        <div style={card}>
          <h3 style={h3(t)}>Improve quality<Count t={t} n={q?.actions?.length ?? 0} /></h3>
          {!q?.actions?.length && <div style={{ color: t.sub, fontSize: 13 }}>Nothing to improve yet.</div>}
          {q?.actions?.map((a) => (
            <div key={a.id} style={{ display: "flex", gap: 12, alignItems: "center", padding: "12px 0", borderTop: `1px solid ${t.border}`, fontSize: 13 }}>
              <FiAlertCircle size={18} color={t.warn} style={{ flexShrink: 0 }} />
              <span style={{ flex: 1 }}><b style={{ fontWeight: 600 }}>{a.title}</b><br /><span style={{ color: t.sub, fontSize: 12 }}>{a.reason}</span></span>
              <button style={{ ...btn(t), color: t.accent }}>{a.button}</button>
            </div>
          ))}
        </div>

        <div style={card}>
          <h3 style={h3(t)}>Provenance</h3>
          <ValueList t={t} rows={[
            ["Method", q?.provenance?.method], ["Code", q?.provenance?.codeVersion], ["Mode", q?.provenance?.mode],
            ["Reference", q?.provenance?.reference], ["Filed under", q?.provenance?.filedUnder],
          ]} />
        </div>
      </div>

      {/* Right column */}
      <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <div style={{ ...card, display: "flex", alignItems: "center", gap: 20 }}>
            <Ring t={t} pct={q?.coverage ?? null} />
            <div style={{ fontSize: 12, color: t.sub, lineHeight: 1.5 }}>
              <div style={{ fontSize: 15, fontWeight: 600, color: t.text, marginBottom: 4 }}>Coverage</div>
              {q?.coverageNote || "Share of the area with a reading."}
              {q?.coverageGrade && <div style={{ marginTop: 8, color: t.text, display: "flex", alignItems: "center", gap: 6 }}><Dot color={gradeColor(t, q.coverageGrade)} />{q.coverageGrade}</div>}
            </div>
          </div>
          <div style={card}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <span style={{ fontSize: 15, fontWeight: 600 }}>Coverage map</span>
              <button style={{ ...btn(t, "text"), height: 20, fontSize: 12 }} onClick={onOpenMap}>Open on map <FiArrowUpRight size={12} /></button>
            </div>
            <div style={{ height: 120, background: t.map, borderRadius: 10, display: "grid", placeItems: "center", color: t.sub, fontSize: 12, position: "relative", overflow: "hidden" }}>
              {data.layers?.velocity?.url && data.bounds ? <CoverageMap t={t} url={data.layers.velocity.url} bounds={data.bounds} /> : "No layer yet"}
            </div>
            {data.layers?.velocity?.url && (
              <div style={{ display: "flex", gap: 12, fontSize: 11, color: t.sub, marginTop: 6 }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><Dot color={t.accentFill} />Measured (coloured)</span>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><Dot color={t.border2} />Not measured (clear)</span>
              </div>
            )}
          </div>
        </div>

        <div style={card}>
          <h3 style={h3(t)}>All checks<Count t={t} n={q?.checks?.length ?? 0} /></h3>
          {!q?.checks?.length && <div style={{ color: t.sub, fontSize: 13 }}>No checks have run.</div>}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", columnGap: 28 }}>
            {q?.checks?.map((c) => (
              <div key={c.name} style={{ display: "flex", gap: 10, alignItems: "center", padding: "8px 0", borderTop: `1px solid ${t.border}`, fontSize: 13 }}>
                <StateIcon t={t} status={c.status} />
                <span style={{ flex: 1 }}>{c.name}<br /><span style={{ color: t.sub, fontSize: 11 }}>{c.reason}</span></span>
                <span style={{ color: gradeColor(t, c.status), fontSize: 12 }}>{c.status}</span>
                <FiChevronRight size={14} color={t.faint} />
              </div>
            ))}
          </div>
        </div>

        <div style={card}>
          <h3 style={h3(t)}>Site history</h3>
          {!q?.history?.length ? <div style={{ color: t.sub, fontSize: 13 }}>No history yet.</div> : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead><tr>{["When", "What", "Who / why"].map((x) => <th key={x} style={{ textAlign: "left", fontWeight: 400, color: t.sub, fontSize: 12, padding: "6px 10px", borderBottom: `1px solid ${t.border}` }}>{x}</th>)}</tr></thead>
              <tbody>
                {q.history.map((e, i) => (
                  <tr key={i}>
                    <td style={{ padding: "7px 10px", borderBottom: `1px solid ${t.border}`, whiteSpace: "nowrap" }}>{e.when}</td>
                    <td style={{ padding: "7px 10px", borderBottom: `1px solid ${t.border}` }}>{e.what}</td>
                    <td style={{ padding: "7px 10px", borderBottom: `1px solid ${t.border}`, color: t.sub }}>{e.who}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
