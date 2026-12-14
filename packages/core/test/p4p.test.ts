import { describe, expect, it } from "vitest";
import { breakEvenEfficiency, p4pPay, p4pSettings, type P4PTime, type P4PVisit } from "../src/p4p";
import { paySummary, PIECE_OVERTIME_NOTE } from "../src/pay";

const WEEK = "2026-12-07";
const settings = { percent: 33, billing_rate: 80 };

describe("pay for performance", () => {
  it("is off with 33% until the business sets it", () => {
    expect(p4pSettings({})).toEqual({ enabled: false, percent: 33, billing_rate: null });
    expect(p4pSettings({ p4p: { enabled: true, percent: 30, billing_rate: 75 } })).toEqual({ enabled: true, percent: 30, billing_rate: 75 });
    expect(p4pSettings({ p4p: { enabled: true, percent: 0, billing_rate: -1 } })).toEqual({ enabled: true, percent: 33, billing_rate: null });
  });

  it("pays the difference when a third of the revenue beats hourly pay, and nothing when it doesn't", () => {
    // Fast: $800 of work in 8 hours at $20 an hour. 33% is $264 against $160 hourly.
    const fast = p4pPay({ settings, visits: [{ id: "v1", value: 800, week: WEEK, people: ["ana"] }], time: [{ user_id: "ana", visit_id: "v1", week: WEEK, hours: 8, rate: 20 }] });
    expect(fast[0]).toMatchObject({ user_id: "ana", revenue: 800, earned: 264, hourly_pay: 160, top_up: 104, earned_hours: 10 });
    expect(fast[0]!.efficiency).toBeCloseTo(1.25);
    // Slow: $400 of work in 8 hours. 33% is $132, under the $160 guarantee: no top-up, never less.
    const slow = p4pPay({ settings, visits: [{ id: "v1", value: 400, week: WEEK, people: ["ana"] }], time: [{ user_id: "ana", visit_id: "v1", week: WEEK, hours: 8, rate: 20 }] });
    expect(slow[0]).toMatchObject({ earned: 132, top_up: 0 });
    expect(slow[0]!.efficiency).toBeCloseTo(0.625);
  });

  it("shares a visit by the time each person was clocked in on it, else equally", () => {
    const visits: P4PVisit[] = [
      { id: "v1", value: 300, week: WEEK, people: ["ana", "ben"] },
      { id: "v2", value: 100, week: WEEK, people: ["ana", "ben"] },
    ];
    const time: P4PTime[] = [
      { user_id: "ana", visit_id: "v1", week: WEEK, hours: 2, rate: 20 },
      { user_id: "ben", visit_id: "v1", week: WEEK, hours: 1, rate: 20 },
    ];
    const pay = p4pPay({ settings, visits, time });
    expect(pay.find((p) => p.user_id === "ana")).toMatchObject({ revenue: 250, visits: 2 });
    expect(pay.find((p) => p.user_id === "ben")).toMatchObject({ revenue: 150, visits: 2 });
  });

  it("counts driving and shop time against the week, and a free callback earns nothing", () => {
    const pay = p4pPay({
      settings,
      visits: [
        { id: "v1", value: 640, week: WEEK, people: ["ana"] },
        { id: "redo", value: 0, week: WEEK, people: ["ana"] },
      ],
      time: [
        { user_id: "ana", visit_id: "v1", week: WEEK, hours: 6, rate: 20 },
        { user_id: "ana", visit_id: "redo", week: WEEK, hours: 1, rate: 20 },
        { user_id: "ana", visit_id: null, week: WEEK, hours: 1, rate: 20 },
      ],
    });
    // $640 billed against 8 paid hours ($640 at $80): 100% efficient; 33% is $211.20 against $160.
    expect(pay[0]).toMatchObject({ hours: 8, earned: 211.2, top_up: 51.2, visits: 1 });
    expect(pay[0]!.efficiency).toBeCloseTo(1);
  });

  it("guarantees hourly pay week by week, so a slow week doesn't eat a fast one's top-up", () => {
    const next = "2026-12-14";
    const pay = p4pPay({
      settings,
      visits: [
        { id: "a", value: 800, week: WEEK, people: ["ana"] },
        { id: "b", value: 100, week: next, people: ["ana"] },
      ],
      time: [
        { user_id: "ana", visit_id: "a", week: WEEK, hours: 8, rate: 20 },
        { user_id: "ana", visit_id: "b", week: next, hours: 8, rate: 20 },
      ],
    });
    expect(pay[0]!.weeks.map((w) => w.top_up)).toEqual([104, 0]);
    expect(pay[0]!.top_up).toBe(104);
  });

  it("leaves out someone's share on days they were paid for with another period, and a week with no hours", () => {
    const pay = p4pPay({ settings, visits: [{ id: "v1", value: 600, week: WEEK, people: ["ana", "ben"] }], time: [], settled: (user) => user === "ben" });
    expect(pay.map((p) => p.user_id)).toEqual(["ana"]);
    expect(pay[0]).toMatchObject({ revenue: 300, top_up: 0 });
  });

  it("breaks even at the hourly rate over what a billed hour earns", () => {
    // $20 an hour, 33% of $80 = $26.40 an hour at 100%: more than hourly pay from about 76%.
    expect(breakEvenEfficiency(20, settings)).toBeCloseTo(0.7576, 3);
    expect(breakEvenEfficiency(20, { percent: 33, billing_rate: null })).toBeNull();
  });

  it("adds the top-up to the pay period as its own part of pay", () => {
    const entry = { id: "e1", user_id: "ana", started_at: "2026-12-08T14:00:00Z", ended_at: "2026-12-08T22:00:00Z", category: "visit", approved_at: "2026-12-09T00:00:00Z" };
    const summary = paySummary([entry], () => 20, () => "Ana", "America/Chicago", "paid", [], { p4p: [{ user_id: "ana", total: 104 }] });
    expect(summary.people[0]).toMatchObject({ hourly_amount: 160, p4p_amount: 104, amount: 264, total: 264 });
    expect(summary).toMatchObject({ p4p_amount: 104, amount: 264, overtime_note: PIECE_OVERTIME_NOTE });
    // Marked paid: the line says what each part was.
    const paid = paySummary([entry], () => 20, () => "Ana", "America/Chicago", "paid", [], {
      paidLines: [{ user_id: "ana", hours: 8, overtime_hours: 0, break_hours: 0, amount: 264, piece_amount: 0, commission_amount: 0, p4p_amount: 104 }],
    });
    expect(paid.people[0]).toMatchObject({ hourly_amount: 160, p4p_amount: 104, amount: 264 });
  });
});
