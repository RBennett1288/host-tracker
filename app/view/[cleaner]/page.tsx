import type { Metadata } from "next";
import { Hero } from "@/app/Coast";
import JobLists from "@/app/jobs/JobLists";
import type { CleanerHome } from "@/app/jobs/types";
import { longDate, minutesIn, todayIn } from "@/lib/dates";
import { greeting } from "@/lib/region";
import { viewAs } from "@/lib/viewAs";

export const metadata: Metadata = { title: "Viewing as a cleaner · Host Tracker" };

export default async function Page({ params }: { params: Promise<{ cleaner: string }> }) {
  const { data, cleaner, base } = await viewAs<CleanerHome>((await params).cleaner, "view_home");
  const zone = data.jobs[0]?.zone ?? "Australia/Sydney";
  return (
    <>
      <Hero title={`${greeting(minutesIn(zone))}, ${cleaner.name}`} sub={longDate(todayIn(zone))} />
      <main className="wrap jobs"><JobLists jobs={data.jobs} base={base} /></main>
    </>
  );
}
