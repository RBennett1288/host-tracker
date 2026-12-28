"use server";

import { revalidatePath } from "next/cache";
import type { Result } from "@/app/actions";
import { isDate } from "@/lib/dates";
import { pushSoon } from "@/lib/push";
import { requireUser } from "@/lib/supabase";

// The database functions check the invoice belongs to a host this person runs.
async function call(fn: string, args: Record<string, unknown>): Promise<Result> {
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc(fn, args);
  if (error) { console.error(fn, "failed", error.code, error.message); return { error: "That didn't save. Check your connection and try again." }; }
  if (!data) return { error: "This invoice has changed. Refresh the page to see the latest." };
  pushSoon();
  revalidatePath("/", "layout");
  return {};
}
export async function payInvoice(invoice: string, paid: string): Promise<Result> {
  return isDate(paid) ? call("pay_invoice", { invoice, paid }) : { error: "Pick the day you paid it." };
}
export async function unpayInvoice(invoice: string): Promise<Result> { return call("unpay_invoice", { invoice }); }
export async function returnInvoice(invoice: string, note: string): Promise<Result> {
  const why = String(note ?? "").trim().slice(0, 500);
  return why ? call("return_invoice", { invoice, note: why }) : { error: "Say what needs fixing." };
}
