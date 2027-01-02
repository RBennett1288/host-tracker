"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isDate, niceDate, todayIn } from "@/lib/dates";
import { readSettings, type SettingsForm } from "@/lib/region";
import { cleanTicks, isComms, isCondition, type Comms, type Condition } from "@/lib/review";
import { rowToStay, type BookingRow } from "@/lib/stays";
import { readPolicy, type PolicyForm } from "@/lib/cancel";
import { readTemplate, type Info, type TemplateForm } from "@/lib/messages";
import { mailReady, sendTest } from "@/lib/mailer";
import { readJob, readStarters, readTask, type Claim, type JobForm, type StarterPick, type TaskForm } from "@/lib/upkeep";
import { pushSoon } from "@/lib/push";
import { runSync } from "@/lib/sync";
import { siteUrl, tellCleaners } from "@/lib/tell";
import { myWorkspaces, rememberWorkspace } from "@/lib/workspace";
import { gmailScript } from "@/lib/gmailScript";

// Everything a host can tap on the dashboard and property pages. Row-level security
// in the database decides what each person may touch; the checks here give clear messages.

export type Result = { error?: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FAILED = "That didn't save. Check your connection and try again.";
const isId = (x: unknown): x is string => typeof x === "string" && UUID.test(x);
const text = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
/** A typed number, null when left blank, undefined when it isn't one. */
function number(x: unknown, max: number, whole = false, min = 0): number | null | undefined {
  const t = text(x, 20);
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= min && n <= max && (!whole || Number.isInteger(n)) ? n : undefined;
}

async function mine() {
  const { supabase, userId, email, workspace: w } = await myWorkspaces();
  return { supabase, userId, email, w, ws: w?.id as string, today: todayIn(w?.time_zone ?? "Australia/Sydney") };
}
// Someone who runs two hosts' homes may have an old tab open on the other one.
const MOVED = "You've since switched to another host's homes. Refresh this page first.";

type Outcome = { error: { code: string; message: string } | null; data?: unknown[] | null };
/** Every write asks for its rows back, so "nothing matched" counts as a failure too. */
function finish(what: string, { error, data }: Outcome): Result {
  if (error || !data?.length) {
    console.error(what, "failed", error?.code, error?.message ?? "no row");
    return { error: FAILED };
  }
  revalidatePath("/", "layout");
  return {};
}

// ---- calendar links going out

/** Swaps in a fresh link, so the old one stops working. The database makes the key. */
export async function newCalendarLink(home: string, site: string, on: string): Promise<Result> {
  const { supabase, ws } = await mine();
  if (on !== ws) return { error: MOVED };
  if (!isId(home) || !["airbnb", "booking", "stayz", "other"].includes(site)) return { error: FAILED };
  const old = await supabase.from("calendar_links").delete().eq("workspace_id", ws).eq("property_id", home).eq("platform", site);
  if (old.error) return finish("newCalendarLink", old);
  return finish("newCalendarLink", await supabase.from("calendar_links").insert({ workspace_id: ws, property_id: home, platform: site }).select("platform"));
}

// ---- bookings

export type BookingForm = {
  id?: string; propertyId: string; name: string; checkin: string; checkout: string;
  guests: string; payout: string; dog: boolean; notes: string; host: boolean; cleanerId: string;
};

/** Another real stay on any of these nights. */
async function clash(supabase: Awaited<ReturnType<typeof mine>>["supabase"], home: string, checkin: string, checkout: string, not?: string) {
  let q = supabase.from("bookings").select("*").eq("property_id", home).is("cancelled_at", null).eq("hidden", false).lt("checkin", checkout).gt("checkout", checkin);
  if (not) q = q.neq("id", not);
  const other = (await q.limit(1)).data?.[0] as BookingRow | undefined;
  return other && rowToStay({ ...other, cleans: null });
}

export async function saveBooking(f: BookingForm): Promise<Result> {
  const { supabase, ws } = await mine();
  if (!isId(f.propertyId) || (f.id && !isId(f.id))) return { error: FAILED };
  const guests = number(f.guests, 99, true, 1), payout = number(f.payout, 9999999);
  if (guests === undefined) return { error: "Check the number of guests." };
  if (payout === undefined) return { error: "Check the payout amount." };
  const details = { guest_name: text(f.name, 120), guests, payout, dog: f.dog === true, notes: text(f.notes, 2000) };

  let source = "manual";
  if (f.id) {
    const old = await supabase.from("bookings").select("source").eq("id", f.id).maybeSingle();
    if (!old.data) return { error: FAILED };
    source = old.data.source;
  }
  // Imported stays get their dates from the calendar, so only the extras can change. Booking.com
  // is the exception: it shares taken nights, not guests, so the host may know better.
  if (source === "booking" && isDate(f.checkin) && isDate(f.checkout)) {
    await tellCleaners(supabase, ws);
    const set = await supabase.rpc("set_stay_dates", { stay: f.id, new_in: f.checkin, new_out: f.checkout });
    if (set.error) return finish("saveBooking", set);
    const wrong: Record<string, string> = {
      gone: "That booking has changed since you opened it. Close it and try again.",
      dates: "Check-out needs to be after check-in.",
      clash: "Another booking already has some of those nights.",
      open: "Booking.com doesn't show all of those nights as taken. If the guest has changed their stay, it can take an hour or two to come through.",
    };
    if (set.data) return { error: wrong[set.data as string] ?? FAILED };
  }
  if (source !== "manual") {
    return finish("saveBooking", await supabase.from("bookings").update(details).eq("id", f.id!).select("id"));
  }

  if (!details.guest_name) return { error: "Add the guest's name." };
  if (!isDate(f.checkin) || !isDate(f.checkout)) return { error: "Pick the check-in and check-out dates." };
  if (f.checkout <= f.checkin) return { error: "Check-out needs to be after check-in." };
  if (Date.parse(f.checkout) - Date.parse(f.checkin) > 400 * 864e5) return { error: "That stay is too long. Check the dates." };
  const s = await clash(supabase, f.propertyId, f.checkin, f.checkout, f.id);
  if (s) return { error: `Those dates clash with ${s.name}, ${niceDate(s.checkin)} to ${niceDate(s.checkout)}. If it's the same guest, open that booking and edit it.` };

  const row = { ...details, checkin: f.checkin, checkout: f.checkout };
  await tellCleaners(supabase, ws);
  if (f.id) return finish("saveBooking", await supabase.from("bookings").update(row).eq("id", f.id).select("id"));
  const made = await supabase.from("bookings")
    .insert({ ...row, workspace_id: ws, property_id: f.propertyId, acked_at: new Date().toISOString() }).select("id");
  if (!made.error && made.data[0] && (f.host || f.cleanerId)) {
    const who = await setCleaner(made.data[0].id, f.host, f.cleanerId || null);
    if (who.error) { revalidatePath("/", "layout"); return { error: "The booking is saved, but not who's cleaning. Pick them on the booking." }; }
  }
  return finish("saveBooking", made);
}

export async function deleteBooking(id: string): Promise<Result> {
  const { supabase, ws } = await mine();
  if (!isId(id)) return { error: FAILED };
  await tellCleaners(supabase, ws);
  return finish("deleteBooking", await supabase.from("bookings").delete().eq("id", id).eq("source", "manual").select("id"));
}

export async function hideBooking(id: string, hidden: boolean): Promise<Result> {
  const { supabase, ws } = await mine();
  if (!isId(id)) return { error: FAILED };
  await tellCleaners(supabase, ws);
  return finish("hideBooking", await supabase.from("bookings").update({ hidden: hidden === true }).eq("id", id).select("id"));
}

// ---- cancellations

const TYPED = "Type the amount as a number, like 250.";

/** Cancels a booking the host typed in. Ones from a booking site follow its calendar instead. */
export async function cancelBooking(id: string, kept: string, paid: boolean): Promise<Result> {
  const { supabase, ws, today } = await mine();
  if (!isId(id)) return { error: FAILED };
  const amount = number(kept, 9999999);
  if (amount === undefined) return { error: TYPED };
  const old = await supabase.from("bookings").select("paid_on, cleans(done_at)").eq("id", id).eq("source", "manual").is("cancelled_at", null).gte("checkout", today).maybeSingle();
  if (!old.data) return { error: old.error ? FAILED : "That booking has changed. Refresh the page and look again." };
  if ([old.data.cleans].flat().some((c) => c?.done_at)) return { error: "This stay has already been cleaned, so it can't be cancelled." };
  await tellCleaners(supabase, ws);
  return finish("cancelBooking", await supabase.from("bookings")
    .update({ cancelled_at: new Date().toISOString(), kept: amount ?? 0, paid_on: paid === true ? old.data.paid_on ?? today : null })
    .eq("id", id).eq("source", "manual").is("cancelled_at", null).select("id"));
}

/** What the host keeps from a stay that's already cancelled. */
export async function saveKept(id: string, kept: string, paid: boolean): Promise<Result> {
  const { supabase, today } = await mine();
  if (!isId(id)) return { error: FAILED };
  const amount = number(kept, 9999999);
  if (amount === undefined) return { error: TYPED };
  const old = await supabase.from("bookings").select("paid_on").eq("id", id).not("cancelled_at", "is", null).maybeSingle();
  if (!old.data) return { error: old.error ? FAILED : "That booking has changed. Refresh the page and look again." };
  return finish("saveKept", await supabase.from("bookings").update({ kept: amount ?? 0, paid_on: paid === true ? old.data.paid_on ?? today : null })
    .eq("id", id).not("cancelled_at", "is", null).select("id"));
}

/** For a booking cancelled by mistake. */
export async function restoreBooking(id: string): Promise<Result> {
  const { supabase, ws } = await mine();
  if (!isId(id)) return { error: FAILED };
  const old = await supabase.from("bookings").select("property_id, checkin, checkout").eq("id", id).eq("source", "manual").not("cancelled_at", "is", null).maybeSingle();
  if (!old.data) return { error: old.error ? FAILED : "That booking has changed. Refresh the page and look again." };
  const s = await clash(supabase, old.data.property_id, old.data.checkin, old.data.checkout, id);
  if (s) return { error: `Those dates are now taken by ${s.name}, ${niceDate(s.checkin)} to ${niceDate(s.checkout)}.` };
  await tellCleaners(supabase, ws);
  return finish("restoreBooking", await supabase.from("bookings").update({ cancelled_at: null }).eq("id", id).eq("source", "manual").select("id"));
}

export async function savePolicy(f: PolicyForm, on: string): Promise<Result> {
  const { supabase, ws } = await mine();
  if (on !== ws) return { error: MOVED };
  const r = readPolicy(f);
  if ("error" in r) return r;
  const { rules, cleanBack, note, airbnb, airbnbLong } = r.policy;
  return finish("savePolicy", await supabase.from("cancel_policies").upsert({ workspace_id: ws, rules, clean_back: cleanBack, note, airbnb, airbnb_long: airbnbLong }).select("workspace_id"));
}

export async function ackBooking(id: string): Promise<Result> {
  const { supabase } = await mine();
  if (!isId(id)) return { error: FAILED };
  return finish("ackBooking", await supabase.from("bookings").update({ acked_at: new Date().toISOString() }).eq("id", id).select("id"));
}

export async function setPaid(id: string, paid: boolean): Promise<Result> {
  const { supabase, today } = await mine();
  if (!isId(id)) return { error: FAILED };
  return finish("setPaid", await supabase.from("bookings").update({ paid_on: paid ? today : null }).eq("id", id).select("id"));
}

// ---- cleans

export async function setCleaner(bookingId: string, host: boolean, cleanerId: string | null): Promise<Result> {
  const { supabase, ws } = await mine();
  if (!isId(bookingId) || (cleanerId !== null && !isId(cleanerId))) return { error: FAILED };
  await tellCleaners(supabase, ws);
  return finish("setCleaner", await supabase.from("cleans").update({ host_cleans: host === true, cleaner_id: cleanerId }).eq("booking_id", bookingId).select("id"));
}

export async function finishClean(bookingId: string, done: boolean): Promise<Result> {
  const { supabase } = await mine();
  if (!isId(bookingId)) return { error: FAILED };
  return finish("finishClean", await supabase.from("cleans").update({ done_at: done ? new Date().toISOString() : null }).eq("booking_id", bookingId).select("id"));
}

/** Adds a job to the end of one of the property's checklists. */
export async function addChecklistItem(propertyId: string, kind: "quick" | "deep", section: string, body: string): Promise<Result> {
  const { supabase, ws } = await mine();
  if (!isId(propertyId) || (kind !== "quick" && kind !== "deep") || !text(section, 60)) return { error: FAILED };
  if (!text(body, 200)) return { error: "Type the job first." };
  return finish("addChecklistItem", await supabase.from("checklist_items").insert({ workspace_id: ws, property_id: propertyId, kind, section: text(section, 60), body: text(body, 200) }).select("id"));
}

/** What cleaners see the host called. */
export async function saveHostName(name: string, on: string): Promise<Result> {
  const { supabase, ws } = await mine();
  if (on !== ws) return { error: MOVED };
  if (!text(name, 80)) return { error: "Type your name first." };
  return finish("saveHostName", await supabase.from("workspaces").update({ host_name: text(name, 80) }).eq("id", ws).select("id"));
}

export async function ackCloseout(cleanId: string): Promise<Result> {
  const { supabase } = await mine();
  if (!isId(cleanId)) return { error: FAILED };
  return finish("ackCloseout", await supabase.from("closeouts").update({ acked_at: new Date().toISOString() }).eq("clean_id", cleanId).select("clean_id"));
}

/** The host doesn't need a report for this clean, so the reminder goes away. */
export async function skipReport(bookingId: string): Promise<Result> {
  const { supabase } = await mine();
  if (!isId(bookingId)) return { error: FAILED };
  return finish("skipReport", await supabase.from("cleans").update({ report_off: true }).eq("booking_id", bookingId).select("id"));
}

/** A review the host has checked. Done means posted, or they chose to skip it. */
export async function saveReview(bookingId: string, f: { condition: Condition; ticks: string[]; comms: Comms; body: string; done: boolean }): Promise<Result> {
  const { supabase, ws } = await mine();
  if (!isId(bookingId) || !isCondition(f.condition) || !isComms(f.comms)) return { error: FAILED };
  const now = new Date().toISOString();
  return finish("saveReview", await supabase.from("guest_reviews").upsert({
    booking_id: bookingId, workspace_id: ws, guest_condition: f.condition, guest_ticks: cleanTicks(f.ticks), communication: f.comms,
    body: text(f.body, 1000), done_at: f.done === true ? now : null, updated_at: now,
  }).select("booking_id"));
}

// ---- messages to guests

export async function saveTemplate(f: TemplateForm, on: string): Promise<Result> {
  const { supabase, ws } = await mine();
  if (on !== ws) return { error: MOVED };
  if (f.id && !isId(f.id)) return { error: FAILED };
  const r = readTemplate(f);
  if ("error" in r) return r;
  const table = supabase.from("message_templates");
  return finish("saveTemplate", f.id ? await table.update(r.row).eq("id", f.id).eq("workspace_id", ws).select("id") : await table.insert({ ...r.row, workspace_id: ws }).select("id"));
}

export async function deleteTemplate(id: string): Promise<Result> {
  const { supabase } = await mine();
  if (!isId(id)) return { error: FAILED };
  return finish("deleteTemplate", await supabase.from("message_templates").delete().eq("id", id).select("id"));
}

/** Only notes that it's dealt with. The app never sends anything to a guest itself. */
export async function markMessage(bookingId: string, templateId: string, about: string, skipped: boolean): Promise<Result> {
  const { supabase, ws } = await mine();
  if (!isId(bookingId) || !isId(templateId) || !isDate(about)) return { error: FAILED };
  return finish("markMessage", await supabase.from("message_log").upsert({
    booking_id: bookingId, template_id: templateId, workspace_id: ws, for_date: about, skipped: skipped === true, sent_at: new Date().toISOString(),
  }).select("booking_id"));
}

export async function unmarkMessage(bookingId: string, templateId: string): Promise<Result> {
  const { supabase } = await mine();
  if (!isId(bookingId) || !isId(templateId)) return { error: FAILED };
  return finish("unmarkMessage", await supabase.from("message_log").delete().eq("booking_id", bookingId).eq("template_id", templateId).select("booking_id"));
}

export async function saveGuestInfo(propertyId: string, f: Info): Promise<Result> {
  const { supabase, ws } = await mine();
  if (!isId(propertyId)) return { error: FAILED };
  return finish("saveGuestInfo", await supabase.from("guest_info").upsert({
    property_id: propertyId, workspace_id: ws, address: text(f.address, 200), getting_in: text(f.getting_in, 1000), wifi_name: text(f.wifi_name, 80),
    wifi_password: text(f.wifi_password, 80), parking: text(f.parking, 500), good_to_know: text(f.good_to_know, 1000),
  }).select("property_id"));
}

export async function saveSettings(f: SettingsForm, on: string): Promise<Result> {
  const { supabase, ws } = await mine();
  if (on !== ws) return { error: MOVED };
  const r = readSettings(f);
  if ("error" in r) return r;
  return finish("saveSettings", await supabase.from("workspaces").update(r.row).eq("id", ws).select("id"));
}

// ---- team

export async function addCleaner(name: string, address: string, homes: string[], on: string): Promise<Result> {
  const { supabase, ws } = await mine();
  const who = text(name, 80), to = text(address, 254).toLowerCase();
  if (on !== ws) return { error: MOVED };
  if (!who) return { error: "Type their name first." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return { error: "That email address doesn't look right." };
  if (!Array.isArray(homes) || homes.length > 200 || !homes.every(isId)) return { error: FAILED };
  if (!homes.length) return { error: "Tick at least one home they clean." };
  const { data: last } = await supabase.from("cleaners").select("position").eq("workspace_id", ws).order("position", { ascending: false }).limit(1);
  const made = await supabase.from("cleaners").insert({ workspace_id: ws, name: who, email: to, position: (last?.[0]?.position ?? -1) + 1 }).select("id");
  if (made.error?.code === "23505") return { error: "Someone with that email is already one of your cleaners." };
  if (made.error || !made.data[0]) return finish("addCleaner", made);
  const id = made.data[0].id;
  const linked = await supabase.from("cleaner_properties").insert([...new Set(homes)].map((property_id) => ({ workspace_id: ws, cleaner_id: id, property_id }))).select("property_id");
  // Without their homes they'd be half added, so take them off again.
  if (linked.error) await supabase.from("cleaners").delete().eq("id", id);
  return finish("addCleaner", linked);
}

/** Only the owner can do this; the database checks. */
export async function addManager(name: string, address: string, on: string): Promise<Result> {
  const { supabase, ws, email } = await mine();
  const who = text(name, 80), to = text(address, 254).toLowerCase();
  if (on !== ws) return { error: MOVED };
  if (!who) return { error: "Type their name first." };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return { error: "That email address doesn't look right." };
  if (to === email.toLowerCase()) return { error: "That's your own email. You can already see everything." };
  const made = await supabase.from("managers").insert({ workspace_id: ws, name: who, email: to }).select("id");
  if (made.error?.code === "23505") return { error: "They're already on the list." };
  return finish("addManager", made);
}

export async function removeManager(id: string): Promise<Result> {
  const { supabase } = await mine();
  if (!isId(id)) return { error: FAILED };
  return finish("removeManager", await supabase.from("managers").delete().eq("id", id).select("id"));
}

export async function joinAsManager(invite: string): Promise<Result> {
  const { supabase } = await mine();
  if (!isId(invite)) return { error: FAILED };
  const { data, error } = await supabase.rpc("accept_manager", { invite });
  if (error) {
    console.error("accept_manager failed", error.code, error.message);
    return { error: FAILED };
  }
  if (!data) return { error: "This invite has changed. Ask for a new one." };
  await rememberWorkspace(data as string);
  redirect("/");
}

/** Shows another host's homes. Only ones this person runs are ever offered or loaded. */
export async function switchHost(form: FormData) {
  const ws = form.get("ws");
  if (isId(ws)) await rememberWorkspace(ws);
  redirect("/");
}

export async function testEmail(): Promise<Result> {
  const { userId, email, w } = await mine();
  if (!mailReady || !w) return { error: "Emails aren't switched on yet." };
  const name = w.owner_id === userId ? w.host_name : w.managers.find((m) => m.user_id === userId)?.name ?? "";
  const error = await sendTest({ name, email, host: w.host_name, zone: w.time_zone }, await siteUrl());
  return error ? { error } : {};
}

// ---- calendars

export async function syncNow(): Promise<Result & { ok?: number; failed?: number }> {
  const { supabase, ws } = await mine();
  const { data: token, error } = await supabase.rpc("sync_begin", { ws });
  if (error) {
    console.error("sync_begin failed", error.code, error.message);
    return { error: "We couldn't check your calendars just now." };
  }
  try {
    const result = await runSync(supabase, token as string);
    pushSoon();
    await tellCleaners(supabase, ws);
    revalidatePath("/", "layout");
    return result;
  } catch (e) {
    console.error("syncNow failed", (e as Error).message);
    return { error: "We couldn't check your calendars just now." };
  }
}

/** A fresh key for the Gmail helper, wrapped in the script to paste. The key is shown this once. */
export async function makeHelper(): Promise<Result & { script?: string }> {
  const { supabase, ws } = await mine();
  const { data: key, error } = await supabase.rpc("mail_key", { ws });
  if (error) {
    console.error("mail_key failed", error.code, error.message);
    return { error: "We couldn't make your helper just now. Try again in a minute." };
  }
  return { script: gmailScript(await siteUrl(), key as string) };
}

/** The host confirms the key their Google script made. Until then it opens nothing. */
export async function connectGmail(key: string, on: string): Promise<Result> {
  const { supabase, w, ws } = await mine();
  if (!w || on !== ws) return { error: MOVED };
  if (typeof key !== "string" || !/^[0-9a-f-]{72}$/.test(key)) return { error: "That link isn't complete. Tap Connect Gmail and try again." };
  const { error } = await supabase.rpc("mail_connect", { key, ws });
  if (error) {
    console.error("mail_connect failed", error.code); // never the key
    return { error: error.code === "23505" ? "This Gmail is already filling in names for another host's homes. Disconnect it there first." : "We couldn't connect it just now. Try again in a minute." };
  }
  revalidatePath("/gmail");
  return {};
}

export async function disconnectGmail(on: string): Promise<Result> {
  const { supabase, w, ws } = await mine();
  if (!w || on !== ws) return { error: MOVED };
  const { error } = await supabase.rpc("mail_disconnect", { ws });
  if (error) {
    console.error("mail_disconnect failed", error.code, error.message);
    return { error: FAILED };
  }
  revalidatePath("/gmail");
  return {};
}

// ---- laundry

export async function addLaundry(f: { propertyId: string; label: string; bags: string; items: string; sentOn: string; dueOn: string; cost: string }): Promise<Result> {
  const { supabase, ws, today } = await mine();
  const bags = number(f.bags, 99, true, 1), cost = number(f.cost, 99999);
  if (!isId(f.propertyId)) return { error: FAILED };
  if (!text(f.label, 120)) return { error: "Say which guest or clean it's from." };
  if (!bags) return { error: "Check the number of bags." };
  if (cost === undefined) return { error: "Check the cost." };
  if (!isDate(f.sentOn) || !isDate(f.dueOn)) return { error: "Pick the pickup and back-by dates." };
  if (f.dueOn < f.sentOn) return { error: "The back-by date is before the pickup." };
  return finish("addLaundry", await supabase.from("laundry").insert({
    workspace_id: ws, property_id: f.propertyId, label: text(f.label, 120), bags, cost,
    items: text(f.items, 300) || "Linen and towels", sent_on: f.sentOn, due_on: f.dueOn, status: f.sentOn > today ? "booked" : "out",
  }).select("id"));
}

export async function moveLaundry(id: string, to: "out" | "back"): Promise<Result> {
  const { supabase, today } = await mine();
  if (!isId(id) || (to !== "out" && to !== "back")) return { error: FAILED };
  return finish("moveLaundry", await supabase.from("laundry").update(to === "out" ? { status: to, sent_on: today } : { status: to }).eq("id", id).select("id"));
}

// ---- maintenance

export async function saveTask(f: TaskForm, on: string): Promise<Result> {
  const { supabase, ws, today } = await mine();
  if (on !== ws) return { error: MOVED };
  if (!isId(f.propertyId) || (f.id && !isId(f.id))) return { error: FAILED };
  const row = readTask(f, today);
  if (typeof row === "string") return { error: row };
  if (f.id) return finish("saveTask", await supabase.from("upkeep_tasks").update({ ...row, property_id: f.propertyId }).eq("id", f.id).select("id"));
  const made = await supabase.from("upkeep_tasks").insert({ ...row, workspace_id: ws, property_id: f.propertyId }).select("id");
  if (made.error || !made.data[0] || !f.last) return finish("saveTask", made);
  const log = await supabase.from("upkeep_log").insert({ workspace_id: ws, task_id: made.data[0].id, done_on: f.last }).select("id");
  if (log.error) await supabase.from("upkeep_tasks").delete().eq("id", made.data[0].id); // all or nothing
  return finish("saveTask", log);
}

/** Adds ticked jobs from the ready-made list, skipping any a home already has. */
export async function addStarters(homes: string[], list: StarterPick[], on: string): Promise<Result> {
  const { supabase, ws, today } = await mine();
  if (on !== ws) return { error: MOVED };
  if (!Array.isArray(homes) || !homes.length || homes.length > 200 || !homes.every(isId)) return { error: FAILED };
  const picked = readStarters(list, today);
  if (typeof picked === "string") return { error: picked };
  const had = await supabase.from("upkeep_tasks").select("property_id, title").eq("workspace_id", ws);
  if (had.error) return finish("addStarters", had);
  const key = (home: string, title: string) => home + title.toLowerCase(), have = new Set(had.data.map((x) => key(x.property_id, x.title)));
  const rows = [...new Set(homes)].flatMap((h) => picked.filter((x) => !have.has(key(h, x.title))).map((x) => ({ ...x, workspace_id: ws, property_id: h })));
  if (!rows.length) return { error: "Those jobs are already on your list." };
  return finish("addStarters", await supabase.from("upkeep_tasks").insert(rows).select("id"));
}

export async function finishTask(id: string, done: string): Promise<Result> {
  const { supabase, today } = await mine();
  if (!isId(id)) return { error: FAILED };
  if (!isDate(done) || done > today) return { error: "Pick today or an earlier date." };
  const { data, error } = await supabase.rpc("finish_upkeep", { task: id, done });
  return finish("finishTask", { error, data: data ? [data] : null });
}

export async function undoTask(id: string): Promise<Result> {
  const { supabase } = await mine();
  if (!isId(id)) return { error: FAILED };
  const { data, error } = await supabase.rpc("undo_upkeep", { task: id });
  return finish("undoTask", { error, data: data ? [data] : null });
}

export async function deleteTask(id: string): Promise<Result> {
  const { supabase } = await mine();
  if (!isId(id)) return { error: FAILED };
  return finish("deleteTask", await supabase.from("upkeep_tasks").delete().eq("id", id).select("id"));
}

export async function saveJob(f: JobForm, on: string): Promise<Result> {
  const { supabase, ws, today } = await mine();
  if (on !== ws) return { error: MOVED };
  if (!isId(f.propertyId) || (f.id && !isId(f.id)) || (f.bookingId && !isId(f.bookingId))) return { error: FAILED };
  const row = readJob(f);
  if (typeof row === "string") return { error: row };
  if (f.bookingId) {
    const stay = await supabase.from("bookings").select("id").eq("id", f.bookingId).eq("property_id", f.propertyId);
    if (stay.error || !stay.data.length) return { error: "That guest's booking has gone. Refresh the page and pick again." };
  }
  const all = { ...row, property_id: f.propertyId, booking_id: f.bookingId || null };
  if (!f.id) return finish("saveJob", await supabase.from("extra_jobs").insert({ ...all, workspace_id: ws, logged_on: today, done_on: f.done ? today : null, claim: f.claim ? "todo" : "none" }).select("id"));
  // Editing keeps how far the claim and the job have got.
  const { data: old } = await supabase.from("extra_jobs").select("claim, done_on").eq("id", f.id);
  if (!old?.[0]) return { error: FAILED };
  const claim = !f.claim ? "none" : old[0].claim === "none" ? "todo" : old[0].claim;
  return finish("saveJob", await supabase.from("extra_jobs").update({ ...all, claim, done_on: f.done ? old[0].done_on ?? today : null, ...(claim === "none" && { claim_got: null, claim_on: null }) }).eq("id", f.id).select("id"));
}

export async function finishJob(id: string, done: boolean): Promise<Result> {
  const { supabase, today } = await mine();
  if (!isId(id)) return { error: FAILED };
  return finish("finishJob", await supabase.from("extra_jobs").update({ done_on: done ? today : null }).eq("id", id).select("id"));
}

export async function setClaim(id: string, claim: Claim, got: string): Promise<Result> {
  const { supabase, today } = await mine();
  if (!isId(id) || !["none", "todo", "asked", "paid", "refused"].includes(claim)) return { error: FAILED };
  const paid = claim === "paid" ? number(got, 1e6) : null;
  if (claim === "paid" && paid == null) return { error: "Type how much they paid." };
  return finish("setClaim", await supabase.from("extra_jobs").update({ claim, claim_got: paid, claim_on: claim === "none" || claim === "todo" ? null : today }).eq("id", id).select("id"));
}

export async function deleteJob(id: string): Promise<Result> {
  const { supabase } = await mine();
  if (!isId(id)) return { error: FAILED };
  return finish("deleteJob", await supabase.from("extra_jobs").delete().eq("id", id).select("id"));
}

// ---- lists on the Property tab

const TABLES = ["laundry", "list_items", "access_codes", "stock_items", "checklist_items"] as const;
export async function removeRow(table: (typeof TABLES)[number], id: string): Promise<Result> {
  const { supabase } = await mine();
  if (!TABLES.includes(table) || !isId(id)) return { error: FAILED };
  return finish("removeRow", await supabase.from(table).delete().eq("id", id).select("id"));
}

const KINDS = ["reminder", "buy", "wish"] as const;
export type ListKind = (typeof KINDS)[number];

export async function addListItem(propertyId: string, kind: ListKind, body: string): Promise<Result> {
  const { supabase, ws } = await mine();
  if (!isId(propertyId) || !KINDS.includes(kind)) return { error: FAILED };
  if (!text(body, 500)) return { error: "Type something first." };
  return finish("addListItem", await supabase.from("list_items").insert({ workspace_id: ws, property_id: propertyId, kind, body: text(body, 500) }).select("id"));
}

export async function changeListItem(id: string, change: { done?: boolean; kind?: ListKind }): Promise<Result> {
  const { supabase } = await mine();
  if (!isId(id) || (change.kind && !KINDS.includes(change.kind))) return { error: FAILED };
  const row = { ...(change.done !== undefined && { done_at: change.done ? new Date().toISOString() : null }), ...(change.kind && { kind: change.kind }) };
  return finish("changeListItem", await supabase.from("list_items").update(row).eq("id", id).select("id"));
}

export async function clearBought(propertyId: string): Promise<Result> {
  const { supabase } = await mine();
  if (!isId(propertyId)) return { error: FAILED };
  return finish("clearBought", await supabase.from("list_items").delete().eq("property_id", propertyId).eq("kind", "buy").not("done_at", "is", null).select("id"));
}

export async function addCode(propertyId: string, label: string, code: string, note: string): Promise<Result> {
  const { supabase, ws } = await mine();
  if (!isId(propertyId)) return { error: FAILED };
  if (!text(label, 80)) return { error: "Give it a name, like Key lockbox." };
  return finish("addCode", await supabase.from("access_codes").insert({ workspace_id: ws, property_id: propertyId, label: text(label, 80), code: text(code, 40), note: text(note, 300) }).select("id"));
}

export type DoorForm = { everyStay: boolean; code: string; remindMonths: number; digits: number; cleanerChanges: boolean };
const goodCode = (code: string) => /^[0-9A-Za-z#*-]*$/.test(code);

/** One code for everyone, or a new one for every stay. */
export async function saveDoor(propertyId: string, f: DoorForm): Promise<Result> {
  const { supabase, ws } = await mine();
  const code = text(f.code, 20).replace(/\s/g, "");
  if (!isId(propertyId) || ![0, 3, 6, 12].includes(f.remindMonths) || ![4, 5, 6].includes(f.digits)) return { error: FAILED };
  if (!goodCode(code)) return { error: "Use only numbers and letters in the code." };
  if (!f.everyStay && !code) return { error: "Type the code first." };
  return finish("saveDoor", await supabase.from("door_codes").upsert({
    property_id: propertyId, workspace_id: ws, every_stay: f.everyStay === true, code, remind_months: f.remindMonths, digits: f.digits, cleaner_changes: f.cleanerChanges === true,
  }).select("property_id"));
}

/** A different code for one stay. It isn't on the lock until the host says so. */
export async function setStayCode(bookingId: string, typed: string): Promise<Result> {
  const { supabase } = await mine();
  const code = text(typed, 20).replace(/\s/g, "");
  if (!isId(bookingId)) return { error: FAILED };
  if (!code || !goodCode(code)) return { error: "Use only numbers and letters in the code." };
  return finish("setStayCode", await supabase.from("bookings").update({ door_code: code, door_set_at: null }).eq("id", bookingId).select("id"));
}

export async function codeOnLock(bookingId: string, on: boolean): Promise<Result> {
  const { supabase } = await mine();
  if (!isId(bookingId)) return { error: FAILED };
  return finish("codeOnLock", await supabase.from("bookings").update({ door_set_at: on ? new Date().toISOString() : null }).eq("id", bookingId).select("id"));
}

export async function addStock(propertyId: string, name: string, unit: string, low: string, have: string): Promise<Result> {
  const { supabase, ws } = await mine();
  const lowAt = number(low, 999, true), now = number(have, 999, true);
  if (!isId(propertyId)) return { error: FAILED };
  if (!text(name, 80)) return { error: "Name the item, like paper towel." };
  if (lowAt === undefined || now === undefined) return { error: "Use whole numbers for the counts." };
  return finish("addStock", await supabase.from("stock_items").insert({
    workspace_id: ws, property_id: propertyId, name: text(name, 80), unit: text(unit, 30), low: lowAt ?? 1, have: now ?? 0,
  }).select("id"));
}

export async function setStock(id: string, have: number): Promise<Result> {
  const { supabase } = await mine();
  if (!isId(id) || !Number.isInteger(have) || have < 0 || have > 999) return { error: FAILED };
  return finish("setStock", await supabase.from("stock_items").update({ have }).eq("id", id).select("id"));
}
