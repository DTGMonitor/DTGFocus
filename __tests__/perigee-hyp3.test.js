/**
 * @jest-environment node
 *
 * Phase B: planning helpers, and the ONLY route that spends (plan/submit), with HyP3 mocked.
 * The guards are the point: wrong total, stale plan, ceiling, credits, double submit.
 */
import { buildNetwork, chooseBursts, intoSubmissions, jobName, MAX_CREDITS_PER_SUBMISSION } from "@/lib/perigee/plan";

describe("planning helpers", () => {
  test("each pass pairs with the next `depth` passes", () => {
    expect(buildNetwork(["a", "b", "c", "d"], 2)).toEqual([["a", "b"], ["a", "c"], ["b", "c"], ["b", "d"], ["c", "d"]]);
    expect(buildNetwork(["a", "b", "c", "d"], 3)).toHaveLength(6);
  });

  test("the burst set most dates share wins; a date missing a burst is excluded with its reason", () => {
    const r = chooseBursts({
      "2026-01-01": { X: "g1", Y: "g2" }, "2026-01-13": { X: "g3", Y: "g4" }, "2026-01-25": { X: "g5" },
    });
    expect(r.burstIds).toEqual(["X", "Y"]);
    expect(r.used).toEqual(["2026-01-01", "2026-01-13"]);
    expect(r.excluded).toEqual([{ date: "2026-01-25", reason: "missing burst Y" }]);
  });

  test("submissions never cross the per-job credit limit", () => {
    const jobs = Array.from({ length: 12 }, (_, i) => ({ name: `j${i}`, credits: 10 }));
    const subs = intoSubmissions(jobs);
    expect(subs.map((s) => s.length)).toEqual([5, 5, 2]);
    subs.forEach((s) => expect(s.reduce((a, j) => a + j.credits, 0)).toBeLessThanOrEqual(MAX_CREDITS_PER_SUBMISSION));
  });

  test("job names are deterministic per folder and pair", () => {
    expect(jobName("abcdef12-3456-7890-abcd-ef1234567890", "2026-01-01", "2026-01-13")).toBe("dtg-abcdef12-20260101_20260113");
  });
});

// ------------------------------------------------------------------ the spend route

const mockDb = { perigee_plans: [], perigee_jobs: [], perigee_folders: [] };
jest.mock("@/lib/supaBaseServer", () => {
  const table = (name) => {
    let rows = () => mockDb[name];
    const filters = [];
    let op = null;
    const apply = () => mockDb[name].filter((r) => filters.every((f) => f(r)));
    const q = {
      select: () => q, single: () => { op = op || "single"; return q; },
      eq: (c, v) => { filters.push((r) => r[c] === v); return q; },
      in: (c, vs) => { filters.push((r) => vs.includes(r[c])); return q; },
      limit: () => q, order: () => q,
      update: (patch) => { op = { patch }; return q; },
      upsert: (list) => { for (const r of list) { const i = mockDb[name].findIndex((x) => x.name === r.name); if (i >= 0) mockDb[name][i] = { ...mockDb[name][i], ...r }; else mockDb[name].push(r); } op = "done"; return q; },
      then: (ok) => {
        let result;
        if (op && op.patch) { const hit = apply(); hit.forEach((r) => Object.assign(r, op.patch)); result = { data: hit, error: null }; }
        else if (op === "single") result = { data: apply()[0] || null, error: null };
        else if (op === "done") result = { error: null };
        else result = { data: apply(), error: null };
        void rows;
        return Promise.resolve(result).then(ok);
      },
    };
    return q;
  };
  return { supabaseServer: { from: table } };
});
jest.mock("@/lib/perigee/server", () => ({
  NO_STORE: {}, currentUserIsAdmin: async () => true, currentUser: async () => ({ id: "admin-1" }),
}));
const mockSubmit = jest.fn();
let mockRemaining = 7692;
jest.mock("@/lib/perigee/hyp3", () => ({
  getUser: async () => ({ remaining_credits: mockRemaining }),
  listJobsSince: async () => [],
  submitJobs: (...a) => mockSubmit(...a),
  jobColumns: (j) => ({ hyp3_job_id: j.job_id, name: j.name, status_code: j.status_code, credit_cost: j.credit_cost }),
}));

import { POST } from "@/app/api/perigee/plan/submit/route"; // jest.mock calls above are hoisted over this

const PLAN_ID = "11111111-1111-1111-1111-111111111111";
function seedPlan(over = {}) {
  const jobs = Array.from({ length: 8 }, (_, i) => ({ name: `dtg-f-${i}`, ref: "2026-01-01", sec: "2026-01-13", reference: ["r"], secondary: ["s"], credits: 10 }));
  mockDb.perigee_plans = [{ id: PLAN_ID, folder_id: "f", status: "planned", created_at: new Date().toISOString(), total_credits: 80, looks: "5x1", jobs, ...over }];
  mockDb.perigee_jobs = [];
}
const call = (body) => POST(new Request("http://x/api/perigee/plan/submit", { method: "POST", body: JSON.stringify(body) }));

describe("confirm and spend", () => {
  beforeEach(() => {
    mockSubmit.mockReset();
    mockSubmit.mockImplementation(async (jobs) => jobs.map((j, i) => ({ job_id: `id-${j.name}-${i}`, name: j.name, status_code: "PENDING", credit_cost: 10 })));
    mockRemaining = 7692;
    delete process.env.PERIGEE_MAX_CREDITS_PER_PLAN;
  });

  test("a wrong typed total sends nothing", async () => {
    seedPlan();
    const r = await call({ planId: PLAN_ID, typedTotal: 79 });
    expect(r.status).toBe(400);
    expect(mockSubmit).not.toHaveBeenCalled();
    expect(mockDb.perigee_plans[0].status).toBe("planned");
  });

  test("a typed string is not a typed number", async () => {
    seedPlan();
    expect((await call({ planId: PLAN_ID, typedTotal: "80" })).status).toBe(400);
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  test("a plan older than 24 h must be re-planned", async () => {
    seedPlan({ created_at: new Date(Date.now() - 25 * 3600000).toISOString() });
    expect((await call({ planId: PLAN_ID, typedTotal: 80 })).status).toBe(409);
    expect(mockDb.perigee_plans[0].status).toBe("expired");
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  test("the per-plan ceiling and the remaining credits are enforced", async () => {
    seedPlan();
    process.env.PERIGEE_MAX_CREDITS_PER_PLAN = "50";
    expect((await call({ planId: PLAN_ID, typedTotal: 80 })).status).toBe(400);
    delete process.env.PERIGEE_MAX_CREDITS_PER_PLAN;
    mockRemaining = 20;
    expect((await call({ planId: PLAN_ID, typedTotal: 80 })).status).toBe(409);
    expect(mockSubmit).not.toHaveBeenCalled();
  });

  test("the exact total submits in batches of at most 50 credits, records every job, and cannot run twice", async () => {
    seedPlan();
    const r = await call({ planId: PLAN_ID, typedTotal: 80 });
    const j = await r.json();
    expect(r.status).toBe(200);
    expect(j).toMatchObject({ submitted: 8, spent: 80 });
    expect(mockSubmit.mock.calls.map((c) => c[0].length)).toEqual([5, 3]);
    expect(mockDb.perigee_jobs).toHaveLength(8);
    expect(mockDb.perigee_plans[0].status).toBe("submitted");

    mockSubmit.mockClear();
    expect((await call({ planId: PLAN_ID, typedTotal: 80 })).status).toBe(409);
    expect(mockSubmit).not.toHaveBeenCalled();
  });
});
