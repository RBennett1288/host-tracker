// Calendar links going out. The last test needs a local Supabase, like privacy.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { parseCalendar } from "../lib/ical.ts";
import { LINK_FILE, makeCalendar } from "../lib/outgoing.ts";
import { sampleDraft, toPayload } from "../lib/setup.ts";

const at = new Date("2027-01-09T22:00:00.123Z");

test("writes a calendar other sites can read", () => {
  const text = makeCalendar([{ id: "a1", checkin: "2027-01-12", checkout: "2027-01-15" }], "2027-01-10", at);
  assert.ok(text.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n") && text.endsWith("END:VCALENDAR\r\n"));
  assert.ok(text.includes("UID:a1@host-tracker\r\nDTSTAMP:20270109T220000Z\r\nDTSTART;VALUE=DATE:20270112\r\nDTEND;VALUE=DATE:20270115\r\n"));
  assert.ok(text.split("\r\n").every((l) => l.length <= 75 && !l.includes("\n")));
  const empty = makeCalendar([], "2027-01-10", at);
  assert.ok(empty.includes("DTSTART;VALUE=DATE:20270109\r\nDTEND;VALUE=DATE:20270110"), "an empty one only covers last night");
});

test("our own blocks coming back aren't taken for guests", () => {
  const ours = makeCalendar([{ id: "a1", checkin: "2027-01-12", checkout: "2027-01-15" }], "2027-01-10", at);
  for (const p of ["airbnb", "booking", "stayz"]) {
    assert.deepEqual(parseCalendar(ours, p), []);
    assert.deepEqual(parseCalendar(ours.replace("a1@host-tracker", "x").replace("SUMMARY:", "SUMMARY:Reserved - "), p), []);
  }
});

test("only proper addresses get as far as the database", () => {
  assert.ok(LINK_FILE.test("a".repeat(64) + ".ics"));
  for (const bad of ["a".repeat(64), "a".repeat(63) + ".ics", "A".repeat(64) + ".ics", "a".repeat(64) + ".ics\n"]) assert.ok(!LINK_FILE.test(bad), bad);
});

const { TEST_URL, TEST_KEY, TEST_SECRET } = process.env;
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const opts = { auth: { persistSession: false } };

test("links share the right dates and nothing else", { skip: !TEST_SECRET && "no local Supabase" }, async (t) => {
  assert.match(TEST_URL, /127\.0\.0\.1|localhost/);
  const admin = createClient(TEST_URL, TEST_SECRET, opts), anon = createClient(TEST_URL, TEST_KEY, opts);
  const host = async () => {
    const email = `${randomUUID()}@example.com`, password = randomUUID();
    assert.ifError((await admin.auth.admin.createUser({ email, password, email_confirm: true })).error);
    const db = createClient(TEST_URL, TEST_KEY, opts);
    await db.auth.signInWithPassword({ email, password });
    const ws = (await db.from("workspaces").insert({}).select().single()).data.id;
    const payload = toPayload(sampleDraft(randomUUID, "2026-12-27"));
    assert.ifError((await db.rpc("save_setup", { payload })).error);
    assert.ifError((await db.rpc("save_setup", { payload })).error); // saving Setup again keeps the links
    return { db, ws, prop: payload.properties[0].id, other: payload.properties[1].id, homes: payload.properties.length };
  };
  const [a, b] = await Promise.all([host(), host()]);
  const links = async (h) => (await h.db.from("calendar_links").select("*")).data;
  const key = async (platform, prop = a.prop) => (await links(a)).find((x) => x.property_id === prop && x.platform === platform).key;
  const feed = async (k) => { const r = await anon.rpc("calendar_feed", { link_key: k }); assert.ifError(r.error); return r.data; };

  await t.test("every home gets its own long link for each site", async () => {
    const mine = await links(a);
    assert.equal(mine.length, a.homes * 4);
    assert.equal(new Set(mine.map((x) => x.key)).size, mine.length);
    assert.ok(mine.every((x) => /^[0-9a-f]{64}$/.test(x.key) && x.workspace_id === a.ws));
  });

  const names = {};
  await t.test("each site hears about everyone's stays but its own", async () => {
    const add = async (source, from, to, more = {}) => {
      const r = await admin.from("bookings").insert({ workspace_id: a.ws, property_id: a.prop, source, guest_name: "Secret Guest", payout: 987, checkin: day(from), checkout: day(to), ...more }).select().single();
      assert.ifError(r.error); names[r.data.id] = `${source}${from}`;
    };
    for (const x of ["airbnb", "booking", "stayz", "manual"]) await add(x, 10 + 10 * ["airbnb", "booking", "stayz", "manual"].indexOf(x), 13 + 10 * ["airbnb", "booking", "stayz", "manual"].indexOf(x));
    await add("manual", 60, 62, { hidden: true });
    await add("manual", 70, 72, { cancelled_at: new Date().toISOString() });
    await add("manual", -9, -5);
    await add("manual", 80, 82, { property_id: a.other });
    const seen = async (p) => (await feed(await key(p))).map((x) => names[x.id]);
    assert.deepEqual(await seen("airbnb"), ["booking20", "stayz30", "manual40"]);
    assert.deepEqual(await seen("booking"), ["airbnb10", "stayz30", "manual40"]);
    assert.deepEqual(await seen("stayz"), ["airbnb10", "booking20", "manual40"]);
    assert.deepEqual(await seen("other"), ["airbnb10", "booking20", "stayz30", "manual40"]);
    assert.deepEqual((await feed(await key("airbnb", a.other))).map((x) => names[x.id]), ["manual80"]);
  });

  await t.test("dates only: no names, no money", async () => {
    const f = await feed(await key("airbnb"));
    assert.ok(f.every((x) => Object.keys(x).sort().join() === "checkin,checkout,id"));
    assert.ok((await links(a)).find((x) => x.property_id === a.prop && x.platform === "airbnb").read_at);
  });

  await t.test("a wrong key opens nothing", async () => {
    assert.equal(await feed("0".repeat(64)), null);
    assert.equal(await feed(""), null);
    assert.ok((await anon.from("calendar_links").select("*")).error, "signed-out visitors can't list links");
  });

  await t.test("other hosts can't see, make or remove your links", async () => {
    assert.equal((await b.db.from("calendar_links").select("*").eq("workspace_id", a.ws)).data.length, 0);
    assert.equal((await b.db.from("calendar_links").delete().eq("workspace_id", a.ws).select()).data?.length, 0);
    assert.ok((await b.db.from("calendar_links").insert({ workspace_id: a.ws, property_id: a.prop, platform: "airbnb" })).error);
    assert.ok((await b.db.from("calendar_links").insert({ workspace_id: b.ws, property_id: a.prop, platform: "airbnb" })).error);
    assert.equal((await links(a)).length, a.homes * 4);
  });

  await t.test("a new link stops the old one, and nobody picks their own key", async () => {
    const old = await key("stayz");
    const own = { workspace_id: a.ws, property_id: a.prop, platform: "stayz" };
    assert.ifError((await a.db.from("calendar_links").delete().eq("property_id", a.prop).eq("platform", "stayz")).error);
    assert.ok((await a.db.from("calendar_links").insert({ ...own, key: "easy" })).error);
    assert.ifError((await a.db.from("calendar_links").insert(own)).error);
    assert.equal(await feed(old), null);
    assert.ok(await feed(await key("stayz")));
  });
});
