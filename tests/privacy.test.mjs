// Proves one host can't reach another host's data. Needs a local Supabase
// (never point this at the live project):
//   TEST_URL=http://127.0.0.1:54321 TEST_KEY=<publishable> TEST_SECRET=<secret> npm test
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { sampleDraft, toPayload } from "../lib/setup.ts";

const { TEST_URL, TEST_KEY, TEST_SECRET } = process.env;
const TABLES = ["workspaces", "properties", "property_private", "property_bins", "cleaners", "cleaner_properties",
  "bookings", "cleans", "feeds", "laundry", "list_items", "access_codes", "stock_items", "checklist_items", "calendar_links", "upkeep_tasks", "upkeep_log", "extra_jobs", "money_items", "mortgage_payments", "guest_guides", "guide_sections", "door_codes", "clean_guides", "clean_rooms"];
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const opts = { auth: { persistSession: false } };

test("hosts are isolated from each other", { skip: !TEST_SECRET && "no local Supabase" }, async (t) => {
  assert.match(TEST_URL, /127\.0\.0\.1|localhost/);
  const admin = createClient(TEST_URL, TEST_SECRET, opts);
  const host = async () => {
    const email = `${randomUUID()}@example.com`, password = randomUUID();
    const made = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    assert.ifError(made.error);
    const db = createClient(TEST_URL, TEST_KEY, opts);
    assert.ifError((await db.auth.signInWithPassword({ email, password })).error);
    const ws = await db.from("workspaces").insert({}).select().single();
    assert.ifError(ws.error);
    const payload = toPayload(sampleDraft(randomUUID, "2026-12-27"));
    assert.ifError((await db.rpc("save_setup", { payload })).error);
    const path = `${ws.data.id}/${randomUUID()}.jpg`;
    const up = await db.storage.from("property-photos").upload(path, Buffer.from("x"), { contentType: "image/jpeg" });
    assert.ifError(up.error);
    const pid = payload.properties[0].id, own = { workspace_id: ws.data.id, property_id: pid };
    for (const [table, row] of [
      ["bookings", { guest_name: "Marcus", checkin: day(20), checkout: day(23), payout: 860 }],
      ["clean_guides", { notes: "Linen is in the hall" }],
      ["clean_rooms", { title: "Kitchen" }],
      ["laundry", { label: "Marcus", sent_on: day(0), due_on: day(2) }],
      ["list_items", { kind: "buy", body: "Bin liners" }],
      ["access_codes", { label: "Lockbox", code: "1234" }],
      ["stock_items", { name: "Soap" }],
      ["door_codes", { code: "5937" }],
      ["upkeep_tasks", { title: "Pest spray", every_months: 6, due_on: day(30) }],
      ["extra_jobs", { title: "Blind", logged_on: day(0) }],
      ["money_items", { kind: "cost", what: "Chlorine", category: "Repairs", amount: 45, on_date: day(0) }],
      ["mortgage_payments", { month: "2027-01-01", amount: 500, owed: 900, paid_on: day(0) }],
    ]) assert.ifError((await db.from(table).insert({ ...own, ...row })).error, table);
    const task = (await db.from("upkeep_tasks").select("id").single()).data.id;
    assert.ifError((await db.rpc("finish_upkeep", { task, done: day(0) })).error);
    const token = (await db.rpc("sync_begin")).data;
    assert.ifError((await db.rpc("sync_apply", { token, prop: pid, plat: "stayz", events: [], problem: "" })).error);
    return { db, pid, ws: ws.data.id, uid: made.data.user.id, payload, path };
  };
  const [a, b] = [await host(), await host()];
  const anon = createClient(TEST_URL, TEST_KEY, opts);

  await t.test("each host sees all of their own rows and none of the other's", async () => {
    for (const table of TABLES) {
      const { data, error } = await b.db.from(table).select("*");
      assert.ifError(error);
      assert.ok(data.length > 0, table);
      assert.ok(data.every((r) => (r.workspace_id ?? r.id) === b.ws), table);
    }
  });

  await t.test("signed-out visitors see nothing", async () => {
    for (const table of TABLES) assert.ok((await anon.from(table).select("*")).error, table);
    assert.ok((await anon.rpc("save_setup", { payload: a.payload })).error);
    assert.ok((await anon.storage.from("property-photos").createSignedUrl(a.path, 60)).error);
  });

  await t.test("can't change, delete or add to another host's data", async () => {
    const pid = a.payload.properties[0].id;
    await b.db.from("properties").update({ name: "hacked" }).eq("id", pid);
    await b.db.from("properties").delete().eq("id", pid);
    await b.db.from("property_private").update({ entry_notes: "hacked" }).eq("property_id", pid);
    assert.ok((await b.db.from("properties").insert({ workspace_id: a.ws, name: "x" })).error);
    assert.ok((await b.db.from("cleaners").insert({ workspace_id: a.ws, name: "x", email: "x@x.com" })).error);
    assert.ok((await b.db.from("properties").update({ workspace_id: a.ws }).eq("workspace_id", b.ws)).error);
    assert.ok((await b.db.from("workspaces").update({ owner_id: a.uid }).eq("id", b.ws)).error);
    const mine = await a.db.from("properties").select("name, property_private(entry_notes)").eq("id", pid).single();
    assert.equal(mine.data.name, "Banksia House");
    assert.equal([mine.data.property_private].flat()[0].entry_notes, "Lockbox by the side gate");
  });

  await t.test("save_setup can't take over another host's property or link a cleaner to it", async () => {
    assert.ok((await b.db.rpc("save_setup", { payload: { ...b.payload, properties: a.payload.properties } })).error);
    const cleaners = [{ ...b.payload.cleaners[0], property_ids: [a.payload.properties[0].id] }];
    assert.ok((await b.db.rpc("save_setup", { payload: { ...b.payload, cleaners } })).error);
    const still = await b.db.from("properties").select("id");
    assert.equal(still.data.length, 3, "a failed save changes nothing");
  });

  await t.test("a host can't attach a login to a cleaner themselves", async () => {
    assert.ok((await b.db.from("cleaners").update({ user_id: a.uid }).eq("workspace_id", b.ws)).error);
  });

  await t.test("photos are private to the host", async () => {
    const box = (x) => x.db.storage.from("property-photos");
    assert.ifError((await box(a).createSignedUrl(a.path, 60)).error);
    assert.ok((await box(b).createSignedUrl(a.path, 60)).error);
    assert.ok((await box(b).upload(`${a.ws}/x.jpg`, Buffer.from("x"), { contentType: "image/jpeg" })).error);
    await box(b).remove([a.path]);
    assert.ifError((await box(a).download(a.path)).error);
    assert.equal((await fetch(`${TEST_URL}/storage/v1/object/public/property-photos/${a.path}`)).ok, false);
  });

  await t.test("saving again edits in place, and cleaner emails can swap", async () => {
    const p = structuredClone(b.payload);
    p.properties.pop();
    p.cleaners = p.cleaners.slice(0, 2);
    [p.cleaners[0].email, p.cleaners[1].email] = [p.cleaners[1].email, p.cleaners[0].email];
    p.cleaners.forEach((c) => (c.property_ids = [p.properties[0].id]));
    assert.ifError((await b.db.rpc("save_setup", { payload: p })).error);
    assert.equal((await b.db.from("properties").select("id")).data.length, 2);
    assert.equal((await b.db.from("cleaner_properties").select("*")).data.length, 2);
  });

  await t.test("bookings, codes and laundry can't be reached across hosts", async () => {
    const bk = (await a.db.from("bookings").select("id").single()).data.id;
    await b.db.from("bookings").update({ guest_name: "hacked" }).eq("id", bk);
    await b.db.from("bookings").delete().eq("id", bk);
    await b.db.from("cleans").update({ host_cleans: true }).eq("booking_id", bk);
    const still = await a.db.from("bookings").select("guest_name, cleans(host_cleans)").single();
    assert.equal(still.data.guest_name, "Marcus");
    assert.equal([still.data.cleans].flat()[0].host_cleans, false);
    const stay = { guest_name: "x", checkin: day(1), checkout: day(2) };
    assert.ok((await b.db.from("bookings").insert({ ...stay, workspace_id: a.ws, property_id: a.pid })).error);
    assert.ok((await b.db.from("bookings").insert({ ...stay, workspace_id: b.ws, property_id: a.pid })).error);
    assert.ok((await b.db.from("bookings").update({ workspace_id: a.ws }).eq("workspace_id", b.ws)).error);
    const cleaner = a.payload.cleaners[0].id;
    assert.ok((await b.db.from("cleans").update({ cleaner_id: cleaner }).eq("workspace_id", b.ws)).error);
    assert.ok((await b.db.from("cleans").delete().eq("workspace_id", b.ws)).error, "cleans follow bookings");
  });

  await t.test("an import token opens one host's calendars only", async () => {
    assert.ok((await anon.rpc("sync_begin")).error);
    assert.ok((await anon.rpc("sync_feeds", { token: "x".repeat(72) })).error);
    const token = (await b.db.rpc("sync_begin")).data;
    assert.match(token, /^[0-9a-f-]{72}$/);
    assert.ifError((await anon.rpc("sync_feeds", { token })).error);
    assert.ok((await anon.rpc("sync_apply", { token, prop: a.pid, plat: "airbnb", events: [], problem: "" })).error);
    assert.ok((await b.db.schema("private").from("sync_tokens").select("*")).error);
  });
});

