import { formatTime, niceDate } from "./dates.ts";

// The words and the calendar invite for one email to a cleaner. No guest details,
// prices or door codes: email isn't the place for them, and cleaners don't get them.

export type JobMail = {
  clean_id: string; cleaner_id: string; seq: number; kind: "new" | "changed" | "off";
  details: { email: string; name: string; property: string; town: string; date: string; start: string; end: string };
  host: string; reply_to: string; zone: string;
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
const icsText = (s: string) => s.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");
/** Names in quotes can't hold quotes or line breaks. */
const icsName = (s: string) => `"${oneLine(s).replace(/"/g, "'")}"`;
const utc = (at: string | Date) => new Date(at).toISOString().replace(/[-:]|\.\d+/g, "");
/** Calendar files want lines of 75 bytes or fewer. */
function fold(line: string) {
  let out = "", size = 0;
  for (const c of line) {
    const n = new TextEncoder().encode(c).length;
    if (size + n > 74) { out += "\r\n "; size = 1; }
    out += c; size += n;
  }
  return out;
}

const clock = (at: string, zone: string) =>
  formatTime(new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit" }).format(new Date(at)));

export function invite(m: JobMail, link: string, from: string, now = new Date()): { method: "REQUEST" | "CANCEL"; content: string } {
  const off = m.kind === "off", d = m.details, host = oneLine(m.host) || "Your host";
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Host Tracker//Cleans//EN", `METHOD:${off ? "CANCEL" : "REQUEST"}`,
    "BEGIN:VEVENT",
    `UID:${m.clean_id}.${m.cleaner_id}@host-tracker`,
    `SEQUENCE:${m.seq}`,
    `DTSTAMP:${utc(now)}`, `DTSTART:${utc(d.start)}`, `DTEND:${utc(d.end)}`,
    `SUMMARY:${icsText(`Clean: ${oneLine(d.property)}`)}`,
    ...(d.town ? [`LOCATION:${icsText(oneLine(`${d.property}, ${d.town}`))}`] : []),
    `DESCRIPTION:${icsText(off ? "This clean is no longer yours." : `Checklist and how to get in: ${link}`)}`,
    `ORGANIZER;CN=${icsName(host)}:mailto:${from}`,
    `ATTENDEE;CN=${icsName(d.name)};ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${d.email}`,
    `STATUS:${off ? "CANCELLED" : "CONFIRMED"}`, "TRANSP:OPAQUE",
    ...(off ? [] : ["BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsText(`Clean: ${oneLine(d.property)}`)}`, "TRIGGER:-PT2H", "END:VALARM"]),
    "END:VEVENT", "END:VCALENDAR",
  ];
  return { method: off ? "CANCEL" : "REQUEST", content: lines.map(fold).join("\r\n") + "\r\n" };
}

export function words(m: JobMail, link: string) {
  const d = m.details, host = oneLine(m.host) || "your host", place = oneLine(d.property), day = niceDate(d.date);
  const where = d.town ? `${place}, ${oneLine(d.town)}` : place;
  const time = `${clock(d.start, m.zone)} to ${clock(d.end, m.zone)}`;
  const top = m.kind === "new" ? `You're booked to clean ${place}.` : m.kind === "changed" ? `The details of your clean at ${place} have changed.` : `Your clean at ${place} is off. You don't need to do anything.`;
  const foot = m.kind === "off" ? "The calendar invite is cancelled too." : `The calendar invite is attached. Your checklist and how to get in open on the day. Can't make it? Say so on the job page and ${host} will find someone else.`;
  const subject = `${m.kind === "new" ? "You're booked" : m.kind === "changed" ? "Changed" : "Cancelled"}: ${place}, ${day}`;
  const text = [`Hi ${oneLine(d.name)},`, top, `${where}\n${day}, ${time}`, ...(m.kind === "off" ? [] : [`See the job and confirm: ${link}`]), foot, m.host ? host : ""].filter(Boolean).join("\n\n");
  const html = `<div style="font-family:system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;font-size:16px;line-height:1.5;color:#12343b;max-width:480px;margin:0 auto;padding:16px">
<p>Hi ${esc(oneLine(d.name))},</p><p>${esc(top)}</p>
<div style="border:1px solid #d9e4e4;border-radius:14px;padding:14px 16px;margin:16px 0"><b>${esc(where)}</b><br>${esc(`${day}, ${time}`)}</div>
${m.kind === "off" ? "" : `<p><a href="${esc(link)}" style="display:inline-block;background:#0d6470;color:#fff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:99px">See the job and confirm</a></p>`}
<p style="color:#4d676c;font-size:14px">${esc(foot)}</p>${m.host ? `<p>${esc(host)}</p>` : ""}</div>`;
  return { subject, text, html };
}

export type Late = { id: string; home: string; date: string; cleaner: string; cleaner_email: string; host: string; host_email: string };
/** What goes out when a report is a day late. */
export function lateWords(x: Late, base: string) {
  const place = oneLine(x.home), day = niceDate(x.date), who = oneLine(x.cleaner), host = oneLine(x.host);
  const mail = (subject: string, hi: string, body: string, label: string, link: string) => ({
    subject, text: [`Hi ${hi || "there"},`, body, `${label}: ${link}`].join("\n\n"),
    html: `<div style="font-family:system-ui,-apple-system,'Segoe UI',Roboto,Arial,sans-serif;font-size:16px;line-height:1.5;color:#12343b;max-width:480px;margin:0 auto;padding:16px">
<p>Hi ${esc(hi || "there")},</p><p>${esc(body)}</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#0d6470;color:#fff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:99px">${esc(label)}</a></p></div>`,
  });
  return {
    host: mail(`No cleaning report yet: ${place}, ${day}`, host, `${who} hasn't sent a report for the clean at ${place} on ${day}. We've sent them a reminder. If you don't need one, tap "I don't need it" on the Cleaning page.`, "Open Cleaning", `${base}/cleaning`),
    cleaner: mail(`Report needed: ${place}, ${day}`, who, `Your report for the clean at ${place} on ${day} hasn't been sent yet. It only takes a minute${host ? `, and ${host} is waiting on it` : ""}.`, "Send your report", `${base}/jobs/${x.id}#close`),
  };
}
