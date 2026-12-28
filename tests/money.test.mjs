// Costs, receipts and the mortgage. The last test needs a local Supabase, like privacy.test.mjs.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { byCategory, cleansToPay, csv, forOtherMonths, moneyLines, mortgageMonths, nextMortgage, periodDates, readItem, readPayment, sums, total, within } from "../lib/money.ts";
import { sampleDraft, toPayload } from "../lib/setup.ts";

const T = "2027-01-10";
const pay = (month, amount, owed = 2400, paid_on = T) => ({ id: month + amount, property_id: "h", month, amount, owed, paid_on });
const books = (x) => ({ items: [], payments: [], jobs: [], laundry: [], ...x });

test("counts only money that has moved, from every place it's typed in", () => {
  const stay = (id, more) => ({ id, propertyId: "h", name: "Priya", payout: 800, paidOn: T, hidden: false, cancelled: false, ...more });
  const lines = moneyLines(books({
    items: [{ id: "1", property_id: null, clean_id: null, kind: "cost", what: "Insurance", category: "Insurance", amount: 0.1, tax: 0.01, on_date: T, receipt_path: "w/a.jpg" }, { id: "2", property_id: "h", kind: "income", what: "Refund", category: "Refund", amount: 20, tax: null, on_date: "2027-01-02" }],
    payments: [pay("2027-01-01", 300)],
    laundry: [{ id: "1", property_id: "h", label: "Priya", sent_on: T, cost: 0.2 }, { id: "2", property_id: "h", label: "x", sent_on: "2027-01-11", cost: 50 }, { id: "3", property_id: "h", label: "x", sent_on: T, cost: null }],
    jobs: [{ id: "1", property_id: "h", title: "Blind", done_on: T, cost: 100, claim: "paid", claim_got: 80, claim_on: T }, { id: "2", property_id: "h", title: "Tap", done_on: null, cost: 70, claim: "asked", claim_got: null, claim_on: T }],
  }), [stay("a"), stay("b", { paidOn: null }), stay("c", { hidden: true })], T);
  assert.deepEqual(sums(lines), { income: 900, costs: 100.3, mortgage: 300, left: 499.7, tax: 0.01 });
  assert.deepEqual(byCategory(lines), [["Repairs", 100], ["Linen and supplies", 0.2], ["Insurance", 0.1]]);
  assert.equal(lines.at(-1).what, "Refund", "newest first");
  assert.equal(within(lines, ["2027-01-03", "2027-01-31"]).length, lines.length - 1);
  assert.equal(total([0.1, 0.2]), 0.3);
});

test("a month's mortgage is what was paid for that month, even when it's paid early", () => {
  const lines = moneyLines(books({ payments: [pay("2026-12-01", 2400, 2400, "2026-12-03"), pay("2027-01-01", 1000, 2400, "2026-12-21")] }), [], T);
  const dec = ["2026-12-01", "2026-12-31"], jan = ["2027-01-01", "2027-01-31"];
  assert.equal(sums(within(lines, dec, true)).mortgage, 2400);
  assert.equal(sums(within(lines, jan, true)).mortgage, 1000);
  assert.deepEqual(forOtherMonths(lines, dec), [["2027-01-01", 1000]]);
  assert.deepEqual(forOtherMonths(lines, jan), []);
  assert.equal(sums(within(lines, ["2026-01-01", "2026-12-31"])).mortgage, 3400, "a year goes by the day it was paid");
});

test("months and tax years start and end on the right day", () => {
  assert.deepEqual(periodDates("month", "2027-02-10", "AU"), ["2027-02-01", "2027-02-28"]);
  assert.deepEqual(periodDates("last", "2027-01-31", "AU"), ["2026-12-01", "2026-12-31"]);
  assert.deepEqual(periodDates("year", T, "AU"), ["2026-07-01", "2027-06-30"]);
  assert.deepEqual(periodDates("prev", T, "AU"), ["2025-07-01", "2026-06-30"]);
  assert.deepEqual(periodDates("year", "2027-07-01", "AU"), ["2027-07-01", "2028-06-30"]);
  assert.deepEqual(periodDates("year", "2027-04-05", "GB"), ["2026-04-06", "2027-04-05"]);
  assert.deepEqual(periodDates("year", "2028-02-29", "ZA"), ["2027-03-01", "2028-02-29"]);
  assert.deepEqual(periodDates("year", T, "US"), ["2027-01-01", "2027-12-31"]);
});

