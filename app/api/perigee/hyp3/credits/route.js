import { NO_STORE, currentUserIsAdmin } from "@/lib/perigee/server";
import { getUser } from "@/lib/perigee/hyp3";

/** The HyP3 account's remaining credits, for the Manage tab (admins). Reads only. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await currentUserIsAdmin())) return Response.json({ error: "Admins only" }, { status: 403, headers: NO_STORE });
  try {
    const u = await getUser();
    return Response.json({ remaining: u.remaining_credits ?? null, perMonth: u.credits_per_month ?? null, status: u.application_status }, { headers: NO_STORE });
  } catch (e) {
    return Response.json({ error: e.message }, { status: 502, headers: NO_STORE });
  }
}
