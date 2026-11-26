"use client";
import { useCallback, useState } from "react";

// Per-viewer UI conveniences (panel sizes). Browser storage may be unavailable, so every
// access is guarded and the default is used instead.
function read(key, fallback) {
  try {
    const v = window.localStorage.getItem(key);
    return v == null ? fallback : JSON.parse(v);
  } catch { return fallback; }
}
function write(key, v) {
  try { window.localStorage.setItem(key, JSON.stringify(v)); } catch { /* ignore */ }
}

export function usePersistent(key, fallback) {
  const [v, setV] = useState(() => (typeof window === "undefined" ? fallback : read(key, fallback)));
  const set = useCallback((nv) => { setV(nv); write(key, nv); }, [key]);
  return [v, set];
}

/** A dragged height (vertical resize). Returns [size, onMouseDown]. */
export function usePersistentSize(key, fallback, min, max, axis = "y", invert = true) {
  const [size, setSize] = usePersistent(key, fallback);
  const start = useCallback((e) => {
    e.preventDefault();
    const s0 = axis === "y" ? e.clientY : e.clientX;
    const h0 = size;
    let last = h0;
    const move = (ev) => {
      const d = (axis === "y" ? ev.clientY : ev.clientX) - s0;
      last = Math.min(max, Math.max(min, h0 + (invert ? -d : d)));
      setSize(last);
    };
    const up = () => { window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up); };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  }, [size, setSize, min, max, axis, invert]);
  return [size, start];
}
