"use client";
import React from "react";
import { ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, ReferenceLine, LabelList } from "recharts";

/**
 * The monthly Water Body Report in the owner's approved design (design/report-waterbody/
 * SPEC.md, export/waterreportv2.py): 1920 × 1080 sheets in a fixed order - cover, executive
 * summary, water extent by month (one per facility), water area and rainfall, data and
 * method, closing. Every figure comes from `buildWaterReport`; `images[facilityId][month]`
 * are the composed scene crops. Positions, colours and type follow the SPEC.
 */
const W = 1920, H = 1080, M = 110;
const DEEP = "#073C4A", TEAL = "#115D58", GREEN = "#63B75D", MINT = "#8FD3B0", INK = "#0B1A22", BODY = "#33454C",
  MUTED = "#5E6E73", FAINT = "#8A979C", RULE = "#E3E8EA", FOOT = "#DDE4E6", PANEL = "#F4F6F7", WARN = "#8A6514", RAIN = "#DCEBEA", AMBER = "#E0A526";
const SERIF = "Georgia, Gelasio, 'Times New Roman', serif";
const SANS = "'Segoe UI', Selawik, Arial, sans-serif";
const abs = (x, y, extra = {}) => ({ position: "absolute", left: x, top: y, ...extra });
const caps = (size, color, spacing = "0.18em") => ({ fontFamily: SANS, fontSize: size, fontWeight: 700, letterSpacing: spacing, textTransform: "uppercase", color });

function Sheet({ children, dark }) {
  return <section className="wb-sheet" style={{ position: "relative", width: W, height: H, overflow: "hidden", background: dark ? DEEP : "#FFFFFF", fontFamily: SANS, color: INK }}>{children}</section>;
}

function Tagline({ dark }) {
  return <span style={{ fontSize: 15, color: dark ? "#AEC0C7" : FAINT }}>Integrated Data. <span style={{ color: GREEN }}>Informed Decisions.</span></span>;
}

/** The white-page frame (SPEC "Page frame"): header bar, running head, title block, footer. */
function Frame({ d, n, label, title, subtitle, children }) {
  return (
    <Sheet>
      <div style={abs(0, 0, { width: W, height: 8, background: DEEP })} />
      <div style={abs(0, 14, { width: W, height: 2, background: GREEN })} />
      <div style={abs(M, 44, { fontSize: 15, color: FAINT })}>{d.site} {d.facilities} · {d.reportType} · {d.monthLabel}</div>
      <div style={abs(W - M - 400, 44, { width: 400, textAlign: "right", ...caps(13, FAINT) })}>Private and confidential</div>
      <div style={abs(M, 86, { width: W - 2 * M, height: 1, background: RULE })} />
      <div style={abs(M, 112, caps(15, TEAL))}>{label}</div>
      <div style={abs(M, 138, { fontFamily: SERIF, fontSize: 50, color: INK, whiteSpace: "nowrap" })}>{title}</div>
      {subtitle && <div style={abs(M, 206, { fontSize: 21, color: MUTED })}>{subtitle}</div>}
      <div style={abs(M, 270, { width: W - 2 * M, height: 2, background: `linear-gradient(90deg, ${DEEP}, ${TEAL} 45%, ${GREEN})` })} />
      <div style={abs(M, 300, { width: W - 2 * M, height: 670 })}>{children}</div>
      <div style={abs(M, 992, { width: W - 2 * M, height: 1, background: FOOT })} />
      <img src="/perigee/report/logo_d.png" alt="DTG" style={abs(M, 1018, { height: 30 })} />
      <div style={abs(205, 1018, { width: 1, height: 32, background: FOOT })} />
      <div style={abs(230, 1025)}><Tagline /></div>
      <div style={abs(W - 230 - 700, 1025, { width: 700, textAlign: "right", fontSize: 15, color: FAINT })}>Perigee™, part of DTG Focus™ · {d.period}</div>
      <div style={abs(1720, 1018, { width: 1, height: 32, background: FOOT })} />
      <div style={abs(1740, 1016, { width: 70, textAlign: "right" })}>
        <span style={{ fontFamily: SERIF, fontSize: 24, color: INK }}>{n}</span><span style={{ fontSize: 15, color: FAINT }}> / {d.pageTotal}</span>
      </div>
    </Sheet>
  );
}

