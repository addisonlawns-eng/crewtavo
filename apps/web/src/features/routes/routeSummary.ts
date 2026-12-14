/** The Routes page's numbers: what the API's route preview (POST /schedule/route/preview) says, as the page shows it. */

export interface RouteStopRow {
  id: string;
  title: string;
  status: string;
  client: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  order: number | null;
  starts_at: string | null;
  ends_at: string | null;
  was_order: number | null;
  was_starts_at: string | null;
  minutes?: number;
  drive_min?: number;
  drive_miles?: number;
  fixed?: boolean;
  late?: boolean;
  located?: boolean;
}

export interface RoutePreview {
  times: boolean;
  shop: { lat: number; lng: number } | null;
  return_to_shop: boolean;
  by_hand: boolean;
  organized_at: string | null;
  miles_before: number;
  miles_after: number;
  /** Minutes of driving, the way back to the shop included when routes end there. */
  drive_min: number;
  /** Minutes at the stops still to make. */
  work_min: number;
  /** When the crew leaves the shop, "HH:MM". */
  depart: string;
  finish: string | null;
  late_finish: boolean;
  changes: number;
  warnings: string[];
  started: RouteStopRow[];
  stops: RouteStopRow[];
}

/** 135 → "2 h 15 min", 40 → "40 min". */
export function duration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  return h ? `${h} h${m % 60 ? ` ${m % 60} min` : ""}` : `${m} min`;
}

/** "07:30" → "7:30 AM", "13:05" → "1:05 PM", written as the schedule writes times. */
export function clock(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return "";
  return `${h! % 12 || 12}:${String(m).padStart(2, "0")} ${h! < 12 ? "AM" : "PM"}`;
}

export function routeSummary(p: RoutePreview) {
  const legs = p.stops.reduce((sum, s) => sum + (s.drive_min ?? 0), 0);
  return {
    stops: p.started.length + p.stops.length,
    miles: `${p.miles_after} mi`,
    driving: duration(p.drive_min),
    onSite: duration(p.work_min),
    /** The drive back to the shop at the end: all the driving less the legs to each stop. */
    backDrive: p.return_to_shop && p.stops.length ? Math.max(0, p.drive_min - legs) : 0,
  };
}

/** The API's "5:30 pm" as the rest of the page writes times: "5:30 PM". */
export const upperClock = (label: string | null) => label?.replace(/\b(am|pm)\b/, (m) => m.toUpperCase()) ?? null;
