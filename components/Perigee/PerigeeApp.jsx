"use client";
import React, { useMemo, useState } from "react";
import { FiMousePointer, FiMapPin, FiSquare, FiEdit3, FiLayers, FiFileText, FiStar, FiExternalLink, FiRefreshCw, FiDownload, FiBell } from "react-icons/fi";
import LogoSection from "@/components/Reusable/HeaderComponents/LogoSection";
import { usePerigeeTokens, FONT, btn, popStyle } from "./theme";
import { usePerigeeData } from "./data";
import TimeControl from "./TimeControl";
import MapTab from "./MapTab";
import AnalysisTab, { exportItemsCsv } from "./AnalysisTab";
import QualityTab from "./QualityTab";
import ReportsTab from "./ReportsTab";
import ManageTab from "./ManageTab";
import PlanSheet from "./PlanSheet";
import { useFolderProcessing } from "./processing";
import PondDetails from "./PondDetails";
import NewFolderWizard from "./NewFolderWizard";
import FolderAdmin, { EditFolderSheet, PondSheet, CrestSheet, Confirm } from "./FolderAdmin";
import GenerateSheet from "./report/GenerateSheet";
import UploadReportSheet from "./report/UploadReportSheet";
import { usePondSite, usePondViews, pondReports } from "./pond";
import { usePerigeeFolders } from "./folders";
import { useFolderBuild, pointAt, rate } from "./build";
import { useUserSite } from "@/components/Reusable/useUserSite";
import { supabase } from "@/lib/supabaseClient";

/**
 * Perigee (InSAR deformation) inside DTG Focus, built to the approved v9 spec and mockups
 * (perigee/Perigee/perigee-v9). Under the DTG Focus header (which owns the day/night toggle):
 *
 * Row 1 (44 px, card): PERIGEE wordmark · folder tabs · product status.
 * Row 2 (44 px, bar):  Map · Analysis · Quality · Reports · Manage, then that tab's actions.
 * The TS5 time control is docked at the bottom of Map and Analysis and shared by both.
 */
const TABS = ["Map", "Analysis", "Quality", "Reports", "Manage"];
const ICONS = { Select: FiMousePointer, Pin: FiMapPin, Area: FiSquare, Measure: FiEdit3, Layers: FiLayers, Export: FiFileText,
  "Save view": FiStar, "Pop out": FiExternalLink, "Export CSV": FiDownload, Recheck: FiRefreshCw, "Export QC report": FiDownload };
const FOLDER_COLORS = { wall: "#0B6E78", dump: "#7A5E2E", tsf: "#2E6EB8" };
const PIN_COLORS = ["#CC2E2E", "#7A3FB8", "#E07A1F", "#2E8B57", "#B8366E"];

/**
 * What a published build contributes to the views: passes, layers, bounds, the Analysis
 * context line, a "Folder average" item (the mean series inside the outline) and Quality.
 * Grades are not invented: Perigee's grading is not connected, so the grade stays empty.
 */
