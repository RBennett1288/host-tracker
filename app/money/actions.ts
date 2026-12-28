"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { Result } from "@/app/actions";
import { todayIn } from "@/lib/dates";
import { readItem, readPayment, type ItemForm } from "@/lib/money";
import { myWorkspaces } from "@/lib/workspace";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (x: unknown): x is string => typeof x === "string" && UUID.test(x);
const FAILED = "That didn't save. Check your connection and try again.";
const MOVED = "You've since switched to another host's homes. Refresh this page first.";
const RECEIPTS = "receipts";

function failed(what: string, error: { code: string; message: string } | null): Result {
  console.error(what, "failed", error?.code, error?.message ?? "no row");
  return { error: FAILED };
}
const saved = (): Result => { revalidatePath("/", "layout"); return {}; };

/** Saves a cost or other income, with its receipt photo if there's a new one. */
export async function saveItem(f: ItemForm, photo: FormData | null, dropPhoto: boolean, on: string): Promise<Result> {
  const { supabase, workspace: w } = await myWorkspaces();
  if (!w || on !== w.id) return { error: MOVED };
  if ((f.id && !isId(f.id)) || (f.home && !isId(f.home)) || (f.clean && !isId(f.clean))) return { error: FAILED };
  const row = readItem(f, todayIn(w.time_zone), w.tax_rate == null ? null : Number(w.tax_rate));
  if (typeof row === "string") return { error: row };

  let old: string | null = null;
  if (f.id) {
    const { data, error } = await supabase.from("money_items").select("receipt_path").eq("id", f.id).eq("workspace_id", w.id);
    if (error || !data[0]) return failed("saveItem", error);
    old = data[0].receipt_path;
  }
  let path = dropPhoto ? null : old;
  const file = photo?.get("photo");
  if (file) {
    if (!(file instanceof File) || file.type !== "image/jpeg") return { error: "That photo couldn't be read. Try another one." };
    path = `${w.id}/${randomUUID()}.jpg`;
    const up = await supabase.storage.from(RECEIPTS).upload(path, file, { contentType: "image/jpeg" });
    if (up.error) {
      console.error("receipt upload failed", up.error.message);
      return { error: "The photo didn't upload, so nothing was saved. Please try again." };
    }
  }

  const all = { ...row, property_id: f.home || null, receipt_path: path };
  const { data, error } = f.id
    ? await supabase.from("money_items").update(all).eq("id", f.id).select("id")
    : await supabase.from("money_items").insert({ ...all, workspace_id: w.id, clean_id: f.clean || null }).select("id");
  const bad = error || !data?.length;
  // Whichever photo is no longer used goes: the new one if this failed, or the one it replaced.
  const unused = bad ? (path !== old ? path : null) : old !== path ? old : null;
  if (unused) await supabase.storage.from(RECEIPTS).remove([unused]);
  if (error?.code === "23505") return { error: "That clean is already marked as paid. Refresh to see it." };
  return bad ? failed("saveItem", error) : saved();
}

export async function deleteItem(id: string): Promise<Result> {
  const { supabase } = await myWorkspaces();
  if (!isId(id)) return { error: FAILED };
  const { data, error } = await supabase.from("money_items").delete().eq("id", id).select("receipt_path");
  if (error || !data.length) return failed("deleteItem", error);
  if (data[0].receipt_path) await supabase.storage.from(RECEIPTS).remove([data[0].receipt_path]);
  return saved();
}

/** A whole or part payment towards one month's mortgage. */
export async function addPayment(home: string, f: { amount: string; date: string; month: string }, on: string): Promise<Result> {
  const { supabase, workspace: w } = await myWorkspaces();
  if (!w || on !== w.id) return { error: MOVED };
  if (!isId(home)) return { error: FAILED };
  const row = readPayment(f, todayIn(w.time_zone));
  if (typeof row === "string") return { error: row };
  const now = await supabase.from("property_private").select("mortgage_amount").eq("property_id", home).eq("workspace_id", w.id);
  const owed = Number(now.data?.[0]?.mortgage_amount ?? 0);
  if (now.error) return failed("addPayment", now.error);
  if (!owed) return { error: "The monthly amount has been taken off this home. Refresh the page." };
  const { data, error } = await supabase.from("mortgage_payments").insert({ ...row, owed, workspace_id: w.id, property_id: home }).select("id");
  return error || !data.length ? failed("addPayment", error) : saved();
}

export async function removePayment(id: string): Promise<Result> {
  const { supabase } = await myWorkspaces();
  if (!isId(id)) return { error: FAILED };
  const { data, error } = await supabase.from("mortgage_payments").delete().eq("id", id).select("id");
  return error || !data.length ? failed("removePayment", error) : saved();
}
