"""perigee-worker: the part of Perigee too heavy for Vercel, run on GitHub Actions.

    python worker.py check              # bare runner, stdlib only: is there work?
    python worker.py run [--folder ID] [--force]

COLLECT  each SUCCEEDED HyP3 pair (perigee_jobs) is downloaded once, its MintPy bands are cut
         to the folder outline plus a margin and kept in the private 'perigee' bucket. HyP3
         deletes products after about two weeks; this copy is what every build reads.
BUILD    a folder track with collected pairs that no build has used, and nothing still at
         HyP3, gets a MintPy run (Perigee's settings) and its results published for DTG Focus.

Spends nothing: there is no HyP3 submission anywhere in this worker.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import traceback
import urllib.error
import urllib.request
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

import supa

NEEDED = ("_unw_phase.tif", "_corr.tif", "_conncomp.tif", "_dem.tif", "_lv_theta.tif", "_lv_phi.tif")
STALE_RUNNING = timedelta(hours=6)


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def run_url() -> str | None:
    if os.environ.get("GITHUB_RUN_ID"):
        return f"{os.environ.get('GITHUB_SERVER_URL')}/{os.environ.get('GITHUB_REPOSITORY')}/actions/runs/{os.environ['GITHUB_RUN_ID']}"
    return None


# ------------------------------------------------------------------ what needs doing

def to_collect(folder: str | None = None) -> list[dict]:
    q = "select=id,folder_id,name,files&status_code=eq.SUCCEEDED&archived_at=is.null&archive_error=is.null&limit=500"
    if folder:
        q += f"&folder_id=eq.{folder}"
    return supa.select("perigee_jobs", q)


def to_build(folder: str | None = None, force: bool = False) -> list[dict]:
    """[{folder_id, track, job_ids}] for folder tracks with collected pairs no build has used."""
    q = "select=id,folder_id,plan_id,status_code,archived_at&limit=10000"
    if folder:
        q += f"&folder_id=eq.{folder}"
    jobs = supa.select("perigee_jobs", q)
    if not jobs:
        return []
    busy = {j["folder_id"] for j in jobs if j["status_code"] in ("PENDING", "RUNNING")}
    plan_ids = sorted({j["plan_id"] for j in jobs if j["plan_id"]})
    track_of = {p["id"]: p["track"] for p in supa.select("perigee_plans", f"select=id,track&id=in.{supa.in_list(plan_ids)}")} if plan_ids else {}

    groups: dict[tuple, set] = {}
    for j in jobs:
        if j["archived_at"] and j["folder_id"] not in busy and j["plan_id"] in track_of:
            groups.setdefault((j["folder_id"], track_of[j["plan_id"]]), set()).add(j["id"])

    out = []
    folders = sorted({f for f, _ in groups})
    builds = supa.select("perigee_builds", f"select=folder_id,track,job_ids,status,started_at&folder_id=in.{supa.in_list(folders)}&order=started_at.desc") if folders else []
    for (folder_id, track), ids in groups.items():
        latest = next((b for b in builds if b["folder_id"] == folder_id and b["track"] == track), None)
        if len(ids) < 2:
            continue
        if latest and latest["status"] == "running" and datetime.fromisoformat(latest["started_at"]) > datetime.now(timezone.utc) - STALE_RUNNING:
            continue
        # The same inputs as the last attempt: nothing new to build (a failed build is retried
        # only with new pairs, or with --force).
        if latest and set(latest["job_ids"]) == ids and not force:
            continue
        out.append({"folder_id": folder_id, "track": track, "job_ids": sorted(ids)})
    return out


def check() -> bool:
    work = bool(to_collect()) or bool(to_build())
    print(f"work={'true' if work else 'false'}")
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as f:
            f.write(f"work={'true' if work else 'false'}\n")
    return work


# ------------------------------------------------------------------ collect

def _download(url: str, dst: Path) -> None:
    with urllib.request.urlopen(url, timeout=600) as res, open(dst, "wb") as f:
        shutil.copyfileobj(res, f, length=1 << 20)


def collect(job: dict, folder: dict) -> None:
    import geo  # needs GDAL: only in the full environment

    zips = [f for f in (job.get("files") or []) if str(f.get("filename", "")).endswith(".zip")]
    if not zips:
        supa.update("perigee_jobs", f"id=eq.{job['id']}", {"archive_error": "HyP3 listed no product file"})
        return
    product = zips[0]["filename"][:-4]
    prefix = f"{folder['site_id']}/{folder['id']}/pairs/{product}"
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        try:
            _download(zips[0]["url"], tmp / "p.zip")
        except urllib.error.HTTPError as error:
            if error.code in (403, 404):
                supa.update("perigee_jobs", f"id=eq.{job['id']}", {"archive_error": f"HyP3 product no longer available ({error.code}); it expired before it was collected"})
                return
            raise
        with zipfile.ZipFile(tmp / "p.zip") as z:
            members = [m for m in z.namelist() if m.endswith(NEEDED) or m.endswith(f"{product}.txt")]
            missing = [s for s in NEEDED if not any(m.endswith(s) for m in members)]
            if missing:
                supa.update("perigee_jobs", f"id=eq.{job['id']}", {"archive_error": f"product is missing {', '.join(missing)}"})
                return
            z.extractall(tmp / "x", members)
        for path in sorted((tmp / "x").rglob("*")):
            if not path.is_file():
                continue
            if path.suffix == ".tif":
                clipped = tmp / f"clip_{path.name}"
                geo.clip_to_outline(str(path), str(clipped), folder["outline"])
                supa.upload(f"{prefix}/{path.name}", clipped.read_bytes(), "image/tiff")
            else:
                supa.upload(f"{prefix}/{path.name}", path.read_bytes(), "text/plain")
    supa.update("perigee_jobs", f"id=eq.{job['id']}", {"archived_at": now(), "archive_path": prefix})
    print(f"collected {job['name']} -> {prefix}")


# ------------------------------------------------------------------ build

def _h5(path: Path, dataset: str):
    import h5py
    import numpy as np
    with h5py.File(path, "r") as f:
        data = np.array(f[dataset])
        attrs = {k: (v.decode() if isinstance(v, bytes) else v) for k, v in f.attrs.items()}
        dates = [d.decode() if isinstance(d, bytes) else str(d) for d in f["date"][:]] if "date" in f else None
    return data, attrs, dates


def build(target: dict, folder: dict) -> None:
    import numpy as np

    import geo
    import publish

    jobs = supa.select("perigee_jobs", f"select=id,name,ref_date,sec_date,archive_path&id=in.{supa.in_list(target['job_ids'])}")
    plan = supa.select("perigee_plans", f"select=looks,depth&folder_id=eq.{folder['id']}&track=eq.{target['track']}&order=created_at.desc&limit=1")
    row = supa.insert("perigee_builds", {"folder_id": folder["id"], "track": target["track"], "status": "running",
                                         "job_ids": target["job_ids"], "pairs": len(jobs), "run_url": run_url()})
    work = Path(tempfile.mkdtemp(prefix="perigee-"))
    log = work / "mintpy.log"
    try:
        dates = sorted({j["ref_date"] for j in jobs} | {j["sec_date"] for j in jobs})
        if len(dates) < 3:
            raise RuntimeError(f"A time series needs at least 3 dates; these pairs span {len(dates)}.")
        for j in jobs:
            product = j["archive_path"].rsplit("/", 1)[-1]
            dst = work / "interferograms" / product
            dst.mkdir(parents=True, exist_ok=True)
            for name in supa.list_files(j["archive_path"]):
                (dst / name).write_bytes(supa.download(f"{j['archive_path']}/{name}"))

        reference = (folder.get("settings") or {}).get("referenceLonLat")
        (work / "perigee.cfg").write_text(publish.mintpy_config(tuple(reference) if reference else None))
        with open(log, "w", encoding="utf-8") as out:
            rc = subprocess.run(["smallbaselineApp.py", "perigee.cfg", "--end", "velocity"], cwd=work,
                                stdout=out, stderr=subprocess.STDOUT, timeout=5 * 3600).returncode
        if rc != 0:
            raise RuntimeError(f"MintPy stopped with exit code {rc}.")

        velocity, attrs, _ = _h5(work / "velocity.h5", "velocity")
        ts_file = next(p for p in (work / "timeseries_demErr.h5", work / "timeseries.h5") if p.exists())
        series, _, ts_dates = _h5(ts_file, "timeseries")
        coherence, _, _ = _h5(work / "temporalCoherence.h5", "temporalCoherence")
        mask, _, _ = _h5(work / "maskTempCoh.h5", "mask")

        # Units: MintPy works in metres; DTG Focus shows millimetres. Low temporal coherence
        # is masked in the measurements (rule 2: the signal layer still shows why).
        velocity = velocity.astype(np.float32) * 1000.0
        series = series.astype(np.float32) * 1000.0
        velocity[mask == 0] = np.nan
        series[:, mask == 0] = np.nan

        gt = (float(attrs["X_FIRST"]), float(attrs["X_STEP"]), 0.0, float(attrs["Y_FIRST"]), 0.0, float(attrs["Y_STEP"]))
        wkt = geo.projection_of(str(next((work / "interferograms").rglob("*_unw_phase.tif"))))
        v84, grid = geo.to_wgs84(velocity, gt, wkt)
        c84, _ = geo.to_wgs84(coherence.astype(np.float32), gt, wkt, like=grid)
        s84 = np.stack([geo.to_wgs84(series[i], gt, wkt, like=grid)[0] for i in range(series.shape[0])])
        inside = geo.outline_mask(folder["outline"], grid)
        stats = publish.summarise(v84, c84, s84, inside)

        iso = [f"{d[:4]}-{d[4:6]}-{d[6:8]}" for d in ts_dates]
        w, s, e, n = grid["bounds"]
        meta = {
            "version": 1, "build_id": row["id"], "folder_id": folder["id"], "track": target["track"],
            "bounds": [[w, s], [e, n]], "width": grid["width"], "height": grid["height"], "dates": iso,
            "velocity": {"unit": "mm/yr", "range": publish.VELOCITY_RANGE_MM_YR},
            "series": {"unit": "mm", "relative_to": iso[0]},
            "sign": "positive = motion toward the satellite (line of sight)",
            "reference": {"lat": float(attrs["REF_LAT"]) if "REF_LAT" in attrs else None,
                          "lon": float(attrs["REF_LON"]) if "REF_LON" in attrs else None,
                          "how": "set on the folder" if reference else "MintPy auto: most coherent pixel"},
            "stats": {**stats, "pairs": len(jobs), "dates": len(iso)},
            "method": {"engine": "ASF HyP3 INSAR_ISCE_MULTI_BURST + MintPy smallbaselineApp",
                       "mintpy": attrs.get("mintpy.version") or attrs.get("MINTPY_VERSION"),
                       "looks": plan[0]["looks"] if plan else None, "depth": plan[0]["depth"] if plan else None,
                       "min_temporal_coherence": 0.7, "troposphere": "none", "deramp": "none",
                       "topographic_residual": "yes", "unwrap_error_correction": "none",
                       "mask": "MintPy temporal coherence mask (maskTempCoh)"},
        }
        prefix = f"{folder['site_id']}/{folder['id']}/builds/{row['id']}"
        supa.upload(f"{prefix}/velocity.png", publish.png_bytes(publish.colour_diverging(v84)), "image/png")
        supa.upload(f"{prefix}/signal.png", publish.png_bytes(publish.colour_sequential(c84)), "image/png")
        supa.upload(f"{prefix}/velocity.bin", publish.f32_bytes(v84), "application/octet-stream")
        supa.upload(f"{prefix}/signal.bin", publish.f32_bytes(c84), "application/octet-stream")
        supa.upload(f"{prefix}/series.bin", publish.f32_bytes(s84), "application/octet-stream")
        supa.upload(f"{prefix}/meta.json", json.dumps(meta).encode(), "application/json")

        supa.update("perigee_builds", f"id=eq.{row['id']}", {
            "status": "done", "prefix": prefix, "dates": len(iso), "stats": meta["stats"], "method": meta["method"],
            "finished_at": now(), "log_tail": _tail(log)})
        supa.update("perigee_folders", f"id=eq.{folder['id']}", {"status": "published", "updated_at": now()})
        print(f"built {folder['name']} track {target['track']}: {len(jobs)} pairs, {len(iso)} dates -> {prefix}")
    except Exception as error:  # noqa: BLE001 - recorded on the build, then the next target runs
        supa.update("perigee_builds", f"id=eq.{row['id']}", {
            "status": "failed", "error": str(error)[:1000], "finished_at": now(),
            "log_tail": (_tail(log) + "\n" + traceback.format_exc())[-8000:]})
        print(f"build failed for {folder['name']}: {error}", file=sys.stderr)
    finally:
        shutil.rmtree(work, ignore_errors=True)


def _tail(path: Path, chars: int = 6000) -> str:
    try:
        return path.read_text(encoding="utf-8", errors="replace")[-chars:]
    except OSError:
        return ""


# ------------------------------------------------------------------ main

def run(folder_id: str | None, force: bool) -> int:
    folders: dict[str, dict] = {}

    def folder_of(fid: str) -> dict:
        if fid not in folders:
            folders[fid] = supa.select("perigee_folders", f"select=id,site_id,name,outline,settings&id=eq.{fid}")[0]
        return folders[fid]

    failures = 0
    for job in to_collect(folder_id):
        try:
            collect(job, folder_of(job["folder_id"]))
        except Exception as error:  # noqa: BLE001 - one pair must not stop the others
            failures += 1
            print(f"collect failed for {job['name']}: {error}", file=sys.stderr)
    for target in to_build(folder_id, force):
        build(target, folder_of(target["folder_id"]))
    return 1 if failures else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("command", choices=["check", "run"])
    parser.add_argument("--folder", help="only this folder id")
    parser.add_argument("--force", action="store_true", help="rebuild even if the inputs have not changed")
    a = parser.parse_args()
    if a.command == "check":
        check()
        sys.exit(0)
    sys.exit(run(a.folder, a.force))
