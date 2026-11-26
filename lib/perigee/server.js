import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { timingSafeEqual } from "node:crypto";

/** Server-only helpers for the Perigee basemap routes. Keys never leave this side. */

export const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

async function userClient() {
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: { getAll: () => store.getAll(), setAll: () => {} },
  });
}

/** The signed-in DTG Focus user, or null. API routes are outside the middleware, so each checks. */
export async function currentUser() {
  const supabase = await userClient();
  const { data } = await supabase.auth.getUser();
  return data?.user || null;
}

/** True when the signed-in user is an admin (user_sites.role, the rule RLS uses too). */
export async function currentUserIsAdmin() {
  const supabase = await userClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth?.user) return false;
  const { data } = await supabase.from("user_sites").select("role").eq("user_id", auth.user.id).maybeSingle();
  return data?.role === "admin";
}

/** Constant-time check of the cron secret (Authorization: Bearer, or x-cron-secret). */
export function cronAuthorised(request) {
  const expected = process.env.CRON_SECRET;
  if (!expected) return false;
  const header = request.headers.get("authorization") || "";
  const provided = (header.startsWith("Bearer ") ? header.slice(7) : "") || request.headers.get("x-cron-secret") || "";
  const a = Buffer.from(provided), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** z/x/y from route params as integers, or null when any is out of range. */
export function tileXYZ({ z, x, y }, maxZoom = 22) {
  const [Z, X, Y] = [z, x, y].map((v) => Number.parseInt(v, 10));
  if (![Z, X, Y].every(Number.isInteger) || Z < 0 || Z > maxZoom) return null;
  const n = 2 ** Z;
  if (X < 0 || Y < 0 || X >= n || Y >= n) return null;
  return [Z, X, Y];
}

/** Web Mercator (EPSG:3857) bounds of an XYZ tile: [minx, miny, maxx, maxy]. */
export function tileBounds3857(z, x, y) {
  const E = 20037508.342789244;
  const size = (2 * E) / 2 ** z;
  return [-E + x * size, E - (y + 1) * size, -E + (x + 1) * size, E - y * size];
}

// Copernicus Data Space token (client credentials). Cached per server instance until shortly
// before it expires (tokens last 30 minutes).
let cdseToken = null;
export async function cdseAccessToken() {
  if (cdseToken && cdseToken.until > Date.now()) return cdseToken.value;
  const id = process.env.CDSE_CLIENT_ID, secret = process.env.CDSE_CLIENT_SECRET;
  if (!id || !secret) return null;
  const r = await fetch("https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: id, client_secret: secret }),
    cache: "no-store",
  });
  if (!r.ok) return null;
  const j = await r.json();
  cdseToken = { value: j.access_token, until: Date.now() + (j.expires_in - 60) * 1000 };
  return cdseToken.value;
}
