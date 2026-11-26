import { monthlyRows } from "@/lib/water/rainPoll";

const D = (s) => new Date(`${s}T00:00:00Z`);
function daysFrom(start, values) {
  const m = new Map();
  values.forEach((v, i) => m.set(new Date(D(start).getTime() + i * 86400000).toISOString().slice(0, 10), v));
  return m;
}

describe("water rain monthly totals", () => {
  test("a complete month is totalled; missing days are never counted as dry", () => {
    // 90 days before Oct plus Oct 1-31: all 1 mm except two missing days in October.
    const values = Array(90 + 31).fill(1);
    values[95] = null; values[100] = null;
    const days = daysFrom("2026-07-03", values);
    const [oct] = monthlyRows(1, days, ["94319"], D("2026-10-01"), D("2026-10-31"));
    expect(oct.month).toBe("2026-10-01");
    expect(oct.rain_mm).toBe(29);
    expect(oct.days_with_data).toBe(29);
    expect(oct.days_in_period).toBe(31);
    expect(oct.antecedent_90d_mm).toBeNull(); // two of the 90 days missing
    expect(oct.source).toBe("Meteostat daily (station 94319)");
  });

  test("a month with no data is NULL, not 0; the current month stops at today", () => {
    const days = daysFrom("2026-08-01", Array(120).fill(null));
    const rows = monthlyRows(1, days, [], D("2026-10-01"), D("2026-11-05"));
    expect(rows.map((r) => r.month)).toEqual(["2026-10-01", "2026-11-01"]);
    expect(rows[0].rain_mm).toBeNull();
    expect(rows[1].days_in_period).toBe(5);
  });

  test("the 90-day antecedent is stored when every day has data", () => {
    const days = daysFrom("2026-08-03", Array(90).fill(2));
    const [oct] = monthlyRows(1, days, [], D("2026-10-01"), D("2026-10-31"));
    expect(oct.antecedent_90d_mm).toBe(180);
  });
});
