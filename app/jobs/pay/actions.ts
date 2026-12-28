"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { Result } from "@/app/actions";
import { readDetails, readInvoice, type Details, type InvoiceForm, type PayHost } from "@/lib/pay";
import { pushSoon } from "@/lib/push";
import { requireUser } from "@/lib/supabase";

// Everything a cleaner can do about their pay. The database functions check it's really theirs.

const FAILED = "That didn't save. Check your connection and try again.";
const GONE = "Something has changed. Refresh this page and try again.";
const bad = (what: string, e: { code?: string; message: string }): Result => { console.error(what, "failed", e.code, e.message); return { error: FAILED }; };

async function mine(cleaner: string) {
  const { supabase } = await requireUser(), { data } = await supabase.rpc("cleaner_pay");
  return { supabase, host: (data as PayHost[] | null)?.find((h) => h.id === cleaner) };
}

export async function saveDetails(cleaner: string, f: Details): Promise<Result> {
  const { supabase, host } = await mine(cleaner);
  if (!host) return { error: GONE };
  const details = readDetails(f, host.country);
  if (typeof details === "string") return { error: details };
  const { data, error } = await supabase.rpc("save_pay_details", { cleaner, details });
  if (error) return bad("saveDetails", error);
  if (!data) return { error: GONE };
  pushSoon();
  revalidatePath("/", "layout");
  return {};
}

export async function sendInvoice(cleaner: string, f: InvoiceForm, form: FormData | null): Promise<Result> {
  const { supabase, host } = await mine(cleaner);
  if (!host) return { error: GONE };
  const file = form?.get("file") ?? null;
  const inv = readInvoice(f, host.today, !!file);
  if (typeof inv === "string") return { error: inv };
  let path: string | null = null;
  if (file !== null) {
    const kind = file instanceof File ? { "image/jpeg": "jpg", "application/pdf": "pdf" }[file.type] : undefined;
    if (!(file instanceof File) || !kind) return { error: "The invoice has to be a photo or a PDF." };
    if (kind === "pdf" && Buffer.from(await file.slice(0, 5).arrayBuffer()).toString("latin1") !== "%PDF-") return { error: "That PDF couldn't be read. Try a photo of it." };
    path = `${host.folder}/${randomUUID()}.${kind}`;
    const up = await supabase.storage.from("invoices").upload(path, file, { contentType: file.type });
    if (up.error) { console.error("sendInvoice upload failed", up.error.message); return { error: "The invoice didn't upload. Please try again." }; }
  }
  const { data, error } = await supabase.rpc("send_invoice", { cleaner, number: inv.number, amount: inv.amount, on_date: inv.on_date, note: inv.note, file: path, cleans: inv.cleans });
  if (error) return bad("sendInvoice", error);
  if (!data) return { error: "One of those cleans has changed. Refresh this page and try again." };
  pushSoon();
  revalidatePath("/", "layout");
  return {};
}

export async function withdrawInvoice(id: string): Promise<Result> {
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("withdraw_invoice", { invoice: id });
  if (error) return bad("withdrawInvoice", error);
  revalidatePath("/", "layout");
  return data ? {} : { error: "Your host has already marked it as paid. Refresh this page." };
}
