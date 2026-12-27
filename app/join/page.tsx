import type { Metadata } from "next";
import Link from "next/link";
import { Hero } from "../Coast";
import { requireUser } from "@/lib/supabase";
import { signOut } from "../sign-in/actions";
import Join from "./Join";

export const metadata: Metadata = { title: "Your invite · Host Tracker" };

/** Where a manager's invite link lands. */
export default async function Page() {
  const { supabase, email } = await requireUser();
  const { data, error } = await supabase.rpc("manager_invites");
  if (error) throw new Error("manager_invites: " + error.message);
  const invites = data as { id: string; name: string; host: string }[];
  return (
    <>
      <Hero title={invites[0] ? `Welcome, ${invites[0].name}` : "Welcome"} sub="Host Tracker" />
      <main className="wrap jobs">
        {invites.map((i) => <Join key={i.id} invite={i} />)}
        {!invites.length && (
          <div className="pf-sec">
            <h3>No invite waiting for this email</h3>
            <p className="muted" style={{ marginTop: 0 }}>If you&apos;ve already accepted, <Link href="/">carry on to your homes</Link>. If not, ask the host to add <b>{email}</b> as a manager, spelled exactly like that.</p>
          </div>
        )}
        <form action={signOut} className="home-out"><p>Signed in as {email}</p><button type="submit">Sign out</button></form>
      </main>
    </>
  );
}
