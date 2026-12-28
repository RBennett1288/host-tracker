import { Suspense } from "react";
import Link from "next/link";
import { SHOW_MESSAGES } from "@/lib/features";
import type { Region } from "@/lib/region";
import More, { type MorePlace } from "./More";
import RegionProvider from "./Region";
import ViewAs from "./ViewAs";

const MENU = [
  { key: "today", href: "/", label: "Today", icon: <path d="M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" /> },
  { key: "bookings", href: "/bookings", label: "Bookings", icon: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></> },
  { key: "cleaning", href: "/cleaning", label: "Cleaning", icon: <><path d="M9 11l3 3 8-8" /><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9" /></> },
  { key: "messages", href: "/messages", label: "Messages", icon: <path d="M21 12a8 8 0 0 1-8 8H4l2-3.5A8 8 0 1 1 21 12z" /> },
  { key: "guides", href: "/guides", label: "Guest guide", icon: <path d="M12 6.5C10 5 7 4.5 3 5v14c4-.5 7 0 9 1.5 2-1.5 5-2 9-1.5V5c-4-.5-7 0-9 1.5zM12 6.5v14" /> },
  { key: "money", href: "/money", label: "Money", icon: <><rect x="2" y="6" width="20" height="13" rx="2" /><circle cx="12" cy="12.5" r="2.5" /></> },
] as const;
export type Place = (typeof MENU)[number]["key"] | MorePlace;

/** The frame round every host page: menu along the top on a computer, along the bottom on a phone. */
export default function Shell({ on, region, hero, title, sub, children }: {
  on?: Place; region: Region; hero?: React.ReactNode; title?: string; sub?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <RegionProvider value={region}>
      <header className={`top${hero ? " over" : ""}`}>
        <div>
          <Link href="/" className="brand">Host Tracker</Link>
          <nav className="menu" aria-label="Main">
            {MENU.filter((m) => SHOW_MESSAGES || m.key !== "messages").map((m) => (
              <Link key={m.key} href={m.href} className={on === m.key ? "on" : ""} aria-current={on === m.key ? "page" : undefined}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{m.icon}</svg>
                {m.label}
              </Link>
            ))}
            <More on={on} />
          </nav>
          <Suspense><ViewAs /></Suspense>
        </div>
      </header>
      {hero}
      <main className="wrap page">
        {title && <div className="page-h"><h1>{title}</h1>{sub && <p>{sub}</p>}</div>}
        {children}
      </main>
    </RegionProvider>
  );
}
