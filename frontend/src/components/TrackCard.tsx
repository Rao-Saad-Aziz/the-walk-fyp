import { useEffect, useRef } from "react";
import { animate, stagger } from "animejs";
import { FINISHED, isUnpaid, STATUS_LABEL, TRACK_STEPS } from "../lib/constants";
import type { Order } from "../lib/types";
import { pkr, reduceMotion } from "../lib/utils";
import ReviewPrompt from "./ReviewPrompt";

/** One of the customer's orders, with an animated 5-step progress bar. */
export default function TrackCard({ order: o, index, onReviewed }: { order: Order; index: number; onReviewed: (stars: number) => void }) {
  const cardRef = useRef<HTMLDivElement>(null);
  const fillRef = useRef<HTMLDivElement>(null);
  const ringRef = useRef<HTMLSpanElement>(null);
  const prevStatus = useRef<string | null>(null);

  const stepIndex = TRACK_STEPS.findIndex(([, statuses]) => statuses.includes(o.status));
  const fillPct = stepIndex <= 0 ? 0 : (stepIndex / (TRACK_STEPS.length - 1)) * 100;
  const finished = FINISHED.includes(o.status);
  const enterDelay = index * 90;

  // Entrance: card slides up, then the step dots pop in one after another.
  useEffect(() => {
    const card = cardRef.current;
    if (!card || reduceMotion()) return;
    const slide = animate(card, { opacity: [0, 1], translateY: [18, 0], duration: 650, delay: enterDelay, ease: "outExpo" });
    const dots = card.querySelectorAll(".track-dot");
    const pop = dots.length
      ? animate(dots, { scale: [0, 1], duration: 550, delay: stagger(70, { start: enterDelay + 150 }), ease: "outBack(2)" })
      : null;
    return () => { slide.revert(); pop?.revert(); };
  }, []);

  // Progress: fill the bar to the current step, and celebrate when the status changes.
  useEffect(() => {
    const card = cardRef.current;
    const fill = fillRef.current;
    const isFirst = prevStatus.current === null;
    const changed = !isFirst && prevStatus.current !== o.status;
    prevStatus.current = o.status;
    if (!card) return;
    if (reduceMotion()) {
      if (fill) fill.style.width = `${fillPct}%`;
      return;
    }
    if (fill) {
      animate(fill, {
        width: isFirst ? ["0%", `${fillPct}%`] : `${fillPct}%`,
        duration: isFirst ? 900 : 750,
        delay: isFirst ? enterDelay + 300 : 0,
        ease: "inOutQuart",
      });
    }
    if (!changed) return;
    const currentDot = card.querySelector(".track-step.current .track-dot");
    if (currentDot) animate(currentDot, { scale: [1, 1.5, 1], duration: 900, delay: 350, ease: "outElastic(1,.5)" });
    if (o.status === "READY" || o.status === "SERVED") {
      animate(card, {
        scale: [1, 1.03, 1],
        boxShadow: ["0 0 0 0 rgba(47,168,79,0.55)", "0 0 0 14px rgba(47,168,79,0)"],
        duration: 900,
        ease: "outQuad",
      });
    } else if (o.status === "CANCELLED") {
      animate(card, { translateX: [0, -10, 10, -6, 6, -3, 0], duration: 550, ease: "inOutSine" });
    }
  }, [o.status]);

  // Gentle repeating pulse around the current step while the order is in progress.
  useEffect(() => {
    const ring = ringRef.current;
    if (!ring || reduceMotion()) return;
    const pulse = animate(ring, { scale: [1, 2.3], opacity: [0.45, 0], duration: 1600, loop: true, ease: "outQuad" });
    return () => { pulse.revert(); };
  }, [stepIndex, finished]);

  return (
    <div ref={cardRef} className={`track-card status-card-${o.status.toLowerCase()} ${finished ? "finished" : ""} ${finished && !isUnpaid(o) ? "clearable" : ""}`}>
      <div className="track-head">
        <b>{o.restaurant_name} · Order #{o.id}</b>
        <span>
          {o.paid && <span className="paid-pill">Paid</span>}
          <span className={`status-pill status-${o.status.toLowerCase()}`}>{STATUS_LABEL[o.status] || o.status}</span>
        </span>
      </div>
      <p className="sub">
        {o.items.map(i => `${i.quantity} × ${i.menu_item_name || "item"}${i.note ? ` (${i.note})` : ""}`).join(", ")} · {pkr(o.total)}
      </p>
      {o.note && <p className="sub">📝 {o.note}</p>}

      {o.status === "CANCELLED" ? (
        <p className="track-cancelled">This order was cancelled by the restaurant. Please ask a waiter if you have questions.</p>
      ) : (
        <div className="track-progress">
          <div className="track-rail"><div ref={fillRef} className="track-fill" /></div>
          <ol className="track-steps">
            {TRACK_STEPS.map(([label], i) => {
              const state = i < stepIndex || (i === stepIndex && o.status === "SERVED") ? "done" : i === stepIndex ? "current" : "";
              return (
                <li key={label} className={`track-step ${state}`}>
                  <span className="track-dot">
                    {state === "current" && <span ref={ringRef} className="track-ring" />}
                    <span className="track-dot-label">{state === "done" ? "✓" : i + 1}</span>
                  </span>
                  <span className="track-label">{label}</span>
                </li>
              );
            })}
          </ol>
        </div>
      )}
      {o.status === "WAITER" && <small className="sub">A waiter is on the way to your table.</small>}
      {o.status === "SERVED" && o.tracking_code && <ReviewPrompt order={o} onReviewed={onReviewed} />}
    </div>
  );
}
