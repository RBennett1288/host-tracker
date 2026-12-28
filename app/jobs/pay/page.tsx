import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Hero } from "@/app/Coast";
import { payHosts } from "@/lib/pay";
import { requireUser } from "@/lib/supabase";
import Pay from "./Pay";

export const metadata: Metadata = { title: "Your pay · Host Tracker" };

export default async function Page() {
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("cleaner_pay");
  if (error) throw new Error("cleaner_pay: " + error.message);
  const hosts = payHosts(data);
  if (!hosts.length) redirect("/jobs");
  // Typed in for one host already? Offer the same for the next.
  const known = hosts.find((h) => h.details)?.details ?? null;
  return (
    <>
      <Hero title="Your pay" sub="Payment details and invoices" />
      <main className="wrap jobs">
        <p><Link href="/jobs" className="ap-link">Back to your jobs</Link></p>
        {hosts.map((h) => <Pay key={h.id} host={h} known={known} title={hosts.length > 1} />)}
      </main>
    </>
  );
}
