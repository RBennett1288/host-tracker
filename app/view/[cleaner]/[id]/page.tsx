import type { Metadata } from "next";
import JobPage from "@/app/jobs/[id]/JobPage";
import type { JobSheet } from "@/app/jobs/types";
import { viewAs } from "@/lib/viewAs";

export const metadata: Metadata = { title: "Viewing as a cleaner · Host Tracker" };

export default async function Page({ params }: { params: Promise<{ cleaner: string; id: string }> }) {
  const { cleaner, id } = await params;
  const { data, base } = await viewAs<JobSheet>(cleaner, "view_job", id);
  return <JobPage job={data} base={base} />;
}
