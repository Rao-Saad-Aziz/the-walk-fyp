// Reusable anime.js effects. Every helper does nothing when the OS "reduce motion" setting is on.
import { useLayoutEffect, useRef, type DependencyList, type RefObject } from "react";
import { animate, createScope, onScroll, stagger, utils, type Scope } from "animejs";
import { reduceMotion } from "./utils";

/**
 * React + anime.js: every animation made inside `setup` belongs to one anime.js Scope, so a single
 * scope.revert() stops and cleans them all up when the component goes away (or `deps` change).
 * Selectors inside `setup` only search within `root`. The scope also watches the OS
 * "reduce motion" setting live: when it's on, `setup` isn't run at all.
 * Functions registered with scope.add("name", fn) can be called later via scope.current.methods.name().
 * It uses useLayoutEffect (runs before the browser paints), so an element that animates in is never
 * shown fully for a split second first.
 */
export function useAnimeScope(root: RefObject<HTMLElement | null>, setup: (scope: Scope) => void, deps: DependencyList = []) {
  const scope = useRef<Scope | null>(null);
  useLayoutEffect(() => {
    scope.current = createScope({ root, mediaQueries: { reduce: "(prefers-reduced-motion: reduce)" } })
      .add(self => {
        if (self && !self.matches.reduce) setup(self);
      });
    return () => { scope.current?.revert(); };
  }, deps);
  return scope;
}

/**
 * Hide a group of elements, then fade/rise them in one after another when the group scrolls into
 * view (anime.js onScroll). Groups already on screen start straight away. Plays once.
 */
export function revealOnScroll(group: Element | null, selector: string, { step = 60, distance = 22 } = {}) {
  if (!group || reduceMotion()) return;
  const items = group.querySelectorAll(selector);
  if (!items.length) return;
  utils.set(items, { opacity: 0, translateY: distance });
  animate(items, {
    opacity: 1,
    translateY: 0,
    duration: 550,
    delay: stagger(step, { modifier: (d: number) => Math.min(d, step * 10) }),
    ease: "outCubic",
    // Start when the top of the group is 40px above the bottom of the screen.
    // sync "play": only ever play forward (the default would pause it if you scroll away mid-way).
    autoplay: onScroll({ target: group, enter: "bottom-=40 top", sync: "play", repeat: false }),
  });
}

/** Quick "boing" on an element, e.g. the cart count after adding an item. */
export function bump(el: Element | null | undefined, size = 1.35) {
  if (!el || reduceMotion()) return;
  animate(el, { scale: [1, size, 1], duration: 500, ease: "outBack(3)" });
}

/** Head-shake "no", e.g. the login form after a wrong password. */
export function shake(el: Element | null | undefined) {
  if (!el || reduceMotion()) return;
  animate(el, { translateX: [0, -12, 12, -8, 8, -4, 4, 0], duration: 500, ease: "inOutSine" });
}

/** A full 3D flip, like turning over a card (the parent sets the CSS perspective). */
export function flip(el: Element | null | undefined) {
  if (!el || reduceMotion()) return;
  animate(el, { rotateX: [0, 360], duration: 700, ease: "inOutBack(1.2)" });
}

/** Fade + rise a group of elements in one after another. */
export function staggerIn(targets: NodeListOf<Element> | Element[], { step = 45, max = 12, distance = 14 } = {}) {
  if (reduceMotion() || !targets.length) return;
  animate(targets, {
    opacity: [0, 1],
    translateY: [distance, 0],
    duration: 450,
    // Cap the delay so a long list doesn't take ages to finish appearing.
    delay: stagger(step, { modifier: (d: number) => Math.min(d, step * max) }),
    ease: "outCubic",
  });
}

/**
 * "Fly to cart": a copy of the dish picture floats from where it was tapped into the cart.
 * The copy is a temporary fixed-position element that removes itself at the end.
 */
export function flyToCart(source: Element | null, target: Element | null, landingBump = 1.06) {
  if (!source || !target || reduceMotion()) return;
  const from = source.getBoundingClientRect();
  const to = target.getBoundingClientRect();
  const ghost = source.cloneNode(true) as HTMLElement;
  Object.assign(ghost.style, {
    position: "fixed", left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px`,
    margin: "0", zIndex: "1000", pointerEvents: "none", borderRadius: "12px", overflow: "hidden",
  });
  document.body.appendChild(ghost);
  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  animate(ghost, {
    translateX: [0, dx],
    // Rise a little first, then drop into the cart: a simple arc.
    translateY: [{ to: -40, duration: 220, ease: "outQuad" }, { to: dy, duration: 480, ease: "inQuad" }],
    scale: [1, 0.15],
    opacity: [1, 0.6],
    duration: 700,
    ease: "inOutQuad",
    onComplete: () => {
      ghost.remove();
      bump(target, landingBump);
    },
  });
}

/**
 * FLIP ("First, Last, Invert, Play") for lists that re-order when filtered:
 * 1. recordPositions() before the change, 2. playFlip() after React has re-rendered.
 * Items that stayed glide from their old spot; new items fade in.
 */
export function recordPositions(container: Element | null, selector: string) {
  const positions = new Map<string, DOMRect>();
  container?.querySelectorAll<HTMLElement>(selector).forEach(el => {
    if (el.dataset.flipId) positions.set(el.dataset.flipId, el.getBoundingClientRect());
  });
  return positions;
}

export function playFlip(container: Element | null, selector: string, before: Map<string, DOMRect>) {
  if (!container || reduceMotion()) return;
  const entering: HTMLElement[] = [];
  container.querySelectorAll<HTMLElement>(selector).forEach(el => {
    const old = before.get(el.dataset.flipId || "");
    if (!old) return entering.push(el);
    const now = el.getBoundingClientRect();
    const dx = old.left - now.left;
    const dy = old.top - now.top;
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      animate(el, { translateX: [dx, 0], translateY: [dy, 0], duration: 380, ease: "outCubic" });
    }
  });
  if (entering.length) {
    animate(entering, { opacity: [0, 1], scale: [0.94, 1], duration: 320, delay: stagger(25), ease: "outQuad" });
  }
}
