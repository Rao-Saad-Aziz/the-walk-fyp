import { useEffect, useRef, useState } from "react";
import { animate, stagger } from "animejs";
import { api } from "../lib/api";
import type { Review, ReviewPage } from "../lib/types";
import { reduceMotion } from "../lib/utils";
import { staggerIn } from "../lib/motion";
import { Stars } from "./Stars";
import ReviewCard from "./ReviewCard";

const SORTS: [value: string, label: string][] = [["newest", "Newest"], ["highest", "Highest rated"], ["lowest", "Lowest rated"], ["photos", "With photos"]];

/**
 * Review summary (average, total, a bar per star level — tap a bar to filter) and the reviews
 * themselves with sorting and "Load more". Used in the customer's menu pop-up (`restaurantId`)
 * and in the staff panels (`token` → ?manage=1, which also shows hidden reviews).
 */
export default function ReviewsList({ restaurantId, token, showRestaurant = false, renderActions, emptyText, refreshKey = 0 }: {
  restaurantId?: number;
  token?: string;
  showRestaurant?: boolean;
  /** Staff controls for one review; `replace` swaps in the updated review returned by the server. */
  renderActions?: (review: Review, replace: (updated: Review) => void) => Partial<React.ComponentProps<typeof ReviewCard>>;
  emptyText: string;
  refreshKey?: number;
}) {
  const [sort, setSort] = useState("newest");
  const [stars, setStars] = useState<string | null>(null);
  const [data, setData] = useState<ReviewPage | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const shownBars = useRef(false);

  async function load(page: number) {
    const params = new URLSearchParams({ sort, page: String(page) });
    if (token) params.set("manage", "1");
    else params.set("restaurant", String(restaurantId));
    if (stars) params.set("stars", stars);
    setLoading(true);
    try {
      const next = await api<ReviewPage>(`/reviews/?${params}`, token);
      setFailed(false);
      setData(next);
      setReviews(old => (page === 1 ? next.results : [...old, ...next.results]));
      // New cards fade in one after another.
      requestAnimationFrame(() => {
        const cards = rootRef.current?.querySelectorAll(`.review-card-wrap[data-page="${page}"]`);
        if (cards) staggerIn(cards, { step: 60, distance: 10 });
      });
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(1); }, [sort, stars, restaurantId, token, refreshKey]);

  // The star bars grow from the left the first time the summary appears.
  useEffect(() => {
    if (!data || shownBars.current || reduceMotion()) return;
    shownBars.current = true;
    const bars = rootRef.current?.querySelectorAll(".review-bar-fill");
    if (bars?.length) animate(bars, { scaleX: [0, 1], duration: 700, delay: stagger(70), ease: "outCubic" });
  }, [data]);

  if (!data) return <div ref={rootRef}><p className="sub">{failed ? "Couldn't load reviews right now." : "Loading reviews…"}</p></div>;
  const { summary } = data;

  return (
    <div className="reviews" ref={rootRef}>
      {summary.count === 0 ? (
        <p className="sub">{emptyText}</p>
      ) : (
        <div className="review-summary">
          <div className="review-average">
            <b>{summary.average?.toFixed(1)}</b>
            <Stars value={summary.average || 0} size={18} />
            <small className="sub">{summary.count} review{summary.count === 1 ? "" : "s"}</small>
          </div>
          <div className="review-bars">
            {Object.entries(summary.distribution).sort(([a], [b]) => Number(b) - Number(a)).map(([star, n]) => (
              <button
                key={star}
                type="button"
                className={`review-bar-row ${stars === star ? "active" : ""}`}
                onClick={() => setStars(stars === star ? null : star)}
                aria-pressed={stars === star}
                aria-label={`${star} stars: ${n} review${n === 1 ? "" : "s"}${stars === star ? " (showing only these — tap to show all)" : " — tap to show only these"}`}
              >
                <span>{star} ★</span>
                <span className="review-bar"><span className="review-bar-fill" style={{ width: `${summary.count ? (n / summary.count) * 100 : 0}%` }} /></span>
                <span>{n}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {summary.count > 0 && (
        <div className="review-tools">
          <label>
            Sort{" "}
            <select value={sort} onChange={e => setSort(e.target.value)}>
              {SORTS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          {stars && <button type="button" className="link-btn" onClick={() => setStars(null)}>Showing {stars}★ only — show all</button>}
        </div>
      )}

      {summary.count > 0 && reviews.length === 0 && !loading && <p className="sub">No reviews match this filter yet.</p>}
      {reviews.map(r => {
        const replace = (updated: Review) => setReviews(old => old.map(x => (x.id === updated.id ? { ...x, ...updated } : x)));
        return (
          <div key={r.id} className="review-card-wrap" data-page={Math.floor(reviews.indexOf(r) / 5) + 1}>
            <ReviewCard review={r} showRestaurant={showRestaurant} {...(renderActions ? renderActions(r, replace) : {})} />
          </div>
        );
      })}
      {data.has_more && (
        <button type="button" className="full" onClick={() => load(data.page + 1)} disabled={loading}>{loading ? "Loading…" : "Load more reviews"}</button>
      )}
    </div>
  );
}
