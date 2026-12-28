import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase";
import type { JobSheet } from "../types";
import JobPage from "./JobPage";

export const metadata: Metadata = { title: "Your job · Host Tracker" };

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase } = await requireUser();
  const { data, error } = await supabase.rpc("job_sheet", { clean: id });
  if (error) throw new Error("job_sheet: " + error.message);
  if (!data) redirect("/jobs"); // given to someone else, or cancelled
  return <JobPage job={data as JobSheet} />;
}
