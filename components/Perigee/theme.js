"use client";
import { useTheme } from "next-themes";

// Perigee v9 tokens. Light values are taken from the approved mockups
// (perigee/Perigee/perigee-v9/mockups, e.g. 1_map/T1_Map-one-time-bar.html). Dark uses
// Perigee's own dark neutrals (src/dtg_insar/web/perigee/tokens.css) with the v9 teal,
// as in perigee-v9/built-v9/step1-frame-dark.png. Colours and sizes only; no data.
export function tokens(dark) {
  return dark
    ? {
        dark: true,
        page: "#141517", card: "#1a1b1e", bar: "#1f2023", raised: "#26272b",
        border: "#2c2d31", border2: "#3b3c41", text: "#ececea", sub: "#a6a7aa", faint: "#6b6c70",
        accent: "#4FB3BC", accentFill: "#0B6E78", accentText: "#FFFFFF", accentSoft: "rgba(11,110,120,0.28)",
        warn: "#E0A43C", warnBg: "rgba(224,164,60,0.12)", warnText: "#F0C674",
        err: "#E76458", ok: "#4CAF50", seg: "#26272b", segOn: "#3b3c41", toggleOff: "#3b3c41",
        chip: "rgba(0,0,0,0.72)", map: "#18191c", hover: "#232428",
        shadow: "0 1px 3px rgba(0,0,0,0.5)", pop: "0 10px 30px rgba(0,0,0,0.5)",
      }
    : {
        dark: false,
        page: "#F5F5F7", card: "#FFFFFF", bar: "#F5F5F7", raised: "#F2F2F7",
        border: "rgba(60,60,67,0.16)", border2: "rgba(60,60,67,0.18)", text: "#1D1D1F", sub: "#6E6E73", faint: "#AEAEB2",
        accent: "#0B6E78", accentFill: "#0B6E78", accentText: "#FFFFFF", accentSoft: "#E6F2F3",
        warn: "#B25000", warnBg: "#FFF4E5", warnText: "#6B3A00",
        err: "#C62828", ok: "#2E7D32", seg: "#F2F2F7", segOn: "#FFFFFF", toggleOff: "#D1D1D6",
        chip: "rgba(29,29,31,0.82)", map: "#E5E5EA", hover: "#F2F2F7",
        shadow: "0 1px 3px rgba(0,0,0,0.12)", pop: "0 10px 30px rgba(0,0,0,0.14)",
      };
}

/** The platform theme (header toggle) resolved to Perigee tokens. */
export function usePerigeeTokens() {
  const { resolvedTheme } = useTheme();
  return tokens(resolvedTheme === "dark");
}

export const FONT = '"Segoe UI Variable Text", "Segoe UI", Selawik, system-ui, -apple-system, "Helvetica Neue", Arial, sans-serif';

/**
 * Buttons as the mockups draw them:
 *  ghost   - toolbar action (Select, Pin, Save view): no border, 7 px radius; `on` tints it teal
 *  outline - bordered (Filter, Columns, Open, Cancel)
 *  primary - teal fill (Plan update, Export PDF, Save)
 *  text    - teal link
 */
export function btn(t, kind = "outline", on = false) {
  const base = { font: "inherit", fontSize: 13, height: 30, padding: "0 12px", borderRadius: 7, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6, whiteSpace: "nowrap" };
  if (kind === "primary") return { ...base, background: t.accentFill, color: t.accentText, border: "none", fontWeight: 600 };
  if (kind === "ghost") return { ...base, background: on ? t.accentSoft : "transparent", color: on ? t.accent : t.text, border: "none" };
  if (kind === "text") return { ...base, background: "transparent", color: t.accent, border: "none", padding: "0 4px" };
  return { ...base, background: t.card, color: t.text, border: `1px solid ${t.border2}` };
}

export const cardStyle = (t) => ({
  background: t.card, border: `1px solid ${t.border}`, borderRadius: 12, padding: 16, color: t.text,
});

export const popStyle = (t) => ({
  background: t.card, border: `1px solid ${t.border2}`, borderRadius: 10, boxShadow: t.pop, padding: 6, color: t.text,
});

export const inputStyle = (t) => ({
  font: "inherit", fontSize: 13, height: 30, padding: "0 10px", borderRadius: 7,
  border: `1px solid ${t.border2}`, background: t.card, color: t.text, boxSizing: "border-box",
});

/** Small uppercase-free section label used across cards. */
export const label = (t) => ({ fontSize: 12, color: t.sub });
