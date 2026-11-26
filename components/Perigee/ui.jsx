"use client";
import React from "react";

/** Segmented control (grey track, white selected pill), as in the mockups' Last | From–to and panel tabs. */
export function Segmented({ t, options, value, onChange, size = "md", ariaLabel }) {
  const pad = size === "sm" ? "3px 10px" : "5px 14px";
  return (
    <div role="tablist" aria-label={ariaLabel} style={{ display: "inline-flex", gap: 2, padding: 3, borderRadius: 9, background: t.seg }}>
      {options.map((o) => {
        const [val, lab, disabled, title] = Array.isArray(o) ? o : [o, o];
        const on = val === value;
        return (
          <button key={val} role="tab" aria-selected={on} disabled={disabled} title={title || ""}
            onClick={() => !disabled && onChange(val)}
            style={{
              font: "inherit", fontSize: 13, padding: pad, borderRadius: 7, border: "none", cursor: disabled ? "not-allowed" : "pointer",
              background: on ? t.segOn : "transparent", color: on ? t.text : disabled ? t.faint : t.sub,
              fontWeight: on ? 600 : 400, boxShadow: on ? "0 1px 2px rgba(0,0,0,0.12)" : "none",
            }}>{lab}</button>
        );
      })}
    </div>
  );
}

/** iOS-style switch used in the Layers list and Automatic reports. */
export function Switch({ t, checked, onChange, disabled, label }) {
  return (
    <button role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      style={{
        width: 34, height: 20, borderRadius: 10, border: "none", padding: 2, cursor: disabled ? "not-allowed" : "pointer",
        background: checked ? t.accentFill : t.toggleOff, display: "flex", justifyContent: checked ? "flex-end" : "flex-start",
        opacity: disabled ? 0.5 : 1, flexShrink: 0,
      }}>
      <span style={{ width: 16, height: 16, borderRadius: 8, background: "#FFFFFF" }} />
    </button>
  );
}

/** Underline tabs (product sub-tabs, Manage sub-tabs). */
export function UnderlineTabs({ t, items, value, onChange, height = 38 }) {
  return (
    <div role="tablist" style={{ display: "flex", gap: 4, alignItems: "stretch" }}>
      {items.map((it, i) => {
        if (it === "|") return <span key={`sep${i}`} style={{ width: 1, background: t.border, margin: "10px 8px" }} />;
        const { id, label, disabled, badge } = typeof it === "string" ? { id: it, label: it } : it;
        const on = id === value;
        return (
          <button key={id} role="tab" aria-selected={on} aria-disabled={disabled} onClick={() => onChange(id, disabled)}
            style={{
              font: "inherit", fontSize: 14, height, padding: "0 10px", background: "transparent", border: "none", whiteSpace: "nowrap",
              borderBottom: `2px solid ${on ? t.accent : "transparent"}`, cursor: "pointer",
              color: disabled ? t.faint : on ? t.text : t.sub, fontWeight: on ? 600 : 400,
            }}>
            {label}
            {badge && <span style={{ fontSize: 10, marginLeft: 5, border: `1px solid ${t.border2}`, borderRadius: 4, padding: "0 4px", color: t.faint }}>{badge}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Rows of label · value, with hairlines, as in the mockups' value lists. */
export function ValueList({ t, rows }) {
  return (
    <div style={{ border: `1px solid ${t.border}`, borderRadius: 10, overflow: "hidden" }}>
      {rows.map(([k, v, color], i) => (
        <div key={k} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "7px 12px", fontSize: 13, borderTop: i ? `1px solid ${t.border}` : "none" }}>
          <span style={{ color: t.sub }}>{k}</span><span style={{ color: color || t.text }}>{v ?? "–"}</span>
        </div>
      ))}
    </div>
  );
}

/** Status dot + word, used for grades and checks. */
export function Dot({ color, size = 8 }) {
  return <span style={{ width: size, height: size, borderRadius: size, background: color, display: "inline-block", flexShrink: 0 }} />;
}
