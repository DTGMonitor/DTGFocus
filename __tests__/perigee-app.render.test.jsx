/**
 * Perigee app smoke test: every tab renders with no data connected, shows an empty state
 * instead of invented numbers, and Plan update never opens a cost sheet without a server plan.
 */
import { render, screen, fireEvent } from "@testing-library/react";

jest.mock("react-map-gl/maplibre", () => ({ __esModule: true, default: function MockMap() { return <div data-testid="map" />; } }));
jest.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}), { virtual: true });
jest.mock("@/components/Reusable/HeaderComponents/LogoSection", () => function MockLogo() { return <div />; });
jest.mock("@/components/Reusable/HeaderComponents/NavSection", () => function MockNav() { return <div />; });
jest.mock("recharts", () => ({}));
// No water facilities: the pond views must not appear, and nothing is invented.
jest.mock("@/lib/supabaseClient", () => {
  const q = { select: () => q, eq: () => q, in: () => q, order: () => q, then: (ok) => Promise.resolve({ data: [], error: null }).then(ok) };
  return { supabase: { from: () => q, auth: { getUser: async () => ({ data: { user: null } }) } } };
});

import PerigeeApp from "@/components/Perigee/PerigeeApp";

test("every tab renders an honest empty state", () => {
  render(<PerigeeApp />);
  expect(screen.getByText(/No velocity layer yet/)).toBeInTheDocument();
  expect(screen.getByTestId("time-summary")).toHaveTextContent("No passes yet");

  fireEvent.click(screen.getByRole("tab", { name: "Analysis" }));
  expect(screen.getByText(/No points, hotspots or areas yet/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("tab", { name: "Quality" }));
  expect(screen.getByText("No checks have run.")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("tab", { name: "Reports" }));
  expect(screen.getByText("No reports for this folder yet.")).toBeInTheDocument();
  expect(screen.queryByTestId("time-control")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("tab", { name: "Manage" }));
  expect(screen.getByTestId("manage-state-none")).toBeInTheDocument();
  fireEvent.click(screen.getByText("Plan update"));
  expect(screen.queryByRole("dialog", { name: "Confirm cost" })).not.toBeInTheDocument();
  expect(screen.getByText(/Create a folder with New folder first/)).toBeInTheDocument();
});

test("Vertical is disabled with a reason until two tracks are published", () => {
  render(<PerigeeApp />);
  fireEvent.click(screen.getByRole("tab", { name: /Vertical/ }));
  expect(screen.getByText(/Vertical needs two published tracks/)).toBeInTheDocument();
});
