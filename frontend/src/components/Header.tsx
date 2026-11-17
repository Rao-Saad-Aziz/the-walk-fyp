import { useEffect, useRef } from "react";
import { animate } from "animejs";
import type { User } from "../lib/types";
import { reduceMotion } from "../lib/utils";

export type View = "customer" | "login" | "admin" | "restaurant";

type Props = {
  view: View;
  user: User | null;
  newOrderCount: number;
  onNavigate: (view: View) => void;
  onLogout: () => void;
};

export default function Header({ view, user, newOrderCount, onNavigate, onLogout }: Props) {
  const panelView: View = user?.role === "admin" ? "admin" : "restaurant";

  // Bounce the red badge whenever the number of new orders goes up.
  const badgeRef = useRef<HTMLSpanElement>(null);
  const prevCount = useRef(0);
  useEffect(() => {
    if (badgeRef.current && newOrderCount > prevCount.current && !reduceMotion()) {
      animate(badgeRef.current, { scale: [1, 1.7, 1], rotate: [0, -12, 12, 0], duration: 700, ease: "outElastic(1,.45)" });
    }
    prevCount.current = newOrderCount;
  }, [newOrderCount]);

  return (
    <header>
      <div>
        <b className="logo">THE WALK</b>
        <span>Food Street Management System</span>
      </div>
      <nav>
        <button className={view === "customer" ? "active" : ""} onClick={() => onNavigate("customer")}>Customer</button>
        {user ? (
          <>
            <button className={view === panelView ? "active" : ""} onClick={() => onNavigate(panelView)}>
              {user.role === "admin" ? "Admin Panel" : "Restaurant Panel"}
              {newOrderCount > 0 && <span ref={badgeRef} className="nav-badge">{newOrderCount}</span>}
            </button>
            <button onClick={onLogout}>Log out</button>
          </>
        ) : (
          <button className={view === "login" ? "active" : ""} onClick={() => onNavigate("login")}>Restaurant / Admin Login</button>
        )}
      </nav>
    </header>
  );
}
