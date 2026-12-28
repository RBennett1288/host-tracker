// The app's own subscription. The last test needs a local Supabase, like privacy.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";
import { currentSub, describe, isTestKey } from "../lib/plan.ts";

const { TEST_URL, TEST_KEY, TEST_SECRET, TEST_DB, PUSH_TEST_SECRET } = process.env;
const at = (iso) => Date.parse(iso) / 1000;
const sub = (o = {}) => ({ id: "sub_1", status: "active", created: 1, trial_end: null, cancel_at_period_end: false, cancel_at: null,
  items: { data: [{ current_period_end: at("2027-01-27T20:00:00Z"), quantity: 1, price: { unit_amount: 1500, recurring: { interval: "month" } } }] }, ...o });
const zone = "Australia/Sydney";

test("a real-money key is refused", () => {
  assert.ok(isTestKey("sk_test_" + "a1".repeat(12)));
  assert.ok(isTestKey("rk_test_" + "a1".repeat(12)));
  for (const k of ["sk_live_" + "a1".repeat(12), "pk_test_" + "a1".repeat(12), "", "sk_test_", "x sk_test_" + "a1".repeat(12)]) assert.ok(!isTestKey(k), k);
});

test("dates and amounts match the host's own day", () => {
  assert.deepEqual(describe(sub(), zone), { state: "active", name: "Monthly", price: "$15.00 a month", amount: "$15.00", trialEnds: "", next: "Thu 28 Jan 2027", ends: "" });
  const trial = describe(sub({ status: "trialing", trial_end: at("2027-01-27T20:00:00Z") }), zone);
  assert.deepEqual([trial.state, trial.trialEnds, trial.next], ["trial", "Thu 28 Jan 2027", "Thu 28 Jan 2027"]);
  const ending = describe(sub({ cancel_at_period_end: true }), zone);
  assert.deepEqual([ending.state, ending.next, ending.ends], ["ending", "", "Thu 28 Jan 2027"]);
  assert.equal(describe(sub({ cancel_at: at("2027-01-10T00:00:00Z") }), zone).ends, "Sun 10 Jan 2027");
  assert.equal(describe(sub({ status: "past_due" }), zone).state, "late");
});

test("only a subscription that's running counts", () => {
  for (const status of ["canceled", "incomplete", "incomplete_expired", "paused"]) assert.equal(currentSub([sub({ status })]), undefined, status);
  assert.equal(currentSub([sub({ id: "old", status: "canceled", created: 9 }), sub({ id: "now", created: 5 })]).id, "now");
});

test("nobody can point themselves at someone else's payments", { skip: !(TEST_SECRET && TEST_DB && PUSH_TEST_SECRET) && "no local Supabase" }, async () => {
  assert.match(TEST_URL, /127\.0\.0\.1|localhost/);
  const opts = { auth: { persistSession: false } }, admin = createClient(TEST_URL, TEST_SECRET, opts), anon = createClient(TEST_URL, TEST_KEY, opts);
  const person = async () => {
    const email = `${randomUUID()}@example.com`, password = randomUUID(), db = createClient(TEST_URL, TEST_KEY, opts);
    const made = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    assert.ifError(made.error);
    assert.ifError((await db.auth.signInWithPassword({ email, password })).error);
    return { db, id: made.data.user.id };
  };
  const [a, b] = await Promise.all([person(), person()]), customer = "cus_" + randomUUID().replaceAll("-", ""), secret = PUSH_TEST_SECRET;
  execSync(TEST_DB, { input: `insert into private.billing_testers values ('${a.id}');` });
  const mine = async (x) => (await x.db.rpc("my_billing")).data;
  assert.deepEqual(await mine(a), { open: true, customer: null });
  assert.ok((await a.db.rpc("save_billing", { secret: "f".repeat(64), customer })).error, "the app's password is needed");
  assert.ok((await b.db.rpc("save_billing", { secret, customer })).error, "only people trying it out");
  assert.ok((await anon.rpc("save_billing", { secret, customer })).error);
  assert.ok((await anon.rpc("my_billing")).error);
  assert.ifError((await a.db.rpc("save_billing", { secret, customer })).error);
  assert.deepEqual(await mine(a), { open: true, customer });
  assert.deepEqual(await mine(b), { open: false, customer: null });
  // Starting the app again keeps track of the subscription.
  const ws = (await a.db.from("workspaces").insert({}).select().single()).data.id;
  assert.ifError((await a.db.rpc("reset_workspace", { ws })).error);
  assert.equal((await mine(a)).customer, customer);
});
