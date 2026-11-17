import { bump } from "../lib/motion";

/** Read-only stars, e.g. 4.3 shows four and a third gold stars (a gold layer clipped over grey stars). */
export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  return (
    <span className="stars" style={{ fontSize: size }} role="img" aria-label={`${value} out of 5 stars`}>
      <span className="stars-empty" aria-hidden="true">★★★★★</span>
      <span className="stars-full" aria-hidden="true" style={{ width: `${(value / 5) * 100}%` }}>★★★★★</span>
    </span>
  );
}

/** Small "★ 4.8 (23)" badge for cards; shows nothing until there's at least one rating. */
export function RatingBadge({ avg, count, onClick }: { avg: number | null; count: number; onClick?: () => void }) {
  if (!count || avg === null) return null;
  const text = <><span className="rating-star" aria-hidden="true">★</span> {avg.toFixed(1)} <small>({count})</small></>;
  return onClick
    ? <button type="button" className="rating-badge link" onClick={onClick} aria-label={`Rated ${avg} from ${count} reviews — see reviews`}>{text}</button>
    : <span className="rating-badge" aria-label={`Rated ${avg} from ${count} reviews`}>{text}</span>;
}

/** Tap-to-rate stars (1–5). The tapped star pops. Works with the keyboard too (they're buttons). */
export function StarPicker({ value, onChange, label, size = 26 }: {
  value: number;
  onChange: (stars: number) => void;
  label: string; // e.g. "Rate your meal"
  size?: number;
}) {
  return (
    <span className="star-picker" role="radiogroup" aria-label={label} style={{ fontSize: size }}>
      {[1, 2, 3, 4, 5].map(n => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={`${n} star${n === 1 ? "" : "s"}`}
          className={n <= value ? "on" : ""}
          onClick={e => { onChange(n); bump(e.currentTarget, 1.5); }}
        >★</button>
      ))}
    </span>
  );
}
