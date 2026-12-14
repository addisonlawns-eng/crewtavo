/**
 * Pay for performance (P4P): each person on the team earns a share of the revenue of the work they
 * finish (Settings → Company → Time clock, settings.p4p: 33% by default), and is paid that whenever
 * it comes to more than their hourly pay for the same week. Their hourly pay is the guarantee, so
 * P4P is only ever a top-up on it: Timesheets → Pay shows it as its own part of their pay.
 *
 * How it's worked out, for each person and each week (Monday to Sunday, as overtime is):
 *   * Revenue: each work visit finished in the week is worth its value before tax (scorecards.ts
 *     visitValue: its own price, one visit of a recurring job, else its share of the job). That's
 *     shared among the people on it by the time each of them was clocked in on it. When nobody
 *     clocked in on it, it's shared equally among its people.
 *   * Earned: their revenue times the P4P percent.
 *   * Hourly pay: their approved, paid hours in the week at their rate (the same hours as their pay).
 *   * Top-up: what they earned less their hourly pay, when that's more than nothing. A week with no
 *     approved hours has no guarantee to top up, so it has none.
 *   * Efficiency: with the business's billing rate set (what it charges an hour of labor), their
 *     revenue over what their hours would have billed at it. 100% means they did the work in the
 *     time it was priced for.
 *
 * A callback that's done for free has no value, so it earns nothing while its hours still count,
 * which is what lowers the efficiency of work that had to be redone.
 */

export interface P4PSettings {
  enabled: boolean;
  /** The share of revenue paid as P4P, in percent (33 for 33%). */
  percent: number;
  /** What the business charges an hour of labor, for efficiency. Null: efficiency isn't shown. */
  billing_rate: number | null;
}

export const DEFAULT_P4P_PERCENT = 33;

/** The P4P rule from the company's settings: off unless turned on. */
export function p4pSettings(settings: unknown): P4PSettings {
  const p = ((settings as { p4p?: Record<string, unknown> } | null)?.p4p ?? {}) as Record<string, unknown>;
  const percent = typeof p.percent === "number" && Number.isFinite(p.percent) && p.percent > 0 && p.percent <= 100 ? p.percent : DEFAULT_P4P_PERCENT;
  const rate = typeof p.billing_rate === "number" && Number.isFinite(p.billing_rate) && p.billing_rate > 0 && p.billing_rate <= 10_000 ? p.billing_rate : null;
  return { enabled: p.enabled === true, percent, billing_rate: rate };
}

/** A work visit finished in the period. */
export interface P4PVisit {
  id: string;
  /** Its value before tax (scorecards.ts visitValue). */
  value: number;
  /** The Monday of the week it was finished in (pay.ts mondayOf of its local date). */
  week: string;
  /** The people on it: its own, else its crew's. */
  people: readonly string[];
}

/** Approved, paid time owed in the period. */
export interface P4PTime {
  user_id: string;
  visit_id: string | null;
  /** The Monday of the week it was worked in. */
  week: string;
  hours: number;
  /** Their hourly rate for it. */
  rate: number;
}

export interface P4PWeek {
  week: string;
  hours: number;
  hourly_pay: number;
  revenue: number;
  earned: number;
  top_up: number;
  efficiency: number | null;
}

export interface P4PPerson {
  user_id: string;
  visits: number;
  hours: number;
  hourly_pay: number;
  revenue: number;
  earned: number;
  /** What P4P adds to their hourly pay: the weeks' top-ups together. */
  top_up: number;
  /** Their revenue over what their hours would have billed, or null without a billing rate or hours. */
  efficiency: number | null;
  /** Their hours that earned the revenue at the billing rate ("earned hours"), or null without one. */
  earned_hours: number | null;
  weeks: P4PWeek[];
}

const cents = (n: number) => Math.round(n * 100) / 100;

