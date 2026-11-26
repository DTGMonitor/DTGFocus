"""Supabase (PostgREST + Storage) with the service role, standard library only.

The quick "is there work?" check runs on the bare GitHub runner before any environment is
installed, so nothing here may import a third-party package.
"""
from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request

BUCKET = "perigee"


def _env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise SystemExit(f"{name} is not set (GitHub: Settings > Secrets and variables > Actions).")
    return value


def _base() -> str:
    return _env("SUPABASE_URL").rstrip("/")


def _headers(extra: dict | None = None) -> dict:
    key = _env("SUPABASE_SERVICE_ROLE_KEY")
    return {"apikey": key, "Authorization": f"Bearer {key}", **(extra or {})}


def request(method: str, path: str, body=None, headers: dict | None = None, raw: bool = False, timeout: int = 300):
    data = None
    extra = dict(headers or {})
    if body is not None:
        if isinstance(body, (bytes, bytearray)):
            data = bytes(body)
        else:
            data = json.dumps(body).encode()
            extra.setdefault("Content-Type", "application/json")
    req = urllib.request.Request(_base() + path, data=data, method=method, headers=_headers(extra))
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            out = res.read()
    except urllib.error.HTTPError as error:
        detail = error.read().decode(errors="replace")[:500]
        raise RuntimeError(f"Supabase {method} {path.split('?')[0]} -> {error.code}: {detail}") from error
    if raw:
        return out
    return json.loads(out) if out else None


def select(table: str, query: str) -> list[dict]:
    return request("GET", f"/rest/v1/{table}?{query}") or []


def insert(table: str, row: dict) -> dict:
    return request("POST", f"/rest/v1/{table}", row, {"Prefer": "return=representation"})[0]


def update(table: str, query: str, patch: dict) -> list[dict]:
    return request("PATCH", f"/rest/v1/{table}?{query}", patch, {"Prefer": "return=representation"}) or []


def upload(path: str, data: bytes, content_type: str) -> None:
    request("POST", f"/storage/v1/object/{BUCKET}/{urllib.parse.quote(path)}", data,
            {"Content-Type": content_type, "x-upsert": "true"})


def download(path: str) -> bytes:
    return request("GET", f"/storage/v1/object/{BUCKET}/{urllib.parse.quote(path)}", raw=True)


def list_files(prefix: str) -> list[str]:
    """Object names directly under `prefix/` (Storage lists one level at a time)."""
    rows = request("POST", f"/storage/v1/object/list/{BUCKET}",
                   {"prefix": prefix.rstrip("/") + "/", "limit": 1000}) or []
    return [r["name"] for r in rows if r.get("id")]  # folders have no id


def in_list(values) -> str:
    return "(" + ",".join(str(v) for v in values) + ")"
