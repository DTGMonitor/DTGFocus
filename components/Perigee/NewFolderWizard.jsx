"use client";
import React, { useEffect, useState } from "react";
import { FiCheck } from "react-icons/fi";
import { supabase } from "@/lib/supabaseClient";
import { btn, cardStyle, inputStyle } from "./theme";
import { ValueList } from "./ui";
import OutlineEditor from "./OutlineEditor";
import { outlineProblem, polygonAreaHa } from "@/lib/perigee/geo";

/**
 * New folder (the owner's wizard, newfolder.js): Location · Coverage · Period · Settings ·
 * Review. A later step cannot be reached until the earlier ones are valid.
 *
 * **Nothing here spends.** Creating a folder saves its outline, period and the coverage the
 * catalogue reported. Sending work to HyP3 is a separate, typed-total confirmation (Phase B).
 * Every figure comes from a live search; when it cannot be got the step says so and blocks.
 */
const STEPS = ["Location", "Coverage", "Period", "Settings", "Review"];
const KINDS = [
  ["wall", "Pit wall", "Movement of a wall or slope."],
  ["dump", "Dump", "Movement of a waste or overburden dump."],
  ["tsf", "Tailings (TSF)", "Movement, plus the pond's water area from Sentinel-2."],
];
const yearAgo = () => new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
const today = () => new Date().toISOString().slice(0, 10);

