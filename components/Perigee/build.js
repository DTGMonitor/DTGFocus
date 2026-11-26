"use client";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

/**
 * A folder's published time series (perigee_builds + the private 'perigee' bucket, written
 * by perigee-worker). `meta` describes the grid: bounds [[w,s],[e,n]], width, height, dates,
 * reference, stats, method. Layers are signed for an hour; the Float32 grids are fetched only
 * when something needs a pixel (a pin), then kept.
 *
 * Sign (Perigee rule 4): positive = motion toward the satellite, line of sight.
 */
const FILES = ["meta.json", "velocity.png", "signal.png", "velocity.bin", "signal.bin", "series.bin"];

export function useFolderBuild(folder) {
  const real = folder && !folder.legacy && !!folder.outline;
  const key = real ? folder.id : null;
  const [state, setState] = useState({ key: null, status: "idle" });
  const grids = useRef({ key: null, promise: null });

  useEffect(() => {
    if (!key) return undefined;
    let live = true;
    (async () => {
      const { data: builds } = await supabase.from("perigee_builds").select("*").eq("folder_id", key).order("started_at", { ascending: false }).limit(10);
      const latest = builds?.[0] || null;
      const done = (builds || []).find((b) => b.status === "done" && b.prefix);
      if (!done) { if (live) setState({ key, status: "none", latest }); return; }
      const { data: signed, error } = await supabase.storage.from("perigee").createSignedUrls(FILES.map((f) => `${done.prefix}/${f}`), 3600);
      if (error) throw error;
      const urls = Object.fromEntries(FILES.map((f, i) => [f, signed?.[i]?.signedUrl || null]));
      const meta = await (await fetch(urls["meta.json"])).json();
      if (live) setState({ key, status: "ready", latest, build: done, meta, urls });
    })().catch((e) => { if (live) setState({ key, status: "error", error: e.message }); });
    return () => { live = false; };
  }, [key]);

  const current = state.key === key ? state : { status: key ? "loading" : "idle" };

  /** The Float32 grids, fetched once per build. */
  const loadGrids = () => {
    if (current.status !== "ready") return Promise.resolve(null);
    if (grids.current.key !== current.build.id) {
      const get = (f) => fetch(current.urls[f]).then((r) => r.arrayBuffer()).then((b) => new Float32Array(b));
      grids.current = { key: current.build.id, promise: Promise.all([get("velocity.bin"), get("signal.bin"), get("series.bin")])
        .then(([velocity, signal, series]) => ({ velocity, signal, series })) };
    }
    return grids.current.promise;
  };

  return { ...current, loadGrids };
}

/** Row and column of a lon/lat on the published grid, or null outside it. */
export function pixelAt(meta, lng, lat) {
  const [[w, s], [e, n]] = meta.bounds;
  if (lng < w || lng > e || lat < s || lat > n) return null;
  const col = Math.min(meta.width - 1, Math.floor(((lng - w) / (e - w)) * meta.width));
  const row = Math.min(meta.height - 1, Math.floor(((n - lat) / (n - s)) * meta.height));
  return { row, col };
}

const num = (v) => (Number.isFinite(v) ? v : null);

/** Least-squares slope, mm/yr, over the valid points of a series; null with fewer than 2. */
export function rate(series) {
  const pts = series.filter((p) => p.value != null);
  if (pts.length < 2) return null;
  const t0 = new Date(pts[0].date).getTime();
  const xs = pts.map((p) => (new Date(p.date).getTime() - t0) / (365.25 * 86400000));
  const ys = pts.map((p) => p.value);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  const sxx = xs.reduce((a, x) => a + (x - mx) ** 2, 0);
  if (!sxx) return null;
  return xs.reduce((a, x, i) => a + (x - mx) * (ys[i] - my), 0) / sxx;
}

/** Everything one pixel says: velocity, signal quality, its displacement series and recent rate. */
export function pointAt(meta, g, lng, lat) {
  const px = pixelAt(meta, lng, lat);
  if (!px || !g) return null;
  const i = px.row * meta.width + px.col;
  const n = meta.width * meta.height;
  const series = meta.dates.map((date, d) => ({ date, value: num(g.series[d * n + i]) == null ? null : Math.round(g.series[d * n + i] * 10) / 10 }));
  const last = meta.dates.at(-1);
  const recentFrom = last ? new Date(new Date(last).getTime() - 120 * 86400000).toISOString().slice(0, 10) : null;
  const recentPts = series.filter((p) => p.date >= recentFrom);
  const r = recentPts.filter((p) => p.value != null).length >= 3 ? rate(recentPts) : null;
  return {
    velocity: num(g.velocity[i]) == null ? null : Math.round(g.velocity[i] * 10) / 10,
    signal: num(g.signal[i]) == null ? null : Math.round(g.signal[i] * 100) / 100,
    recent: r == null ? null : Math.round(r * 10) / 10,
    series,
    passes: series.filter((p) => p.value != null).length,
  };
}
