"use client";
import React, { useMemo, useState } from "react";
import { LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer } from "recharts";
import { FiFilter, FiColumns, FiSearch, FiArrowUpRight } from "react-icons/fi";
import { btn, popStyle, inputStyle } from "./theme";
import { Segmented, ValueList, Dot } from "./ui";
import { usePersistentSize, usePersistent } from "./usePersistent";
import PondChart from "./PondChart";
import Map, { Source, Layer } from "react-map-gl/maplibre";
import { basemapStyle } from "./basemaps";

/** The selected item's own position (a pin), or the folder's extent for an area item. */
function MiniMap({ t, item, bounds }) {
  const style = useMemo(() => basemapStyle("s2cloudless", t.map, t.dark), [t.map, t.dark]);
  if (!item || (item.lng == null && !bounds)) return null;
  const point = item.lng != null ? { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [item.lng, item.lat] } } : null;
  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <Map key={item.id} mapStyle={style} interactive={false} attributionControl={false} maplibreLogo={false}
        initialViewState={point ? { longitude: item.lng, latitude: item.lat, zoom: 14 } : { bounds, fitBoundsOptions: { padding: 20 } }}>
        {point && (
          <Source id="mini-pin" type="geojson" data={point}>
            <Layer id="mini-pin-dot" type="circle" paint={{ "circle-radius": 6, "circle-color": item.color || "#CC2E2E", "circle-stroke-color": "#fff", "circle-stroke-width": 2 }} />
          </Source>
        )}
      </Map>
    </div>
  );
}

/**
 * Analysis tab (spec v9 section 2, mockup 2_analysis/Q1): items table grouped Needs attention /
 * Normal, table bar (search, context line, Filter, Columns), row menu with Set trigger (N1/N2),
 * bottom chart (Displacement · Velocity · Inverse velocity + track) and a mini map with the
 * selected item's values. Panels resize and persist (Q4).
 */
const COLUMNS = [
  { id: "name", label: "Name" },
  { id: "type", label: "Type" },
  { id: "velocity", label: "Velocity mm/yr", num: true },
  { id: "sigma", label: "± mm/yr", num: true },
  { id: "displacement", label: "Displacement mm", num: true },
  { id: "measured", label: "Measured", num: true },
  { id: "confidence", label: "Confidence" },
  { id: "status", label: "Status" },
];
const TYPES = ["point", "hotspot", "area", "line", "folder", "pond"];
const TYPE_MARK = { point: "50%", hotspot: "50%", area: 2, line: 1, folder: 2, pond: 3 };
const needsAttention = (i) => i.status && !/^normal$|tarp\s*1/i.test(i.status);
const show = (v) => (v == null || v === "" ? "–" : v);

export function exportItemsCsv(items) {
  const head = COLUMNS.map((c) => c.label).join(",");
  const body = items.map((r) => COLUMNS.map((c) => JSON.stringify(r[c.id] ?? "")).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([`${head}\n${body}\n`], { type: "text/csv" }));
  const a = document.createElement("a"); a.href = url; a.download = "perigee-analysis.csv"; a.click(); URL.revokeObjectURL(url);
}

