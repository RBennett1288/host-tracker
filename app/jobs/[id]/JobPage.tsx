import Link from "next/link";
import BinIcon from "@/app/BinIcon";
import Checklists from "@/app/Checklists";
import { BINS, nextBinNight } from "@/lib/bins";
import { daysBetween, fromMinutes, niceDate, whenText } from "@/lib/dates";
import { ALL_ON } from "@/lib/report";
import { jobWindow, plural } from "@/lib/stays";
import type { JobSheet } from "../types";
import Confirm from "../Confirm";
import CloseOut from "./CloseOut";
import Rooms from "./Rooms";

/** Everything a cleaner needs for one clean. */
export default function JobPage({ job, base = "/jobs" }: { job: JobSheet; base?: string }) {
  const away = daysBetween(job.today, job.date);
  const w = jobWindow({ checkin: job.checkin, checkout: job.checkout, cleanHours: job.hours }, job.same);
  const b = job.bins;
  // A room that only needs a photo has nothing to show here. The report asks for it.
  const guide = job.rooms.filter((r) => r.body || r.photos.length);
  const bin = b.day == null ? null : nextBinNight({ day: b.day, weekly: b.weekly ?? [], alt: b.alt ?? [], altFirst: b.altFirst ?? "", altDate: b.altDate }, job.date);

  return (
    <main className="wrap jobs">
      <Link href={base} className="ap-back">Back to my jobs</Link>
      <div id="cleanAlert"><div className="alert hot nextclean">
        <strong>{job.property}: {niceDate(job.date)} ({whenText(away)})</strong><br />
        Guests out by {fromMinutes(w.out)}. {w.same ? `Next guests in from ${fromMinutes(w.end)} the same day.` : `Allow ${job.hours}h.`}
        {w.tight && <><br /><span className="jwarn">Only {w.gap}h between guests, a clean takes {job.hours}h</span></>}
        {(job.next_guests || job.next_dog) && (
          <div className="towels one"><strong>Set up for -</strong> {job.next_guests ? `${plural(job.next_guests, "guest")} · ${plural(job.next_guests, "set")} of towels` : "guests not set"}{job.next_dog && " · 🐕 dog"}</div>
        )}
        <div className="towels one"><strong>Getting in -</strong> <span style={{ whiteSpace: "pre-wrap" }}>{away === 0 ? job.entry || "ask your host how to get in" : away > 0 ? "shows here on the day of your clean" : "only shown on the day of the clean"}</span></div>
        {bin?.night === job.date && (
          <div className="binnight">
            <div className="bins2">{bin.bins.map((k) => <BinIcon key={k} kind={k} />)}</div>
            <div><strong>BIN NIGHT: put the bins out!</strong><br />{bin.bins.map((k) => BINS[k].label).join(" + ")} out on the roadside that night.</div>
          </div>
        )}
        {job.closed ? <p style={{ margin: "12px 0 0" }}><strong>✅ Report sent · thanks!</strong></p>
          : away > 0 ? <p className="muted" style={{ margin: "12px 0 0" }}>Your checklist and report open on the day.</p>
          : job.can_close && <a href="#close" className="filebtn ap-go">{away < 0 ? "Send your report" : "Finished? Send your report"}</a>}
        {!job.closed && away >= 0 && (job.confirmed ? <p className="cf-yes">✓ You&apos;ve confirmed</p> : <p className="cf-yes wait">Can you do this one?</p>)}
        {!job.closed && away >= 0 && <Confirm id={job.id} confirmed={job.confirmed} />}
      </div></div>
      {(job.notes || guide.length > 0) && <Rooms notes={job.notes} rooms={guide} host={job.host || "your host"} />}
      <Checklists key={job.id} cleanId={away > 0 ? "" : job.id} wait={away > 0 ? `Have a look ahead. You can tick these off from ${niceDate(job.date)}.` : undefined} items={job.items} ticks={job.ticks} />
      {job.can_close && <CloseOut id={job.id} folder={job.folder} property={job.property} host={job.host || "your host"} stock={job.stock} rooms={job.rooms} form={job.form ?? ALL_ON} questions={job.questions} />}
    </main>
  );
}
