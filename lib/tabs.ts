export const TABS = [
  { key: "today", label: "Today" },
  { key: "bookings", label: "Bookings" },
  { key: "clean", label: "Cleaning" },
  { key: "money", label: "Money" },
  { key: "house", label: "Property" },
] as const;
export type Tab = (typeof TABS)[number]["key"];
