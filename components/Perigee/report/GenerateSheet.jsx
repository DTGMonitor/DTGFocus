"use client";
import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { supabase } from "@/lib/supabaseClient";
import { useUserSite } from "@/components/Reusable/useUserSite";
import { btn, inputStyle } from "../theme";
import WaterBodyReport from "./WaterBodyReport";
import { buildWaterReport, reportMonths, monthName } from "./data";
import { composeScene } from "./compose";

/**
 * Generate the monthly Water Body Report (admins): choose a month, preview the pages, then
 * "Generate PDF". Each 1920 × 1080 sheet is captured and joined into one PDF, which is saved
 * where every report lives - the 'Reports' bucket and a `reports` row (type insar, category
 * water body) - so it appears in the engineers' list and in Perigee's Reports tab. An existing
 * report is never overwritten: a second one for the same month gets its own name.
 */
const SCALE = 0.42;

function loadScript(src) {
  return new Promise((ok, fail) => {
    if (document.querySelector(`script[src="${src}"]`)) return ok();
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = () => fail(new Error(`could not load ${src}`));
    document.head.appendChild(s);
  });
}

async function composeAll(data, setProgress) {
  const out = {};
  const cells = data.grid.flatMap((g) => g.cells.filter((c) => !c.empty).map((c) => ({ g, c })));
  let done = 0;
  await Promise.all(cells.map(async ({ g, c }) => {
    try { (out[g.facility.id] ||= {})[c.month] = await composeScene(g.facility, c.date); }
    catch { /* the cell says "Image not available" rather than failing the report */ }
    setProgress?.(++done, cells.length);
  }));
  return out;
}