function Cover({ d }) {
  return (
    <Sheet dark>
      <img src="/perigee/report/logo_w.png" alt="DTG" style={abs(M, 64, { height: 52 })} />
      <div style={abs(250, 66, { width: 1, height: 52, background: "rgba(255,255,255,0.3)" })} />
      <img src="/perigee/report/focus_w.png" alt="DTG Focus" style={abs(280, 76, { height: 32 })} />
      <div style={abs(W - M - 400, 86, { width: 400, textAlign: "right", ...caps(15, "#AEC0C7") })}>Private and confidential</div>
      <div style={abs(M, 140, { width: W - 2 * M, height: 1, background: "rgba(255,255,255,0.25)" })} />
      <div style={abs(M, 139, { width: 90, height: 3, background: GREEN })} />
      <img src="/perigee/report/sk_w.png" alt="" style={abs(820, 300, { width: 1060 })} />
      <div style={abs(1580, 950, { fontSize: 12, fontStyle: "italic", color: "#8FA3AA" })}>Conceptual illustration, not to scale</div>
      <div style={abs(M, 290, caps(15, MINT))}>{d.site} {d.facilities}</div>
      <div style={abs(M, 328, { width: 760, fontFamily: SERIF, fontSize: 96, lineHeight: 1.05, color: "#FFFFFF" })}>Water Body<br />Report</div>
      <div style={abs(M, 560, { fontFamily: SERIF, fontSize: 36, color: MINT })}>{d.monthLabel}</div>
      <div style={abs(M, 690, { width: 620, height: 2, background: `linear-gradient(90deg, #FFFFFF, #CFEBCB 45%, ${GREEN})` })} />
      <div style={abs(M, 730, { display: "flex", gap: 70 })}>
        {[["Reporting period", d.period], ["Data to", d.dataTo], ["Prepared for", d.client]].map(([k, v]) => (
          <div key={k}><div style={caps(13, MINT)}>{k}</div><div style={{ fontSize: 22, color: "#FFFFFF", marginTop: 8 }}>{v}</div></div>
        ))}
      </div>
      <div style={abs(M, 992, { width: W - 2 * M, height: 1, background: "rgba(255,255,255,0.3)" })} />
      <div style={abs(M, 1025)}><Tagline dark /></div>
      <div style={abs(W - M - 500, 1025, { width: 500, textAlign: "right", fontSize: 15, color: "#AEC0C7" })}>Perigee™, part of DTG Focus™</div>
    </Sheet>
  );
}

function Rows({ title, rows, x, width }) {
  return (
    <div style={abs(x, 400, { width })}>
      <div style={{ ...caps(13, TEAL), marginBottom: 10 }}>{title}</div>
      {rows.map(([k, v]) => (
        <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 24, padding: "13px 0", borderTop: `1px solid ${RULE}`, fontSize: 19 }}>
          <span style={{ color: MUTED }}>{k}</span><span style={{ color: /Sub-optimal|Too cloudy/.test(v) ? WARN : INK, textAlign: "right" }}>{v}</span>
        </div>
      ))}
    </div>
  );
}

function Summary({ d }) {
  return (
    <Frame d={d} n={2} label="Summary" title="Executive summary" subtitle={`${d.facilities} · ${d.period}`}>
      <div style={{ fontSize: 26, lineHeight: 1.55, color: INK, width: W - 2 * M }}>{d.summary}</div>
      <div style={abs(0, 110, { display: "flex", gap: 24, width: W - 2 * M })}>
        {d.kpis.map((k) => (
          <div key={k.label} style={{ flex: 1, height: 250, borderRadius: 16, padding: "28px 30px", boxSizing: "border-box", background: k.highlight ? DEEP : PANEL }}>
            <div style={caps(13, k.highlight ? MINT : TEAL, "0.14em")}>{k.label}</div>
            <div style={{ marginTop: 22 }}>
              <span style={{ fontFamily: SERIF, fontSize: /Not available/.test(k.value) ? 34 : 64, color: k.highlight ? "#FFFFFF" : DEEP }}>{k.value}</span>
              {k.unit && <span style={{ fontSize: 24, marginLeft: 8, color: k.highlight ? "#FFFFFF" : DEEP }}>{k.unit}</span>}
            </div>
            <div style={{ fontSize: 17, marginTop: 14, color: k.highlight ? "#CFE3E0" : MUTED }}>{k.note}</div>
          </div>
        ))}
      </div>
      <Rows title="Report details" rows={d.details} x={0} width={800} />
      <Rows title="Data availability" rows={d.availability} x={900} width={800} />
    </Frame>
  );
}

