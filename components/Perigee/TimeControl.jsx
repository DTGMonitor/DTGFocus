"use client";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { FiPlay, FiPause } from "react-icons/fi";
import { inputStyle } from "./theme";
import { Segmented } from "./ui";

/**
 * TS5 time control: one bar docked at the bottom, shared by Map and Analysis.
 * value = { mode:'last'|'range', amount, unit:'days'|'weeks'|'months', from, to, cursor }
 * Pass ticks and the summary come from `passes` only; with none, the summary says so.
 */
const DAY = 86400000;
const UNIT_DAYS = { days: 1, weeks: 7, months: 30.44 };

export function resolveRange(value, passes) {
  if (!passes.length) return null;
  const last = new Date(passes[passes.length - 1].date).getTime();
  if (value.mode === "range" && value.from && value.to)
    return [new Date(value.from).getTime(), new Date(value.to).getTime()];
  return [last - value.amount * UNIT_DAYS[value.unit] * DAY, last];
}

export default function TimeControl({ t, passes, value, onChange }) {
  const [playing, setPlaying] = useState(false);
  const timer = useRef(null);
  const range = resolveRange(value, passes);
  const inRange = useMemo(
    () => (range ? passes.filter((p) => { const x = new Date(p.date).getTime(); return x >= range[0] && x <= range[1]; }) : []),
    [passes, range]
  );

  // Playback steps the cursor pass by pass through the selection.
  useEffect(() => {
    if (!playing || !inRange.length) return undefined;
    timer.current = setInterval(() => {
      const i = inRange.findIndex((p) => p.date === value.cursor);
      onChange({ ...value, cursor: inRange[(i + 1) % inRange.length].date });
    }, 700);
    return () => clearInterval(timer.current);
  }, [playing, inRange, value, onChange]);

  const span = range ? Math.round((range[1] - range[0]) / DAY) : null;
  const inp = inputStyle(t);
  const a = passes.length ? new Date(passes[0].date).getTime() : 0;
  const b = passes.length ? new Date(passes[passes.length - 1].date).getTime() : 1;
  const pos = (x) => `${((x - a) / Math.max(1, b - a)) * 100}%`;

  return (
    <div data-testid="time-control" style={{
      display: "flex", alignItems: "center", gap: 12, height: 56, padding: "0 16px", background: t.card,
      borderTop: `1px solid ${t.border}`, fontSize: 13, color: t.text, flexShrink: 0,
    }}>
      <button aria-label={playing ? "Pause" : "Play"} disabled={!inRange.length} onClick={() => setPlaying((p) => !p)}
        style={{ width: 28, height: 28, borderRadius: 14, border: "none", background: t.seg, color: inRange.length ? t.text : t.faint, display: "grid", placeItems: "center", cursor: "pointer" }}>
        {playing ? <FiPause size={12} /> : <FiPlay size={12} />}
      </button>
      <Segmented t={t} size="sm" ariaLabel="Mode" value={value.mode} onChange={(mode) => onChange({ ...value, mode })}
        options={[["last", "Last"], ["range", "From – to"]]} />
      {value.mode === "last" ? (
        <>
          <span style={{ color: t.sub }}>Last</span>
          <input aria-label="Amount" type="number" min={1} value={value.amount} style={{ ...inp, width: 48, textAlign: "center", padding: 0 }}
            onChange={(e) => onChange({ ...value, amount: Math.max(1, Number(e.target.value) || 1) })} />
          <select aria-label="Unit" value={value.unit} style={inp} onChange={(e) => onChange({ ...value, unit: e.target.value })}>
            <option value="days">days</option><option value="weeks">weeks</option><option value="months">months</option>
          </select>
        </>
      ) : (
        <>
          <input aria-label="From" type="date" value={value.from || ""} style={inp} onChange={(e) => onChange({ ...value, from: e.target.value })} />
          <span style={{ color: t.sub }}>→</span>
          <input aria-label="To" type="date" value={value.to || ""} style={inp} onChange={(e) => onChange({ ...value, to: e.target.value })} />
        </>
      )}
      <div style={{ flex: 1, minWidth: 160, position: "relative", height: 24 }}>
        {range && passes.length > 1 && (
          <span style={{ position: "absolute", bottom: 0, height: 2, background: t.accentFill,
            left: pos(Math.max(range[0], a)), right: `calc(100% - ${pos(range[1])})` }} />
        )}
        {passes.map((p) => {
          const on = inRange.includes(p);
          const cur = p.date === value.cursor;
          return (
            <span key={p.date} title={p.date} onClick={() => onChange({ ...value, cursor: p.date })} style={{
              position: "absolute", left: pos(new Date(p.date).getTime()), bottom: 4, width: on ? 2 : 1,
              height: cur ? 20 : on ? 14 : 8, cursor: "pointer", background: cur || on ? t.accentFill : t.faint,
            }} />
          );
        })}
        {!passes.length && <span style={{ position: "absolute", left: 0, right: 0, bottom: 4, borderBottom: `1px dashed ${t.border2}` }} />}
      </div>
      <span data-testid="time-summary" style={{ color: t.text, whiteSpace: "nowrap" }}>
        {range ? `${span} d · ${inRange.length} passes` : "No passes yet"}
      </span>
    </div>
  );
}
