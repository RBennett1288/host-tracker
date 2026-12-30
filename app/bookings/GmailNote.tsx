import Link from "next/link";
import type { loadBoard } from "@/lib/board";
import { gmailState, type MailRow } from "@/lib/gmailStatus";

/** Says so when a Gmail someone set up isn't filling in names, instead of leaving them to find blank bookings. */
export default async function GmailNote({ supabase, workspace }: Pick<Awaited<ReturnType<typeof loadBoard>>, "supabase" | "workspace">) {
  const { data, error } = await supabase.rpc("mail_status", { ws: workspace.id }).maybeSingle<MailRow>();
  if (error) console.error("mail_status", error.message);
  const state = gmailState(data);
  if (state !== "never" && state !== "stopped") return null;
  return <p className="ap-err" role="status">Your Gmail isn&apos;t filling in new bookings, so they arrive without a name or payout. <Link className="ap-link" href="/gmail">Fix it</Link></p>;
}
