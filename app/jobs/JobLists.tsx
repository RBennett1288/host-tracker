import Link from "next/link";
import JobRow from "./JobRow";
import type { Job } from "./types";

/** A cleaner's jobs. "base" is where their pages live: their own, or a host looking as them. */
export default function JobLists({ jobs, base = "/jobs" }: { jobs: Job[]; base?: string }) {
  const booked = jobs.filter((j) => j.mine), open = jobs.filter((j) => !j.mine);
  const showHost = new Set(jobs.map((j) => j.host)).size > 1;
  return (
    <>
      <div className="card rows"><Link href={`${base}/pay`} className="row ap-row"><strong>Pay and invoices</strong><span className="muted">Open</span></Link></div>
      <div className="pf-sec">
        <h3>Your jobs ({booked.length})</h3>
        {booked.map((j) => <JobRow key={j.id} job={j} showHost={showHost} base={base} />)}
        {!booked.length && <p className="muted" style={{ margin: 0 }}>No jobs booked yet.</p>}
      </div>
      <div className="pf-sec">
        <h3>Open jobs ({open.length})</h3>
        <p className="muted" style={{ fontSize: 13, margin: "-4px 0 10px" }}>The next 3 weeks. Tap if you can do it. Your host picks who gets each job.</p>
        {open.map((j) => <JobRow key={j.id} job={j} showHost={showHost} base={base} />)}
        {!open.length && <p className="muted" style={{ margin: 0 }}>No open jobs right now.</p>}
      </div>
    </>
  );
}
