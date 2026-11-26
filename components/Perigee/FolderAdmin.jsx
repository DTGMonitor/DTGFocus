"use client";
import React, { useEffect, useState } from "react";
import { FiEdit2, FiPlus, FiTrash2 } from "react-icons/fi";
import { supabase } from "@/lib/supabaseClient";
import { btn, cardStyle, inputStyle } from "./theme";
import { ValueList } from "./ui";
import OutlineEditor from "./OutlineEditor";
import { lineLengthM, lineProblem, outlineProblem, polygonAreaHa } from "@/lib/perigee/geo";
import { CREST_WORDS, widthUncertainty } from "@/lib/perigee/beach";

/**
 * Changing a folder after it is made (admins), in Manage → Area & processing:
 *   - Edit area & period: name, outline, period. A new outline or period re-runs the
 *     Sentinel-1 coverage search, so the tracks and passes stay true to the folder.
 *   - Ponds (tailings folders): add one with its own outline, edit, delete. A redrawn
 *     outline re-measures that pond's automatic areas; hand-entered months are kept.
 *   - Delete folder: everything under it, after its name is typed.
 * Nothing here spends ASF credits.
 */
const today = () => new Date().toISOString().slice(0, 10);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const KIND = { wall: "Pit wall", dump: "Dump", tsf: "Tailings (TSF)" };