function Extent({ d, g, n, images }) {
  const cols = [0, 575, 1150], rows = [0, 340];
  return (
    <Frame d={d} n={n} label="Spatial" title={`Water extent by month · ${g.facility.key}`} subtitle="Sentinel-2 true colour · measured water as a fill with its edge · pond outline dashed">
      {g.cells.map((c, i) => {
        const x = cols[i % 3], y = rows[Math.floor(i / 3)], img = !c.empty && images?.[g.facility.id]?.[c.month];
        return (
          <div key={c.month} style={abs(x, y, { width: 545 })}>
            <div style={{ position: "relative", width: 545, height: 278, borderRadius: 12, overflow: "hidden", background: PANEL }}>
              {img ? <img src={img} alt="" style={{ width: 545, height: 278, display: "block" }} />
                : <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17, color: MUTED }}>{c.empty ? c.note : "Image not available"}</div>}
              <div style={abs(14, 14, { width: 160, textAlign: "center", padding: "5px 0", borderRadius: 6, background: DEEP, color: "#FFFFFF", ...caps(14, "#FFFFFF", "0.08em") })}>{c.tag}</div>
            </div>
            {!c.empty && (
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginTop: 10 }}>
                <span style={{ fontSize: 17, color: MUTED }}>Sentinel-2 · {Number(c.date.slice(8, 10))} {c.tag}</span>
                <span style={{ fontFamily: SERIF, fontSize: 22, color: c.current ? TEAL : INK }}>{c.value}</span>
              </div>
            )}
          </div>
        );
      })}
    </Frame>
  );
}

function Trend({ d, n }) {
  return (
    <Frame d={d} n={n} label="Trend" title="Water area and rainfall" subtitle="Area per month (its newest clear image) · monthly rainfall">
      <div style={{ display: "flex", gap: 28, fontSize: 17, color: MUTED }}>
        {d.ponds.map((p) => (
          <span key={p.id} style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <span style={{ width: 28, height: 0, borderTop: `3px ${p.dry ? "dashed" : "solid"} ${p.dry ? AMBER : p.color}` }} />{p.key}{p.dry ? " (dry)" : ""}
          </span>
        ))}
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><span style={{ width: 16, height: 16, background: RAIN }} />Rainfall, mm</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}><span style={{ width: 12, height: 12, borderRadius: 12, background: GREEN }} />{d.monthLabel}</span>
      </div>
      <div style={abs(40, 35)}>
        <ComposedChart width={1620} height={500} data={d.series} margin={{ top: 30, right: 20, bottom: 10, left: 10 }}>
          <CartesianGrid stroke={RULE} vertical={false} />
          <XAxis dataKey="month" stroke={MUTED} fontSize={17} tickLine={false} axisLine={false} />
          <YAxis yAxisId="l" stroke={MUTED} fontSize={15} tickLine={false} axisLine={false} label={{ value: "ha", angle: -90, position: "insideLeft", fill: MUTED, fontSize: 15 }} />
          <YAxis yAxisId="r" orientation="right" stroke={MUTED} fontSize={15} tickLine={false} axisLine={false} label={{ value: "mm", angle: 90, position: "insideRight", fill: MUTED, fontSize: 15 }} />
          <Bar yAxisId="r" dataKey="rain" fill={RAIN} isAnimationActive={false} />
          {d.ponds.some((p) => p.dry) && <ReferenceLine yAxisId="l" y={0} stroke={AMBER} strokeDasharray="8 6" strokeWidth={3} />}
          {d.ponds.filter((p) => !p.dry).map((p) => (
            <Line key={p.id} yAxisId="l" dataKey={`p${p.id}`} stroke={p.color} strokeWidth={3} connectNulls isAnimationActive={false}
              dot={(o) => <circle key={o.index} cx={o.cx} cy={o.cy} r={o.value == null ? 0 : 7} fill={d.series[o.index]?.current ? GREEN : "#FFFFFF"} stroke={d.series[o.index]?.current ? GREEN : p.color} strokeWidth={3} />}>
              <LabelList dataKey={`p${p.id}`} position="top" offset={14} style={{ fontSize: 16, fill: INK }} formatter={(v) => (v == null ? "" : Number(v).toFixed(1))} />
            </Line>
          ))}
        </ComposedChart>
      </div>
      <div style={abs(0, 560, { display: "flex", gap: 40, width: W - 2 * M })}>
        {d.trend.map(([k, v, note]) => (
          <div key={k} style={{ flex: 1, borderTop: `1px solid ${RULE}`, paddingTop: 14 }}>
            <div style={caps(13, TEAL, "0.14em")}>{k}</div>
            <div style={{ fontFamily: SERIF, fontSize: 44, color: DEEP, marginTop: 6 }}>{v}</div>
            <div style={{ fontSize: 17, color: MUTED }}>{note}</div>
          </div>
        ))}
      </div>
    </Frame>
  );
}

