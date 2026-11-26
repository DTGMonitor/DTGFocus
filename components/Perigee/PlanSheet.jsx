"use client";
import React, { useState } from "react";
import { btn, inputStyle } from "./theme";
import { Segmented } from "./ui";

/**
 * Plan update options: track, resolution, pairing. "Get price" asks the server, which finds
 * the bursts and has HyP3 price the pairs. Nothing is sent from here; the cost sheet (typed
 * total) follows.
 */
export default function PlanSheet({ t, folder, planning, onPlan, onCancel }) {
  const tracks = folder.coverage?.tracks || [];
  const [track, setTrack] = useState(tracks[0]?.id || "");
  const [looks, setLooks] = useState("5x1");
  const [depth, setDepth] = useState(2);
  const busy = planning.status === "loading";
  const lab = { display: "flex", flexDirection: "column", gap: 6, fontSize: 12, color: t.sub };
  return (
    <div role="dialog" aria-label="Plan update" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.3)", display: "grid", placeItems: "center", zIndex: 50 }}>
      <div style={{ background: t.card, borderRadius: 18, boxShadow: t.pop, width: 480, padding: 24, color: t.text, display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ fontSize: 18, fontWeight: 600 }}>Plan update · {folder.name}</div>
        {!tracks.length ? <div style={{ color: t.warn, fontSize: 13 }}>This folder has no Sentinel-1 track, so there is nothing to process.</div> : (
          <>
            <label style={lab}>Track
              <select aria-label="Track" value={track} onChange={(e) => setTrack(e.target.value)} style={{ ...inputStyle(t), height: 32 }}>
                {tracks.map((x) => <option key={x.id} value={x.id}>Track {x.path} · {x.direction} · {x.passes} passes</option>)}
              </select>
            </label>
            <div style={lab}>Resolution
              <Segmented t={t} size="sm" value={looks} onChange={setLooks} options={[["5x1", "20 m"], ["10x2", "40 m"], ["20x4", "80 m"]]} />
              <span>20 m is the finest and costs most per pair; 40 m and 80 m are cheaper and smoother.</span>
            </div>
            <div style={lab}>Pairing
              <Segmented t={t} size="sm" value={depth} onChange={setDepth} options={[[2, "Each pass with the next 2"], [3, "Next 3"]]} />
              <span>More pairs make a sturdier time series and cost more.</span>
            </div>
          </>
        )}
        {planning.status === "error" && <div role="status" style={{ color: t.err, fontSize: 13 }}>{planning.error}</div>}
        <div style={{ fontSize: 12, color: t.sub, lineHeight: 1.5 }}>Getting the price spends nothing: HyP3 checks and prices the pairs without running them.</div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button style={btn(t, "ghost")} onClick={onCancel}>Cancel</button>
          <button style={{ ...btn(t, "primary"), opacity: track && !busy ? 1 : 0.45 }} disabled={!track || busy} onClick={() => onPlan({ track, looks, depth })}>
            {busy ? "Finding bursts and pricing…" : "Get price"}
          </button>
        </div>
      </div>
    </div>
  );
}
