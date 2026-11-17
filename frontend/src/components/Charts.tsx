import { useState } from "react";

/**
 * Two small chart types drawn with plain HTML/CSS (no chart library), for the sales reports.
 * Every chart has one series, so one colour; hovering or tabbing to a bar shows its exact
 * value, and every chart can switch to a table for exact numbers (and for screen readers).
 */
export type ChartRow = { label: string; value: number; detail?: string };

/** Round the top of the axis up to a tidy number (1, 2, 2.5 or 5 × a power of ten). */
function niceMax(max: number) {
  if (max <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  const step = [1, 2, 2.5, 5, 10].find(s => s * power >= max)!;
  return step * power;
}

/** A titled card that holds a chart, with a Chart/Table switch. */
export function ChartCard({ title, note, rows, format, unit, children }: {
  title: string;
  note?: string;
  rows: ChartRow[];
  format: (n: number) => string;
  unit: string; // column heading for the value in table view
  children: React.ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <div className="chart-card">
      <div className="chart-card-head">
        <div>
          <h3>{title}</h3>
          {note && <small className="sub">{note}</small>}
        </div>
        <button type="button" className="link-btn" onClick={() => setAsTable(!asTable)}>{asTable ? "Show chart" : "Show table"}</button>
      </div>
      {rows.length === 0 ? (
        <p className="sub chart-empty">No sales in this period yet.</p>
      ) : asTable ? (
        <table className="chart-table">
          <thead><tr><th></th><th>{unit}</th></tr></thead>
          <tbody>
            {/* Keyed by position: two restaurants can sell a dish with the same name (e.g. "Cola"). */}
            {rows.map((r, i) => <tr key={i}><td>{r.label}{r.detail && <small> · {r.detail}</small>}</td><td>{format(r.value)}</td></tr>)}
          </tbody>
        </table>
      ) : children}
    </div>
  );
}

/** Vertical columns along a time axis (days, hours). Only every few x-labels are printed so they never collide. */
export function ColumnChart({ rows, format, labelEvery }: { rows: ChartRow[]; format: (n: number) => string; labelEvery?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const top = niceMax(Math.max(...rows.map(r => r.value)));
  const every = labelEvery ?? Math.max(1, Math.ceil(rows.length / 8));
  const active = hover !== null ? rows[hover] : null;

  return (
    <div className="col-chart" onMouseLeave={() => setHover(null)}>
      <div className="col-chart-plot">
        {[1, 0.5].map(f => (
          <div key={f} className="col-grid" style={{ bottom: `${f * 100}%` }}><span>{format(top * f)}</span></div>
        ))}
        <div className="col-bars">
          {rows.map((r, i) => (
            <div
              key={i}
              className={`col-slot ${hover === i ? "hover" : ""}`}
              tabIndex={0}
              aria-label={`${r.label}: ${format(r.value)}${r.detail ? `, ${r.detail}` : ""}`}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
            >
              <div className="col-bar" style={{ height: `${(r.value / top) * 100}%` }} />
            </div>
          ))}
        </div>
        {active && hover !== null && (
          <div className="chart-tip" style={{ left: `${((hover + 0.5) / rows.length) * 100}%` }}>
            <b>{format(active.value)}</b>
            <span>{active.label}</span>
            {active.detail && <span>{active.detail}</span>}
          </div>
        )}
      </div>
      <div className="col-labels">
        {/* A label needs a few columns of room to its right, so none is printed in the last stretch. */}
        {rows.map((r, i) => <span key={i}>{i % every === 0 && i <= rows.length - every ? r.label : ""}</span>)}
      </div>
    </div>
  );
}

/** Horizontal bars, biggest first, with the name on the left and the value at the bar's tip. */
export function BarList({ rows, format }: { rows: ChartRow[]; format: (n: number) => string }) {
  const top = Math.max(...rows.map(r => r.value), 1);
  return (
    <ul className="bar-list">
      {rows.map((r, i) => (
        <li key={i} tabIndex={0} title={`${r.label}: ${format(r.value)}${r.detail ? ` · ${r.detail}` : ""}`}>
          <span className="bar-list-label">{r.label}{r.detail && <small>{r.detail}</small>}</span>
          <span className="bar-list-track">
            <span className="bar-list-bar" style={{ width: `calc((100% - 92px) * ${r.value / top})` }} />
            <span className="bar-list-value">{format(r.value)}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}
