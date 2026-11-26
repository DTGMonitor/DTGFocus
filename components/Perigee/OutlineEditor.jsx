"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import Map, { Source, Layer } from "react-map-gl/maplibre";
import "maplibre-gl/dist/maplibre-gl.css";
import { FiRotateCcw, FiTrash2, FiUpload } from "react-icons/fi";
import { btn } from "./theme";
import { Segmented } from "./ui";
import { basemapStyle } from "./basemaps";
import { lineLengthM, lineProblem, outlineProblem, polygonAreaHa, polygonBounds, polygonFromVertices } from "@/lib/perigee/geo";

/**
 * Drawing or uploading one outline: click corners on the map, or upload a GeoJSON polygon;
 * Undo and Clear. Used by the New folder wizard and by the folder and pond editors.
 *
 * `initial` (an existing outline) is shown as the current outline until it is cleared or
 * replaced; `reference` (e.g. the folder outline while drawing a pond) is drawn dashed for
 * orientation and is never part of the result. Every change is reported through
 * `onChange(geometry | null)` - from the handlers, never from an effect.
 */

/** The first Polygon in an uploaded GeoJSON (Feature, FeatureCollection, geometry, MultiPolygon). */
export function firstPolygon(gj) {
  if (!gj) return null;
  if (gj.type === "FeatureCollection") { for (const f of gj.features || []) { const p = firstPolygon(f); if (p) return p; } return null; }
  if (gj.type === "Feature") return firstPolygon(gj.geometry);
  if (gj.type === "Polygon") return { type: "Polygon", coordinates: gj.coordinates.map((r) => r.map(([x, y]) => [x, y])) };
  if (gj.type === "MultiPolygon" && gj.coordinates[0]) return { type: "Polygon", coordinates: gj.coordinates[0].map((r) => r.map(([x, y]) => [x, y])) };
  return null;
}

/** The first line in an uploaded GeoJSON (LineString / MultiLineString, or a polygon's outer ring). */
export function firstLine(gj) {
  if (!gj) return null;
  if (gj.type === "FeatureCollection") { for (const f of gj.features || []) { const l = firstLine(f); if (l) return l; } return null; }
  if (gj.type === "Feature") return firstLine(gj.geometry);
  if (gj.type === "LineString" || gj.type === "MultiLineString") return { type: gj.type, coordinates: gj.coordinates };
  if (gj.type === "Polygon") return { type: "LineString", coordinates: gj.coordinates[0] };
  return null;
}

/** The extent of any geometry the editor shows, for framing the map. */
function boundsOf(g) {
  if (!g) return null;
  const pts = g.type === "Polygon" ? g.coordinates[0] : g.type === "LineString" ? g.coordinates : g.type === "MultiLineString" ? g.coordinates.flat() : [];
  return pts.length ? polygonBounds({ type: "Polygon", coordinates: [pts] }) : null;
}

