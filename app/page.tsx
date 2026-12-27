import { redirect } from "next/navigation";
import { BINS, nextBinNight } from "@/lib/bins";
import { niceDate, todayAU } from "@/lib/dates";
import { rowToProperty } from "@/lib/setup";
import { loadWorkspace } from "@/lib/workspace";
import { signOut } from "./sign-in/actions";

const TONES = ["#6b807c", "#8fa29d", "#b3c2be", "#a3b1a2", "#c2ccc4"];

export default async function Home() {
  const { email, workspace, properties, cleaners } = await loadWorkspace();
  if (!workspace.setup_done_at) redirect("/setup");
  const today = todayAU();
  const props = properties.map(rowToProperty);

  return (
    <>
      <nav className="pswitch" aria-label="Properties">
        <a href="#top" className="on">All properties</a>
        {props.map((p) => <a key={p.id} href={`#p-${p.id}`}>{p.name}</a>)}
        <a href="/setup" className="su-redo">Setup</a>
      </nav>

      <h2 className="pf-h2" id="top">Your properties</h2>
      <p className="pf-date">{niceDate(today)} · {props.length} {props.length === 1 ? "property" : "properties"}</p>

      {props.map((p, i) => {
        const tone = i % TONES.length;
        const light = !p.photoPath && (tone === 2 || tone === 4);
        const night = nextBinNight(p.bins, today);
        const team = cleaners.filter((c) => c.cleaner_properties.some((x) => x.property_id === p.id)).map((c) => c.name);
        const facts = [p.town, p.beds && `${p.beds} bedroom${p.beds === "1" ? "" : "s"}`, p.sleeps && `sleeps ${p.sleeps}`].filter(Boolean).join(" · ");
        return (
          <article className="pf-card" id={`p-${p.id}`} key={p.id}>
            <div className={`pf-top${light ? " lt" : ""}${p.photoPath ? " ph" : ""}`}
              style={{ background: p.photoPath ? `linear-gradient(rgba(0,0,0,.1),rgba(0,0,0,.5)),url(/photo?p=${encodeURIComponent(p.photoPath)}) center/cover` : TONES[tone] }}>
              <span className="pf-mono">{p.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}</span>
              <div className="pf-tt"><strong>{p.name}</strong><span>{facts}</span></div>
            </div>
            <div className="pf-body">
              <div className="row"><span>Check-in / check-out</span><span>{p.checkin} / {p.checkout}</span></div>
              <div className="row"><span>Standard clean</span><span>{p.cleanHrs}h{p.cleanFee && ` · $${p.cleanFee} fee`}</span></div>
              <div className="row"><span>Next bin night</span><span>{night ? `${night.night === today ? "Tonight" : niceDate(night.night)} · ${night.bins.map((k) => BINS[k].label.split(" ")[0].toLowerCase()).join(" + ")}` : "Not set"}</span></div>
              <div className="row"><span>Cleaners</span><span className={team.length || workspace.self_clean ? "" : "bad"}>{[...team, ...(workspace.self_clean ? ["You"] : [])].join(", ") || "No one yet"}</span></div>
            </div>
          </article>
        );
      })}

      <form action={signOut} className="home-out">
        <p>Signed in as {email}</p>
        <button type="submit">Sign out</button>
      </form>
    </>
  );
}
