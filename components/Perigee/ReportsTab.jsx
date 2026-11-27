"use client";
import React, { useState } from "react";
import { FiGrid, FiList, FiChevronUp, FiChevronDown, FiDownload, FiTrash2, FiUpload } from "react-icons/fi";
import { btn } from "./theme";
import { Segmented } from "./ui";
import { usePersistent } from "./usePersistent";

/**
 * Reports tab, as the owner accepted it (perigee-v9/ACCEPTANCE-v9.md section 4, mockup A1):
 * folder label, All reports with its count, the TYPES the reports actually carry (hidden when
 * there are none - a type is never guessed), search, type pills, year, sort, and the shelf.
 *
 * REMOVED, for the owner's reason "a control that cannot work looks exactly like one that is
 * broken": Drafts / Sent / Automatic, the Ready-to-review hero, "+ New report", Mark as sent.
 * "Upload report" (admins) adds a finished deformation report or bulletin PDF; it does work.
 * Nothing records a draft, a sent state or a schedule here. Thumbnails / Details is ours.
 * Only this site's reports are ever passed in (client separation).
 */

/** A card face: the folder line, the title and the period. It claims nothing about page one. */
function Face({ r, w = 170, h = 230 }) {
  return (
    <div style={{ width: w, height: h, background: "#FFFFFF", borderRadius: 4, boxShadow: "0 1px 4px rgba(0,0,0,0.12)", padding: 14, boxSizing: "border-box", overflow: "hidden", display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ fontSize: 8, color: "#8A8A8E", textTransform: "uppercase", letterSpacing: "0.04em" }}>{r.folder || ""}</div>
      <div style={{ fontSize: 12, fontWeight: 600, color: "#1D1D1F", lineHeight: 1.25 }}>{r.title}</div>
      <div style={{ fontSize: 9, color: "#6E6E73" }}>{r.period || ""}</div>
      <div style={{ marginTop: "auto", height: 3, width: 28, background: "#0B6E78", borderRadius: 2 }} />
    </div>
  );
}