export function SetTriggerDialog({ t, item, noiseFloor, onCancel, onSave }) {
  // The trigger value starts empty on purpose: it comes from the site TARP, never a default.
  const [f, setF] = useState({ level: "", measure: "velocity", value: "", passes: 2 });
  const [checked, setChecked] = useState(false);
  const valid = f.level && f.value !== "" && !Number.isNaN(Number(f.value));
  const wouldFire = useMemo(() => {
    if (!valid || !item?.series?.length) return null;
    const v = Number(f.value);
    let run = 0;
    for (const p of item.series) { run = Math.abs(p.value) >= Math.abs(v) ? run + 1 : 0; if (run >= f.passes) return p.date; }
    return false;
  }, [valid, f, item]);
  const inp = { ...inputStyle(t), width: "100%" };
  const lab = { display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: t.sub, flex: 1 };
  const unit = f.measure === "velocity" ? "mm/yr" : "mm";
  return (
    <div role="dialog" aria-label="Set trigger" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.3)", display: "grid", placeItems: "center", zIndex: 50 }}>
      <div style={{ background: t.card, borderRadius: 14, boxShadow: t.pop, width: 420, padding: 20, color: t.text }}>
        <div style={{ fontSize: 16, fontWeight: 600 }}>Set trigger</div>
        <div style={{ fontSize: 12, color: t.sub, marginBottom: 14 }}>{item?.name}</div>
        <div style={{ display: "flex", gap: 10, marginBottom: 10 }}>
          <label style={lab}>Level
            <select style={inp} value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}>
              <option value="">From the site TARP</option><option>TARP 1</option><option>TARP 2</option><option>TARP 3</option>
            </select>
          </label>
          <label style={lab}>Measure
            <select style={inp} value={f.measure} onChange={(e) => setF({ ...f, measure: e.target.value })}>
              <option value="velocity">LOS velocity</option><option value="displacement">LOS displacement</option>
            </select>
          </label>
        </div>
        <div style={{ display: "flex", gap: 10, marginBottom: 10 }}>
          <label style={lab}>Trigger, {unit}
            <input aria-label="Trigger value" style={inp} inputMode="decimal" placeholder="e.g. −150" value={f.value}
              onChange={(e) => setF({ ...f, value: e.target.value })} />
          </label>
          <label style={lab}>For
            <select style={inp} value={f.passes} onChange={(e) => setF({ ...f, passes: Number(e.target.value) })}>
              {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} {n === 1 ? "pass" : "passes in a row"}</option>)}
            </select>
          </label>
        </div>
        <div style={{ fontSize: 12, color: t.sub, marginBottom: 10, lineHeight: 1.5 }}>
          The trigger starts empty on purpose — set it from the site TARP. Noise floor here: ±{noiseFloor ?? "[n]"} {unit}.
        </div>
        <div style={{ fontSize: 12, color: t.sub, background: t.raised, borderRadius: 8, padding: "10px 12px", marginBottom: 14, lineHeight: 1.5 }}>
          InSAR updates every 12 days. Use this for trend review; follow the site TARP for response.
        </div>
        {checked && (
          <div role="status" style={{ fontSize: 13, marginBottom: 12 }}>
            {wouldFire == null ? "Enter a level and a trigger value first." : wouldFire ? `Yes — first on ${wouldFire}.` : "No — not in the series shown."}
          </div>
        )}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button style={btn(t)} onClick={() => setChecked(true)}>Would this have fired?</button>
          <button style={btn(t)} onClick={onCancel}>Cancel</button>
          <button style={{ ...btn(t, "primary"), opacity: valid && onSave ? 1 : 0.45 }} disabled={!valid || !onSave}
            title={onSave ? "" : "Saving triggers is not built yet; the check above works."}
            onClick={() => onSave({ ...f, value: Number(f.value), itemId: item?.id })}>Save</button>
        </div>
      </div>
    </div>
  );
}

function StatusCell({ t, r }) {
  if (!r.status) return "–";
  const warn = needsAttention(r);
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
      <Dot color={warn ? t.warn : t.ok} />{r.status}
      {r.watch && <span style={{ fontSize: 11, color: t.warn, border: `1px solid ${t.warn}`, borderRadius: 4, padding: "0 4px", opacity: 0.8 }}>Watch</span>}
    </span>
  );
}

