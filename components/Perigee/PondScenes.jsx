"use client";
import React, { useId, useState } from "react";
import { sceneBounds, sceneSize } from "@/lib/perigee/geo";
import { usePersistent } from "./usePersistent";

/**
 * "Water extent by month" (the owner's water body report, page 3, report-waterbody SPEC):
 * a 3 × 2 grid per pond, one cell per calendar month. A measured month shows the Sentinel-2
 * image of its newest clear date as the report does: the true-colour image, the measured
 * water over it as a translucent fill with its water-edge outline, and the pond outline -
 * with the month tag, "Sentinel-2 · <date>" and the area. One "Water fill" slider sets the
 * fill for every image at once (0 = the outline alone). A month with no clear date keeps its
 * cell, empty, and says so; nothing is stretched or borrowed.
 *
 * Both layers come from /api/perigee/pond/scene on the same frame: layer=true (the image)
 * and layer=water (the water the area was counted from, transparent elsewhere). The edge is
 * drawn here from the water layer, so it is exactly the measured water's boundary.
 */
const GRID_WIDTH = 420;
export const sceneUrl = (facilityId, date, width = GRID_WIDTH, layer = "true") =>
  `/api/perigee/pond/scene?facility=${facilityId}&date=${date}&width=${width}&layer=${layer}`;
const TEAL = "#073C4A", FOCUS = "#115D58", EDGE = "#7FD3FF";
export const DEFAULT_FILL = 35;

/** Image, water fill, water edge and pond outline, in the scene's own pixels. */
function SceneSvg({ facility, date, width, fill, label, onError }) {
  const bounds = sceneBounds(facility.outline_geojson);
  const size = sceneSize(bounds, width);
  const [[w, s], [e, n]] = bounds;
  const pts = facility.outline_geojson.coordinates[0].map(([x, y]) => `${(((x - w) / (e - w)) * size.width).toFixed(1)},${(((n - y) / (n - s)) * size.height).toFixed(1)}`).join(" ");
  const edgeId = `edge-${useId().replace(/:/g, "")}`;
  const water = sceneUrl(facility.id, date, width, "water");
  return (
    // slice = object-fit: cover; the image is never stretched (SPEC).
    <svg viewBox={`0 0 ${size.width} ${size.height}`} preserveAspectRatio="xMidYMid slice" role="img" aria-label={label}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
      <defs>
        {/* The edge: the water's alpha grown by one pixel, minus the water itself. */}
        <filter id={edgeId} x="0" y="0" width="100%" height="100%">
          <feMorphology in="SourceAlpha" operator="dilate" radius="1" result="grown" />
          <feComposite in="grown" in2="SourceAlpha" operator="out" result="ring" />
          <feFlood floodColor={EDGE} />
          <feComposite in2="ring" operator="in" />
        </filter>
      </defs>
      <image href={sceneUrl(facility.id, date, width, "true")} width={size.width} height={size.height} onError={onError} />
      <image href={water} width={size.width} height={size.height} opacity={fill / 100} />
      <image href={water} width={size.width} height={size.height} filter={`url(#${edgeId})`} />
      <polygon points={pts} fill="none" stroke="#E0A526" strokeWidth={1.5} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const tag = { position: "absolute", top: 12, left: 12, width: 132, textAlign: "center", background: TEAL, color: "#fff", fontSize: 12, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", borderRadius: 6, padding: "4px 0" };
const frame = (t) => ({ position: "relative", aspectRatio: "545 / 278", borderRadius: 12, overflow: "hidden", background: t.raised });

/** One month: its image, or an empty cell that says why. */
function Cell({ t, facility, cell, current, fill, onOpen }) {
  const [failed, setFailed] = useState(false);
  if (!cell.scene)
    return (
      <figure style={{ margin: 0 }} data-testid="pond-scene-empty">
        <div style={{ ...frame(t), display: "grid", placeItems: "center" }}>
          <span style={tag}>{cell.label}</span>
          <span style={{ color: t.sub, fontSize: 12, padding: 12, textAlign: "center" }}>{cell.note}</span>
        </div>
        <figcaption style={{ height: 30 }} />
      </figure>
    );
  const sc = cell.scene;
  return (
    <figure style={{ margin: 0 }} data-testid="pond-scene">
      <div onClick={() => !failed && onOpen({ facility, scene: sc })} style={{ ...frame(t), cursor: failed ? "default" : "zoom-in" }}>
        {failed
          ? <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: t.sub, fontSize: 12 }}>The image could not be rendered.</div>
          : <SceneSvg facility={facility} date={sc.date} width={GRID_WIDTH} fill={fill} label={`${facility.key} ${sc.date}`} onError={() => setFailed(true)} />}
        <span style={tag}>{cell.label}</span>
      </div>
      <figcaption style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginTop: 10 }}>
        <span style={{ fontSize: 13, color: t.sub }}>Sentinel-2 · {sc.date}</span>
        <span style={{ fontFamily: "Georgia, serif", fontSize: 20, color: current ? FOCUS : t.text }}>{sc.area.toFixed(1)} ha</span>
      </figcaption>
    </figure>
  );
}

const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const addMonth = (ym, k) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1 + k, 1)).toISOString().slice(0, 7);

