/** The Routes page's numbers (features/routes/routeSummary.ts): the day's totals as the page shows them. */
import { describe, expect, it } from "vitest";
import { clock, duration, routeSummary, upperClock, type RoutePreview } from "../src/features/routes/routeSummary";

const stop = (id: string, drive: number) => ({ id, title: "Mow", status: "scheduled", client: null, address: null, lat: 31.5, lng: -97.1, order: 1, starts_at: null, ends_at: null, was_order: null, was_starts_at: null, drive_min: drive });
const preview = (over: Partial<RoutePreview>): RoutePreview => ({
  times: true, shop: { lat: 31.5, lng: -97.1 }, return_to_shop: true, by_hand: false, organized_at: null, miles_before: 30, miles_after: 24.5,
  drive_min: 50, work_min: 135, depart: "07:30", finish: "11:05 am", late_finish: false, changes: 2, warnings: [], started: [], stops: [stop("a", 10), stop("b", 25)], ...over,
});

describe("the Routes page's numbers", () => {
  it("writes lengths of time and clock times plainly", () => {
    expect([duration(40), duration(60), duration(135), duration(0)]).toEqual(["40 min", "1 h", "2 h 15 min", "0 min"]);
    expect([clock("07:30"), clock("13:05"), clock("00:00"), clock("")]).toEqual(["7:30 AM", "1:05 PM", "12:00 AM", ""]);
    expect([upperClock("5:30 pm"), upperClock(null)]).toEqual(["5:30 PM", null]);
  });

  it("sums the day and works out the drive back to the shop", () => {
    expect(routeSummary(preview({}))).toEqual({ stops: 2, miles: "24.5 mi", driving: "50 min", onSite: "2 h 15 min", backDrive: 15 });
    // A route that ends at its last stop has no drive back.
    expect(routeSummary(preview({ return_to_shop: false, drive_min: 35 })).backDrive).toBe(0);
    // Stops already started count toward the day's stops.
    expect(routeSummary(preview({ started: [stop("x", 0)] })).stops).toBe(3);
  });
});
