// Cleaners' payment details and invoices. The second half needs a local Supabase, like privacy.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { sampleDraft, toPayload } from "../lib/setup.ts";
import { todayIn, addDays } from "../lib/dates.ts";
import { cleansToPay } from "../lib/money.ts";
import { NO_DETAILS, payWords, readDetails, readInvoice, validAbn } from "../lib/pay.ts";

const { TEST_URL, TEST_KEY, TEST_SECRET } = process.env;
const opts = { auth: { persistSession: false } };
const day = (n) => addDays(todayIn("Australia/Sydney"), n);
const good = { ...NO_DETAILS, pay_name: "Jess Cleans", account_name: "J  Example", bank_code: "062000", account_number: "1234 5678" };

test("payment details are checked and tidied", () => {
  assert.ok(validAbn("51824753556") && !validAbn("51824753557") && !validAbn("0182475355"));
  const d = readDetails({ ...good, tax_id: "51824753556" }, "AU");
  assert.deepEqual([d.bank_code, d.tax_id, d.account_name], ["062-000", "51 824 753 556", "J Example"]);
  assert.match(readDetails({ ...good, bank_code: "06200" }, "AU"), /BSB/);
  assert.match(readDetails({ ...good, tax_id: "12345678901" }, "AU"), /ABN/);
  assert.match(readDetails({ ...good, account_number: "" }, "AU"), /account number/);
  assert.match(readDetails({ ...good, account_number: "" }, "FR"), /IBAN/);
  assert.equal(typeof readDetails({ ...good, bank_code: "" }, "NZ"), "object");
  assert.equal(payWords("GB").code, "Sort code");
  assert.equal(payWords("TH").tax, "Tax number");
});

test("invoices are checked", () => {
  const f = { number: " 7 ", amount: "1,180.5", date: "2027-01-02", note: "", cleans: [] }, id = randomUUID();
  assert.match(readInvoice(f, "2027-01-02", false), /Tick/);
  assert.deepEqual(readInvoice({ ...f, cleans: [id, id, "x"] }, "2027-01-02", false), { amount: 1180.5, on_date: "2027-01-02", number: "7", note: "", cleans: [id] });
  assert.match(readInvoice(f, "2027-01-01", true), /future/);
  assert.match(readInvoice({ ...f, amount: "0.001" }, "2027-01-02", true), /total/);
});

test("a clean on an invoice isn't also waiting to be marked as paid", () => {
  const s = { cleanId: "c", cleaned: true, cancelled: false, hidden: false, cleanerId: "k", checkout: "2027-01-01" };
  assert.equal(cleansToPay([s], [], "2027-01-02").length, 1);
  assert.equal(cleansToPay([s], [], "2027-01-02", [{ clean_ids: ["c"] }]).length, 0);
});

