import { supabaseServer } from "@/lib/supaBaseServer";
import { cronAuthorised } from "@/lib/perigee/server";
import { jobColumns, listJobsSince } from "@/lib/perigee/hyp3";

/**
 * HyP3 job status (pg_cron -> perigee_hyp3_tick(), every 30 min while jobs are open).
 * Reads the account's job list once, updates every open perigee_jobs row, and closes a plan
 * whose jobs have all finished. Spends nothing.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handle(request) {
  if (!process.env.CRON_SECRET) return Response.json({ error: "CRON_SECRET is not configured; refusing to run." }, { status: 500 });
  if (!cronAuthorised(request)) return Response.json({ error: "Unauthorised" }, { status: 401 });
  try {
    const { data: open, error } = await supabaseServer.from("perigee_jobs").select("id, hyp3_job_id, plan_id, request_time")
      .in("status_code", ["PENDING", "RUNNING"]).order("request_time").limit(1000);
    if (error) throw new Error(error.message);
    if (!open?.length) return Response.json({ open: 0 });

    const since = new Date(new Date(open[0].request_time || Date.now()).getTime() - 3600000);
    const byId = new Map((await listJobsSince(since)).map((j) => [j.job_id, j]));
    let changed = 0;
    for (const row of open) {
      const j = byId.get(row.hyp3_job_id);
      if (!j) continue;
      const { error: ue } = await supabaseServer.from("perigee_jobs").update(jobColumns(j)).eq("id", row.id);
      if (!ue) changed++;
    }

    // A submitted plan whose jobs are all finished is complete.
    for (const planId of [...new Set(open.map((r) => r.plan_id).filter(Boolean))]) {
      const { data: left } = await supabaseServer.from("perigee_jobs").select("id").eq("plan_id", planId).in("status_code", ["PENDING", "RUNNING"]).limit(1);
      if (!left?.length) await supabaseServer.from("perigee_plans").update({ status: "complete" }).eq("id", planId).in("status", ["submitted", "partial"]);
    }
    return Response.json({ open: open.length, updated: changed });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
