import { useEffect, useRef } from "react";
import { animate } from "animejs";
import { useAnimeScope } from "../lib/motion";

/**
 * The success / error banner. It slides in when it appears; success messages fade away on their
 * own after `autoHideMs`, errors stay until closed (so they can't be missed). The leaving
 * animation is a scope method, so it is cleaned up if the banner is replaced half-way.
 */
export default function Alert({ message, error = false, autoHideMs, onClose }: {
  message: string;
  error?: boolean;
  autoHideMs?: number;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const scope = useAnimeScope(ref, self => {
    const el = ref.current!;
    animate(el, { opacity: [0, 1], translateY: [-14, 0], duration: 420, ease: "outBack(1.5)" });
    self.add("leave", () => new Promise<void>(done => {
      animate(el, { opacity: 0, translateY: -10, duration: 300, ease: "inQuad", onComplete: () => done() });
    }));
  });

  async function close() {
    const leave = scope.current?.methods.leave as (() => Promise<void>) | undefined;
    if (leave) await leave(); // skipped when "reduce motion" is on
    onClose();
  }

  useEffect(() => {
    if (!autoHideMs) return;
    const timer = setTimeout(close, autoHideMs);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div ref={ref} className={`alert ${error ? "error" : ""}`} role={error ? "alert" : "status"}>
      {message}
      <button onClick={close} aria-label="Dismiss">×</button>
    </div>
  );
}
