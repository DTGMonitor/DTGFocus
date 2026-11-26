/**
 * New folder wizard: an admin can create a tailings folder from nothing. Steps cannot be
 * skipped; Coverage and Period come from the (mocked) live search; Create saves the folder and
 * its pond, then asks for the first measuring. Nothing here can spend.
 */
import { render, screen, fireEvent, waitFor } from "@testing-library/react";

jest.mock("react-map-gl/maplibre", () => ({
  __esModule: true,
  default: function MockMap({ children }) { return <div data-testid="map">{children}</div>; },
  Source: function MockSource({ children }) { return <div>{children}</div>; },
  Layer: function MockLayer() { return null; },
}));
jest.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}), { virtual: true });
jest.mock("@/components/Reusable/HeaderComponents/LogoSection", () => function MockLogo() { return <div />; });
jest.mock("recharts", () => new Proxy({}, { get: (_, k) => (k === "__esModule" ? false : function MockChart({ children }) { return <div>{children}</div>; }) }));

const mockInserts = [];
jest.mock("@/lib/supabaseClient", () => {
  const tables = {
    user_sites: [{ role: "admin" }],
    clients: [{ id: 7, site_name: "New Mine", latitude: -2.5, longitude: 121.5 }],
  };
  const query = (table) => {
    let result = () => ({ data: tables[table] || [], error: null });
    const q = {
      select: () => q, eq: () => q, in: () => q, order: () => q, not: () => q, like: () => q, limit: () => q,
      maybeSingle: () => { result = () => ({ data: (tables[table] || [])[0] || null, error: null }); return q; },
      single: () => q,
      insert: (row) => { mockInserts.push({ table, row }); result = () => ({ data: { id: "11111111-2222-3333-4444-555555555555", ...row }, error: null }); return q; },
      then: (ok) => Promise.resolve(result()).then(ok),
    };
    return q;
  };
  return { supabase: { from: query, auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } } };
});

const TRACK = { id: "98-A", path: 98, direction: "ascending", passes: 17, first: "2026-05-06", last: "2026-11-09", dates: [], frames: [1], platforms: ["S1A"] };
global.fetch = jest.fn(async (url) => {
  const body = String(url).includes("/api/perigee/s1/search") ? { tracks: [TRACK], searchedAt: "2026-11-21T00:00:00Z" }
    : String(url).includes("/api/perigee/pond/measure") ? { ponds: [{ ok: true, dates: 30, measured: 21 }] }
      : String(url).includes("/api/basemap/status") ? { mapbox: false } : {};
  return { ok: true, json: async () => body };
});

import PerigeeApp from "@/components/Perigee/PerigeeApp";

test("an admin creates a tailings folder from nothing", async () => {
  render(<PerigeeApp />);
  fireEvent.click(await screen.findByText("New folder"));

  // Location: site, name, kind, outline (uploaded). Next stays disabled until all are valid.
  const next = () => screen.getByRole("button", { name: "Next" });
  expect(next()).toBeDisabled();
  fireEvent.change(await screen.findByLabelText("Site"), { target: { value: "7" } });
  fireEvent.change(screen.getByLabelText("Folder name"), { target: { value: "Main TSF" } });
  fireEvent.click(screen.getByLabelText(/Tailings \(TSF\)/));
  expect(next()).toBeDisabled();
  const gj = { type: "Feature", geometry: { type: "Polygon", coordinates: [[[121.5, -2.5], [121.51, -2.5], [121.51, -2.49], [121.5, -2.49], [121.5, -2.5]]] } };
  const file = new File([JSON.stringify(gj)], "tsf.geojson", { type: "application/geo+json" });
  fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [file] } });
  expect(await screen.findByText(/Outline: 123/)).toBeInTheDocument();
  expect(next()).not.toBeDisabled();

  // Coverage and Period come from the search.
  fireEvent.click(next());
  expect(await screen.findByText("17")).toBeInTheDocument();
  fireEvent.click(next());
  await screen.findAllByText("17");
  await waitFor(() => expect(next()).not.toBeDisabled());
  fireEvent.click(next());

  // Settings: pond name and automatic water area, with the method caveat.
  expect(screen.getByLabelText("Pond name")).toHaveValue("TSF 1");
  expect(screen.getByText(/simpler/)).toBeInTheDocument();
  fireEvent.click(next());

  // Review → Create: the folder and its pond are saved, then the first measuring runs.
  fireEvent.click(screen.getByRole("button", { name: "Create folder" }));
  expect(await screen.findByText("Folder created.")).toBeInTheDocument();
  expect(screen.getByText(/21 of 30 Sentinel-2 dates/)).toBeInTheDocument();
  const folder = mockInserts.find((i) => i.table === "perigee_folders").row;
  expect(folder).toMatchObject({ site_id: 7, name: "Main TSF", kind: "tsf", settings: { autoWater: true, pondName: "TSF 1" } });
  expect(folder.coverage.tracks[0].passes).toBe(17);
  expect(mockInserts.find((i) => i.table === "water_facilities").row).toMatchObject({ key: "TSF 1", folder_id: "11111111-2222-3333-4444-555555555555" });
}, 30000); // a long click-through; slow when the whole suite runs in parallel
