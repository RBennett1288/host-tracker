// The host's own cancellation policy, and the money kept when someone cancels.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { guessAirbnb, policyLines, policyText, PRESETS, readPolicy, refundFor, suggestKept } from "../lib/cancel.ts";
import { addDays, todayIn } from "../lib/dates.ts";
import { moneyLines, sums } from "../lib/money.ts";
import { sampleDraft, toPayload } from "../lib/setup.ts";
import { earns, paidInMonth, payoutDate, payouts, rowToStay, worth } from "../lib/stays.ts";

const form = (rules, more = {}) => ({ rules: rules.map(([days, refund]) => ({ days: String(days), refund: String(refund) })), cleanBack: true, note: "", airbnb: "", airbnbLong: "", ...more });
const policy = (rules, more) => readPolicy(form(rules, more)).policy;
const stay = (more = {}) => rowToStay({ id: "b", property_id: "p", source: "manual", guest_name: "Marcus", checkin: "2027-02-20", checkout: "2027-02-23", guests: 2, payout: 900, paid_on: null, dog: false, notes: "", acked_at: "x", cancelled_at: null, hidden: false, cleans: null, ...more });
const gone = { cancelled_at: "2027-02-10T02:00:00Z" };

test("a policy is checked before it's saved", () => {
  assert.deepEqual(policy([[7, 50], [14, 100]]).rules, [{ days: 14, refund: 100 }, { days: 7, refund: 50 }]);
  for (const bad of [[], [["", 50]], [[7, ""]], [[7, 101]], [[366, 10]], [[-1, 10]], [[1.5, 10]], [["x", 10]], [[7, 50], [7, 40]], [[14, 50], [7, 100]], Array.from({ length: 7 }, (_, i) => [i, 10])]) assert.ok(readPolicy(form(bad)).error, JSON.stringify(bad));
  assert.ok(readPolicy(form([[1, 100]], { note: "x".repeat(1001) })).error);
  for (const p of PRESETS) assert.ok(readPolicy(form(p.rules.map((r) => [r.days, r.refund]))).policy, p.name);
});

test("the policy reads in plain words with no gaps", () => {
  assert.deepEqual(policyLines(policy([[14, 100], [7, 50]])), ["14 days or more before check-in: full refund", "7 to 13 days before check-in: 50% refund", "Less than 7 days before check-in: no refund", "The cleaning fee is always refunded"]);
  assert.deepEqual(policyLines(policy([[2, 100], [1, 50], [0, 10]], { cleanBack: false })), ["2 days or more before check-in: full refund", "1 day before check-in: 50% refund", "Less than 1 day before check-in: 10% refund"]);
  assert.deepEqual(policyLines(policy([[0, 100]])), ["Any time before check-in: full refund"]);
  assert.match(policyText(policy([[1, 100]], { note: "Call me" })), /^Cancellation policy\n- 1 day or more.*\n\nCall me$/s);
});

test("what the host keeps comes from the policy, for direct bookings only", () => {
  const p = policy([[14, 100], [7, 50]]);
  assert.deepEqual([20, 14, 13, 7, 6, 0, -1].map((d) => refundFor(p, d)), [100, 100, 50, 50, 0, 0, 0]);
  assert.equal(suggestKept(p, stay(), 180, "2027-02-10").kept, 360);
  assert.equal(suggestKept(p, stay(), null, "2027-02-10").kept, 450);
  assert.equal(suggestKept(p, stay(), 180, "2027-01-10").kept, 0);
  assert.equal(suggestKept(p, stay({ payout: 100 }), 180, "2027-02-19").kept, 0);
  assert.equal(suggestKept(policy([[1, 67]], { cleanBack: false }), stay({ payout: 99.99 }), 180, "2027-02-01").kept, 33);
  for (const s of [stay({ source: "airbnb" }), stay({ payout: null })]) assert.equal(suggestKept(p, s, 180, "2027-02-10"), null);
  assert.equal(suggestKept(null, stay(), 180, "2027-02-10"), null);
});

