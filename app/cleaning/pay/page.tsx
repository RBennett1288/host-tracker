import type { Metadata } from "next";
import Link from "next/link";
import Shell from "@/app/Shell";
import { loadBoard } from "@/lib/board";
import { niceDate } from "@/lib/dates";
import { plural } from "@/lib/stays";
import Invoice, { DetailsList, type Card, type Pay } from "./Invoice";

export const metadata: Metadata = { title: "Pay cleaners · Host Tracker" };

export default async function Page() {
  const { supabase, workspace: w, region, homes, cleaners, today } = await loadBoard();
  const [inv, det] = await Promise.all([
    supabase.from("cleaner_invoices").select("id, cleaner_id, cleaner_name, number, amount, on_date, note, file_path, clean_ids, paid_on, returned_at, returned_note").eq("workspace_id", w.id).order("created_at", { ascending: false }).limit(300),
    supabase.from("cleaner_details").select("cleaner_id, pay_name, tax_id, phone, account_name, bank_code, account_number, bank_changed_at").eq("workspace_id", w.id),
  ]);
  for (const x of [inv, det]) if (x.error) throw new Error("Could not load invoices: " + x.error.message);
  const details = new Map((det.data as Pay[]).map((d) => [d.cleaner_id, d]));
  const ids = [...new Set(inv.data!.filter((i) => !i.paid_on).flatMap((i) => i.clean_ids as string[]))].slice(0, 300);
  const done = ids.length ? await supabase.from("cleans").select("id, property_id, clean_date").in("id", ids) : { data: [], error: null };
  if (done.error) throw new Error("Could not load cleans: " + done.error.message);
  const clean = new Map(done.data!.map((c) => [c.id as string, `${niceDate(c.clean_date)}${homes.length > 1 ? `, ${homes.find((h) => h.id === c.property_id)?.name ?? "a hidden home"}` : ""}`]));
  const cards = inv.data!.map((i): Card => ({ ...(i as unknown as Card), amount: Number(i.amount), cleans: (i.clean_ids as string[]).map((c) => clean.get(c)).filter((x): x is string => !!x), count: (i.clean_ids as string[]).length }));
  const waiting = cards.filter((c) => !c.paid_on && !c.returned_at), back = cards.filter((c) => !c.paid_on && c.returned_at), paid = cards.filter((c) => c.paid_on);
  const show = (c: Card) => <Invoice key={c.id} i={c} pay={details.get(c.cleaner_id ?? "") ?? null} today={today} />;

  return (
    <Shell on="cleaning" region={region} title="Pay cleaners" sub={waiting.length ? `${plural(waiting.length, "invoice")} to pay` : "Nothing waiting to be paid"}>
      <p><Link href="/cleaning" className="ap-link">Back to Cleaning</Link></p>
      <div className="cols">
        <div>
          <h2>To pay</h2>
          {waiting.map(show)}
          {!waiting.length && <div className="card"><p className="muted" style={{ margin: 0 }}>When a cleaner sends an invoice from their Pay page, it shows up here.</p></div>}
          <p className="muted">Paying happens in your own bank. Marking an invoice as paid adds it to your costs in <Link href="/money" className="ap-link">Money</Link> and tells your cleaner.</p>
          {back.length > 0 && <><h2>Sent back</h2>{back.map(show)}</>}
          {paid.length > 0 && <><h2>Paid</h2>{paid.map(show)}</>}
        </div>
        <div>
          <h2>Payment details</h2>
          {cleaners.map((c) => { const d = details.get(c.id); return (
            <div key={c.id} className="card"><h3>{c.name}</h3>{d ? <DetailsList pay={d} /> : <p className="muted" style={{ margin: 0 }}>Not added yet. Ask {c.name} to open their jobs page and tap &quot;Pay and invoices&quot;.</p>}</div>
          ); })}
          {!cleaners.length && <div className="card"><p className="muted" style={{ margin: 0 }}>Add a cleaner on the Cleaning page first.</p></div>}
        </div>
      </div>
    </Shell>
  );
}
