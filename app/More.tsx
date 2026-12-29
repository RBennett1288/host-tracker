"use client";

import Link from "next/link";
import { useDropDown } from "./useDropDown";

const PAGES = [
  { key: "house", href: "/house", label: "Lists and keys" },
  { key: "maintenance", href: "/maintenance", label: "Maintenance" },
  { key: "reports", href: "/reports", label: "Reports" },
  { key: "calendars", href: "/calendars", label: "Calendar links" },
  { key: "settings", href: "/settings", label: "Settings" },
] as const;
export type MorePlace = (typeof PAGES)[number]["key"];

/** The drop-down at the end of the main menu. It opens upwards on a phone, where the menu is at the bottom. */
export default function More({ on }: { on?: string }) {
  const { box, close } = useDropDown();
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
