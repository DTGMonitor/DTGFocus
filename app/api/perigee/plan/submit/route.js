import { supabaseServer } from "@/lib/supaBaseServer";
import { NO_STORE, currentUser, currentUserIsAdmin } from "@/lib/perigee/server";
import { getUser, jobColumns, listJobsSince, submitJobs } from "@/lib/perigee/hyp3";
import { PLAN_TTL_HOURS, intoSubmissions } from "@/lib/perigee/plan";

/**
 * CONFIRM AND SPEND (admins). POST { planId, typedTotal }.
 *
 * The only route that submits to HyP3. Before anything is sent:
 *   - the plan exists, is still 'planned' and is under 24 h old;
 *   - typedTotal is exactly the plan's total (Perigee: exact typed confirmation);
 *   - the total is within PERIGEE_MAX_CREDITS_PER_PLAN (default 1000) and the account's
 *     remaining credits, checked again now;
 *   - the plan is claimed atomically, so a double click cannot submit twice.
 * Jobs are sent in submissions of at most 50 credits; each accepted job is written to
 * perigee_jobs at once. A job ASF already holds under the same name is adopted, not re-bought.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const fail = (error, status = 400) => Response.json({ error, spent: 0 }, { status, headers: NO_STORE });

export async function POST(request) {
  if (!(await currentUserIsAdmin())) return fail("Only an admin can confirm spending.", 403);
  const user = await currentUser();
  const b = await request.json().catch(() => ({}));
  if (!/^[0-9a-f-]{36}$/i.test(b.planId || "")) return fail("planId is required");

  const { data: plan } = await supabaseServer.from("perigee_plans").select("*").eq("id", b.planId).single();
  if (!plan) return fail("Plan not found.", 404);
  if (plan.status !== "planned") return fail(`This plan is ${plan.status}; it cannot be confirmed again.`, 409);
  if (Date.now() - new Date(plan.created_at).getTime() > PLAN_TTL_HOURS * 3600000) {
    await supabaseServer.from("perigee_plans").update({ status: "expired" }).eq("id", plan.id).eq("status", "planned");
    return fail("This plan is more than 24 hours old. Plan again so the price is current.", 409);
  }
  if (typeof b.typedTotal !== "number" || b.typedTotal !== plan.total_credits) return fail("The typed total does not match the plan. Nothing was sent.");
  if (plan.total_credits <= 0 || !plan.jobs?.length) return fail("Nothing to submit.");
  const ceiling = Number(process.env.PERIGEE_MAX_CREDITS_PER_PLAN || 1000);
  if (plan.total_credits > ceiling) return fail(`This plan is ${plan.total_credits} credits, above the ${ceiling}-credit limit per plan (PERIGEE_MAX_CREDITS_PER_PLAN). Shorten the period or raise the limit deliberately.`);

  let me;
  try { me = await getUser(); } catch (e) { return fail(`Could not check HyP3 credits: ${e.message}`, 502); }
  if (me.remaining_credits != null && me.remaining_credits < plan.total_credits) {
    return fail(`The account has ${me.remaining_credits} credits left; this plan needs ${plan.total_credits}.`, 409);
  }

  // Claim the plan: only one request can move it out of 'planned'.
  const { data: claimed } = await supabaseServer.from("perigee_plans")
    .update({ status: "submitting", confirmed_by: user?.id ?? null, confirmed_at: new Date().toISOString() })
    .eq("id", plan.id).eq("status", "planned").select("id");
  if (!claimed?.length) return fail("This plan is already being submitted.", 409);

  let sent = 0, adopted = 0, spent = 0;
  try {
    // Jobs ASF already holds under our names (e.g. a submission whose reply was lost).
    const existing = new Map((await listJobsSince(new Date(new Date(plan.created_at).getTime() - 3600000)))
      .filter((j) => j.status_code !== "FAILED").map((j) => [j.name, j]));
    const record = async (accepted, jobsByName) => {
      const rows = accepted.map((j) => ({ ...jobColumns(j), plan_id: plan.id, folder_id: plan.folder_id,
        ref_date: jobsByName[j.name].ref, sec_date: jobsByName[j.name].sec }));
      const { error } = await supabaseServer.from("perigee_jobs").upsert(rows, { onConflict: "name" });
      if (error) throw new Error(`HyP3 accepted the jobs but they could not be recorded: ${error.message}. They are in the HyP3 account under their names.`);
    };
    const byName = Object.fromEntries(plan.jobs.map((j) => [j.name, j]));

    const already = plan.jobs.filter((j) => existing.has(j.name));
    if (already.length) { await record(already.map((j) => existing.get(j.name)), byName); adopted = already.length; }

    for (const batch of intoSubmissions(plan.jobs.filter((j) => !existing.has(j.name)))) {
      const accepted = await submitJobs(batch.map((j) => ({
        job_type: "INSAR_ISCE_MULTI_BURST", name: j.name,
        job_parameters: { reference: j.reference, secondary: j.secondary, looks: plan.looks, apply_water_mask: false },
      })));
      await record(accepted, byName);
      sent += accepted.length;
      spent += accepted.reduce((s, j) => s + (Number(j.credit_cost) || 0), 0);
    }
    await supabaseServer.from("perigee_plans").update({ status: "submitted" }).eq("id", plan.id);
    await supabaseServer.from("perigee_folders").update({ status: "processing", updated_at: new Date().toISOString() }).eq("id", plan.folder_id);
    return Response.json({ submitted: sent, adopted, spent, total: plan.total_credits }, { headers: NO_STORE });
  } catch (e) {
    await supabaseServer.from("perigee_plans").update({ status: sent || adopted ? "partial" : "failed", error: e.message }).eq("id", plan.id);
    return Response.json({ error: e.message, submitted: sent, adopted, spent }, { status: 502, headers: NO_STORE });
  }
}
