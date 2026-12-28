import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AutoSync from "@/app/AutoSync";
import Shell from "@/app/Shell";
import { loadBoard } from "@/lib/board";
import { stamp } from "@/lib/dates";
import { SHOW_MESSAGES } from "@/lib/features";
import { loadMessages } from "@/lib/outbox";
import { liveStays, plural } from "@/lib/stays";
import Compose from "./Compose";
import GuestInfo from "./GuestInfo";
import MessageCard from "./MessageCard";
import Templates from "./Templates";
import Undo from "./Undo";

export const metadata: Metadata = { title: "Messages · Host Tracker" };

export default async function Page() {
  if (!SHOW_MESSAGES) redirect("/");
  const board = await loadBoard();
  const { region, workspace, homes, today, syncDue } = board;
  const { templates, places, log, now, soon } = await loadMessages(board);
  const host = workspace.host_name;
  const stays = homes.flatMap((h) => h.stays);
  const placeOf = (id: string) => places.find((p) => p.id === id)!;
  const card = (m: (typeof now)[number]) => <MessageCard key={m.stay.id + m.template.id + m.about} item={m} place={placeOf(m.stay.propertyId)} host={host} today={today} />;
  // Dealt with in the past week, in case of a slip.
  const since = Date.now() - 7 * 864e5;
  const done = log.filter((l) => Date.parse(l.sent_at) > since).flatMap((l) => {
    const stay = stays.find((s) => s.id === l.booking_id), t = templates.find((x) => x.id === l.template_id);
    return stay && t ? [{ l, stay, t }] : [];
  }).slice(0, 15);
  const guests = liveStays(stays).filter((s) => s.checkout >= today);

  return (
    <Shell on="messages" region={region} title="Messages" sub={now.length ? `${plural(now.length, "message")} to send` : "You're all caught up"}>
      <AutoSync due={syncDue} first={homes.every((h) => !h.stays.length)} />
      <div className="cols">
        <div>
          <h2>To send</h2>
          {now.map(card)}
          {!now.length && <div className="card"><p className="muted" style={{ margin: 0 }}>Nothing to send today. Messages show up here when a guest books, arrives or leaves.</p></div>}
          {soon.length > 0 && <section><h2>Coming up this week</h2>{soon.map(card)}</section>}
          {done.length > 0 && (
            <section>
              <h2>Done lately</h2>
              <div className="card rows">{done.map(({ l, stay, t }) => <div className="row" key={l.booking_id + l.template_id}><span><strong>{t.title} for {stay.name}</strong><br /><span className="muted">{l.skipped ? "Skipped" : "Sent"} {stamp(l.sent_at, region.zone)}</span></span><Undo booking={l.booking_id} template={l.template_id} /></div>)}</div>
            </section>
          )}
        </div>
        <div>
          <h2>Write to a guest</h2>
          <Compose stays={guests} templates={[...templates.filter((t) => t.event === "ask"), ...templates.filter((t) => t.event !== "ask")]} places={places} host={host} />
          <section>
            <h2>What guests need to know</h2>
            <p className="muted lead">Type it once and your messages fill themselves in. Cleaners never see this.</p>
            {places.map((p) => <GuestInfo key={p.id} place={p} />)}
          </section>
          <section>
            <h2>Your messages</h2>
            <Templates list={templates} ws={workspace.id} />
          </section>
        </div>
      </div>
    </Shell>
  );
}