test("paying cleaners", { skip: !TEST_SECRET && "no local Supabase" }, async (t) => {
  assert.match(TEST_URL, /127\.0\.0\.1|localhost/);
  const admin = createClient(TEST_URL, TEST_SECRET, opts), anon = createClient(TEST_URL, TEST_KEY, opts);
  const ok = async (q) => { const { data, error } = await q; assert.ifError(error); return data; };
  const login = async () => {
    const email = `${randomUUID()}@example.com`, password = randomUUID(), db = createClient(TEST_URL, TEST_KEY, opts);
    await ok(admin.auth.admin.createUser({ email, password, email_confirm: true }));
    await ok(db.auth.signInWithPassword({ email, password }));
    return { db, email };
  };
  const [host, other, jess, tia] = await Promise.all([login(), login(), login(), login()]);
  const setUp = async (who, name) => {
    const ws = (await ok(who.db.from("workspaces").insert({ host_name: name }).select().single())).id;
    const payload = toPayload(sampleDraft(randomUUID, "2026-12-27")), homes = payload.properties.map((p) => p.id);
    payload.cleaners = [{ id: randomUUID(), name: "Jess", email: jess.email, property_ids: homes.slice(0, 2) }, { id: randomUUID(), name: "Tia", email: tia.email, property_ids: homes.slice(0, 1) }];
    await ok(who.db.rpc("save_setup", { payload }));
    await ok(jess.db.rpc("accept_invite", { invite: payload.cleaners[0].id }));
    await ok(tia.db.rpc("accept_invite", { invite: payload.cleaners[1].id }));
    return { ws, homes, jess: payload.cleaners[0].id, tia: payload.cleaners[1].id };
  };
  const a = await setUp(host, "Mel"), z = await setUp(other, "Zed");
  // A past clean that's been done.
  const cleaned = async (home, from, cleaner) => {
    const b = await ok(host.db.from("bookings").insert({ workspace_id: a.ws, property_id: home, guest_name: "Secret Guest", payout: 98765, checkin: day(from), checkout: day(from + 2) }).select("id").single());
    const c = await ok(host.db.from("cleans").select("id").eq("booking_id", b.id).single());
    await ok(admin.from("cleans").update({ cleaner_id: cleaner }).eq("id", c.id));
    await ok(admin.from("cleans").update({ done_at: new Date().toISOString() }).eq("id", c.id));
    return c.id;
  };
  const [c1, c2, c3, tias] = [await cleaned(a.homes[0], -20, a.jess), await cleaned(a.homes[1], -20, a.jess), await cleaned(a.homes[0], -10, a.jess), await cleaned(a.homes[0], -6, a.tia)];
  const pay = async (who) => ok(who.db.rpc("cleaner_pay")), forA = async (who) => (await pay(who)).find((h) => h.folder.startsWith(a.ws));
  const send = (who, extra = {}) => who.db.rpc("send_invoice", { cleaner: a.jess, number: "7", amount: 300, on_date: day(0), note: "", file: null, cleans: [], ...extra });

  await t.test("details reach that cleaner and that host only", async () => {
    assert.equal(await ok(jess.db.rpc("save_pay_details", { cleaner: a.jess, details: good })), true);
    for (const who of [tia, host, other]) assert.equal(await ok(who.db.rpc("save_pay_details", { cleaner: a.jess, details: good })), false);
    assert.ok((await anon.rpc("save_pay_details", { cleaner: a.jess, details: good })).error);
    assert.equal((await forA(jess)).details.account_number, "1234 5678");
    assert.equal((await forA(tia)).details, null);
    assert.equal((await pay(jess)).find((h) => h.folder.startsWith(z.ws)).details, null, "not passed to their other host");
    assert.equal((await ok(host.db.from("cleaner_details").select("account_number"))).length, 1);
    for (const who of [other, jess, tia]) assert.deepEqual(await ok(who.db.from("cleaner_details").select("*")), []);
    assert.ok((await anon.from("cleaner_details").select("*")).error);
    assert.ok((await host.db.from("cleaner_details").update({ account_number: "666" }).eq("cleaner_id", a.jess).select()).error, "hosts can't change them");
    const flag = async () => (await ok(host.db.from("cleaner_details").select("bank_changed_at").single())).bank_changed_at;
    assert.equal(await flag(), null);
    await ok(jess.db.rpc("save_pay_details", { cleaner: a.jess, details: { ...good, account_number: "999999" } }));
    assert.ok(await flag(), "a swapped account is marked");
  });

  await t.test("a cleaner sees their own cleans and nothing about bookings", async () => {
    const mine = await pay(jess);
    assert.deepEqual((await forA(jess)).cleans.map((c) => c.id).sort(), [c1, c2, c3].sort());
    assert.ok(!/Secret|98765|payout/.test(JSON.stringify(mine)));
    assert.deepEqual((await forA(tia)).cleans.map((c) => c.id), [tias]);
  });

  let first;
  const file = `${a.ws}/${a.jess}/${randomUUID()}.pdf`, see = async (who, p) => !(await who.db.storage.from("invoices").createSignedUrl(p, 60)).error;
  await t.test("sending an invoice", async () => {
    const put = (who, p, type = "application/pdf") => who.db.storage.from("invoices").upload(p, Buffer.from("%PDF-1"), { contentType: type });
    assert.ifError((await put(jess, file)).error);
    for (const [who, p, type] of [[tia, `${a.ws}/${a.jess}/${randomUUID()}.pdf`], [jess, `${a.ws}/${a.tia}/${randomUUID()}.pdf`], [jess, `${z.ws}/${a.jess}/${randomUUID()}.pdf`], [jess, `${a.ws}/x.pdf`], [jess, `${a.ws}/${a.jess}/${randomUUID()}.jpg`, "text/html"], [host, `${a.ws}/${a.jess}/${randomUUID()}.pdf`]])
      assert.ok((await put(who, p, type)).error, p);
    for (const bad of [{ cleans: [tias] }, { cleans: [randomUUID()] }, { on_date: day(1) }, { file: `${a.ws}/${a.jess}/${randomUUID()}.pdf` }, { cleaner: a.tia }]) assert.equal(await ok(send(jess, bad)), false, JSON.stringify(bad));
    for (const amount of [0, -5]) assert.ok((await send(jess, { amount })).error);
    assert.equal(await ok(send(tia)), false);
    assert.equal(await ok(send(jess, { cleans: [c1, c2, c1], file })), true);
    assert.equal(await ok(send(jess, { cleans: [c1] })), false, "already on one");
    assert.equal(await ok(send(jess, { file })), false, "file already used");
    first = (await forA(jess)).invoices[0];
    assert.deepEqual([first.cleans, first.paid_on, (await forA(jess)).cleans.map((c) => c.id)], [2, null, [c3]]);
    assert.deepEqual((await forA(tia)).invoices, []);
    assert.deepEqual(await Promise.all([jess, host, tia, other].map((w) => see(w, file))), [true, true, false, false]);
    assert.equal((await ok(host.db.from("cleaner_invoices").select("id"))).length, 1);
    for (const who of [other, jess, tia]) assert.deepEqual(await ok(who.db.from("cleaner_invoices").select("id")), []);
    assert.ok((await host.db.from("cleaner_invoices").update({ amount: 1 }).eq("id", first.id).select()).error);
  });

  const costs = async () => (await ok(host.db.from("money_items").select("property_id, amount, category, on_date").eq("invoice_id", first.id))).map((x) => ({ ...x, amount: Number(x.amount) }));
  await t.test("sending back, paying and undoing", async () => {
    for (const who of [other, jess, tia]) {
      assert.equal(await ok(who.db.rpc("pay_invoice", { invoice: first.id, paid: day(0) })), false);
      assert.equal(await ok(who.db.rpc("return_invoice", { invoice: first.id, note: "x" })), false);
    }
    assert.equal(await ok(host.db.rpc("return_invoice", { invoice: first.id, note: "Wrong total" })), true);
    assert.equal((await forA(jess)).invoices[0].returned_note, "Wrong total");
    assert.equal(await ok(host.db.rpc("pay_invoice", { invoice: first.id, paid: day(1) })), false);
    assert.equal(await ok(host.db.rpc("pay_invoice", { invoice: first.id, paid: day(0) })), true);
    assert.equal(await ok(host.db.rpc("pay_invoice", { invoice: first.id, paid: day(0) })), false, "only once");
    const list = await costs();
    assert.equal(list.length, 2);
    assert.equal(Math.round(list.reduce((n, x) => n + x.amount, 0) * 100), 30000, "the whole amount, to the cent");
    assert.deepEqual(new Set(list.map((x) => x.property_id)), new Set(a.homes.slice(0, 2)));
    assert.equal((await forA(jess)).invoices[0].paid_on, day(0));
    assert.equal(await ok(jess.db.rpc("withdraw_invoice", { invoice: first.id })), false, "paid ones stay");
    for (const who of [other, jess]) assert.equal(await ok(who.db.rpc("unpay_invoice", { invoice: first.id })), false);
    assert.equal(await ok(host.db.rpc("unpay_invoice", { invoice: first.id })), true);
    assert.deepEqual(await costs(), []);
    for (const who of [tia, host]) assert.equal(await ok(who.db.rpc("withdraw_invoice", { invoice: first.id })), false);
    assert.equal(await ok(jess.db.rpc("withdraw_invoice", { invoice: first.id })), true);
    assert.equal((await forA(jess)).cleans.length, 3, "back to invoice again");
  });

  await t.test("with no cleans ticked it goes to their one home, or all of them", async () => {
    await ok(send(jess, { note: "Deep clean" })); await ok(tia.db.rpc("send_invoice", { cleaner: a.tia, number: "", amount: 80, on_date: day(0), note: "Windows", file: null, cleans: [] }));
    for (const i of await ok(host.db.from("cleaner_invoices").select("id"))) assert.equal(await ok(host.db.rpc("pay_invoice", { invoice: i.id, paid: day(0) })), true);
    const list = await ok(host.db.from("money_items").select("amount, property_id"));
    assert.deepEqual(Object.fromEntries(list.map((x) => [Number(x.amount), x.property_id])), { 300: null, 80: a.homes[0] });
  });

  await t.test("a new email doesn't inherit the last person's details", async () => {
    await ok(host.db.from("cleaners").update({ email: `${randomUUID()}@example.com` }).eq("id", a.jess).select("id"));
    assert.deepEqual(await ok(host.db.from("cleaner_details").select("cleaner_id")), []);
    assert.equal(await forA(jess), undefined);
    assert.equal(await see(jess, file), false);
  });

  await t.test("a reset finds the files, and removing a cleaner keeps what was paid", async () => {
    assert.ok((await ok(host.db.rpc("reset_photos", { ws: a.ws }))).some((f) => f.bucket === "invoices" && f.path === file));
    await ok(host.db.from("cleaners").delete().eq("id", a.tia).select("id"));
    assert.equal((await ok(host.db.from("cleaner_invoices").select("cleaner_name").is("cleaner_id", null)))[0].cleaner_name, "Tia");
  });
});