export default function OutlineEditor({ t, initial = null, reference = null, onChange, sidebar = null, hint = "", flyTo = null, height = "100%", mode = "polygon" }) {
  const line = mode === "line";
  const [vertices, setVertices] = useState([]);
  const [fixed, setFixed] = useState(initial); // an existing or uploaded outline
  const [uploadError, setUploadError] = useState("");
  const [base, setBase] = useState("s2cloudless");
  const [hasSatellite, setHasSatellite] = useState(false);
  const mapRef = useRef(null);
  const fileRef = useRef(null);

  useEffect(() => {
    let live = true;
    fetch("/api/basemap/status").then((r) => (r.ok ? r.json() : {})).then((s) => { if (live) setHasSatellite(!!s.mapbox); }).catch(() => {});
    return () => { live = false; };
  }, []);
  // Follow the caller's "go to" (e.g. the chosen site): a map call, not React state.
  useEffect(() => {
    if (flyTo?.center) mapRef.current?.flyTo({ center: flyTo.center, zoom: flyTo.zoom ?? 13, duration: 800 });
  }, [flyTo]);

  const fromVertices = (v) => (line ? (v.length >= 2 ? { type: "LineString", coordinates: v } : null) : polygonFromVertices(v));
  const outline = fixed || fromVertices(vertices);
  const problem = line ? lineProblem(outline) : outlineProblem(outline);
  const sizeText = !outline || problem ? "" : line ? `Crest: ${Math.round(lineLengthM(outline)).toLocaleString()} m long` : `Outline: ${polygonAreaHa(outline).toLocaleString(undefined, { maximumFractionDigits: 1 })} ha`;
  const report = (v, f) => onChange?.(f || fromVertices(v));

  const startBounds = boundsOf(initial) || boundsOf(reference);
  const mapStyle = useMemo(() => basemapStyle(base, t.map, t.dark), [base, t.map, t.dark]);
  const drawn = useMemo(() => ({
    type: "FeatureCollection",
    features: [
      ...(outline ? [{ type: "Feature", properties: {}, geometry: outline }] : []),
      ...(!fixed && vertices.length > 1 && vertices.length < 3 ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: vertices } }] : []),
      ...(!fixed ? vertices.map((v) => ({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: v } })) : []),
    ],
  }), [outline, fixed, vertices]);

  const onUpload = async (file) => {
    try {
      const text = await new Promise((ok, fail) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result)); r.onerror = () => fail(new Error("the file could not be read"));
        r.readAsText(file);
      });
      const poly = line ? firstLine(JSON.parse(text)) : firstPolygon(JSON.parse(text));
      if (!poly) throw new Error(line ? "no line in that file" : "no polygon in that file");
      setFixed(poly); setVertices([]); setUploadError("");
      report([], poly);
      const b = boundsOf(poly);
      if (b) mapRef.current?.fitBounds(b, { padding: 60, duration: 600 });
    } catch (e) { setUploadError(`Could not read the outline: ${e.message}. Upload a GeoJSON polygon.`); }
  };

  const lab = { display: "flex", flexDirection: "column", gap: 8, fontSize: 12, color: t.sub };
  return (
    <div style={{ flex: 1, display: "flex", minHeight: 0, height }}>
      <div style={{ width: 320, padding: 16, display: "flex", flexDirection: "column", gap: 14, overflow: "auto", background: t.card, borderRight: `1px solid ${t.border}` }}>
        {sidebar}
        <div style={lab}>{line ? "Crest line" : "Outline"}
          <span style={{ color: t.text, fontSize: 12, lineHeight: 1.5 }}>
            {fixed ? `The ${line ? "line" : "outline"} shown is the current one. Clear it to draw a new one, or upload a replacement.`
              : line ? "Click along the top of the embankment, or upload a GeoJSON line." : "Click the map to add corners, or upload a GeoJSON polygon."} {hint}
          </span>
          <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button style={btn(t)} disabled={!vertices.length} onClick={() => { const v = vertices.slice(0, -1); setVertices(v); report(v, null); }}><FiRotateCcw size={13} />Undo</button>
            <button style={btn(t)} disabled={!vertices.length && !fixed} onClick={() => { setVertices([]); setFixed(null); report([], null); }}><FiTrash2 size={13} />Clear</button>
            <button style={btn(t)} onClick={() => fileRef.current?.click()}><FiUpload size={13} />Upload</button>
            <input ref={fileRef} type="file" accept=".geojson,.json,application/geo+json,application/json" hidden
              onChange={(e) => { const f = e.target.files?.[0]; if (f) onUpload(f); e.target.value = ""; }} />
          </span>
          {uploadError && <span role="alert" style={{ fontSize: 12, color: t.err }}>{uploadError}</span>}
          <span role="status" style={{ fontSize: 12, color: problem ? t.warn : t.ok }}>
            {problem || sizeText}
          </span>
        </div>
      </div>
      <div style={{ flex: 1, position: "relative", minHeight: 280 }}>
        <Map ref={mapRef} mapStyle={mapStyle} maplibreLogo={false} attributionControl={false} doubleClickZoom={false}
          initialViewState={startBounds ? { bounds: startBounds, fitBoundsOptions: { padding: 60 } } : { longitude: 118, latitude: -2, zoom: 3.5 }}
          cursor={fixed ? "grab" : "crosshair"}
          onClick={(e) => { if (fixed) return; const v = [...vertices, [Number(e.lngLat.lng.toFixed(6)), Number(e.lngLat.lat.toFixed(6))]]; setVertices(v); report(v, null); }}>
          {reference && (
            <Source id="reference" type="geojson" data={{ type: "Feature", properties: {}, geometry: reference }}>
              <Layer id="reference-line" type="line" paint={{ "line-color": line ? "#3FB8C8" : "#E0A526", "line-width": 1.5, "line-dasharray": [2, 1.5] }} />
            </Source>
          )}
          <Source id="draw" type="geojson" data={drawn}>
            <Layer id="draw-fill" type="fill" filter={["==", ["geometry-type"], "Polygon"]} paint={{ "fill-color": "#3FB8C8", "fill-opacity": 0.2 }} />
            <Layer id="draw-line" type="line" filter={["!=", ["geometry-type"], "Point"]} paint={{ "line-color": line ? "#E0A526" : "#3FB8C8", "line-width": line ? 3 : 2 }} />
            <Layer id="draw-pts" type="circle" filter={["==", ["geometry-type"], "Point"]} paint={{ "circle-radius": 4, "circle-color": "#fff", "circle-stroke-color": "#0B6E78", "circle-stroke-width": 2 }} />
          </Source>
        </Map>
        <div style={{ position: "absolute", top: 12, left: 12 }}>
          <Segmented t={t} size="sm" value={base} onChange={setBase}
            options={[["s2cloudless", "Sentinel-2 cloudless"], ["satellite", "Satellite", !hasSatellite, "Not configured"], ["plain", "Plain"]]} />
        </div>
        <div style={{ position: "absolute", bottom: 6, right: 10, fontSize: 10.5, color: t.sub, background: t.card, padding: "1px 6px", borderRadius: 4 }}>
          {base === "satellite" ? "© Mapbox © Maxar" : base === "s2cloudless" ? "Sentinel-2 cloudless 2016 by EOX (CC BY 4.0)" : ""}
        </div>
      </div>
    </div>
  );
}