function Thumb({ t, r, onOpen, onDelete }) {
  return (
    <div onClick={() => onOpen(r)} style={{ cursor: "pointer", width: 170 }}>
      <Face r={r} />
      <div style={{ display: "flex", alignItems: "flex-start", gap: 6, marginTop: 10 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>{r.title}</div>
          <div style={{ fontSize: 12, color: t.sub }}>{[r.type, r.period].filter(Boolean).join(" · ")}</div>
        </div>
        {onDelete && r.deleteRef && <DeleteIcon t={t} r={r} onDelete={onDelete} />}
      </div>
    </div>
  );
}

function DeleteIcon({ t, r, onDelete }) {
  return (
    <button aria-label={`Delete ${r.title}`} title="Delete report" onClick={(e) => { e.stopPropagation(); onDelete(r); }}
      style={{ border: "none", background: "transparent", color: t.sub, cursor: "pointer", padding: 2, lineHeight: 0 }}>
      <FiTrash2 size={14} />
    </button>
  );
}

/** Deleting removes the PDF and its record for everyone, so it is asked once, plainly. */
function ConfirmDelete({ t, r, busy, error, onCancel, onConfirm }) {
  return (
    <div role="dialog" aria-label="Delete report" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.3)", display: "grid", placeItems: "center", zIndex: 60 }}>
      <div style={{ background: t.card, color: t.text, borderRadius: 16, boxShadow: t.pop, width: 420, padding: 22 }}>
        <div style={{ fontSize: 17, fontWeight: 600, marginBottom: 8 }}>Delete this report?</div>
        <div style={{ fontSize: 14, marginBottom: 6 }}>{r.title}{r.period ? ` · ${r.period}` : ""}</div>
        <div style={{ fontSize: 13, color: t.sub, lineHeight: 1.5 }}>The PDF and its record are removed for everyone, including the engineers&apos; report list. This cannot be undone.</div>
        {error && <div role="status" style={{ color: t.err, fontSize: 13, marginTop: 10 }}>{error}</div>}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
          <button style={btn(t, "ghost")} onClick={onCancel} disabled={busy}>Cancel</button>
          <button style={{ ...btn(t, "primary"), background: t.err, borderColor: t.err }} onClick={onConfirm} disabled={busy}>{busy ? "Deleting…" : "Delete"}</button>
        </div>
      </div>
    </div>
  );
}

/** Details view: one row per report, sortable by any column (Finder's list view). */
const DETAIL_COLS = [["title", "Name"], ["type", "Type"], ["folder", "Folder"], ["period", "Period"], ["created", "Created"]];

function DetailsList({ t, list, onOpen, onDelete }) {
  const [sortBy, setSortBy] = useState(null); // null keeps the shelf's own order
  const rows = sortBy
    ? [...list].sort((a, b) => sortBy.dir * String(a[sortBy.key] ?? "").localeCompare(String(b[sortBy.key] ?? ""), undefined, { numeric: true }))
    : list;
  const th = { textAlign: "left", fontWeight: 400, color: t.sub, fontSize: 12, padding: "8px 12px", borderBottom: `1px solid ${t.border}`, cursor: "pointer", userSelect: "none", whiteSpace: "nowrap", position: "sticky", top: 0, background: t.card };
  const td = { padding: "0 12px", height: 38, borderBottom: `1px solid ${t.border}`, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 380 };
  if (!list.length) return <span style={{ color: t.sub, fontSize: 13 }}>No reports for this folder yet.</span>;
  return (
    <table data-testid="reports-details" style={{ width: "100%", borderCollapse: "collapse" }}>
      <thead>
        <tr>
          {DETAIL_COLS.map(([k, label]) => (
            <th key={k} style={th} aria-sort={sortBy?.key === k ? (sortBy.dir > 0 ? "ascending" : "descending") : "none"}
              onClick={() => setSortBy(sortBy?.key === k ? { key: k, dir: -sortBy.dir } : { key: k, dir: 1 })}>
              {label}{sortBy?.key === k && (sortBy.dir > 0 ? <FiChevronUp size={11} /> : <FiChevronDown size={11} />)}
            </th>
          ))}
          {onDelete && <th style={{ ...th, cursor: "default" }} aria-label="Delete" />}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} onClick={() => onOpen(r)} style={{ cursor: "pointer" }} title="Open">
            <td style={{ ...td, fontWeight: 600 }}>{r.title}</td>
            <td style={td}>{r.type || "–"}</td>
            <td style={{ ...td, color: t.sub }}>{r.folder || "–"}</td>
            <td style={td}>{r.period || "–"}</td>
            <td style={{ ...td, color: t.sub }}>{String(r.created || "").slice(0, 10) || "–"}</td>
            {onDelete && <td style={{ ...td, width: 32, textAlign: "center" }}>{r.deleteRef && <DeleteIcon t={t} r={r} onDelete={onDelete} />}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function ReportsTab({ t, data, isAdmin = false, onDeleted, onGenerate = null, onUpload = null }) {
  const [type, setType] = useState(null);
  const [q, setQ] = useState("");
  const [year, setYear] = useState("");
  const [sort, setSort] = useState("newest");
  const [open, setOpen] = useState(null);
  const [view, setView] = usePersistent("perigee.reports.view", "thumbs");
  const [deleting, setDeleting] = useState(null); // { r, busy, error }
  const askDelete = isAdmin ? (r) => setDeleting({ r, busy: false, error: "" }) : null;
  const doDelete = async () => {
    setDeleting((d) => ({ ...d, busy: true, error: "" }));
    try {
      const res = await fetch("/api/perigee/reports", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify(deleting.r.deleteRef) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || `Delete failed (${res.status})`);
      if (open?.id === deleting.r.id) setOpen(null);
      setDeleting(null);
      onDeleted?.(deleting.r);
    } catch (e) { setDeleting((d) => ({ ...d, busy: false, error: e.message })); }
  };
  const confirm = deleting && <ConfirmDelete t={t} r={deleting.r} busy={deleting.busy} error={deleting.error} onCancel={() => setDeleting(null)} onConfirm={doDelete} />;

  // Reports in a private bucket carry signPdf(): a short-lived link is made only when opened.
  const openReport = async (r) => {
    if (!r.signPdf || r.pdfUrl) { setOpen(r); return; }
    try { setOpen({ ...r, pdfUrl: await r.signPdf() }); }
    catch { setOpen({ ...r, error: "Could not open this PDF. You may not have access to it." }); }
  };

  const all = data.reports;
  const types = [...new Set(all.map((r) => r.type).filter(Boolean))];
  const years = [...new Set(all.map((r) => String(r.created || "").slice(0, 4)).filter(Boolean))].sort().reverse();
  let list = all.filter((r) => (!type || r.type === type) && (!q || r.title.toLowerCase().includes(q.toLowerCase())) && (!year || String(r.created).startsWith(year)));
  list = [...list].sort((a, b) => (sort === "newest" ? -1 : 1) * String(a.created).localeCompare(String(b.created)));
  const folderName = data.folders.find((f) => f.id === data.activeFolderId)?.name || data.folders[0]?.name || "This site";

  const side = (on) => ({ display: "flex", justifyContent: "space-between", padding: "8px 12px", borderRadius: 8, cursor: "pointer", fontSize: 14, background: on ? t.raised : "transparent", fontWeight: on ? 600 : 400 });
  const pill = (on) => ({ ...btn(t, "ghost"), height: 30, borderRadius: 999, padding: "0 14px", fontSize: 13, background: on ? t.text : t.raised, color: on ? t.card : t.text });

  if (open)
    return (
      <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", padding: "8px 16px", background: t.card, borderBottom: `1px solid ${t.border}` }}>
          <button style={btn(t, "text")} onClick={() => setOpen(null)}>‹ All reports</button>
          <b style={{ flex: 1, fontSize: 14 }}>{open.title}</b>
          {open.pdfUrl && <a href={open.pdfUrl} download style={{ ...btn(t), textDecoration: "none" }}><FiDownload size={13} />Download PDF</a>}
          {askDelete && open.deleteRef && <button style={{ ...btn(t), color: t.err }} onClick={() => askDelete(open)}><FiTrash2 size={13} />Delete</button>}
        </div>
        {open.error && <div role="status" style={{ padding: "7px 16px", fontSize: 13, color: t.warnText, background: t.warnBg }}>{open.error}</div>}
        {open.pdfUrl
          ? <iframe title={open.title} src={open.pdfUrl} style={{ flex: 1, border: "none", background: t.page }} />
          : <div style={{ flex: 1, display: "grid", placeItems: "center", color: t.sub, background: t.page }}>No file to show.</div>}
        {confirm}
      </div>
    );

  return (
    <div style={{ flex: 1, display: "flex", minHeight: 0, background: t.card }}>
      <div style={{ width: 230, borderRight: `1px solid ${t.border}`, padding: "18px 8px", display: "flex", flexDirection: "column", gap: 2 }}>
        <div style={{ fontSize: 12, color: t.sub, padding: "0 12px 8px", textTransform: "uppercase", letterSpacing: "0.04em" }}>{folderName}</div>
        <div style={side(!type)} onClick={() => setType(null)}><span>All reports</span><span style={{ color: t.sub, fontWeight: 400 }}>{all.length}</span></div>
        {types.length > 0 && <div style={{ fontSize: 12, color: t.sub, padding: "18px 12px 8px", letterSpacing: "0.04em" }}>TYPES</div>}
        {types.map((x) => (
          <div key={x} style={side(type === x)} onClick={() => setType(x)}>
            <span>{x}</span><span style={{ color: t.sub, fontWeight: 400 }}>{all.filter((r) => r.type === x).length}</span>
          </div>
        ))}
      </div>

      <div style={{ flex: 1, overflow: "auto", padding: "24px 36px", display: "flex", flexDirection: "column", gap: 22 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 13, flexWrap: "wrap" }}>
          <span style={{ fontSize: 20, fontWeight: 600, marginRight: "auto" }}>{type ? `${type} reports` : "All reports"}</span>
          {onGenerate && <button style={btn(t, "primary")} onClick={onGenerate}>Generate water body report</button>}
          {onUpload && <button style={btn(t)} onClick={onUpload}><FiUpload size={13} />Upload report</button>}
          <input placeholder="Search reports" value={q} onChange={(e) => setQ(e.target.value)}
            style={{ font: "inherit", fontSize: 14, height: 34, width: 260, padding: "0 14px", borderRadius: 8, border: "none", background: t.raised, color: t.text }} />
          {types.length > 0 && <button style={pill(!type)} onClick={() => setType(null)}>All types</button>}
          {types.map((x) => <button key={x} style={pill(type === x)} onClick={() => setType(type === x ? null : x)}>{x}</button>)}
          {years.length > 1 && (
            <select aria-label="Year" value={year} onChange={(e) => setYear(e.target.value)} style={{ border: "none", background: "transparent", color: t.sub, font: "inherit" }}>
              <option value="">All years</option>{years.map((y) => <option key={y}>{y}</option>)}
            </select>
          )}
          <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)} style={{ border: "none", background: "transparent", color: t.sub, font: "inherit" }}>
            <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
          </select>
          <Segmented t={t} size="sm" ariaLabel="View" value={view} onChange={setView} options={[
            ["thumbs", <span key="g" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><FiGrid size={13} />Thumbnails</span>],
            ["details", <span key="l" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><FiList size={13} />Details</span>],
          ]} />
        </div>
        {view === "details" ? <DetailsList t={t} list={list} onOpen={openReport} onDelete={askDelete} /> : (
          <div style={{ display: "flex", gap: 28, flexWrap: "wrap" }}>
            {list.length ? list.map((r) => <Thumb key={r.id} t={t} r={r} onOpen={openReport} onDelete={askDelete} />) : <span style={{ color: t.sub, fontSize: 13 }}>No reports for this folder yet.</span>}
          </div>
        )}
      </div>
      {confirm}
    </div>
  );
}
