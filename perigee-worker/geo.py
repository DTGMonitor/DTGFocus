"""GDAL work: clip a HyP3 band to a folder outline, and put MintPy's grids on a WGS84 grid
for the browser. Runs in the conda environment (environment.yml), not on a bare machine.
"""
from __future__ import annotations

import json
import math

import numpy as np
from osgeo import gdal, ogr, osr

gdal.UseExceptions()

#: Margin around the outline that is kept, in metres: room for a reference point and for the
#: ground around a wall. Perigee keeps a wider one for its own reference search.
MARGIN_M = 1500
#: Longest side of a published grid, in pixels. Larger windows are resampled down for the
#: browser; MintPy itself always runs at full resolution.
MAX_SIDE = 600


def _wgs84() -> osr.SpatialReference:
    srs = osr.SpatialReference()
    srs.ImportFromEPSG(4326)
    srs.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)  # lon, lat
    return srs


def outline_bounds(outline: dict, wkt: str, margin: float) -> tuple[float, float, float, float]:
    target = osr.SpatialReference(wkt=wkt)
    target.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    tr = osr.CoordinateTransformation(_wgs84(), target)
    pts = [tr.TransformPoint(lon, lat)[:2] for lon, lat in outline["coordinates"][0]]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    return min(xs) - margin, min(ys) - margin, max(xs) + margin, max(ys) + margin


def clip_to_outline(src: str, dst: str, outline: dict, margin: float = MARGIN_M) -> None:
    """Cut one band to the outline plus margin, on its own pixel grid (no resampling).

    Bounds are snapped to whole pixels so every pair of a track lands on the same grid,
    which MintPy requires.
    """
    ds = gdal.Open(src)
    gt = ds.GetGeoTransform()
    res = abs(gt[1])
    x0, y0, x1, y1 = outline_bounds(outline, ds.GetProjection(), margin)
    x0, y0 = math.floor(x0 / res) * res, math.floor(y0 / res) * res
    x1, y1 = math.ceil(x1 / res) * res, math.ceil(y1 / res) * res
    gdal.Warp(dst, ds, outputBounds=(x0, y0, x1, y1), xRes=res, yRes=res, targetAlignedPixels=True,
              resampleAlg="near", creationOptions=["COMPRESS=DEFLATE", "TILED=YES"])


def _mem(array: np.ndarray, gt: tuple, wkt: str):
    ds = gdal.GetDriverByName("MEM").Create("", array.shape[1], array.shape[0], 1, gdal.GDT_Float32)
    ds.SetGeoTransform(gt)
    ds.SetProjection(wkt)
    band = ds.GetRasterBand(1)
    band.SetNoDataValue(float("nan"))
    band.WriteArray(array.astype(np.float32))
    return ds


def to_wgs84(array: np.ndarray, gt: tuple, wkt: str, like: dict | None = None):
    """Warp one grid to EPSG:4326 (nearest neighbour; no new values are made).

    The first call fixes the grid (`like` returned); later calls reuse it so every layer of a
    build lines up pixel for pixel.
    """
    src = _mem(array, gt, wkt)
    opts = dict(format="MEM", dstSRS="EPSG:4326", resampleAlg="near", srcNodata=float("nan"), dstNodata=float("nan"))
    if like:
        out = gdal.Warp("", src, outputBounds=like["bounds"], width=like["width"], height=like["height"], **opts)
    else:
        out = gdal.Warp("", src, **opts)
        if max(out.RasterXSize, out.RasterYSize) > MAX_SIDE:
            scale = MAX_SIDE / max(out.RasterXSize, out.RasterYSize)
            g = out.GetGeoTransform()
            bounds = (g[0], g[3] + g[5] * out.RasterYSize, g[0] + g[1] * out.RasterXSize, g[3])
            out = gdal.Warp("", src, outputBounds=bounds, width=max(1, round(out.RasterXSize * scale)),
                            height=max(1, round(out.RasterYSize * scale)), **opts)
    g = out.GetGeoTransform()
    w, h = out.RasterXSize, out.RasterYSize
    grid = {"bounds": (g[0], g[3] + g[5] * h, g[0] + g[1] * w, g[3]), "width": w, "height": h, "gt": g}
    return out.GetRasterBand(1).ReadAsArray().astype(np.float32), grid


def outline_mask(outline: dict, grid: dict) -> np.ndarray:
    """True for pixels whose centre is inside the folder outline."""
    ds = gdal.GetDriverByName("MEM").Create("", grid["width"], grid["height"], 1, gdal.GDT_Byte)
    ds.SetGeoTransform(grid["gt"])
    ds.SetProjection(_wgs84().ExportToWkt())
    src = ogr.GetDriverByName("Memory").CreateDataSource("")
    layer = src.CreateLayer("outline", srs=_wgs84(), geom_type=ogr.wkbPolygon)
    feature = ogr.Feature(layer.GetLayerDefn())
    feature.SetGeometry(ogr.CreateGeometryFromJson(json.dumps(outline)))
    layer.CreateFeature(feature)
    gdal.RasterizeLayer(ds, [1], layer, burn_values=[1])
    return ds.GetRasterBand(1).ReadAsArray().astype(bool)


def projection_of(path: str) -> str:
    return gdal.Open(path).GetProjection()