function Method({ d, n }) {
  return (
    <Frame d={d} n={n} label="Method" title="Data and method" subtitle={`Sentinel-2 scenes for ${d.monthLabel}, and how each figure is made`}>
      <div style={abs(0, 0, { width: 800 })}>
        <div style={{ display: "flex", borderBottom: `2px solid ${DEEP}`, paddingBottom: 8, ...caps(13, TEAL, "0.14em") }}>
          <span style={{ flex: 1 }}>Date</span><span style={{ flex: 1 }}>Cloud-free over the pond</span><span style={{ width: 160 }}>Status</span>
        </div>
        {!d.scenes.length && <div style={{ padding: "13px 0", fontSize: 19, color: MUTED }}>No Sentinel-2 scene this month.</div>}
        {d.scenes.slice(0, 14).map((s) => (
          <div key={s.date} style={{ display: "flex", padding: "11px 0", borderBottom: `1px solid ${RULE}`, fontSize: 19 }}>
            <span style={{ flex: 1 }}>{s.date}</span><span style={{ flex: 1 }}>{s.clear}</span>
            <span style={{ width: 160, color: s.used ? TEAL : WARN, fontWeight: 600 }}>{s.used ? "Used" : "Too cloudy"}</span>
          </div>
        ))}
        <div style={{ fontSize: 15, fontStyle: "italic", color: MUTED, marginTop: 12 }}>A scene with less than 70 % of the pond cloud-free is not measured and never counted as dry.</div>
      </div>
      <div style={abs(900, 0, { width: 800, display: "flex", flexDirection: "column", gap: 26 })}>
        {d.method.map(([k, v]) => (
          <div key={k}><div style={caps(13, TEAL, "0.14em")}>{k}</div><div style={{ fontSize: 18, lineHeight: 1.55, color: BODY, marginTop: 6 }}>{v}</div></div>
        ))}
      </div>
    </Frame>
  );
}

function Closing() {
  const contacts = [["Website", "digitaltwingeotechnical.com"], ["Email", "dtgmonitor@dtgeotech.com"], ["Phone", "+62 811 2701 2630"], ["LinkedIn", "Digital Twin Geotechnical"]];
  return (
    <Sheet dark>
      <img src="/perigee/report/logo_w.png" alt="DTG" style={abs(M, 64, { height: 52 })} />
      <div style={abs(W - M - 400, 86, { width: 400, textAlign: "right", ...caps(15, "#AEC0C7") })}>Private and confidential</div>
      <div style={abs(M, 330, { fontFamily: SERIF, fontSize: 130, lineHeight: 1, color: "#FFFFFF" })}>Thank you</div>
      <div style={abs(M, 500, { width: 560, height: 2, background: `linear-gradient(90deg, #FFFFFF, #CFEBCB 45%, ${GREEN})` })} />
      <div style={abs(M, 550, { width: 700, ...caps(12, MINT) })}>Disclaimer</div>
      <div style={abs(M, 578, { width: 700, fontSize: 16, lineHeight: 1.6, color: "#AEC0C7" })}>
        Prepared for the exclusive use of the client named on the cover. Not to be relied upon by any other party without written consent from DTG.
      </div>
      <div style={abs(1150, 330, { width: 620 })}>
        {contacts.map(([k, v]) => (
          <div key={k} style={{ display: "flex", justifyContent: "space-between", padding: "16px 0", borderBottom: "1px solid rgba(255,255,255,0.2)" }}>
            <span style={caps(13, MINT)}>{k}</span><span style={{ fontSize: 20, color: "#FFFFFF" }}>{v}</span>
          </div>
        ))}
      </div>
      <div style={abs(M, 992, { width: W - 2 * M, height: 1, background: "rgba(255,255,255,0.3)" })} />
      <div style={abs(M, 1025)}><Tagline dark /></div>
      <div style={abs(W - M - 500, 1025, { width: 500, textAlign: "right", fontSize: 15, color: "#AEC0C7" })}>Perigee™, part of DTG Focus™</div>
    </Sheet>
  );
}

export default function WaterBodyReport({ data: d, images }) {
  const nExtent = d.grid.length;
  return (
    <div className="wb-report" style={{ width: W, display: "flex", flexDirection: "column", gap: 40, background: "#D9DEE0" }}>
      <Cover d={d} />
      <Summary d={d} />
      {d.grid.map((g, i) => <Extent key={g.facility.id} d={d} g={g} n={3 + i} images={images} />)}
      <Trend d={d} n={3 + nExtent} />
      <Method d={d} n={4 + nExtent} />
      <Closing />
    </div>
  );
}
