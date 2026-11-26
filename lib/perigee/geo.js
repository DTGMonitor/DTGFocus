/**
 * Small geometry helpers shared by the browser (wizard) and the server (routes).
 * GeoJSON, WGS84, longitude first. No dependencies.
 */
const R = 6378137; // WGS84 equatorial radius, as in the GeoJSON area algorithm (Chamberlain & Duquette)
const rad = (d) => (d * Math.PI) / 180;

/** Signed spherical area of a ring, m² (absolute value used). */
function ringArea(ring) {
  // Drop the closing vertex, then sum (lon[i+2] - lon[i]) * sin(lat[i+1]) around the ring.
  const pts = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
    ? ring.slice(0, -1) : ring;
  const n = pts.length;
  if (n < 3) return 0;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    area += (rad(p3[0]) - rad(p1[0])) * Math.sin(rad(p2[1]));
  }
  return Math.abs((area * R * R) / 2);
}

/** Area of a GeoJSON Polygon in hectares (outer ring minus holes). */
export function polygonAreaHa(geometry) {
  if (geometry?.type !== "Polygon") return null;
  const [outer, ...holes] = geometry.coordinates;
  const m2 = ringArea(outer) - holes.reduce((s, h) => s + ringArea(h), 0);
  return m2 / 10000;
}

/** A closed Polygon from an open list of [lon, lat] vertices. */
export function polygonFromVertices(vertices) {
  if (vertices.length < 3) return null;
  return { type: "Polygon", coordinates: [[...vertices, vertices[0]]] };
}

/** Why this is not a usable outline, or "" when it is. Size limits keep searches and costs sane. */
export function outlineProblem(geometry, { maxHa = 50000 } = {}) {
  if (geometry?.type !== "Polygon" || !Array.isArray(geometry.coordinates?.[0])) return "Draw an outline first.";
  const ring = geometry.coordinates[0];
  if (ring.length < 4) return "An outline needs at least three corners.";
  const [a, b] = [ring[0], ring[ring.length - 1]];
  if (a[0] !== b[0] || a[1] !== b[1]) return "The outline is not closed.";
  if (!ring.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y) && x >= -180 && x <= 180 && y >= -90 && y <= 90))
    return "The outline has a corner outside the map.";
  const ha = polygonAreaHa(geometry);
  if (!(ha > 0.5)) return "The outline is too small (under 0.5 ha).";
  if (ha > maxHa) return `The outline is too large (${Math.round(ha).toLocaleString()} ha; the limit is ${maxHa.toLocaleString()} ha).`;
  return "";
}

/** WKT for ASF search (outer ring only). */
export function polygonToWkt(geometry) {
  return `POLYGON((${geometry.coordinates[0].map(([x, y]) => `${x} ${y}`).join(",")}))`;
}

/** [[w, s], [e, n]] of a Polygon. */
export function polygonBounds(geometry) {
  const ring = geometry?.coordinates?.[0] || [];
  if (!ring.length) return null;
  const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
  return [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)]];
}
