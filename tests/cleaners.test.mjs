// What a cleaner can and can't reach. Needs a local Supabase, like privacy.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { sampleDraft, toPayload } from "../lib/setup.ts";
import { todayAU, addDays } from "../lib/dates.ts";

const { TEST_URL, TEST_KEY, TEST_SECRET } = process.env;
const day = (n) => addDays(todayAU(), n);
const opts = { auth: { persistSession: false } };
const TABLES = ["workspaces", "properties", "property_private", "property_bins", "cleaners", "cleaner_properties", "bookings", "cleans",
  "feeds", "laundry", "list_items", "access_codes", "stock_items", "clean_availability", "checklist_items", "clean_ticks"];

test("cleaners", { skip: !TEST_SECRET && "no local Supabase" }, async (t) => {
  assert.match(TEST_URL, /127\.0\.0\.1|localhost/);
  const admin = createClient(TEST_URL, TEST_SECRET, opts);
  const login = async (email = `${randomUUID()}@example.com`) => {
    const password = randomUUID();
    assert.ifError((await admin.auth.admin.createUser({ email, password, email_confirm: true })).error);
    const db = createClient(TEST_URL, TEST_KEY, opts);
    assert.ifError((await db.auth.signInWithPassword({ email, password })).error);
    return { db, email };
  };
  const ok = async (q) => { const { data, error } = await q; assert.ifError(error); return data; };

  // One host, two properties. Jess cleans both, Tia only the second, Zoe works for another host.
  const setup = async (cleaners) => {
    const { db } = await login();
    const ws = (await ok(db.from("workspaces").insert({ host_name: "Mel" }).select().single())).id;
    const payload = toPayload(sampleDraft(randomUUID, "2026-12-27"));
    payload.properties = payload.properties.slice(0, 2);
    payload.properties[0].entry_notes = "Lockbox 4321";
    const [one, two] = payload.properties.map((p) => p.id);
    payload.cleaners = cleaners.map((c) => ({ id: randomUUID(), name: c.name, email: c.email, property_ids: c.both ? [one, two] : [two] }));
    await ok(db.rpc("save_setup", { payload }));
    const book = async (pid, from, to, more = {}) => {
      const b = await ok(db.from("bookings").insert({ workspace_id: ws, property_id: pid, guest_name: "Secret Guest", notes: "secret note", payout: 987, checkin: day(from), checkout: day(to), guests: 4, ...more }).select("id").single());
      return { booking: b.id, clean: (await ok(db.from("cleans").select("id").eq("booking_id", b.id).single())).id };
    };
    const give = (clean, i) => ok(db.from("cleans").update({ cleaner_id: i === null ? null : payload.cleaners[i].id }).eq("id", clean).select().single());
    return { db, ws, payload, one, two, book, give };
  };
  const jess = await login(), tia = await login(), zoe = await login();
  const host = await setup([{ name: "Jess", email: jess.email, both: true }, { name: "Tia", email: tia.email }]);
  const other = await setup([{ name: "Zoe", email: zoe.email, both: true }]);
  const home = async (who) => ok(who.db.rpc("cleaner_home"));
  const join = async (who) => { for (const i of (await home(who)).invites) assert.equal(await ok(who.db.rpc("accept_invite", { invite: i.id })), true); };

  const today = await host.book(host.one, -2, 0);
  const soon = await host.book(host.one, 0, 5, { dog: true, guests: 6 });
  const atTwo = await host.book(host.two, 1, 3);
  const far = await host.book(host.two, 40, 44);
  const theirs = await other.book(other.one, 1, 4);

  await t.test("the invite only opens for the invited email, once accepted", async () => {
    const h = await home(jess);
    assert.deepEqual([h.jobs, h.names, h.invites.length, h.invites[0].host, h.invites[0].properties.length], [[], [], 1, "Mel", 2]);
    assert.equal(await ok(zoe.db.rpc("accept_invite", { invite: h.invites[0].id })), false);
    assert.equal(await ok((await login()).db.rpc("is_cleaner")), false);
    for (const who of [jess, tia, zoe]) { assert.equal(await ok(who.db.rpc("is_cleaner")), true); await join(who); }
    assert.equal((await home(jess)).invites.length, 0);
  });

  await t.test("cleaners can't read or change any table", async () => {
    for (const table of TABLES) assert.deepEqual((await jess.db.from(table).select("*")).data ?? [], [], table);
    assert.ok((await jess.db.from("cleans").update({ cleaner_id: host.payload.cleaners[0].id }).eq("id", soon.clean).select()).data?.length !== 1);
    for (const table of ["clean_availability", "clean_ticks"]) assert.ok((await jess.db.from(table).insert({ workspace_id: host.ws, clean_id: soon.clean })).error, table);
    assert.ok((await host.db.from("cleaners").update({ user_id: randomUUID() }).eq("workspace_id", host.ws).select()).error, "even hosts can't link a login");
  });

  await t.test("jobs: only assigned properties, next 3 weeks, nothing private", async () => {
    const ids = async (who) => (await home(who)).jobs.map((j) => j.id);
    assert.deepEqual(await ids(jess), [today.clean, atTwo.clean, soon.clean]);
    assert.deepEqual(await ids(tia), [atTwo.clean]);
    assert.deepEqual(await ids(zoe), [theirs.clean]);
    const all = JSON.stringify(await home(jess));
    for (const secret of ["Secret", "987", "4321", "note", "payout", "fee"]) assert.ok(!all.includes(secret), secret);
    const [first] = (await home(jess)).jobs;
    assert.deepEqual([first.same, first.next_guests, first.next_dog, first.guests, first.dog, first.mine], [true, 6, true, 4, false, false]);
  });

  await t.test("availability reaches the host, and only for jobs they may take", async () => {
    assert.equal(await ok(jess.db.rpc("set_availability", { clean: soon.clean, is_free: true })), true);
    assert.equal(await ok(tia.db.rpc("set_availability", { clean: soon.clean, is_free: true })), false);
    assert.equal(await ok(zoe.db.rpc("set_availability", { clean: soon.clean, is_free: true })), false);
    const seen = await ok(host.db.from("clean_availability").select("cleaner_id, free"));
    assert.deepEqual(seen, [{ cleaner_id: host.payload.cleaners[0].id, free: true }]);
    assert.equal((await ok(other.db.from("clean_availability").select("*"))).length, 0);
    // moved dates need a new answer
    await ok(host.db.from("bookings").update({ checkout: day(6) }).eq("id", soon.booking).select().single());
    assert.equal((await ok(host.db.from("clean_availability").select("*"))).length, 0);
  });

  await t.test("a booked job: sheet, way in on the day only, ticks, finishing", async () => {
    const sheet = (who, clean) => ok(who.db.rpc("job_sheet", { clean }));
    assert.equal(await sheet(jess, today.clean), null, "not theirs yet");
    await host.give(today.clean, 0); await host.give(soon.clean, 0); await host.give(far.clean, 1);
    const s = await sheet(jess, today.clean);
    assert.equal(s.entry, "Lockbox 4321");
    assert.equal((await sheet(jess, soon.clean)).entry, null);
    assert.ok(!JSON.stringify(s).includes("Secret") && !JSON.stringify(s).includes("987"));
    assert.equal(await sheet(tia, today.clean), null);
    assert.equal(await sheet(zoe, today.clean), null);
    assert.ok((await home(tia)).jobs.some((j) => j.id === far.clean && j.mine), "booked jobs show however far off");
    assert.ok(!(await home(tia)).jobs.some((j) => j.id === today.clean));

    const tick = (who, clean, item, done = true, list = "quick") => ok(who.db.rpc("tick", { clean, item, list, done }));
    const [a, b] = s.items;
    assert.equal(await tick(jess, today.clean, a.id), true);
    assert.equal(await tick(host, today.clean, b.id), true);
    assert.equal(await tick(tia, today.clean, a.id), false);
    assert.equal(await tick(other, today.clean, a.id), false);
    const wrong = (await ok(other.db.from("checklist_items").select("id").limit(1)))[0].id;
    assert.equal(await tick(jess, today.clean, wrong), false);
    assert.equal((await sheet(jess, today.clean)).ticks.length, 2);
    assert.equal((await sheet(jess, soon.clean)).ticks.length, 0, "next clean starts fresh");
    await tick(jess, today.clean, a.id, false);
    assert.deepEqual((await sheet(jess, today.clean)).ticks, [b.id]);
    await tick(jess, today.clean, null, false, "deep");
    assert.equal((await sheet(jess, today.clean)).ticks.length, 1);
    await tick(jess, today.clean, null, false, "quick");
    assert.equal((await sheet(jess, today.clean)).ticks.length, 0);

    const finish = (who, clean) => ok(who.db.rpc("finish_job", { clean }));
    assert.equal(await finish(jess, soon.clean), false, "not before the day");
    assert.equal(await finish(tia, today.clean), false);
    assert.equal(await finish(jess, today.clean), true);
    assert.ok((await ok(host.db.from("cleans").select("done_at").eq("id", today.clean).single())).done_at);
  });

  await t.test("saving setup keeps jobs; taking a property away hands them back", async () => {
    const who = async () => (await ok(host.db.from("cleans").select("cleaner_id").eq("id", soon.clean).single())).cleaner_id;
    await ok(host.db.rpc("save_setup", { payload: host.payload }));
    assert.equal(await who(), host.payload.cleaners[0].id);
    assert.ok((await home(jess)).names.length, "still joined");
    host.payload.cleaners[0].property_ids = [host.two];
    await ok(host.db.rpc("save_setup", { payload: host.payload }));
    assert.equal(await who(), null);
    assert.ok((await home(jess)).jobs.every((j) => j.id === atTwo.clean));
  });

  await t.test("a changed email or a removed cleaner loses access straight away", async () => {
    host.payload.cleaners[0].email = `${randomUUID()}@example.com`;
    await ok(host.db.rpc("save_setup", { payload: host.payload }));
    assert.deepEqual((await home(jess)).jobs, []);
    assert.equal(await ok(jess.db.rpc("is_cleaner")), false);
    host.payload.cleaners = [];
    await ok(host.db.rpc("save_setup", { payload: host.payload }));
    assert.deepEqual((await home(tia)).jobs, []);
  });

  await t.test("signed-out visitors can't call any of it", async () => {
    const anon = createClient(TEST_URL, TEST_KEY, opts);
    for (const [fn, args] of [["is_cleaner"], ["cleaner_home"], ["accept_invite", { invite: randomUUID() }], ["job_sheet", { clean: soon.clean }],
      ["finish_job", { clean: soon.clean }], ["set_availability", { clean: soon.clean, is_free: true }], ["tick", { clean: soon.clean, item: null, list: "quick", done: false }]])
      assert.ok((await anon.rpc(fn, args)).error, fn);
  });
});
