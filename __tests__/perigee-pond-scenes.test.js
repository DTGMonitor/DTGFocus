/** The owner's 3 × 2 "Water extent by month" grid: six calendar months, one cell each. */
import { monthCells } from "@/components/Perigee/PondScenes";

const outlined = { id: 8, key: "TSF 8", outline_geojson: { type: "Polygon", coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] } };
const bare = { id: 7, key: "TSF 7", outline_geojson: null };
const m = (facility_id, date, area_ha, reason) => ({ facility_id, date, area_ha, reason });

test("six calendar months ending at the given one; each measured month shows its newest clear date", () => {
  const cells = monthCells(outlined, [m(8, "2026-08-02", 28), m(8, "2026-08-20", 30), m(8, "2026-10-05", null, "cloud"), m(8, "2026-10-26", 20)], "2026-10");
  expect(cells.map((c) => c.label)).toEqual(["May", "Jun", "Jul", "Aug", "Sep", "Oct"]);
  expect(cells[3].scene).toEqual({ date: "2026-08-20", area: 30 });
  expect(cells[5].scene).toEqual({ date: "2026-10-26", area: 20 });
});

test("an empty month keeps its cell and says why; it never borrows another month", () => {
  const cells = monthCells(outlined, [m(8, "2026-09-12", null, "cloud"), m(8, "2026-10-26", 20)], "2026-10");
  expect(cells[4].scene).toBeUndefined();
  expect(cells[4].note).toBe("Too cloudy: no clear image this month");
  expect(cells[3].note).toBe("No image this month");
});

test("a pond without an outline lists its area instead of an image", () => {
  const cells = monthCells(bare, [m(7, "2026-10-02", 3.5)], "2026-10");
  expect(cells[5].scene).toBeUndefined();
  expect(cells[5].note).toBe("3.5 ha on 2 Oct · no outline to frame an image");
});
