import { useEffect, useRef } from "react";
import { animate } from "animejs";
import { reduceMotion } from "../lib/utils";

/**
 * Shows a number that counts up (or down) to its new value whenever it changes,
 * e.g. the cart total going from PKR 1,499 to PKR 2,198. `from` sets where the very
 * first count starts (leave it out to show the first value straight away).
 */
export default function AnimatedNumber({ value, format, from, duration = 600 }: {
  value: number;
  format: (n: number) => string;
  from?: number;
  duration?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const shown = useRef(from ?? value); // the number currently on screen

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduceMotion() || shown.current === value) {
      shown.current = value;
      el.textContent = format(value);
      return;
    }
    const counter = { n: shown.current };
    const a = animate(counter, {
      n: value,
      duration,
      ease: "outCubic",
      onUpdate: () => {
        shown.current = counter.n;
        el.textContent = format(Math.round(counter.n));
      },
      onComplete: () => { el.textContent = format(value); },
    });
    return () => { a.pause(); };
  }, [value]);

  // React renders the starting text once; after that anime.js updates the text directly.
  return <span ref={ref}>{format(shown.current)}</span>;
}
