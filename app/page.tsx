import Link from "next/link";
import { addDays, daysBetween, longDate, longMonth, niceDate, fromMinutes, toMinutes } from "@/lib/dates";
import { loadBoard } from "@/lib/board";
import { SHOW_MESSAGES } from "@/lib/features";
import { loadMessages } from "@/lib/outbox";
import { claimDays, dueText, schedule } from "@/lib/upkeep";
import { loadUpkeep } from "@/lib/upkeepData";
import { mortgageMonths, nextMortgage } from "@/lib/money";
import { loadPayments } from "@/lib/moneyData";
import { greeting, moneyFormat } from "@/lib/region";
import { reviewDaysLeft, toReview } from "@/lib/review";
import { alertsFor, filled, liveStays, nextIn, paidInMonth, plural, stayingNow, whoText, type Stay } from "@/lib/stays";
import AutoSync from "./AutoSync";
import { Hero } from "./Hero";
import ReviewCard from "./ReviewCard";
import Shell from "./Shell";
import Site from "./Site";

type Item = { key: string; date: string; at: number; title: string; sub: string; href: string; warn?: boolean; stay?: Stay };
const DAYS = 7;

export default async function Home() {
  const board = await loadBoard();
  const { region, workspace, me: name, homes, allHomes, cleaners, today, minutes, syncDue } = board;
  const bills = homes.filter((h) => h.mortgage);
  const [{ now: toSend }, upkeep, payments] = await Promise.all([SHOW_MESSAGES ? loadMessages(board) : { now: [] }, loadUpkeep(board.supabase, workspace.id, true), bills.length ? loadPayments(board.supabase, workspace.id) : []]);
  upkeep.tasks = upkeep.tasks.filter((t) => homes.some((h) => h.id === t.property_id));
  upkeep.jobs = upkeep.jobs.filter((j) => homes.some((h) => h.id === j.property_id));
  const { wholeDollars, dollars } = moneyFormat(region);
  const month = today.slice(0, 7), end = addDays(today, DAYS);
  const items: Item[] = [];

  for (const home of homes) {
    const live = liveStays(home.stays);
    const alerts = alertsFor({ ...home, today, warningDays: workspace.cleaner_warning_days, outOfStock: home.stock.filter((x) => x.have === 0).map((x) => x.name) });
    for (const a of alerts) items.push({ key: home.id + a.key, date: a.date, at: -1, title: a.title, sub: a.text.replace(/^[\s·]+/, ""), href: `/p/${home.id}?tab=${a.tab}`, warn: true, stay: home.stays.find((s) => a.key === `n${s.id}` || a.key === `z${s.id}`) });
    for (const s of live) {
      if (s.checkin >= today && s.checkin < end) {
        items.push({ key: "i" + s.id, date: s.checkin, at: toMinutes(home.times.checkin), title: `${s.name} arrives at ${home.name}`, sub: `${plural(s.nights, "night")}${s.guests ? `, ${plural(s.guests, "guest")}` : ""}${s.dog ? ", bringing a dog" : ""}`, href: `/p/${home.id}?tab=bookings&open=${s.id}`, stay: s });
      }
      if (s.checkout >= today && s.checkout < end && !s.cleaned && !alerts.some((a) => a.key === `c${s.id}`)) {
        const who = whoText(s, cleaners);
        items.push({ key: "o" + s.id, date: s.checkout, at: toMinutes(home.times.checkout), title: `${s.name} leaves ${home.name}`, sub: who ? `${who === "You" ? "You're" : `${who} is`} cleaning after` : "No cleaner yet", href: `/p/${home.id}?tab=clean`, stay: s });
      }
    }
  }
  const place = (id: string) => (homes.length > 1 ? ` at ${homes.find((h) => h.id === id)?.name}` : "");
  for (const t of upkeep.tasks) {
    if (t.due_on < end) items.push({ key: "u" + t.id, date: t.due_on < today ? today : t.due_on, at: -1, title: `${t.title}${place(t.property_id)}`, sub: t.due_on < today ? dueText(t.due_on, today) : "Maintenance due", href: "/maintenance", warn: t.due_on < today });
  }
  for (const j of upkeep.jobs) {
    const stay = homes.flatMap((h) => h.stays).find((s) => s.id === j.booking_id), left = claimDays(j, stay, today);
    if (left != null && left >= 0) items.push({ key: "j" + j.id, date: today, at: -1, title: `Claim from ${stay!.name}: ${j.title}`, sub: left ? `${plural(left, "day")} left to ask through Airbnb` : "Last day to ask through Airbnb", href: "/maintenance", warn: true });
  }
  for (const h of bills) {
    const m = nextMortgage(mortgageMonths(h.mortgage!.amount, h.mortgage!.day, payments.filter((p) => p.property_id === h.id), today));
    if (m.due < end) items.push({ key: "m" + h.id, date: m.due < today ? today : m.due, at: -1, title: `Mortgage${place(h.id)}: ${dollars(m.left)} to pay`, sub: `${m.due < today ? "Was due" : "Due"} ${niceDate(m.due)}${m.paid ? `, ${dollars(m.paid)} sent so far` : ""}`, href: "/money", warn: m.due < today });
  }
  const dueSoon = schedule(upkeep.tasks, today).soon;
  items.sort((a, b) => a.date.localeCompare(b.date) || a.at - b.at);
  const when = (i: Item) => (i.date === today ? (i.at < 0 ? "Today" : fromMinutes(i.at)) : niceDate(i.date).split(" ").slice(0, daysBetween(today, i.date) < DAYS ? 1 : 3).join(" "));
  const reviews = homes.flatMap((home) => toReview(home.stays, today).map((stay) => ({ stay, home: home.name })));
  // Offered while someone's new here, until they've used it.
  const fresh = !!workspace.setup_done_at && Date.now() - Date.parse(workspace.setup_done_at) < 30 * 864e5
    && !(await board.supabase.from("bookings").select("id").eq("workspace_id", workspace.id).not("imported_at", "is", null).limit(1)).data?.length;
  const { count: toPay } = await board.supabase.from("cleaner_invoices").select("id", { count: "exact", head: true }).eq("workspace_id", workspace.id).is("paid_on", null).is("returned_at", null);
  const paid = allHomes.reduce((n, h) => n + paidInMonth(h.stays, month), 0);

  return (
    <Shell on="today" region={region} hero={<Hero tall photo={homes.find((h) => h.photo)?.photo} title={`${greeting(minutes)}${name ? `, ${name}` : ""}`} sub={`${longDate(today)}, ${plural(homes.length, "home")}`} />}>
      <div className={`tiles${homes.length > 1 ? " many" : ""}`}>
        {homes.map((home) => {
          const live = liveStays(home.stays), now = stayingNow(live, today), next = nextIn(live, today);
          const arriving = next?.checkin === today ? next : undefined;
          return (
            <Link href={`/p/${home.id}`} className="tile" key={home.id}>
              <small>{home.name}</small>
              <b>{arriving ? `${arriving.name} arrives today, ${home.checkinText}` : now ? `${now.name}${now.guests ? `, ${plural(now.guests, "guest")}` : ""}` : "Empty tonight"}</b>
              <small>{arriving ? `${arriving.guests ? `${plural(arriving.guests, "guest")}, ` : ""}${plural(arriving.nights, "night")}` : now ? `Staying until ${niceDate(now.checkout)}` : next ? `Next: ${next.name}, ${niceDate(next.checkin)}` : "Nothing booked yet"}</small>
            </Link>
          );
        })}
        <Link href="/money" className="tile"><small>{longMonth(today)}</small><b>{wholeDollars(paid)} paid in</b><small>{filled(homes.map((h) => h.stays), month)}% of nights filled</small></Link>
      </div>
      <AutoSync due={syncDue} first={homes.every((h) => !h.stays.length)} />
      <div className="cols">
        <div>
          <h2>Today and next</h2>
          <ol className="line">
            {items.map((i) => (
              <li key={i.key} className={i.warn ? "w" : ""}>
                <time dateTime={i.date}>{when(i)}</time>
                <Link href={i.href}><b>{i.title}</b><small>{i.sub}{i.stay && <> <Site stay={i.stay} /></>}</small></Link>
              </li>
            ))}
          </ol>
          {!items.length && <p className="muted">Nothing in the next week. Enjoy the quiet.</p>}
        </div>
        <div>
          <h2>Ready for you</h2>
          {toSend.length > 0 && (
            <Link href="/messages" className="card msg-n">
              <span><b>{plural(toSend.length, "message")} to send</b><small>{toSend.slice(0, 2).map((m) => `${m.template.title} for ${m.stay.name}`).join(", ")}{toSend.length > 2 && `, and ${toSend.length - 2} more`}</small></span>
              <span className="pill">Open</span>
            </Link>
          )}
          {!!toPay && (
            <Link href="/cleaning/pay" className="card msg-n">
              <span><b>{plural(toPay, "invoice")} to pay</b><small>From your cleaners</small></span>
              <span className="pill">Open</span>
            </Link>
          )}
          {fresh && (
            <Link href="/bookings/import" className="card msg-n">
              <span><b>Add your past bookings</b><small>Bring in this year&apos;s income so far from your booking sites</small></span>
              <span className="pill">Start</span>
            </Link>
          )}
          <Link href="/money?add=1" className="card msg-n">
            <span><b>Add a cost</b><small>Take a photo of the receipt before you lose it</small></span>
            <span className="pill">Add</span>
          </Link>
          <Link href="/maintenance" className="card msg-n">
            <span><b>Maintenance</b><small>{[dueSoon.length ? `${plural(dueSoon.length, "job")} due in the next month` : upkeep.tasks.length ? "Nothing due in the next month" : "Set up jobs that come round", upkeep.jobs.length > 0 && `${plural(upkeep.jobs.length, "extra job")} open`].filter(Boolean).join(", ")}</small></span>
            <span className="pill">Open</span>
          </Link>
          {reviews.map(({ stay, home }) => <ReviewCard key={stay.id} stay={stay} home={home} daysLeft={reviewDaysLeft(stay, today)} />)}
          {!reviews.length && <div className="card"><p className="muted" style={{ margin: 0 }}>When guests check out, a review is drafted here from what your cleaner ticked. You check it, then copy it across.</p></div>}
        </div>
      </div>
    </Shell>
  );
}
