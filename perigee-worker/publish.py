"""Turning MintPy's arrays into what DTG Focus shows. numpy and Pillow only, so it is tested
on any machine (tests/test_publish.py); nothing here reads a raster file.

Sign (Perigee rule 4): MintPy reports line-of-sight displacement as positive toward the
satellite already, so nothing here flips it. Colours match the DTG Focus legend: blue =
toward the satellite, red = away (components/Perigee/products.js).
"""
from __future__ import annotations

import io
import math
from datetime import date

import numpy as np
from PIL import Image

TOWARD = np.array([46, 110, 184], dtype=float)   # #2E6EB8, positive LOS
ZERO = np.array([247, 245, 240], dtype=float)     # #F7F5F0
AWAY = np.array([204, 46, 46], dtype=float)       # #CC2E2E, negative LOS
TEAL_LOW = np.array([230, 244, 241], dtype=float)  # #E6F4F1
TEAL_HIGH = np.array([11, 110, 120], dtype=float)  # #0B6E78

#: The velocity colour range. Fixed, like the DTG Focus legend (±30 mm/yr), so two builds and
#: two folders are coloured alike; a faster pixel saturates and its value is still in the grid.
VELOCITY_RANGE_MM_YR = 30.0


def colour_diverging(values: np.ndarray, limit: float = VELOCITY_RANGE_MM_YR) -> np.ndarray:
    """RGBA uint8: +limit blue, 0 off-white, -limit red; NaN fully transparent."""
    v = np.clip(values / limit, -1.0, 1.0)
    rgb = np.empty(values.shape + (3,), dtype=float)
    pos = np.nan_to_num(np.clip(v, 0, 1))[..., None]
    neg = np.nan_to_num(np.clip(-v, 0, 1))[..., None]
    rgb[:] = ZERO + (TOWARD - ZERO) * pos + (AWAY - ZERO) * neg
    alpha = np.where(np.isnan(values), 0, 255)
    return np.dstack([rgb.round().astype(np.uint8), alpha.astype(np.uint8)])


def colour_sequential(values: np.ndarray, low: float = 0.0, high: float = 1.0) -> np.ndarray:
    """RGBA uint8 on the teal ramp; NaN transparent."""
    f = np.nan_to_num(np.clip((values - low) / (high - low), 0, 1))[..., None]
    rgb = TEAL_LOW + (TEAL_HIGH - TEAL_LOW) * f
    alpha = np.where(np.isnan(values), 0, 255)
    return np.dstack([rgb.round().astype(np.uint8), alpha.astype(np.uint8)])


def png_bytes(rgba: np.ndarray) -> bytes:
    out = io.BytesIO()
    Image.fromarray(rgba, "RGBA").save(out, "PNG", optimize=True)
    return out.getvalue()


def f32_bytes(values: np.ndarray) -> bytes:
    """Little-endian Float32, C order (row-major; [date][row][col] for a series)."""
    return np.ascontiguousarray(values, dtype="<f4").tobytes()


def rate_mm_per_year(dates: list[str], values: np.ndarray) -> float | None:
    """Least-squares slope of a series, mm/yr. None with fewer than two valid points."""
    t = np.array([(date.fromisoformat(d) - date.fromisoformat(dates[0])).days / 365.25 for d in dates])
    ok = ~np.isnan(values)
    if ok.sum() < 2 or np.ptp(t[ok]) == 0:
        return None
    return float(np.polyfit(t[ok], values[ok], 1)[0])


def summarise(velocity: np.ndarray, coherence: np.ndarray, series: np.ndarray, inside: np.ndarray) -> dict:
    """Statistics over the folder outline only. Every figure says what it is of."""
    n_inside = int(inside.sum())
    valid = inside & ~np.isnan(velocity)
    v = velocity[valid]
    c = coherence[inside & ~np.isnan(coherence)]

    def pct(a, q):
        return None if a.size == 0 else round(float(np.percentile(a, q)), 2)

    mean_series = [None if math.isnan(x) else round(float(x), 2)
                   for x in (np.nanmean(series[:, valid], axis=1) if valid.any() else np.full(series.shape[0], np.nan))]
    return {
        "pixels_in_outline": n_inside,
        "coverage_pct": None if n_inside == 0 else round(100.0 * valid.sum() / n_inside, 1),
        "velocity_p5_mm_yr": pct(v, 5),
        "velocity_median_mm_yr": pct(v, 50),
        "velocity_p95_mm_yr": pct(v, 95),
        "temporal_coherence_median": pct(c, 50),
        "mean_series_mm": mean_series,
    }


MINTPY_CONFIG = """\
# Written by perigee-worker for DTG Focus. Perigee's settings (processing/stack_prep.py).
mintpy.compute.cluster               = none
mintpy.compute.maxMemory             = 4
mintpy.load.processor                = hyp3
mintpy.load.unwFile                  = ./interferograms/*/*_unw_phase.tif
mintpy.load.corFile                  = ./interferograms/*/*_corr.tif
mintpy.load.connCompFile             = ./interferograms/*/*_conncomp.tif
mintpy.load.demFile                  = ./interferograms/*/*_dem.tif
mintpy.load.incAngleFile             = ./interferograms/*/*_lv_theta.tif
mintpy.load.azAngleFile              = ./interferograms/*/*_lv_phi.tif
# Rule 3: the reference is stated. 'auto' lets MintPy pick the most coherent pixel; the
# point it chose is read back from velocity.h5 and published with the results.
mintpy.reference.lalo                = {reference}
mintpy.networkInversion.maskDataset  = connectComponent
mintpy.networkInversion.minTempCoh   = {min_temporal_coherence}
mintpy.unwrapError.method            = no
mintpy.troposphericDelay.method      = no
mintpy.topographicResidual           = yes
mintpy.deramp                        = no
mintpy.velocity.excludeDate          = no
mintpy.plot                          = no
"""


def mintpy_config(reference_lonlat: tuple[float, float] | None, min_temporal_coherence: float = 0.7) -> str:
    reference = "auto" if reference_lonlat is None else f"{reference_lonlat[1]}, {reference_lonlat[0]}"
    return MINTPY_CONFIG.format(reference=reference, min_temporal_coherence=min_temporal_coherence)
