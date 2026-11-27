"use client";
import React from "react";
import { ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, CartesianGrid, ResponsiveContainer, Legend } from "recharts";

/**
 * Water area (or narrowest beach) per Sentinel-2 date, one line per facility, with monthly
 * rainfall as bars on the right axis, drawn on that month's last water date so the two line
 * up (the tooltip names the month). An unmeasured date is a gap in the line, never 0.
 */
export default function PondChart({ t, views, facilities, measure = "area", only = null, rain = true, height = "100%" }) {
  // `only` is one facility id or a list of them.
  const ids = only == null ? null : [].concat(only);
  const shown = ids ? facilities.filter((f) => ids.includes(f.id)) : facilities;
  const key = measure === "beach" ? "b" : "a";
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={views.chart} margin={{ top: 6, right: 6, bottom: 0, left: 0 }}>
        <CartesianGrid stroke={t.border} vertical={false} />
        <XAxis dataKey="date" stroke={t.sub} fontSize={11} tickLine={false} axisLine={false} minTickGap={24} />
        <YAxis yAxisId="l" stroke={t.sub} fontSize={11} tickLine={false} axisLine={false}
          label={{ value: measure === "beach" ? "m" : "ha", angle: -90, position: "insideLeft", fill: t.sub, fontSize: 11 }} />
        {rain && <YAxis yAxisId="r" orientation="right" stroke={t.sub} fontSize={11} tickLine={false} axisLine={false}
          label={{ value: "mm", angle: 90, position: "insideRight", fill: t.sub, fontSize: 11 }} />}
        <Tooltip contentStyle={{ background: t.card, border: `1px solid ${t.border2}`, borderRadius: 8, fontSize: 12, color: t.text }}
          formatter={(v, name, item) => (item?.dataKey === "rain"
            ? [`${v} mm · ${[item.payload?.rainMonth, item.payload?.rainNote].filter(Boolean).join(", ")}`, "Rain"]
            : [v, name])} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        {rain && <Bar yAxisId="r" dataKey="rain" name="Monthly rain (mm)" fill={t.dark ? "rgba(79,179,188,0.28)" : "rgba(46,110,184,0.25)"} />}
        {shown.map((f) => (
          <Line key={f.id} yAxisId="l" type="monotone" dataKey={`${key}${f.id}`} name={`${f.key} ${measure === "beach" ? "beach (m)" : "area (ha)"}`}
            stroke={f.color} strokeWidth={1.75} dot={{ r: 2 }} connectNulls />
        ))}
      </ComposedChart>
    </ResponsiveContainer>
  );
}
