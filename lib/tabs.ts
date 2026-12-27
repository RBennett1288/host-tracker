export const TABS = [
  { key: "today", label: "Overview" },
  { key: "bookings", label: "Bookings" },
  { key: "clean", label: "Cleaning" },
  { key: "money", label: "Money" },
  { key: "house", label: "House" },
] as const;
export type Tab = (typeof TABS)[number]["key"];
