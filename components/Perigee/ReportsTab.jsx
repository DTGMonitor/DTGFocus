"use client";
import React, { useState } from "react";
import { FiAlertCircle, FiPlus, FiGrid, FiList, FiChevronUp, FiChevronDown } from "react-icons/fi";
import { btn, inputStyle } from "./theme";
import { Segmented, Switch } from "./ui";
import { usePersistent } from "./usePersistent";

/**
 * Reports tab (spec v9 section 4, mockups 4_reports A1–A7): Finder-style sidebar with counts;
 * on All reports a "Ready to review" hero above the shelf; a sidebar filter hides the hero;
 * New report sheet; an opened report shows its pages centred; Automatic shows toggles and
 * upcoming (dashed) drafts. Only this site's reports are ever passed in (client separation).
 */
const ENTRIES = [["all", "All reports"], ["draft", "Drafts"], ["sent", "Sent"], ["automatic", "Automatic"]];
const TYPES = ["Monthly", "Area", "Since last"];
const SECTIONS = ["Summary", "Map", "Analysis table", "Quality", "Method and limits"];
const softBtn = (t) => ({ ...btn(t, "ghost"), background: t.raised, height: 34, padding: "0 16px", fontSize: 14 });

/** A page placeholder in the mockup style: header lines and a "Read first" box. Never fake numbers. */
function Page({ t, r, w = 170, h = 230, dashed }) {
  return (
    <div style={{ width: w, height: h, background: "#FFFFFF", borderRadius: 4, boxShadow: "0 1px 4px rgba(0,0,0,0.12)", border: dashed ? `1.5px dashed ${t.border2}` : "none", padding: 12, boxSizing: "border-box", overflow: "hidden" }}>
      {r?.thumb ? <img src={r.thumb} alt="" style={{ width: "100%" }} /> : (
        <>
          <div style={{ fontSize: 7, color: "#8A8A8E" }}>{r?.folder || ""}</div>
          <div style={{ fontSize: 11, fontWeight: 600, color: "#1D1D1F", margin: "3px 0 8px", lineHeight: 1.2 }}>{r?.title || "Report"}</div>
          <div style={{ background: "#FFF4E5", borderRadius: 3, padding: 6 }}>
            <div style={{ fontSize: 7, color: "#B25000", fontWeight: 600 }}>Read first</div>
            <div style={{ height: 3, background: "#F3D9B5", borderRadius: 2, marginTop: 4 }} />
            <div style={{ height: 3, background: "#F3D9B5", borderRadius: 2, marginTop: 3, width: "70%" }} />
          </div>
          {[90, 80, 60].map((x) => <div key={x} style={{ height: 3, background: "#ECECEF", borderRadius: 2, marginTop: 6, width: `${x}%` }} />)}
        </>
      )}
    </div>
  );
}

function Thumb({ t, r, onOpen }) {
  return (
    <div onClick={() => onOpen(r)} style={{ cursor: "pointer", width: 170 }}>
      <Page t={t} r={r} dashed={r.upcoming} />
      <div style={{ fontSize: 14, fontWeight: 600, marginTop: 10 }}>{r.title}</div>
      <div style={{ fontSize: 12, color: t.sub }}>{[r.type, r.period, r.status === "sent" ? "Sent" : r.upcoming ? "Upcoming" : "Draft"].filter(Boolean).join(" · ")}</div>
    </div>
  );
}

/** Details view: one row per report, sortable by any column (Finder's list view). */
const DETAIL_COLS = [["title", "Name"], ["type", "Type"], ["folder", "Folder"], ["period", "Period"], ["created", "Created"], ["status", "Status"]];
const statusWord = (r) => (r.status === "sent" ? "Sent" : r.upcoming ? "Upcoming" : "Draft");

