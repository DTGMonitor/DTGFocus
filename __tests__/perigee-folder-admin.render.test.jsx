/**
 * Changing a folder from Manage → Area & processing (admins): edit name and period (the
 * coverage is searched again for a new period), add a pond with its own outline, delete a
 * pond, and delete the folder only after typing its name.
 */
import { render, screen, fireEvent, within, waitFor } from "@testing-library/react";

jest.mock("react-map-gl/maplibre", () => ({
  __esModule: true,
  default: function MockMap({ children }) { return <div>{children}</div>; },
  Source: function MockSource({ children }) { return <div>{children}</div>; },
  Layer: function MockLayer() { return null; },
}));
jest.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}), { virtual: true });
jest.mock("@/components/Reusable/HeaderComponents/LogoSection", () => function MockLogo() { return <div />; });
jest.mock("recharts", () => new Proxy({}, { get: (_, k) => (k === "__esModule" ? false : function MockChart({ children }) { return <div>{children}</div>; }) }));

const SQUARE = { type: "Polygon", coordinates: [[[121.5, -2.5], [121.51, -2.5], [121.51, -2.49], [121.5, -2.49], [121.5, -2.5]]] };
const FOLDER = {
  id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", site_id: 7, name: "Main TSF", kind: "tsf", outline: SQUARE, period_start: "2026-01-01", period_end: null,
  coverage: { tracks: [{ id: "98-A", path: 98, direction: "ascending", passes: 25 }] },
};
const mockWrites = [];
jest.mock("@/lib/supabaseClient", () => {
  const tables = () => ({
    user_sites: [{ role: "admin" }], perigee_folders: [FOLDER],
    water_facilities: [{ id: 5, site_id: 7, key: "TSF 1", folder_id: FOLDER.id, sort_order: 0, outline_geojson: SQUARE },
      { id: 2, site_id: 7, key: "TSF 7", folder_id: null, sort_order: 0, outline_geojson: null }],
    water_measurements: [{ facility_id: 2, date: "2026-09-30", area_ha: 1.2 }, { facility_id: 2, date: "2026-08-31", area_ha: 0 }],
  });
  const query = (table) => {
    let one = false;
    let write = null;
    const q = {
      select: () => q, in: () => q, order: () => q, limit: () => q,
      eq: (c, v) => { if (write) write.where = [c, v]; return q; },
      maybeSingle: () => { one = true; return q; }, single: () => { one = true; return q; },
      update: (row) => { write = { table, op: "update", row }; mockWrites.push(write); return q; },
      insert: (row) => { write = { table, op: "insert", row }; mockWrites.push(write); return q; },
      delete: () => { write = { table, op: "delete" }; mockWrites.push(write); return q; },
      then: (ok) => Promise.resolve(write
        ? { data: write.op === "insert" ? { id: 99 } : null, error: null }
        : { data: one ? (tables()[table] || [])[0] || null : tables()[table] || [], error: null }).then(ok),
    };
    return q;
  };
  return { supabase: { from: query, auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } } };
});
const calls = [];
global.fetch = jest.fn(async (url, init) => {
  calls.push({ url: String(url), method: init?.method || "GET", body: init?.body ? JSON.parse(init.body) : null });
  const u = String(url);
  const body = u.includes("/s1/search") ? { tracks: [{ id: "98-A", path: 98, direction: "ascending", passes: 30 }], searchedAt: "x" }
    : u.includes("/pond/measure") ? { ponds: [{ ok: true, dates: 30, measured: 20 }] }
      : u.includes("/api/perigee/folders") ? { deleted: FOLDER.id } : {};
  return { ok: true, json: async () => body };
});

import PerigeeApp from "@/components/Perigee/PerigeeApp";