test("Airbnb cancellations are estimated from the policy picked there", () => {
  const on = { flexible: "", moderate: "", limited: "", firm: "" }, kept = (airbnb, days, more = {}, fee = 180) => guessAirbnb(policy([[1, 100]], { airbnb, airbnbLong: "firm_long" }), stay({ source: "airbnb", ...more }), fee, addDays("2027-02-20", -days))?.kept;
  assert.deepEqual([1, 0].map((d) => kept("flexible", d)), [0, 240]);
  assert.deepEqual([5, 4, 0].map((d) => kept("moderate", d)), [0, 480, 480]); // one night, and half the other two
  assert.deepEqual([14, 13, 7, 6].map((d) => kept("limited", d)), [0, 360, 360, 720]);
  assert.deepEqual([30, 29, 7, 6].map((d) => kept("firm", d)), [0, 360, 360, 720]);
  assert.equal(kept("firm", 6, {}, null), 900);
  assert.equal(kept("firm", 6, { payout: 100 }), 0);
  const long = { checkout: "2027-04-21", payout: 6000 }; // 60 nights
  assert.deepEqual([30, 29].map((d) => kept("firm", d, long, null)), [0, 3000]);
  assert.equal(guessAirbnb(policy([[1, 100]], { airbnbLong: "strict_long" }), stay({ source: "airbnb", ...long }), null, "2026-12-01").kept, 3000);
  for (const more of [{ source: "booking" }, { source: "manual" }, { payout: null }]) assert.equal(kept("firm", 6, more), undefined);
  assert.equal(kept("", 6), undefined);
  assert.equal(guessAirbnb(null, stay({ source: "airbnb" }), null, "2027-02-19"), null);
  assert.equal(policy([[1, 100]], { airbnb: "made up" }).airbnb, "");
  assert.ok(Object.keys(on).every((k) => policy([[1, 100]], { airbnb: k }).airbnb === k));
});

test("Money counts what was kept, not the whole payout", () => {
  const books = { items: [], payments: [], jobs: [], laundry: [] }, lines = (s) => moneyLines(books, [s], "2027-02-11").map((l) => [l.category, l.amount]);
  assert.equal(earns(stay(gone)), false);
  const owed = stay({ ...gone, kept: 360 });
  assert.deepEqual([worth(owed), payouts([owed], "2027-02-11").expectedTotal, payouts([owed], "2027-02-11").paidTotal, payoutDate(owed)], [360, 360, 0, "2027-02-10"]);
  assert.deepEqual(lines(owed), []);
  const paid = stay({ ...gone, kept: "360.00", paid_on: "2027-02-11" });
  assert.deepEqual(lines(paid), [["Cancellation fee", 360]]);
  assert.equal(sums(moneyLines(books, [paid], "2027-02-11")).income, 360);
  assert.equal(paidInMonth([paid], "2027-02"), 360);
  // Paid, then all given back; and one nobody has looked at yet.
  assert.deepEqual(lines(stay({ ...gone, kept: 0, paid_on: "2027-02-01" })), []);
  assert.deepEqual(lines(stay({ ...gone, paid_on: "2027-02-01" })), [["Cancellation fee", 900]]);
  assert.deepEqual(lines(stay({ paid_on: "2027-02-01" })), [["Guest payout", 900]]);
  assert.equal(worth(stay({ ...gone, kept: 360, hidden: true })), 0);
  assert.equal(payoutDate(stay({ ...gone, source: "airbnb" })), "2027-02-21");
});

