// Map products (spec v9 S06 + MAP-DETAIL-v8 per-product table).
// Legend ranges and labels are the ones the spec states. Perigee's own per-layer legend
// definitions (src/dtg_insar/api/palette.py, branch b2-map-palette) are the authority; when the
// data is connected, the server's legend replaces `legend` here. No new palettes are invented:
// `ramp` names the spec's family only ("diverging", "teal", "blocks").
export const PRODUCT_GROUPS = [
  [
    { id: "velocity", label: "Velocity", legend: { ramp: "diverging", min: -30, max: 30, unit: "mm/yr" }, panel: "point", relative: true, rate: true },
    { id: "displacement", label: "Displacement", legend: { ramp: "diverging", min: -150, max: 150, unit: "mm" }, panel: "point", relative: true, rain: true },
    { id: "acceleration", label: "Acceleration", legend: { ramp: "diverging", unit: "mm/yr²" }, panel: "area", note: "Indication only. A trend change is never claimed beyond its σ." },
    { id: "vertical", label: "Vertical", legend: { ramp: "diverging", min: -30, max: 30, unit: "mm/yr" }, panel: "point", needsTwoTracks: true, rate: true },
    { id: "east_west", label: "East-west", legend: { ramp: "diverging", min: -30, max: 30, unit: "mm/yr" }, panel: "point", needsTwoTracks: true, rate: true },
  ],
  [
    { id: "signal", label: "Signal quality", legend: { ramp: "teal", min: 0, max: 1, unit: "" }, panel: "chart", chart: "share of area reliable / medium / blind" },
    { id: "coverage", label: "Coverage", legend: { ramp: "teal", min: 0, max: 100, unit: "%" }, panel: "chart", chart: "pass-by-pass strip (measured / gap) and longest gap" },
    { id: "reliability", label: "Reliability", legend: { ramp: "blocks", blocks: ["trusted", "use with care", "not reliable"] }, panel: "point" },
  ],
  [
    { id: "ponding", label: "Ponding", legend: { ramp: "blocks", blocks: ["water", "new since last scene"] }, panel: "chart", chart: "water area per scene", note: "Small ponds may be missed." },
    { id: "surface", label: "Surface change", legend: { ramp: "blocks", blocks: ["changed", "no change"] }, panel: "area", note: "This is not movement: it is amplitude change between scenes." },
  ],
];
export const PRODUCTS = PRODUCT_GROUPS.flat();

// Colour families used only to draw the legend swatch. Diverging: blue = toward the
// satellite, red = away (line of sight), as the spec's legend hover text states.
export const RAMPS = {
  diverging: "linear-gradient(to bottom, #2E6EB8, #F7F5F0, #CC2E2E)",
  teal: "linear-gradient(to bottom, #0B6E78, #e6f4f1)",
};
export const BLOCK_COLORS = ["#2E7D32", "#E0A526", "#B3261E"];
