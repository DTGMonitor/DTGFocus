import { renderHook } from "@testing-library/react";

jest.mock("@/lib/supabaseClient", () => ({ supabase: {} }));
import { usePondViews, monthEnd } from "@/components/Perigee/pond";

const pond = (measurements, rain) => ({
  status: "ready",
  facilities: [{ id: 1, key: "TSF 7", color: "#000" }],
  measurements, rain, images: [],
});

describe("rain lines up with the water dates", () => {
  test("a month's rain sits on that month's last water date", () => {
    const { result } = renderHook(() => usePondViews(pond(
      [{ facility_id: 1, date: "2026-04-10", area_ha: 1 }, { facility_id: 1, date: "2026-04-29", area_ha: 2 }],
      [{ month: "2026-04-01", rain_mm: 14 }],
    )));
    const rows = result.current.chart;
    expect(rows.map((r) => r.date)).toEqual(["2026-04-10", "2026-04-29"]);
    expect(rows[1]).toMatchObject({ a1: 2, rain: 14, rainMonth: "Apr 2026" });
    expect(rows[0].rain).toBeUndefined();
  });

  test("a month with no water date falls on its last day; a NULL month draws no bar", () => {
    const { result } = renderHook(() => usePondViews(pond([], [
      { month: "2026-02-01", rain_mm: 86.3 }, { month: "2026-03-01", rain_mm: null },
    ])));
    expect(result.current.chart).toEqual([
      expect.objectContaining({ date: "2026-02-28", rain: 86.3 }),
      expect.objectContaining({ date: "2026-03-31" }),
    ]);
    expect(result.current.chart[1].rain).toBeUndefined();
  });

  test("monthEnd handles leap years", () => {
    expect(monthEnd("2028-02-01")).toBe("2028-02-29");
  });
});
