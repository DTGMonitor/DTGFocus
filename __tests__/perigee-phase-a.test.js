jest.mock("@/lib/perigee/server", () => ({ cdseAccessToken: async () => "x" }));
import { polygonAreaHa, outlineProblem, polygonFromVertices, polygonToWkt } from "@/lib/perigee/geo";
import { readStatistics, MIN_CLEAR_PCT } from "@/lib/perigee/pondMeasure";

describe("outline geometry", () => {
  const square = polygonFromVertices([[0, 0], [0.01, 0], [0.01, 0.01], [0, 0.01]]);

  test("area of a 0.01° square at the equator is about 124 ha", () => {
    // Spherical: R² · Δλ · (sin φ2 − sin φ1) = 6378137² · 1.745e-4 · 1.745e-4 ≈ 123.9 ha
    expect(polygonAreaHa(square)).toBeCloseTo(123.9, 0);
  });

  test("outline problems are explained, a good outline has none", () => {
    expect(outlineProblem(null)).toMatch(/Draw an outline/);
    expect(outlineProblem(polygonFromVertices([[0, 0], [0.00001, 0], [0, 0.00001]]))).toMatch(/too small/);
    expect(outlineProblem(polygonFromVertices([[0, 0], [5, 0], [5, 5], [0, 5]]))).toMatch(/too large/);
    expect(outlineProblem(square)).toBe("");
  });

  test("WKT for ASF search", () => {
    expect(polygonToWkt(square)).toBe("POLYGON((0 0,0.01 0,0.01 0.01,0 0.01,0 0))");
  });
});

describe("Copernicus statistics → water rows (Perigee's rules)", () => {
  const day = (date, water, clear, noData = 0) => ({
    interval: { from: `${date}T00:00:00Z` },
    outputs: {
      water: { bands: { B0: { stats: { mean: water, sampleCount: 100, noDataCount: noData } } } },
      clear: { bands: { B0: { stats: { mean: clear, sampleCount: 100, noDataCount: noData } } } },
    },
  });

  test("a clear date gets an area; a cloudy one gets NULL with its reason, never 0; no image is skipped", () => {
    const rows = readStatistics({ data: [day("2026-10-01", 0.25, 1), day("2026-10-06", 0.1, 0.5), day("2026-10-11", 0, 0, 100)] }, 40);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ date: "2026-10-01", area_ha: 10, clear_pct: 100, reason: null });
    expect(rows[1].area_ha).toBeNull();
    expect(rows[1].reason).toMatch(`needs ${MIN_CLEAR_PCT} %`);
  });

  test("a partly cloudy but usable date says how clear it was", () => {
    const [row] = readStatistics({ data: [day("2026-10-01", 0.2, 0.9)] }, 10);
    expect(row.area_ha).toBe(2);
    expect(row.quality).toMatch(/90 % of the pond cloud-free/);
  });
});