function fromBuild(fb, folder) {
  const m = fb.meta, s = m.stats || {}, meth = m.method || {};
  const ref = m.reference?.lat != null ? `${m.reference.lat.toFixed(5)}, ${m.reference.lon.toFixed(5)} (${m.reference.how})` : m.reference?.how;
  const mean = m.dates.map((date, i) => ({ date, value: s.mean_series_mm?.[i] ?? null }));
  const meanRate = rate(mean);
  const average = {
    id: "folder-average", name: "Folder average (inside the outline)", type: "area", color: "#0B6E78",
    velocity: meanRate == null ? null : Math.round(meanRate * 10) / 10, series: mean,
    displacement: [...mean].reverse().find((x) => x.value != null)?.value ?? null,
    measured: s.coverage_pct != null ? `${s.coverage_pct} %` : null,
  };
  const span = `${m.dates[0]} → ${m.dates.at(-1)}`;
  return {
    average,
    data: {
      passes: m.dates.map((date) => ({ date })),
      layers: { velocity: { url: fb.urls["velocity.png"] }, signal: { url: fb.urls["signal.png"] } },
      bounds: m.bounds,
      tracks: [{ id: m.track, label: `Track ${m.track}`, published: true }],
      context: { los: "LOS", track: m.track, reference: ref, acquisitions: m.dates.length, preliminary: true },
      quality: {
        folderName: folder.name, grade: null,
        summary: `Built from ${s.pairs} pairs over ${s.dates} dates. ${s.coverage_pct ?? "–"} % of the outline is measured; median temporal coherence ${s.temporal_coherence_median ?? "–"}. Not graded: Perigee's grading is not connected yet.`,
        counts: {}, updated: String(fb.build.finished_at || "").slice(0, 10), span, satellite: "Sentinel-1 (HyP3 multi-burst)",
        coverage: s.coverage_pct, coverageNote: s.coverage_pct != null ? `${s.coverage_pct} % has a reading · ${Math.round((100 - s.coverage_pct) * 10) / 10} % never measured (temporal coherence under 0.7).` : null,
        actions: [],
        provenance: { method: meth.engine, codeVersion: meth.mintpy ? `MintPy ${meth.mintpy}` : "MintPy", mode: `${meth.looks || "–"} looks · each pass with the next ${meth.depth || "–"}`, reference: ref, filedUnder: folder.name },
        checks: [
          { name: "Coverage", status: "", reason: `${s.coverage_pct ?? "–"} % of ${s.pixels_in_outline ?? "–"} pixels in the outline measured` },
          { name: "Temporal coherence", status: "", reason: `median ${s.temporal_coherence_median ?? "–"} inside the outline` },
          { name: "Network", status: "", reason: `${s.pairs} pairs, ${s.dates} dates` },
          { name: "Velocity spread", status: "", reason: `5th–95th percentile ${s.velocity_p5_mm_yr ?? "–"} to ${s.velocity_p95_mm_yr ?? "–"} mm/yr` },
          { name: "Corrections", status: "", reason: `troposphere ${meth.troposphere}, ramp ${meth.deramp}, topographic residual ${meth.topographic_residual}` },
        ],
        history: [{ when: String(fb.build.finished_at || "").slice(0, 16).replace("T", " "), what: `Time series published: ${s.pairs} pairs, ${s.dates} dates`, who: "perigee-worker (GitHub Actions)" }],
      },
    },
  };
}

