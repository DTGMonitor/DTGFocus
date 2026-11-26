/**
 * ASF HyP3 API, server side only. Signs in with the Earthdata username and password
 * (EARTHDATA_USERNAME / EARTHDATA_PASSWORD) through ASF's own login, which sets the
 * `asf-urs` session cookie HyP3 accepts. Nothing here decides to spend: `submitJobs` is
 * called only by the confirm route, after the typed total and every guard.
 */
const API = "https://hyp3-api.asf.alaska.edu";
const LOGIN = "https://urs.earthdata.nasa.gov/oauth/authorize?client_id=BO_n7nTIlMljdvU6kRRB3g&response_type=code&redirect_uri=https://auth.asf.alaska.edu/login";
export const JOB_TYPE = "INSAR_ISCE_MULTI_BURST";

let session = null; // { cookie, until } per server instance

async function login() {
  const user = process.env.EARTHDATA_USERNAME, pass = process.env.EARTHDATA_PASSWORD;
  if (!user || !pass) throw new Error("EARTHDATA_USERNAME / EARTHDATA_PASSWORD are not set on the server.");
  const auth = "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");
  const jar = {};
  let url = LOGIN;
  for (let hop = 0; hop < 6; hop++) {
    const host = new URL(url).host;
    const res = await fetch(url, {
      redirect: "manual", cache: "no-store",
      headers: {
        // The password goes to Earthdata only, never to an ASF host.
        ...(host === "urs.earthdata.nasa.gov" ? { Authorization: auth } : {}),
        Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join("; "),
      },
    });
    for (const c of res.headers.getSetCookie?.() || []) {
      const kv = c.split(";")[0];
      const i = kv.indexOf("=");
      jar[kv.slice(0, i)] = kv.slice(i + 1);
    }
    if (res.status === 401) throw new Error("Earthdata refused the username or password.");
    const loc = res.headers.get("location");
    if (!loc) break;
    url = new URL(loc, url).toString();
  }
  if (!jar["asf-urs"]) throw new Error("ASF sign-in did not return a session. Sign in once at search.asf.alaska.edu to authorise ASF for this Earthdata account.");
  session = { cookie: `asf-urs=${jar["asf-urs"]}`, until: Date.now() + 50 * 60 * 1000 };
  return session.cookie;
}

async function call(path, { method = "GET", body } = {}, retried = false) {
  const cookie = session && session.until > Date.now() ? session.cookie : await login();
  const res = await fetch(`${API}${path}`, {
    method, cache: "no-store",
    headers: { Cookie: cookie, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401 && !retried) { session = null; return call(path, { method, body }, true); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`HyP3 ${res.status}: ${j.detail || j.message || JSON.stringify(j).slice(0, 300)}`);
  return j;
}

export const getUser = () => call("/user");

/** Price and check jobs without submitting them (HyP3 validate_only). Returns the jobs with credit_cost. */
export async function validateJobs(jobs) {
  const out = [];
  for (let i = 0; i < jobs.length; i += 200) {
    const r = await call("/jobs", { method: "POST", body: { validate_only: true, jobs: jobs.slice(i, i + 200) } });
    out.push(...(r.jobs || []));
  }
  return out;
}

/** SUBMITS AND SPENDS. Only the confirm route calls this, after every guard. */
export async function submitJobs(jobs) {
  const r = await call("/jobs", { method: "POST", body: { jobs } });
  return r.jobs || [];
}

/** This account's jobs of our type requested since `since` (all pages, up to `maxPages`). */
export async function listJobsSince(since, maxPages = 20) {
  const out = [];
  let path = `/jobs?job_type=${JOB_TYPE}&start=${encodeURIComponent(new Date(since).toISOString())}`;
  for (let page = 0; page < maxPages && path; page++) {
    const r = await call(path);
    out.push(...(r.jobs || []));
    path = r.next ? r.next.replace(API, "") : null;
  }
  return out;
}

/** HyP3 job -> the columns perigee_jobs keeps. */
export function jobColumns(j) {
  return {
    hyp3_job_id: j.job_id, name: j.name, status_code: j.status_code, credit_cost: j.credit_cost ?? null,
    request_time: j.request_time ?? null, expiration_time: j.expiration_time ?? null,
    files: j.files?.map((f) => ({ filename: f.filename, size: f.size, url: f.url })) ?? null,
    browse_images: j.browse_images ?? null, processing_times: j.processing_times ?? null,
    updated_at: new Date().toISOString(),
  };
}
