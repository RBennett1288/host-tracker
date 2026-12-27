// Reviews, money formats and settings, plus the database rules behind them.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { draftReview, isTrouble, toReview, reviewDaysLeft } from "../lib/review.ts";
import { COUNTRIES, greeting, moneyFormat, readSettings } from "../lib/region.ts";
import { filled } from "../lib/stays.ts";
import { parseCalendar } from "../lib/ical.ts";
import { addDays, longDate, todayIn } from "../lib/dates.ts";
import { sampleDraft, toPayload } from "../lib/setup.ts";

const facts = { name: "Priya Nair", guests: 4, condition: "spotless", ticks: ["dishes", "rubbish"], comms: "great" };

test("a good stay: first name only, only what was ticked, wording varies", () => {
  const texts = [0, 1, 2].map((version) => draftReview({ ...facts, version }));
  assert.equal(new Set(texts).size, 3);
  for (const t of texts) { assert.match(t, /Priya and group/); assert.doesNotMatch(t, /Nair|beds|undefined/); assert.match(t, /dishes done and the rubbish out/); }
  assert.doesNotMatch(draftReview({ ...facts, comms: "" }), /ommunication|reply|message/);
  assert.equal(draftReview({ ...facts, condition: "" }), "");
  assert.match(draftReview({ ...facts, name: "" }), /guests/i);
});

test("a bad stay: no praise, and problems only go in if the host says so", () => {
  const bad = { ...facts, condition: "messy", ticks: ["smoke", "party"], comms: "hard", damage: true };
  for (let version = 0; version < 6; version++) {
    assert.doesNotMatch(draftReview({ ...bad, version }), /pleasure|loved|lovely|Welcome back|recommend|happily|smoke|party|messy|damage|hard to reach/i);
  }
  const told = draftReview({ ...bad, mention: true });
  for (const w of ["messy", "a smoke smell and signs of a party", "damage", "hard to reach"]) assert.ok(told.includes(w), w);
  assert.ok(isTrouble("tidy", ["stains"]) && isTrouble("spotless", [], true) && !isTrouble("tidy", ["beds"]));
});

test("which stays want a review", () => {
  const s = (o) => ({ cancelled: false, hidden: false, review: null, source: "airbnb", closedBy: "", ...o });
  const t = "2026-12-28";
  const list = [s({ checkout: "2026-12-15" }), s({ checkout: "2026-12-14" }), s({ checkout: t }), s({ checkout: t, closedBy: "Jess" }),
    s({ checkout: "2026-12-20", source: "booking" }), s({ checkout: "2026-12-20", review: { done: true } }), s({ checkout: "2026-12-20", hidden: true }), s({ checkout: "2027-01-02" })];
  assert.deepEqual(toReview(list, t), [list[0], list[3]]);
  assert.equal(reviewDaysLeft(list[0], t), 1);
  assert.equal(reviewDaysLeft({ ...list[0], source: "stayz" }, t), null);
});

test("money reads right in each country", () => {
  const f = (country, currency) => moneyFormat({ country, currency });
  assert.equal(f("AU", "AUD").dollars(1250), "$1,250.00");
  assert.equal(f("AU", "AUD").dollars(-5), "−$5.00");
  assert.equal(f("AU", "AUD").wholeDollars(7260.4), "$7,260");
  assert.equal(f("GB", "GBP").dollars(1250), "£1,250.00");
  assert.equal(f("JP", "JPY").dollars(1250).replace("¥", "¥"), "¥1,250");
  for (const c of COUNTRIES) { assert.match(f(c.code, c.currency).dollars(1250), /1.?250/, c.code); for (const z of c.zones) assert.match(todayIn(z), /^\d{4}-\d\d-\d\d$/, z); }
});

test("settings are checked", () => {
  const good = { name: " Mel ", country: "GB", currency: "GBP", zone: "Europe/London", taxName: "VAT", taxRate: "20%" };
  assert.deepEqual(readSettings(good).row, { host_name: "Mel", country: "GB", currency: "GBP", time_zone: "Europe/London", tax_name: "VAT", tax_rate: 20 });
  assert.equal(readSettings({ ...good, taxRate: "" }).row.tax_rate, null);
  for (const bad of [{ country: "XX" }, { currency: "ABC" }, { zone: "Australia/Sydney" }, { taxRate: "abc" }, { taxRate: "90" }]) assert.ok(readSettings({ ...good, ...bad }).error, JSON.stringify(bad));
});

test("greetings, dates, nights filled, and calendar times where the host is", () => {
  assert.deepEqual([0, 719, 720, 1019, 1020].map(greeting), ["Good morning", "Good morning", "Good afternoon", "Good afternoon", "Good evening"]);
  assert.equal(longDate("2026-12-28"), "Monday 28 December");
  const s = (checkin, checkout, o = {}) => ({ checkin, checkout, cancelled: false, hidden: false, ...o });
  assert.equal(filled([[s("2026-11-28", "2026-12-04"), s("2026-12-03", "2026-12-05"), s("2026-12-29", "2027-01-03"), s("2026-12-10", "2026-12-20", { hidden: true })], []], "2026-12"), Math.round(7 / 62 * 100));
  const cal = "BEGIN:VCALENDAR\nBEGIN:VEVENT\nUID:1\nSUMMARY:Reserved\nDTSTART:20270101T200000Z\nDTEND:20270104T200000Z\nEND:VEVENT\nEND:VCALENDAR";
  assert.equal(parseCalendar(cal, "airbnb", "America/New_York")[0].checkin, "2027-01-01");
  assert.equal(parseCalendar(cal, "airbnb", "Australia/Sydney")[0].checkin, "2027-01-02");
});

