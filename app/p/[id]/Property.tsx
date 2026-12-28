"use client";

import { useState } from "react";
import type { nextBinNight } from "@/lib/bins";
import type { Home, Laundry, Person } from "@/lib/board";
import { TABS, type Tab } from "@/lib/tabs";
import type { MoneyProps } from "@/app/money/View";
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
  money: MoneyProps;
  warningDays: number;
  lists: ListItem[];
  codes: Code[];
  items: CheckItem[];
  ticks: { clean_id: string; item_id: string }[];
};
export type TabProps = Props & { go: (tab: Tab, openBooking?: string) => void };

export default function Property({ startTab, startOpen, ...props }: Props & { startTab: Tab; startOpen: string }) {
  const [tab, setTab] = useState<Tab>(startTab);
  const [opened, setOpened] = useState(startOpen);

  function go(to: Tab, booking = "") {
    setTab(to);
    setOpened(booking);
    // Keeps the tab when the page is refreshed or reopened.
    window.history.replaceState(null, "", `?tab=${to}`);
    if (!booking) window.scrollTo(0, 0);
  }

  const all = { ...props, go };
  const panel = (key: Tab, body: React.ReactNode) => <div className={`tab${tab === key ? " on" : ""}`}>{body}</div>;
  return (
    <>
      <nav className="subtabs" aria-label="Sections">
        {TABS.map((t) => (
          <button key={t.key} type="button" className={tab === t.key ? "on" : ""} aria-current={tab === t.key ? "page" : undefined} onClick={() => go(t.key)}>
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
