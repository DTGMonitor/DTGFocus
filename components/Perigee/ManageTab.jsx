"use client";
import React, { useState } from "react";
import { FiCheck, FiAlertCircle, FiLoader, FiX } from "react-icons/fi";
import { btn, cardStyle, inputStyle } from "./theme";
import { UnderlineTabs, ValueList } from "./ui";

/**
 * Manage tab (spec v9 section 5, mockup 5_manage/S20, MANAGE-BEHAVIOUR): sub-tabs Overview ·
 * Area & processing · History · Documents. Overview = pipeline strip, status card with ONE
 * primary action, Needs you, and the Tracks / Credits / Data / Automatic updates cards.
 *
 * Five states: good · decisions · running · confirming (the cost sheet) · problem.
 * CREDITS: nothing is spent from here without the user typing the exact total, and the
 * server re-checks it against the plan it rebuilds (Perigee services/credits.py). Closing the
 * sheet discards the plan. `onConfirmSpend` is the only path out, and is unwired today.
 */
const STEPS = [["area", "Area"], ["collect", "Collect"], ["pairs", "Pairs"], ["series", "Time series"], ["reference", "Reference"], ["publish", "Publish"]];
// Documents: removed (owner's ACCEPTANCE-v9) - no document store behind it.
const SUBTABS = ["Overview", "Area & processing", "History"];
const show = (v) => (v == null || v === "" ? "–" : v);

/** Round status mark: done (green tick), warn (amber !), active (teal), failed (red), info (grey i), none (empty ring). */
function Mark({ t, s, size = 22 }) {
  const map = {
    done: [t.ok, <FiCheck key="i" color="#fff" size={size * 0.6} strokeWidth={3} />],
    warn: [t.warn, <span key="i" style={{ color: "#fff", fontWeight: 700, fontSize: size * 0.62 }}>!</span>],
    active: [t.accentFill, <FiLoader key="i" color="#fff" size={size * 0.55} />],
    failed: [t.err, <FiX key="i" color="#fff" size={size * 0.6} strokeWidth={3} />],
    info: [t.faint, <span key="i" style={{ color: "#fff", fontWeight: 700, fontSize: size * 0.55 }}>i</span>],
  }[s];
  if (!map) return <span style={{ width: size - 4, height: size - 4, borderRadius: size, border: `2px solid ${t.border2}`, flexShrink: 0 }} />;
  return <span style={{ width: size, height: size, borderRadius: size, background: map[0], display: "grid", placeItems: "center", flexShrink: 0 }}>{map[1]}</span>;
}

