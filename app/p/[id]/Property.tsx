"use client";

import { useRouter } from "next/navigation";
import type { nextBinNight } from "@/lib/bins";
import type { Home, Laundry, Person } from "@/lib/board";
import type { Tab } from "@/lib/tabs";
import type { MoneyProps } from "@/app/money/View";
import type { CheckItem } from "@/app/jobs/types";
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

/** One home's page, or just its cleaning or money. Bookings have their own page in the main menu. */
export default function Property({ show, single, ...props }: Props & { show: "home" | "clean" | "money"; single: boolean }) {
  const router = useRouter(), page = `/p/${props.home.id}`;
  function go(to: Tab, booking = "") {
    if (to === "bookings") router.push(`/bookings?home=${props.home.id}${booking && `&open=${booking}`}`);
    else if (to === "clean") router.push(`${page}?tab=clean`);
    else if (to === "money") router.push(single ? "/money" : `${page}?tab=money`);
    else if (to === "house" && show === "home") document.getElementById("house")?.scrollIntoView({ behavior: "smooth" });
    else router.push(to === "house" ? `${page}#house` : page);
  }
  const all = { ...props, go };
  if (show === "clean") return <div className="set-w"><Cleaning {...all} /></div>;
  if (show === "money") return <Money {...all} />;
  return (
    <div className="cols">
      <div><Today {...all} /></div>
      <div id="house"><House {...all} /></div>
    </div>
  );
}
