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

/**
 * The frame a pond scene is rendered in: the outline's box plus a margin, in lon/lat
 * (CRS84). The server renders the image in exactly this box and the browser places the
 * outline over it with the same numbers, so the two cannot drift apart.
 */
export function sceneBounds(geometry, margin = 0.15) {
  const b = polygonBounds(geometry);
  if (!b) return null;
  const [[w, s], [e, n]] = b;
  const dx = (e - w) * margin || 0.001, dy = (n - s) * margin || 0.001;
  return [[w - dx, s - dy], [e + dx, n + dy]];
}

/** Pixel size for a scene box: `width` wide, height from the ground aspect (cos latitude). */
export function sceneSize(bounds, width) {
  const [[w, s], [e, n]] = bounds;
  const k = Math.cos((((s + n) / 2) * Math.PI) / 180);
  const height = Math.round((width * (n - s)) / ((e - w) * k));
  return { width, height: Math.max(16, Math.min(height, width * 3)) };
}

/** Length of a LineString or MultiLineString in metres (haversine). */
export function lineLengthM(geometry) {
  const parts = geometry?.type === "LineString" ? [geometry.coordinates] : geometry?.type === "MultiLineString" ? geometry.coordinates : [];
  let m = 0;
  for (const p of parts) {
    for (let i = 1; i < p.length; i++) {
      const [lo1, la1] = p[i - 1], [lo2, la2] = p[i];
      const a = Math.sin(rad(la2 - la1) / 2) ** 2 + Math.cos(rad(la1)) * Math.cos(rad(la2)) * Math.sin(rad(lo2 - lo1) / 2) ** 2;
      m += 2 * R * Math.asin(Math.sqrt(a));
    }
  }
  return m;
}

/** Why this is not a usable crest line, or "" when it is. */
export function lineProblem(geometry) {
  const parts = geometry?.type === "LineString" ? [geometry.coordinates] : geometry?.type === "MultiLineString" ? geometry.coordinates : null;
  if (!parts || !parts.some((p) => p.length >= 2)) return "Draw the crest: at least two points.";
  if (lineLengthM(geometry) < 30) return "The crest line is too short (under 30 m).";
  return "";
}