async function searchCoverage(geometry, start, end) {
  const r = await fetch("/api/perigee/s1/search", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ geometry, start, end }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Search failed (${r.status})`);
  return j;
}

function StepBar({ t, step, reachable, onGo }) {
  return (
    <div role="tablist" aria-label="New folder steps" style={{ display: "flex", gap: 6, alignItems: "center" }}>
      {STEPS.map((s, i) => {
        const on = i === step, ok = i <= reachable;
        return (
          <React.Fragment key={s}>
            {i > 0 && <span style={{ width: 18, height: 1, background: t.border2 }} />}
            <button role="tab" aria-selected={on} disabled={!ok} onClick={() => onGo(i)} style={{
              font: "inherit", fontSize: 13, border: "none", background: "transparent", cursor: ok ? "pointer" : "not-allowed",
              display: "inline-flex", alignItems: "center", gap: 6, color: on ? t.text : ok ? t.sub : t.faint, fontWeight: on ? 600 : 400, padding: 0,
            }}>
              <span style={{ width: 20, height: 20, borderRadius: 10, display: "grid", placeItems: "center", fontSize: 11,
                background: on ? t.accentFill : i < step ? t.accentSoft : t.raised, color: on ? "#fff" : t.text }}>
                {i < step ? <FiCheck size={11} /> : i + 1}
              </span>{s}
            </button>
          </React.Fragment>
        );
      })}
    </div>
  );
}

function TracksTable({ t, tracks }) {
  const th = { textAlign: "left", fontWeight: 400, color: t.sub, fontSize: 12, padding: "6px 10px", borderBottom: `1px solid ${t.border}` };
  const td = { padding: "6px 10px", borderBottom: `1px solid ${t.border}`, fontSize: 13 };
  return (
    <table style={{ width: "100%", borderCollapse: "collapse" }}>
      <thead><tr>{["Track", "Direction", "Passes", "First", "Last", "Satellites"].map((x) => <th key={x} style={th}>{x}</th>)}</tr></thead>
      <tbody>
        {tracks.map((x) => (
          <tr key={x.id}>
            <td style={td}>{x.path}</td><td style={td}>{x.direction}</td><td style={{ ...td, fontWeight: 600 }}>{x.passes}</td>
            <td style={td}>{x.first}</td><td style={td}>{x.last}</td><td style={{ ...td, color: t.sub }}>{x.platforms.join(", ")}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function NewFolderWizard({ t, onCancel, onCreated }) {
  const [step, setStep] = useState(0);
  const [sites, setSites] = useState([]);
  const [siteId, setSiteId] = useState("");
  const [name, setName] = useState("");
  const [kind, setKind] = useState("wall");
  const [outline, setOutline] = useState(null);
  const [flyTo, setFlyTo] = useState(null);
  const [coverage, setCoverage] = useState({ status: "idle" });
  const [period, setPeriod] = useState({ start: yearAgo(), end: "", status: "idle" });
  const [pondName, setPondName] = useState("TSF 1");
  const [autoWater, setAutoWater] = useState(true);
  const [creating, setCreating] = useState({ status: "idle" });

  useEffect(() => {
    let live = true;
    supabase.from("clients").select("id, site_name, latitude, longitude").order("site_name")
      .then(({ data }) => { if (live) setSites(data || []); });
    return () => { live = false; };
  }, []);

  const problem = outlineProblem(outline);
  const areaHa = outline && !problem ? polygonAreaHa(outline) : null;
  const site = sites.find((s) => String(s.id) === String(siteId));
  const tracks = period.status === "ready" ? period.tracks : coverage.status === "ready" ? coverage.tracks : [];
  const usable = tracks.filter((x) => x.passes >= 2);

  // How far the user may go: each step needs the ones before it to be valid.
  const valid = [
    !!siteId && !!name.trim() && !problem,
    coverage.status === "ready" && (kind === "tsf" || coverage.tracks.length > 0),
    !!period.start && (!period.end || period.end >= period.start) && period.status === "ready" && (kind === "tsf" || usable.length > 0),
    kind !== "tsf" || !!pondName.trim(),
  ];
  let reachable = 0;
  while (reachable < 4 && valid[reachable]) reachable++;

  const runCoverage = async () => {
    setCoverage({ status: "loading" });
    try { setCoverage({ status: "ready", ...(await searchCoverage(outline, yearAgo(), today())) }); }
    catch (e) { setCoverage({ status: "error", error: e.message }); }
  };
  const runPeriod = async (p = period) => {
    setPeriod({ ...p, status: "loading" });
    try { const r = await searchCoverage(outline, p.start, p.end || today()); setPeriod({ ...p, status: "ready", tracks: r.tracks, searchedAt: r.searchedAt }); }
    catch (e) { setPeriod({ ...p, status: "error", error: e.message }); }
  };
  const go = (i) => {
    if (i > reachable) return;
    setStep(i);
    if (i === 1 && coverage.status !== "ready") runCoverage();
    if (i === 2 && period.status !== "ready") runPeriod();
  };

  const onPickSite = (id) => {
    setSiteId(id);
    const st = sites.find((x) => String(x.id) === String(id));
    if (st?.latitude != null && st?.longitude != null) setFlyTo({ center: [st.longitude, st.latitude] });
  };
  const resetSearches = () => { setCoverage({ status: "idle" }); setPeriod((p) => ({ ...p, status: "idle" })); };

  const create = async () => {
    setCreating({ status: "saving" });
    try {
      const { data: folder, error } = await supabase.from("perigee_folders").insert({
        site_id: Number(siteId), name: name.trim(), kind, outline,
        period_start: period.start, period_end: period.end || null,
        coverage: { searchedAt: period.searchedAt, start: period.start, end: period.end || null, tracks },
        settings: kind === "tsf" ? { autoWater, pondName: pondName.trim() } : {},
      }).select().single();
      if (error) throw new Error(error.message);
      let note = "";
      if (kind === "tsf") {
        const { error: fe } = await supabase.from("water_facilities").insert({
          site_id: Number(siteId), key: pondName.trim(), sort_order: 0, folder_id: folder.id, outline_geojson: outline, area_ha: Math.round(areaHa * 100) / 100,
        });
        if (fe) throw new Error(`The folder was created, but its pond was not: ${fe.message}`);
        if (autoWater) {
          setCreating({ status: "measuring" });
          const r = await fetch("/api/perigee/pond/measure", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ folderId: folder.id, days: 180 }) });
          const j = await r.json().catch(() => ({}));
          const p = j.ponds?.[0];
          note = !r.ok ? `Measuring did not run: ${j.error || r.status}. It will run tonight.`
            : p?.ok ? `${p.measured} of ${p.dates} Sentinel-2 dates in the last 180 days were clear enough to measure.` : `Measuring failed: ${p?.error}`;
        }
      }
      setCreating({ status: "done", folder, note });
    } catch (e) {
      setCreating({ status: "error", error: /perigee_folders|folder_id|schema cache/.test(e.message)
        ? `${e.message}. The perigee-folders migration may not be applied yet.` : e.message });
    }
  };

  const card = cardStyle(t);
  const lab = { display: "flex", flexDirection: "column", gap: 4, fontSize: 12, color: t.sub };
  const inp = { ...inputStyle(t), height: 32, fontSize: 13 };

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 16, padding: "10px 16px", background: t.card, borderBottom: `1px solid ${t.border}` }}>
        <span style={{ fontWeight: 600, fontSize: 15 }}>New folder</span>
        <StepBar t={t} step={step} reachable={reachable} onGo={go} />
        <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          <button style={btn(t, "ghost")} onClick={onCancel}>Cancel</button>
          {step > 0 && <button style={btn(t)} onClick={() => go(step - 1)}>Back</button>}
          {step < 4 && <button style={{ ...btn(t, "primary"), opacity: valid[step] ? 1 : 0.45 }} disabled={!valid[step]} onClick={() => go(step + 1)}>Next</button>}
        </span>
      </div>

      {step === 0 && (
        <OutlineEditor t={t} onChange={(g) => { setOutline(g); resetSearches(); }} flyTo={flyTo}
          hint={kind === "tsf" ? "For a TSF, outline the pond area you want measured." : ""}
          sidebar={(
            <>
              <label style={lab}>Site
                <select aria-label="Site" style={inp} value={siteId} onChange={(e) => onPickSite(e.target.value)}>
                  <option value="">Choose a site</option>
                  {sites.map((st) => <option key={st.id} value={st.id}>{st.site_name}</option>)}
                </select>
              </label>
              <label style={lab}>Folder name
                <input aria-label="Folder name" style={inp} value={name} placeholder="e.g. North wall" onChange={(e) => setName(e.target.value)} />
              </label>
              <div style={lab}>What is it?
                {KINDS.map(([k, l, d]) => (
                  <label key={k} style={{ display: "flex", gap: 8, alignItems: "flex-start", color: t.text, fontSize: 13, padding: "4px 0", cursor: "pointer" }}>
                    <input type="radio" name="kind" checked={kind === k} onChange={() => { setKind(k); resetSearches(); }} style={{ accentColor: t.accentFill, marginTop: 2 }} />
                    <span><b style={{ fontWeight: 600 }}>{l}</b><br /><span style={{ color: t.sub, fontSize: 12 }}>{d}</span></span>
                  </label>
                ))}
              </div>
            </>
          )} />
      )}

      {step > 0 && (
        <div style={{ flex: 1, overflow: "auto", padding: 24, display: "flex", flexDirection: "column", gap: 16, maxWidth: 980 }}>
          {step === 1 && (
            <div style={card}>
              <h3 style={{ margin: "0 0 6px", fontSize: 15 }}>Coverage</h3>
              <p style={{ margin: "0 0 12px", color: t.sub, fontSize: 13 }}>Sentinel-1 tracks that see this outline, from ASF&apos;s catalogue (last 12 months).</p>
              {coverage.status === "loading" && <div style={{ color: t.sub }}>Searching the Sentinel-1 catalogue…</div>}
              {coverage.status === "error" && <div role="status" style={{ color: t.err }}>{coverage.error} <button style={btn(t, "text")} onClick={runCoverage}>Try again</button></div>}
              {coverage.status === "ready" && (coverage.tracks.length ? <TracksTable t={t} tracks={coverage.tracks} />
                : <div role="status" style={{ color: kind === "tsf" ? t.sub : t.warn }}>No Sentinel-1 track covers this outline{kind === "tsf" ? "; the pond can still be measured from Sentinel-2." : ", so movement cannot be measured here."}</div>)}
            </div>
          )}

          {step === 2 && (
            <div style={card}>
              <h3 style={{ margin: "0 0 6px", fontSize: 15 }}>Period</h3>
              <p style={{ margin: "0 0 12px", color: t.sub, fontSize: 13 }}>The passes counted are the real acquisitions in this period. Leave the end empty for an ongoing folder.</p>
              <div style={{ display: "flex", gap: 12, alignItems: "flex-end", marginBottom: 14 }}>
                <label style={lab}>From<input aria-label="From" type="date" style={inp} value={period.start} max={today()} onChange={(e) => setPeriod({ ...period, start: e.target.value, status: "idle" })} /></label>
                <label style={lab}>To<input aria-label="To" type="date" style={inp} value={period.end} max={today()} onChange={(e) => setPeriod({ ...period, end: e.target.value, status: "idle" })} /></label>
                <button style={btn(t)} disabled={period.status === "loading"} onClick={() => runPeriod()}>Count passes</button>
              </div>
              {period.status === "idle" && <div style={{ color: t.sub, fontSize: 13 }}>Count the passes to continue.</div>}
              {period.status === "loading" && <div style={{ color: t.sub }}>Counting passes…</div>}
              {period.status === "error" && <div role="status" style={{ color: t.err }}>{period.error}</div>}
              {period.status === "ready" && (
                <>
                  {period.tracks.length ? <TracksTable t={t} tracks={period.tracks} /> : null}
                  {kind !== "tsf" && !usable.length && <div role="status" style={{ color: t.warn, marginTop: 8 }}>No track has two or more passes in this period, so no movement can be measured. Choose a longer period.</div>}
                </>
              )}
            </div>
          )}

          {step === 3 && (
            <div style={card}>
              <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Settings</h3>
              {kind === "tsf" ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 420 }}>
                  <label style={lab}>Pond name<input aria-label="Pond name" style={inp} value={pondName} onChange={(e) => setPondName(e.target.value)} /></label>
                  <label style={{ display: "flex", gap: 8, fontSize: 13, alignItems: "flex-start" }}>
                    <input type="checkbox" checked={autoWater} onChange={(e) => setAutoWater(e.target.checked)} style={{ accentColor: t.accentFill, marginTop: 2 }} />
                    <span>Measure the water area automatically<br /><span style={{ color: t.sub, fontSize: 12 }}>Every new Sentinel-2 date, nightly, and the last 180 days now. Free (Copernicus).</span></span>
                  </label>
                  <div style={{ background: t.warnBg, color: t.warnText, borderRadius: 8, padding: "8px 12px", fontSize: 12, lineHeight: 1.5 }}>
                    Automatic water area uses Perigee&apos;s rules (MNDWI and NDWI both above 0, clouds excluded, no area under 70 % clear) but a simpler
                    method than Perigee&apos;s full one: no beach width and no uncertainty. Each value is labelled so.
                  </div>
                </div>
              ) : <div style={{ color: t.sub, fontSize: 13 }}>Nothing to set for a {kind === "wall" ? "pit wall" : "dump"} yet. Processing settings come with the HyP3 plan.</div>}
            </div>
          )}

          {step === 4 && (
            <div style={card}>
              <h3 style={{ margin: "0 0 12px", fontSize: 15 }}>Review</h3>
              <ValueList t={t} rows={[
                ["Site", site?.site_name], ["Folder", name.trim()], ["Kind", KINDS.find((k) => k[0] === kind)[1]],
                ["Outline", areaHa != null ? `${areaHa.toLocaleString(undefined, { maximumFractionDigits: 1 })} ha` : null],
                ["Period", `${period.start} → ${period.end || "ongoing"}`],
                ["Sentinel-1", tracks.length ? tracks.map((x) => `track ${x.path} ${x.direction} · ${x.passes} passes`).join("; ") : "no coverage"],
                ...(kind === "tsf" ? [["Pond", pondName.trim()], ["Water area", autoWater ? "automatic, nightly" : "off"]] : []),
              ]} />
              <p style={{ fontSize: 12, color: t.sub, lineHeight: 1.5 }}>
                Creating the folder spends nothing. Movement processing is planned and confirmed separately, with the exact credit total typed, once HyP3 is connected.
              </p>
              {creating.status === "error" && <div role="status" style={{ color: t.err, fontSize: 13, marginBottom: 8 }}>{creating.error}</div>}
              {creating.status === "done" ? (
                <div role="status" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <span style={{ color: t.ok }}>Folder created.</span>{creating.note && <span style={{ fontSize: 13 }}>{creating.note}</span>}
                  <button style={{ ...btn(t, "primary"), alignSelf: "flex-start" }} onClick={() => onCreated(creating.folder)}>Open folder</button>
                </div>
              ) : (
                <button style={btn(t, "primary")} disabled={creating.status === "saving" || creating.status === "measuring"} onClick={create}>
                  {creating.status === "saving" ? "Creating…" : creating.status === "measuring" ? "Measuring the last 180 days…" : "Create folder"}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
