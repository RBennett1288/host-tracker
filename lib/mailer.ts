import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createTransport } from "nodemailer";
import { invite, lateWords, words, type JobMail, type Late } from "./jobMail";
import { reminderWords, type Reminder } from "./upkeep";

// Sends through an ordinary mailbox. SMTP_USER and SMTP_PASSWORD are set in Vercel;
// SMTP_HOST and SMTP_PORT only if it isn't Gmail.
const user = process.env.SMTP_USER?.trim() ?? "";
const host = process.env.SMTP_HOST?.trim() || "smtp.gmail.com";
const port = Number(process.env.SMTP_PORT || 465);
// Google shows app passwords with spaces that aren't part of them.
const pass = (process.env.SMTP_PASSWORD ?? "").replace(host === "smtp.gmail.com" ? /\s/g : /^\s+|\s+$/g, "");
export const mailReady = !!user && !!pass;

const LOGIN = "Email sign-in failed"; // the database knows this one (0008_team.sql)
const open = () => createTransport({
  host, port, secure: port === 465, requireTLS: port !== 465 && host !== "127.0.0.1", auth: { user, pass },
  connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000,
});

function send(box: ReturnType<typeof open>, m: JobMail, base: string) {
  const link = `${base}/jobs/${m.clean_id}`, { subject, text, html } = words(m, link);
  return box.sendMail({
    from: { name: m.host.trim() || "Host Tracker", address: user }, to: { name: m.details.name, address: m.details.email }, replyTo: m.reply_to,
    subject, text, html, icalEvent: { ...invite(m, link, user), filename: "clean.ics" },
  });
}

/** Sends whatever this workspace's cleaners need to hear about. */
export async function runMail(supabase: SupabaseClient, token: string, base: string) {
  if (!mailReady) return;
  const { data, error } = await supabase.rpc("job_mail_take", { token });
  if (error) return console.error("job_mail_take failed", error.code, error.message);
  const list = data as JobMail[];
  if (!list.length) return;
  const box = open();
  let locked = false;
  for (const m of list) {
    let problem = locked ? LOGIN : "";
    if (!locked) {
      try {
        await send(box, m, base);
      } catch (e) {
        // Addresses stay out of the logs.
        const code = (e as { code?: string }).code;
        console.error("job email failed", code);
        locked = code === "EAUTH";
        problem = locked ? LOGIN : "The email didn't go through";
      }
    }
    const saved = await supabase.rpc("job_mail_sent", { token, clean: m.clean_id, cleaner: m.cleaner_id, seq: m.seq, problem });
    if (saved.error) console.error("job_mail_sent failed", saved.error.code, saved.error.message);
  }
  box.close();
}

/** Tells the owner what maintenance is due within a week. One email for all of it. */
export async function runReminders(supabase: SupabaseClient, token: string, base: string) {
  if (!mailReady) return;
  const { data, error } = await supabase.rpc("upkeep_mail_take", { token });
  if (error) return console.error("upkeep_mail_take failed", error.code, error.message);
  const r = data as Reminder | null;
  if (!r) return;
  const box = open();
  try {
    await box.sendMail({ from: { name: "Host Tracker", address: user }, to: { name: r.name, address: r.email }, ...reminderWords(r, `${base}/maintenance`) });
  } catch (e) {
    // Not marked as sent, so it's tried again in a few hours.
    return console.error("maintenance email failed", (e as { code?: string }).code);
  } finally {
    box.close();
  }
  const saved = await supabase.rpc("upkeep_mail_sent", { token, ids: r.tasks.map((t) => t.id) });
  if (saved.error) console.error("upkeep_mail_sent failed", saved.error.code, saved.error.message);
}

/** A day after a clean with no report: a nudge for the cleaner, and a heads-up for the host. */
export async function runLate(supabase: SupabaseClient, token: string, base: string) {
  if (!mailReady) return;
  const { data, error } = await supabase.rpc("late_mail_take", { token });
  if (error) return console.error("late_mail_take failed", error.code, error.message);
  const list = (data ?? []) as Late[];
  if (!list.length) return;
  const box = open();
  for (const x of list) {
    const mail = lateWords(x, base);
    // One not going through shouldn't stop the other, or make it go twice.
    const [host, cleaner] = await Promise.allSettled([
      box.sendMail({ from: { name: "Host Tracker", address: user }, to: { name: x.host, address: x.host_email }, ...mail.host }),
      box.sendMail({ from: { name: x.host.trim() || "Host Tracker", address: user }, to: { name: x.cleaner, address: x.cleaner_email }, replyTo: x.host_email, ...mail.cleaner }),
    ]);
    for (const r of [host, cleaner]) if (r.status === "rejected") console.error("late report email failed", (r.reason as { code?: string }).code);
    // If neither went, it's tried again in a few hours.
    if (host.status === "rejected" && cleaner.status === "rejected") continue;
    const saved = await supabase.rpc("late_mail_sent", { token, clean: x.id });
    if (saved.error) console.error("late_mail_sent failed", saved.error.code, saved.error.message);
  }
  box.close();
}

/** A pretend job, sent to the person asking. */
export async function sendTest(to: { name: string; email: string; host: string; zone: string }, base: string): Promise<string> {
  const start = new Date(Date.now() + 864e5), box = open();
  start.setMinutes(0, 0, 0);
  try {
    await send(box, {
      clean_id: `test-${start.getTime()}`, cleaner_id: "test", seq: 1, kind: "new", host: to.host, reply_to: to.email, zone: to.zone,
      details: {
        email: to.email, name: to.name || "there", property: "Test House", town: "",
        date: new Intl.DateTimeFormat("en-CA", { timeZone: to.zone }).format(start), start: start.toISOString(), end: new Date(start.getTime() + 3 * 36e5).toISOString(),
      },
    }, base);
    return "";
  } catch (e) {
    const code = (e as { code?: string }).code;
    console.error("test email failed", code);
    return code === "EAUTH" ? "The email account didn't accept the password in Vercel. Make a new app password and paste it in again." : "The test didn't go through. Try again in a minute.";
  } finally {
    box.close();
  }
}
