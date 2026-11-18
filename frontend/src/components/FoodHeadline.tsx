import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { animate, stagger, utils } from "animejs";
import type { QuickFilter } from "../lib/types";
import { reduceMotion } from "../lib/utils";
import { useAnimeScope } from "../lib/motion";

const SHOW_MS = 2600; // how long each word stays

/**
 * The last word of "Your table. Your choice." cycles through foods (burger 🍔, shawarma 🌯 …).
 * The old word lifts away, the new one drops in letter by letter and its emoji bounces.
 * Tapping a food word shows those dishes. `running` pauses it while the page is hidden.
 * Each letter is rendered by React (one <span> per letter), so anime.js only moves them.
 */
export function FoodWord({ running, chips, onPick }: { running: boolean; chips: QuickFilter[]; onPick: (key: number) => void }) {
  // "choice." first, then each food chip in turn (the same chips the admin set up for the search bar).
  const WORDS = [{ key: null as number | null, text: "choice.", emoji: "" },
    ...chips.map(f => ({ key: f.id as number | null, text: `${f.label.toLowerCase()}.`, emoji: f.emoji }))];
  const count = WORDS.length;
  const [step, setStep] = useState(0);
  const index = step % count; // stays valid if the admin removes a chip
  const ref = useRef<HTMLButtonElement>(null);
  const first = useRef(true);
  const word = WORDS[index];

  // Every SHOW_MS: animate the current letters out, then switch to the next word.
  useEffect(() => {
    if (!running || reduceMotion()) return;
    let leaving: ReturnType<typeof animate> | null = null;
    const timer = setInterval(() => {
      if (document.hidden || !ref.current) return; // don't animate in a background tab
      leaving = animate(ref.current.querySelectorAll(".fw-current > *"), {
        opacity: 0,
        translateY: "-0.45em",
        duration: 220,
        delay: stagger(12),
        ease: "inQuad",
        onComplete: () => setStep(i => (i + 1) % count),
      });
    }, SHOW_MS);
    return () => { clearInterval(timer); leaving?.pause(); };
  }, [running, count]);

  // New word: letters drop in one after another, then the emoji pops.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || reduceMotion()) return;
    const delay = first.current ? 450 : 0; // on page load, wait for "Your table. Your" to arrive first
    first.current = false;
    const letters = animate(el.querySelectorAll(".fw-char"), {
      opacity: [0, 1],
      translateY: ["0.6em", "0em"],
      duration: 420,
      delay: stagger(35, { start: delay }),
      ease: "outBack(2)",
    });
    const emoji = el.querySelector(".fw-current .fw-emoji");
    const pop = emoji ? animate(emoji, { opacity: [0, 1], scale: [0, 1.35, 1], rotate: [-35, 10, 0], duration: 650, delay: delay + 200, ease: "outBack(2)" }) : null;
    return () => { letters.revert(); pop?.revert(); };
  }, [index]);

  const food = chips.find(f => f.id === word.key);
  return (
    <button
      ref={ref}
      type="button"
      className={`food-word ${word.key ? "is-food" : ""}`}
      onClick={() => word.key !== null && onPick(word.key)}
      aria-label={food ? `Show ${food.label.toLowerCase()}` : "choice"}
      tabIndex={word.key !== null ? 0 : -1}
    >
      {/* Every word, invisible, in the same spot: the button is always as wide as the widest word,
          so the headline never changes size (and the page below never jumps) as words change. */}
      {WORDS.map(w => (
        <span key={w.text} className="fw-sizer" aria-hidden="true">{w.text}{w.emoji && <span className="fw-emoji">{w.emoji}</span>}</span>
      ))}
      <span className="fw-current">
        {[...word.text].map((char, i) => <span key={`${index}-${i}`} className="fw-char" aria-hidden="true">{char}</span>)}
        {word.emoji && <span key={`e${index}`} className="fw-emoji" aria-hidden="true">{word.emoji}</span>}
      </span>
    </button>
  );
}

/** A few food emojis drifting gently behind the headline (decoration only). */
export function FoodFloaters({ running }: { running: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useAnimeScope(ref, () => {
    if (!running) return;
    animate(".floater", {
      translateY: () => [0, utils.random(-18, -8)],
      rotate: () => [utils.random(-10, -4), utils.random(4, 10)],
      duration: () => utils.random(2400, 4200),
      delay: stagger(250),
      loop: true,
      alternate: true,
      ease: "inOutSine",
    });
  }, [running]);
  return (
    <div className="floaters" ref={ref} aria-hidden="true">
      {["🍔", "🌯", "🍟", "🍕", "🥤", "🍗"].map(e => <span key={e} className="floater">{e}</span>)}
    </div>
  );
}
