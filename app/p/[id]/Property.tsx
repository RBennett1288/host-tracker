"use client";

import { useState } from "react";
import type { nextBinNight } from "@/lib/bins";
import type { Home, Laundry, Person } from "@/lib/board";
import { TABS, type Tab } from "@/lib/tabs";
import type { CheckItem } from "@/app/jobs/types";
import Bookings from "./Bookings";
import Cleaning from "./Cleaning";
import House from "./House";
import Money from "./Money";
import Today from "./Today";

export type ListItem = { id: string; kind: "reminder" | "buy" | "wish"; body: string; done_at: string | null; created_at: string };
export type Code = { id: string; label: string; code: string; note: string };
export type Props = {
  home: Home;
  today: string;
  minutes: number;
  cleaners: Person[];
  bin: ReturnType<typeof nextBinNight>;
  laundry: { rows: Laundry[]; name: string; bagCost: number | null } | null;
  mortgage: { amount: number; day: number } | null;
  warningDays: number;
  lists: ListItem[];
  codes: Code[];
  items: CheckItem[];
  ticks: { clean_id: string; item_id: string }[];
};
export type TabProps = Props & { go: (tab: Tab, openBooking?: string) => void };

const ICONS: Record<Tab, React.ReactNode> = {
  today: <path d="M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  bookings: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /></>,
  clean: <><path d="M9 11l3 3 8-8" /><path d="M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9" /></>,
  money: <><rect x="2" y="6" width="20" height="13" rx="2" /><circle cx="12" cy="12.5" r="2.5" /></>,
  house: <><path d="M21 8 12 3 3 8v8l9 5 9-5z" /><path d="M3 8l9 5 9-5M12 13v8" /></>,
};

export default function Property({ startTab, startOpen, ...props }: Props & { startTab: Tab; startOpen: string }) {
  const [tab, setTab] = useState<Tab>(startTab);
  const [opened, setOpened] = useState(startOpen);
  const { home } = props;

  function go(to: Tab, booking = "") {
    setTab(to);
    setOpened(booking);
    // Keeps the tab when the page is refreshed or reopened.
    window.history.replaceState(null, "", `?tab=${to}`);
    if (!booking) window.scrollTo(0, 0);
  }

  const airbnb = home.links[0];
  const all = { ...props, go };
  const panel = (key: Tab, body: React.ReactNode) => <div className={`tab${tab === key ? " on" : ""}`}>{body}</div>;
  return (
    <>
      <div className="hero" style={home.photo ? { backgroundImage: `url(${home.photo})` } : { background: "#6b807c" }}>
        <div className="hero-t">
          {home.town && <p className="eyebrow">{home.town}</p>}
          <h1>{home.name}</h1>
          {home.facts && <p className="hero-sub">{home.facts}</p>}
          {airbnb && <a className="hero-link" href={airbnb.url} target="_blank" rel="noopener noreferrer">View on {airbnb.label === "Booking" ? "your site" : airbnb.label} ›</a>}
        </div>
      </div>
      <nav className="tabbar" aria-label="Sections">
        {TABS.map((t) => (
          <button key={t.key} type="button" className={tab === t.key ? "on" : ""} aria-current={tab === t.key ? "page" : undefined} onClick={() => go(t.key)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[t.key]}</svg>
            {t.label}
          </button>
        ))}
      </nav>
      {panel("today", <Today {...all} />)}
      {panel("bookings", <Bookings {...all} opened={opened} />)}
      {panel("clean", <Cleaning {...all} />)}
      {panel("money", <Money {...all} />)}
      {panel("house", <House {...all} />)}
    </>
  );
}