export default function PerigeeApp({ initialTab = "Map", dataOverride }) {
  const live = usePerigeeData();
  const base = dataOverride || live.data;
  const t = usePerigeeTokens();
  const [tab, setTab] = useState(initialTab);
  // "pond" = Pond details (from the Map); "newfolder" = the New folder wizard (admins).
  const [screen, setScreen] = useState(null);
  const { userSite } = useUserSite();
  const isAdmin = userSite?.role === "admin";

  // Folders: wizard folders (perigee_folders) and the legacy "<site> tailings" folders. Until
  // the user opens or closes one, the first is open.
  const { folders: savedFolders, reload: reloadFolders } = usePerigeeFolders();
  const allFolders = useMemo(() => [...base.folders, ...savedFolders], [base.folders, savedFolders]);
  const [openIds, setOpenIds] = useState(null);
  const [activeId, setActiveFolder] = useState(null);
  const openFolders = (openIds ?? allFolders.slice(0, 1).map((f) => f.id)).filter((id) => allFolders.some((f) => f.id === id));
  const activeFolder = openFolders.includes(activeId) ? activeId : openFolders[0] || null;
  const setOpenFolders = setOpenIds;
  const folder = allFolders.find((f) => f.id === activeFolder) || null;

  const [pondRefresh, setPondRefresh] = useState(0);
  const pond = usePondSite(folder, pondRefresh);
  // A folder just created is opened as soon as the reloaded list contains it.
  const [pendingOpen, setPendingOpen] = useState(null);
  if (pendingOpen && allFolders.some((f) => f.id === pendingOpen)) {
    setOpenIds([...openFolders.filter((x) => x !== pendingOpen), pendingOpen]);
    setActiveFolder(pendingOpen);
    setPendingOpen(null);
  }

  // "Measure now" for a wizard tailings folder (admins; free, Copernicus statistics).
  const [measuring, setMeasuring] = useState("");
  const measureNow = folder?.kind === "tsf" && !folder.legacy && isAdmin ? async () => {
    setMeasuring("Measuring new Sentinel-2 dates…");
    try {
      const r = await fetch("/api/perigee/pond/measure", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ folderId: folder.id }) });
      const j = await r.json().catch(() => ({}));
      const p = j.ponds?.[0];
      setMeasuring(!r.ok ? `Could not measure: ${j.error || r.status}` : p?.ok ? `${p.dates} new date${p.dates === 1 ? "" : "s"}, ${p.measured ?? 0} clear enough to measure.` : `Could not measure: ${p?.error}`);
      setPondRefresh((n) => n + 1);
    } catch (e) { setMeasuring(`Could not measure: ${e.message}`); }
  } : null;
  const pondViews = usePondViews(pond);

  // The folder's published time series (perigee-worker), and the points pinned on it.
  const fbuild = useFolderBuild(folder);
  const [pins, setPins] = useState({}); // { [folderId]: [item] }
  const folderPins = useMemo(() => pins[folder?.id] || [], [pins, folder?.id]);
  const built = useMemo(() => (fbuild.status === "ready" ? fromBuild(fbuild, folder) : null), [fbuild, folder]);

  const data = useMemo(() => {
    let d = { ...base, folders: allFolders };
    if (built) {
      d = { ...d, ...built.data, items: [built.average, ...folderPins, ...d.items] };
    }
    if (!pondViews) return d;
    // The Pond is a subject in Analysis (one row per facility) and its dates are the passes.
    const pondItems = pondViews.latest.map(({ f, measured }) => ({
      id: `pond-${f.id}`, name: f.key, type: "pond", color: f.color, facilityId: f.id, measured: measured?.date ?? null,
    }));
    return {
      ...d,
      passes: built ? d.passes : pondViews.dates.map((date) => ({ date })),
      items: [...d.items, ...pondItems],
      reports: [...d.reports, ...pondReports(pond, folder?.name)],
    };
  }, [base, allFolders, pond, pondViews, folder?.name, built, folderPins]);

  const [time, setTime] = useState({ mode: "last", amount: 18, unit: "weeks", cursor: base.passes.at(-1)?.date || null });
  const [selection, setSelection] = useState({ itemId: null });
  const [tool, setTool] = useState("Pin");
  const [panelRequest, setPanelRequest] = useState(null);
  // Changing a folder (admins): { type: "folder" | "pond" | "deletePond" | "deleteFolder", pond? }
  const [folderEdit, setFolderEdit] = useState(null); // Row 2 "Layers" opens the Map's Layers panel
  const [bell, setBell] = useState(false);
  const [notice, setNotice] = useState("");
  // Manage: the folder's HyP3 plans and jobs; plan → typed-total confirm → submit (admins).
  const managePlan = useFolderProcessing(folder, isAdmin, data.manage, fbuild);
  const selectionWithTime = { ...selection, cursor: time.cursor };

  // Pin tool: a click on a built folder reads that pixel's velocity, signal and series.
  const pinAt = async ({ lng, lat }) => {
    if (fbuild.status !== "ready" || tool !== "Pin") return;
    const g = await fbuild.loadGrids();
    const p = pointAt(fbuild.meta, g, lng, lat);
    if (!p) { setNotice("That point is outside the measured area."); return; }
    if (p.passes === 0) { setNotice("No measurement at that point: low temporal coherence, so it is masked (not shown as 0)."); return; }
    const id = `pin-${Date.now()}`;
    const item = {
      id, name: `Pin ${lat.toFixed(5)}, ${lng.toFixed(5)}`, type: "point", color: PIN_COLORS[folderPins.length % PIN_COLORS.length],
      lng, lat, velocity: p.velocity, recent: p.recent, signal: p.signal, passes: p.passes, series: p.series,
      displacement: [...p.series].reverse().find((x) => x.value != null)?.value ?? null, measured: `${p.passes}/${fbuild.meta.dates.length}`,
    };
    setPins({ ...pins, [folder.id]: [...folderPins, item] });
    setSelection({ itemId: id });
    setNotice("");
  };

  const closeFolder = (id) => {
    const rest = openFolders.filter((x) => x !== id);
    setOpenFolders(rest);
    if (activeFolder === id) setActiveFolder(rest[0] || null);
  };

  // [label, onClick, kind]; Map tools are a selectable set (the active one is tinted, as in T1).
  const mapTool = (name) => () => setTool(name);
  // [label, onClick, kind, disabledReason]. Only controls that work are drawn (the owner's
  // rule in ACCEPTANCE-v9: a control that cannot work looks exactly like one that is broken).
  // Removed for now: Area, Measure, Export (Map); Save view, Pop out (Analysis); Recheck,
  // Export QC report (Quality); Edit area & period (Manage).
  const running = managePlan.busyReason;
  const actions = {
    Map: [["Select", mapTool("Select"), "tool"], ["Pin", mapTool("Pin"), "tool"], ["Layers", () => setPanelRequest((r) => ({ tab: "Layers", n: (r?.n || 0) + 1 }))]],
    Analysis: [["Export CSV", data.items.length ? () => exportItemsCsv(data.items) : null, null, data.items.length ? "" : "No items to export yet"]],
    Quality: [],
    Reports: [],
    Manage: [
      ...(isAdmin && managePlan.folder ? [["Edit area & period", () => setFolderEdit({ type: "folder" }), null, running ? "A run is in progress; change the area when it has finished." : ""]] : []),
      ["Plan update", managePlan.openPlan, "primary", running],
    ],
  }[tab];

  return (
    <div style={{ width: "100vw", height: "100vh", display: "flex", flexDirection: "column", background: t.page, color: t.text, fontFamily: FONT, overflow: "hidden", fontVariantNumeric: "tabular-nums" }}>
      <LogoSection Subtitle="InSAR" />

      {/* Row 1 */}
      <div style={{ height: 44, display: "flex", alignItems: "flex-end", gap: 4, padding: "0 14px", background: t.card, borderBottom: `1px solid ${t.border}`, flexShrink: 0 }}>
        <div style={{ height: 44, display: "flex", alignItems: "center", gap: 6, marginRight: 16 }}>
          <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: 3 }}>PERIGEE</span>
          <span style={{ fontSize: 11, color: t.sub }}>⌄</span>
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 4, flex: 1, minWidth: 0, overflow: "hidden" }}>
          {openFolders.length === 0 && <span style={{ height: 34, display: "flex", alignItems: "center", color: t.sub, fontSize: 13 }}>No folder open</span>}
          {openFolders.map((id) => {
            const f = data.folders.find((x) => x.id === id);
            const on = id === activeFolder;
            return (
              <div key={id} onClick={() => setActiveFolder(id)} title={f?.name} style={{
                height: 34, maxWidth: 200, padding: "0 10px", borderRadius: "8px 8px 0 0", background: on ? t.page : "transparent",
                display: "flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer",
              }}>
                <span style={{ width: 16, height: 16, borderRadius: 4, background: FOLDER_COLORS[f?.kind] || FOLDER_COLORS.wall, color: "#fff", fontSize: 10, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  {(f?.kind || "V")[0].toUpperCase()}
                </span>
                <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontWeight: on ? 600 : 400, color: on ? t.text : t.sub }}>{f?.name}</span>
                <span onClick={(e) => { e.stopPropagation(); closeFolder(id); }} aria-label="Close folder" style={{ color: t.sub, fontSize: 12 }}>×</span>
              </div>
            );
          })}
          {(isAdmin || data.folders.length > openFolders.length) && (
            <select aria-label="Open folder" value="" style={{ height: 34, width: 34, border: "none", background: "transparent", color: t.sub, fontSize: 18, appearance: "none", textAlign: "center", cursor: "pointer" }}
              onChange={(e) => {
                const id = e.target.value;
                if (id === "__new") { setScreen("newfolder"); return; }
                if (id) { setOpenFolders([...openFolders, id]); setActiveFolder(id); setScreen(null); }
              }}>
              <option value="">+</option>
              {isAdmin && <option value="__new">New folder…</option>}
              {data.folders.filter((f) => !openFolders.includes(f.id)).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          )}
          {isAdmin && openFolders.length === 0 && (
            <button style={{ ...btn(t, "text"), height: 34 }} onClick={() => setScreen("newfolder")}>New folder</button>
          )}
        </div>
        <span style={{ height: 44, display: "flex", alignItems: "center", fontSize: 12, color: t.sub }}>
          {/* Read from what the folder actually publishes, never assumed. */}
          {built ? <>Velocity · line of sight · <span style={{ color: t.warn }}>&nbsp;preliminary</span></>
            : folder?.kind === "tsf" ? "Pond · Sentinel-2 optical" : folder ? "No published product yet" : "No product"}
        </span>
      </div>

      {/* Row 2 */}
      <div style={{ height: 44, display: "flex", alignItems: "center", gap: 16, padding: "0 16px", background: t.bar, borderBottom: `1px solid ${t.border}`, position: "relative", flexShrink: 0 }}>
        <div role="tablist" style={{ display: "flex", gap: 20, alignItems: "center" }}>
          {TABS.map((x) => (
            <button key={x} role="tab" aria-selected={tab === x} onClick={() => { setTab(x); setScreen(null); setNotice(""); }} style={{
              font: "inherit", fontSize: 14, padding: 0, background: "transparent", border: "none", cursor: "pointer",
              color: tab === x ? t.text : t.sub, fontWeight: tab === x ? 600 : 400,
            }}>{x}</button>
          ))}
        </div>
        <span style={{ marginLeft: "auto", display: "flex", gap: 2, alignItems: "center" }}>
          {actions.map(([labelText, fn, kind, why]) => {
            const Icon = ICONS[labelText];
            const style = kind === "primary" ? btn(t, "primary") : btn(t, "ghost", kind === "tool" && tool === labelText);
            return (
              <button key={labelText} style={{ ...style, fontSize: kind === "primary" ? 13 : 12, opacity: why ? 0.45 : 1 }}
                disabled={!!why} title={why || ""} onClick={fn || undefined}>
                {Icon && <Icon size={14} />}{labelText}
              </button>
            );
          })}
          <button aria-label="Notifications" onClick={() => setBell((b) => !b)} style={{ ...btn(t, "ghost"), position: "relative", marginLeft: 4 }}>
            <FiBell size={15} />
            {data.notifications.length > 0 && <span style={{ position: "absolute", top: 0, right: 2, background: t.err, color: "#fff", borderRadius: 999, fontSize: 9, padding: "0 4px" }}>{data.notifications.length}</span>}
          </button>
        </span>
        {bell && (
          <div data-testid="bell-list" style={{ ...popStyle(t), position: "absolute", right: 12, top: 46, width: 320, zIndex: 30, fontSize: 13, padding: 12 }}>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>Notifications</div>
            {data.notifications.length === 0 ? <span style={{ color: t.sub }}>No notifications.</span> :
              data.notifications.map((n) => <div key={n.id} style={{ padding: "8px 0", borderTop: `1px solid ${t.border}` }}>{n.text}<div style={{ color: t.sub, fontSize: 11 }}>{n.time}</div></div>)}
          </div>
        )}
      </div>
      {notice && <div role="status" style={{ padding: "7px 16px", fontSize: 13, color: t.warnText, background: t.warnBg, flexShrink: 0 }}>{notice}</div>}

      <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
        {screen === "newfolder" ? (
          <NewFolderWizard t={t} onCancel={() => setScreen(null)}
            onCreated={(f) => { reloadFolders(); setPendingOpen(f.id); setScreen(null); setTab("Map"); }} />
        ) : screen === "pond" ? (
          <PondDetails t={t} pond={pond} views={pondViews} folderName={folder?.name} onBack={() => setScreen(null)} />
        ) : (
          <>
            {tab === "Map" && <MapTab key={activeFolder || "none"} t={t} data={data} selection={selectionWithTime} onOpenAnalysis={() => setTab("Analysis")}
              pond={pond} pondViews={pondViews} onPondDetails={() => setScreen("pond")}
              folder={folder} onMeasureNow={measureNow} measureStatus={measuring} build={fbuild} onMapClick={pinAt} tool={tool} panelRequest={panelRequest} />}
            {tab === "Analysis" && <AnalysisTab t={t} data={data} selection={selectionWithTime} setSelection={setSelection} onOpenMap={() => setTab("Map")}
              pond={pond} pondViews={pondViews} />}
          </>
        )}
        {tab === "Quality" && <QualityTab t={t} data={data} onOpenMap={() => setTab("Map")} />}
        {tab === "Reports" && <ReportsTab t={t} data={data} isAdmin={isAdmin} onDeleted={() => setPondRefresh((n) => n + 1)}
          onGenerate={isAdmin && folder?.kind === "tsf" && !folder.legacy && pond?.status === "ready" && pond.measurements.length ? () => setFolderEdit({ type: "report" }) : null}
          onUpload={isAdmin && folder?.kind === "tsf" && pond?.status === "ready" ? () => setFolderEdit({ type: "upload" }) : null} />}
        {tab === "Manage" && <ManageTab t={t} data={{ ...data, manage: managePlan.manage }} planState={managePlan} onConfirmSpend={managePlan.confirm}
          areaPanel={isAdmin && managePlan.folder ? <FolderAdmin t={t} folder={managePlan.folder} pond={pond} manage={managePlan.manage} onEdit={setFolderEdit} /> : null} />}
      </div>
      {folderEdit?.type === "folder" && managePlan.folder && (
        <EditFolderSheet t={t} folder={managePlan.folder} hasProcessing={(managePlan.manage?.jobs?.length || 0) > 0}
          onClose={() => setFolderEdit(null)}
          onSaved={() => { setFolderEdit(null); reloadFolders(); setNotice("Folder saved."); }} />
      )}
      {folderEdit?.type === "pond" && managePlan.folder && (
        <PondSheet t={t} folder={managePlan.folder} pond={folderEdit.pond}
          nextOrder={pond?.status === "ready" ? Math.max(-1, ...pond.facilities.map((f) => f.sort_order ?? 0)) + 1 : 0}
          onClose={() => setFolderEdit(null)}
          onSaved={(note) => { setFolderEdit(null); setPondRefresh((n) => n + 1); setNotice(note || "Pond saved."); }} />
      )}
      {folderEdit?.type === "report" && managePlan.folder && pond?.status === "ready" && (
        <GenerateSheet t={t} folder={managePlan.folder} pond={pond} onClose={() => setFolderEdit(null)}
          onDone={(note) => { setFolderEdit(null); setPondRefresh((n) => n + 1); setNotice(note); }} />
      )}
      {folderEdit?.type === "upload" && folder?.siteId && (
        <UploadReportSheet t={t} folder={folder} onClose={() => setFolderEdit(null)}
          onDone={(note) => { setFolderEdit(null); setPondRefresh((n) => n + 1); setNotice(note); }} />
      )}
      {folderEdit?.type === "crest" && managePlan.folder && (
        <CrestSheet t={t} folder={managePlan.folder} pond={folderEdit.pond} onClose={() => setFolderEdit(null)}
          onSaved={(note) => { setFolderEdit(null); setPondRefresh((n) => n + 1); setNotice(note); }} />
      )}
      {folderEdit?.type === "deletePond" && (
        <Confirm t={t} title={`Delete pond ${folderEdit.pond.key}?`} action="Delete pond"
          body="The pond and all its water measurements are deleted. This cannot be undone."
          onCancel={() => setFolderEdit(null)}
          onConfirm={async () => {
            const { error } = await supabase.from("water_facilities").delete().eq("id", folderEdit.pond.id);
            if (error) throw new Error(error.message);
            setFolderEdit(null); setPondRefresh((n) => n + 1); setNotice(`Pond ${folderEdit.pond.key} deleted.`);
          }} />
      )}
      {folderEdit?.type === "deleteFolder" && managePlan.folder && (
        <Confirm t={t} title={`Delete folder ${managePlan.folder.name}?`} action="Delete folder" typeToConfirm={managePlan.folder.name}
          body="The folder, its ponds and measurements, plans, HyP3 job records, time series and stored files are all removed. Credits already spent are not refunded. This cannot be undone."
          onCancel={() => setFolderEdit(null)}
          onConfirm={async () => {
            const r = await fetch("/api/perigee/folders", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ folderId: managePlan.folder.id, confirmName: managePlan.folder.name }) });
            const j = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(j.error || `Delete failed (${r.status})`);
            const gone = managePlan.folder;
            setFolderEdit(null); closeFolder(gone.id); reloadFolders(); setTab("Map"); setNotice(`Folder ${gone.name} deleted.`);
          }} />
      )}
      {managePlan.options && managePlan.folder && (
        <PlanSheet t={t} folder={managePlan.folder} planning={managePlan.planning} onPlan={managePlan.requestPlan} onCancel={() => managePlan.setOptions(false)} />
      )}
      {!screen && (tab === "Map" || tab === "Analysis") && <TimeControl t={t} passes={data.passes} value={time} onChange={setTime} />}
    </div>
  );
}
