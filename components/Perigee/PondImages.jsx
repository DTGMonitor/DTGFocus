"use client";
import React, { useEffect, useState } from "react";
import { inputStyle } from "./theme";
import { signImages } from "./pond";
import { KIND_LABEL } from "@/lib/water/images";

/**
 * The water body images for one date (True colour, False colour, MNDWI), from water_images.
 * The files are private ('Insar' bucket): only the chosen date is signed, for ten minutes.
 */
const KINDS = ["true_color", "false_color", "mndwi"];

export default function PondImages({ t, images, dates }) {
  const [picked, setPicked] = useState("");
  const date = dates.includes(picked) ? picked : dates.at(-1) || "";
  const [signed, setSigned] = useState({ date: "", urls: {} });
  const [zoom, setZoom] = useState(null);

  useEffect(() => {
    if (!date) return undefined;
    let live = true;
    signImages(images.filter((i) => i.date === date)).then((urls) => { if (live) setSigned({ date, urls }); });
    return () => { live = false; };
  }, [date, images]);

  if (!dates.length) return <div style={{ color: t.sub, fontSize: 13 }}>No images yet.</div>;
  const urls = signed.date === date ? signed.urls : {};
  const has = new Set(images.filter((i) => i.date === date).map((i) => i.kind));

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
        <select aria-label="Image date" value={date} onChange={(e) => setPicked(e.target.value)} style={inputStyle(t)}>
          {[...dates].reverse().map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <span style={{ color: t.sub, fontSize: 12 }}>{dates.length} dates · Sentinel-2</span>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
        {KINDS.map((k) => (
          <figure key={k} style={{ margin: 0 }}>
            <div style={{ aspectRatio: "4 / 3", background: t.map, borderRadius: 8, overflow: "hidden", display: "grid", placeItems: "center", color: t.sub, fontSize: 12, cursor: urls[k] ? "zoom-in" : "default" }}
              onClick={() => urls[k] && setZoom({ url: urls[k], label: `${KIND_LABEL[k]} · ${date}` })}>
              {urls[k] ? <img src={urls[k]} alt={`${KIND_LABEL[k]} ${date}`} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
                : has.has(k) ? "Loading…" : "None for this date"}
            </div>
            <figcaption style={{ fontSize: 12, color: t.sub, marginTop: 4 }}>{KIND_LABEL[k]}</figcaption>
          </figure>
        ))}
      </div>
      {zoom && (
        <div role="dialog" aria-label={zoom.label} onClick={() => setZoom(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.7)", display: "grid", placeItems: "center", zIndex: 60, cursor: "zoom-out" }}>
          <figure style={{ margin: 0, maxWidth: "90vw", maxHeight: "90vh" }}>
            <img src={zoom.url} alt={zoom.label} style={{ maxWidth: "90vw", maxHeight: "84vh", objectFit: "contain" }} />
            <figcaption style={{ color: "#fff", fontSize: 13, marginTop: 6, textAlign: "center" }}>{zoom.label}</figcaption>
          </figure>
        </div>
      )}
    </>
  );
}