export default function AnalysisTab({ t, data, selection, setSelection, onOpenMap, onSaveTrigger, pond = null, pondViews = null }) {
  const [pondMeasure, setPondMeasure] = useState("area");
  const [q, setQ] = useState("");
  const [types, setTypes] = useState(TYPES);
  const [filterOpen, setFilterOpen] = useState(false);
  const [colsOpen, setColsOpen] = useState(false);
  const [cols, setCols] = usePersistent("perigee.analysis.cols", COLUMNS.map((c) => c.id));
  const [checked, setChecked] = useState({});
  const [menuFor, setMenuFor] = useState(null);
  const [trigger, setTrigger] = useState(null);
  const [chartTab, setChartTab] = useState("Displacement");
  const [chartH, startDrag] = usePersistentSize("perigee.analysis.chart", 300, 160, 560);
  const [mapW, startDragW] = usePersistentSize("perigee.analysis.mini", 440, 260, 640, "x");

  const rows = data.items.filter((i) => types.includes(i.type) && (!q || i.name.toLowerCase().includes(q.toLowerCase())));
  // The Pond is its own subject: optical, in hectares and metres, never mixed into LOS groups.
  // Owner's groups (ACCEPTANCE-v9): an item nobody has set a rule on is never counted as OK.
  // Fastest first by |velocity|; rows with no rate last.
  const bySpeed = (a, b) => (a.velocity == null) - (b.velocity == null) || Math.abs(b.velocity ?? 0) - Math.abs(a.velocity ?? 0);
  const los = rows.filter((i) => i.type !== "pond").sort(bySpeed);
  const groups = [
    ["Needs attention", los.filter((i) => i.status && needsAttention(i))],
    ["No rule set", los.filter((i) => !i.status)],
    ["Within limits", los.filter((i) => i.status && !needsAttention(i))],
    ["Pond", rows.filter((i) => i.type === "pond")],
  ];
  // The focused item (clicked row, else the first checked one) drives the mini map and values.
  const sel = data.items.find((i) => i.id === selection.itemId) || data.items.find((i) => checked[i.id]) || null;
  const selPond = sel?.type === "pond" && pondViews ? pondViews.latest.find((x) => x.f.id === sel.facilityId) : null;
  const ctx = data.context;
  const visible = COLUMNS.filter((c) => cols.includes(c.id));

  // The chart shows the focused item plus every checked item of the same kind. Ponds (ha, m)
  // and line-of-sight items (mm) never share an axis, so the other kind waits its turn.
  const isPond = (i) => i.type === "pond";
  const charted = useMemo(
    () => (sel ? data.items.filter((i) => i.id === sel.id || (checked[i.id] && isPond(i) === isPond(sel))) : []),
    [data.items, checked, sel],
  );
  const otherKind = sel ? data.items.filter((i) => checked[i.id] && isPond(i) !== isPond(sel)).length : 0;
  const lineColor = (i, n) => i.color || [t.err, t.accentFill, t.warn, t.ok][n % 4];

  const toggleChecked = (r, on) => {
    const next = { ...checked, [r.id]: on };
    setChecked(next);
    if (on) { setSelection({ ...selection, itemId: r.id }); return; }
    // Unchecking the focused row hands the focus to another checked row, or closes the chart.
    if (r.id === sel?.id) {
      const rest = data.items.filter((i) => next[i.id]);
      setSelection({ ...selection, itemId: (rest.find((i) => isPond(i) === isPond(r)) || rest[0])?.id ?? null });
    }
  };

  // One row per date, one key per charted item; a date an item lacks stays a gap.
  const series = useMemo(() => {
    const byDate = new globalThis.Map();
    for (const item of charted) {
      const s = item.series || [];
      let pts = s;
      if (chartTab !== "Displacement") {
        pts = [];
        for (let i = 1; i < s.length; i++) {
          const a = s[i - 1], b = s[i];
          if (a.value == null || b.value == null) { pts.push({ date: b.date, value: null }); continue; }
          const days = (new Date(b.date) - new Date(a.date)) / 86400000 || 1;
          const v = ((b.value - a.value) / days) * 365.25;
          pts.push({ date: b.date, value: chartTab === "Velocity" ? v : v === 0 ? null : 1 / v });
        }
      }
      for (const p of pts) {
        if (!byDate.has(p.date)) byDate.set(p.date, { date: p.date });
        byDate.get(p.date)[item.id] = p.value;
      }
    }
    return [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }, [charted, chartTab]);

  const cell = { padding: "0 12px", height: 40, borderBottom: `1px solid ${t.border}`, fontSize: 14 };

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, background: t.card }}>
      <div style={{ display: "flex", alignItems: "center", gap: 18, padding: "10px 16px", borderBottom: `1px solid ${t.border}`, fontSize: 12, position: "relative" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 6, width: 280, height: 32, padding: "0 10px", borderRadius: 8, background: t.raised, color: t.sub }}>
          <FiSearch size={13} />
          <input aria-label="Search" placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)}
            style={{ font: "inherit", fontSize: 13, border: "none", outline: "none", background: "transparent", color: t.text, flex: 1 }} />
        </label>
        <span style={{ color: t.sub, flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
          {ctx
            ? <>LOS {show(ctx.los)} · track {show(ctx.track)} · relative to {show(ctx.reference)} · {show(ctx.acquisitions)} acquisitions · negative = away from satellite{ctx.preliminary && <> · <span style={{ color: t.warn }}>preliminary</span></>}</>
            : "LOS · track – · reference – · – acquisitions · negative = away from satellite"}
        </span>
        <button style={btn(t)} onClick={() => setFilterOpen((o) => !o)}><FiFilter size={13} />Filter</button>
        <button style={btn(t)} onClick={() => setColsOpen((o) => !o)}><FiColumns size={13} />Columns</button>
        {filterOpen && (
          <div data-testid="filter-popover" style={{ ...popStyle(t), position: "absolute", right: 110, top: 48, zIndex: 20, fontSize: 13, padding: 12 }}>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>Type</div>
            {TYPES.map((ty) => (
              <label key={ty} style={{ display: "flex", gap: 8, padding: "3px 0" }}>
                <input type="checkbox" style={{ accentColor: t.accentFill }} checked={types.includes(ty)} onChange={(e) => setTypes(e.target.checked ? [...types, ty] : types.filter((x) => x !== ty))} /> {ty}
              </label>
            ))}
          </div>
        )}
        {colsOpen && (
          <div style={{ ...popStyle(t), position: "absolute", right: 16, top: 48, zIndex: 20, fontSize: 13, padding: 12 }}>
            {COLUMNS.map((c) => (
              <label key={c.id} style={{ display: "flex", gap: 8, padding: "3px 0" }}>
                <input type="checkbox" style={{ accentColor: t.accentFill }} disabled={c.id === "name"} checked={cols.includes(c.id)}
                  onChange={(e) => setCols(e.target.checked ? [...cols, c.id] : cols.filter((x) => x !== c.id))} /> {c.label}
              </label>
            ))}
          </div>
        )}
      </div>

      <div style={{ flex: 1, overflow: "auto", minHeight: 80, padding: "0 16px" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={{ width: 40, background: t.card, position: "sticky", top: 0 }} />
              {visible.map((c) => (
                <th key={c.id} style={{ textAlign: c.num ? "right" : "left", padding: "14px 12px 10px", color: t.sub, fontWeight: 400, fontSize: 13, borderBottom: `1px solid ${t.border}`, position: "sticky", top: 0, background: t.card }}>{c.label}</th>
              ))}
              <th style={{ width: 36, background: t.card, position: "sticky", top: 0, borderBottom: `1px solid ${t.border}` }} />
            </tr>
          </thead>
          <tbody>
            {data.items.length === 0 && (
              <tr><td colSpan={visible.length + 2} style={{ padding: 28, color: t.sub, fontSize: 14 }}>No points, hotspots or areas yet. Perigee data is not connected.</td></tr>
            )}
            {groups.map(([label, list]) => list.length > 0 && (
              <React.Fragment key={label}>
                <tr><td colSpan={visible.length + 2} style={{ padding: "14px 12px 6px", fontSize: 13, color: t.sub }}>{label} · {list.length}</td></tr>
                {list.map((r) => (
                  <tr key={r.id} onClick={() => setSelection({ ...selection, itemId: r.id })}
                    style={{ cursor: "pointer", background: r.id === sel?.id ? t.accentSoft : "transparent" }}>
                    <td style={{ ...cell, padding: "0 6px" }} onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" aria-label={`Show ${r.name} on chart`} style={{ accentColor: t.accentFill, width: 16, height: 16 }}
                        checked={!!checked[r.id]} onChange={(e) => toggleChecked(r, e.target.checked)} />
                    </td>
                    {visible.map((c) => (
                      <td key={c.id} style={{ ...cell, textAlign: c.num ? "right" : "left", color: c.id === "type" ? t.sub : t.text }}>
                        {c.id === "name" ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 10, fontWeight: r.type === "folder" ? 600 : 400 }}>
                            <span style={{ width: 10, height: r.type === "line" ? 3 : 10, borderRadius: TYPE_MARK[r.type] ?? 2, background: r.color || t.accentFill }} />{r.name}
                          </span>
                        ) : c.id === "status" ? <StatusCell t={t} r={r} /> : show(r[c.id])}
                      </td>
                    ))}
                    <td style={{ ...cell, position: "relative", textAlign: "center" }}>
                      <button aria-label="Row menu" onClick={(e) => { e.stopPropagation(); setMenuFor(menuFor === r.id ? null : r.id); }}
                        style={{ border: "none", background: "transparent", color: t.sub, cursor: "pointer", fontSize: 16 }}>⋯</button>
                      {menuFor === r.id && (
                        <div style={{ ...popStyle(t), position: "absolute", right: 0, top: 34, zIndex: 20, minWidth: 160, textAlign: "left", fontSize: 13 }}>
                          {r.type !== "pond" && <div style={{ padding: 8, borderRadius: 6, cursor: "pointer" }} onClick={(e) => { e.stopPropagation(); setTrigger(r); setMenuFor(null); }}>Set trigger</div>}
                          <div style={{ padding: 8, borderRadius: 6, cursor: "pointer" }} onClick={(e) => { e.stopPropagation(); setSelection({ ...selection, itemId: r.id }); onOpenMap(); }}>Open on map</div>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {!sel && data.items.length > 0 && (
        <div style={{ borderTop: `1px solid ${t.border}`, padding: "10px 16px", color: t.sub, fontSize: 13 }}>Select a row to see its series, or tick several to compare them.</div>
      )}
      {sel && <div onMouseDown={startDrag} title="Drag to resize" style={{ height: 5, cursor: "row-resize", borderTop: `1px solid ${t.border}` }} />}
      {sel && <div style={{ height: chartH, display: "flex", gap: 0, minHeight: 0, padding: "10px 16px 14px" }}>
        <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0, gap: 8 }}>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            {selPond ? (
              <Segmented t={t} size="sm" value={pondMeasure} onChange={setPondMeasure}
                options={[["area", "Water area"], ["beach", "Beach width", !pondViews.hasBeach, "No beach widths measured yet"]]} />
            ) : (
              <>
                <Segmented t={t} size="sm" value={chartTab} onChange={setChartTab} options={["Displacement", "Velocity", "Inverse velocity"]} />
                <select aria-label="Track" style={inputStyle(t)} disabled={!data.tracks.length}>
                  {data.tracks.length ? data.tracks.map((x) => <option key={x.id}>{x.label}</option>) : <option>No tracks</option>}
                </select>
              </>
            )}
            <span style={{ marginLeft: "auto", fontSize: 12, display: "flex", alignItems: "center", gap: 12, minWidth: 0, overflow: "hidden", whiteSpace: "nowrap" }}>
              {!selPond && charted.map((i, n) => (
                <span key={i.id} title={i.series?.length ? i.name : `${i.name}: no series`}
                  style={{ display: "inline-flex", alignItems: "center", gap: 6, opacity: i.series?.length ? 1 : 0.5, fontWeight: i.id === sel.id && charted.length > 1 ? 600 : 400 }}>
                  <span style={{ width: 12, height: 3, background: lineColor(i, n), flexShrink: 0 }} />{i.name}
                </span>
              ))}
              {otherKind > 0 && (
                <span style={{ color: t.sub }}>
                  {otherKind} ticked {selPond ? `line-of-sight item${otherKind === 1 ? "" : "s"}` : `pond${otherKind === 1 ? "" : "s"}`} not shown (different units)
                </span>
              )}
            </span>
          </div>
          <div style={{ flex: 1, minHeight: 0 }}>
            {selPond ? (
              <PondChart t={t} views={pondViews} facilities={pond.facilities} only={charted.map((i) => i.facilityId)} measure={pondMeasure} />
            ) : series.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={series}>
                  <CartesianGrid stroke={t.border} vertical={false} />
                  <XAxis dataKey="date" stroke={t.sub} fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke={t.sub} fontSize={11} tickLine={false} axisLine={false} width={46}
                    label={{ value: chartTab === "Displacement" ? "mm" : chartTab === "Velocity" ? "mm/yr" : "yr/mm", angle: -90, position: "insideLeft", fill: t.sub, fontSize: 11 }} />
                  <Tooltip contentStyle={{ background: t.card, border: `1px solid ${t.border2}`, borderRadius: 8, fontSize: 12 }} />
                  {charted.map((i, n) => i.series?.length > 0 && (
                    <Line key={i.id} dataKey={i.id} name={i.name} stroke={lineColor(i, n)} strokeWidth={i.id === sel.id ? 2.25 : 1.5} dot={{ r: 2 }} connectNulls={false} isAnimationActive={false} />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            ) : <div style={{ color: t.sub, fontSize: 13, padding: 12 }}>{charted.length > 1 ? "No series for these items." : "No series for this item."}</div>}
          </div>
        </div>
        <div onMouseDown={startDragW} title="Drag to resize" style={{ width: 16, cursor: "col-resize" }} />
        <div style={{ width: mapW, display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{ flex: 1, minHeight: 90, background: t.map, borderRadius: 10, position: "relative", display: "grid", placeItems: "center", color: t.sub, fontSize: 13, overflow: "hidden" }}>
            <MiniMap t={t} item={sel} bounds={data.bounds} />
            <button style={{ ...btn(t, "text"), position: "absolute", top: 8, right: 8, height: 24, background: t.card, borderRadius: 6, padding: "0 8px", fontSize: 12 }} disabled={!sel} onClick={onOpenMap}>
              Open on map <FiArrowUpRight size={12} />
            </button>
            {sel && <span style={{ position: "absolute", left: 8, bottom: 8, background: t.card, color: t.text, borderRadius: 6, padding: "3px 8px", fontSize: 12 }}>
              {sel.lng != null ? sel.name : sel.type === "area" ? `${sel.name} · the folder outline` : `${sel.name} · no position`}</span>}
          </div>
          <ValueList t={t} rows={selPond ? [
            ["Water area", selPond.measured ? `${Number(selPond.measured.area_ha).toFixed(1)} ha${selPond.measured.area_uncertainty_ha != null ? ` ± ${Number(selPond.measured.area_uncertainty_ha).toFixed(1)}` : ""}` : null],
            ["Measured", selPond.measured?.date ?? null],
            ["Narrowest beach", selPond.measured?.beach_min_m != null ? `${Number(selPond.measured.beach_min_m).toFixed(0)} m` : null],
            ["Quality", selPond.measured?.quality ?? null],
          ] : [
            ["Velocity", sel?.velocity != null ? `${sel.velocity} mm/yr` : null],
            ["Displacement", sel?.displacement != null ? `${sel.displacement} mm` : null],
            ["Measured", sel?.measured ?? null],
            ["Confidence", sel?.confidence ?? null],
          ]} />
        </div>
      </div>}
      {trigger && (
        <SetTriggerDialog t={t} item={trigger} noiseFloor={data.quality?.noiseFloor}
          onCancel={() => setTrigger(null)} onSave={onSaveTrigger ? (v) => { setTrigger(null); onSaveTrigger(v); } : null} />
      )}
    </div>
  );
}
