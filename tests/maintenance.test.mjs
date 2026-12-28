// Maintenance and extra jobs. The last test needs a local Supabase, like privacy.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { sampleDraft, toPayload } from "../lib/setup.ts";
import { addDays, todayIn } from "../lib/dates.ts";
import { addMonths, claimDays, claimWords, dueText, EVERY, everyText, firstDue, isOpen, readJob, readStarters, readTask, reminderWords, schedule, STARTERS } from "../lib/upkeep.ts";

const T = "2027-01-10";
const form = { propertyId: "p", title: " Pest spray ", every: "6", last: "", due: "2027-07-10", who: "", phone: "", notes: "", remind: true };
const jobForm = { propertyId: "p", bookingId: "b", title: "Blind", notes: "", done: false, cost: "120.50", claim: true, amount: "" };

test("counts months the way people do", () => {
  assert.equal(addMonths("2027-01-31", 1), "2027-02-28");
  assert.equal(addMonths("2027-08-31", 6), "2028-02-29");
  assert.equal(addMonths("2026-12-15", 1), "2027-01-15");
  assert.equal(addMonths("2027-11-30", 13), "2028-12-30");
  assert.deepEqual([1, 3, 12, 24].map(everyText), ["Every month", "Every 3 months", "Every year", "Every 2 years"]);
});

test("sorts by what's due first", () => {
  const t = (id, n) => ({ id, title: id, due_on: addDays(T, n) });
  const s = schedule([t("far", 31), t("late", -3), t("near", 30)], T);
  assert.deepEqual([s.soon.map((x) => x.id), s.later.map((x) => x.id)], [["late", "near"], ["far"]]);
  assert.deepEqual([-3, -1, 0, 1, 90].map((n) => dueText(addDays(T, n), T)), ["Overdue by 3 days", "Overdue by 1 day", "Due today", "Due tomorrow", "Due in 3 months"]);
});

test("claims: what's still open, and Airbnb's 14 days", () => {
  const j = (claim, done_on = T) => ({ claim, done_on });
  assert.deepEqual([j("none"), j("todo"), j("asked"), j("paid"), j("refused"), j("paid", null)].map(isOpen), [false, true, true, false, false, true]);
  assert.equal(claimDays(j("todo"), { source: "airbnb", checkout: addDays(T, -4) }, T), 10);
  assert.equal(claimDays(j("asked"), { source: "airbnb", checkout: T }, T), null);
  assert.equal(claimDays(j("todo"), { source: "manual", checkout: T }, T), null);
  const w = claimWords({ name: "Priya", home: "Banksia House", title: "Broken blind.", amount: "$120", host: "" });
  assert.ok(w.startsWith("Hi Priya,\n\n") && w.includes("right: Broken blind.\n\nThe cost is $120,") && !w.endsWith("\n"));
  assert.ok(!claimWords({ name: "a", home: "b", title: "c", amount: "", host: "d" }).includes("The cost is"));
});

test("checks what was typed", () => {
  assert.equal(readTask(form, T).title, "Pest spray");
  for (const bad of [{ title: " " }, { every: "0" }, { every: "1.5" }, { every: "" }, { due: "" }, { due: "2027-02-30" }, { last: "2027-01-11" }]) assert.equal(typeof readTask({ ...form, ...bad }, T), "string", JSON.stringify(bad));
  assert.deepEqual([readJob(jobForm).cost, readJob(jobForm).claim_amount], [120.5, 120.5]);
  assert.equal(readJob({ ...jobForm, amount: "0" }).claim_amount, 0);
  assert.equal(readJob({ ...jobForm, claim: false, amount: "9" }).claim_amount, null);
  for (const bad of [{ title: "" }, { cost: "-1" }, { cost: "abc" }, { amount: "x" }, { bookingId: "" }]) assert.equal(typeof readJob({ ...jobForm, ...bad }), "string", JSON.stringify(bad));
});

test("the ready-made list is sound, and its first dates are spread out", () => {
  const all = STARTERS.flatMap((g) => g.jobs);
  assert.equal(new Set(all.map(([t]) => t.toLowerCase())).size, all.length);
  assert.ok(all.every(([t, m]) => t.length <= 80 && EVERY.includes(m)));
  assert.deepEqual([firstDue(0, 6, T), firstDue(1, 6, T)], [addDays(T, 14), addDays(T, 21)]);
  assert.equal(firstDue(9, 1, T), addMonths(T, 1), "never later than its usual gap");
  const picks = all.map(([title, every], i) => ({ title, every, due: firstDue(i, every, T) }));
  const rows = readStarters(picks, T);
  assert.ok(rows.length === all.length && rows.every((r) => r.remind));
  for (const bad of [[], null, [{ title: "x", every: 0, due: T }], [{ title: "x", every: 1, due: "" }], [null]]) assert.equal(typeof readStarters(bad, T), "string");
});

