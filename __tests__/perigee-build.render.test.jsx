/**
 * Phase C in the browser: a folder with a published build shows its passes, a "Folder
 * average" in Analysis (the mean series inside the outline), Quality figures without an
 * invented grade, and Manage "Published". Pixel reading is tested directly.
 */
import { render, screen, fireEvent } from "@testing-library/react";
import { pixelAt, pointAt, rate } from "@/components/Perigee/build";

const META = {
  version: 1, build_id: "b1", track: "98-A", bounds: [[121.5, -2.5], [121.52, -2.48]], width: 2, height: 2,
  dates: ["2026-01-01", "2026-04-01", "2026-07-01"], velocity: { unit: "mm/yr", range: 30 },
  reference: { lat: -2.49, lon: 121.51, how: "MintPy auto: most coherent pixel" },
  stats: { pairs: 3, dates: 3, coverage_pct: 75, pixels_in_outline: 4, temporal_coherence_median: 0.82,
    velocity_p5_mm_yr: -12, velocity_p95_mm_yr: 3, mean_series_mm: [0, -2, -4] },
  method: { engine: "ASF HyP3 INSAR_ISCE_MULTI_BURST + MintPy smallbaselineApp", mintpy: "1.6.1", looks: "5x1", depth: 2, troposphere: "none", deramp: "none", topographic_residual: "yes" },
};
// Grids: row-major 2x2. Pixel (0,0) = top-left = north-west.
const GRIDS = {
  velocity: new Float32Array([-8, NaN, 1, 2]),
  signal: new Float32Array([0.9, 0.3, 0.8, 0.85]),
  series: new Float32Array([0, NaN, 0, 0, -2, NaN, 0.5, 1, -4, NaN, 1, 2]),
};

describe("reading a pixel", () => {
  test("lon/lat to row and column; outside is null", () => {
    expect(pixelAt(META, 121.505, -2.485)).toEqual({ row: 0, col: 0 });
    expect(pixelAt(META, 121.515, -2.495)).toEqual({ row: 1, col: 1 });
    expect(pixelAt(META, 121.6, -2.49)).toBeNull();
  });

  test("a pixel's velocity, signal and series; a masked pixel has no values, never 0", () => {
    const p = pointAt(META, GRIDS, 121.505, -2.485);
    expect(p).toMatchObject({ velocity: -8, signal: 0.9, passes: 3 });
    expect(p.series.map((x) => x.value)).toEqual([0, -2, -4]);
    const masked = pointAt(META, GRIDS, 121.515, -2.485);
    expect(masked.velocity).toBeNull();
    expect(masked.passes).toBe(0);
  });

  test("rate is the least-squares slope in mm/yr", () => {
    expect(rate([{ date: "2026-01-01", value: 0 }, { date: "2027-01-01", value: -10 }])).toBeCloseTo(-10 * 365.25 / 365, 2);
    expect(rate([{ date: "2026-01-01", value: 0 }])).toBeNull();
  });
});

// ------------------------------------------------------------------ the app with a build

jest.mock("react-map-gl/maplibre", () => ({
  __esModule: true,
  default: function MockMap({ children }) { return <div>{children}</div>; },
  Source: function MockSource({ children, type, url }) { return <div data-testid={`source-${type}`} data-url={url || ""}>{children}</div>; },
  Layer: function MockLayer() { return null; },
}));
jest.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}), { virtual: true });
jest.mock("@/components/Reusable/HeaderComponents/LogoSection", () => function MockLogo() { return <div />; });
jest.mock("recharts", () => new Proxy({}, { get: (_, k) => (k === "__esModule" ? false : function MockChart({ children }) { return <div>{children}</div>; }) }));

const FOLDER = {
  id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", site_id: 7, name: "North wall", kind: "wall", status: "published",
  outline: { type: "Polygon", coordinates: [[[121.5, -2.5], [121.52, -2.5], [121.52, -2.48], [121.5, -2.48], [121.5, -2.5]]] },
  period_start: "2026-01-01", coverage: { tracks: [{ id: "98-A", path: 98, direction: "ascending", passes: 3 }] },
};
const BUILD = { id: "b1", folder_id: FOLDER.id, track: "98-A", status: "done", prefix: "7/f/builds/b1", pairs: 3, dates: 3, started_at: "2026-11-20T00:00:00Z", finished_at: "2026-11-20T01:00:00Z" };
jest.mock("@/lib/supabaseClient", () => {
  const tables = () => ({ user_sites: [{ role: "client" }], perigee_folders: [FOLDER], perigee_builds: [BUILD] });
  const query = (table) => {
    let one = false;
    const q = { select: () => q, eq: () => q, in: () => q, order: () => q, limit: () => q, maybeSingle: () => { one = true; return q; },
      then: (ok) => Promise.resolve({ data: one ? (tables()[table] || [])[0] || null : tables()[table] || [], error: null }).then(ok) };
    return q;
  };
  return { supabase: { from: query, auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    storage: { from: () => ({ createSignedUrls: async (paths) => ({ data: paths.map((p) => ({ signedUrl: `https://signed/${p.split("/").pop()}` })), error: null }) }) } } };
});
global.fetch = jest.fn(async (url) => ({ ok: true, json: async () => (String(url).endsWith("meta.json") ? META : {}) }));

import PerigeeApp from "@/components/Perigee/PerigeeApp";

test("a built folder shows its layer, passes, average, quality and status", async () => {
  render(<PerigeeApp />);
  expect(await screen.findByText("2026-01-01 → 2026-07-01 · 3 passes")).toBeInTheDocument();
  expect(screen.getByTestId("source-image")).toHaveAttribute("data-url", "https://signed/velocity.png");
  // Products this build does not publish are disabled and say why; Velocity and Signal are open.
  expect(screen.getByRole("tab", { name: "Velocity" })).not.toHaveAttribute("aria-disabled", "true");
  expect(screen.getByRole("tab", { name: "Signal quality" })).not.toHaveAttribute("aria-disabled", "true");
  fireEvent.click(screen.getByRole("tab", { name: "Acceleration" }));
  expect(screen.getByText("Acceleration is not published for this folder yet.")).toBeInTheDocument();
  // The time control's default window (last 18 weeks) holds 2 of the 3 passes.
  expect(screen.getByTestId("time-summary")).toHaveTextContent("126 d · 2 passes");

  fireEvent.click(screen.getByRole("tab", { name: "Analysis" }));
  expect(screen.getByText("Folder average (inside the outline)")).toBeInTheDocument();
  // No trigger has been set on it, so it is never counted as within limits.
  expect(screen.getByText("No rule set · 1")).toBeInTheDocument();
  expect(screen.queryByText(/Within limits/)).not.toBeInTheDocument();
  expect(screen.getByText(/relative to MintPy auto|LOS · track 98-A/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("tab", { name: "Quality" }));
  expect(screen.getByText("Not graded yet")).toBeInTheDocument();
  expect(screen.getByText(/75 % of the outline is measured; median temporal coherence 0.82/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("tab", { name: "Manage" }));
  expect((await screen.findAllByText("Published")).length).toBeGreaterThanOrEqual(2); // the headline and the track tile
}, 30000);
