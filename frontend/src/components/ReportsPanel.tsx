import { useEffect, useRef, useState } from "react";
import { animate, onScroll, stagger } from "animejs";
import { api } from "../lib/api";
import type { Notify, SalesReport, User } from "../lib/types";
import { pkr } from "../lib/utils";
import { Stat } from "./Common";
import AnimatedNumber from "./AnimatedNumber";
import { useAnimeScope } from "../lib/motion";
import { BarList, ChartCard, ColumnChart, type ChartRow } from "./Charts";

const RANGES: [days: string, label: string][] = [["7", "Last 7 days"], ["30", "Last 30 days"], ["90", "Last 90 days"], ["0", "All time"]];

const shortDate = (iso: string) => new Date(`${iso}T00:00`).toLocaleDateString([], { day: "numeric", month: "short" });
const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? "am" : "pm"}`;
const count = (n: number) => `${n.toLocaleString()} order${n === 1 ? "" : "s"}`;

/**
 * Admin sales reports: totals for the chosen period, revenue by day and by restaurant,
 * best-selling dishes and the busiest hours. Numbers come from GET /api/reports/sales/.
 * `refreshKey` changes when orders change, so the report stays current while the admin watches.
 */
export default function ReportsPanel({ user, refreshKey, notify }: { user: User; refreshKey: string; notify: Notify }) {
  const [days, setDays] = useState("7");
  const [report, setReport] = useState<SalesReport | null>(null);
  const [loading, setLoading] = useState(false);
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let current = true; // ignore a slow answer for a range the admin has already switched away from
    setLoading(true);
    api<SalesReport>(`/reports/sales/?days=${days}`, user.token)
      .then(data => { if (current) setReport(data); })
      .catch(e => { if (current) notify.fail(e); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [days, refreshKey, user.token]);

  // Bars grow from zero when a chart scrolls into view, and again whenever a new period is loaded.
  // (Routine refreshes keep the same period, so the bars just slide to their new size via CSS.)
  useAnimeScope(panelRef, () => {
    panelRef.current?.querySelectorAll(".chart-card").forEach(card => {
      const whenVisible = () => onScroll({ target: card, enter: "bottom-=40 top", sync: "play", repeat: false });
      const columns = card.querySelectorAll(".col-bar");
      const bars = card.querySelectorAll(".bar-list-bar");
      if (columns.length) animate(columns, { scaleY: [0, 1], duration: 650, delay: stagger(15), ease: "outCubic", autoplay: whenVisible() });
      if (bars.length) animate(bars, { scaleX: [0, 1], duration: 700, delay: stagger(70), ease: "outCubic", autoplay: whenVisible() });
    });
  }, [report?.range_days]);

  const s = report?.summary;
  const byDay: ChartRow[] = report?.by_day.map(d => ({ label: shortDate(d.date), value: Number(d.revenue), detail: count(d.orders) })) ?? [];
  const byRestaurant: ChartRow[] = report?.by_restaurant.map(r => ({ label: r.restaurant, value: Number(r.revenue), detail: count(r.orders) })) ?? [];
  const best: ChartRow[] = report?.best_sellers.map(b => ({ label: b.item, value: b.quantity, detail: `${b.restaurant} · ${pkr(b.revenue)}` })) ?? [];
  const hours: ChartRow[] = report?.busy_hours.map(h => ({ label: hourLabel(h.hour), value: h.orders })) ?? [];
  const hasSales = !!s && s.orders > 0;
  const rangeLabel = RANGES.find(([d]) => d === days)?.[1].toLowerCase();

  return (
    <section className="panel reports-panel" ref={panelRef}>
      <div className="section-head">
        <h2>Sales reports</h2>
        <div className="range-tabs" role="group" aria-label="Report period">
          {RANGES.map(([d, label]) => (
            <button key={d} type="button" className={d === days ? "active" : ""} aria-pressed={d === days} onClick={() => setDays(d)}>{label}</button>
          ))}
        </div>
      </div>
      <p className="sub" style={{ marginTop: 0 }}>
        Revenue counts every order that wasn't cancelled. {loading ? "Updating…" : report ? `Times in ${report.time_zone}.` : ""}
      </p>

      {s && (
        <div className="stats report-stats">
          {/* Totals count up from 0 the first time, then from the old to the new value when the period changes. */}
          <Stat title="Revenue" value={<AnimatedNumber from={0} duration={900} value={Number(s.revenue)} format={pkr} />} />
          <Stat title="Orders" value={<AnimatedNumber from={0} duration={900} value={s.orders} format={n => n.toLocaleString()} />} />
          <Stat title="Average order" value={<AnimatedNumber from={0} duration={900} value={Math.round(Number(s.average_order))} format={pkr} />} />
          <Stat title="Collected (paid)" value={<AnimatedNumber from={0} duration={900} value={Number(s.collected)} format={pkr} />} />
          <Stat title="Still to collect" value={<AnimatedNumber from={0} duration={900} value={Number(s.outstanding)} format={pkr} />} />
          <Stat title="Cancelled orders" value={<AnimatedNumber from={0} duration={900} value={s.cancelled} format={n => n.toLocaleString()} />} />
        </div>
      )}

      {report && (
        <div className="chart-grid">
          <ChartCard title="Revenue by day" note={rangeLabel} rows={hasSales ? byDay : []} format={pkr} unit="Revenue">
            <ColumnChart rows={byDay} format={pkr} />
          </ChartCard>
          <ChartCard title="Busy hours" note="Orders placed in each hour of the day" rows={hasSales ? hours : []} format={n => count(n)} unit="Orders">
            <ColumnChart rows={hours} format={n => count(n)} labelEvery={3} />
          </ChartCard>
          <ChartCard title="Revenue by restaurant" rows={byRestaurant} format={pkr} unit="Revenue">
            <BarList rows={byRestaurant} format={pkr} />
          </ChartCard>
          <ChartCard title="Best sellers" note="Top 10 dishes by portions sold" rows={best} format={n => `${n} sold`} unit="Sold">
            <BarList rows={best} format={n => `${n} sold`} />
          </ChartCard>
        </div>
      )}
    </section>
  );
}
