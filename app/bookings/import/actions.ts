"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/app/actions";
import { daysBetween, isDate, todayIn } from "@/lib/dates";
import { loadKnown } from "@/lib/pastData";
import { planImport, type Row } from "@/lib/pastStays";
import { PLATFORMS } from "@/lib/setup";
import { myWorkspaces } from "@/lib/workspace";

const FAILED = "That didn't save. Check your connection and try again.";
const MOVED = "You've since switched to another host's homes. Refresh this page first.";
const text = (x: unknown, max: number) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Saves the stays the host has checked. They're compared with what's saved again here, so sending them twice adds nothing. */
export async function importStays(sent: Row[], from: string, on: string): Promise<Result & { added?: number; filled?: number }> {
  const { supabase, workspace: w } = await myWorkspaces();
  if (!w || on !== w.id) return { error: MOVED };
  if (!Array.isArray(sent) || !sent.length || sent.length > 2000 || !isDate(from)) return { error: FAILED };
  const today = todayIn(w.time_zone), { data: homes, error } = await supabase.from("properties").select("id").eq("workspace_id", w.id);
  if (error) { console.error("importStays failed", error.code, error.message); return { error: FAILED }; }
  const mine = new Set(homes.map((h) => h.id));
  const rows: Row[] = [];
  for (const r of sent) {
    const good = r && mine.has(r.home) && isDate(r.checkin) && isDate(r.checkout) && r.checkout > r.checkin && daysBetween(r.checkin, r.checkout) <= 400
      && (r.source === "manual" || PLATFORMS.some((p) => p.key === r.source))
      && (r.payout === null || (typeof r.payout === "number" && r.payout >= 0 && r.payout <= 9999999))
      && (r.guests === null || (Number.isInteger(r.guests) && r.guests >= 1 && r.guests <= 99))
      && (r.paidOn === null || (isDate(r.paidOn) && r.paidOn >= "2000-01-01"));
    if (!good) return { error: FAILED };
    rows.push({ home: r.home, checkin: r.checkin, checkout: r.checkout, source: r.source, payout: r.payout, guests: r.guests, paidOn: r.paidOn, ref: text(r.ref, 40), name: text(r.name, 120) });
  }
  const plan = planImport(rows, await loadKnown(supabase, w.id), { from, today, assumePaid: false });
  const at = new Date().toISOString();
  if (plan.add.length) {
    const made = await supabase.from("bookings").insert(plan.add.map((r) => ({
      workspace_id: w.id, property_id: r.home, source: r.source, ref: r.ref, guest_name: r.name, checkin: r.checkin, checkout: r.checkout,
      guests: r.guests, payout: r.payout, paid_on: r.paidOn, acked_at: at, imported_at: at,
    }))).select("id");
    if (made.error) { console.error("importStays failed", made.error.code, made.error.message); return { error: FAILED }; }
  }
  let filled = 0;
  for (let i = 0; i < plan.fill.length; i += 10) {
    const done = await Promise.all(plan.fill.slice(i, i + 10).map((f) => supabase.from("bookings").update(f.set).eq("id", f.id).eq("workspace_id", w.id).select("id")));
    filled += done.filter((d) => d.data?.length).length;
    const bad = done.find((d) => d.error);
    if (bad) console.error("importStays fill failed", bad.error!.code, bad.error!.message);
  }
  revalidatePath("/", "layout");
  if (filled < plan.fill.length) return { error: `${plan.add.length ? "The new stays are saved, but some" : "Some"} missing details weren't filled in. Upload the file again to finish.` };
  return { added: plan.add.length, filled };
}

/** Takes out the stays one upload added. Details it filled in on other stays are kept. */
export async function undoImport(at: string, on: string): Promise<Result> {
  const { supabase, workspace: w } = await myWorkspaces();
  if (!w || on !== w.id) return { error: MOVED };
  if (typeof at !== "string" || Number.isNaN(Date.parse(at))) return { error: FAILED };
  const { error } = await supabase.from("bookings").delete().eq("workspace_id", w.id).eq("imported_at", at).select("id");
  if (error) { console.error("undoImport failed", error.code, error.message); return { error: FAILED }; }
  revalidatePath("/", "layout");
  return {};
}