/** Each person's P4P for a period, busiest first. */
export function p4pPay(input: {
  visits: readonly P4PVisit[];
  time: readonly P4PTime[];
  settings: Pick<P4PSettings, "percent" | "billing_rate">;
  /** True when someone's share of a visit isn't this period's to pay (it's on a day they were paid for with another). */
  settled?: (userId: string, visitId: string) => boolean;
}): P4PPerson[] {
  const { percent, billing_rate: billing } = input.settings;
  // Each person's clocked hours on each visit, to share its value by.
  const onVisit = new Map<string, Map<string, number>>();
  for (const t of input.time) {
    if (!t.visit_id || !(t.hours > 0)) continue;
    const byPerson = onVisit.get(t.visit_id) ?? new Map<string, number>();
    byPerson.set(t.user_id, (byPerson.get(t.user_id) ?? 0) + t.hours);
    onVisit.set(t.visit_id, byPerson);
  }
  type Acc = { hours: number; hourly: number; revenue: number };
  const weeks = new Map<string, Map<string, Acc>>();
  const visitsBy = new Map<string, number>();
  const acc = (userId: string, week: string) => {
    const byWeek = weeks.get(userId) ?? new Map<string, Acc>();
    weeks.set(userId, byWeek);
    const a = byWeek.get(week) ?? { hours: 0, hourly: 0, revenue: 0 };
    byWeek.set(week, a);
    return a;
  };
  for (const v of input.visits) {
    if (!(v.value > 0)) continue;
    const clocked = onVisit.get(v.id);
    const total = clocked ? [...clocked.values()].reduce((s, h) => s + h, 0) : 0;
    const shares: Array<[string, number]> = total > 0 ? [...clocked!].map(([id, h]) => [id, h / total]) : [...new Set(v.people)].map((id, _, all) => [id, 1 / all.length]);
    for (const [id, share] of shares) {
      if (input.settled?.(id, v.id)) continue;
      acc(id, v.week).revenue += v.value * share;
      visitsBy.set(id, (visitsBy.get(id) ?? 0) + 1);
    }
  }
  for (const t of input.time) {
    if (!(t.hours > 0)) continue;
    const a = acc(t.user_id, t.week);
    a.hours += t.hours;
    a.hourly += t.hours * t.rate;
  }
  const people: P4PPerson[] = [];
  for (const [userId, byWeek] of weeks) {
    const list: P4PWeek[] = [...byWeek]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([week, a]) => {
        const earned = cents((a.revenue * percent) / 100);
        const hourly = cents(a.hourly);
        return {
          week,
          hours: cents(a.hours),
          hourly_pay: hourly,
          revenue: cents(a.revenue),
          earned,
          // No hours, no guarantee to top up.
          top_up: a.hours > 0 ? Math.max(0, cents(earned - hourly)) : 0,
          efficiency: billing && a.hours > 0 ? a.revenue / (a.hours * billing) : null,
        };
      });
    const hours = cents(list.reduce((s, w) => s + w.hours, 0));
    const revenue = cents(list.reduce((s, w) => s + w.revenue, 0));
    people.push({
      user_id: userId,
      visits: visitsBy.get(userId) ?? 0,
      hours,
      hourly_pay: cents(list.reduce((s, w) => s + w.hourly_pay, 0)),
      revenue,
      earned: cents(list.reduce((s, w) => s + w.earned, 0)),
      top_up: cents(list.reduce((s, w) => s + w.top_up, 0)),
      efficiency: billing && hours > 0 ? revenue / (hours * billing) : null,
      earned_hours: billing ? Math.round((revenue / billing) * 100) / 100 : null,
      weeks: list,
    });
  }
  return people.sort((a, b) => b.revenue - a.revenue || a.user_id.localeCompare(b.user_id));
}

/**
 * The efficiency at which P4P starts paying more than someone's hourly rate: their rate over what an
 * hour billed earns them. At $20 an hour, 33% of an $80 billing rate is $26.40, so 76%.
 */
export function breakEvenEfficiency(hourlyRate: number, settings: Pick<P4PSettings, "percent" | "billing_rate">): number | null {
  if (!settings.billing_rate || !(hourlyRate >= 0)) return null;
  return hourlyRate / ((settings.billing_rate * settings.percent) / 100);
}
