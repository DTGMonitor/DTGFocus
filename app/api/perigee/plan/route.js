import { supabaseServer } from "@/lib/supaBaseServer";
import { NO_STORE, currentUser, currentUserIsAdmin } from "@/lib/perigee/server";
import { getUser, validateJobs } from "@/lib/perigee/hyp3";
import { LOOKS, MAX_BURSTS, MAX_CREDITS_PER_SUBMISSION, buildNetwork, chooseBursts, hyp3Jobs, intoSubmissions, searchBursts } from "@/lib/perigee/plan";

/**
 * Plan HyP3 processing for a folder (admins). POST { folderId, track, looks, depth }.
 * SPENDS NOTHING: bursts come from ASF's open catalogue and the price from HyP3's
 * validate_only. The plan is stored so the confirm route sends exactly what was priced.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const fail = (error, status = 400) => Response.json({ error }, { status, headers: NO_STORE });

export async function POST(request) {
  if (!(await currentUserIsAdmin())) return fail("Only an admin can plan processing.", 403);
  const user = await currentUser();
  const b = await request.json().catch(() => ({}));
  if (!/^[0-9a-f-]{36}$/i.test(b.folderId || "")) return fail("folderId is required");
  if (!LOOKS[b.looks]) return fail("Choose 20, 40 or 80 m.");
  if (![2, 3].includes(Number(b.depth))) return fail("Choose how passes are paired (2 or 3).");

  const { data: folder, error } = await supabaseServer.from("perigee_folders").select("*").eq("id", b.folderId).single();
  if (error || !folder) return fail("Folder not found.", 404);
  const track = (folder.coverage?.tracks || []).find((x) => x.id === b.track);
  if (!track) return fail("Choose one of the folder's Sentinel-1 tracks.");

  const end = folder.period_end || new Date().toISOString().slice(0, 10);
  try {
    // 1. Bursts over the outline, and the dates that have all of them.
    const byDate = await searchBursts(folder.outline, track, folder.period_start, end);
    const { burstIds, used, excluded } = chooseBursts(byDate);
    if (!burstIds.length) return fail("ASF has no Sentinel-1 bursts over this outline on that track in the period.");
    if (burstIds.length > MAX_BURSTS) return fail(`This outline needs ${burstIds.length} bursts; HyP3 accepts at most ${MAX_BURSTS} per job. Narrow the outline or split the folder.`);
    if (used.length < 2) return fail("Fewer than two passes have every burst, so there is nothing to pair. Choose a longer period.");

    // 2. Pairs; a pair already submitted for this folder (and not failed) is reused, not bought again.
    const pairs = buildNetwork(used, Number(b.depth));
    const all = hyp3Jobs({ folderId: folder.id, byDate, burstIds, pairs, looks: b.looks });
    const { data: have } = await supabaseServer.from("perigee_jobs").select("name, status_code").eq("folder_id", folder.id);
    const bought = new Set((have || []).filter((j) => j.status_code !== "FAILED").map((j) => j.name));
    const fresh = all.filter((j) => !bought.has(j.name));

    // 3. Priced by HyP3 (validate_only: checked, not submitted, not charged).
    const priced = fresh.length ? await validateJobs(fresh) : [];
    const jobs = fresh.map((j, i) => ({
      name: j.name, ref: pairs[all.indexOf(j)][0], sec: pairs[all.indexOf(j)][1],
      reference: j.job_parameters.reference, secondary: j.job_parameters.secondary,
      credits: priced[i]?.credit_cost ?? null,
    }));
    if (jobs.some((j) => j.credits == null)) return fail("HyP3 did not price every pair, so the plan cannot be confirmed. Try again.", 502);
    const perPair = Math.max(0, ...jobs.map((j) => j.credits));
    if (perPair > MAX_CREDITS_PER_SUBMISSION) {
      return fail(`Each pair costs ${perPair} credits at ${LOOKS[b.looks]} m with ${burstIds.length} bursts, above the ${MAX_CREDITS_PER_SUBMISSION}-credit per-job limit. Choose a coarser resolution or narrow the outline.`);
    }
    const total = jobs.reduce((s, j) => s + j.credits, 0);
    const me = await getUser();

    const { data: plan, error: pe } = await supabaseServer.from("perigee_plans").insert({
      folder_id: folder.id, track: track.id, looks: b.looks, depth: Number(b.depth), burst_ids: burstIds,
      dates_used: used, dates_excluded: excluded, jobs, new_pairs: jobs.length, reused_pairs: all.length - fresh.length,
      total_credits: total, remaining_before: me.remaining_credits ?? null, created_by: user?.id ?? null,
    }).select().single();
    if (pe) return fail(`Could not save the plan: ${pe.message}`, 500);

    return Response.json({
      id: plan.id, track: track.id, looks: b.looks, resolutionM: LOOKS[b.looks], depth: Number(b.depth),
      bursts: burstIds.length, passes: used.length, excluded, newPairs: jobs.length, reusedPairs: all.length - fresh.length,
      creditsPerPair: perPair, total, remaining: me.remaining_credits ?? null, submissions: intoSubmissions(jobs).length,
      period: `${folder.period_start} → ${folder.period_end || "today"}`,
    }, { headers: NO_STORE });
  } catch (e) {
    return fail(e.message, 502);
  }
}