function DetailsList({ t, list, onOpen }) {
  const [sortBy, setSortBy] = useState(null); // null keeps the shelf's own order
  const rows = sortBy
    ? [...list].sort((a, b) => sortBy.dir * String(sortBy.key === "status" ? statusWord(a) : a[sortBy.key] ?? "")
        .localeCompare(String(sortBy.key === "status" ? statusWord(b) : b[sortBy.key] ?? ""), undefined, { numeric: true }))
    : list;
  const th = { textAlign: "left", fontWeight: 400, color: t.sub, fontSize: 12, padding: "8px 12px", borderBottom: `1px solid ${t.border}`, cursor: "pointer", userSelect: "none", whiteSpace: "nowrap", position: "sticky", top: 0, background: t.card };
  const td = { padding: "0 12px", height: 38, borderBottom: `1px solid ${t.border}`, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", maxWidth: 380 };
  if (!list.length) return <span style={{ color: t.sub, fontSize: 13 }}>No reports yet.</span>;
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
            <td style={{ ...td, color: r.status === "sent" ? t.text : t.warn }}>{statusWord(r)}{r.automatic ? " · automatic" : ""}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Shelf({ t, view, list, onOpen, empty }) {
  if (view === "details") return <DetailsList t={t} list={list} onOpen={onOpen} />;
  return (
    <div style={{ display: "flex", gap: 28, flexWrap: "wrap" }}>
      {list.length ? list.map((r) => <Thumb key={r.id} t={t} r={r} onOpen={onOpen} />) : <span style={{ color: t.sub, fontSize: 13 }}>{empty}</span>}
    </div>
  );
}

function NewReportSheet({ t, onClose }) {
  const [type, setType] = useState("Monthly");
  const [covers, setCovers] = useState("");
  const [sections, setSections] = useState(SECTIONS);
  return (
    <div role="dialog" aria-label="New report" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.3)", display: "grid", placeItems: "center", zIndex: 50 }}>
      <div style={{ width: 860, height: 520, background: t.card, borderRadius: 16, boxShadow: t.pop, display: "flex", overflow: "hidden", color: t.text }}>
        <div style={{ flex: 1, background: t.raised, display: "flex", alignItems: "center", justifyContent: "center", gap: 20 }}>
          <Page t={t} r={{ title: `${type} report`, folder: "" }} w={200} h={270} />
          <div style={{ width: 200, color: t.sub, fontSize: 12, textAlign: "center" }}>The preview fills in when report data is connected.</div>
        </div>
        <div style={{ width: 300, padding: 22, display: "flex", flexDirection: "column", gap: 16, fontSize: 13 }}>
          <div style={{ fontSize: 17, fontWeight: 600 }}>New report</div>
          <div><div style={{ color: t.sub, fontSize: 12, marginBottom: 6 }}>Type</div>
            <Segmented t={t} size="sm" value={type} onChange={setType} options={TYPES} />
          </div>
          <label style={{ color: t.sub, fontSize: 12 }}>Covers
            <input type="month" value={covers} onChange={(e) => setCovers(e.target.value)} style={{ ...inputStyle(t), display: "block", width: "100%", marginTop: 6 }} />
          </label>
          <div style={{ borderTop: `1px solid ${t.border}`, paddingTop: 12 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}><span style={{ fontWeight: 600 }}>Sections</span><span style={{ color: t.sub }}>{sections.length} of {SECTIONS.length}</span></div>
            {SECTIONS.map((s) => (
              <label key={s} style={{ display: "flex", gap: 8, padding: "3px 0" }}>
                <input type="checkbox" style={{ accentColor: t.accentFill }} checked={sections.includes(s)} onChange={(e) => setSections(e.target.checked ? [...sections, s] : sections.filter((x) => x !== s))} /> {s}
              </label>
            ))}
          </div>
          <div style={{ color: t.sub, fontSize: 12, lineHeight: 1.5 }}>Caveats and the reference are always printed first.</div>
          <div style={{ display: "flex", gap: 8, marginTop: "auto", justifyContent: "flex-end" }}>
            <button style={btn(t, "ghost")} onClick={onClose}>Cancel</button>
            <button style={{ ...btn(t, "primary"), opacity: 0.45 }} disabled title="Report generation is not connected yet">Create</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ReportsTab({ t, data }) {
  const [entry, setEntry] = useState("all");
  const [type, setType] = useState(null);
  const [q, setQ] = useState("");
  const [year, setYear] = useState("");
  const [sort, setSort] = useState("newest");
  const [open, setOpen] = useState(null);
  const [sheet, setSheet] = useState(false);
  const [auto, setAuto] = useState({ Monthly: false, Area: false, "Since last": false });

  // Reports in a private bucket carry signPdf(): a short-lived link is made only when opened.
  const openReport = async (r) => {
    if (!r.signPdf || r.pdfUrl) { setOpen(r); return; }
    try { setOpen({ ...r, pdfUrl: await r.signPdf() }); }
    catch { setOpen({ ...r, error: "Could not open this PDF. You may not have access to it." }); }
  };

  // Thumbnails (the A1 shelf) or Details (a sortable list); remembered per browser.
  const [view, setView] = usePersistent("perigee.reports.view", "thumbs");
  const viewToggle = (
    <Segmented t={t} size="sm" ariaLabel="View" value={view} onChange={setView} options={[
      ["thumbs", <span key="g" title="Thumbnails" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><FiGrid size={13} />Thumbnails</span>],
      ["details", <span key="l" title="Details" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}><FiList size={13} />Details</span>],
    ]} />
  );

  const all = data.reports;
  // The types the site's reports actually have (e.g. Monthly deformation, Bulletin, Water
  // body); the spec's three until there are any.
  const present = [...new Set(all.map((r) => r.type).filter(Boolean))];
  const reportTypes = present.length ? present : TYPES;
  const years = [...new Set(all.map((r) => String(r.created || "").slice(0, 4)).filter(Boolean))];
  const count = (f) => all.filter(f).length;
  let list = all.filter((r) =>
    (entry === "all" || (entry === "automatic" ? r.automatic : r.status === entry)) &&
    (!type || r.type === type) && (!q || r.title.toLowerCase().includes(q.toLowerCase())) &&
    (!year || String(r.created).startsWith(year)));
  list = [...list].sort((a, b) => (sort === "newest" ? -1 : 1) * String(a.created).localeCompare(String(b.created)));
  const draft = all.find((r) => r.status === "draft");
  const folderName = data.folders[0]?.name || "This site";

  const side = (on) => ({ display: "flex", justifyContent: "space-between", padding: "8px 12px", borderRadius: 8, cursor: "pointer", fontSize: 14, background: on ? t.raised : "transparent", fontWeight: on ? 600 : 400 });
  const pill = (on) => ({ ...btn(t, "ghost"), height: 30, borderRadius: 999, padding: "0 14px", fontSize: 13, background: on ? t.text : t.raised, color: on ? t.card : t.text });

  if (open)
    return (
      <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", padding: "8px 16px", background: t.card, borderBottom: `1px solid ${t.border}` }}>
          <button style={btn(t, "text")} onClick={() => setOpen(null)}>‹ All reports</button>
          <b style={{ flex: 1, fontSize: 14 }}>{open.title}</b>
          {open.status === "draft" && <button style={softBtn(t)}>Mark as sent</button>}
          <button style={{ ...btn(t, "primary"), height: 34 }} disabled={!open.pdfUrl} onClick={() => window.open(open.pdfUrl, "_blank")}>Export PDF</button>
        </div>
        {open.error && <div role="status" style={{ padding: "7px 16px", fontSize: 13, color: t.warnText, background: t.warnBg }}>{open.error}</div>}
        {open.pdfUrl && !open.pages?.length ? (
          <iframe title={open.title} src={open.pdfUrl} style={{ flex: 1, border: "none", background: t.page }} />
        ) : (
        <div style={{ flex: 1, overflow: "auto", display: "flex", flexDirection: "column", alignItems: "center", gap: 20, padding: 28, background: t.page }}>
          {(open.pages?.length ? open.pages : [null]).map((p, i) => (
            <div key={i} style={{ width: 820, aspectRatio: "16 / 9", background: "#fff", borderRadius: 4, boxShadow: "0 2px 10px rgba(0,0,0,0.12)", display: "grid", placeItems: "center", color: "#8A8A8E" }}>
              {p ? <img src={p} alt={`Page ${i + 1}`} style={{ width: "100%" }} /> : "No pages rendered yet"}
            </div>
          ))}
        </div>
        )}
      </div>
    );

  return (
    <div style={{ flex: 1, display: "flex", minHeight: 0, background: t.card }}>
      <div style={{ width: 230, borderRight: `1px solid ${t.border}`, padding: "18px 8px", display: "flex", flexDirection: "column", gap: 2 }}>
        <div style={{ fontSize: 12, color: t.sub, padding: "0 12px 8px", textTransform: "uppercase", letterSpacing: "0.04em" }}>{folderName}</div>
        {ENTRIES.map(([id, label]) => (
          <div key={id} style={side(entry === id && !type)} onClick={() => { setEntry(id); setType(null); }}>
            <span>{label}</span>
            <span style={{ color: t.sub, fontWeight: 400 }}>{id === "automatic" ? (Object.values(auto).some(Boolean) ? "On" : "Off") : count((r) => id === "all" || r.status === id)}</span>
          </div>
        ))}
        <div style={{ fontSize: 12, color: t.sub, padding: "18px 12px 8px", letterSpacing: "0.04em" }}>TYPES</div>
        {reportTypes.map((x) => (
          <div key={x} style={side(type === x)} onClick={() => { setEntry("all"); setType(x); }}>
            <span>{x}</span><span style={{ color: t.sub, fontWeight: 400 }}>{count((r) => r.type === x)}</span>
          </div>
        ))}
        <span style={{ flex: 1 }} />
        <button style={{ ...btn(t, "primary"), height: 36, justifyContent: "center", fontSize: 14, margin: "0 4px" }} onClick={() => setSheet(true)}><FiPlus />New report</button>
      </div>

      <div style={{ flex: 1, overflow: "auto", padding: "24px 36px", display: "flex", flexDirection: "column", gap: 22 }}>
        {entry === "automatic" && !type ? (
          <>
            <div style={{ fontSize: 18, fontWeight: 600 }}>Automatic reports</div>
            <div style={{ border: `1px solid ${t.border}`, borderRadius: 12, overflow: "hidden" }}>
              {TYPES.map((x, i) => (
                <div key={x} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 14, padding: "12px 16px", borderTop: i ? `1px solid ${t.border}` : "none" }}>
                  {x}<Switch t={t} label={x} checked={auto[x]} onChange={(v) => setAuto({ ...auto, [x]: v })} disabled />
                </div>
              ))}
            </div>
            <div style={{ fontSize: 12, color: t.sub }}>Saving the schedule is not connected yet. Sections included: {SECTIONS.join(", ")}.</div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontSize: 15, fontWeight: 600 }}>Upcoming and past automatic drafts</span>{viewToggle}
            </div>
            <Shelf t={t} view={view} list={list} onOpen={openReport} empty="None yet." />
          </>
        ) : (
          <>
            {entry === "all" && !type && (
              <div data-testid="ready-to-review" style={{ background: t.raised, borderRadius: 20, padding: 36, display: "flex", gap: 36, alignItems: "center" }}>
                {draft ? (
                  <>
                    <Page t={t} r={draft} w={190} h={260} />
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: t.accent, letterSpacing: "0.04em" }}>READY TO REVIEW</div>
                      <div style={{ fontSize: 30, fontWeight: 600 }}>{draft.title}</div>
                      <div style={{ color: t.sub, fontSize: 14 }}>{[draft.type, draft.period, draft.pageCount && `${draft.pageCount} pages`].filter(Boolean).join(" · ")}</div>
                      {draft.warning && (
                        <div style={{ display: "flex", gap: 10, alignItems: "center", background: t.warnBg, color: t.text, borderRadius: 10, padding: "10px 14px", fontSize: 14, margin: "6px 0" }}>
                          <FiAlertCircle color={t.warn} />{draft.warning}
                        </div>
                      )}
                      <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
                        <button style={{ ...softBtn(t), background: t.card }} onClick={() => openReport(draft)}>Open</button>
                        <button style={{ ...softBtn(t), background: t.card }}>Mark as sent</button>
                        <button style={{ ...btn(t, "primary"), height: 34, fontSize: 14, padding: "0 18px" }} disabled={!draft.pdfUrl}>Export PDF</button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div style={{ color: t.sub, fontSize: 14 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: t.accent, letterSpacing: "0.04em", marginBottom: 6 }}>READY TO REVIEW</div>
                    No drafts waiting.
                  </div>
                )}
              </div>
            )}
            <div style={{ display: "flex", gap: 10, alignItems: "center", fontSize: 13, flexWrap: "wrap" }}>
              <span style={{ fontSize: 20, fontWeight: 600, marginRight: "auto" }}>{type ? `${type} reports` : ENTRIES.find((e) => e[0] === entry)[1]}</span>
              <input placeholder="Search reports" value={q} onChange={(e) => setQ(e.target.value)}
                style={{ font: "inherit", fontSize: 14, height: 34, width: 260, padding: "0 14px", borderRadius: 8, border: "none", background: t.raised, color: t.text }} />
              <button style={pill(!type)} onClick={() => setType(null)}>All types</button>
              {reportTypes.map((x) => <button key={x} style={pill(type === x)} onClick={() => setType(type === x ? null : x)}>{x}</button>)}
              <select value={year} onChange={(e) => setYear(e.target.value)} style={{ border: "none", background: "transparent", color: t.sub, font: "inherit" }}>
                <option value="">All years</option>{years.map((y) => <option key={y}>{y}</option>)}
              </select>
              <select value={sort} onChange={(e) => setSort(e.target.value)} style={{ border: "none", background: "transparent", color: t.sub, font: "inherit" }}>
                <option value="newest">Newest first</option><option value="oldest">Oldest first</option>
              </select>
              {viewToggle}
            </div>
            <Shelf t={t} view={view} list={list} onOpen={openReport} empty="No reports yet." />
          </>
        )}
      </div>
      {sheet && <NewReportSheet t={t} onClose={() => setSheet(false)} />}
    </div>
  );
}
