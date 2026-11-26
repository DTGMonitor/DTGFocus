"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import Map, { Source, Layer } from "react-map-gl/maplibre";
import PondChart from "./PondChart";
import { LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer } from "recharts";
import { edgesFor, featureBounds } from "./pond";
import { sceneUrl } from "./PondScenes";
import { sceneBounds } from "@/lib/perigee/geo";
import "maplibre-gl/dist/maplibre-gl.css";
import { FiMaximize, FiNavigation } from "react-icons/fi";
import { PRODUCT_GROUPS, PRODUCTS, RAMPS, BLOCK_COLORS } from "./products";
import { btn, popStyle, inputStyle } from "./theme";
import { Segmented, Switch, UnderlineTabs, ValueList } from "./ui";
import { usePersistent, usePersistentSize } from "./usePersistent";
import { BASEMAPS, basemapStyle, basemapBlocked, S2_MIN_ZOOM } from "./basemaps";
import { scaleBar } from "./scale";

/**
 * Map tab (spec v9 section 1, mockup 1_map/T1). Top to bottom: product sub-tabs · map with the
 * right control column (north, zoom, fit, legend V1b) · map bar (Track, Relative/Absolute,
 * units, opacity, Basemap, scale) · resizable bottom panel (Chart · Point · Area · Layers ·
 * About) with the value list and the caveat box. Raster layers draw only when served.
 *
 * Basemaps live in basemaps.js. No key reaches the browser: Mapbox arrives through
 * /api/basemap/mapbox and is screen-only (never stored, cached or exported).
 */
const OVERLAYS = ["Block outlines", "Reference point", "Alarm thresholds", "Radar visibility", "Faults (approx.)", "Basemap thumbnails"];
const PANEL_TABS = ["Chart", "Point", "Area", "Layers", "About this layer"];

function Dropdown({ t, label, children, up = true, align = "left" }) {
  const [open, setOpen] = useState(false);
  return (
    <span style={{ position: "relative" }}>
      <button style={btn(t)} onClick={() => setOpen((o) => !o)}>{label} <span style={{ fontSize: 10 }}>⌄</span></button>
      {open && (
        <div onMouseLeave={() => setOpen(false)} style={{ ...popStyle(t), position: "absolute", [up ? "bottom" : "top"]: "110%", [align]: 0, zIndex: 20, minWidth: 230 }}>
          {children(() => setOpen(false))}
        </div>
      )}
    </span>
  );
}