const { TEST_URL, TEST_KEY, TEST_SECRET } = process.env;
test("policies and fees stay with the host", { skip: !TEST_SECRET && "no local Supabase" }, async (t) => {
  assert.match(TEST_URL, /127\.0\.0\.1|localhost/);
  const opts = { auth: { persistSession: false } }, admin = createClient(TEST_URL, TEST_SECRET, opts), anon = createClient(TEST_URL, TEST_KEY, opts);
  const ok = async (q) => { const { data, error } = await q; assert.ifError(error); return data; };
  const login = async () => {
    const email = `${randomUUID()}@example.com`, password = randomUUID();
    await ok(admin.auth.admin.createUser({ email, password, email_confirm: true }));
    const db = createClient(TEST_URL, TEST_KEY, opts);
    await ok(db.auth.signInWithPassword({ email, password }));
    return { db, email };
  };
  const [owner, boss, jess, other] = await Promise.all([login(), login(), login(), login()]);
  const ws = (await ok(owner.db.from("workspaces").insert({ host_name: "Mel" }).select().single())).id;
  await ok(other.db.from("workspaces").insert({}));
  const payload = toPayload(sampleDraft(randomUUID, "2026-12-27")), cleaner = randomUUID(), pid = payload.properties[0].id, today = todayIn("Australia/Sydney");
  payload.cleaners = [{ id: cleaner, name: "Jess", email: jess.email, property_ids: payload.properties.map((p) => p.id) }];
  await ok(owner.db.rpc("save_setup", { payload }));
  await ok(owner.db.from("managers").insert({ workspace_id: ws, name: "Alex", email: boss.email }));
  await ok(boss.db.rpc("accept_manager", { invite: (await ok(boss.db.rpc("manager_invites")))[0].id }));
  for (const i of (await ok(jess.db.rpc("cleaner_home"))).invites) await ok(jess.db.rpc("accept_invite", { invite: i.id }));
  const row = { workspace_id: ws, rules: [{ days: 7, refund: 100 }] };

  await t.test("the host and manager can set the policy, nobody else can see or touch it", async () => {
    await ok(owner.db.from("cancel_policies").upsert(row));
    await ok(boss.db.from("cancel_policies").upsert({ ...row, note: "Hello" }));
    assert.equal((await ok(owner.db.from("cancel_policies").select("*"))).length, 1);
    for (const who of [jess, other]) {
      assert.deepEqual(await ok(who.db.from("cancel_policies").select("*")), []);
      assert.ok((await who.db.from("cancel_policies").upsert({ ...row, note: "x" })).error);
      await who.db.from("cancel_policies").delete().eq("workspace_id", ws);
    }
    assert.ok((await anon.from("cancel_policies").select("*")).error);
    assert.equal((await ok(owner.db.from("cancel_policies").select("note").single())).note, "Hello");
    for (const rules of [[], {}, Array(7).fill({ days: 1, refund: 1 })]) assert.ok((await owner.db.from("cancel_policies").upsert({ ...row, rules })).error);
    assert.ok((await owner.db.from("cancel_policies").upsert({ ...row, airbnb: "x" })).error);
  });

  await t.test("cancelling takes the clean away, and coming back clears the fee", async () => {
    const book = async () => (await ok(owner.db.from("bookings").insert({ workspace_id: ws, property_id: pid, guest_name: "Guest", payout: 900, checkin: addDays(today, 5), checkout: addDays(today, 8) }).select().single())).id;
    const id = await book(), cleans = () => ok(owner.db.from("cleans").select("cleaner_id").eq("booking_id", id)), jobs = async () => (await ok(jess.db.rpc("cleaner_home"))).jobs.length;
    const change = (x) => owner.db.from("bookings").update(x).eq("id", id).select("kept, paid_on").single();
    await ok(owner.db.from("cleans").update({ cleaner_id: cleaner }).eq("booking_id", id));
    const before = await jobs();
    assert.ok((await change({ kept: 100 })).error, "nothing is kept from a live stay");
    await ok(change({ cancelled_at: new Date().toISOString(), kept: 450, paid_on: today }));
    assert.equal((await cleans()).length, 0);
    assert.equal(await jobs(), before - 1);
    assert.ok((await change({ kept: -1 })).error);
    assert.equal((await ok(jess.db.from("bookings").select("*"))).length, 0);
    assert.deepEqual(await ok(other.db.from("bookings").update({ kept: 1 }).eq("id", id).select()), []);
    assert.deepEqual(await ok(change({ cancelled_at: null })), { kept: null, paid_on: null });
    assert.deepEqual(await cleans(), [{ cleaner_id: null }]);
    // A tick from before, with no fee ever recorded, stays put.
    await ok(change({ paid_on: today }));
    await ok(change({ cancelled_at: new Date().toISOString() }));
    assert.deepEqual(await ok(change({ cancelled_at: null })), { kept: null, paid_on: today });
  });
});