test("part payments add up, and paid months stay paid", () => {
  const see = (list) => list.map((m) => [m.month.slice(0, 7), m.paid, m.left]);
  assert.deepEqual(see(mortgageMonths(2400, 11, [], T)), [["2027-01", 0, 2400]], "nothing logged: just the next one");
  assert.deepEqual(see(mortgageMonths(2400, 5, [], T)), [["2027-02", 0, 2400]], "no nagging about a month before they started");
  assert.deepEqual(see(mortgageMonths(2400, 11, [pay("2027-01-01", 1000), pay("2027-01-01", 900.1)], T)), [["2027-01", 1900.1, 499.9]]);
  assert.deepEqual(see(mortgageMonths(2600, 11, [pay("2027-01-01", 2400)], T)), [["2027-01", 2400, 0], ["2027-02", 0, 2600]], "a rate rise doesn't reopen January");
  const late = mortgageMonths(2400, 11, [pay("2026-11-01", 2400), pay("2026-12-01", 400)], T);
  assert.deepEqual(see(late), [["2026-11", 2400, 0], ["2026-12", 400, 2000], ["2027-01", 0, 2400]]);
  assert.equal(nextMortgage(late).due, "2026-12-11");
  assert.deepEqual(see(mortgageMonths(2400, 11, [pay("2027-02-01", 100)], T)), [["2027-01", 0, 2400]], "paying ahead doesn't hide this month");
  assert.equal(mortgageMonths(2400, 31, [], "2027-02-10")[0].due, "2027-02-28");
});

test("lists finished cleans a cleaner hasn't been paid for", () => {
  const s = (cleanId, more) => ({ cleanId, cleaned: true, cleanerId: "c", checkout: "2027-01-05", ...more });
  assert.deepEqual(cleansToPay([s("1"), s("2"), s("3", { cleaned: false }), s("4", { cleanerId: null }), s("5", { checkout: "2026-10-01" }), s("6", { cancelled: true })], [{ clean_id: "2" }, { clean_id: null }], T).map((x) => x.cleanId), ["1"]);
});

test("checks what was typed", () => {
  const f = { kind: "cost", what: " Chlorine ", category: "Repairs", amount: "1,110", date: T, hasTax: true };
  assert.deepEqual(readItem(f, T, 10), { kind: "cost", what: "Chlorine", category: "Repairs", amount: 1110, on_date: T, tax: 100.91 });
  assert.equal(readItem(f, T, null).tax, null);
  for (const bad of [{ amount: "0" }, { amount: "-4" }, { amount: "abc" }, { amount: "0.001" }, { amount: "" }, { what: " " }, { category: "" }, { category: "Refund" }, { date: "2027-01-11" }, { date: "2027-02-30" }]) assert.equal(typeof readItem({ ...f, ...bad }, T, 10), "string", JSON.stringify(bad));
  assert.deepEqual(readPayment({ amount: "500", date: T, month: "2027-01-01" }, T), { amount: 500, paid_on: T, month: "2027-01-01" });
  for (const bad of [{ amount: "" }, { month: "2027-01-02" }, { month: "" }, { date: "2028-01-01" }]) assert.equal(typeof readPayment({ amount: "5", date: T, month: "2027-01-01", ...bad }, T), "string");
});

test("the accountant's file can't run formulas", () => {
  const line = { home: "h", date: T, type: "cost", category: "Other", amount: 5, tax: null, receipt: "x" };
  const text = csv([{ ...line, what: '=HYPERLINK("x"),y' }, { ...line, home: null, type: "payout", what: "Jo", receipt: null }], { h: "A, B" }, "GST");
  assert.deepEqual(text.split("\r\n"), ["Date,Home,What,Category,Money in,Money out,GST included,Receipt photo", `${T},All homes,Jo,Other,5.00,,,`, `${T},"A, B","'=HYPERLINK(""x""),y",Other,,5.00,,Yes`, ""]);
});

