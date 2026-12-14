/**
 * Routes: a day's routes in one place, the way Homeworks lays them out. Pick a day; each crew with
 * stops that day (and the visits with no crew) is a route on the left. The route opens beside it on
 * a map, with each stop's arrival time, the drive to it, and the day's miles, driving and finish.
 * Optimize puts the stops in the shortest order; the arrows set an order by hand; a stop can go to
 * another crew; the time the crew leaves the shop can be set. Save writes the order and times to the
 * visits, which is what My day and the schedule show the crew, with Undo.
 *
 * The plan comes from the API's route planner (apps/api/src/services/routes.ts), the same one the
 * schedule's Plan route uses, so the two always agree. An office screen: English, as Settings is.
 */
import { addDays } from "@crewtavo/core/time";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { FormError } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { RouteMapsLink } from "@/components/ui/MapsLink";
import { PageHeader } from "@/components/ui/PageHeader";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { statusText } from "@/components/ui/StatusPill";
import { api } from "@/lib/api";
import { englishDateLocale, formatTime, todayIn } from "@/lib/format";
import type { Route } from "@/lib/maps";
import { useSession } from "@/lib/session";
import { toast } from "@/lib/toast";
import { clock, routeSummary, upperClock, type RoutePreview, type RouteStopRow } from "./routeSummary";
import styles from "./routes.module.css";

const RouteMap = lazy(() => import("./RouteMap"));

interface DayVisit {
  id: string;
  status: string;
  crew_id: string | null;
}
interface DayData {
  visits: DayVisit[];
  crews: Array<{ id: string; name: string; color: string | null }>;
}
type Previous = Array<{ id: string; route_order: number | null; starts_at: string | null; ends_at: string | null }>;

/** The color of the visits with no crew, and of a crew with none set. */
const NO_COLOR = "#6b7280";
const OPEN = ["scheduled", "en_route", "in_progress", "completed"];

const longDay = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString(englishDateLocale(), { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });

export function RoutesPage() {
  const session = useSession();
  const tz = session.company.timezone;
  const today = todayIn(tz);
  const [params, setParams] = useSearchParams();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(params.get("date") ?? "") ? params.get("date")! : today;
  const picked = params.get("crew");
  const go = (next: { date?: string; crew?: string | null }) => {
    const p = new URLSearchParams(params);
    if (next.date !== undefined) p.set("date", next.date);
    if (next.crew !== undefined) (next.crew === null ? p.delete("crew") : p.set("crew", next.crew));
    setParams(p, { replace: true });
  };

  const day = useQuery({
    queryKey: ["schedule", session.company.id, date, date, "routes"],
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
    queryFn: () => api.get<DayData>(`/schedule?from=${date}&to=${date}`),
  });

  // A route for each crew with stops that day, then the visits with no crew. "" is no crew.
  const routes = useMemo(() => {
    const d = day.data;
    if (!d) return [];
    const visits = d.visits.filter((v) => OPEN.includes(v.status));
    const count = (crew: string) => visits.filter((v) => (v.crew_id ?? "") === crew);
    const list = d.crews.map((c) => ({ id: c.id, name: c.name, color: c.color || NO_COLOR, visits: count(c.id) }));
    list.push({ id: "", name: "No crew", color: NO_COLOR, visits: count("") });
    return list.filter((r) => r.visits.length > 0);
  }, [day.data]);
  const crewNames = day.data?.crews ?? [];

  // The route open: the one picked, else the first with stops still to make.
  const current = routes.find((r) => r.id === picked) ?? routes.find((r) => r.visits.some((v) => v.status === "scheduled")) ?? routes[0];

  return (
    <>
      <PageHeader
        title="Routes"
        lede="Each crew's stops for the day, in the order they'll drive them. Optimize for the shortest drive, or move stops by hand, then save so the crew sees it."
        actions={
          <div className={styles.dayNav} role="group" aria-label="Day">
            <Button variant="ghost" icon="chevronLeft" aria-label="Day before" onClick={() => go({ date: addDays(date, -1), crew: null })} />
            <input className="input" type="date" value={date} onChange={(e) => e.target.value && go({ date: e.target.value, crew: null })} aria-label="Day" />
            <Button variant="ghost" icon="chevronRight" aria-label="Next day" onClick={() => go({ date: addDays(date, 1), crew: null })} />
            {date !== today && <Button onClick={() => go({ date: today, crew: null })}>Today</Button>}
          </div>
        }
      />
      <h2 className={styles.dayTitle}>{longDay(date)}</h2>

      {day.error && !day.data && <ErrorState error={day.error} onRetry={() => day.refetch()} />}
      {day.isPending && <Skeleton height={320} radius={12} />}
      {day.data && routes.length === 0 && (
        <EmptyState icon="navigation" title="No visits on this day">
          Visits scheduled for this day show here as routes, one for each crew. Schedule visits from a job or the Schedule.
        </EmptyState>
      )}
      {day.data && current && (
        <div className={styles.layout}>
          <nav className={styles.routeList} aria-label="Routes on this day">
            {routes.map((r) => {
              const left = r.visits.filter((v) => v.status === "scheduled").length;
              return (
                <button key={r.id || "none"} type="button" className={styles.routeCard} aria-current={r.id === current.id || undefined} onClick={() => go({ crew: r.id })}>
                  <span className={styles.swatch} style={{ background: r.color }} aria-hidden="true" />
                  <span className={styles.cardText}>
                    <strong>{r.name}</strong>
                    <span className={styles.cardSub}>
                      {r.visits.length} {r.visits.length === 1 ? "stop" : "stops"}
                      {left < r.visits.length && ` · ${r.visits.length - left} done`}
                    </span>
                  </span>
                  <Icon name="chevronRight" size={16} />
                </button>
              );
            })}
          </nav>
          <RouteDetail key={`${date}|${current.id}`} date={date} today={today} crewId={current.id} crewName={current.name} color={current.color} crews={crewNames} tz={tz} />
        </div>
      )}
    </>
  );
}

