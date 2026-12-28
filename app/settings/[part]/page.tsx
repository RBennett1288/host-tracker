import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import AddCleaner from "@/app/cleaning/AddCleaner";
import Shell from "@/app/Shell";
import { rowToPolicy } from "@/lib/cancel";
import { mailReady } from "@/lib/mailer";
import { moneyFormat } from "@/lib/region";
import { rowsToDraft } from "@/lib/setup";
import { siteUrl } from "@/lib/tell";
import { loadWorkspace } from "@/lib/workspace";
import Form from "../Form";
import { CleanerRow, HostRules, Mortgages } from "../Parts";
import CancelPolicy from "../CancelPolicy";
import { EmailCheck, Managers } from "../Team";

export const metadata: Metadata = { title: "Settings · Host Tracker" };

const PAGES = {
  you: ["You, country and tax", undefined],
  cleaners: ["Cleaners", "Who they are and which homes they clean"],
  cleaning: ["Cleaner pay and warnings", undefined],
  cancellation: ["Cancellation policy", "What a guest gets back when they cancel"],
  laundry: ["Laundry", "Do you use a laundry service?"],
  mortgage: ["Mortgage or rent", "What you pay each month for each home"],
  managers: ["Managers", "People who help you run your homes"],
} as const;

export default async function Page({ params }: { params: Promise<{ part: string }> }) {
  const { part } = await params;
  if (!Object.hasOwn(PAGES, part)) notFound();
  const { supabase, email, workspace: w, isOwner, properties, cleaners } = await loadWorkspace();
  const ready = !!w.setup_done_at;
  // Country and currency can be set before the rest of setup.
  if (!ready && part !== "you") redirect("/setup");
  if (part === "managers" && !isOwner) redirect("/settings");
  const [title, sub] = PAGES[part as keyof typeof PAGES];
  const draft = rowsToDraft(w, properties, cleaners);
  const homes = properties.map((p) => ({ id: p.id, name: p.name }));
  const symbol = moneyFormat(w).symbol;

  let body: React.ReactNode;
  if (part === "you") {
    body = <Form owner={isOwner} ws={w.id} initial={{ name: w.host_name, country: w.country, currency: w.currency, zone: w.time_zone, taxName: w.tax_name, taxRate: w.tax_rate == null ? "" : String(Number(w.tax_rate)) }} />;
  } else if (part === "cleaners") {
    body = <>
      <div className="card rows">
        {draft.cleaners.map((c, i) => <CleanerRow key={c.id} cleaner={c} joined={!!cleaners[i].user_id} homes={homes} ws={w.id} />)}
        {!cleaners.length && <p className="muted" style={{ margin: 0 }}>No cleaners yet.</p>}
      </div>
      <AddCleaner homes={homes} ws={w.id} invite="from the Cleaning page" />
      <p><Link href="/cleaning" className="ap-link">Send or resend an invite on the Cleaning page</Link></p>
      <h2>Emails to cleaners</h2>
      <EmailCheck ready={mailReady} email={email} />
    </>;
  } else if (part === "managers") {
    const [list, site] = await Promise.all([supabase.from("managers").select("id, name, email, user_id").eq("workspace_id", w.id).order("created_at"), siteUrl()]);
    if (list.error) throw new Error("Could not load managers: " + list.error.message);
    body = <Managers ws={w.id} host={w.host_name} link={`${site}/sign-in?manager=1`} list={list.data.map((m) => ({ id: m.id, name: m.name, email: m.email, joined: !!m.user_id }))} />;
  } else if (part === "cancellation") {
    const got = await supabase.from("cancel_policies").select("rules, clean_back, note, airbnb, airbnb_long").eq("workspace_id", w.id).maybeSingle();
    if (got.error) throw new Error("Could not load the cancellation policy: " + got.error.message);
    body = <CancelPolicy ws={w.id} saved={rowToPolicy(got.data)} au={w.country === "AU"} />;
  } else if (part === "mortgage") {
    body = <Mortgages ws={w.id} symbol={symbol} initial={draft.props.map(({ id, name, mortgage, mortgageDay }) => ({ id, name, mortgage, mortgageDay }))} />;
  } else {
    const { selfClean, rate, deadline, laundry } = draft;
    body = <HostRules part={part as "cleaning" | "laundry"} initial={{ selfClean, rate, deadline, laundry }} ws={w.id} symbol={symbol} />;
  }
  return (
    <Shell on="settings" region={{ country: w.country, currency: w.currency, zone: w.time_zone }} title={title} sub={sub}>
      <p><Link href={ready ? "/settings" : "/setup"} className="ap-back">Back to {ready ? "settings" : "setup"}</Link></p>
      <div className="set-w" key={w.id}>{body}</div>
    </Shell>
  );
}
