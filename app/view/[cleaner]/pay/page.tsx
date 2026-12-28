import type { Metadata } from "next";
import Link from "next/link";
import { Hero } from "@/app/Coast";
import Pay from "@/app/jobs/pay/Pay";
import { payHosts } from "@/lib/pay";
import { viewAs } from "@/lib/viewAs";

export const metadata: Metadata = { title: "Viewing as a cleaner · Host Tracker" };

export default async function Page({ params }: { params: Promise<{ cleaner: string }> }) {
  const { data, base } = await viewAs((await params).cleaner, "view_pay");
  return (
    <>
      <Hero title="Your pay" sub="Payment details and invoices" />
      <main className="wrap jobs">
        <p><Link href={base} className="ap-link">Back to your jobs</Link></p>
        {payHosts(data).map((h) => <Pay key={h.id} host={h} known={null} title={false} viewing />)}
      </main>
    </>
  );
}
