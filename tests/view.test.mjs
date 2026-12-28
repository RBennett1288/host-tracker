// "View as": a host sees exactly what their cleaner sees, and nobody else can. Needs a local Supabase, like privacy.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { sampleDraft, toPayload } from "../lib/setup.ts";
import { todayIn, addDays } from "../lib/dates.ts";

const { TEST_URL, TEST_KEY, TEST_SECRET } = process.env;
const opts = { auth: { persistSession: false } };
const day = (n) => addDays(todayIn("Australia/Sydney"), n);

test("viewing as a cleaner", { skip: !TEST_SECRET && "no local Supabase" }, async (t) => {
  assert.match(TEST_URL, /127\.0\.0\.1|localhost/);
  const admin = createClient(TEST_URL, TEST_SECRET, opts), anon = createClient(TEST_URL, TEST_KEY, opts);
  const ok = async (q) => { const { data, error } = await q; assert.ifError(error); return data; };
  const login = async () => {
    const email = `${randomUUID()}@example.com`, password = randomUUID(), db = createClient(TEST_URL, TEST_KEY, opts);
    await ok(admin.auth.admin.createUser({ email, password, email_confirm: true }));
    await ok(db.auth.signInWithPassword({ email, password }));
    return { db, email };
  };
  const [host, other, manager, jess, tia] = await Promise.all([login(), login(), login(), login(), login()]);
  // Jess cleans for both hosts. Tia hasn't accepted.
  const setUp = async (who, name) => {
    const ws = (await ok(who.db.from("workspaces").insert({ host_name: name }).select().single())).id;
    const payload = toPayload(sampleDraft(randomUUID, day(0))), homes = payload.properties.map((p) => p.id);
    payload.cleaners = [{ id: randomUUID(), name: "Jess", email: jess.email, property_ids: homes.slice(0, 2) }, { id: randomUUID(), name: "Tia", email: tia.email, property_ids: homes.slice(0, 1) }];
    await ok(who.db.rpc("save_setup", { payload }));
    await ok(jess.db.rpc("accept_invite", { invite: payload.cleaners[0].id }));
    const clean = async (from, cleaner) => {
      const b = await ok(who.db.from("bookings").insert({ workspace_id: ws, property_id: homes[0], guest_name: "Secret Guest", payout: 98765, checkin: day(from), checkout: day(from + 2) }).select("id").single());
      const c = await ok(who.db.from("cleans").select("id").eq("booking_id", b.id).single());
      if (cleaner) await ok(admin.from("cleans").update({ cleaner_id: cleaner }).eq("id", c.id));
      return c.id;
    };
    const [j, k] = payload.cleaners.map((c) => c.id);
    return { ws, name, jess: j, tia: k, today: await clean(-2, j), open: await clean(3), tias: await clean(8, k) };
  };
  const a = await setUp(host, "Mel"), z = await setUp(other, "Zed");
  const invite = await ok(host.db.from("managers").insert({ workspace_id: a.ws, name: "Nick", email: manager.email }).select("id").single());
  await ok(manager.db.rpc("accept_manager", { invite: invite.id }));
  await ok(jess.db.rpc("save_pay_details", { cleaner: a.jess, details: { pay_name: "Jess", tax_id: "", phone: "", account_name: "J Example", bank_code: "062-000", account_number: "11112222" } }));
  await ok(jess.db.rpc("save_pay_details", { cleaner: z.jess, details: { pay_name: "Jess", tax_id: "", phone: "", account_name: "J Example", bank_code: "062-000", account_number: "33334444" } }));
  await ok(jess.db.rpc("send_invoice", { cleaner: a.jess, number: "1", amount: 90, on_date: day(0), note: "", file: null, cleans: [] }));

  await t.test("the host and their manager see just what the cleaner sees, for their homes only", async () => {
    const theirs = await ok(jess.db.rpc("cleaner_home"));
    assert.equal(new Set(theirs.jobs.map((j) => j.host)).size, 2);
    for (const who of [host, manager]) {
      const seen = await ok(who.db.rpc("view_home", { cleaner: a.jess }));
      assert.deepEqual(seen, { names: ["Jess"], invites: [], jobs: theirs.jobs.filter((j) => j.host === "Mel") });
      const ids = seen.jobs.map((j) => j.id);
      assert.ok(ids.includes(a.today) && ids.includes(a.open) && !ids.includes(a.tias) && !ids.includes(z.open));
      const sheet = await ok(who.db.rpc("view_job", { cleaner: a.jess, clean: a.today }));
      assert.deepEqual(sheet, await ok(jess.db.rpc("job_sheet", { clean: a.today })));
      assert.equal(sheet.can_close, true);
      assert.deepEqual(await ok(who.db.rpc("view_pay", { cleaner: a.jess })), (await ok(jess.db.rpc("cleaner_pay"))).filter((h) => h.id === a.jess));
      assert.ok(!/Secret|98765|33334444/.test(JSON.stringify([seen, sheet])));
    }
  });
  await t.test("someone who hasn't joined can be previewed", async () => {
    assert.ok((await ok(host.db.rpc("view_home", { cleaner: a.tia }))).jobs.some((j) => j.id === a.tias && j.mine));
    assert.deepEqual((await ok(host.db.rpc("view_pay", { cleaner: a.tia })))[0].invoices, []);
  });
  await t.test("nobody else can look", async () => {
    for (const who of [other, jess, tia]) {
      assert.equal(await ok(who.db.rpc("view_home", { cleaner: a.jess })), null);
      assert.equal(await ok(who.db.rpc("view_job", { cleaner: a.jess, clean: a.today })), null);
      assert.equal(await ok(who.db.rpc("view_pay", { cleaner: a.jess })), null);
    }
    // Their own cleaner can't be used to reach another host's clean, or one given to somebody else.
    for (const clean of [z.today, a.tias, a.open]) assert.equal(await ok(host.db.rpc("view_job", { cleaner: a.jess, clean })), null);
    for (const [fn, args] of [["view_home", { cleaner: a.jess }], ["view_job", { cleaner: a.jess, clean: a.today }], ["view_pay", { cleaner: a.jess }]]) assert.ok((await anon.rpc(fn, args)).error);
  });
  await t.test("looking can't change anything in the cleaner's name", async () => {
    assert.equal(await ok(host.db.rpc("job_sheet", { clean: a.today })), null);
    for (const [fn, args] of [["confirm_job", { clean: a.today, coming: true }], ["set_availability", { clean: a.open, is_free: true }], ["save_pay_details", { cleaner: a.jess, details: { account_number: "666" } }], ["send_invoice", { cleaner: a.jess, number: "", amount: 5, on_date: day(0), note: "x", file: null, cleans: [] }]])
      assert.equal(await ok(host.db.rpc(fn, args)), false, fn);
  });
  await t.test("the cleaner still can't see jobs that aren't theirs", async () => {
    assert.equal(await ok(jess.db.rpc("job_sheet", { clean: a.tias })), null);
    assert.equal(await ok(jess.db.rpc("job_sheet", { clean: a.open })), null);
    assert.deepEqual((await ok(tia.db.rpc("cleaner_home"))).jobs, []);
  });
});