async function searchCoverage(geometry, start, end) {
  const r = await fetch("/api/perigee/s1/search", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ geometry, start, end }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Coverage search failed (${r.status})`);
  return j;
}

async function measure(folderId, facilityId, reset) {
  const r = await fetch("/api/perigee/pond/measure", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ folderId, facilityId, reset, days: 180 }) });
  const j = await r.json().catch(() => ({}));
  const p = j.ponds?.[0];
  if (!r.ok) return `Measuring did not run: ${j.error || r.status}. It will run tonight.`;
  return p?.ok ? `${p.measured ?? 0} of ${p.dates} Sentinel-2 dates in the last 180 days were clear enough to measure.` : `Measuring failed: ${p?.error}`;
}

/** A large sheet: the outline editor with the fields in its sidebar. */
function Sheet({ t, title, children, footer }) {
  return (
    <div role="dialog" aria-label={title} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.35)", display: "grid", placeItems: "center", zIndex: 55 }}>
      <div style={{ width: "min(1100px, 94vw)", height: "min(720px, 90vh)", background: t.card, color: t.text, borderRadius: 18, boxShadow: t.pop, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ padding: "14px 20px", fontSize: 17, fontWeight: 600, borderBottom: `1px solid ${t.border}` }}>{title}</div>
        <div style={{ flex: 1, display: "flex", minHeight: 0 }}>{children}</div>
        <div style={{ padding: "12px 20px", borderTop: `1px solid ${t.border}`, display: "flex", gap: 10, alignItems: "center" }}>{footer}</div>
      </div>
    </div>
  );
}

export function EditFolderSheet({ t, folder, hasProcessing, onClose, onSaved }) {
  const [name, setName] = useState(folder.name);
  const [outline, setOutline] = useState(folder.outline);
  const [start, setStart] = useState(folder.periodStart || "");
  const [end, setEnd] = useState(folder.periodEnd || "");
  const [state, setState] = useState({ status: "idle" });
  const outlineChanged = !same(outline, folder.outline);
  const periodChanged = start !== (folder.periodStart || "") || end !== (folder.periodEnd || "");
  const problem = outlineProblem(outline) || (!name.trim() ? "Name the folder." : !start ? "Choose a start date." : end && end < start ? "The period ends before it starts." : "");
  const changed = outlineChanged || periodChanged || name.trim() !== folder.name;
  const lab = { display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: t.sub };
  const inp = { ...inputStyle(t), height: 32, fontSize: 13 };

  const save = async () => {
    setState({ status: "saving" });
    try {
      const patch = { name: name.trim(), outline, period_start: start, period_end: end || null, updated_at: new Date().toISOString() };
      if (outlineChanged || periodChanged) {
        const cov = await searchCoverage(outline, start, end || today());
        patch.coverage = { searchedAt: cov.searchedAt, start, end: end || null, tracks: cov.tracks };
      }
      const { error } = await supabase.from("perigee_folders").update(patch).eq("id", folder.id);
      if (error) throw new Error(/duplicate|unique/i.test(error.message) ? "Another folder on this site already has that name." : error.message);
      onSaved();
    } catch (e) { setState({ status: "error", error: e.message }); }
  };

  return (
    <Sheet t={t} title={`Edit area & period · ${folder.name}`}
      footer={(
        <>
          {state.status === "error" && <span role="status" style={{ color: t.err, fontSize: 13 }}>{state.error}</span>}
          {!state.error && problem && <span style={{ color: t.warn, fontSize: 13 }}>{problem}</span>}
          <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
            <button style={btn(t, "ghost")} onClick={onClose} disabled={state.status === "saving"}>Cancel</button>
            <button style={btn(t, "primary")} disabled={!changed || !!problem || state.status === "saving"} onClick={save}>
              {state.status === "saving" ? (outlineChanged || periodChanged ? "Checking coverage and saving…" : "Saving…") : "Save"}
            </button>
          </span>
        </>
      )}>
      <OutlineEditor t={t} initial={folder.outline} onChange={setOutline}
        sidebar={(
          <>
            <label style={lab}>Folder name<input aria-label="Folder name" style={inp} value={name} onChange={(e) => setName(e.target.value)} /></label>
            <div style={{ display: "flex", gap: 10 }}>
              <label style={{ ...lab, flex: 1 }}>From<input aria-label="From" type="date" style={inp} value={start} max={today()} onChange={(e) => setStart(e.target.value)} /></label>
              <label style={{ ...lab, flex: 1 }}>To<input aria-label="To" type="date" style={inp} value={end} max={today()} onChange={(e) => setEnd(e.target.value)} /></label>
            </div>
            <span style={{ fontSize: 12, color: t.sub }}>Leave To empty for an ongoing folder.</span>
            {hasProcessing && outlineChanged && (
              <div style={{ background: t.warnBg, color: t.warnText, borderRadius: 8, padding: "8px 10px", fontSize: 12, lineHeight: 1.5 }}>
                Pairs already processed were cut to the old outline plus 1.5 km. Ground of the new outline outside that is not measured until new pairs are processed.
              </div>
            )}
            {folder.kind === "tsf" && <div style={{ fontSize: 12, color: t.sub }}>This is the folder&apos;s area for movement. Each pond keeps its own outline (Ponds, below).</div>}
          </>
        )} />
    </Sheet>
  );
}

export function PondSheet({ t, folder, pond, nextOrder, onClose, onSaved }) {
  const editing = !!pond;
  const [typedName, setName] = useState(pond?.key || "");
  // Ponds on this site that belong to no folder (the hand-entered history, e.g. Telfer's
  // TSF 7 and TSF 8). Adding one continues its history instead of starting a duplicate.
  const [legacy, setLegacy] = useState([]);
  const [adopt, setAdopt] = useState("");
  useEffect(() => {
    if (editing) return undefined;
    let live = true;
    (async () => {
      const { data } = await supabase.from("water_facilities").select("*").eq("site_id", folder.siteId);
      const loose = (data || []).filter((f) => !f.folder_id);
      if (!loose.length) return;
      const { data: rows } = await supabase.from("water_measurements").select("facility_id, area_ha").in("facility_id", loose.map((f) => f.id));
      const counts = {};
      for (const r of rows || []) if (r.area_ha != null) counts[r.facility_id] = (counts[r.facility_id] || 0) + 1;
      if (live) setLegacy(loose.map((f) => ({ ...f, measured: counts[f.id] || 0 })));
    })().catch(() => {});
    return () => { live = false; };
  }, [editing, folder.siteId]);
  const adopted = legacy.find((f) => String(f.id) === String(adopt)) || null;
  const name = adopted ? adopted.key : typedName;
  const clash = !adopted && legacy.find((f) => f.key.trim().toLowerCase() === typedName.trim().toLowerCase());
  const [outline, setOutline] = useState(pond?.outline_geojson || null);
  const [measureNow, setMeasureNow] = useState(true);
  const [state, setState] = useState({ status: "idle" });
  const outlineChanged = !same(outline, pond?.outline_geojson || null);
  const problem = outlineProblem(outline) || (!name.trim() ? "Name the pond." : clash ? `${clash.key} already exists on this site.` : "");
  const changed = !editing || outlineChanged || name.trim() !== pond.key;
  const lab = { display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: t.sub };

  const save = async () => {
    setState({ status: "saving" });
    try {
      const row = { key: name.trim(), outline_geojson: outline, area_ha: Math.round(polygonAreaHa(outline) * 100) / 100 };
      let id = pond?.id;
      if (adopted) {
        // Bring the existing pond into this folder with its new outline; its history stays.
        const { error } = await supabase.from("water_facilities")
          .update({ outline_geojson: outline, area_ha: row.area_ha, folder_id: folder.id, sort_order: nextOrder }).eq("id", adopted.id);
        if (error) throw new Error(error.message);
        id = adopted.id;
      } else if (editing) {
        const { error } = await supabase.from("water_facilities").update(row).eq("id", pond.id);
        if (error) throw new Error(error.message);
      } else {
        const { data, error } = await supabase.from("water_facilities")
          .insert({ ...row, site_id: folder.siteId, folder_id: folder.id, sort_order: nextOrder }).select("id").single();
        if (error) throw new Error(/duplicate|unique/i.test(error.message) ? "A pond on this site already has that name." : error.message);
        id = data.id;
      }
      const note = measureNow && (!editing || outlineChanged) ? (setState({ status: "measuring" }), await measure(folder.id, id, editing && outlineChanged)) : "";
      if (adopted) { onSaved(`${adopted.key} now belongs to ${folder.name}, with its ${adopted.measured} earlier months. ${note}`.trim()); return; }
      onSaved(note);
    } catch (e) { setState({ status: "error", error: e.message }); }
  };

  return (
    <Sheet t={t} title={editing ? `Edit pond · ${pond.key}` : `Add a pond · ${folder.name}`}
      footer={(
        <>
          {state.status === "error" && <span role="status" style={{ color: t.err, fontSize: 13 }}>{state.error}</span>}
          {!state.error && problem && <span style={{ color: t.warn, fontSize: 13 }}>{problem}</span>}
          <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
            <button style={btn(t, "ghost")} onClick={onClose} disabled={state.status !== "idle" && state.status !== "error"}>Cancel</button>
            <button style={btn(t, "primary")} disabled={!changed || !!problem || state.status === "saving" || state.status === "measuring"} onClick={save}>
              {state.status === "saving" ? "Saving…" : state.status === "measuring" ? "Measuring the last 180 days…" : editing ? "Save" : "Add pond"}
            </button>
          </span>
        </>
      )}>
      <OutlineEditor t={t} initial={pond?.outline_geojson || null} reference={folder.outline} onChange={setOutline}
        hint="The folder's area is dashed in amber for orientation."
        sidebar={(
          <>
            {legacy.length > 0 && (
              <div style={{ ...lab, gap: 6 }}>Which pond?
                <label style={{ display: "flex", gap: 8, fontSize: 13, color: t.text }}>
                  <input type="radio" name="adopt" checked={!adopted} onChange={() => setAdopt("")} style={{ accentColor: t.accentFill }} />A new pond
                </label>
                {legacy.map((f) => (
                  <label key={f.id} style={{ display: "flex", gap: 8, fontSize: 13, color: t.text, alignItems: "flex-start" }}>
                    <input type="radio" name="adopt" aria-label={`Continue ${f.key}`} checked={adopted?.id === f.id} onChange={() => setAdopt(String(f.id))} style={{ accentColor: t.accentFill, marginTop: 2 }} />
                    <span>Continue {f.key}<br /><span style={{ color: t.sub, fontSize: 12 }}>{f.measured} measured months, entered before Perigee. Kept, and measured automatically from here.</span></span>
                  </label>
                ))}
              </div>
            )}
            <label style={lab}>Pond name<input aria-label="Pond name" style={{ ...inputStyle(t), height: 32, fontSize: 13 }} value={name} disabled={!!adopted} placeholder="e.g. TSF 2" onChange={(e) => setName(e.target.value)} /></label>
            {clash && <span role="alert" style={{ fontSize: 12, color: t.warn }}>{clash.key} already exists on this site with its history. Choose &quot;Continue {clash.key}&quot; above to keep it.</span>}
            {(!editing || outlineChanged) && (
              <label style={{ display: "flex", gap: 8, fontSize: 13, alignItems: "flex-start" }}>
                <input type="checkbox" checked={measureNow} onChange={(e) => setMeasureNow(e.target.checked)} style={{ accentColor: t.accentFill, marginTop: 2 }} />
                <span>{editing ? "Re-measure with the new outline" : "Measure the last 180 days now"}<br />
                  <span style={{ color: t.sub, fontSize: 12 }}>{editing
                    ? "Removes this pond's automatic areas measured inside the old outline, then measures the last 180 days again. Hand-entered months are kept."
                    : "Free (Copernicus). Otherwise it is measured tonight."}</span></span>
              </label>
            )}
          </>
        )} />
    </Sheet>
  );
}

/**
 * The pond's crest line (the top of the embankment): what the beach width is measured to.
 * How well it is known sets the crest part of the width's uncertainty (Perigee: 3 m
 * surveyed, 15 m drawn, 30 m traced from imagery). Saving re-measures the last 180 days.
 */
export function CrestSheet({ t, folder, pond, onClose, onSaved }) {
  const [crest, setCrest] = useState(pond.crest_geojson || null);
  const [source, setSource] = useState(pond.crest_source || "drawn");
  const [smallest, setSmallest] = useState(pond.smallest_change_m ?? "");
  const [remeasure, setRemeasure] = useState(true);
  const [state, setState] = useState({ status: "idle" });
  const problem = lineProblem(crest) || (smallest !== "" && !(Number(smallest) > 0) ? "The smallest change must be a positive number of metres." : "");
  const changed = !same(crest, pond.crest_geojson || null) || source !== (pond.crest_source || "drawn") || String(smallest) !== String(pond.smallest_change_m ?? "");
  const lab = { display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: t.sub };

  const save = async () => {
    setState({ status: "saving" });
    try {
      const { error } = await supabase.from("water_facilities").update({
        crest_geojson: crest, crest_source: source, smallest_change_m: smallest === "" ? null : Number(smallest), crest_updated_at: new Date().toISOString(),
      }).eq("id", pond.id);
      if (error) throw new Error(/crest_/.test(error.message) ? `${error.message}. The perigee-folders 004 migration may not be applied yet.` : error.message);
      const lineChanged = !same(crest, pond.crest_geojson || null) || source !== (pond.crest_source || "drawn");
      const note = remeasure && lineChanged ? (setState({ status: "measuring" }), await measure(folder.id, pond.id, true)) : "";
      onSaved(`Crest saved for ${pond.key}. ${note}`.trim());
    } catch (e) { setState({ status: "error", error: e.message }); }
  };

  return (
    <Sheet t={t} title={`Crest line · ${pond.key}`}
      footer={(
        <>
          {state.status === "error" && <span role="status" style={{ color: t.err, fontSize: 13 }}>{state.error}</span>}
          {!state.error && problem && <span style={{ color: t.warn, fontSize: 13 }}>{problem}</span>}
          <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
            <button style={btn(t, "ghost")} onClick={onClose} disabled={state.status === "saving" || state.status === "measuring"}>Cancel</button>
            <button style={btn(t, "primary")} disabled={!changed || !!problem || state.status === "saving" || state.status === "measuring"} onClick={save}>
              {state.status === "saving" ? "Saving…" : state.status === "measuring" ? "Measuring beach widths…" : "Save crest"}
            </button>
          </span>
        </>
      )}>
      <OutlineEditor t={t} mode="line" initial={pond.crest_geojson || null} reference={pond.outline_geojson} onChange={setCrest}
        hint="The pond outline is dashed in cyan. The width is measured from this line across the beach to the water."
        sidebar={(
          <>
            <div style={{ ...lab, gap: 6 }}>How is this crest known?
              {["drawn", "surveyed", "suggested"].map((k) => (
                <label key={k} style={{ display: "flex", gap: 8, fontSize: 13, color: t.text, alignItems: "flex-start" }}>
                  <input type="radio" name="crest-source" checked={source === k} onChange={() => setSource(k)} style={{ accentColor: t.accentFill, marginTop: 2 }} />
                  <span>{{ drawn: "Drawn on the imagery", surveyed: "Surveyed", suggested: "Traced from the imagery, accepted" }[k]}<br />
                    <span style={{ color: t.sub, fontSize: 12 }}>Widths ±{widthUncertainty(k)} m at 95 %</span></span>
                </label>
              ))}
            </div>
            <label style={lab}>Smallest change of interest, m (optional)
              <input aria-label="Smallest change of interest" inputMode="decimal" value={smallest} placeholder="e.g. 10"
                onChange={(e) => setSmallest(e.target.value)} style={{ ...inputStyle(t), height: 32, fontSize: 13 }} />
              <span style={{ color: t.sub }}>Without it, a difference smaller than the uncertainty is reported as &quot;cannot tell&quot;, never as &quot;no change&quot;.</span>
            </label>
            <label style={{ display: "flex", gap: 8, fontSize: 13, alignItems: "flex-start" }}>
              <input type="checkbox" checked={remeasure} onChange={(e) => setRemeasure(e.target.checked)} style={{ accentColor: t.accentFill, marginTop: 2 }} />
              <span>Measure beach widths for the last 180 days<br /><span style={{ color: t.sub, fontSize: 12 }}>Free (Copernicus). Otherwise from tonight on.</span></span>
            </label>
            <div style={{ background: t.warnBg, color: t.warnText, borderRadius: 8, padding: "8px 10px", fontSize: 12, lineHeight: 1.5 }}>
              Not field-validated. The platform sets no alarm threshold for beach width: a person sets one.
            </div>
          </>
        )} />
    </Sheet>
  );
}

/** A small confirmation; `typeToConfirm` makes the user type a word first (folder delete). */
export function Confirm({ t, title, body, action, typeToConfirm = null, onCancel, onConfirm }) {
  const [typed, setTyped] = useState("");
  const [state, setState] = useState({ status: "idle" });
  const ok = !typeToConfirm || typed.trim() === typeToConfirm;
  const go = async () => {
    setState({ status: "busy" });
    try { await onConfirm(); } catch (e) { setState({ status: "error", error: e.message }); }
  };
  return (
    <div role="dialog" aria-label={title} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.35)", display: "grid", placeItems: "center", zIndex: 60 }}>
      <div style={{ background: t.card, color: t.text, borderRadius: 16, boxShadow: t.pop, width: 440, padding: 22 }}>
        <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 8 }}>{title}</div>
        <div style={{ fontSize: 13, color: t.sub, lineHeight: 1.55 }}>{body}</div>
        {typeToConfirm && (
          <label style={{ display: "block", fontSize: 12, color: t.sub, marginTop: 12 }}>Type <b style={{ color: t.text }}>{typeToConfirm}</b> to confirm
            <input aria-label="Type the name to confirm" value={typed} onChange={(e) => setTyped(e.target.value)} style={{ ...inputStyle(t), display: "block", width: "100%", marginTop: 6, height: 34 }} />
          </label>
        )}
        {state.status === "error" && <div role="status" style={{ color: t.err, fontSize: 13, marginTop: 10 }}>{state.error}</div>}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
          <button style={btn(t, "ghost")} onClick={onCancel} disabled={state.status === "busy"}>Cancel</button>
          <button style={{ ...btn(t, "primary"), background: t.err, borderColor: t.err, opacity: ok ? 1 : 0.45 }} disabled={!ok || state.status === "busy"} onClick={go}>
            {state.status === "busy" ? "Working…" : action}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Manage → Area & processing, for an admin and a folder made with New folder. */
export default function FolderAdmin({ t, folder, pond, manage, onEdit }) {
  const card = { ...cardStyle(t), padding: 24 };
  const tracks = folder.coverage?.tracks || [];
  const ponds = pond?.status === "ready" ? pond.facilities : [];
  const counts = pond?.status === "ready" ? Object.fromEntries(ponds.map((f) => [f.id, pond.measurements.filter((m) => m.facility_id === f.id && m.area_ha != null).length])) : {};
  const h = { fontSize: 16, fontWeight: 600, margin: "0 0 12px", display: "flex", alignItems: "center", gap: 10 };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={card}>
        <div style={h}>Area & period<span style={{ marginLeft: "auto" }} /><button style={btn(t)} onClick={() => onEdit({ type: "folder" })}><FiEdit2 size={13} />Edit area & period</button></div>
        <ValueList t={t} rows={[
          ["Name", folder.name], ["Kind", KIND[folder.kind]],
          ["Outline", `${polygonAreaHa(folder.outline)?.toFixed(1)} ha`],
          ["Period", `${folder.periodStart || "–"} → ${folder.periodEnd || "ongoing"}`],
          ["Sentinel-1", tracks.length ? tracks.map((x) => `track ${x.path} ${x.direction} · ${x.passes} passes`).join("; ") : "no coverage"],
          ["Engine", manage.area?.engine], ["Build settings", manage.area?.settings], ["Services", manage.area?.services],
        ]} />
        {manage.area?.excluded?.length > 0 && (
          <div style={{ marginTop: 14 }}>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>Passes that could not be used · {manage.area.excluded.length}</div>
            {manage.area.excluded.map((x) => <div key={x.date} style={{ fontSize: 13, padding: "4px 0", borderTop: `1px solid ${t.border}` }}>{x.date} <span style={{ color: t.sub }}>· {x.reason}</span></div>)}
          </div>
        )}
      </div>

      {folder.kind === "tsf" && (
        <div style={card}>
          <div style={h}>Ponds<span style={{ color: t.sub, fontWeight: 400 }}> · {ponds.length}</span><span style={{ marginLeft: "auto" }} />
            <button style={btn(t)} onClick={() => onEdit({ type: "pond", pond: null })}><FiPlus size={13} />Add pond</button></div>
          {!ponds.length && <div style={{ color: t.sub, fontSize: 13 }}>No pond yet.</div>}
          {ponds.map((f) => (
            <div key={f.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderTop: `1px solid ${t.border}`, fontSize: 14 }}>
              <span style={{ width: 10, height: 10, borderRadius: 3, background: f.color }} />
              <span style={{ flex: 1 }}><b style={{ fontWeight: 600 }}>{f.key}</b><br />
                <span style={{ color: t.sub, fontSize: 12 }}>{f.outline_geojson ? `${polygonAreaHa(f.outline_geojson).toFixed(1)} ha outline` : "No outline"} · {counts[f.id] ?? 0} measured dates</span></span>
              <span style={{ fontSize: 12, color: t.sub, textAlign: "right" }}>{f.crest_geojson
                ? <>Crest {Math.round(lineLengthM(f.crest_geojson))} m · {CREST_WORDS[f.crest_source]?.split(",")[0] || "provisional"}<br />widths ±{widthUncertainty(f.crest_source)} m</>
                : "No crest: no beach width"}</span>
              <button style={btn(t)} onClick={() => onEdit({ type: "crest", pond: f })}>Crest line</button>
              <button style={btn(t)} onClick={() => onEdit({ type: "pond", pond: f })}><FiEdit2 size={13} />Edit</button>
              <button style={{ ...btn(t), color: t.err }} onClick={() => onEdit({ type: "deletePond", pond: f })}><FiTrash2 size={13} />Delete</button>
            </div>
          ))}
        </div>
      )}

      <div style={{ ...card, borderColor: t.err }}>
        <div style={h}>Delete this folder</div>
        <div style={{ fontSize: 13, color: t.sub, lineHeight: 1.55, marginBottom: 12 }}>
          Removes the folder, its ponds and their measurements, its plans, HyP3 job records and time series, and its stored files. Credits already spent are not refunded.
        </div>
        <button style={{ ...btn(t), color: t.err, borderColor: t.err }} onClick={() => onEdit({ type: "deleteFolder" })}><FiTrash2 size={13} />Delete folder…</button>
      </div>
    </div>
  );
}