/** One row per HyP3 job (pair): dates, status, credits, and HyP3's own browse image when done. */
const STATUS_COLOR = (t) => ({ SUCCEEDED: t.ok, FAILED: t.err, RUNNING: t.accent, PENDING: t.sub });
function JobsTable({ t, jobs }) {
  const th = { textAlign: "left", fontWeight: 400, color: t.sub, fontSize: 12, padding: "6px 10px", borderBottom: `1px solid ${t.border}` };
  const td = { padding: "6px 10px", borderBottom: `1px solid ${t.border}`, fontSize: 13 };
  return (
    <div style={{ ...cardStyle(t), padding: 24, marginBottom: 16 }}>
      <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 10 }}>HyP3 pairs · {jobs.length}</div>
      <div style={{ maxHeight: 360, overflow: "auto" }}>
        <table data-testid="hyp3-jobs" style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr>{["Reference", "Secondary", "Days", "Status", "Credits", "Preview"].map((x) => <th key={x} style={th}>{x}</th>)}</tr></thead>
          <tbody>
            {jobs.map((j) => (
              <tr key={j.id}>
                <td style={td}>{j.ref_date}</td><td style={td}>{j.sec_date}</td>
                <td style={td}>{Math.round((new Date(j.sec_date) - new Date(j.ref_date)) / 86400000)}</td>
                <td style={{ ...td, color: STATUS_COLOR(t)[j.status_code] || t.text }}>{j.status_code.toLowerCase()}</td>
                <td style={td}>{j.credit_cost ?? "–"}</td>
                <td style={td}>{j.browse_images?.[0] ? <a href={j.browse_images[0]} target="_blank" rel="noreferrer" style={{ color: t.accent }}>Open</a> : "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function CostSheet({ t, plan, onCancel, onConfirm }) {
  const [typed, setTyped] = useState("");
  const total = plan.credits;
  const ok = typed.trim() !== "" && Number(typed.trim()) === total;
  return (
    <div role="dialog" aria-label="Confirm cost" style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.3)", display: "grid", placeItems: "center", zIndex: 50 }}>
      <div style={{ background: t.card, borderRadius: 22, boxShadow: t.pop, width: 460, padding: 26, color: t.text }}>
        <div style={{ fontSize: 18, fontWeight: 600, marginBottom: 12 }}>{plan.title}</div>
        <ValueList t={t} rows={[
          ["Passes", show(plan.passes)], ["New pairs", show(plan.newPairs)], ["Already-paid pairs reused", show(plan.reusedPairs)],
          ["Credits", `${show(plan.before)} → ${show(plan.after)}`],
        ]} />
        {plan.changesAllVelocities && (
          <div style={{ display: "flex", gap: 8, alignItems: "center", background: t.warnBg, color: t.warnText, borderRadius: 10, padding: "10px 12px", fontSize: 13, marginTop: 12 }}>
            <FiAlertCircle color={t.warn} />Every velocity in this folder will change.
          </div>
        )}
        {plan.detail && <div style={{ fontSize: 12, color: t.sub, marginTop: 10, lineHeight: 1.5 }}>{plan.detail}</div>}
        <div style={{ fontSize: 40, fontWeight: 600, margin: "18px 0 6px" }} data-testid="cost-total">{total} credits</div>
        <label style={{ fontSize: 12, color: t.sub }}>Type the total to confirm
          <input aria-label="Typed total" value={typed} onChange={(e) => setTyped(e.target.value)} inputMode="numeric"
            style={{ ...inputStyle(t), display: "block", width: "100%", marginTop: 6, height: 36, fontSize: 15 }} />
        </label>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
          <button style={btn(t, "ghost")} onClick={onCancel}>Cancel</button>
          <button style={{ ...btn(t, "primary"), height: 34, opacity: ok ? 1 : 0.45 }} disabled={!ok} onClick={() => onConfirm({ planId: plan.id, typedTotal: Number(typed.trim()) })}>
            Confirm {total} credits
          </button>
        </div>
      </div>
    </div>
  );
}

function NeedRow({ t, n, onAct, info }) {
  return (
    <div style={{ display: "flex", gap: 12, alignItems: "center", padding: "12px 0", borderTop: `1px solid ${t.border}`, fontSize: 14 }}>
      <Mark t={t} s={info ? "info" : "warn"} size={20} />
      <span style={{ flex: 1 }}><b style={{ fontWeight: 600 }}>{n.title}</b><br /><span style={{ color: t.sub, fontSize: 13 }}>{n.reason}</span></span>
      <button style={{ ...btn(t), color: t.accent }} onClick={() => onAct(n)}>{n.button}</button>
    </div>
  );
}

export function Overview({ t, manage, onPlan, onRetry }) {
  const s = manage.state;
  const P = manage.pipeline || {};
  const head = {
    none: ["No area yet", "Draw the area and period to plan the first build.", "info", "Edit area & period"],
    good: ["Up to date", "Nothing needs you.", "done", null],
    decisions: [`${manage.needs?.length || 0} decisions waiting`, manage.detail || "Choose below to continue.", "warn", manage.needs?.[0]?.button],
    running: ["In progress", "You can leave this page. The current map stays until publish.", "active", null],
    problem: [manage.problem?.title || "Something failed", manage.problem?.detail || "", "failed", "Try again now"],
  }[s] || ["Unknown state", "", "info", null];
  // A folder can state its own headline (e.g. "Ready to plan", "12 of 12 pairs processed").
  const H = manage.headline;
  const [title, detail, mark, primary] = H ? [H.title, H.detail, H.mark, H.primary] : head;
  const color = { done: t.ok, warn: t.warn, active: t.accent, failed: t.err, info: t.text }[mark];
  const card = cardStyle(t);
  const h = { fontSize: 16, fontWeight: 600, margin: "0 0 12px" };
  const needs = (manage.needs || []).filter((n) => !n.info);
  const infos = (manage.needs || []).filter((n) => n.info);
  const tiles = manage.tiles || {};
  const credits = tiles.credits || {};

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div data-testid="pipeline" style={{ ...card, display: "flex", alignItems: "center", gap: 14, padding: "26px 24px", flexWrap: "wrap" }}>
        {STEPS.map(([k, l], i) => {
          const step = typeof P[k] === "string" ? { status: P[k] } : P[k] || {};
          return (
            <React.Fragment key={k}>
              {i > 0 && <span style={{ width: 28, height: 2, background: t.border2 }} />}
              <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Mark t={t} s={step.status} />
                <span style={{ lineHeight: 1.25 }}><b style={{ fontWeight: 600, fontSize: 14 }}>{l}</b><br /><span style={{ fontSize: 12, color: t.sub }}>{step.detail || "–"}</span></span>
              </span>
            </React.Fragment>
          );
        })}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1.15fr 1fr 0.7fr", gap: 16, alignItems: "stretch" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div data-testid={`manage-state-${s}`} style={{ ...card, padding: 24, borderColor: s === "problem" ? t.err : t.border }}>
            <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
              {s === "running"
                ? <span style={{ fontSize: 22, fontWeight: 600, color: t.accent, width: 52, textAlign: "center" }}>{`${Math.round(manage.progress ?? 0)}%`}</span>
                : <Mark t={t} s={mark} size={40} />}
              <div>
                {manage.context && <div style={{ fontSize: 13, color: t.sub }}>{manage.context}</div>}
                <div style={{ fontSize: 26, fontWeight: 600, color }}>{title}</div>
              </div>
            </div>
            <p style={{ fontSize: 15, margin: "12px 0 14px", lineHeight: 1.5 }}>{detail}</p>
            {s === "running" && <div style={{ fontSize: 13, color: t.sub, marginBottom: 12 }}>Collect → Build → Publish{manage.step ? ` · ${manage.step}` : ""}</div>}
            {s === "problem" && <div style={{ fontSize: 13, color: t.sub, marginBottom: 12 }}>No credits were spent.{manage.problem?.retryAt ? ` Retries ${manage.problem.retryAt}.` : ""} Technical detail is in History.</div>}
            <div style={{ display: "flex", gap: 8 }}>
              {/* One filled primary per screen: Row 2 keeps the pill, this action is quiet. */}
              {primary && <button style={{ ...btn(t), height: 36, fontSize: 14, padding: "0 18px" }} onClick={s === "problem" ? onRetry : onPlan}>{primary}</button>}
              {(s === "running" || H?.mark === "active") && <button style={{ ...btn(t), opacity: 0.45 }} disabled title="No notifier exists on this platform yet">Notify me when done</button>}
            </div>
          </div>

          {(needs.length > 0 || infos.length > 0) && (
            <div style={{ ...card, padding: 24 }}>
              <h3 style={h}>Needs you<span style={{ color: t.sub, fontWeight: 400 }}> · {needs.length} actions</span></h3>
              {needs.map((n) => <NeedRow key={n.id} t={t} n={n} onAct={onPlan} />)}
              {infos.length > 0 && <div style={{ fontSize: 12, color: t.sub, margin: "16px 0 4px", letterSpacing: "0.04em" }}>FOR INFORMATION</div>}
              {infos.map((n) => <NeedRow key={n.id} t={t} n={n} onAct={() => {}} info />)}
            </div>
          )}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ ...card, padding: 24, flex: 1 }}>
            <h3 style={h}>Tracks<span style={{ color: t.sub, fontWeight: 400 }}> · {tiles.tracks?.length ?? 0}</span></h3>
            {!tiles.tracks?.length && <div style={{ color: t.sub, fontSize: 13 }}>No tracks yet.</div>}
            {tiles.tracks?.map((x) => (
              <div key={x.id} style={{ display: "flex", gap: 12, alignItems: "center", padding: "12px 0", borderTop: `1px solid ${t.border}`, fontSize: 14 }}>
                <Mark t={t} s={x.published ? "done" : "warn"} size={20} />
                <span style={{ flex: 1 }}><b style={{ fontWeight: 600 }}>{x.label}</b><br /><span style={{ color: t.sub, fontSize: 13 }}>{x.detail}</span></span>
                <span style={{ fontSize: 13, color: x.published ? t.ok : t.warn }}>{x.published ? "Published" : "Not published"}</span>
              </div>
            ))}
          </div>
          <div style={{ ...card, padding: 24, flex: 1 }}>
            <h3 style={h}>Data</h3>
            <ValueList t={t} rows={[["Data span", tiles.data?.span], ["Passes", tiles.data?.passes], ["Pairs", tiles.data?.pairs], ["Results", tiles.data?.results, t.warn]]} />
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div style={{ ...card, padding: 24, flex: 1 }}>
            <h3 style={h}>Credits</h3>
            <div style={{ fontSize: 13, color: t.sub }}><span style={{ fontSize: 26, fontWeight: 600, color: t.text }}>{show(credits.left)}</span>{credits.total != null ? ` of ${credits.total} left · all folders` : credits.left != null ? " left this month · whole account" : ""}</div>
            {credits.folder != null && <div style={{ fontSize: 12, color: t.sub, marginTop: 4 }}>This folder: {credits.folder} credits spent</div>}
            <div style={{ height: 8, borderRadius: 4, background: t.raised, margin: "12px 0" }}>
              {credits.total > 0 && <div style={{ height: 8, borderRadius: 4, background: t.accentFill, width: `${Math.min(100, (credits.left / credits.total) * 100)}%` }} />}
            </div>
            <div style={{ fontSize: 13, color: t.sub, lineHeight: 1.5 }}>Every build is priced and confirmed first.</div>
          </div>
          <div style={{ ...card, padding: 24, flex: 1 }}>
            <h3 style={h}>Automatic updates</h3>
            {/* A read-out, not a switch: nothing here can change the schedule. */}
            <div style={{ fontSize: 14, fontWeight: 600 }}>{tiles.automatic?.on ? "On" : "Off"}</div>
            <div style={{ fontSize: 13, color: t.sub, lineHeight: 1.5, marginTop: 10 }}>
              {tiles.automatic?.note || "Nothing is processed until someone presses Update."}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * A plan always comes from the server (it prices the pairs). Without one there is nothing to
 * price, so the sheet never opens with a made-up total. Shared by the tab and its Row 2 actions.
 */
export function useManagePlan(manage) {
  const [plan, setPlan] = useState(null);
  const [notice, setNotice] = useState("");
  const openPlan = () => {
    if (!manage.plan) { setNotice("Planning needs the Perigee worker, which is not connected yet."); return; }
    setNotice("");
    setPlan(manage.plan);
  };
  return { plan, setPlan, notice, setNotice, openPlan };
}

export default function ManageTab({ t, data, onConfirmSpend, planState, areaPanel = null }) {
  const [sub, setSub] = useState("Overview");
  const own = useManagePlan(data.manage);
  const { plan, setPlan, notice, setNotice, openPlan } = planState || own;
  const m = data.manage;
  const card = { ...cardStyle(t), padding: 24 };
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
      <div style={{ padding: "0 24px", background: t.card, borderBottom: `1px solid ${t.border}`, flexShrink: 0 }}>
        <UnderlineTabs t={t} items={SUBTABS} value={sub} onChange={setSub} height={44} />
      </div>
      <div style={{ flex: 1, overflow: "auto", padding: 24 }}>
        {notice && <div role="status" style={{ background: t.warnBg, color: t.warnText, borderRadius: 10, padding: "10px 14px", marginBottom: 16, fontSize: 13 }}>{notice}</div>}
        {sub === "Overview" && <Overview t={t} manage={m} onPlan={openPlan} onRetry={openPlan} />}
        {sub === "Area & processing" && areaPanel}
        {sub === "Area & processing" && !areaPanel && (
          <div style={card}>
            <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>Area & processing</div>
            <ValueList t={t} rows={[["Area", m.area?.name], ["Outline", m.area?.size], ["Period", m.area?.period], ["Engine", m.area?.engine], ["Build settings", m.area?.settings], ["Services", m.area?.services]]} />
            {m.area?.excluded?.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 6 }}>Passes that could not be used · {m.area.excluded.length}</div>
                {m.area.excluded.map((x) => <div key={x.date} style={{ fontSize: 13, padding: "4px 0", borderTop: `1px solid ${t.border}` }}>{x.date} <span style={{ color: t.sub }}>· {x.reason}</span></div>)}
              </div>
            )}
            <div style={{ fontSize: 12, color: t.sub, marginTop: 12 }}>Editing the area or period is not built yet; create a new folder with the + menu.</div>
          </div>
        )}
        {sub === "History" && m.jobs?.length > 0 && <JobsTable t={t} jobs={m.jobs} />}
        {sub === "History" && (
          <div style={card}>
            {!m.history?.length ? <div style={{ color: t.sub, fontSize: 13 }}>No history yet.</div> : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead><tr>{["When", "What", "Who / why"].map((x) => <th key={x} style={{ textAlign: "left", fontWeight: 400, color: t.sub, fontSize: 12, padding: "6px 10px", borderBottom: `1px solid ${t.border}` }}>{x}</th>)}</tr></thead>
                <tbody>{m.history.map((e, i) => (
                  <tr key={i}>{[e.when || e.date, e.what || e.text, e.who].map((v, j) => <td key={j} style={{ padding: "7px 10px", borderBottom: `1px solid ${t.border}`, color: j === 2 ? t.sub : t.text }}>{show(v)}</td>)}</tr>
                ))}</tbody>
              </table>
            )}
          </div>
        )}
      </div>
      {plan && (
        <CostSheet t={t} plan={plan} onCancel={() => setPlan(null)}
          onConfirm={(c) => { setPlan(null); if (onConfirmSpend) onConfirmSpend(c); else setNotice("Not sent: the Perigee worker is not connected. No credits were spent."); }} />
      )}
    </div>
  );
}
