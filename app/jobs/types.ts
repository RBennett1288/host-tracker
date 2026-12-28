import type { BinKind } from "@/lib/bins";
import type { Form, Question } from "@/lib/report";
import type { Room } from "@/lib/rooms";

// What the database hands a cleaner (0005_cleaners.sql). No names, prices or notes.
export type Job = {
  id: string; property: string; town: string; date: string;
  checkin: string; checkout: string; hours: number;
  guests: number | null; dog: boolean;
  same: boolean; next_guests: number | null; next_dog: boolean;
  mine: boolean; confirmed: boolean; closed: boolean; free: boolean | null; host: string;
  today: string; zone: string; // where the property is
};
export type Invite = { id: string; name: string; host: string; properties: string[] };
export type CleanerHome = { names: string[]; invites: Invite[]; jobs: Job[] };
export type JobSheet = Job & {
  entry: string | null;
  can_close: boolean;
  folder: string; // where this clean's photos go
  stock: string[]; // names on the restock list
  bins: { day: number | null; weekly: BinKind[] | null; alt: BinKind[] | null; altFirst: BinKind | "" | null; altDate: string };
  notes: string; // the host's instructions for every clean
  rooms: Room[];
  form: Form | null; // which parts the host wants, or null for all of them
  questions: Question[];
  items: CheckItem[];
  ticks: string[];
};
export type CheckItem = { id: string; kind: "quick" | "deep"; section: string; body: string };