export default function GenerateSheet({ t, folder, pond, onClose, onDone }) {
  const { userSite } = useUserSite();
  const months = useMemo(() => reportMonths(pond.measurements), [pond]);
  const [month, setMonth] = useState(months.at(-1) || "");
  const [site, setSite] = useState(null);
  const [images, setImages] = useState({ month: null, map: {} });
  const [state, setState] = useState({ status: "idle", note: "" });
  const [progress, setProgress] = useState("");

  useEffect(() => {
    let live = true;
    supabase.from("clients").select("id, site_name, company").eq("id", folder.siteId).maybeSingle()
      .then(({ data }) => { if (live) setSite(data ? { id: data.id, name: data.site_name, client: data.company || data.site_name } : { id: folder.siteId, name: folder.name, client: folder.name }); });
    return () => { live = false; };
  }, [folder.siteId, folder.name]);

  const data = useMemo(() => (site && month ? buildWaterReport({ site, folder, pond, month, preparedBy: userSite?.displayname || "DTG Monitoring Engineer" }) : null), [site, month, folder, pond, userSite?.displayname]);

  // Compose the scene crops for the preview (and reuse them for the PDF).
  useEffect(() => {
    if (!data) return undefined;
    let live = true;
    composeAll(data, (d, n) => live && setProgress(`Preparing the scenes · ${d} of ${n}`))
      .then((map) => { if (live) { setImages({ month: data.month, map }); setProgress(""); } });
    return () => { live = false; };
  }, [data]);
  const preparing = !!data && images.month !== data.month;
  const ready = !!data && !preparing && state.status !== "pdf";

  const generate = async () => {
    setState({ status: "pdf", note: "Rendering the pages…" });
    const host = document.createElement("div");
    Object.assign(host.style, { position: "absolute", left: "0", top: "0", width: "1920px", zIndex: "99999", background: "#fff" });
    document.body.insertBefore(host, document.body.firstChild);
    const root = createRoot(host);
    try {
      await loadScript("https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js");
      await loadScript("https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js");
      root.render(<WaterBodyReport data={data} images={images.map} />);
      await new Promise((r) => setTimeout(r, 1500));
      window.scrollTo(0, 0);
      const sheets = [...host.querySelectorAll(".wb-sheet")];
      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF({ orientation: "landscape", unit: "px", format: [1920, 1080], hotfixes: ["px_scaling"], compress: true });
      for (let i = 0; i < sheets.length; i++) {
        setState({ status: "pdf", note: `Capturing page ${i + 1} of ${sheets.length}…` });
        const canvas = await window.html2canvas(sheets[i], { scale: 1, useCORS: true, width: 1920, height: 1080, windowWidth: 1920, backgroundColor: null });
        if (i) pdf.addPage([1920, 1080], "landscape");
        pdf.addImage(canvas.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, 1920, 1080);
      }
      const blob = pdf.output("blob");

      // DTG's own file name, and never over an existing report.
      setState({ status: "pdf", note: "Saving the report…" });
      const end = `${data.month}-${new Date(Date.UTC(Number(data.month.slice(0, 4)), Number(data.month.slice(5, 7)), 0)).getUTCDate()}`;
      const stamp = end.replace(/-/g, "");
      const base = `${site.id}/${stamp}_${site.name.replace(/\s+/g, "_")}_Monthly_Insar Water Body Report`;
      let filename = null;
      for (let k = 1; k <= 9 && !filename; k++) {
        const name = `${base}${k > 1 ? `_${k}` : ""}.pdf`;
        const { error } = await supabase.storage.from("Reports").upload(name, blob, { contentType: "application/pdf", upsert: false });
        if (!error) filename = name;
        else if (!/exist|duplicate|409/i.test(error.message)) throw new Error(`Upload failed: ${error.message}`);
      }
      if (!filename) throw new Error("Nine reports already exist for this month; delete one first.");
      const mb = blob.size / (1024 * 1024);
      const { error: re } = await supabase.from("reports").insert({
        title: "Monthly Insar Water Body Report", type: "insar", category: "water body", status: "Completed",
        client_id: site.id, filename, description: `Water body report for ${data.facilities} (Perigee)`,
        generatedby: userSite?.displayname || "Perigee", date: end, created_at: new Date().toISOString(),
        size: mb >= 1 ? `${mb.toFixed(2)} MB` : `${(blob.size / 1024).toFixed(2)} KB`,
      });
      if (re) throw new Error(`The PDF was saved but its record was not: ${re.message}`);
      onDone(`Water body report for ${data.monthLabel} saved (${filename.split("/").pop()}).`);
    } catch (e) {
      setState({ status: "error", note: e.message });
    } finally {
      root.unmount(); host.remove();
    }
  };

  return (
    <div role="dialog" aria-label="Generate water body report" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.35)", display: "grid", placeItems: "center", zIndex: 55 }}>
      <div style={{ width: "min(1100px, 94vw)", height: "min(760px, 92vh)", background: t.card, color: t.text, borderRadius: 18, boxShadow: t.pop, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ padding: "14px 20px", display: "flex", alignItems: "center", gap: 14, borderBottom: `1px solid ${t.border}` }}>
          <span style={{ fontSize: 17, fontWeight: 600 }}>Water body report · {folder.name}</span>
          <label style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: t.sub }}>Month
            <select aria-label="Report month" value={month} onChange={(e) => setMonth(e.target.value)} style={{ ...inputStyle(t), height: 32 }}>
              {[...months].reverse().map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
            </select>
          </label>
        </div>
        <div style={{ flex: 1, overflow: "auto", background: t.page, padding: 20 }}>
          {!data ? <div style={{ color: t.sub }}>{months.length ? "Reading the site…" : "No measurement yet, so there is nothing to report."}</div> : (
            <div data-testid="report-preview" style={{ zoom: SCALE, width: 1920, margin: "0 auto", boxShadow: "0 2px 12px rgba(0,0,0,0.12)" }}>
              <WaterBodyReport data={data} images={images.month === data.month ? images.map : {}} />
            </div>
          )}
        </div>
        <div style={{ padding: "12px 20px", borderTop: `1px solid ${t.border}`, display: "flex", alignItems: "center", gap: 10 }}>
          <span role="status" style={{ fontSize: 13, color: state.status === "error" ? t.err : t.sub }}>
            {state.note || (preparing ? progress || "Preparing the scenes…" : "") || (data ? `${data.pageTotal} pages · saved to Reports, where the engineers' report list shows it too` : "")}
          </span>
          <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
            <button style={btn(t, "ghost")} onClick={onClose} disabled={state.status === "pdf"}>Cancel</button>
            <button style={btn(t, "primary")} disabled={!ready} onClick={generate}>{state.status === "pdf" ? "Generating…" : "Generate PDF"}</button>
          </span>
        </div>
      </div>
    </div>
  );
}
