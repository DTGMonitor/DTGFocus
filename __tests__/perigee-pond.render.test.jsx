/**
 * Pond inside Perigee: a site with a water facility appears as a tailings folder; the Map
 * opens on Ponding with the area chart; Pond details lists every measurement and shows an
 * unmeasured date with its reason (never 0); Analysis lists the facility as a Pond subject;
 * Reports lists the water body report.
 */
import { render, screen, fireEvent, within } from "@testing-library/react";

jest.mock("react-map-gl/maplibre", () => ({
  __esModule: true,
  default: function MockMap({ children }) { return <div data-testid="map">{children}</div>; },
  Source: function MockSource({ children }) { return <div data-testid="edges">{children}</div>; },
  Layer: function MockLayer() { return null; },
}));
jest.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}), { virtual: true });
jest.mock("@/components/Reusable/HeaderComponents/LogoSection", () => function MockLogo() { return <div />; });
jest.mock("recharts", () => new Proxy({}, {
  get: (_, k) => (k === "__esModule" ? false : function MockChart({ children }) { return <div data-chart={String(k)}>{children}</div>; }),
}));

const mockTables = {
  water_facilities: [{ id: 1, site_id: 9, key: "TSF A", sort_order: 0, crest_note: null }],
  clients: [{ id: 9, site_name: "Demo" }],
  water_measurements: [
    { facility_id: 1, date: "2026-09-30", area_ha: 12.5, area_uncertainty_ha: 0.4, quality: "Good", reason: null, edge_geojson: null },
    { facility_id: 1, date: "2026-10-31", area_ha: null, reason: "cloud over the facility", edge_geojson: null },
  ],
  water_scenes: [],
  water_rain: [{ site_id: 9, month: "2026-10-01", rain_mm: 4.2, days_with_data: 29, days_in_period: 31, model: "meteostat", source: "Meteostat daily (station 1)" }],
  water_reports: [{ id: 3, site_id: 9, month: "2026-10-01", pdf_name: "oct.pdf", automatic: true, generated_at: "2026-11-02" }],
  water_images: [{ date: "2026-09-30", kind: "mndwi", bucket: "Insar", path: "9/2026-09_MNDWI.png" }],
  reports: [{ id: 5, title: "Monthly Deformation Report", filename: "9/005_Demo_Monthly_Report.pdf", category: "deformation", date: "2026-10-02", created_at: "2026-10-02T00:00:00Z" }],
};
jest.mock("@/lib/supabaseClient", () => {
  const query = (table) => {
    const q = { select: () => q, eq: () => q, in: () => q, order: () => q, maybeSingle: () => q,
      then: (ok) => Promise.resolve({ data: mockTables[table] || [], error: null }).then(ok) };
    return q;
  };
  return { supabase: { from: query, auth: { getUser: async () => ({ data: { user: null } }) }, storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: "https://signed/oct.pdf" } }) }) } } };
});

import PerigeeApp from "@/components/Perigee/PerigeeApp";

test("a site with a water facility gets a tailings folder with its Pond", async () => {
  render(<PerigeeApp />);
  expect(await screen.findByText("Demo tailings")).toBeInTheDocument();

  // Map opens on Ponding; no outline stored, so it says so instead of drawing anything.
  expect(await screen.findByText(/No water edge outline stored yet/)).toBeInTheDocument();
  expect(screen.getByText(/Rainfall: Meteostat daily/)).toBeInTheDocument();
  expect(screen.getByText(/12\.5 ha ± 0\.4 · 2026-09-30/)).toBeInTheDocument();

  fireEvent.click(screen.getByText("Pond details ›"));
  const card = screen.getByTestId("pond-facility");
  expect(within(card).getByText(/2026-10-31: not measured — cloud over the facility/)).toBeInTheDocument();
  expect(screen.getAllByText("not measured").length).toBe(1);
  // Images: the date's MNDWI is signed and shown; kinds with no file say so.
  expect(await screen.findByAltText("MNDWI 2026-09-30")).toHaveAttribute("src", "https://signed/oct.pdf");
  expect(screen.getAllByText("None for this date").length).toBe(2);

  fireEvent.click(screen.getByRole("tab", { name: "Analysis" }));
  expect(screen.getByText("Pond · 1")).toBeInTheDocument();
  fireEvent.click(screen.getByText("TSF A"));
  expect(screen.getByRole("tab", { name: "Water area" })).toBeInTheDocument();
  expect(screen.getByRole("tab", { name: "Beach width" })).toBeDisabled();

  fireEvent.click(screen.getByRole("tab", { name: "Reports" }));
  // Shared InSAR reports (the engineers' `reports` table) sit beside Perigee's own.
  expect(screen.getAllByText("Monthly Deformation Report").length).toBeGreaterThan(0);
  expect(screen.getAllByText("Monthly deformation").length).toBeGreaterThan(0);

  // Details view: a sortable list with one row per report.
  fireEvent.click(screen.getByRole("tab", { name: /Details/ }));
  const table = screen.getByTestId("reports-details");
  expect(within(table).getAllByRole("row")).toHaveLength(3); // header + 2 reports
  fireEvent.click(within(table).getByText("Type"));
  const firstRow = within(table).getAllByRole("row")[1];
  expect(within(firstRow).getByText("Monthly deformation")).toBeInTheDocument(); // "M" before "W"
  fireEvent.click(within(table).getByText("Type")); // second click reverses
  expect(within(within(table).getAllByRole("row")[1]).getByText("Water body")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab", { name: /Thumbnails/ }));
  fireEvent.click(screen.getAllByText("Water body · Oct 2026")[0]);
  expect(await screen.findByTitle("Water body · Oct 2026")).toHaveAttribute("src", "https://signed/oct.pdf");
}, 30000); // a long click-through; slow when the whole suite runs in parallel