const ctlCard = (t) => ({ background: t.card, border: `1px solid ${t.border2}`, borderRadius: 10, boxShadow: t.shadow, display: "flex", flexDirection: "column", overflow: "hidden" });
const ctlBtn = (t) => ({ width: 38, height: 38, border: "none", background: t.card, color: t.text, fontSize: 19, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", cursor: "pointer" });

function Legend({ t, product, settings, setSettings, hasReference }) {
  const [open, setOpen] = useState(false);
  const L = product.legend;
  const hover = L.ramp === "diverging" ? "red = away from satellite · blue = toward · line of sight" : product.label;
  const top = L.max != null ? (L.ramp === "diverging" && L.max > 0 ? `+${L.max}` : L.max) : "[n]";
  return (
    <div style={{ position: "relative" }}>
      <div title={hover} data-testid="legend" style={{ ...ctlCard(t), width: 38, alignItems: "center", padding: "8px 0 2px", gap: 4, fontSize: 10, color: t.text }}>
        {L.ramp === "blocks" ? (
          L.blocks.map((b, i) => <span key={b} title={b} style={{ width: 16, height: 16, borderRadius: 3, background: L.colors?.[i] || BLOCK_COLORS[i] }} />)
        ) : (
          <>
            <span>{top}</span>
            <span style={{ width: 16, height: 120, borderRadius: 8, background: RAMPS[L.ramp], opacity: settings.opacity }} />
            <span>{L.min != null ? String(L.min).replace("-", "−") : "[n]"}</span>
          </>
        )}
        <button aria-label="Layer settings" onClick={() => setOpen((o) => !o)} style={{ border: "none", background: "transparent", color: t.sub, cursor: "pointer", fontSize: 14, lineHeight: 1 }}>⋯</button>
      </div>
      {open && (
        <div data-testid="layer-settings" style={{ ...popStyle(t), position: "absolute", right: 46, bottom: 0, width: 240, fontSize: 13, zIndex: 20, padding: 12, display: "flex", flexDirection: "column", gap: 12 }}>
          {product.relative && (
            <Segmented t={t} size="sm" value={settings.mode} onChange={(mode) => setSettings({ ...settings, mode })}
              options={[["relative", "Relative"], ["absolute", "Absolute", !hasReference, "Needs a reference point for this folder"]]} />
          )}
          <label style={{ display: "flex", alignItems: "center", gap: 8, color: t.sub }}>Opacity
            <input type="range" min={0} max={1} step={0.05} value={settings.opacity} style={{ flex: 1, accentColor: t.accentFill }}
              onChange={(e) => setSettings({ ...settings, opacity: Number(e.target.value) })} />
          </label>
        </div>
      )}
    </div>
  );
}

function AlarmBox({ t, item, onOpenAnalysis }) {
  if (!item) return null;
  if (!item.alarm)
    return (
      <div style={{ border: `1px solid ${t.border}`, borderRadius: 10, padding: 12, fontSize: 13 }}>
        <div style={{ color: t.sub, marginBottom: 6 }}>No alarm yet</div>
        <button style={btn(t)} onClick={onOpenAnalysis}>Set trigger</button>
      </div>
    );
  return (
    <div style={{ border: `1px solid ${t.err}`, borderRadius: 10, padding: 12, fontSize: 13 }}>
      <b style={{ color: t.err }}>TRIGGERED</b> <span>{item.alarm.text}</span>
      <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
        <button style={btn(t)}>Acknowledge</button><button style={btn(t)}>Edit trigger</button>
        <button style={btn(t, "text")} onClick={onOpenAnalysis}>Open in Analysis</button>
      </div>
    </div>
  );
}

export default function MapTab({ t, data, selection, onOpenAnalysis, pond = null, pondViews = null, onPondDetails, folder = null, onMeasureNow = null, measureStatus = "", build = null, onMapClick = null, tool = "Pin", panelRequest = null }) {
  // Pins (and any item with a position) as markers; the selected one ringed.
  const pinPoints = useMemo(() => {
    const features = (data.items || []).filter((i) => i.lng != null && i.lat != null).map((i) => ({
      type: "Feature", properties: { color: i.color || "#CC2E2E", on: i.id === selection.itemId ? 1 : 0 }, geometry: { type: "Point", coordinates: [i.lng, i.lat] },
    }));
    return features.length ? { type: "FeatureCollection", features } : null;
  }, [data.items, selection.itemId]);
  // The folder's own outline and its ponds' outlines, drawn as dashed lines (never as data).
  const outlines = useMemo(() => {
    const features = [];
    if (folder?.outline) features.push({ type: "Feature", properties: { color: "#3FB8C8" }, geometry: folder.outline });
    for (const f of pond?.facilities || []) {
      if (f.outline_geojson) features.push({ type: "Feature", properties: { color: f.color }, geometry: f.outline_geojson });
    }
    return features.length ? { type: "FeatureCollection", features } : null;
  }, [folder, pond]);
  const outlineBounds = useMemo(() => featureBounds(outlines), [outlines]);
  // Each pond's crest, and on Ponding the narrowest beach of the date on screen.
  const crests = useMemo(() => {
    const features = (pond?.facilities || []).filter((f) => f.crest_geojson).map((f) => ({ type: "Feature", properties: {}, geometry: f.crest_geojson }));
    return features.length ? { type: "FeatureCollection", features } : null;
  }, [pond]);
  // A tailings folder opens on Ponding until the user picks another product.
  const [pickedProduct, setProductId] = useState(null);
  const productId = pickedProduct ?? (pondViews ? "ponding" : "velocity");
  const showPond = productId === "ponding" && !!pondViews;
  // The water edge for the time control's pass when it has one, else the newest outline.
  const pondDate = !showPond ? null
    : pondViews.edgeDates.includes(selection.cursor) ? selection.cursor : pondViews.edgeDates.at(-1) || null;
  const edges = useMemo(() => (showPond ? edgesFor(pond, pondDate) : null), [showPond, pond, pondDate]);
  // Perigee's pond backdrop ("follow the time slider"): the Sentinel-2 scene of the date on
  // screen, water tinted as measured - the selected pass when it was measured, otherwise the
  // newest measured date. One image per pond that has an outline.
  const sceneDate = !showPond || !pondViews.sceneDates.length ? null
    : pondViews.sceneDates.includes(selection.cursor) ? selection.cursor : pondViews.sceneDates.at(-1);
  const spokes = useMemo(() => {
    if (!sceneDate) return null;
    const features = pond.measurements.filter((m) => m.date === sceneDate && m.beach_where).map((m) => ({
      type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [m.beach_where.crest, m.beach_where.water] },
    }));
    return features.length ? { type: "FeatureCollection", features } : null;
  }, [sceneDate, pond]);
  const sceneLayers = useMemo(() => (!sceneDate ? [] : pond.facilities.filter((f) => f.outline_geojson).map((f) => {
    const [[w, s], [e, n]] = sceneBounds(f.outline_geojson);
    return { id: f.id, url: sceneUrl(f.id, sceneDate, 1000, "true"), water: sceneUrl(f.id, sceneDate, 1000, "water"), coordinates: [[w, n], [e, n], [e, s], [w, s]] };
  })), [sceneDate, pond]);
  const edgeBounds = useMemo(() => featureBounds(edges), [edges]);
  const [why, setWhy] = useState("");
  const [panelTab, setPanelTab] = useState(null);
  const [seenRequest, setSeenRequest] = useState(panelRequest?.n);
  if (panelRequest && panelRequest.n !== seenRequest) { setSeenRequest(panelRequest.n); setPanelTab(panelRequest.tab); }
  const [settings, setSettings] = useState({ mode: "relative", opacity: 0.8 });
  const [savedBasemap, setBasemap] = usePersistent("perigee.map.basemap", "plain");
  const [configured, setConfigured] = useState(null);
  useEffect(() => {
    let live = true;
    if (typeof fetch !== "function") return undefined;
    fetch("/api/basemap/status").then((r) => (r.ok ? r.json() : {})).catch(() => ({}))
      .then((s) => { if (live) setConfigured(s); });
    return () => { live = false; };
  }, []);
  // A saved keyed choice falls back to Plain until the server confirms it is configured.
  const savedSpec = BASEMAPS.find((b) => b.id === savedBasemap);
  const basemap = savedSpec && !basemapBlocked(savedSpec, configured) ? savedBasemap : "plain";
  const base = BASEMAPS.find((b) => b.id === basemap);
  const [s2, setS2] = useState({ scenes: null, date: null, error: "", loading: false, note: "" });
  const [zoom, setZoom] = useState(3.5);
  const mapStyle = useMemo(() => basemapStyle(basemap, t.map, t.dark, s2.date), [basemap, t.map, t.dark, s2.date]);

  // Sentinel-2 dates for the current view (the catalogue is searched per view, not per site,
  // until Perigee folders carry their own bounds).
  function loadS2Dates() {
    const m = mapRef.current;
    if (!m) return;
    if (m.getZoom() < S2_MIN_ZOOM) {
      setS2((x) => ({ ...x, error: `Zoom in to a site (zoom ${S2_MIN_ZOOM} or closer) to list Sentinel-2 dates.` }));
      return;
    }
    const b = m.getBounds();
    const bbox = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map((v) => v.toFixed(5)).join(",");
    setS2((x) => ({ ...x, loading: true, error: "" }));
    fetch(`/api/basemap/s2/scenes?bbox=${bbox}`)
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || `Sentinel-2 dates failed (${r.status})`);
        return j;
      })
      .then((j) => {
        // Default to the latest fairly clear date; the user can pick any other.
        const best = j.scenes.find((s) => s.cloudMin <= 20) || j.scenes[0];
        setS2({
          scenes: j.scenes, date: best?.date || null, loading: false, note: j.cloudNote,
          error: j.scenes.length ? "" : `No Sentinel-2 dates under ${j.maxCloud} % cloud in the last ${j.days} days.`,
        });
      })
      .catch((e) => setS2((x) => ({ ...x, loading: false, error: e.message })));
  }
  const [overlays, setOverlays] = useState({});
  const [track, setTrack] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [view, setView] = useState(null);
  const scale = useMemo(() => scaleBar(view), [view]);
  const [panelH, startDrag] = usePersistentSize("perigee.map.panel", 240, 120, 480);
  const mapRef = useRef(null);
  const baseProduct = PRODUCTS.find((p) => p.id === productId);
  // Ponding's legend is the facilities themselves, in the colours their edges are drawn in.
  const product = showPond
    ? { ...baseProduct, legend: { ramp: "blocks", blocks: pond.facilities.map((f) => f.key), colors: pond.facilities.map((f) => f.color) },
        note: "Water edge from Sentinel-2 (optical): a cloudy date is not measured, never counted as dry. Small ponds may be missed." }
    : baseProduct;

  // Frame the outlines when they arrive or the date changes (a map call, not React state).
  useEffect(() => {
    if (edgeBounds) mapRef.current?.fitBounds(edgeBounds, { padding: 60, duration: 0, maxZoom: 16 });
  }, [edgeBounds]);
  const twoTracks = data.tracks.filter((x) => x.published).length >= 2;
  const tab = panelTab || { point: "Point", area: "Area", chart: "Chart" }[product.panel];
  const pinned = data.items.find((i) => i.id === selection.itemId) || null;
  const alarmed = data.items.find((i) => i.alarm?.triggered);
  const trackLabel = track ? data.tracks.find((x) => x.id === track)?.label : null;

  function onControl(name) {
    const m = mapRef.current;
    if (!m) return;
    if (name === "north") m.resetNorth();
    else if (name === "in") m.zoomIn();
    else if (name === "out") m.zoomOut();
    else if (edgeBounds || outlineBounds || data.bounds) m.fitBounds(edgeBounds || outlineBounds || data.bounds, { padding: 40 });
  }

  // A product this folder lacks is disabled and says why (owner's ACCEPTANCE-v9). Until a
  // folder publishes anything, every tab stays open so its empty state can explain itself.
  const anyLayer = !!(data.layers && Object.keys(data.layers).length) || !!pondViews;
  const lacks = (p) => {
    if (p.needsTwoTracks && !twoTracks) return `${p.label} needs two published tracks for this folder.`;
    if (!anyLayer) return "";
    if (p.id === "ponding") return pondViews ? "" : "Ponding is measured for tailings folders only.";
    return data.layers?.[p.id] ? "" : `${p.label} is not published for this folder yet.`;
  };
  const subTabs = PRODUCT_GROUPS.flatMap((g, gi) => [
    ...(gi > 0 ? ["|"] : []),
    ...g.map((p) => ({ id: p.id, label: p.label, disabled: !!lacks(p), badge: p.needsTwoTracks && !twoTracks ? "2 tracks" : null })),
  ]);

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      <div style={{ padding: "0 16px", borderBottom: `1px solid ${t.border}`, background: t.card, overflowX: "auto", flexShrink: 0 }}>
        <UnderlineTabs t={t} items={subTabs} value={productId}
          onChange={(id, disabled) => {
            const p = PRODUCTS.find((x) => x.id === id);
            if (disabled) setWhy(lacks(p));
            else { setProductId(id); setPanelTab(null); setWhy(""); }
          }} />
      </div>
      {alarmed && (
        <div style={{ background: t.err, color: "#fff", padding: "6px 16px", fontSize: 13, display: "flex", gap: 10, alignItems: "center" }}>
          Alarm · {alarmed.name} · {alarmed.alarm.text}
          <button style={{ ...btn(t), background: "transparent", color: "#fff", borderColor: "#fff", height: 24 }}>Acknowledge</button>
          <button style={{ ...btn(t, "text"), color: "#fff" }} onClick={onOpenAnalysis}>Open in Analysis</button>
        </div>
      )}
      {why && <div role="status" style={{ padding: "7px 16px", fontSize: 13, color: t.warnText, background: t.warnBg }}>{why}</div>}

      <div style={{ position: "relative", flex: 1, minHeight: 200, background: t.map }}>
        <Map
          ref={mapRef}
          initialViewState={folder?.outline ? { bounds: featureBounds({ features: [{ geometry: folder.outline }] }), fitBoundsOptions: { padding: 60 } } : { longitude: 118, latitude: -2, zoom: 3.5 }}
          mapStyle={mapStyle}
          maplibreLogo={false} attributionControl={false}
          onMouseMove={(e) => setCursor(e.lngLat)}
          onClick={(e) => onMapClick?.({ lng: e.lngLat.lng, lat: e.lngLat.lat })}
          cursor={build?.status === "ready" && tool === "Pin" ? "crosshair" : undefined}
          onZoomEnd={(e) => setZoom(e.viewState.zoom)}
          onMoveEnd={(e) => setView({ zoom: e.viewState.zoom, lat: e.viewState.latitude })}
          onLoad={(e) => { const c = e.target.getCenter(); setView({ zoom: e.target.getZoom(), lat: c.lat }); }}
        >
          {/* The published layer: a PNG on the build's WGS84 grid (nearest-neighbour, so a
              pixel on screen is a pixel that was measured). */}
          {data.layers?.[productId]?.url && data.bounds && (
            <Source key={productId} id="product" type="image" url={data.layers[productId].url}
              coordinates={[[data.bounds[0][0], data.bounds[1][1]], [data.bounds[1][0], data.bounds[1][1]], [data.bounds[1][0], data.bounds[0][1]], [data.bounds[0][0], data.bounds[0][1]]]}>
              <Layer id="product-raster" type="raster" paint={{ "raster-opacity": settings.opacity, "raster-resampling": "nearest", "raster-fade-duration": 0 }} />
            </Source>
          )}
          {/* The scene under the pond, and the measured water over it at the map's opacity. */}
          {sceneLayers.map((l) => (
            <React.Fragment key={`scene-${l.id}-${sceneDate}`}>
              <Source id={`scene-${l.id}`} type="image" url={l.url} coordinates={l.coordinates}>
                <Layer id={`scene-raster-${l.id}`} type="raster" paint={{ "raster-fade-duration": 0 }} />
              </Source>
              <Source id={`scene-water-${l.id}`} type="image" url={l.water} coordinates={l.coordinates}>
                <Layer id={`scene-water-raster-${l.id}`} type="raster" paint={{ "raster-fade-duration": 0, "raster-opacity": settings.opacity, "raster-resampling": "nearest" }} />
              </Source>
            </React.Fragment>
          ))}
          {crests && (
            <Source id="crests" type="geojson" data={crests}>
              <Layer id="crest-line" type="line" paint={{ "line-color": "#E0A526", "line-width": 3 }} />
            </Source>
          )}
          {spokes && (
            <Source id="narrowest" type="geojson" data={spokes}>
              <Layer id="narrowest-line" type="line" paint={{ "line-color": "#E5484D", "line-width": 3 }} />
            </Source>
          )}
          {pinPoints && (
            <Source id="pins" type="geojson" data={pinPoints}>
              <Layer id="pins-dot" type="circle" paint={{ "circle-radius": ["case", ["==", ["get", "on"], 1], 7, 5], "circle-color": ["get", "color"], "circle-stroke-color": "#fff", "circle-stroke-width": 2 }} />
            </Source>
          )}
          {outlines && (
            <Source id="folder-outlines" type="geojson" data={outlines}>
              <Layer id="folder-outline" type="line" paint={{ "line-color": ["get", "color"], "line-width": 2, "line-dasharray": [2, 1.5] }} />
            </Source>
          )}
          {edges && (
            <Source id="pond-edges" type="geojson" data={edges}>
              <Layer id="pond-fill" type="fill" paint={{ "fill-color": ["get", "color"], "fill-opacity": 0.3 * settings.opacity / 0.8 }} />
              <Layer id="pond-line" type="line" paint={{ "line-color": ["get", "color"], "line-width": 2 }} />
            </Source>
          )}
        </Map>
        {basemap === "s2" && s2.date && zoom < S2_MIN_ZOOM && (
          <div style={{ position: "absolute", bottom: 12, left: "50%", transform: "translateX(-50%)", padding: "4px 10px", borderRadius: 6, background: t.chip, color: "#fff", fontSize: 12 }}>
            Zoom in to see Sentinel-2 imagery
          </div>
        )}
        <div style={{ position: "absolute", top: 12, left: 12, height: 26, padding: "0 10px", borderRadius: 6, background: t.chip, color: "#fff", display: "flex", alignItems: "center", fontSize: 12, fontWeight: 600 }}>
          {showPond ? (sceneDate ? `Sentinel-2 · ${sceneDate} · water as measured` : pondDate ? `Water edge · ${pondDate}` : "No water edge yet")
            : build?.status === "ready" && (productId === "velocity" || productId === "signal")
              ? `${build.meta.dates[0]} → ${build.meta.dates.at(-1)} · ${build.meta.dates.length} passes`
              : selection.cursor || "No pass selected"}
        </div>
        <div style={{ position: "absolute", top: 12, right: 12, display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={ctlCard(t)}>
            <button aria-label="Reset to north" title="Reset to north" style={ctlBtn(t)} onClick={() => onControl("north")}>
              <FiNavigation size={12} color={t.err} /><span style={{ fontSize: 9, fontWeight: 700, lineHeight: 1 }}>N</span>
            </button>
          </div>
          <div style={ctlCard(t)}>
            <button aria-label="Zoom in" title="Zoom in" style={{ ...ctlBtn(t), borderBottom: `1px solid ${t.border2}` }} onClick={() => onControl("in")}>+</button>
            <button aria-label="Zoom out" title="Zoom out" style={ctlBtn(t)} onClick={() => onControl("out")}>−</button>
          </div>
          <div style={ctlCard(t)}>
            <button aria-label="Fit to block" title="Fit to block" style={ctlBtn(t)} onClick={() => onControl("fit")}><FiMaximize size={15} /></button>
          </div>
          <Legend t={t} product={product} settings={settings} setSettings={setSettings} hasReference={!!data.context?.reference} />
        </div>
        {showPond && !edges && !sceneDate && (
          <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", pointerEvents: "none", color: t.sub, fontSize: 14, textAlign: "center" }}>
            {pondViews.dates.length ? "No water edge outline stored yet. The measured areas are in the chart below." : "No water area measured yet."}
          </div>
        )}
        {!showPond && !data.layers?.[productId] && (
          <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", pointerEvents: "none", color: t.sub, fontSize: 14 }}>
            {folder && !folder.legacy
              ? build?.status === "ready"
                ? `${product.label} is not published by this build yet. Velocity and Signal quality are.`
                : `No ${product.label.toLowerCase()} layer yet. It appears when the folder's time series is built (Manage).`
              : `No ${product.label.toLowerCase()} layer yet. Perigee data is not connected.`}
          </div>
        )}
      </div>

      {/* Map bar */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, height: 48, padding: "0 14px", background: t.card, borderTop: `1px solid ${t.border}`, fontSize: 13, flexShrink: 0 }}>
        <Dropdown t={t} label={trackLabel || "Track"}>
          {(close) => data.tracks.length === 0 ? <div style={{ color: t.sub, padding: 8 }}>No tracks yet</div> :
            data.tracks.map((x) => (
              <div key={x.id} style={{ padding: 8, borderRadius: 6, cursor: "pointer" }} onClick={() => { setTrack(x.id); close(); }}>
                {x.label}{!x.published && <span style={{ color: t.sub }}> · unpublished</span>}
              </div>
            ))}
        </Dropdown>
        {product.relative && (
          <Segmented t={t} size="sm" value={settings.mode} onChange={(mode) => setSettings({ ...settings, mode })}
            options={[["relative", "Relative"], ["absolute", "Absolute", !data.context?.reference, "Needs a reference point for this folder"]]} />
        )}
        <label style={{ display: "flex", alignItems: "center", gap: 10, color: t.sub }}>Opacity
          <input type="range" min={0} max={1} step={0.05} value={settings.opacity} style={{ width: 100, accentColor: t.accentFill }}
            onChange={(e) => setSettings({ ...settings, opacity: Number(e.target.value) })} />
          <span style={{ width: 34 }}>{Math.round(settings.opacity * 100)}%</span>
        </label>
        <span style={{ flex: 1 }} />
        {basemap === "s2" && (
          <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
            {s2.loading ? <span style={{ color: t.sub }}>Finding Sentinel-2 dates…</span> : s2.scenes?.length ? (
              <select aria-label="Sentinel-2 date" title={s2.note} value={s2.date || ""} style={inputStyle(t)}
                onChange={(e) => setS2({ ...s2, date: e.target.value })}>
                {s2.scenes.map((s) => (
                  <option key={s.date} value={s.date}>
                    {s.date} · cloud {s.cloudMin === s.cloudMax ? s.cloudMin : `${s.cloudMin}–${s.cloudMax}`} %
                  </option>
                ))}
              </select>
            ) : null}
            {s2.error && <span role="status" style={{ color: t.warn, fontSize: 12, maxWidth: 280 }}>{s2.error}</span>}
            {!s2.loading && (
              <button style={btn(t, "text")} title="Search Sentinel-2 dates for the area on screen" onClick={loadS2Dates}>
                {s2.scenes ? "Dates for this view" : "Load dates"}
              </button>
            )}
          </span>
        )}
        <Dropdown t={t} align="right" label={<span>Basemap: <b>{base.label}</b></span>}>
          {(close) => BASEMAPS.map((b) => {
            const blocked = basemapBlocked(b, configured);
            return (
              <div key={b.id} role="option" aria-selected={b.id === basemap} aria-disabled={!!blocked}
                style={{ padding: 8, borderRadius: 6, cursor: blocked ? "not-allowed" : "pointer", color: blocked ? t.faint : t.text, background: b.id === basemap ? t.accentSoft : "transparent", maxWidth: 300 }}
                onClick={() => {
                  if (blocked) return;
                  setBasemap(b.id);
                  close();
                  if (b.id === "s2" && !s2.scenes) loadS2Dates();
                }}>
                {b.label}{b.note && <span style={{ color: t.sub }}> · {b.note}</span>}
                <div style={{ fontSize: 11, color: t.sub, marginTop: 2 }}>
                  {blocked || `${b.date}${b.exportable ? "" : " Never included in exports."}`}
                </div>
              </div>
            );
          })}
        </Dropdown>
        {scale && (
          <span data-testid="scale-bar" title="Ratio at 96 dpi" style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11 }}>
            <span style={{ width: scale.px, height: 4, border: `1.5px solid ${t.text}`, borderTop: "none" }} />
            {scale.label} · {scale.ratio}
          </span>
        )}
      </div>
      {/* Status bar: track · passes · period · basemap credit (a licence condition, so it stays
          visible) · cursor. */}
      <div style={{ display: "flex", gap: 10, padding: "2px 14px 4px", fontSize: 10.5, color: t.sub, background: t.card, flexShrink: 0, whiteSpace: "nowrap", overflow: "hidden" }}>
        {trackLabel || data.tracks[0]?.label ? <span>{trackLabel || data.tracks[0].label}</span> : null}
        {data.passes.length > 0 && <span>{data.passes.length} passes · {data.passes[0].date} → {data.passes.at(-1).date}</span>}
        <span data-testid="basemap-credit" style={{ marginLeft: "auto", overflow: "hidden", textOverflow: "ellipsis" }}>
          {basemap === "s2" && s2.date ? `Sentinel-2 L2A, ${s2.date} · ` : ""}{base.attribution}
        </span>
        {cursor && <span>{cursor.lat.toFixed(5)}, {cursor.lng.toFixed(5)}</span>}
      </div>

      {/* Bottom panel */}
      <div style={{ display: "flex", flexDirection: "column", height: panelH, background: t.card, borderTop: `1px solid ${t.border}`, flexShrink: 0 }}>
        <div style={{ height: 44, display: "flex", alignItems: "center", borderBottom: `1px solid ${t.border}`, padding: "0 10px" }}>
          <Segmented t={t} value={tab} onChange={setPanelTab} options={PANEL_TABS} />
          <span onMouseDown={startDrag} title="Drag to resize" style={{ marginLeft: "auto", fontSize: 12, color: t.sub, cursor: "row-resize", userSelect: "none" }}>Panel height ⌄</span>
        </div>
        <div style={{ flex: 1, display: "flex", gap: 18, padding: "14px 18px", overflow: "auto", fontSize: 13, minHeight: 0 }}>
          {tab === "Layers" ? (
            <div style={{ flex: 1 }}>
              <p style={{ margin: "0 0 4px", fontWeight: 600 }}>Layers</p>
              {OVERLAYS.map((o) => (
                <div key={o} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 0", borderBottom: `1px solid ${t.border}` }}>
                  <span>{o}</span>
                  <Switch t={t} label={o} checked={!!overlays[o]} onChange={(v) => setOverlays({ ...overlays, [o]: v })} />
                </div>
              ))}
            </div>
          ) : tab === "About this layer" ? (
            <div style={{ flex: 1, color: t.sub, lineHeight: 1.55 }}>
              <b style={{ color: t.text }}>{product.label}</b>
              {product.legend.unit ? ` · ${product.legend.unit}` : ""}. Line of sight; positive = motion toward the satellite.
              {product.relative && " Relative to the block median unless a reference point is set."} {product.note || ""}
            </div>
          ) : tab === "Chart" && showPond ? (
            <>
              <div style={{ flex: 1.6, minWidth: 0, display: "flex", flexDirection: "column" }}>
                <div style={{ flex: 1, minHeight: 120 }}><PondChart t={t} views={pondViews} facilities={pond.facilities} /></div>
                {pondViews.rainSource && <div style={{ fontSize: 11, color: t.sub }}>Rainfall: {pondViews.rainSource}</div>}
              </div>
              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8, minWidth: 220 }}>
                <ValueList t={t} rows={pondViews.latest.flatMap(({ f, measured, beach }) => [
                  [f.key,
                    measured ? `${Number(measured.area_ha).toFixed(1)} ha${measured.area_uncertainty_ha != null ? ` ± ${Number(measured.area_uncertainty_ha).toFixed(1)}` : ""} · ${measured.date}` : null,
                    f.color],
                  ...(beach ? [[`${f.key} · narrowest beach`, `${Number(beach.beach_min_m).toFixed(0)} m ± ${Number(beach.beach_uncertainty_m).toFixed(0)} · ${beach.date}`]] : []),
                ])} />
                <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button style={btn(t)} onClick={onPondDetails}>Pond details ›</button>
                  {onMeasureNow && <button style={btn(t)} disabled={/^Measuring/.test(measureStatus)} onClick={onMeasureNow}>Measure now</button>}
                </span>
                {measureStatus && <span role="status" style={{ fontSize: 12, color: t.sub }}>{measureStatus}</span>}
              </div>
            </>
          ) : tab === "Chart" ? (
            <div style={{ flex: 1, color: t.sub }}>{product.chart ? `Chart: ${product.chart}.` : "Chart of the selected item."} No data yet.</div>
          ) : (
            <>
              <div style={{ flex: 1.4, color: t.sub, borderBottom: pinned?.series ? "none" : `1px dashed ${t.border2}`, minHeight: 80, display: "flex", flexDirection: "column" }}>
                {pinned?.series ? (
                  <>
                    <span style={{ fontSize: 12 }}>Displacement, mm, line of sight · positive = toward the satellite · relative to {pinned.series[0]?.date}</span>
                    <div style={{ flex: 1, minHeight: 90 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart data={pinned.series}>
                          <CartesianGrid stroke={t.border} vertical={false} />
                          <XAxis dataKey="date" stroke={t.sub} fontSize={11} tickLine={false} axisLine={false} minTickGap={24} />
                          <YAxis stroke={t.sub} fontSize={11} tickLine={false} axisLine={false} width={40} />
                          <Tooltip contentStyle={{ background: t.card, border: `1px solid ${t.border2}`, borderRadius: 8, fontSize: 12 }} />
                          <Line dataKey="value" name="mm" stroke={pinned.color || t.err} strokeWidth={1.75} dot={{ r: 2 }} connectNulls={false} />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </>
                ) : pinned ? pinned.name : build?.status === "ready"
                  ? "Click the map with Pin to read a point's velocity and displacement series."
                  : `Pin a ${tab === "Area" ? "area" : "point"} on the map to see its series.`}
                {product.rain && <div style={{ marginTop: 6 }}>Daily rainfall (ERA5, source stated) is drawn under the series.</div>}
              </div>
              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 8 }}>
                <span style={{ color: t.sub, fontSize: 12 }}>{pinned ? `Pin · ${pinned.name}` : "Pin · –"}</span>
                <ValueList t={t} rows={[
                  ["Rate, whole period", pinned?.velocity != null ? `${pinned.velocity} mm/yr` : null],
                  ["Rate, recent", pinned?.recent != null ? `${pinned.recent} mm/yr` : null],
                  ["Signal quality", pinned?.signal ?? null],
                  ["Passes", pinned?.passes ?? null],
                ]} />
                <AlarmBox t={t} item={pinned} onOpenAnalysis={onOpenAnalysis} />
              </div>
            </>
          )}
          <div style={{ width: 300, flexShrink: 0 }}>
            <div style={{ background: t.warnBg, color: t.warnText, borderRadius: 12, padding: "12px 16px", lineHeight: 1.5 }}>
              {product.note || "Preliminary · not validated against survey. Rates are relative to the block median; fast ground is a lower bound."}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
