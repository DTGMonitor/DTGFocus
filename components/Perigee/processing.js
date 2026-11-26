"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { polygonAreaHa } from "@/lib/perigee/geo";

/**
 * A folder's HyP3 processing for the Manage tab: its plans and jobs (read under RLS), the
 * account's credits (admins), and the plan → confirm flow. The plan always comes from the
 * server, priced by HyP3; the cost sheet never opens with a made-up total, and only the
 * confirm route can spend.
 */
const RES = { "5x1": "20 m", "10x2": "40 m", "20x4": "80 m" };
const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "");

export function useFolderProcessing(folder, isAdmin, fallbackManage, build = null) {
  const real = folder && !folder.legacy && !!folder.outline;
  const { latest: buildLatest, status: buildStatus, meta: buildMeta, build: buildRow } = build || {};
  const [rows, setRows] = useState({ key: null, plans: [], jobs: [] });
  const [credits, setCredits] = useState(null);
  const [version, setVersion] = useState(0);
  const [options, setOptions] = useState(false);
  const [planning, setPlanning] = useState({ status: "idle" });
  const [plan, setPlan] = useState(null);
  const [notice, setNotice] = useState("");
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const key = real ? `${folder.id}#${version}` : null;

  useEffect(() => {
    if (!key) return undefined;
    let live = true;
    (async () => {
      const [p, j] = await Promise.all([
        supabase.from("perigee_plans").select("*").eq("folder_id", folder.id).order("created_at", { ascending: false }),
        supabase.from("perigee_jobs").select("*").eq("folder_id", folder.id).order("ref_date"),
      ]);
      if (live) setRows({ key, plans: p.error ? [] : p.data || [], jobs: j.error ? [] : j.data || [] });
    })().catch(() => {});
    return () => { live = false; };
  }, [key, folder?.id]);

  useEffect(() => {
    if (!real || !isAdmin) return undefined;
    let live = true;
    fetch("/api/perigee/hyp3/credits").then((r) => r.json()).then((c) => { if (live && !c.error) setCredits(c); }).catch(() => {});
    return () => { live = false; };
  }, [real, isAdmin, version]);

  const plans = useMemo(() => (rows.key === key ? rows.plans : []), [rows, key]);
  const jobs = useMemo(() => (rows.key === key ? rows.jobs : []), [rows, key]);

  const manage = useMemo(() => {
    if (!real) return fallbackManage;
    const n = (s) => jobs.filter((x) => x.status_code === s).length;
    const done = n("SUCCEEDED"), failed = n("FAILED"), open = n("PENDING") + n("RUNNING");
    const spent = jobs.reduce((s, x) => s + (Number(x.credit_cost) || 0), 0);
    const tracks = folder.coverage?.tracks || [];
    const passes = tracks.reduce((m, x) => Math.max(m, x.passes || 0), 0);
    const last = plans.find((p) => p.status !== "expired");
    const state = open ? "running" : failed && !done ? "problem" : jobs.length ? "decisions" : "decisions";

    // The time series (perigee-worker on GitHub Actions): the newest build, and the newest done one.
    const latestBuild = buildLatest || null;
    const doneBuild = buildStatus === "ready" ? { build: buildRow, meta: buildMeta } : null;
    const meta = doneBuild?.meta;
    const archived = jobs.filter((x) => x.archived_at).length;
    const lost = jobs.filter((x) => x.archive_error).length;

    const headline = !jobs.length && !meta && !latestBuild
      ? { title: "Ready to plan", detail: "Choose a track and resolution. HyP3 prices the pairs before anything is sent.", mark: "info", primary: isAdmin ? "Plan update" : null }
      : open ? null
        : latestBuild?.status === "running"
          ? { title: "Building the time series", detail: "MintPy is running on GitHub Actions. You can leave this page; the map updates when it publishes.", mark: "active", primary: null }
          : latestBuild?.status === "failed" && (!doneBuild || latestBuild.id !== doneBuild.build.id)
            ? { title: "The time series build failed", detail: `${latestBuild.error || "See History for the log."} It is tried again when new pairs arrive.`, mark: "failed", primary: isAdmin ? "Plan update" : null }
            : meta
              ? { title: "Published", detail: `Time series from ${meta.stats?.pairs} pairs over ${meta.dates.length} dates (${meta.dates[0]} → ${meta.dates.at(-1)}). Map, Analysis and Quality show it.${failed ? ` ${failed} pairs failed at HyP3; plan again to retry them.` : ""}`, mark: "done", primary: isAdmin ? "Plan update" : null }
              : { title: `${done} of ${jobs.length} pairs processed`, detail: `${failed ? `${failed} failed at HyP3; plan again to retry them. ` : ""}The worker collects them and builds the time series within about 6 hours (${archived} of ${done} collected${lost ? `; ${lost} expired before collection` : ""}).`, mark: failed ? "warn" : "done", primary: isAdmin ? "Plan update" : null };

    const history = [
      ...(latestBuild ? [{ when: when(latestBuild.started_at), what: `Time series build · ${latestBuild.status}${latestBuild.pairs ? ` · ${latestBuild.pairs} pairs` : ""}${latestBuild.dates ? `, ${latestBuild.dates} dates` : ""}${latestBuild.error ? ` · ${latestBuild.error}` : ""}`, who: latestBuild.run_url ? "GitHub Actions" : "" }] : []),
      ...plans.map((p) => ({ when: when(p.created_at), what: `Planned track ${p.track}, ${RES[p.looks]}, depth ${p.depth}: ${p.new_pairs} new pairs, ${p.total_credits} credits${p.reused_pairs ? ` (${p.reused_pairs} reused)` : ""} · ${p.status}${p.error ? ` · ${p.error}` : ""}`, who: p.confirmed_at ? `confirmed ${when(p.confirmed_at)}` : "" })),
    ];

    return {
      state,
      headline,
      context: `${folder.name} · ${folder.kind === "tsf" ? "Tailings" : folder.kind === "dump" ? "Dump" : "Pit wall"}`,
      progress: jobs.length ? ((done + failed) / jobs.length) * 100 : 0,
      step: open ? `HyP3 · ${open} pair${open === 1 ? "" : "s"} processing` : "",
      problem: { title: "Every pair failed at HyP3", detail: "Plan again to retry them. Failed jobs are not charged." },
      pipeline: {
        area: { status: "done", detail: `${polygonAreaHa(folder.outline)?.toFixed(1)} ha` },
        collect: { status: tracks.length ? "done" : "warn", detail: `${passes} passes · ${tracks.length} track${tracks.length === 1 ? "" : "s"}` },
        pairs: { status: !jobs.length ? null : open ? "active" : failed && !done ? "failed" : failed ? "warn" : "done", detail: jobs.length ? `${done}/${jobs.length} pairs` : "–" },
        series: latestBuild?.status === "running" ? { status: "active", detail: "MintPy running" }
          : latestBuild?.status === "failed" && !meta ? { status: "failed", detail: "build failed" }
            : meta ? { status: "done", detail: `${meta.dates.length} dates` } : { status: null, detail: "–" },
        reference: meta ? { status: "done", detail: meta.reference?.lat != null ? `${meta.reference.lat.toFixed(4)}, ${meta.reference.lon.toFixed(4)}` : meta.reference?.how } : { status: null, detail: "–" },
        publish: meta ? { status: "done", detail: String(doneBuild.build.finished_at || "").slice(0, 10) } : { status: null, detail: "–" },
      },
      // Ordered as the spec orders them: reference first, then failed pairs.
      needs: [
        ...(meta && meta.reference?.how !== "set on the folder"
          ? [{ id: "reference", info: true, title: "Reference point chosen automatically", reason: `MintPy used its most coherent pixel${meta.reference?.lat != null ? ` (${meta.reference.lat.toFixed(4)}, ${meta.reference.lon.toFixed(4)})` : ""}. Every value is relative to it.` }]
          : []),
        ...(failed && !open
          ? [{ id: "failed", title: `${failed} pair${failed === 1 ? "" : "s"} failed at HyP3`, reason: "Failed jobs are not charged. Plan again to retry them.", button: "Plan update" }]
          : []),
      ],
      tiles: {
        tracks: tracks.map((x) => {
          const pairs = jobs.filter((j) => plans.find((p) => p.id === j.plan_id)?.track === x.id);
          const ok = pairs.filter((j) => j.status_code === "SUCCEEDED").length;
          return { id: x.id, label: `Track ${x.path} · ${x.direction}`, published: meta?.track === x.id,
            detail: `${x.passes} passes found${pairs.length ? ` · ${ok} of ${pairs.length} pairs formed` : ""}` };
        }),
        credits: { left: credits?.remaining ?? null, total: credits?.perMonth ?? null, folder: spent },
        data: { span: `${folder.periodStart || "–"} → ${folder.periodEnd || "ongoing"}`, passes, pairs: jobs.length ? `${jobs.length} (${spent} credits spent)` : 0,
          results: meta ? `Published ${String(doneBuild.build.finished_at || "").slice(0, 10)}` : "Not built yet" },
        automatic: { on: false, note: "Nothing is processed until an admin plans and confirms it." },
      },
      area: { name: folder.name, size: `${polygonAreaHa(folder.outline)?.toFixed(1)} ha (the drawn outline)`, excluded: last?.dates_excluded || [],
        services: "ASF search · HyP3 · MintPy on GitHub Actions" + (folder.kind === "tsf" ? " · Copernicus (water area)" : ""),
        period: `${folder.periodStart || "–"} → ${folder.periodEnd || "ongoing"}`, engine: "ASF HyP3 · INSAR_ISCE_MULTI_BURST",
        settings: last ? `${RES[last.looks]}, each pass with the next ${last.depth}` : "Not planned yet" },
      history,
      jobs,
    };
  }, [real, fallbackManage, folder, jobs, plans, credits, isAdmin, buildLatest, buildStatus, buildMeta, buildRow]);

  const busyReason = real && (jobs.some((j) => j.status_code === "PENDING" || j.status_code === "RUNNING") || buildLatest?.status === "running")
    ? "A run is in progress: pricing a second update over it would be a second claim on the same credits." : "";
  const openPlan = () => {
    if (!real) { setNotice("Create a folder with New folder first; then plan its processing here."); return; }
    if (!isAdmin) { setNotice("Only an admin can plan processing."); return; }
    if (busyReason) { setNotice(busyReason); return; }
    setNotice(""); setPlanning({ status: "idle" }); setOptions(true);
  };

  const requestPlan = async ({ track, looks, depth }) => {
    setPlanning({ status: "loading" });
    try {
      const r = await fetch("/api/perigee/plan", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ folderId: folder.id, track, looks, depth }) });
      const p = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(p.error || `Planning failed (${r.status})`);
      refresh();
      if (!p.newPairs) { setPlanning({ status: "error", error: `Nothing new to process: all ${p.reusedPairs} pairs are already processed or running.` }); return; }
      setOptions(false); setPlanning({ status: "idle" });
      setPlan({
        id: p.id, credits: p.total, title: `Track ${p.track} · ${p.resolutionM} m · ${p.bursts} burst${p.bursts === 1 ? "" : "s"}`,
        passes: p.passes, newPairs: p.newPairs, reusedPairs: p.reusedPairs,
        before: p.remaining, after: p.remaining != null ? p.remaining - p.total : null,
        detail: `${p.creditsPerPair} credits per pair, priced by HyP3 · sent in ${p.submissions} submission${p.submissions === 1 ? "" : "s"} of at most 50 credits${p.excluded?.length ? ` · ${p.excluded.length} pass${p.excluded.length === 1 ? "" : "es"} left out (missing bursts)` : ""}`,
      });
    } catch (e) { setPlanning({ status: "error", error: e.message }); }
  };

  const confirm = async ({ planId, typedTotal }) => {
    setNotice("Sending to HyP3…");
    try {
      const r = await fetch("/api/perigee/plan/submit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ planId, typedTotal }) });
      const j = await r.json().catch(() => ({}));
      setNotice(r.ok
        ? `Sent ${j.submitted} pair${j.submitted === 1 ? "" : "s"} to HyP3 (${j.spent} credits)${j.adopted ? `; ${j.adopted} already at ASF were reused` : ""}. Status updates every 30 minutes.`
        : `${j.error || `Failed (${r.status})`}${j.submitted ? ` ${j.submitted} pairs were sent before it stopped.` : " No credits were spent."}`);
    } catch (e) { setNotice(`Could not reach the server: ${e.message}. Check Manage before trying again.`); }
    refresh();
  };

  return { manage, openPlan, busyReason, plan, setPlan, notice, setNotice, confirm, options, setOptions, planning, requestPlan, folder: real ? folder : null };
}
