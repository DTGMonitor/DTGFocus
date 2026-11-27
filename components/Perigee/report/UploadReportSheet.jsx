"use client";
import React, { useEffect, useRef, useState } from "react";
import { FiUpload } from "react-icons/fi";
import { supabase } from "@/lib/supabaseClient";
import { useUserSite } from "@/components/Reusable/useUserSite";
import { btn, inputStyle, label as labelStyle } from "../theme";

/**
 * Upload a finished InSAR report PDF (a monthly deformation report or a bulletin) to this
 * folder's site. It took over from the admin "Upload Files" form, which no longer accepts
 * InSAR reports. The PDF goes to the private 'Reports' bucket and its record to the shared
 * `reports` table, exactly where that form put it, so the engineers' report list and the
 * client's pages keep finding it.
 *
 * Nothing is overwritten: a file name that already exists for the site is refused, and the
 * existing report has to be deleted first (the Reports tab can do that).
 */
export const REPORT_KINDS = {
  deformation: { label: "Monthly deformation", title: "Monthly Deformation Report" },
  bulletin: { label: "Bulletin", title: "Bulletin" },
};
/** The kind a file name says it is; a monthly report unless it names a bulletin. */
export const kindOf = (filename) => (/bulletin/i.test(filename) ? "bulletin" : "deformation");
const sizeText = (bytes) => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(2)} MB` : `${(bytes / 1024).toFixed(2)} KB`);
const today = () => new Date().toLocaleDateString("en-CA");

/** The `reports` row for one uploaded PDF. Pure, so it is tested without a browser. */
export function reportRecord({ siteId, file, kind, title, description, date, by }) {
  return {
    title: title.trim() || REPORT_KINDS[kind].title,
    filename: `${siteId}/${file.name}`,
    description: description.trim(),
    type: "insar", category: "deformation", status: "Completed",
    date, generatedby: by, size: sizeText(file.size), client_id: siteId,
  };
}

export default function UploadReportSheet({ t, folder, onClose, onDone }) {
  const { user, userSite } = useUserSite();
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [kind, setKind] = useState("deformation");
  const [title, setTitle] = useState(REPORT_KINDS.deformation.title);
  const [description, setDescription] = useState("InSAR ground displacement monitoring");
  const [date, setDate] = useState(today());
  const [siteName, setSiteName] = useState("");
  const [state, setState] = useState({ busy: false, error: "" });

  useEffect(() => {
    let live = true;
    supabase.from("clients").select("site_name").eq("id", folder.siteId).maybeSingle()
      .then(({ data }) => { if (live) setSiteName(data?.site_name || folder.name); });
    return () => { live = false; };
  }, [folder.siteId, folder.name]);

  const pick = (f) => {
    if (!f) return;
    if (!/\.pdf$/i.test(f.name)) { setState({ busy: false, error: "A report is a PDF file." }); return; }
    const k = kindOf(f.name);
    setFile(f); setKind(k); setTitle(REPORT_KINDS[k].title); setState({ busy: false, error: "" });
  };
  // Changing the kind renames the report only while the title is still a stock one.
  const changeKind = (k) => {
    if (Object.values(REPORT_KINDS).some((x) => x.title === title)) setTitle(REPORT_KINDS[k].title);
    setKind(k);
  };

  const upload = async () => {
    setState({ busy: true, error: "" });
    const row = reportRecord({ siteId: folder.siteId, file, kind, title, description, date, by: userSite?.displayname || user?.email || "Perigee" });
    try {
      const { error: ue } = await supabase.storage.from("Reports").upload(row.filename, file, { contentType: "application/pdf", cacheControl: "3600", upsert: false });
      if (ue) {
        throw new Error(/exist|duplicate|409/i.test(ue.message)
          ? `A report named ${file.name} already exists for this site. Delete it in the Reports tab first, or rename the file.`
          : `Upload failed: ${ue.message}`);
      }
      const { error: re } = await supabase.from("reports").insert({ ...row, created_at: new Date().toISOString() });
      if (re) {
        // No record means no one can see or delete the file, so it is taken back out.
        await supabase.storage.from("Reports").remove([row.filename]);
        throw new Error(`The report could not be recorded, so nothing was saved: ${re.message}`);
      }
      // The engineers' work log, as the admin form wrote it. A failure here loses no report.
      const { error: le } = await supabase.from("work_log").insert([{
        created_at: new Date().toISOString(), subject: 1, location: siteName || "Unknown", category: row.category,
        action: "No action required", type: "insar", notes: `${file.name} has been uploaded`, submitted_by: user?.id,
      }]);
      if (le) console.error("Work log insert failed:", le);
      onDone(`${row.title} uploaded (${file.name}).`);
    } catch (e) {
      setState({ busy: false, error: e.message });
    }
  };

  const field = { display: "flex", flexDirection: "column", gap: 5 };
  const input = { ...inputStyle(t), height: 34, width: "100%", boxSizing: "border-box" };
  return (
    <div role="dialog" aria-label="Upload report" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.35)", display: "grid", placeItems: "center", zIndex: 55 }}>
      <div style={{ width: "min(520px, 94vw)", background: t.card, color: t.text, borderRadius: 18, boxShadow: t.pop, padding: 22, display: "flex", flexDirection: "column", gap: 14 }}>
        <div>
          <div style={{ fontSize: 17, fontWeight: 600 }}>Upload report · {folder.name}</div>
          <div style={{ fontSize: 13, color: t.sub, marginTop: 4 }}>A finished InSAR report PDF for {siteName || "this site"}: a monthly deformation report or a bulletin.</div>
        </div>

        <div style={field}>
          <span style={labelStyle(t)}>PDF file</span>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <button style={btn(t)} onClick={() => fileRef.current?.click()} disabled={state.busy}><FiUpload size={13} />Choose file</button>
            <span style={{ fontSize: 13, color: file ? t.text : t.sub, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {file ? `${file.name} · ${sizeText(file.size)}` : "No file chosen"}
            </span>
            <input ref={fileRef} type="file" accept="application/pdf,.pdf" aria-label="Report PDF" hidden
              onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <label style={field}>
            <span style={labelStyle(t)}>Type</span>
            <select aria-label="Report type" value={kind} onChange={(e) => changeKind(e.target.value)} style={input}>
              {Object.entries(REPORT_KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </label>
          <label style={field}>
            <span style={labelStyle(t)}>Report date</span>
            <input type="date" aria-label="Report date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} style={input} />
          </label>
        </div>
        <label style={field}>
          <span style={labelStyle(t)}>Title</span>
          <input aria-label="Title" value={title} onChange={(e) => setTitle(e.target.value)} style={input} />
        </label>
        <label style={field}>
          <span style={labelStyle(t)}>Description</span>
          <input aria-label="Description" value={description} onChange={(e) => setDescription(e.target.value)} style={input} />
        </label>

        {state.error && <div role="alert" style={{ color: t.err, fontSize: 13 }}>{state.error}</div>}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
          <button style={btn(t, "ghost")} onClick={onClose} disabled={state.busy}>Cancel</button>
          <button style={btn(t, "primary")} onClick={upload} disabled={!file || !date || state.busy}>{state.busy ? "Uploading…" : "Upload"}</button>
        </div>
      </div>
    </div>
  );
}
