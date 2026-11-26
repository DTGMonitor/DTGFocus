/**
 * Manage → Plan update for a real folder: options sheet → HyP3 price (mocked server) → cost
 * sheet that only enables Confirm for the exact total → the confirm call carries that number.
 */
import { render, screen, fireEvent } from "@testing-library/react";

jest.mock("react-map-gl/maplibre", () => ({
  __esModule: true,
  default: function MockMap({ children }) { return <div>{children}</div>; },
  Source: function MockSource({ children }) { return <div>{children}</div>; },
  Layer: function MockLayer() { return null; },
}));
jest.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}), { virtual: true });
jest.mock("@/components/Reusable/HeaderComponents/LogoSection", () => function MockLogo() { return <div />; });
jest.mock("recharts", () => new Proxy({}, { get: (_, k) => (k === "__esModule" ? false : function MockChart({ children }) { return <div>{children}</div>; }) }));

const FOLDER = {
  id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", site_id: 7, name: "North wall", kind: "wall", status: "created",
  outline: { type: "Polygon", coordinates: [[[121.5, -2.5], [121.51, -2.5], [121.51, -2.49], [121.5, -2.49], [121.5, -2.5]]] },
  period_start: "2026-01-01", period_end: null,
  coverage: { tracks: [{ id: "98-A", path: 98, direction: "ascending", passes: 25 }] },
};
jest.mock("@/lib/supabaseClient", () => {
  const tables = { user_sites: [{ role: "admin" }] };
  const query = (table) => {
    let one = false;
    const data = () => (table === "perigee_folders" ? [FOLDER] : tables[table] || []);
    const q = { select: () => q, eq: () => q, in: () => q, order: () => q, maybeSingle: () => { one = true; return q; },
      then: (ok) => Promise.resolve({ data: one ? data()[0] || null : data(), error: null }).then(ok) };
    return q;
  };
  return { supabase: { from: query, auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } } };
});

const calls = [];
global.fetch = jest.fn(async (url, init) => {
  calls.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : null });
  const u = String(url);
  const body = u.includes("/api/perigee/hyp3/credits") ? { remaining: 7692 }
    : u.endsWith("/api/perigee/plan") ? { id: "plan-1", track: "98-A", resolutionM: 20, bursts: 2, passes: 4, excluded: [], newPairs: 5, reusedPairs: 0, creditsPerPair: 5, total: 25, remaining: 7692, submissions: 1 }
      : u.includes("/api/perigee/plan/submit") ? { submitted: 5, adopted: 0, spent: 25 } : {};
  return { ok: true, json: async () => body };
});

import PerigeeApp from "@/components/Perigee/PerigeeApp";

test("plan, price, type the exact total, confirm", async () => {
  render(<PerigeeApp />);
  expect(await screen.findByText("North wall")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab", { name: "Manage" }));
  expect(await screen.findByText("Ready to plan")).toBeInTheDocument();

  fireEvent.click(screen.getAllByText("Plan update")[0]);
  const sheet = await screen.findByRole("dialog", { name: "Plan update" });
  expect(sheet).toHaveTextContent("Track 98 · ascending · 25 passes");
  fireEvent.click(screen.getByRole("button", { name: "Get price" }));

  expect(await screen.findByTestId("cost-total")).toHaveTextContent("25 credits");
  expect(screen.getByText(/5 credits per pair, priced by HyP3/)).toBeInTheDocument();
  const confirm = screen.getByRole("button", { name: "Confirm 25 credits" });
  fireEvent.change(screen.getByLabelText("Typed total"), { target: { value: "24" } });
  expect(confirm).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Typed total"), { target: { value: "25" } });
  expect(confirm).not.toBeDisabled();
  fireEvent.click(confirm);

  expect(await screen.findByText(/Sent 5 pairs to HyP3 \(25 credits\)/)).toBeInTheDocument();
  const submit = calls.find((c) => c.url.includes("/plan/submit"));
  expect(submit.body).toEqual({ planId: "plan-1", typedTotal: 25 });
  const plan = calls.find((c) => c.url.endsWith("/api/perigee/plan"));
  expect(plan.body).toEqual({ folderId: FOLDER.id, track: "98-A", looks: "5x1", depth: 2 });
}, 30000);
