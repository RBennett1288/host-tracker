import BinIcon from "@/app/BinIcon";
import { Hero } from "@/app/Coast";
import home from "@/app/pics/home.webp";
import { BINS } from "@/lib/bins";
import { addDays, formatTime, longDate, todayIn } from "@/lib/dates";
import { askLines, binNight, blocks, emergency, fullNumber, withLinks, type Guide } from "@/lib/guide";
import CopyButton from "./CopyButton";

const Line = ({ text }: { text: string }) => <>{withLinks(text).map((x, i) => (x.url ? <a key={i} href={x.url} target="_blank" rel="noopener noreferrer">{x.text}</a> : x.text))}</>;
const Words = ({ text }: { text: string }) => (
  <>{blocks(text).map((b, i) => {
    if (b.type === "p") return <p key={i}><Line text={b.lines[0]} /></p>;
    const List = b.type;
    return <List key={i}>{b.lines.map((l, n) => <li key={n}><Line text={l} /></li>)}</List>;
  })}</>
);
const Fold = ({ title, open, children }: { title: string; open?: boolean; children: React.ReactNode }) => (
  <details className="card gd" open={open}><summary><h2>{title}</h2></summary><div>{children}</div></details>
);

/** What guests see. `pic` gives the address of the home's photo, or of one section's. */
export default function GuideView({ g, pic }: { g: Guide; pic: (section?: string) => string }) {
  const today = todayIn(g.zone), bin = binNight(g, today);
  const phone = fullNumber(g.phone, g.country), host = g.host.trim() || "your host", help = !g.off.includes("help"), sos = emergency(g.country);
  const chat = (words: string) => `https://wa.me/${phone}?text=${encodeURIComponent(words)}`;
  const hi = g.host.trim() ? `Hi ${g.host.trim()}, ` : "Hi, ";
  const low = (s: string) => (/^[A-Z](?=[a-z\s])/.test(s) && !/^I\b/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
  const when = bin && (bin.night === today ? "tonight" : bin.night === addDays(today, 1) ? "tomorrow night" : `on ${longDate(bin.night)}, in the evening`);
  return (
    <>
      <Hero tall photo={g.photo ? pic() : home.src} title={g.name} sub={["Guest guide", g.town].filter(Boolean).join(", ")} />
      <main className="wrap guide">
        {g.welcome && <p className="gd-w">{g.welcome}</p>}
        {g.arrive && (
          <Fold title="Arriving and leaving" open>
            <div className="gd-t"><div><span>Check in from</span><b>{formatTime(g.arrive.checkin)}</b></div><div><span>Check out by</span><b>{formatTime(g.arrive.checkout)}</b></div></div>
            {g.arrive.address && <p className="gd-a">{g.arrive.address}<br /><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(g.arrive.address)}`} target="_blank" rel="noopener noreferrer">Open in Maps</a></p>}
          </Fold>
        )}
        {g.entry && <Fold title="Getting in"><Words text={g.entry} /></Fold>}
        {g.parking && <Fold title="Parking"><Words text={g.parking} /></Fold>}
        {g.wifi && (
          <Fold title="Wi-Fi">
            <div className="gd-k"><span>Network</span><b>{g.wifi.name}</b></div>
            {g.wifi.password && <div className="gd-k"><span>Password</span><b>{g.wifi.password}</b><CopyButton text={g.wifi.password} /></div>}
          </Fold>
        )}
        {bin && (
          <Fold title="Bins">
            <div className="gd-b"><span>{bin.bins.map((k) => <BinIcon key={k} kind={k} />)}</span><p><b>{bin.bins.map((k) => BINS[k].label).join(" and ")}</b><br />Please put {bin.bins.length > 1 ? "them" : "it"} out {when}.</p></div>
          </Fold>
        )}
        {g.pets !== null && <Fold title="Dogs"><p>{g.pets ? "Dogs are welcome here." : "Sorry, dogs and other pets can't stay here."}</p></Fold>}
        {g.know && <Fold title="Good to know"><Words text={g.know} /></Fold>}
        {g.sections.map((s) => (
          <Fold key={s.id} title={s.title}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {s.photo && <img src={pic(s.id)} alt="" loading="lazy" />}
            <Words text={s.body} />
          </Fold>
        ))}
        {help && (
          <Fold title="Need a hand?" open>
            {phone ? (
              <>
                <p>Tap to message {host} on WhatsApp.</p>
                <div className="gd-h">
                  {askLines(g.asks).map((a) => <a key={a} href={chat(hi + low(a))} target="_blank" rel="noopener noreferrer">{a}</a>)}
                  <a href={chat(hi)} target="_blank" rel="noopener noreferrer">Something else</a>
                </div>
                <p>No WhatsApp? <a href={`sms:+${phone}`}>Send a text</a> or <a href={`tel:+${phone}`}>call {g.phone}</a>.</p>
              </>
            ) : <p>Message {host} through the site you booked on.</p>}
            {sos && <p>In an emergency, call <a href={`tel:${sos}`}><b>{sos}</b></a>.</p>}
          </Fold>
        )}
        <p className="gd-f">Enjoy your stay.{g.host.trim() && <><br />{g.host.trim()}</>}</p>
      </main>
    </>
  );
}
