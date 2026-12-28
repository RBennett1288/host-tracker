import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Books, InvoiceMoney, Item, JobMoney, LaundryMoney, Payment } from "./money";

type Page = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;
/** The database hands over 1,000 rows at a time, and a total missing some would be wrong. */
async function every(page: (from: number, to: number) => Page): Promise<Record<string, unknown>[]> {
  const all: Record<string, unknown>[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error("Could not load money: " + error.message);
    all.push(...(data as Record<string, unknown>[]));
    if (data!.length < 1000) return all;
  }
}
const num = (row: Record<string, unknown>, ...keys: string[]) => ({ ...row, ...Object.fromEntries(keys.map((k) => [k, row[k] == null ? null : Number(row[k])])) });

export async function loadPayments(supabase: SupabaseClient, ws: string): Promise<Payment[]> {
  const rows = await every((a, b) => supabase.from("mortgage_payments").select("id, property_id, month, amount, owed, paid_on").eq("workspace_id", ws).order("id").range(a, b));
  return rows.map((x) => num(x, "amount", "owed")) as unknown as Payment[];
}

/** Everything about money except the guest payouts, for one home or all of them. */
export async function loadBooks(supabase: SupabaseClient, ws: string, home?: string): Promise<Books> {
  const get = (table: string, columns: string) => every((a, b) => {
    const q = supabase.from(table).select(columns).eq("workspace_id", ws);
    return (home ? q.eq("property_id", home) : q).order("id").range(a, b);
  });
  const [items, payments, jobs, laundry, invoices] = await Promise.all([
    get("money_items", "id, property_id, clean_id, kind, what, category, amount, tax, on_date, receipt_path"),
    loadPayments(supabase, ws),
    get("extra_jobs", "id, property_id, title, done_on, cost, claim, claim_got, claim_on"),
    get("laundry", "id, property_id, label, bags, sent_on, cost"),
    every((a, b) => supabase.from("cleaner_invoices").select("id, amount, clean_ids, paid_on, returned_at").eq("workspace_id", ws).order("id").range(a, b)),
  ]);
  return {
    items: items.map((x) => num(x, "amount", "tax")) as unknown as Item[],
    payments: payments.filter((p) => !home || p.property_id === home),
    jobs: jobs.map((x) => num(x, "cost", "claim_got")) as unknown as JobMoney[],
    laundry: laundry.map((x) => num(x, "cost")) as unknown as LaundryMoney[],
    invoices: invoices.map((x) => num(x, "amount")) as unknown as InvoiceMoney[],
  };
}