const { TEST_URL, TEST_KEY, TEST_SECRET } = process.env;
test("money is private to the host and their managers", { skip: !TEST_SECRET && "no local Supabase" }, async (t) => {
  assert.match(TEST_URL, /127\.0\.0\.1|localhost/);
  const opts = { auth: { persistSession: false } }, admin = createClient(TEST_URL, TEST_SECRET, opts), anon = createClient(TEST_URL, TEST_KEY, opts);
  const ok = async (q) => { const r = await q; assert.ifError(r.error); return r.data; };
  const person = async () => {
    const email = `${randomUUID()}@example.com`, password = randomUUID();
    const made = await ok(admin.auth.admin.createUser({ email, password, email_confirm: true }));
    const db = createClient(TEST_URL, TEST_KEY, opts);
    await ok(db.auth.signInWithPassword({ email, password }));
    return { db, email, uid: made.user.id };
  };
  const host = async () => {
    const p = await person(), ws = (await ok(p.db.from("workspaces").insert({}).select().single())).id;
    const draft = sampleDraft(randomUUID, "2026-12-27");
    draft.props[0].mortgage = "2400"; draft.props[0].mortgageDay = "11";
    const payload = toPayload(draft), home = payload.properties[0].id;
    await ok(p.db.rpc("save_setup", { payload }));
    const path = `${ws}/${randomUUID()}.jpg`;
    await ok(p.db.storage.from("receipts").upload(path, Buffer.from("x"), { contentType: "image/jpeg" }));
    const item = await ok(p.db.from("money_items").insert({ workspace_id: ws, property_id: home, kind: "cost", what: "Pump", category: "Repairs", amount: 90, on_date: T, receipt_path: path }).select().single());
    const paid = await ok(p.db.from("mortgage_payments").insert({ workspace_id: ws, property_id: home, month: "2027-01-01", amount: 500, owed: 2400, paid_on: T }).select().single());
    return { ...p, ws, home, payload, path, item, paid };
  };
  const [a, b, k] = await Promise.all([host(), host(), person()]);

  await t.test("other hosts, cleaners and visitors get nothing", async () => {
    // k cleans for a
    const c = await ok(a.db.from("cleaners").insert({ workspace_id: a.ws, name: "Kim", email: k.email }).select().single());
    await ok(a.db.from("cleaner_properties").insert({ workspace_id: a.ws, cleaner_id: c.id, property_id: a.home }));
    await ok(admin.from("cleaners").update({ user_id: k.uid }).eq("id", c.id));
    for (const who of [b, k]) {
      for (const table of ["money_items", "mortgage_payments", "property_private"]) {
        assert.equal((await ok(who.db.from(table).select("*").eq("workspace_id", a.ws))).length, 0, table);
        assert.equal((await ok(who.db.from(table).delete().eq("workspace_id", a.ws).select())).length, 0, table);
      }
      assert.ok((await who.db.from("money_items").insert({ workspace_id: a.ws, kind: "cost", what: "x", category: "Other", amount: 1, on_date: T })).error);
      assert.ok((await who.db.storage.from("receipts").createSignedUrl(a.path, 60)).error);
      assert.ok((await who.db.storage.from("receipts").upload(`${a.ws}/x.jpg`, Buffer.from("x"), { contentType: "image/jpeg" })).error);
      await who.db.storage.from("receipts").remove([a.path]);
    }
    assert.ifError((await a.db.storage.from("receipts").createSignedUrl(a.path, 60)).error);
    for (const table of ["money_items", "mortgage_payments"]) assert.ok((await anon.from(table).select("*")).error, table);
    assert.equal((await fetch(`${TEST_URL}/storage/v1/object/public/receipts/${a.path}`)).ok, false);
  });

  await t.test("can't be tied to another host's home, clean or photo", async () => {
    const row = { workspace_id: b.ws, kind: "cost", what: "x", category: "Other", amount: 1, on_date: T };
    assert.ok((await b.db.from("money_items").insert({ ...row, property_id: a.home })).error);
    assert.ok((await b.db.from("money_items").insert({ ...row, receipt_path: a.path })).error);
    assert.ok((await b.db.from("mortgage_payments").insert({ workspace_id: b.ws, property_id: a.home, month: "2027-01-01", amount: 1, owed: 1, paid_on: T })).error);
    const stay = await ok(a.db.from("bookings").insert({ workspace_id: a.ws, property_id: a.home, guest_name: "Jo", checkin: "2027-01-01", checkout: "2027-01-03" }).select("id").single());
    const clean = (await ok(a.db.from("cleans").select("id").eq("booking_id", stay.id).single())).id;
    assert.ok((await b.db.from("money_items").insert({ ...row, clean_id: clean })).error);
    const mine = { ...row, workspace_id: a.ws, property_id: a.home, clean_id: clean };
    const kept = await ok(a.db.from("money_items").insert(mine).select().single());
    assert.equal((await a.db.from("money_items").insert(mine)).error.code, "23505", "a clean is paid once");
    await ok(a.db.from("bookings").delete().eq("id", stay.id));
    assert.equal((await ok(a.db.from("money_items").select("clean_id").eq("id", kept.id).single())).clean_id, null, "the cost outlives the booking");
  });

  await t.test("a manager can use it", async () => {
    const m = await person();
    const row = await ok(a.db.from("managers").insert({ workspace_id: a.ws, name: "Alex", email: m.email }).select("id").single());
    await ok(m.db.rpc("accept_manager", { invite: row.id }));
    assert.ok((await ok(m.db.from("money_items").select("id").eq("workspace_id", a.ws))).length);
    assert.ifError((await m.db.storage.from("receipts").createSignedUrl(a.path, 60)).error);
  });

  await t.test("each home has its own mortgage, and an old page can't wipe it", async () => {
    const see = async () => (await ok(b.db.from("property_private").select("mortgage_amount, mortgage_due_day").eq("property_id", b.home).single()));
    assert.deepEqual(Object.values(await see()).map(Number), [2400, 11]);
    const old = structuredClone(b.payload);
    for (const p of old.properties) { delete p.mortgage_amount; delete p.mortgage_due_day; }
    await ok(b.db.rpc("save_setup", { payload: old }));
    assert.equal(Number((await see()).mortgage_amount), 2400);
    b.payload.properties[0].mortgage_amount = null;
    await ok(b.db.rpc("save_setup", { payload: b.payload }));
    assert.equal((await see()).mortgage_amount, null);
  });

  await t.test("only the owner can reset, and it takes everything of theirs and nothing else", async () => {
    const m = await person();
    const row = await ok(a.db.from("managers").insert({ workspace_id: a.ws, name: "Kit", email: m.email }).select("id").single());
    await ok(m.db.rpc("accept_manager", { invite: row.id }));
    const deep = `${a.ws}/${randomUUID()}/one.jpg`; // cleaners' photos sit one folder further down
    await ok(admin.storage.from("clean-photos").upload(deep, Buffer.from("x"), { contentType: "image/jpeg" }));
    for (const who of [m, b, k]) {
      assert.ok((await who.db.rpc("reset_workspace", { ws: a.ws })).error);
      assert.deepEqual(await ok(who.db.rpc("reset_photos", { ws: a.ws })), []);
      await who.db.storage.from("clean-photos").remove([deep]);
      assert.ok((await who.db.from("workspaces").delete().eq("id", a.ws).select()).error, "no deleting it directly either");
    }
    assert.ok((await anon.rpc("reset_workspace", { ws: a.ws })).error);
    assert.ok((await anon.rpc("reset_photos", { ws: a.ws })).error);

    const files = await ok(a.db.rpc("reset_photos", { ws: a.ws }));
    assert.deepEqual(files.map((f) => f.path).sort(), [a.path, deep].sort());
    for (const f of files) await ok(a.db.storage.from(f.bucket).remove([f.path]));
    assert.deepEqual(await ok(a.db.rpc("reset_photos", { ws: a.ws })), []);
    const fresh = await ok(a.db.rpc("reset_workspace", { ws: a.ws }));
    for (const table of ["properties", "property_private", "bookings", "cleans", "cleaners", "managers", "money_items", "mortgage_payments", "message_templates", "upkeep_tasks"]) {
      assert.equal((await ok(admin.from(table).select("workspace_id").eq("workspace_id", a.ws))).length, 0, table);
    }
    for (const table of ["properties", "property_private", "cleaners", "money_items", "mortgage_payments"]) assert.ok((await ok(admin.from(table).select("workspace_id").eq("workspace_id", b.ws))).length, `the other host keeps their ${table}`);
    const mine = await ok(a.db.from("workspaces").select("id, setup_done_at"));
    assert.deepEqual(mine, [{ id: fresh, setup_done_at: null }], "back to a blank start");
    assert.equal((await ok(m.db.from("workspaces").select("id"))).length, 0, "the manager is out");
    assert.equal((await b.db.storage.from("receipts").createSignedUrl(b.path, 60)).error, null);
  });
});
