"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

const PAGES = [
  { key: "maintenance", href: "/maintenance", label: "Maintenance" },
  { key: "guides", href: "/guides", label: "Guest guide" },
  { key: "reports", href: "/reports", label: "Reports" },
  { key: "calendars", href: "/calendars", label: "Calendar links" },
  { key: "settings", href: "/settings", label: "Settings" },
] as const;
export type MorePlace = (typeof PAGES)[number]["key"];

/** The drop-down at the end of the main menu. It opens upwards on a phone, where the menu is at the bottom. */
export default function More({ on }: { on?: string }) {
  const box = useRef<HTMLDetailsElement>(null);
  const path = usePathname();
  const close = () => { if (box.current) box.current.open = false; };
  useEffect(close, [path]);
  useEffect(() => {
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !box.current?.open) return;
      close();
      box.current.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("focusin", away); document.removeEventListener("keydown", key); };
  }, []);
  return (
    <details className="more" ref={box}>
      <summary className={PAGES.some((p) => p.key === on) ? "on" : ""}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
        More
        <i aria-hidden="true" />
      </summary>
      <div>
        {PAGES.map((p) => <Link key={p.key} href={p.href} onClick={close} className={on === p.key ? "on" : ""} aria-current={on === p.key ? "page" : undefined}>{p.label}</Link>)}
      </div>
    </details>
  );
}
