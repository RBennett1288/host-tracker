// The cleaner's workflow: confirm, room guide, report photos, the 24 hour alert.
// Needs a local Supabase, like privacy.test.mjs. The alert part runs the hourly job by itself
// through TEST_DB, a command that takes SQL on its input.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { sampleDraft, toPayload } from "../lib/setup.ts";
import { todayIn, addDays } from "../lib/dates.ts";
import { lateWords } from "../lib/jobMail.ts";
import { missingPhotos } from "../lib/rooms.ts";
import { alertsFor, reportLate, rowToStay } from "../lib/stays.ts";

const { TEST_URL, TEST_KEY, TEST_SECRET, TEST_DB, PUSH_TEST_SECRET } = process.env;
const opts = { auth: { persistSession: false } };
const day = (n) => addDays(todayIn("Australia/Sydney"), n);
const times = { checkin: "15:00:00", checkout: "10:00:00", cleanHours: 3 };
const stay = (clean) => rowToStay({ id: "b", property_id: "p", source: "manual", guest_name: "Marcus", checkin: "2027-01-01", checkout: "2027-01-04", guests: 2, payout: null, paid_on: null, dog: false, notes: "", acked_at: "x", cancelled_at: null, hidden: false, cleans: { id: "c", host_cleans: false, cleaner_id: "k", done_at: null, ...clean } });

test("a report is late a day after the clean should have finished, for a week", () => {
  const s = stay({});
  assert.equal(reportLate(s, times, "2027-01-04", 23 * 60), false);
  assert.equal(reportLate(s, times, "2027-01-05", 13 * 60 - 1), false);
  assert.equal(reportLate(s, times, "2027-01-05", 13 * 60), true);
  assert.equal(reportLate(s, times, "2027-01-11", 13 * 60), true);
  assert.equal(reportLate(s, times, "2027-01-12", 0), false);
  assert.equal(reportLate(stay({ cleaner_id: null }), times, "2027-01-06", 0), false);
  assert.equal(reportLate(stay({ report_off: true }), times, "2027-01-06", 0), false);
  assert.equal(reportLate(stay({ closeouts: { cleaner_name: "Jess", damage: false, guest_condition: "", guest_ticks: [], guest_note: "" } }), times, "2027-01-06", 0), false);
});

test("the dashboard says so, and when a clean close by isn't confirmed", () => {
  const titles = (s, today) => alertsFor({ name: "Wattle", times, stays: [s], feeds: [], outOfStock: [], today, warningDays: 7 }).map((a) => a.title);
  assert.deepEqual(titles({ ...stay({}), late: true }, "2027-01-05"), ["No report from your cleaner"]);
  assert.deepEqual(titles({ ...stay({}), confirmed: "waiting" }, "2027-01-02"), ["Clean not confirmed"]);
  assert.deepEqual(titles({ ...stay({}), confirmed: "waiting" }, "2027-01-01"), []);
  assert.deepEqual(titles(stay({ confirmed_at: "x" }), "2027-01-02"), []);
});

test("photos still to come, and the emails", () => {
  const rooms = [{ id: "a", ask_photo: true }, { id: "b", ask_photo: false }, { id: "c", ask_photo: true }];
  assert.deepEqual(missingPhotos(rooms, [{ room: "a" }, { room: null }]).map((r) => r.id), ["c"]);
  const m = lateWords({ id: "x1", home: "Wattle\nHouse", date: "2027-01-04", cleaner: "<Jess>", cleaner_email: "", host: "Mel", host_email: "" }, "https://x.test");
  assert.equal(m.host.subject, "No cleaning report yet: Wattle House, Mon 4 Jan");
  assert.ok(m.cleaner.text.includes("https://x.test/jobs/x1#close") && !m.host.html.includes("<Jess>"));
});