test("the reminder email reads well and can't carry code", () => {
  const task = { id: "1", title: "Pest <b>spray", home: "Banksia\nHouse", due: addDays(T, 7), who: "Bugs Off", phone: "0400 000 000" };
  const one = reminderWords({ email: "a@example.com", name: "", today: T, tasks: [task] }, "https://x.example/maintenance");
  assert.equal(one.subject, "Maintenance due: Pest <b>spray, Banksia House");
  assert.ok(one.text.startsWith("Hi there,") && one.text.includes("Due in 7 days, Sun 17 Jan. Bugs Off, 0400 000 000"), one.text);
  assert.ok(!one.html.includes("<b>spray"));
  assert.equal(reminderWords({ email: "", name: "R", today: T, tasks: [task, task] }, "x").subject, "2 maintenance jobs due soon");
});

const { TEST_URL, TEST_KEY, TEST_SECRET } = process.env;
const opts = { auth: { persistSession: false } };

test("maintenance in the database", { skip: !TEST_SECRET && "no local Supabase" }, async (t) => {
  assert.match(TEST_URL, /127\.0\.0\.1|localhost/);
  const admin = createClient(TEST_URL, TEST_SECRET, opts), anon = createClient(TEST_URL, TEST_KEY, opts);
  const ok = async (q) => { const r = await q; assert.ifError(r.error); return r.data; };
  // A place where it's the middle of the day now, so reminders are allowed out.
  const zone = ["Australia/Sydney", "Asia/Dubai", "America/New_York", "Pacific/Honolulu", "Europe/London", "America/Los_Angeles"]
    .find((z) => { const h = +new Intl.DateTimeFormat("en-GB", { timeZone: z, hour: "2-digit", hourCycle: "h23" }).format(new Date()); return h >= 8 && h <= 18; });
  const night = ["Australia/Sydney", "Asia/Dubai", "America/New_York", "Pacific/Honolulu", "Europe/London", "America/Los_Angeles"]
    .find((z) => { const h = +new Intl.DateTimeFormat("en-GB", { timeZone: z, hour: "2-digit", hourCycle: "h23" }).format(new Date()); return h >= 21 || h <= 5; });
  assert.ok(zone && night);
  const today = todayIn(zone);
  const host = async () => {
    const email = `${randomUUID()}@example.com`, password = randomUUID();
    await ok(admin.auth.admin.createUser({ email, password, email_confirm: true }));
    const db = createClient(TEST_URL, TEST_KEY, opts);
    await db.auth.signInWithPassword({ email, password });
    const ws = (await ok(db.from("workspaces").insert({}).select().single())).id;
    const payload = toPayload(sampleDraft(randomUUID, "2026-12-27"));
    await ok(db.rpc("save_setup", { payload }));
    await ok(db.from("workspaces").update({ time_zone: zone }).eq("id", ws));
    const own = { workspace_id: ws, property_id: payload.properties[0].id };
    const task = await ok(db.from("upkeep_tasks").insert({ ...own, title: "Pest spray", every_months: 6, due_on: addDays(today, 30) }).select().single());
    const stay = await ok(db.from("bookings").insert({ ...own, guest_name: "Tom", checkin: addDays(today, -3), checkout: addDays(today, -1) }).select().single());
    const job = await ok(db.from("extra_jobs").insert({ ...own, booking_id: stay.id, title: "Blind", logged_on: today, claim: "todo", claim_amount: 50 }).select().single());
    await ok(db.from("upkeep_log").insert({ workspace_id: ws, task_id: task.id, done_on: addDays(today, -150) }));
    return { db, ws, own, email, task, stay, job };
  };
  const [a, b] = await Promise.all([host(), host()]);
  const due = async () => (await ok(a.db.from("upkeep_tasks").select("due_on").eq("id", a.task.id).single())).due_on;

  await t.test("done sets the next date, and undo puts it back", async () => {
    assert.equal(await ok(a.db.rpc("finish_upkeep", { task: a.task.id, done: "2026-08-31" })), "2027-02-28");
    assert.equal(await due(), addMonths("2026-08-31", 6), "the database and the app count alike");
    assert.equal(await ok(a.db.rpc("undo_upkeep", { task: a.task.id })), addDays(today, 30));
    assert.equal(await due(), addDays(today, 30));
    assert.ok((await a.db.rpc("undo_upkeep", { task: a.task.id })).error, "what they told us at the start isn't undone");
    assert.equal((await ok(a.db.from("upkeep_log").select("id"))).length, 1);
  });

  await t.test("other hosts and cleaners can't see or touch any of it", async () => {
    for (const table of ["upkeep_tasks", "upkeep_log", "extra_jobs"]) {
      assert.equal((await ok(b.db.from(table).select("*").eq("workspace_id", a.ws))).length, 0, table);
      assert.equal((await ok(b.db.from(table).delete().eq("workspace_id", a.ws).select())).length, 0, table);
      assert.ok((await anon.from(table).select("*")).error, table);
    }
    assert.ok((await b.db.rpc("finish_upkeep", { task: a.task.id, done: today })).error);
    assert.ok((await b.db.from("extra_jobs").insert({ ...b.own, booking_id: a.stay.id, title: "x", logged_on: today })).error, "another host's guest");
    assert.ok((await b.db.from("upkeep_log").insert({ workspace_id: b.ws, task_id: a.task.id, done_on: today })).error);
    assert.ok((await a.db.from("upkeep_tasks").update({ reminded_for: today }).eq("id", a.task.id)).error, "reminder marks belong to the database");
    // Turn b into one of a's cleaners.
    const k = await ok(a.db.from("cleaners").insert({ workspace_id: a.ws, name: "Kim", email: b.email }).select().single());
    await ok(a.db.from("cleaner_properties").insert({ workspace_id: a.ws, cleaner_id: k.id, property_id: a.own.property_id }));
    await ok(admin.from("cleaners").update({ user_id: (await b.db.auth.getUser()).data.user.id }).eq("id", k.id));
    for (const table of ["upkeep_tasks", "extra_jobs"]) assert.equal((await ok(b.db.from(table).select("*").eq("workspace_id", a.ws))).length, 0, table);
  });

  await t.test("deleting a booking keeps the job", async () => {
    await ok(b.db.from("bookings").delete().eq("id", b.stay.id));
    const j = await ok(b.db.from("extra_jobs").select("*").eq("id", b.job.id).single());
    assert.deepEqual([j.booking_id, j.title, j.workspace_id], [null, "Blind", b.ws]);
  });

  await t.test("one reminder a week before, in the daytime, only to the owner", async () => {
    const token = async (h = a) => ok(h.db.rpc("sync_begin"));
    const take = async (h = a) => ok(anon.rpc("upkeep_mail_take", { token: await token(h) }));
    const push = (n) => admin.from("upkeep_tasks").update({ due_on: addDays(today, n) }).eq("id", a.task.id);
    // Time passing, rather than the host picking a near date: clear the mark the trigger makes.
    const passed = async (n) => { await ok(push(n)); await ok(admin.from("upkeep_tasks").update({ reminded_for: null, mail_tried_at: null }).eq("id", a.task.id)); };
    assert.equal(await take(), null, "30 days off");
    await ok(push(5));
    assert.equal(await take(), null, "they just typed a near date");
    await passed(8);
    assert.equal(await take(), null, "8 days off");
    await passed(7);
    await ok(admin.from("properties").update({ hidden: true }).eq("workspace_id", a.ws));
    assert.equal(await take(), null, "not for a hidden home");
    await ok(admin.from("properties").update({ hidden: false }).eq("workspace_id", a.ws));
    const m = await take();
    assert.deepEqual([m.email, m.tasks.length, m.tasks[0].title, m.tasks[0].due], [a.email, 1, "Pest spray", addDays(today, 7)]);
    assert.equal(await take(), null, "being sent already");
    await ok(admin.from("upkeep_tasks").update({ mail_tried_at: new Date(Date.now() - 7 * 36e5).toISOString() }).eq("id", a.task.id));
    assert.ok(await take(), "tried again when the last go failed");
    await ok(anon.rpc("upkeep_mail_sent", { token: await token(b), ids: [a.task.id] }));
    await ok(anon.rpc("upkeep_mail_sent", { token: await token(), ids: [a.task.id] }));
    assert.equal((await ok(a.db.from("upkeep_tasks").select("reminded_for").eq("id", a.task.id).single())).reminded_for, addDays(today, 7));
    assert.equal(await take(), null, "told once");
    await passed(3);
    await ok(admin.from("upkeep_tasks").update({ remind: false }).eq("id", a.task.id));
    assert.equal(await take(), null, "reminders off");
    await ok(admin.from("upkeep_tasks").update({ remind: true }).eq("id", a.task.id));
    await ok(a.db.from("workspaces").update({ time_zone: night }).eq("id", a.ws));
    assert.equal(await take(), null, "not at night");
    assert.ok((await anon.rpc("upkeep_mail_take", { token: "x" })).error);
  });
});
