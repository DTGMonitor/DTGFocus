/**
 * Perigee basemaps (spec MAP-DETAIL-v8 "Basemap ⌄", Perigee api/app.py BASEMAP_CHOICES).
 *
 * Every choice states its licence, whether it may go into an export, and what it knows about
 * its own date. Keyed imagery (Mapbox) comes through our server route so the token never
 * reaches the browser, and it is screen only.
 */
export const BASEMAPS = [
  {
    id: "plain", label: "Plain", exportable: true, attribution: "",
    date: "No imagery: the measurements over the map's own background.",
  },
  {
    id: "s2cloudless", label: "Sentinel-2 cloudless", note: "2016",
    // Only EOX's 2016 layer is CC BY 4.0. The 2018 and later layers are CC BY-NC-SA and may not
    // be used commercially, so this URL must stay on s2cloudless_3857 (2016).
    tiles: ["https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg"],
    tileSize: 256, maxzoom: 15, exportable: true,
    attribution: "Sentinel-2 cloudless 2016 by EOX IT Services GmbH (s2maps.eu), CC BY 4.0 · contains modified Copernicus Sentinel data",
    date: "Mosaic of 2016 scenes: it may predate current benches and dumps.",
  },
  {
    id: "terrain", label: "Terrain", note: "shaded relief",
    dem: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
    tileSize: 256, maxzoom: 15, exportable: true,
    attribution: "Terrain Tiles (Mapzen, AWS Open Data) · SRTM, USGS and other public elevation sources",
    date: "Elevation from public models of mixed dates: not a survey of the current pit.",
  },
  {
    id: "satellite", label: "Satellite · Mapbox", note: "screen only", keyed: "mapbox",
    tiles: ["/api/basemap/mapbox/{z}/{x}/{y}"], tileSize: 512, maxzoom: 19, exportable: false,
    attribution: "© Mapbox © Maxar",
    date: "Date unknown: a mosaic, and the acquisition date is not published per tile.",
    why: "Not configured: set MAPBOX_ACCESS_TOKEN on the server",
  },
  {
    id: "s2", label: "Sentinel-2 by date", note: "10 m", keyed: "cdse", exportable: true,
    attribution: "Contains modified Copernicus Sentinel data (Copernicus Data Space Ecosystem)",
    date: "One acquisition, dated. Shown from zoom 9; pick the date in the map bar.",
    why: "Needs a Copernicus Data Space account on the server",
  },
];

/** Sentinel-2 tiles are rendered from zoom 9 to 14 (10 m pixels); deeper zooms reuse z14. */
export const S2_MIN_ZOOM = 9;

/** The maplibre style for a basemap; the background colour follows the theme. */
export function basemapStyle(id, background, dark, s2Date) {
  const b = BASEMAPS.find((x) => x.id === id) || BASEMAPS[0];
  const style = { version: 8, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": background } }] };
  if (b.id === "s2") {
    if (s2Date) {
      style.sources.base = { type: "raster", tiles: [`/api/basemap/s2/tile/${s2Date}/{z}/{x}/{y}`], tileSize: 256, minzoom: S2_MIN_ZOOM, maxzoom: 14 };
      style.layers.push({ id: "base", type: "raster", source: "base", minzoom: S2_MIN_ZOOM });
    }
  } else if (b.tiles) {
    style.sources.base = { type: "raster", tiles: b.tiles, tileSize: b.tileSize, maxzoom: b.maxzoom };
    style.layers.push({ id: "base", type: "raster", source: "base" });
  } else if (b.dem) {
    style.sources.dem = { type: "raster-dem", tiles: b.dem, tileSize: b.tileSize, maxzoom: b.maxzoom, encoding: "terrarium" };
    style.layers.push({
      id: "hillshade", type: "hillshade", source: "dem",
      paint: dark
        ? { "hillshade-shadow-color": "#000000", "hillshade-highlight-color": "#6b6d72", "hillshade-accent-color": "#2c2d31", "hillshade-exaggeration": 0.6 }
        : { "hillshade-shadow-color": "#5b5b60", "hillshade-highlight-color": "#ffffff", "hillshade-accent-color": "#8e8e93", "hillshade-exaggeration": 0.5 },
    });
  }
  return style;
}

/** Disabled reason for a basemap given what the server has configured, or "" if usable. */
export function basemapBlocked(b, configured) {
  if (!b.keyed) return "";
  return configured?.[b.keyed] ? "" : b.why;
}