const { TEST_URL, TEST_KEY, TEST_SECRET } = process.env;
test("guest checks and reviews stay with the host; today follows the host's clock", { skip: !TEST_SECRET && "no local Supabase" }, async () => {
  assert.match(TEST_URL, /127\.0\.0\.1|localhost/);
  const opts = { auth: { persistSession: false } }, admin = createClient(TEST_URL, TEST_SECRET, opts);
  const login = async () => {
    const email = `${randomUUID()}@example.com`, password = randomUUID();
    assert.ifError((await admin.auth.admin.createUser({ email, password, email_confirm: true })).error);
    const db = createClient(TEST_URL, TEST_KEY, opts);
    assert.ifError((await db.auth.signInWithPassword({ email, password })).error);
    return { db, email };
  };
  const ok = async (q) => { const { data, error } = await q; assert.ifError(error); return data; };
  const host = await login(), jess = await login(), rival = await login();
  const ws = (await ok(host.db.from("workspaces").insert({ host_name: "Mel" }).select().single()));
  const theirs = await ok(rival.db.from("workspaces").insert({ host_name: "Rival" }).select().single());
  assert.deepEqual([ws.country, ws.currency, ws.time_zone, ws.tax_rate], ["AU", "AUD", "Australia/Sydney", null]);

  // Two zones that are never on the same date.
  for (const zone of ["Pacific/Kiritimati", "Pacific/Honolulu"]) await ok(host.db.from("workspaces").update({ time_zone: zone }).eq("id", ws.id).select().single());
  for (const bad of ["Nowhere/Place", "x", "'; drop table"]) assert.ok((await host.db.from("workspaces").update({ time_zone: bad }).eq("id", ws.id)).error, bad);

  const payload = toPayload(sampleDraft(randomUUID, "2026-12-27"));
  payload.properties = payload.properties.slice(0, 1);
  const pid = payload.properties[0].id;
  payload.cleaners = [{ id: randomUUID(), name: "Jess", email: jess.email, property_ids: [pid] }];
  await ok(host.db.rpc("save_setup", { payload }));
  const today = todayIn("Pacific/Honolulu");
  const b = await ok(host.db.from("bookings").insert({ workspace_id: ws.id, property_id: pid, guest_name: "Secret Guest", checkin: addDays(today, -2), checkout: today, guests: 2 }).select("id").single());
  const clean = await ok(host.db.from("cleans").update({ cleaner_id: payload.cleaners[0].id }).eq("booking_id", b.id).select("id, done_at").single());
  assert.equal(clean.done_at, null, "still today in Honolulu");
  for (const i of (await ok(jess.db.rpc("cleaner_home"))).invites) await ok(jess.db.rpc("accept_invite", { invite: i.id }));
  const job = (await ok(jess.db.rpc("cleaner_home"))).jobs[0];
  assert.deepEqual([job.today, job.zone, job.mine], [today, "Pacific/Honolulu", true]);

  const close = (more) => jess.db.rpc("close_job", { clean: clean.id, restock: [], damage: false, damage_text: "", notes: "", photos: [], guest_condition: "messy", guest_ticks: ["smoke", "smoke"], guest_note: " Ash on the deck ", ...more });
  assert.ok((await close({ guest_condition: "awful" })).error);
  assert.ok((await close({ guest_ticks: ["made_up"] })).error);
  assert.equal(await ok(close({})), true);
  const got = await ok(host.db.from("closeouts").select("*").eq("clean_id", clean.id).single());
  assert.deepEqual([got.guest_condition, got.guest_ticks, got.guest_note], ["messy", ["smoke"], "Ash on the deck"]);
  assert.doesNotMatch(JSON.stringify([await ok(jess.db.rpc("cleaner_home")), await ok(jess.db.rpc("job_sheet", { clean: clean.id }))]), /Secret|"messy"|"smoke"|Ash on|guest_/);

  const review = { booking_id: b.id, workspace_id: ws.id, guest_condition: "messy", guest_ticks: ["smoke"], communication: "fine", body: "They stayed." };
  await ok(host.db.from("guest_reviews").upsert(review).select().single());
  for (const who of [jess, rival]) {
    assert.deepEqual((await who.db.from("guest_reviews").select("*")).data, []);
    assert.ok((await who.db.from("guest_reviews").upsert(review)).error);
    assert.deepEqual((await who.db.from("guest_reviews").update({ body: "x" }).eq("booking_id", b.id).select()).data, []);
  }
  assert.ok((await rival.db.from("guest_reviews").insert({ ...review, workspace_id: theirs.id })).error, "someone else's booking in my workspace");
  assert.ok((await createClient(TEST_URL, TEST_KEY, opts).from("guest_reviews").select("*")).error);
});