function RouteDetail({ date, today, crewId, crewName, color, crews, tz }: { date: string; today: string; crewId: string; crewName: string; color: string; crews: DayData["crews"]; tz: string }) {
  const session = useSession();
  const queryClient = useQueryClient();
  // null: the shortest order. A list: the order someone set by hand.
  const [order, setOrder] = useState<string[] | null>(null);
  // "" until someone picks a time: the workday's start.
  const [depart, setDepart] = useState("");
  const crew = crewId || null;
  const past = date < today;

  const preview = useQuery({
    queryKey: ["route-preview", session.company.id, date, crewId, order?.join(",") ?? "shortest", depart],
    placeholderData: keepPreviousData,
    enabled: !past,
    queryFn: () => api.post<RoutePreview>("/schedule/route/preview", { date, crew_id: crew, ...(order && { order }), ...(depart && { depart }) }),
  });
  const p = preview.data;
  // The time picked starts as the one the plan used, so the box shows when the crew leaves.
  useEffect(() => {
    if (p?.depart && !depart && date !== today) setDepart(p.depart);
  }, [p?.depart, depart, date, today]);

  const refresh = () => {
    for (const key of ["schedule", "field", "dashboard", "visit-details", "route-preview"]) void queryClient.invalidateQueries({ queryKey: [key] });
  };
  const undo = useMutation({
    meta: { success: "Route put back", tone: "job" },
    mutationFn: (previous: Previous) => api.post("/schedule/route/undo", { date, crew_id: crew, visits: previous }),
    onSettled: () => refresh(),
  });
  const save = useMutation({
    meta: { inline: true },
    mutationFn: async () => {
      const plan = preview.isFetching ? (await preview.refetch({ cancelRefetch: false })).data : p;
      if (!plan) throw new Error("The route didn't load. Try again.");
      return api.post<{ saved: number; previous: Previous }>("/schedule/route", { date, crew_id: crew, order: plan.stops.map((s) => s.id), by_hand: order !== null, ...(depart && { depart }) });
    },
    onSuccess: (r) => {
      refresh();
      setOrder(null);
      toast.success(r.saved ? `Route saved: ${r.saved} ${r.saved === 1 ? "visit" : "visits"} changed` : "Route saved: nothing changed", { tone: "job", ...(r.saved > 0 && { action: { label: "Undo", onClick: () => undo.mutate(r.previous) } }) });
    },
  });
  const reassign = useMutation({
    meta: { inline: true },
    mutationFn: ({ id, to }: { id: string; to: string }) => api.patch(`/visits/${id}`, { crew_id: to || null }),
    onSuccess: (_r, { to }) => {
      // The stop is gone from this route, so a hand-set order that still names it would be stale.
      setOrder((o) => (o ? o.filter((id) => p?.stops.some((s) => s.id === id)) : o));
      refresh();
      toast.success(`Moved to ${crews.find((c) => c.id === to)?.name ?? "no crew"}`, { tone: "job" });
    },
  });

  if (past) {
    return (
      <section className={styles.detail}>
        <EmptyState icon="clock" title="This day is over">Routes can be planned for today and the days ahead.</EmptyState>
      </section>
    );
  }

  const move = (index: number, to: number) => {
    if (!p) return;
    const ids = p.stops.map((s) => s.id);
    const [id] = ids.splice(index, 1);
    ids.splice(to, 0, id!);
    setOrder(ids);
  };
  const sum = p ? routeSummary(p) : null;
  const unsaved = Boolean(p && p.changes > 0);
  const timeOf = (iso: string | null) => (iso ? formatTime(iso, tz) : "Anytime");
  const mapStops = p
    ? [...p.started.map((s) => ({ ...s, done: true })), ...p.stops]
        .filter((s): s is RouteStopRow & { lat: number; lng: number; done?: boolean } => s.lat != null && s.lng != null)
        .map((s) => ({ id: s.id, lat: s.lat, lng: s.lng, label: String(s.order ?? ""), title: `${s.order ?? ""}. ${s.client ?? s.title}`, done: "done" in s && s.done }))
    : [];
  const mapsRoute: Route | null = p
    ? {
        start: p.started.length ? null : p.shop ? { lat: p.shop.lat, lng: p.shop.lng } : null,
        stops: p.stops.filter((s) => s.lat != null || s.address).map((s) => (s.lat != null && s.lng != null ? { lat: s.lat, lng: s.lng, text: s.address ?? undefined } : { text: s.address! })),
        end: p.return_to_shop && p.shop ? { lat: p.shop.lat, lng: p.shop.lng } : null,
      }
    : null;

  return (
    <section className={styles.detail} aria-label={`Route for ${crewName}`}>
      <div className={styles.detailHead}>
        <h2 className={styles.crewTitle}>
          <span className={styles.swatch} style={{ background: color }} aria-hidden="true" />
          {crewName}
        </h2>
        {p && <span className="pill" data-tone={unsaved ? "warning" : "good"}>{unsaved ? (order ? "Your order, not saved" : "Optimized, not saved") : "Saved"}</span>}
        {preview.isFetching && <span className="spinner" aria-label="Updating" />}
      </div>

      {preview.error && !p && <ErrorState error={preview.error} onRetry={() => preview.refetch()} />}
      {preview.isPending && <Skeleton height={360} radius={12} />}

      {p && sum && (
        <>
          <dl className={styles.stats}>
            <div><dt>Stops</dt><dd>{sum.stops}</dd></div>
            <div><dt>Miles</dt><dd>{sum.miles}{p.miles_before > p.miles_after + 0.05 && <span className={styles.was}> was {p.miles_before}</span>}</dd></div>
            <div><dt>Driving</dt><dd>{sum.driving}</dd></div>
            <div><dt>On site</dt><dd>{sum.onSite}</dd></div>
            <div><dt>{p.return_to_shop ? "Back at shop" : "Done"}</dt><dd data-late={p.late_finish || undefined}>{upperClock(p.finish) ?? "—"}</dd></div>
          </dl>

          <div className={styles.controls}>
            <label className={styles.depart}>
              <span>Leave shop at</span>
              <input className="input" type="time" step={300} value={depart || p.depart} disabled={date === today} onChange={(e) => setDepart(e.target.value)} />
            </label>
            <span className="spacer" />
            {mapsRoute && mapsRoute.stops.length > 0 && (
              <RouteMapsLink className="btn btn-ghost" route={mapsRoute}>
                <Icon name="external" size={16} />
                <span>Open in maps</span>
              </RouteMapsLink>
            )}
            <Button icon="sparkle" disabled={!order && !unsaved && p.stops.length < 2} onClick={() => setOrder(null)}>Optimize</Button>
            <Button variant="primary" icon="navigation" loading={save.isPending} disabled={!p.stops.length || !unsaved} onClick={() => save.mutate()}>Save route</Button>
          </div>
          <FormError error={save.error ?? reassign.error} />

          {p.warnings.length > 0 && (
            <div className="callout callout-warning">
              <Icon name="alert" size={16} />
              <div className="grow">{p.warnings.map((w) => <div key={w}>{w}</div>)}</div>
            </div>
          )}

          <div className={styles.split}>
            <div className={styles.mapCol}>
              {mapStops.length > 0 ? (
                <Suspense fallback={<Skeleton height={420} radius={12} />}>
                  <RouteMap shop={p.shop} back={p.return_to_shop} stops={mapStops} color={color} />
                </Suspense>
              ) : (
                <p className="muted">None of these stops has a map location yet. Check the addresses on the clients.</p>
              )}
            </div>

            <ol className="route-list" aria-label="Stops in order">
              {p.shop && (
                <li className={`route-stop ${styles.shopRow}`}>
                  <span className="route-num" aria-hidden="true"><Icon name="home" size={12} /></span>
                  <span><strong>{clock(depart || p.depart)}</strong> · Leave the shop</span>
                  <span />
                </li>
              )}
              {p.started.map((s) => (
                <li key={s.id} className="route-stop" data-started>
                  <span className="route-num"><Icon name="check" size={12} bold /></span>
                  <span style={{ minWidth: 0 }}>
                    <strong>{s.client ?? s.title}</strong>
                    <span className="route-sub">{statusText("visit", s.status)}{s.address ? ` · ${s.address}` : ""}</span>
                  </span>
                  <span />
                </li>
              ))}
              {p.stops.map((s, i) => (
                <li key={s.id} className="route-stop" data-fixed={s.fixed || undefined} data-late={s.late || undefined}>
                  {(s.drive_min ?? 0) > 0 && (
                    <span className="route-drive"><Icon name="truck" size={13} />{s.drive_min} min · {s.drive_miles} mi</span>
                  )}
                  <span className="route-num">{s.order}</span>
                  <span style={{ minWidth: 0 }}>
                    <strong>{timeOf(s.starts_at)}{s.ends_at && ` – ${formatTime(s.ends_at, tz)}`}</strong> · {s.client ?? s.title}
                    <span className="route-sub">
                      {[s.client ? s.title : null, s.address].filter(Boolean).join(" · ") || "No address"}
                      {s.fixed && " · fixed time"}
                      {s.located === false && " · no map location"}
                    </span>
                  </span>
                  <span className="route-moves">
                    <Select className={styles.crewPick} aria-label={`Crew for ${s.client ?? s.title}`} value={crewId} disabled={reassign.isPending} onChange={(e) => e.target.value !== crewId && reassign.mutate({ id: s.id, to: e.target.value })}>
                      {crews.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      <option value="">No crew</option>
                    </Select>
                    <Button size="sm" variant="ghost" icon="chevronUp" aria-label={`Move ${s.client ?? s.title} earlier`} disabled={i === 0} onClick={() => move(i, i - 1)} />
                    <Button size="sm" variant="ghost" icon="chevronDown" aria-label={`Move ${s.client ?? s.title} later`} disabled={i === p.stops.length - 1} onClick={() => move(i, i + 1)} />
                  </span>
                </li>
              ))}
              {p.shop && p.return_to_shop && p.stops.length > 0 && (
                <li className={`route-stop ${styles.shopRow}`}>
                  {sum.backDrive > 0 && <span className="route-drive"><Icon name="truck" size={13} />{sum.backDrive} min back</span>}
                  <span className="route-num" aria-hidden="true"><Icon name="home" size={12} /></span>
                  <span><strong>{upperClock(p.finish)}</strong> · Back at the shop</span>
                  <span />
                </li>
              )}
            </ol>
          </div>
          <p className="route-note">
            Drive times are estimates from distance at your average speed (Settings → Schedule). Stops with a fixed time keep it. Saving sets each visit's time and stop number, which the crew sees in My day.
          </p>
        </>
      )}
    </section>
  );
}

export default RoutesPage;
