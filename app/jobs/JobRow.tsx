"use client";

import Link from "next/link";
import { useOptimistic } from "react";
import { fromMinutes, niceDate } from "@/lib/dates";
import { jobWindow, plural } from "@/lib/stays";
import { useSave } from "../useSave";
import { acceptInvite, setAvailability } from "./actions";
import Confirm from "./Confirm";
import type { Invite, Job } from "./types";

export default function JobRow({ job, showHost, base }: { job: Job; showHost: boolean; base: string }) {
  const { run, problem } = useSave();
  const [free, setFree] = useOptimistic(job.free);
  const w = jobWindow({ checkin: job.checkin, checkout: job.checkout, cleanHours: job.hours }, job.same);
  const [day, ...date] = niceDate(job.date).split(" ");
  const canClose = job.date <= job.today;
  const host = job.host || "Your host";
  const answer = (to: boolean) => run(() => { const next = free === to ? null : to; setFree(next); return setAvailability(job.id, next); });
  return (
    <div className={`job${job.mine ? " mine" : ""}`}>
      <div className="job-top">
        <div className="dt"><small>{day}</small>{date.join(" ")}</div>
        <div style={{ flex: 1 }}>
          <b>{job.property}</b>{showHost && job.host && <span className="muted"> · for {job.host}</span>}<br />
          <span className="muted" style={{ fontSize: 13 }}>
            {fromMinutes(w.out)} – {fromMinutes(w.end)}{w.same && " (same-day)"} · {job.hours}h clean{job.guests ? ` · ${plural(job.guests, "guest")}` : ""}{job.dog && " · 🐕"}
          </span>
          {w.tight && <><br /><span className="jwarn">Only {w.gap}h between guests</span></>}
        </div>
      </div>
      {job.mine ? (
        <>
          {job.date < job.today && !job.closed ? <div className="jmine late">Report not sent yet</div> : <div className={`jmine${job.closed || job.confirmed ? "" : " wait"}`}>{job.closed ? "Report sent · thanks!" : job.confirmed ? "✓ You've confirmed this clean" : "You've been given this clean"}</div>}
          {!job.closed && !job.confirmed && job.date >= job.today && <Confirm id={job.id} />}
          {!job.closed && (
            <div className={`jbtns${canClose ? "" : " ap-one"}`}>
              <Link href={`${base}/${job.id}`}>Open job</Link>
              {canClose && <Link className="on" href={`${base}/${job.id}#close`}>Send report</Link>}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="jbtns">
            <button type="button" className={free === true ? "on" : ""} aria-pressed={free === true} onClick={() => answer(true)}>✓ I&apos;m available</button>
            <button type="button" className={`ghost${free === false ? " on no" : ""}`} aria-pressed={free === false} onClick={() => answer(false)}>✕ Can&apos;t do it</button>
          </div>
          {free && <p className="muted" style={{ fontSize: 13, margin: "6px 0 0" }}>Thanks! {host} will confirm if it&apos;s yours.</p>}
        </>
      )}
      {problem}
    </div>
  );
}

const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "their properties");

export function InviteCard({ invite }: { invite: Invite }) {
  const { busy, run, problem } = useSave();
  return (
    <div className="lg-phone ap-invite">
      <div className="lg-mail">
        <h3>You&apos;re invited to clean for {invite.host || "a host"}</h3>
        <p>Hi {invite.name}, you&apos;ve been added as a cleaner for <b>{list(invite.properties)}</b>.</p>
        <p>You&apos;ll see the cleans you can pick up and your checklists.</p>
        <button type="button" className="lg-btn" disabled={busy} onClick={() => run(() => acceptInvite(invite.id))}>{busy ? "One moment…" : "Accept invite"}</button>
        {problem}
        <p className="lg-fine">You won&apos;t see bookings, prices or payments.</p>
      </div>
    </div>
  );
}