/**
 * An area a person typed in (the admin image upload form, or the pre-Perigee history). Its
 * date is the day of the upload or the month's end, not a Sentinel-2 pass, so Copernicus has
 * no image for it: such a row is a number only and can never frame a scene.
 */
export const handEntered = (m) => /^(manual|legacy)/i.test(String(m?.quality || ""));
/** A row a scene can be drawn for: an area measured from a Sentinel-2 image. */
export const hasScene = (m) => m.area_ha != null && !handEntered(m);

/**
 * Six calendar months for one pond, oldest first, ending at `endMonth` (YYYY-MM). A month
 * with a measured area gets its newest clear date; a month without one keeps its cell and
 * says why. Pure, so it is tested without a browser.
 */
export function monthCells(facility, measurements, endMonth) {
  const own = measurements.filter((m) => m.facility_id === facility.id).sort((a, b) => a.date.localeCompare(b.date));
  return Array.from({ length: 6 }, (_, i) => addMonth(endMonth, i - 5)).map((ym) => {
    const label = SHORT[Number(ym.slice(5, 7)) - 1];
    const inMonth = own.filter((m) => m.date.startsWith(ym));
    const v = inMonth.filter(hasScene).pop();
    if (v && facility.outline_geojson) return { month: ym, label, scene: { date: v.date, area: Number(v.area_ha) } };
    const typed = inMonth.filter((m) => m.area_ha != null).pop();
    const on = (m) => `${Number(m.area_ha).toFixed(1)} ha on ${Number(m.date.slice(8, 10))} ${label}`;
    return { month: ym, label, note: v ? `${on(v)} · no outline to frame an image`
      : typed ? `${on(typed)}, entered by hand · no Sentinel-2 image for that date`
        : inMonth.length ? "Too cloudy: no clear image this month" : "No image this month" };
  });
}

/** The slider that sets the water fill on every image (persisted per browser). */
export function FillSlider({ t, value, onChange }) {
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13, color: t.sub }}>
      Water fill
      <input type="range" aria-label="Water fill" min={0} max={100} step={5} value={value} onChange={(e) => onChange(Number(e.target.value))}
        style={{ width: 160, accentColor: t.accentFill }} />
      <span style={{ width: 40, color: t.text }}>{value} %</span>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 10, marginLeft: 6, fontSize: 12 }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><span style={{ width: 14, height: 0, borderTop: `2px solid ${EDGE}` }} />Water edge</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><span style={{ width: 14, height: 0, borderTop: "2px dashed #E0A526" }} />Pond outline</span>
      </span>
    </label>
  );
}

/** Every pond's grid, ending at the newest month that has any measurement, under one slider. */
export default function PondScenes({ t, facilities, measurements }) {
  const [fill, setFill] = usePersistent("perigee.pond.fill", DEFAULT_FILL);
  const end = measurements.map((m) => m.date.slice(0, 7)).sort().pop();
  if (!end) return <div style={{ color: t.sub, fontSize: 13 }}>No measurement yet.</div>;
  return (
    <>
      <div style={{ marginBottom: 16 }}><FillSlider t={t} value={fill} onChange={setFill} /></div>
      {facilities.map((f) => (
        <div key={f.id} style={{ marginBottom: 24 }}>
          <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 4 }}>{f.key}</div>
          <div style={{ fontSize: 12, color: t.sub, marginBottom: 12 }}>
            {f.outline_geojson ? "Sentinel-2 true colour · the measured water as a fill with its edge · pond outline dashed" : "No outline, so no image can be framed; each month's measured area is listed instead."}
          </div>
          <SceneGrid t={t} facility={f} cells={monthCells(f, measurements, end)} fill={fill} />
        </div>
      ))}
    </>
  );
}

/** The 3 × 2 grid for one pond. `cells` are six calendar months, oldest first. */
export function SceneGrid({ t, facility, cells, fill = DEFAULT_FILL }) {
  const [open, setOpen] = useState(null);
  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "28px 24px" }}>
        {cells.map((c, i) => <Cell key={c.month} t={t} facility={facility} cell={c} current={i === cells.length - 1} fill={fill} onOpen={setOpen} />)}
      </div>
      {open && <Enlarged facility={open.facility} scene={open.scene} fill={fill} onClose={() => setOpen(null)} />}
    </>
  );
}

function Enlarged({ facility, scene, fill, onClose }) {
  const size = sceneSize(sceneBounds(facility.outline_geojson), 1000);
  const scale = Math.min(1, (window.innerHeight * 0.82) / size.height, (window.innerWidth * 0.9) / size.width);
  return (
    <div role="dialog" aria-label={`${facility.key} ${scene.date}`} onClick={onClose}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.75)", display: "grid", placeItems: "center", zIndex: 60, cursor: "zoom-out" }}>
      <figure style={{ margin: 0 }}>
        <div style={{ position: "relative", width: size.width * scale, height: size.height * scale }}>
          <SceneSvg facility={facility} date={scene.date} width={1000} fill={fill} label={`${facility.key} ${scene.date}, enlarged`} />
        </div>
        <figcaption style={{ color: "#fff", fontSize: 13, marginTop: 8, textAlign: "center" }}>
          {facility.key} · Sentinel-2 · {scene.date} · {scene.area.toFixed(1)} ha · water as measured (MNDWI and NDWI above 0)
        </figcaption>
      </figure>
    </div>
  );
}