test("confirming, rooms and reports", { skip: !TEST_SECRET && "no local Supabase" }, async (t) => {
  assert.match(TEST_URL, /127\.0\.0\.1|localhost/);
  const admin = createClient(TEST_URL, TEST_SECRET, opts), anon = createClient(TEST_URL, TEST_KEY, opts);
  const ok = async (q) => { const { data, error } = await q; assert.ifError(error); return data; };
  const login = async () => {
    const email = `${randomUUID()}@example.com`, password = randomUUID(), db = createClient(TEST_URL, TEST_KEY, opts);
    await ok(admin.auth.admin.createUser({ email, password, email_confirm: true }));
    await ok(db.auth.signInWithPassword({ email, password }));
    return { db, email };
  };
  const [host, jess, tia, other] = await Promise.all([login(), login(), login(), login()]);
  const ws = (await ok(host.db.from("workspaces").insert({ host_name: "Mel" }).select().single())).id;
  const otherWs = (await ok(other.db.from("workspaces").insert({}).select().single())).id;
  const payload = toPayload(sampleDraft(randomUUID, "2026-12-27")), home = payload.properties[0].id, two = payload.properties[1].id;
  payload.cleaners = [{ id: randomUUID(), name: "Jess", email: jess.email, property_ids: [home] }, { id: randomUUID(), name: "Tia", email: tia.email, property_ids: [home] }];
  await ok(host.db.rpc("save_setup", { payload }));
  await ok(other.db.rpc("save_setup", { payload: toPayload(sampleDraft(randomUUID, "2026-12-27")) }));
  await ok(jess.db.rpc("accept_invite", { invite: payload.cleaners[0].id }));
  await ok(tia.db.rpc("accept_invite", { invite: payload.cleaners[1].id }));
  const book = async (from, to) => {
    const b = (await ok(host.db.from("bookings").insert({ workspace_id: ws, property_id: home, guest_name: "Secret Guest", payout: 98765, checkin: day(from), checkout: day(to) }).select("id").single())).id;
    return { booking: b, clean: (await ok(host.db.from("cleans").select("id").eq("booking_id", b).single())).id };
  };
  const give = (clean, i) => ok(host.db.from("cleans").update({ cleaner_id: payload.cleaners[i].id }).eq("id", clean).select("id").single());
  const row = (clean) => ok(host.db.from("cleans").select("cleaner_id, confirmed_at, report_off").eq("id", clean).single());
  const say = (who, clean, coming) => ok(who.db.rpc("confirm_job", { clean, coming }));
  const sheet = (who, clean) => ok(who.db.rpc("job_sheet", { clean }));
  const now = await book(-3, 0), soon = await book(2, 5);

  await t.test("only the booked cleaner can confirm, and a change needs a new yes", async () => {
    assert.equal(await say(jess, soon.clean, true), false, "not hers yet");
    await give(soon.clean, 0);
    assert.equal((await sheet(jess, soon.clean)).confirmed, false);
    for (const who of [tia, host, other]) assert.equal(await say(who, soon.clean, true), false);
    assert.equal(await say(jess, soon.clean, true), true);
    assert.ok((await row(soon.clean)).confirmed_at);
    assert.equal((await sheet(jess, soon.clean)).confirmed, true);
    assert.ok((await host.db.from("cleans").update({ confirmed_at: null }).eq("id", soon.clean).select("id")).error, "hosts can't answer for them");
    await give(soon.clean, 1);
    assert.equal((await row(soon.clean)).confirmed_at, null);
    await give(soon.clean, 0); await say(jess, soon.clean, true);
    await ok(host.db.from("bookings").update({ checkout: day(6) }).eq("id", soon.booking).select("id").single());
    assert.deepEqual(await row(soon.clean), { cleaner_id: null, confirmed_at: null, report_off: false });
  });

  await t.test("handing it back leaves it open, marked as something they can't do", async () => {
    await give(soon.clean, 0); await say(jess, soon.clean, true);
    assert.equal(await say(jess, soon.clean, false), true);
    assert.equal((await row(soon.clean)).cleaner_id, null);
    assert.deepEqual(await ok(host.db.from("clean_availability").select("cleaner_id, free").eq("clean_id", soon.clean)), [{ cleaner_id: payload.cleaners[0].id, free: false }]);
    assert.equal(await sheet(jess, soon.clean), null);
    assert.equal(await say(jess, soon.clean, false), false);
  });

  const jpg = Buffer.from("x"), put = (who, bucket, path) => who.db.storage.from(bucket).upload(path, jpg, { contentType: "image/jpeg" });
  const see = async (who, path) => !(await who.db.storage.from("property-photos").createSignedUrl(path, 60)).error;
  const shown = `${ws}/rooms/${randomUUID()}.jpg`, loose = `${ws}/rooms/${randomUUID()}.jpg`, elsewhere = `${ws}/rooms/${randomUUID()}.jpg`, theirs = `${otherWs}/rooms/${randomUUID()}.jpg`;
  let kitchen, bath;
  await t.test("the room guide: photos open for the booked cleaner and nobody else", async () => {
    for (const p of [shown, loose, elsewhere]) assert.ifError((await put(host, "property-photos", p)).error);
    assert.ifError((await put(other, "property-photos", theirs)).error);
    const own = { workspace_id: ws, property_id: home };
    // The last path belongs to another host: listing it here mustn't open it.
    [kitchen, bath] = await ok(host.db.from("clean_rooms").insert([{ ...own, title: "Kitchen", body: "Benches clear", photos: [shown, theirs], ask_photo: true, position: 1 }, { ...own, title: "Bathroom", body: "", photos: [], ask_photo: false, position: 2 }]).select("id, title"));
    await ok(host.db.from("clean_rooms").insert({ workspace_id: ws, property_id: two, title: "Shed", photos: [elsewhere] }).select("id"));
    await ok(host.db.from("clean_guides").insert({ ...own, notes: "Linen is in the hall" }).select("notes"));
    assert.equal(await see(jess, shown), false, "no job there yet");
    await give(now.clean, 0);
    const s = await sheet(jess, now.clean);
    assert.equal(s.notes, "Linen is in the hall");
    assert.deepEqual(s.rooms.map((r) => [r.title, r.ask_photo]), [["Kitchen", true], ["Bathroom", false]]);
    assert.deepEqual(await Promise.all([shown, loose, elsewhere, theirs].map((p) => see(jess, p))), [true, false, false, false]);
    assert.deepEqual(await Promise.all([tia, other].map((who) => see(who, shown))), [false, false]);
    assert.ok((await put(jess, "property-photos", `${ws}/rooms/${randomUUID()}.jpg`)).error);
    assert.ok((await other.db.from("clean_rooms").insert({ ...own, title: "x" })).error);
    assert.deepEqual(await ok(other.db.from("clean_rooms").select("id").eq("workspace_id", ws)), []);
  });

  let locked, extra;
  await t.test("the host builds the report, and only their booked cleaner sees it", async () => {
    const own = { workspace_id: ws, property_id: home };
    assert.equal((await sheet(jess, now.clean)).form, null);
    await ok(host.db.from("report_forms").upsert({ ...own, notes: false }).select("property_id"));
    await ok(host.db.from("report_forms").upsert({ ...own, guests: false, damage: false }).select("property_id"));
    [locked, extra] = await ok(host.db.from("report_questions").insert([{ ...own, label: "Locked up?", kind: "yesno", required: true, position: 1 }, { ...own, label: "Left behind?", kind: "text", required: false, position: 2 }]).select("*"));
    await ok(host.db.from("report_questions").insert({ workspace_id: ws, property_id: two, label: "Elsewhere", kind: "text", required: true }).select("id"));
    const s = await sheet(jess, now.clean);
    assert.deepEqual(s.form, { guests: false, restock: true, damage: false, photos: true, notes: false });
    assert.deepEqual(s.questions, [{ id: locked.id, label: "Locked up?", kind: "yesno", required: true }, { id: extra.id, label: "Left behind?", kind: "text", required: false }]);
    for (const table of ["report_forms", "report_questions"]) for (const who of [jess, other]) assert.equal((await who.db.from(table).select("*").eq("workspace_id", ws)).data?.length ?? 0, 0);
    assert.ok((await other.db.from("report_forms").upsert({ workspace_id: otherWs, property_id: home, damage: false })).error);
    assert.ok((await other.db.from("report_questions").insert({ ...own, label: "x", kind: "text" })).error);
    assert.ok((await jess.db.from("report_questions").insert({ ...own, label: "x", kind: "text" })).error);
  });

  await t.test("a report needs the photos the host asked for, and keeps which room they're of", async () => {
    const { folder } = await sheet(jess, now.clean), a = `${folder}/${randomUUID()}.jpg`, b = `${folder}/${randomUUID()}.jpg`;
    for (const p of [a, b]) assert.ifError((await put(jess, "clean-photos", p)).error);
    const close = (photos, rooms, answers = { [locked.id]: "Yes", [extra.id]: " A blue scarf ", [randomUUID()]: "stray" }) => jess.db.rpc("close_job", { clean: now.clean, restock: [], damage: false, damage_text: "", notes: "", photos, rooms, answers });
    for (const [photos, rooms] of [[[], []], [[a, b], [null, bath.id]], [[a], []], [[], [kitchen.id]]]) assert.equal((await close(photos, rooms)).error?.code, "HT001");
    for (const bad of [{}, null, [], { [locked.id]: "Maybe" }, { [extra.id]: "x" }]) assert.equal((await close([a, b], [null, kitchen.id], bad)).error?.code, "HT001");
    assert.equal(await ok(close([a, b], [null, kitchen.id])), true);
    await ok(host.db.from("report_questions").delete().eq("property_id", home).select("id"));
    assert.deepEqual((await ok(host.db.from("closeouts").select("answers, not_asked").single())), { answers: [{ q: "Locked up?", a: "Yes" }, { q: "Left behind?", a: "A blue scarf" }], not_asked: ["damage"] });
    assert.deepEqual(await ok(host.db.from("closeouts").select("photos, photo_rooms").single()), { photos: [a, b], photo_rooms: ["", "Kitchen"] });
  });

  await t.test("24 hours with no report: everyone hears once", { skip: !(TEST_DB && PUSH_TEST_SECRET) && "no TEST_DB" }, async () => {
    const sql = (q) => execFileSync("sh", ["-c", TEST_DB], { input: q, encoding: "utf8" }).trim();
    const keys = () => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`, p256dh: randomBytes(65).toString("base64url"), auth: randomBytes(16).toString("base64url") });
    const ids = { [await ok(host.db.rpc("push_on", keys()))]: "host", [await ok(jess.db.rpc("push_on", keys()))]: "jess", [await ok(tia.db.rpc("push_on", keys()))]: "tia" };
    const take = async () => { const l = (await ok(anon.rpc("push_take", { secret: PUSH_TEST_SECRET }))).filter((x) => ids[x.device_id]); await ok(anon.rpc("push_done", { secret: PUSH_TEST_SECRET, sent: l.map((x) => x.id), gone: [] })); return l.map((x) => [ids[x.device_id], x.title, x.url]).sort(); };
    const run = () => sql("select private.clean_alerts();").includes(ws);
    const late = (await book(-9, -6)).clean, off = (await book(-5, -4)).clean, nobody = (await book(-3, -3 + 1)).clean;
    assert.ok(nobody);
    await give(late, 0); await give(off, 0);
    await ok(host.db.from("cleans").update({ report_off: true }).eq("id", off).select("id").single());
    await take();
    assert.equal(run(), true);
    assert.deepEqual(await take(), [["host", "No report yet: Banksia House", "/cleaning"], ["jess", "Report needed: Banksia House", `/jobs/${late}`]]);
    run();
    assert.deepEqual(await take(), [], "only once");
    const token = await ok(host.db.rpc("sync_begin", {}));
    const mail = await ok(anon.rpc("late_mail_take", { token }));
    assert.deepEqual(mail.map((m) => [m.id, m.home, m.cleaner, m.host, m.cleaner_email, m.host_email]), [[late, "Banksia House", "Jess", "Mel", jess.email, host.email]]);
    assert.equal(await ok(anon.rpc("late_mail_take", { token })), null, "not twice at once");
    await ok(anon.rpc("late_mail_sent", { token, clean: late }));
    sql(`update public.cleans set late_tried_at = now() - interval '1 day' where id = '${late}'`);
    assert.equal(await ok(anon.rpc("late_mail_take", { token })), null);
    assert.ok((await anon.rpc("late_mail_take", { token: "x" })).error);
    assert.equal(await ok(jess.db.rpc("close_job", { clean: late, restock: [], damage: false, damage_text: "", notes: "", photos: [] }).then((r) => ({ data: r.error?.code, error: null }))), "HT001");
  });
});
