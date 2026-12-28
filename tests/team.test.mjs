// Managers, and the emails cleaners get. Needs a local Supabase, like privacy.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { sampleDraft, toPayload } from "../lib/setup.ts";
import { todayIn, addDays } from "../lib/dates.ts";
import { invite, words } from "../lib/jobMail.ts";

const { TEST_URL, TEST_KEY, TEST_SECRET } = process.env;
const day = (n) => addDays(todayIn("Australia/Sydney"), n);
const opts = { auth: { persistSession: false } };

const sample = (more = {}) => ({
  clean_id: "c1", cleaner_id: "k1", seq: 3, kind: "new", host: "Mel", reply_to: "mel@example.com", zone: "Australia/Sydney",
  details: { email: "jess@example.com", name: "Jess", property: "Beach House", town: "Byron Bay", date: "2027-01-03", start: "2027-01-02T23:00:00+00:00", end: "2027-01-03T02:00:00+00:00" }, ...more,
});

test("the invite is a proper calendar file", () => {
  const m = sample();
  m.details.property = 'Mum & Dad\'s; "the big one", up the hill where the kookaburras laugh every morning 🌊🌊🌊🌊🌊';
  m.host = 'Mel "M"\r\nATTENDEE:mailto:evil@example.com';
  const { method, content } = invite(m, "https://x.test/jobs/c1", "app@example.com", new Date("2026-12-28T00:00:00Z"));
  assert.equal(method, "REQUEST");
  const lines = content.split("\r\n");
  assert.ok(lines.every((l) => Buffer.byteLength(l) <= 75 && !l.includes("\n")));
  const whole = content.replace(/\r\n /g, "");
  assert.match(whole, /UID:c1\.k1@host-tracker\r\nSEQUENCE:3\r\nDTSTAMP:20261228T000000Z\r\nDTSTART:20270102T230000Z\r\nDTEND:20270103T020000Z/);
  assert.ok(whole.includes('SUMMARY:Clean: Mum & Dad\'s\\; "the big one"\\, up the hill'));
  assert.equal(whole.match(/^ATTENDEE/gm).length, 1, "a name can't sneak in a line");
  const off = invite(sample({ kind: "off" }), "https://x.test", "app@example.com");
  assert.equal(off.method, "CANCEL");
  assert.match(off.content, /METHOD:CANCEL[\s\S]*STATUS:CANCELLED/);
});

test("the email says when in the property's own time, and is safe to show", () => {
  const w = words(sample(), "https://x.test/jobs/c1");
  assert.equal(w.subject, "You're booked: Beach House, Sun 3 Jan");
  assert.match(w.text, /Beach House, Byron Bay\nSun 3 Jan, 10am to 1pm/);
  const bad = sample({ host: "<b>Mel" });
  assert.ok(!words(bad, "https://x.test").html.includes("<b>Mel"));
  assert.match(words(sample({ kind: "off" }), "x").text, /is off/);
});

