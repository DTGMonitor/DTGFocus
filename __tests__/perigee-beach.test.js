/**
 * @jest-environment node
 *
 * Beach width, the owner's way: stations along the crest, across the beach into the pond to
 * the first water inside the outline; the narrowest wins; ± in quadrature; a verdict that
 * says "no change" only against a smallest change somebody set.
 */
import zlib from "node:zlib";
import { stationsAlong, measureSpokes, narrowest, widthUncertainty, widthVerdict, crestCaption, STATIONS } from "@/lib/perigee/beach";
import { decodePng } from "@/lib/perigee/png";

// A pond 1 km square at the equator; the crest is its south edge; water fills the north half.
const KM = 1000 / 111320;
const pond = { type: "Polygon", coordinates: [[[0, 0], [KM, 0], [KM, KM], [0, KM], [0, 0]]] };
const crest = { type: "LineString", coordinates: [[0, 0], [KM, 0]] };
const grid = (waterFromNorthM) => ({
  width: 100, height: 100, bounds: [[0, 0], [KM, KM]],
  // Row 0 is the north edge; a pixel is 10 m. Water from the north edge down to `waterFromNorthM`.
  water: (row) => row * 10 < waterFromNorthM,
});

test("the ± is the four parts in quadrature, rounded up", () => {
  expect(widthUncertainty("surveyed")).toBe(Math.ceil(Math.sqrt(100 + 121 + 9 + 64)));   // 18
  expect(widthUncertainty("drawn")).toBe(23);
  expect(widthUncertainty("suggested")).toBe(Math.ceil(Math.sqrt(100 + 121 + 900 + 64))); // 35
  expect(crestCaption("drawn")).toBe("To the provisional crest");
  expect(crestCaption("surveyed")).toBe("To the crest");
});

test("24 stations spaced evenly along the crest", () => {
  const { stations } = stationsAlong(crest);
  expect(stations).toHaveLength(STATIONS);
  expect(stations[0].m[0]).toBeCloseTo(1000 / 48, 0);     // half a spacing in
  expect(stations[23].m[0]).toBeCloseTo(1000 - 1000 / 48, 0);
});

test("each spoke runs from the crest into the pond to the first water; the narrowest is reported", () => {
  const spokes = measureSpokes(grid(500), crest, pond); // water starts 500 m north of the crest
  expect(spokes).toHaveLength(STATIONS);
  const best = narrowest(spokes, "drawn");
  expect(best.beach_min_m).toBeGreaterThanOrEqual(490);
  expect(best.beach_min_m).toBeLessThanOrEqual(505);
  expect(best.beach_uncertainty_m).toBe(23);
  expect(best.beach_where.stations).toBe(24);
});

test("no water inside the outline: no width at all, never 0", () => {
  expect(narrowest(measureSpokes(grid(0), crest, pond), "drawn")).toBeNull();
});

test("change only beyond the combined uncertainty; no change only against a set smallest change", () => {
  const a = { beach_min_m: 100, beach_uncertainty_m: 23 };
  expect(widthVerdict({ beach_min_m: 40, beach_uncertainty_m: 23 }, a)).toMatchObject({ result: "change", words: "Narrower by 60 m" });
  expect(widthVerdict({ beach_min_m: 95, beach_uncertainty_m: 23 }, a)).toMatchObject({ result: "indeterminate" });
  expect(widthVerdict({ beach_min_m: 99, beach_uncertainty_m: 23 }, a, 50)).toMatchObject({ result: "no change" });
  expect(widthVerdict(a, null)).toBeNull();
});

test("the PNG decoder reads the water layer the measurement asks for", () => {
  // A 3 × 2 grey PNG: rows [0,1,0] and [1,1,0], each row with filter 0.
  const raw = Buffer.from([0, 0, 1, 0, 0, 1, 1, 0]);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    return Buffer.concat([len, Buffer.from(type, "ascii"), data, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(3, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 0;
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
  const d = decodePng(png);
  expect([d.width, d.height, d.channels]).toEqual([3, 2, 1]);
  expect([...d.data]).toEqual([0, 1, 0, 1, 1, 0]);
});

test("a crest drawn well inside the outline still measures towards the pond, whichever way it was drawn", () => {
  // The crest runs 200 m inside the south edge; water is the north half (500 m from the south edge).
  const inside = (coords) => ({ type: "LineString", coordinates: coords });
  for (const c of [inside([[0, 0.2 * KM], [KM, 0.2 * KM]]), inside([[KM, 0.2 * KM], [0, 0.2 * KM]])]) {
    const spokes = measureSpokes(grid(500), c, pond);
    expect(spokes).toHaveLength(STATIONS);
    const best = narrowest(spokes, "drawn");
    expect(best.beach_min_m).toBeGreaterThanOrEqual(285);
    expect(best.beach_min_m).toBeLessThanOrEqual(310);
  }
});