async function openArea() {
  render(<PerigeeApp />);
  expect(await screen.findByText("Main TSF")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab", { name: "Manage" }));
  fireEvent.click(await screen.findByRole("tab", { name: "Area & processing" }));
  return screen.findByText("Delete folder…");
}

beforeEach(() => { mockWrites.length = 0; calls.length = 0; });

test("edit the name and period; the coverage is searched again", async () => {
  await openArea();
  fireEvent.click(screen.getAllByRole("button", { name: /Edit area & period/ }).at(-1));
  const sheet = await screen.findByRole("dialog", { name: /Edit area & period/ });
  fireEvent.change(within(sheet).getByLabelText("Folder name"), { target: { value: "Main TSF east" } });
  fireEvent.change(within(sheet).getByLabelText("From"), { target: { value: "2025-06-01" } });
  fireEvent.click(within(sheet).getByRole("button", { name: "Save" }));
  await waitFor(() => expect(mockWrites.find((w) => w.table === "perigee_folders")).toBeTruthy());
  const w = mockWrites.find((x) => x.table === "perigee_folders");
  expect(w.row).toMatchObject({ name: "Main TSF east", period_start: "2025-06-01", period_end: null });
  expect(w.row.coverage.tracks[0].passes).toBe(30);
  expect(calls.some((c) => c.url.includes("/s1/search"))).toBe(true);
}, 30000);

test("add a pond, delete a pond, and delete the folder by typing its name", async () => {
  await openArea();
  // Add a pond with its own outline (uploaded); it is measured straight away.
  fireEvent.click(screen.getByRole("button", { name: /Add pond/ }));
  const sheet = await screen.findByRole("dialog", { name: /Add a pond/ });
  fireEvent.change(within(sheet).getByLabelText("Pond name"), { target: { value: "TSF 2" } });
  const file = new File([JSON.stringify(SQUARE)], "p.geojson");
  fireEvent.change(sheet.querySelector("input[type=file]"), { target: { files: [file] } });
  await within(sheet).findByText(/Outline: 123/);
  fireEvent.click(within(sheet).getByRole("button", { name: "Add pond" }));
  await waitFor(() => expect(calls.some((c) => c.url.includes("/pond/measure"))).toBe(true));
  expect(mockWrites.find((w) => w.table === "water_facilities" && w.op === "insert").row)
    .toMatchObject({ key: "TSF 2", folder_id: FOLDER.id, site_id: 7, sort_order: 1 });
  expect(calls.find((c) => c.url.includes("/pond/measure")).body).toMatchObject({ folderId: FOLDER.id, facilityId: 99, reset: false });

  // Delete a pond.
  fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
  const pondDialog = await screen.findByRole("dialog", { name: "Delete pond TSF 1?" });
  fireEvent.click(within(pondDialog).getByRole("button", { name: "Delete pond" }));
  await waitFor(() => expect(mockWrites.some((w) => w.table === "water_facilities" && w.op === "delete" && w.where?.[1] === 5)).toBe(true));

  // Delete the folder: only after typing its exact name.
  fireEvent.click(screen.getByRole("button", { name: "Delete folder…" }));
  const confirm = await screen.findByRole("dialog", { name: "Delete folder Main TSF?" });
  const go = within(confirm).getByRole("button", { name: "Delete folder" });
  expect(go).toBeDisabled();
  fireEvent.change(within(confirm).getByLabelText("Type the name to confirm"), { target: { value: "Main TSF" } });
  expect(go).not.toBeDisabled();
  fireEvent.click(go);
  await waitFor(() => expect(calls.some((c) => c.url.includes("/api/perigee/folders") && c.method === "DELETE")).toBe(true));
  expect(calls.find((c) => c.method === "DELETE").body).toEqual({ folderId: FOLDER.id, confirmName: "Main TSF" });
}, 30000);

test("add pond can continue an older pond's history instead of duplicating it", async () => {
  await openArea();
  fireEvent.click(screen.getByRole("button", { name: /Add pond/ }));
  const sheet = await screen.findByRole("dialog", { name: /Add a pond/ });
  // Typing an existing name is caught, with the way out named.
  fireEvent.change(within(sheet).getByLabelText("Pond name"), { target: { value: "TSF 7" } });
  expect(await within(sheet).findByText(/TSF 7 already exists on this site with its history/)).toBeInTheDocument();
  // Continue TSF 7: its two months come with it; it gets this folder and the drawn outline.
  fireEvent.click(within(sheet).getByLabelText("Continue TSF 7"));
  expect(within(sheet).getByText(/2 measured months, entered before Perigee/)).toBeInTheDocument();
  expect(within(sheet).getByLabelText("Pond name")).toBeDisabled();
  fireEvent.change(sheet.querySelector("input[type=file]"), { target: { files: [new File([JSON.stringify(SQUARE)], "p.geojson")] } });
  await within(sheet).findByText(/Outline: 123/);
  fireEvent.click(within(sheet).getByRole("button", { name: "Add pond" }));
  await waitFor(() => expect(calls.some((c) => c.url.includes("/pond/measure"))).toBe(true));
  const w = mockWrites.find((x) => x.table === "water_facilities" && x.op === "update");
  expect(w.row).toMatchObject({ folder_id: FOLDER.id, sort_order: 1 });
  expect(w.row.outline_geojson).toEqual(SQUARE);
  expect(w.where).toEqual(["id", 2]);
  expect(mockWrites.some((x) => x.table === "water_facilities" && x.op === "insert")).toBe(false);
  expect(calls.find((c) => c.url.includes("/pond/measure")).body).toMatchObject({ facilityId: 2, reset: false });
  expect(await screen.findByText(/TSF 7 now belongs to Main TSF, with its 2 earlier months/)).toBeInTheDocument();
}, 30000);
