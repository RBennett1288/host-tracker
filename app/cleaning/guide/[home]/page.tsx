import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Nav from "@/app/Nav";
import Shell from "@/app/Shell";
import { loadBoard } from "@/lib/board";
import type { Room } from "@/lib/rooms";
import Editor from "./Editor";

export const metadata: Metadata = { title: "Room guide · Host Tracker" };

export default async function Page({ params }: { params: Promise<{ home: string }> }) {
  const { home: id } = await params, { supabase, workspace, region, homes } = await loadBoard();
  const home = homes.find((h) => h.id === id);
  if (!home) notFound();
  const [guide, rooms] = await Promise.all([
    supabase.from("clean_guides").select("notes").eq("property_id", id).maybeSingle(),
    supabase.from("clean_rooms").select("id, title, body, photos, ask_photo").eq("property_id", id).order("position").order("created_at"),
  ]);
  for (const x of [guide, rooms]) if (x.error) throw new Error("Could not load the room guide: " + x.error.message);
  return (
    <Shell on="cleaning" region={region} title="Room guide" sub="What your cleaner sees when they open the job">
      <Nav homes={homes} on={id} base="/cleaning/guide/" />
      <Editor key={id} ws={workspace.id} home={{ id, name: home.name }} notes={guide.data?.notes ?? ""} rooms={rooms.data as Room[]} />
      <p><Link href="/cleaning" className="ap-link">Back to Cleaning</Link></p>
    </Shell>
  );
}