test("team", { skip: !TEST_SECRET && "no local Supabase" }, async (t) => {
  assert.match(TEST_URL, /127\.0\.0\.1|localhost/);
  const admin = createClient(TEST_URL, TEST_SECRET, opts);
  const login = async () => {
    const email = `${randomUUID()}@example.com`, password = randomUUID();
    const made = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    assert.ifError(made.error);
    const db = createClient(TEST_URL, TEST_KEY, opts);
    assert.ifError((await db.auth.signInWithPassword({ email, password })).error);
    return { db, email, uid: made.data.user.id };
  };
  const ok = async (q) => { const { data, error } = await q; assert.ifError(error); return data; };
  const none = async (q) => assert.ok(!((await q).data?.length), "nothing came back");

  const [owner, boss, jess, tia, stranger] = await Promise.all([login(), login(), login(), login(), login()]);
  const ws = (await ok(owner.db.from("workspaces").insert({ host_name: "Mel" }).select().single())).id;
  const payload = toPayload(sampleDraft(randomUUID, "2026-12-27"));
  payload.properties = payload.properties.slice(0, 2);
  const [one, two] = payload.properties.map((p) => p.id);
  payload.cleaners = [["Jess", jess.email], ["Tia", tia.email]].map(([name, email]) => ({ id: randomUUID(), name, email, property_ids: [one, two] }));
  const [kJess, kTia] = payload.cleaners.map((c) => c.id);
  await ok(owner.db.rpc("save_setup", { payload }));
  const book = async (from, to) => {
    const b = await ok(owner.db.from("bookings").insert({ workspace_id: ws, property_id: one, guest_name: "Secret Guest", payout: 98765.43, checkin: day(from), checkout: day(to) }).select("id").single());
    return { id: b.id, clean: (await ok(owner.db.from("cleans").select("id").eq("booking_id", b.id).single())).id };
  };
  const give = (clean, who, db = owner.db) => ok(db.from("cleans").update({ cleaner_id: who }).eq("id", clean).select().single());
  const join = async (who) => { for (const i of (await ok(who.db.rpc("cleaner_home"))).invites) assert.equal(await ok(who.db.rpc("accept_invite", { invite: i.id })), true); };

  await t.test("a manager gets in only by accepting with the invited email", async () => {
    const m = await ok(owner.db.from("managers").insert({ workspace_id: ws, name: "Alex", email: boss.email }).select().single());
    await none(boss.db.from("workspaces").select());
    assert.deepEqual(await ok(stranger.db.rpc("manager_invites")), []);
    assert.equal(await ok(stranger.db.rpc("accept_manager", { invite: m.id })), null);
    assert.ok((await owner.db.from("managers").insert({ workspace_id: ws, name: "x", email: "x@example.com", user_id: stranger.uid })).error, "owners can't link a login");
    assert.equal((await ok(boss.db.rpc("manager_invites")))[0].host, "Mel");
    assert.equal(await ok(boss.db.rpc("accept_manager", { invite: m.id })), ws);
    assert.equal(await ok(boss.db.rpc("accept_manager", { invite: m.id })), null, "once only");
  });

  await t.test("a manager can run everything", async () => {
    const b = await book(1, 4);
    assert.equal((await ok(boss.db.from("bookings").select("guest_name, payout").eq("id", b.id).single())).payout, 98765.43);
    await ok(boss.db.from("workspaces").update({ host_name: "Mel" }).eq("id", ws).select().single());
    await give(b.clean, kJess, boss.db);
    await ok(boss.db.rpc("save_setup", { payload, ws_id: ws }));
    assert.equal((await ok(boss.db.rpc("sync_begin", { ws }))).length, 72);
    assert.ok((await boss.db.rpc("save_setup", { payload })).error, "they have no workspace of their own to save to");
    const file = `${ws}/${randomUUID()}.jpg`;
    assert.ifError((await boss.db.storage.from("property-photos").upload(file, new Blob(["x"], { type: "image/jpeg" }), { contentType: "image/jpeg" })).error);
    assert.ifError((await boss.db.storage.from("property-photos").createSignedUrl(file, 60)).error);
    await ok(owner.db.from("bookings").delete().eq("id", b.id));
  });

  await t.test("but can't pick managers, take the workspace, or see other hosts", async () => {
    assert.ok((await boss.db.from("managers").insert({ workspace_id: ws, name: "Pal", email: "pal@example.com" })).error);
    assert.equal((await ok(boss.db.from("managers").select())).length, 1);
    await none(boss.db.from("managers").delete().eq("workspace_id", ws).select());
    for (const who of [boss, owner]) assert.ok((await who.db.from("workspaces").update({ owner_id: boss.uid }).eq("id", ws).select()).error);
    assert.ok((await boss.db.from("workspaces").delete().eq("id", ws)).error);
    const other = (await ok(stranger.db.from("workspaces").insert({}).select().single())).id;
    await none(boss.db.from("workspaces").select().eq("id", other));
    for (const fn of ["sync_begin", "mail_key", "mail_status"]) assert.ok((await boss.db.rpc(fn, { ws: other })).error, fn);
    assert.ok((await boss.db.rpc("save_setup", { payload, ws_id: other })).error);
    assert.ok((await boss.db.storage.from("property-photos").upload(`${other}/${randomUUID()}.jpg`, new Blob(["x"], { type: "image/jpeg" }), { contentType: "image/jpeg" })).error);
  });

  await t.test("setup won't wipe a home or cleaner someone else just added", async () => {
    const known = [one, two, kJess];
    const stale = { ...payload, cleaners: payload.cleaners.slice(0, 1), known };
    const { error } = await owner.db.rpc("save_setup", { payload: stale });
    assert.equal(error.code, "HT001");
    assert.equal((await ok(owner.db.from("cleaners").select("id").eq("workspace_id", ws))).length, 2);
    await ok(owner.db.rpc("save_setup", { payload: { ...payload, known: [...known, kTia] } }));
  });

  // ---- emails
  const anon = createClient(TEST_URL, TEST_KEY, opts);
  const token = async () => ok(owner.db.rpc("sync_begin", { ws }));
  const take = async () => ok(anon.rpc("job_mail_take", { token: await token() }));
  const sent = async (m, problem = "") => ok(anon.rpc("job_mail_sent", { token: await token(), clean: m.clean_id, cleaner: m.cleaner_id, seq: m.seq, problem }));
  const kinds = (list) => list.map((m) => `${m.kind} ${m.details.name}`).sort();
  const flush = async () => { const list = await take(); for (const m of list) await sent(m); return kinds(list); };

  await t.test("only joined cleaners are emailed, once, with nothing private", async () => {
    const b = await book(5, 8);
    await give(b.clean, kJess);
    assert.deepEqual(await take(), [], "Jess hasn't accepted yet");
    await join(jess); await join(tia);
    const list = await take();
    assert.deepEqual(kinds(list), ["new Jess"]);
    assert.deepEqual([list[0].host, list[0].details.date, list[0].reply_to], ["Mel", day(8), owner.email]);
    assert.ok(!/Secret|98765|entry|lockbox/i.test(JSON.stringify(list)));
    assert.deepEqual(await take(), [], "someone is already sending it");
    await sent(list[0]);
    assert.deepEqual(await flush(), [], "told already");
    await give(b.clean, kTia);
    assert.deepEqual(await flush(), ["new Tia", "off Jess"]);
    await give(b.clean, kJess); await give(b.clean, kTia);
    assert.deepEqual(await flush(), [], "a slip that was put right sends nothing");
    // Airbnb moves the stay: the clean goes back on the board, and Tia hears.
    await ok(owner.db.from("bookings").update({ checkout: day(9) }).eq("id", b.id).select());
    assert.deepEqual(await flush(), ["off Tia"]);
    await give(b.clean, kTia);
    const again = await take();
    assert.ok(again[0].kind === "new" && again[0].seq > 2 && again[0].details.date === day(9));
    await sent(again[0]);
    await ok(owner.db.from("bookings").delete().eq("id", b.id).select());
    assert.deepEqual(await flush(), ["off Tia"], "even when the booking is gone");
  });

  await t.test("a finished clean isn't cancelled, a new time is a change, a removed cleaner hears", async () => {
    const b = await book(10, 12);
    await give(b.clean, kJess);
    assert.deepEqual(await flush(), ["new Jess"]);
    await ok(owner.db.from("properties").update({ checkout_time: "11:30" }).eq("id", one).select());
    assert.deepEqual(await flush(), ["changed Jess"]);
    await ok(owner.db.from("cleans").update({ done_at: new Date().toISOString() }).eq("id", b.clean).select());
    assert.deepEqual(await flush(), []);
    await ok(owner.db.from("cleans").update({ done_at: null }).eq("id", b.clean).select());
    await ok(owner.db.from("cleaners").delete().eq("id", kJess).select());
    assert.deepEqual(await flush(), ["off Jess"]);
  });

  await t.test("hiding a home takes it from cleaners and calls off their cleans, and showing it puts all back", async () => {
    const b = await book(1, 3), over = await book(-2, 0), free = await book(16, 18);
    await give(b.clean, kTia); await give(over.clean, kTia);
    await flush();
    await ok(owner.db.from("cleans").update({ done_at: new Date().toISOString() }).eq("id", over.clean).select());
    const jobs = async () => (await ok(tia.db.rpc("cleaner_home"))).jobs.map((j) => j.id);
    const hide = (hidden, who = boss) => ok(who.db.from("properties").update({ hidden }).eq("id", one).select());
    assert.ok((await jobs()).includes(b.clean) && (await jobs()).includes(free.clean));
    assert.equal((await hide(true, stranger)).length + (await hide(true, tia)).length, 0, "not theirs to hide");
    assert.equal((await hide(true)).length, 1);
    assert.deepEqual(await jobs(), []);
    assert.equal(await ok(tia.db.rpc("job_sheet", { clean: b.clean })), null);
    assert.equal(await ok(tia.db.rpc("set_availability", { clean: free.clean, is_free: true })), false);
    const off = await take();
    assert.deepEqual(off.map((m) => [m.kind, m.clean_id]), [["off", b.clean]], "the finished one isn't called off");
    await sent(off[0]);
    await ok(owner.db.rpc("save_setup", { payload }));
    assert.equal((await ok(owner.db.from("properties").select("hidden").eq("id", one).single())).hidden, true, "saving settings doesn't bring it back");
    assert.equal((await ok(owner.db.from("cleans").select("cleaner_id").eq("id", b.clean).single())).cleaner_id, kTia, "still theirs");
    await hide(false);
    assert.ok((await jobs()).includes(b.clean));
    assert.deepEqual(await flush(), ["new Tia"]);
    for (const x of [b, over, free]) await ok(owner.db.from("bookings").delete().eq("id", x.id));
    await flush();
  });

  await t.test("a failing email is tried again, but not for ever", async () => {
    const b = await book(14, 16);
    await give(b.clean, kTia);
    for (let i = 0; i < 7; i++) { const [m] = await take(); await sent(m, "Email sign-in failed"); } // our fault, doesn't count
    let n = 0;
    for (; n < 9; n++) { const [m] = await take(); if (!m) break; await sent(m, "nope"); }
    assert.ok(n >= 4 && n <= 5, `tried ${n} times`);
    assert.equal((await ok(boss.db.from("job_mail").select("error").eq("clean_id", b.clean).single())).error, "nope");
  });

  await t.test("nobody else can take, mark or read the emails", async () => {
    assert.ok((await anon.rpc("job_mail_take", { token: "x" })).error);
    const theirs = await ok(stranger.db.rpc("sync_begin"));
    assert.deepEqual(await ok(anon.rpc("job_mail_take", { token: theirs })), []);
    for (const who of [stranger, tia]) await none(who.db.from("job_mail").select());
    for (const who of [stranger, tia]) await none(who.db.from("managers").select());
    assert.ok((await owner.db.from("job_mail").update({ told: null }).eq("workspace_id", ws).select()).error);
  });

  await t.test("a removed manager is out at once", async () => {
    await ok(owner.db.from("managers").delete().eq("workspace_id", ws).select());
    for (const table of ["workspaces", "bookings", "cleaners", "property_private", "job_mail"]) await none(boss.db.from(table).select());
    assert.ok((await boss.db.rpc("sync_begin", { ws })).error);
  });
});
