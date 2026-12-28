import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Nav from "@/app/Nav";
import Shell from "@/app/Shell";
import { loadBoard } from "@/lib/board";
import { ALL_ON, type Form, type Question } from "@/lib/report";
import type { Room } from "@/lib/rooms";
import Builder from "./Builder";

export const metadata: Metadata = { title: "Clean report · Host Tracker" };

export default async function Page({ params }: { params: Promise<{ home: string }> }) {
  const { home: id } = await params, { supabase, workspace, region, homes } = await loadBoard();
  const home = homes.find((h) => h.id === id);
  if (!home) notFound();
  const [form, questions, rooms, stock] = await Promise.all([
    supabase.from("report_forms").select("guests, restock, damage, photos, notes").eq("property_id", id).maybeSingle(),
    supabase.from("report_questions").select("id, label, kind, required").eq("property_id", id).order("position").order("created_at"),
    supabase.from("clean_rooms").select("id, title, body, photos, ask_photo").eq("property_id", id).order("position").order("created_at"),
    supabase.from("stock_items").select("id, name").eq("property_id", id).order("created_at"),
  ]);
  for (const x of [form, questions, rooms, stock]) if (x.error) throw new Error("Could not load the clean report: " + x.error.message);
  return (
    <Shell on="cleaning" region={region} title="Clean report" sub="What your cleaner fills in at the end of a clean">
      <Nav homes={homes} on={id} base="/cleaning/report/" />
      <Builder key={id} ws={workspace.id} home={{ id, name: home.name }} host={workspace.host_name || "your host"} form={(form.data as Form | null) ?? ALL_ON}
        questions={questions.data as Question[]} rooms={rooms.data as Room[]} stock={stock.data as { id: string; name: string }[]} />
      <p><Link href="/cleaning" className="ap-link">Back to Cleaning</Link></p>
    </Shell>
  );
}
