"""Tests for the parts of the worker that need neither GDAL nor MintPy.

    cd perigee-worker && python -m unittest discover -s tests -v
"""
import os
import struct
import sys
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import publish  # noqa: E402
import worker  # noqa: E402


class Colours(unittest.TestCase):
    def test_toward_is_blue_away_is_red_nan_is_transparent(self):
        rgba = publish.colour_diverging(np.array([[30.0, 0.0, -30.0, np.nan, 90.0]]))
        self.assertEqual(rgba[0, 0].tolist(), [46, 110, 184, 255])   # +30 toward: blue
        self.assertEqual(rgba[0, 1].tolist(), [247, 245, 240, 255])  # 0
        self.assertEqual(rgba[0, 2].tolist(), [204, 46, 46, 255])    # -30 away: red
        self.assertEqual(rgba[0, 3, 3], 0)                           # no data: transparent
        self.assertEqual(rgba[0, 4].tolist(), rgba[0, 0].tolist())   # beyond range saturates

    def test_png_round_trip(self):
        png = publish.png_bytes(publish.colour_sequential(np.array([[0.0, 1.0]])))
        self.assertTrue(png.startswith(b"\x89PNG"))


class Binary(unittest.TestCase):
    def test_float32_little_endian_row_major(self):
        a = np.array([[[1, 2], [3, 4]], [[5, 6], [7, 8]]], dtype=float)
        raw = publish.f32_bytes(a)
        self.assertEqual(len(raw), 8 * 4)
        self.assertEqual(struct.unpack("<8f", raw), (1, 2, 3, 4, 5, 6, 7, 8))


class Rates(unittest.TestCase):
    def test_slope_in_mm_per_year_ignores_gaps(self):
        dates = ["2026-01-01", "2026-07-02", "2027-01-01"]
        self.assertAlmostEqual(publish.rate_mm_per_year(dates, np.array([0.0, np.nan, -10.0])), -10.0 * 365.25 / 365, places=3)
        self.assertIsNone(publish.rate_mm_per_year(dates, np.array([np.nan, np.nan, 1.0])))


class Summary(unittest.TestCase):
    def test_statistics_are_over_the_outline_only(self):
        vel = np.array([[10.0, np.nan], [-5.0, 100.0]])
        coh = np.array([[0.9, 0.2], [0.8, 0.95]])
        series = np.stack([np.zeros((2, 2)), vel / 2])
        inside = np.array([[True, True], [True, False]])  # the 100 mm/yr pixel is outside
        s = publish.summarise(vel, coh, series, inside)
        self.assertEqual(s["pixels_in_outline"], 3)
        self.assertEqual(s["coverage_pct"], 66.7)          # 2 of 3 measured; the NaN is not 0
        self.assertEqual(s["velocity_p95_mm_yr"], round(float(np.percentile([10.0, -5.0], 95)), 2))
        self.assertEqual(s["mean_series_mm"], [0.0, 1.25])


class Config(unittest.TestCase):
    def test_reference_auto_or_stated(self):
        self.assertIn("mintpy.reference.lalo                = auto", publish.mintpy_config(None))
        self.assertIn("= -2.5, 121.5", publish.mintpy_config((121.5, -2.5)))  # lat, lon order for MintPy
        self.assertIn("minTempCoh   = 0.7", publish.mintpy_config(None))


class WhatToBuild(unittest.TestCase):
    def _run(self, jobs, plans, builds, force=False):
        def select(table, query):
            return {"perigee_jobs": jobs, "perigee_plans": plans, "perigee_builds": builds}[table]
        with mock.patch.object(worker.supa, "select", side_effect=select):
            return worker.to_build(force=force)

    J = staticmethod(lambda i, status="SUCCEEDED", archived=True, folder="f1": {
        "id": f"j{i}", "folder_id": folder, "plan_id": "p1", "status_code": status, "archived_at": "x" if archived else None})
    P = [{"id": "p1", "track": "98-A"}]

    def test_new_collected_pairs_are_built(self):
        out = self._run([self.J(1), self.J(2), self.J(3)], self.P, [])
        self.assertEqual(out, [{"folder_id": "f1", "track": "98-A", "job_ids": ["j1", "j2", "j3"]}])

    def test_nothing_while_pairs_are_still_at_hyp3(self):
        self.assertEqual(self._run([self.J(1), self.J(2), self.J(3, "RUNNING", False)], self.P, []), [])

    def test_same_inputs_are_not_rebuilt_unless_forced(self):
        builds = [{"folder_id": "f1", "track": "98-A", "job_ids": ["j1", "j2"], "status": "failed",
                   "started_at": datetime.now(timezone.utc).isoformat()}]
        self.assertEqual(self._run([self.J(1), self.J(2)], self.P, builds), [])
        self.assertEqual(len(self._run([self.J(1), self.J(2)], self.P, builds, force=True)), 1)

    def test_a_recent_running_build_is_left_alone(self):
        builds = [{"folder_id": "f1", "track": "98-A", "job_ids": ["j1"], "status": "running",
                   "started_at": (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat()}]
        self.assertEqual(self._run([self.J(1), self.J(2)], self.P, builds), [])


if __name__ == "__main__":
    unittest.main()
