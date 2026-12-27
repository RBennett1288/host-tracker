import type { BinKind } from "@/lib/bins";

// What the database hands a cleaner (0005_cleaners.sql). No names, prices or notes.
export type Job = {
  id: string; property: string; town: string; date: string;
  checkin: string; checkout: string; hours: number;
  guests: number | null; dog: boolean;
  same: boolean; next_guests: number | null; next_dog: boolean;
  mine: boolean; done: boolean; free: boolean | null; host: string;
};
export type Invite = { id: string; name: string; host: string; properties: string[] };
export type CleanerHome = { names: string[]; invites: Invite[]; jobs: Job[] };
export type JobSheet = Job & {
  entry: string | null;
  bins: { day: number | null; weekly: BinKind[] | null; alt: BinKind[] | null; altFirst: BinKind | "" | null; altDate: string };
  items: CheckItem[];
  ticks: string[];
};
export type CheckItem = { id: string; kind: "quick" | "deep"; section: string; body: string };
