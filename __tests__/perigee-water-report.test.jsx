/**
 * The monthly Water Body Report (the owner's design): its figures from the pond tables, and
 * its pages in the fixed order. Nothing invented: absent figures read "Not available", a dry
 * pond reads "Dry", and the beach width names its crest as provisional.
 */
import { render, screen } from "@testing-library/react";

jest.mock("recharts", () => new Proxy({}, { get: (_, k) => (k === "__esModule" ? false : function MockChart({ children }) { return <div>{children}</div>; }) }));
import { buildWaterReport, reportMonths } from "@/components/Perigee/report/data";
import WaterBodyReport from "@/components/Perigee/report/WaterBodyReport";

const SQ = { type: "Polygon", coordinates: [[[0, 0], [0.01, 0], [0.01, 0.01], [0, 0.01], [0, 0]]] };
const pond = {
  facilities: [
    { id: 7, key: "TSF 7", outline_geojson: SQ },
    { id: 8, key: "TSF 8", outline_geojson: SQ, crest_geojson: { type: "LineString", coordinates: [[0, 0], [0.01, 0]] }, crest_source: "drawn" },
  ],
  measurements: [
    { facility_id: 8, date: "2026-09-26", area_ha: 38.1, quality: "automatic · x", clear_pct: 100, beach_min_m: 80, beach_uncertainty_m: 23 },
    { facility_id: 8, date: "2026-10-16", area_ha: null, reason: "cloud", quality: "automatic · x", clear_pct: 30 },
    { facility_id: 8, date: "2026-10-26", area_ha: 21.3, quality: "automatic · x", clear_pct: 97, beach_min_m: 140, beach_uncertainty_m: 23 },
    { facility_id: 7, date: "2026-09-26", area_ha: 0, quality: "automatic · x", clear_pct: 100 },
    { facility_id: 7, date: "2026-10-26", area_ha: 0, quality: "automatic · x", clear_pct: 97 },
  ],
  rain: [{ month: "2026-10-01", rain_mm: 4.2, days_with_data: 29, days_in_period: 31, source: "Meteostat daily (station 94319)" }],
};
const site = { id: 1, name: "Telfer", client: "Client A" };
const folder = { name: "Telfer TSF" };

test("the figures for October", () => {
  const d = buildWaterReport({ site, folder, pond, month: "2026-10" });
  expect(reportMonths(pond.measurements)).toEqual(["2026-09", "2026-10"]);
  expect(d.facilities).toBe("TSF 8 and TSF 7"); // the main (wet) pond first
  expect(d.period).toBe("1 – 31 October 2026");
  expect(d.dataTo).toBe("26 October 2026");
  expect(d.pageTotal).toBe(7);
  expect(d.summary).toBe("During the reporting period the TSF 8 pond area decreased by 16.8 ha to 21.3 ha, TSF 7 remained dry, the narrowest beach at TSF 8 was 140 m.");
  expect(d.kpis[0]).toMatchObject({ label: "TSF 8 · Pond area", value: "21.3", unit: "ha", note: "Down 16.8 ha since Sep", highlight: true });
  expect(d.kpis[1]).toMatchObject({ label: "TSF 7 · Pond area", value: "Dry" });
  expect(d.kpis[2]).toMatchObject({ label: "TSF 8 · Narrowest beach", value: "140", unit: "m" });
  expect(d.kpis[2].note).toBe("±23 · to the provisional crest · Wider by 60 m");
  expect(d.kpis[3]).toMatchObject({ label: "Rain · Oct", value: "4.2", note: "29 of 31 days measured" });
  expect(d.availability).toContainEqual(["Clear scenes", "1 of 2 this month"]);
  expect(d.scenes).toEqual([{ date: "2026-10-16", clear: "30 %", used: false }, { date: "2026-10-26", clear: "97 %", used: true }]);
  // Six grid cells per facility, May to October; September and October have images.
  const tsf8 = d.grid[0];
  expect(tsf8.cells.map((c) => c.tag)).toEqual(["May", "June", "July", "August", "September", "October"]);
  expect(tsf8.cells[5]).toMatchObject({ date: "2026-10-26", value: "21.3 ha", current: true });
  expect(tsf8.cells[0]).toMatchObject({ empty: true, note: "No image" });
  expect(d.grid[1].cells[5].value).toBe("Dry");
  expect(d.trend[0]).toEqual(["Peak this period", "38.1 ha", "TSF 8 · September 2026"]);
  expect(d.method.find(([k]) => k === "Beach width")[1]).toMatch(/TSF 8: crest line drawn on the imagery, not surveyed/);
});

test("the pages, in the owner's order", () => {
  const d = buildWaterReport({ site, folder, pond, month: "2026-10" });
  const { container } = render(<WaterBodyReport data={d} images={{ 8: { "2026-10": "data:image/png;base64,AAAA" } }} />);
  expect(container.querySelectorAll(".wb-sheet")).toHaveLength(7);
  expect(screen.getByText("Executive summary")).toBeInTheDocument();
  expect(screen.getByText("Water extent by month · TSF 8")).toBeInTheDocument();
  expect(screen.getByText("Water extent by month · TSF 7")).toBeInTheDocument();
  expect(screen.getByText("Water area and rainfall")).toBeInTheDocument();
  expect(screen.getByText("Data and method")).toBeInTheDocument();
  expect(screen.getByText("Thank you")).toBeInTheDocument();
  expect(screen.getByText("Client A")).toBeInTheDocument();   // the client, once, as text on the cover
  expect(screen.getAllByText("Too cloudy").length).toBeGreaterThan(0);
});
