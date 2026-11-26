/**
 * @jest-environment node
 *
 * Deleting a report from Perigee: admins only, InSAR reports only (the shared `reports`
 * table) or water body reports; the file goes first, and a failed file removal deletes nothing.
 */
const mockState = { admin: true, reports: [], water: [], removed: [], deleted: [], removeError: null };
jest.mock("@/lib/perigee/server", () => ({ NO_STORE: {}, currentUserIsAdmin: async () => mockState.admin }));
jest.mock("@/lib/supaBaseServer", () => {
  const table = (name) => {
    let id = null, del = false;
    const rows = () => (name === "reports" ? mockState.reports : mockState.water);
    const q = {
      select: () => q, delete: () => { del = true; return q; },
      eq: (_c, v) => { id = v; return q; },
      maybeSingle: () => Promise.resolve({ data: rows().find((r) => r.id === id) || null }),
      then: (ok) => { if (del) mockState.deleted.push([name, id]); return Promise.resolve({ error: null }).then(ok); },
    };
    return q;
  };
  return { supabaseServer: { from: table, storage: { from: (bucket) => ({ remove: async (paths) => {
    if (mockState.removeError) return { error: { message: mockState.removeError } };
    mockState.removed.push([bucket, ...paths]); return { error: null };
  } }) } } };
});
import { DELETE } from "@/app/api/perigee/reports/route";

const call = (body) => DELETE(new Request("http://x/api/perigee/reports", { method: "DELETE", body: JSON.stringify(body) }));
beforeEach(() => Object.assign(mockState, {
  admin: true, removeError: null, removed: [], deleted: [],
  reports: [{ id: 5, filename: "1/005_Telfer_Monthly_Report.pdf", type: "insar" }, { id: 6, filename: "1/radar.pdf", type: "radar" }],
  water: [{ id: 3, site_id: 1, pdf_name: "oct.pdf" }],
}));

test("only an admin can delete", async () => {
  mockState.admin = false;
  expect((await call({ source: "shared", id: 5 })).status).toBe(403);
  expect(mockState.deleted).toEqual([]);
});

test("an InSAR report: its PDF from 'Reports', then its row", async () => {
  expect((await call({ source: "shared", id: 5 })).status).toBe(200);
  expect(mockState.removed).toEqual([["Reports", "1/005_Telfer_Monthly_Report.pdf"]]);
  expect(mockState.deleted).toEqual([["reports", 5]]);
});

test("a radar report cannot be deleted from Perigee", async () => {
  expect((await call({ source: "shared", id: 6 })).status).toBe(404);
  expect(mockState.removed).toEqual([]);
});

test("a water body report: its PDF from 'water-reports', then its row", async () => {
  expect((await call({ source: "water", id: 3 })).status).toBe(200);
  expect(mockState.removed).toEqual([["water-reports", "1/oct.pdf"]]);
  expect(mockState.deleted).toEqual([["water_reports", 3]]);
});

test("if the file cannot be removed, nothing is deleted", async () => {
  mockState.removeError = "denied";
  const r = await call({ source: "shared", id: 5 });
  expect(r.status).toBe(502);
  expect((await r.json()).error).toMatch(/Nothing was deleted/);
  expect(mockState.deleted).toEqual([]);
});
