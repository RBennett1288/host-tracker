"use client";

import { ask } from "@/app/ask";
import Link from "next/link";
import { useState } from "react";
import { newCalendarLink } from "@/app/actions";
import { useSave } from "@/app/useSave";
import { plural } from "@/lib/stays";

const STEPS: Record<string, string[]> = {
  airbnb: ["Open Airbnb and go to your listing's calendar.", "Open Availability, then find Connect calendars.", "Choose to import, or connect to another website.", "Paste the link, name it Host Tracker and save."],
  booking: ["Sign in to the Booking.com extranet.", "Open Rates & Availability, then Sync calendars.", "Tap Add calendar connection.", "Paste the link, name it Host Tracker and save."],
  stayz: ["Sign in to Stayz and open your property's calendar.", "Look for Import calendar, or a calendar sync setting.", "Paste the link, name it Host Tracker and save.", "If you can't find it, ask Stayz support where to import an iCal link."],
  other: ["Look for “import calendar”, “iCal” or “add calendar from link”.", "Paste the link and save."],
};

export default function Out({ ws, home, site, label, link, seen, count, linked }: {
  ws: string; home: string; site: string; label: string; link: string; seen: string; count: number; linked: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const { busy, run, problem } = useSave();
  const fresh = () => run(() => newCalendarLink(home, site, ws));
  return (
    <div className="card cal-out">
      <h3>{label}</h3>
      <p className="muted">{count ? `Blocks ${plural(count, "stay")} right now` : "Nothing to block right now"}. {seen ? `Link last opened ${seen}.` : "Link not opened yet."}</p>
      {link ? (
        <button type="button" className="go" onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true), () => prompt("Copy this link", link))}>{copied ? "✓ Copied" : "Copy link"}</button>
      ) : <button type="button" className="go" disabled={busy} onClick={fresh}>Make a link</button>}
      <details className="add">
        <summary>Where to paste it</summary>
        <ol>{STEPS[site].map((s) => <li key={s}>{s}</li>)}</ol>
        <p className="muted">Sites move things around, so the wording may differ a little.</p>
        {link && <button type="button" className="ghost small" disabled={busy} onClick={() => ask("Make a new link? The old one stops working, so you'd need to paste the new one in again.").then((ok) => ok && fresh())}>Make a new link</button>}
      </details>
      {!linked && <p className="cal-in">{label} bookings aren&apos;t coming in yet, so they won&apos;t block your other sites. <Link href={`/settings/home/${home}?tab=sites`}>Add its calendar link in Settings</Link>.</p>}
      {problem}
    </div>
  );
}
