/**
 * A scale bar from the view: a round distance about 80 px long, and its ratio at 96 dpi.
 * MapLibre tiles are 512 px, so metres per pixel = 40,075,016.7 · cos(lat) / (512 · 2^zoom).
 */
export function scaleBar(view) {
  if (!view || !Number.isFinite(view.zoom)) return null;
  const mpp = (40075016.686 * Math.cos((view.lat * Math.PI) / 180)) / (512 * 2 ** view.zoom);
  const target = mpp * 80;
  const pow = 10 ** Math.floor(Math.log10(target));
  const nice = [1, 2, 5, 10].map((k) => k * pow).filter((d) => d <= target).pop() || pow;
  const ratio = Math.round((mpp * 96) / 0.0254);
  const r = ratio > 10000 ? Math.round(ratio / 1000) * 1000 : Math.round(ratio / 100) * 100;
  return { px: Math.max(8, Math.round(nice / mpp)), label: nice >= 1000 ? `${nice / 1000} km` : `${nice} m`, ratio: `1:${r.toLocaleString("en-US")}` };
}
