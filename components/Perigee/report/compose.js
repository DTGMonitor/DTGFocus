"use client";
import { sceneBounds, sceneSize } from "@/lib/perigee/geo";
import { sceneUrl } from "../PondScenes";

/**
 * One report cell as a single picture (a data URL), cropped to cover `frame` without
 * stretching (SPEC: object-fit cover): the true-colour image, the measured water as a
 * translucent fill with its edge, and the pond outline - the same layers as the screen grid,
 * flattened, because the PDF capture cannot read layered SVG.
 */
const EDGE = [127, 211, 255];

function load(src) {
  return new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => fail(new Error(`image failed: ${src}`));
    img.src = src;
  });
}

export async function composeScene(facility, date, { frame = [1090, 556], fill = 0.35 } = {}) {
  const bounds = sceneBounds(facility.outline_geojson);
  const size = sceneSize(bounds, 1090);
  const [base, water] = await Promise.all([load(sceneUrl(facility.id, date, 1090, "true")), load(sceneUrl(facility.id, date, 1090, "water"))]);

  // The whole scene at its own size: image, fill, edge, outline.
  const full = document.createElement("canvas");
  full.width = size.width; full.height = size.height;
  const g = full.getContext("2d");
  g.drawImage(base, 0, 0, size.width, size.height);
  const w = document.createElement("canvas");
  w.width = size.width; w.height = size.height;
  const wg = w.getContext("2d");
  wg.drawImage(water, 0, 0, size.width, size.height);
  const px = wg.getImageData(0, 0, size.width, size.height);
  g.globalAlpha = fill; g.drawImage(w, 0, 0); g.globalAlpha = 1;
  // The edge: water pixels with a non-water neighbour.
  const a = (x, y) => (x < 0 || y < 0 || x >= size.width || y >= size.height ? 0 : px.data[(y * size.width + x) * 4 + 3]);
  const edge = g.getImageData(0, 0, size.width, size.height);
  for (let y = 0; y < size.height; y++) {
    for (let x = 0; x < size.width; x++) {
      if (!a(x, y) && (a(x - 1, y) || a(x + 1, y) || a(x, y - 1) || a(x, y + 1))) {
        const i = (y * size.width + x) * 4;
        edge.data[i] = EDGE[0]; edge.data[i + 1] = EDGE[1]; edge.data[i + 2] = EDGE[2]; edge.data[i + 3] = 255;
      }
    }
  }
  g.putImageData(edge, 0, 0);
  const [[west, s], [e, n]] = bounds;
  g.strokeStyle = "#E0A526"; g.lineWidth = 3; g.setLineDash([12, 8]);
  g.beginPath();
  facility.outline_geojson.coordinates[0].forEach(([lon, lat], i) => {
    const X = ((lon - west) / (e - west)) * size.width, Y = ((n - lat) / (n - s)) * size.height;
    if (i) g.lineTo(X, Y); else g.moveTo(X, Y);
  });
  g.stroke();

  // Cover-crop into the report frame.
  const [fw, fh] = frame;
  const k = Math.max(fw / size.width, fh / size.height);
  const sw = fw / k, sh = fh / k;
  const out = document.createElement("canvas");
  out.width = fw; out.height = fh;
  out.getContext("2d").drawImage(full, (size.width - sw) / 2, (size.height - sh) / 2, sw, sh, 0, 0, fw, fh);
  return out.toDataURL("image/jpeg", 0.9);
}