test("calendar imports", { skip: !TEST_SECRET && "no local Supabase" }, async (t) => {
  const admin = createClient(TEST_URL, TEST_SECRET, opts);
  const email = `${randomUUID()}@example.com`, password = randomUUID();
  await admin.auth.admin.createUser({ email, password, email_confirm: true });
  const db = createClient(TEST_URL, TEST_KEY, opts);
  await db.auth.signInWithPassword({ email, password });
  const ws = (await db.from("workspaces").insert({}).select().single()).data.id;
  const payload = toPayload(sampleDraft(randomUUID, "2026-12-27"));
  assert.ifError((await db.rpc("save_setup", { payload })).error);
  const prop = payload.properties[0].id, jess = payload.cleaners[0].id;
  const token = (await db.rpc("sync_begin")).data;
  const ev = (uid, from, to, more) => ({ uid, ref: "", name: "", checkin: day(from), checkout: day(to), maybe: false, ...more });
  const sync = async (plat, events, problem = "") => assert.ifError((await db.rpc("sync_apply", { token, prop, plat, events, problem })).error);
  const rows = async () => (await db.from("bookings").select("*, cleans(*)").eq("property_id", prop).order("checkin")).data.map((r) => ({ ...r, clean: [r.cleans].flat()[0] }));
  const longAgo = () => admin.from("bookings").update({ gone_at: new Date(Date.now() - 36e5).toISOString() }).eq("property_id", prop).not("gone_at", "is", null);

  await t.test("the first import isn't all flagged as new; later ones are", async () => {
    await sync("airbnb", [ev("a", 10, 13, { ref: "HMAAAAAA" })]);
    await sync("airbnb", [ev("a", 10, 13, { ref: "HMAAAAAA" }), ev("b", 20, 22, { ref: "HMBBBBBB" })]);
    const r = await rows();
    assert.equal(r.length, 2);
    assert.deepEqual(r.map((x) => !!x.acked_at), [true, false]);
    assert.equal(r[0].clean.clean_date, day(13));
  });

  await t.test("what the host typed survives; changed dates follow the reservation and need the cleaner again", async () => {
    const [a] = await rows();
    await db.from("bookings").update({ guest_name: "Priya", payout: 860 }).eq("id", a.id);
    assert.ifError((await db.from("cleans").update({ cleaner_id: jess, host_cleans: true }).eq("booking_id", a.id)).error);
    await sync("airbnb", [ev("a", 10, 13, { ref: "HMAAAAAA" }), ev("b", 20, 22, { ref: "HMBBBBBB" })]);
    assert.equal((await rows())[0].clean.cleaner_id, jess, "no change, same cleaner");
    await sync("airbnb", [ev("new-uid", 10, 14, { ref: "HMAAAAAA" }), ev("b", 20, 22, { ref: "HMBBBBBB" })]);
    const [after] = await rows();
    assert.deepEqual([after.id, after.guest_name, Number(after.payout), after.checkout], [a.id, "Priya", 860, day(14)]);
    assert.deepEqual([after.clean.cleaner_id, after.clean.host_cleans, after.clean.clean_date], [null, true, day(14)]);
  });

  await t.test("a failed check changes nothing", async () => {
    await sync("airbnb", [], "Airbnb didn't answer");
    assert.equal((await rows()).filter((r) => r.gone_at || r.cancelled_at).length, 0);
    const feed = (await db.from("feeds").select("*").eq("property_id", prop).eq("platform", "airbnb").single()).data;
    assert.equal(feed.error, "Airbnb didn't answer");
    assert.ok(feed.ok_at);
  });

  await t.test("a missing booking is cancelled only when a later check agrees, and can come back", async () => {
    await sync("airbnb", [ev("a", 10, 14, { ref: "HMAAAAAA" })]);
    await sync("airbnb", [ev("a", 10, 14, { ref: "HMAAAAAA" })]);
    assert.equal((await rows())[1].cancelled_at, null, "two quick checks aren't enough");
    await longAgo();
    await sync("airbnb", [ev("a", 10, 14, { ref: "HMAAAAAA" })]);
    let b = (await rows())[1];
    assert.ok(b.cancelled_at && !b.acked_at && !b.clean);
    // someone else books the same nights
    await sync("airbnb", [ev("a", 10, 14, { ref: "HMAAAAAA" }), ev("c", 20, 22, { ref: "HMCCCCCC" })]);
    assert.equal((await rows()).length, 3);
    await sync("airbnb", [ev("a", 10, 14, { ref: "HMAAAAAA" }), ev("b", 20, 22, { ref: "HMBBBBBB" })]);
    b = (await rows()).find((r) => r.ref === "HMBBBBBB");
    assert.ok(!b.cancelled_at && b.clean);
  });

  await t.test("Booking.com copies of an Airbnb stay are ignored; its own stays come in", async () => {
    await sync("booking", [ev("x", 10, 14, { maybe: true }), ev("y", 30, 33, { maybe: true }), ev("z", 12, 16, { maybe: true })]);
    assert.deepEqual((await rows()).filter((r) => r.source === "booking").map((r) => r.uid).sort(), ["y", "z"], "a part overlap could be a real double booking");
    // Airbnb then reports those nights as its own: the copy goes quietly
    await sync("airbnb", [ev("a", 10, 14, { ref: "HMAAAAAA" }), ev("b", 20, 22, { ref: "HMBBBBBB" }), ev("d", 30, 33, { ref: "HMDDDDDD" })]);
    await sync("booking", [ev("x", 10, 14, { maybe: true }), ev("y", 30, 33, { maybe: true })]);
    assert.equal((await rows()).filter((r) => r.uid === "y").length, 0);
  });

  await t.test("Booking.com's block loses a night a day: still one stay, and the host can put the real dates in", async () => {
    const p2 = payload.properties[1].id;
    const go = async (...evs) => assert.ifError((await db.rpc("sync_apply", { token, prop: p2, plat: "booking", events: evs.map(([u, a, b]) => ev(u, a, b, { maybe: true })), problem: "" })).error);
    const list = async () => (await db.from("bookings").select("*, cleans(*)").eq("property_id", p2).order("checkin")).data.map((r) => ({ ...r, clean: [r.cleans].flat()[0] }));
    const show = async () => (await list()).filter((r) => !r.cancelled_at).map((r) => [r.guest_name, r.checkin, r.checkout]);
    const later = () => admin.from("bookings").update({ gone_at: new Date(Date.now() - 36e5).toISOString() }).eq("property_id", p2).not("gone_at", "is", null);
    const dates = async (who, a, b, as = db) => (await as.rpc("set_stay_dates", { stay: who, new_in: day(a), new_out: day(b) })).data;
    await go(["b1", -3, 8], ["far", 40, 43]);
    await go(["b2", -2, 8], ["far", 40, 43]);
    await go(["b3", 0, 8], ["far", 40, 43]);
    await go(["b4", 1, 8], ["far", 40, 43]);
    assert.deepEqual(await show(), [["", day(-3), day(8)], ["", day(40), day(43)]]);

    // It was really two guests, and the cleaner was booked for the last day.
    const [one] = await list();
    await db.from("cleans").update({ cleaner_id: payload.cleaners[0].id }).eq("booking_id", one.id);
    const other = createClient(process.env.TEST_URL, process.env.TEST_KEY, { auth: { persistSession: false } });
    assert.equal(await dates(one.id, -3, 2, other) ?? "none", "none", "not signed in");
    assert.equal(await dates(one.id, -3, 9), "open");
    assert.equal(await dates(one.id, 2, 2), "dates");
    assert.equal(await dates(one.id, -3, 2), "");
    await db.from("bookings").update({ guest_name: "First" }).eq("id", one.id);
    assert.deepEqual(await show(), [["First", day(-3), day(2)], ["", day(2), day(8)], ["", day(40), day(43)]]);
    const two = (await list())[1];
    assert.equal(two.clean.cleaner_id, payload.cleaners[0].id);
    assert.ok(two.acked_at, "not news");
    await go(["b5", 1, 8], ["far", 40, 43]);
    assert.equal((await show()).length, 3, "the next check leaves the host's dates alone");

    // Changed their mind: the empty part is taken back. A named guest's nights aren't.
    assert.equal(await dates(one.id, -3, 4), "");
    await db.from("bookings").update({ guest_name: "Second" }).eq("id", (await list())[1].id);
    assert.equal(await dates(one.id, -3, 5), "clash");

    // Someone books the nights straight after: only those are new.
    await go(["b5", 1, 11], ["far", 40, 43]);
    assert.deepEqual(await show(), [["First", day(-3), day(4)], ["Second", day(4), day(8)], ["", day(8), day(11)], ["", day(40), day(43)]]);
    assert.equal((await list())[2].acked_at, null);

    // Nights open up again: believed on the second check.
    await go(["b5", 1, 7], ["far", 40, 43]);
    await go(["b5", 1, 7], ["far", 40, 43]);
    assert.equal((await show()).length, 4);
    await later();
    await go(["b5", 1, 7]);
    assert.deepEqual(await show(), [["First", day(-3), day(4)], ["Second", day(4), day(7)], ["", day(40), day(43)]]);
    await later();
    await go(["b5", 1, 7]);
    assert.equal((await show()).length, 2);
    await go(["b5", 1, 7], ["far2", 40, 43]);
    assert.equal((await list()).filter((r) => r.checkin === day(40)).length, 1, "back again is the same booking");
    await later(); await go(); await later(); await go();
    assert.deepEqual((await show()).map((x) => x[0]), ["First"], "whoever is staying now is never cancelled");
  });

  await t.test("a stay typed in by hand is linked, not doubled", async () => {
    const made = await db.from("bookings").insert({ workspace_id: ws, property_id: prop, guest_name: "Tom", checkin: day(50), checkout: day(52) }).select().single();
    await sync("stayz", [ev("s", 50, 52, { name: "Thomas B" })]);
    const tom = (await rows()).filter((r) => r.checkin === day(50));
    assert.deepEqual([tom.length, tom[0].id, tom[0].guest_name, tom[0].source], [1, made.data.id, "Tom", "stayz"]);
  });

  await t.test("hidden dates stay hidden with no clean, and past stays are never cancelled", async () => {
    const tom = (await rows()).find((r) => r.source === "stayz");
    await db.from("bookings").update({ hidden: true }).eq("id", tom.id);
    await db.from("bookings").insert({ workspace_id: ws, property_id: prop, source: "stayz", uid: "old", checkin: day(-9), checkout: day(-7) });
    await sync("stayz", [ev("s", 50, 53)]);
    const r = await rows();
    const hid = r.find((x) => x.id === tom.id), old = r.find((x) => x.uid === "old");
    assert.ok(hid.hidden && !hid.clean && hid.checkout === day(53));
    assert.ok(!old.gone_at && old.clean.done_at);
  });

  await t.test("editing setup keeps bookings; a changed link starts fresh; removing a cleaner frees the job", async () => {
    const before = (await rows()).length;
    await db.from("cleans").update({ cleaner_id: jess }).eq("property_id", prop);
    const p = structuredClone(payload);
    p.properties[0].ical_airbnb = "https://www.airbnb.com.au/calendar/ical/2.ics";
    p.cleaners.shift();
    assert.ifError((await db.rpc("save_setup", { payload: p })).error);
    const r = await rows();
    assert.equal(r.length, before);
    assert.ok(r.every((x) => !x.clean || x.clean.cleaner_id === null));
    assert.deepEqual((await db.from("feeds").select("platform").eq("property_id", prop).order("platform")).data.map((f) => f.platform), ["booking", "stayz"]);
    assert.deepEqual((await db.rpc("sync_feeds", { token })).data.map((f) => f.platform), ["airbnb"]);
  });
});
