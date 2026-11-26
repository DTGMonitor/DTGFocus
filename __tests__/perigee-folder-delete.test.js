/**
 * @jest-environment node
 *
 * Deleting a folder: admins only; the typed name must match; stored files go first (under
 * <site>/<folder>/, walked folder by folder); a failed file removal deletes nothing.
 */
const mockS = { admin: true, folder: null, tree: {}, removed: [], deleted: [], failRemove: false };
jest.mock("@/lib/perigee/server", () => ({ NO_STORE: {}, currentUserIsAdmin: async () => mockS.admin }));
jest.mock("@/lib/supaBaseServer", () => {
  const q = () => {
    let del = false;
    const o = {
      select: () => o, delete: () => { del = true; return o; }, eq: (_c, v) => { o.v = v; return o; },
      maybeSingle: () => Promise.resolve({ data: mockS.folder }),
      then: (ok) => { if (del) mockS.deleted.push(o.v); return Promise.resolve({ error: null }).then(ok); },
    };
    return o;
  };
  const bucket = {
    list: async (dir) => ({ data: mockS.tree[dir] || [], error: null }),
    remove: async (paths) => {
      if (mockS.failRemove) return { error: { message: "denied" } };
      mockS.removed.push(...paths);
      return { error: null };
    },
  };
  return { supabaseServer: { from: q, storage: { from: () => bucket } } };
});
import { DELETE } from "@/app/api/perigee/folders/route";

const ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const call = (body) => DELETE(new Request("http://x/api/perigee/folders", { method: "DELETE", body: JSON.stringify(body) }));
beforeEach(() => Object.assign(mockS, {
  admin: true, failRemove: false, removed: [], deleted: [],
  folder: { id: ID, site_id: 7, name: "North wall" },
  tree: {
    [`7/${ID}`]: [{ name: "pairs", id: null }, { name: "builds", id: null }],
    [`7/${ID}/pairs`]: [{ name: "S1_A", id: null }],
    [`7/${ID}/pairs/S1_A`]: [{ name: "a_unw_phase.tif", id: "1" }, { name: "a.txt", id: "2" }],
    [`7/${ID}/builds`]: [{ name: "b1", id: null }],
    [`7/${ID}/builds/b1`]: [{ name: "meta.json", id: "3" }],
  },
}));

test("only an admin, and only with the exact name", async () => {
  mockS.admin = false;
  expect((await call({ folderId: ID, confirmName: "North wall" })).status).toBe(403);
  mockS.admin = true;
  expect((await call({ folderId: ID, confirmName: "north wall" })).status).toBe(400);
  expect(mockS.deleted).toEqual([]);
});

test("every stored file under the folder goes, then the folder (the database cascades the rest)", async () => {
  const r = await call({ folderId: ID, confirmName: "North wall" });
  expect(r.status).toBe(200);
  expect(mockS.removed.sort()).toEqual([`7/${ID}/builds/b1/meta.json`, `7/${ID}/pairs/S1_A/a.txt`, `7/${ID}/pairs/S1_A/a_unw_phase.tif`]);
  expect(mockS.deleted).toEqual([ID]);
});

test("if the files cannot be removed, the folder stays", async () => {
  mockS.failRemove = true;
  const r = await call({ folderId: ID, confirmName: "North wall" });
  expect(r.status).toBe(502);
  expect(mockS.deleted).toEqual([]);
});
