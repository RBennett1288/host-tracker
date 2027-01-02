import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { addDays, todayIn } from "../lib/dates.ts";
import { changeDue, codeMessage, codeToSet } from "../lib/door.ts";
import { sampleDraft, toPayload } from "../lib/setup.ts";

const { TEST_URL, TEST_KEY, TEST_SECRET } = process.env;
const day = (n) => addDays(todayIn("Australia/Sydney"), n);
const opts = { auth: { persistSession: false } };

test("door codes: when to change one, and what to tell a guest", () => {
  const d = { everyStay: false, code: "5937", changedOn: "2027-08-31", remindMonths: 6, digits: 4, cleanerChanges: false };
  assert.equal(changeDue(d), "2028-02-29");
  for (const x of [null, { ...d, remindMonths: 0 }, { ...d, everyStay: true }, { ...d, code: "" }]) assert.equal(changeDue(x), "");
  const s = { typedName: "Priya Test", doorCode: "5937", doorSet: false, checkin: "2027-02-05", checkout: "2027-02-07" };
  assert.match(codeMessage(s, "Banksia House", "15:00"), /^Hi Priya, your door code for Banksia House is 5937\. Check-in is from 3/);
  const each = { ...d, everyStay: true };
  assert.equal(codeToSet(each, s, "2027-02-05"), true);
  for (const x of [[d, s, "2027-02-05"], [each, { ...s, doorSet: true }, "2027-02-05"], [each, { ...s, cancelled: true }, "2027-02-05"], [each, s, "2027-02-07"]]) assert.equal(codeToSet(...x), false);
});

test("door codes in the database", { skip: !TEST_SECRET && "no local Supabase" }, async (t) => {
  assert.match(TEST_URL, /127\.0\.0\.1|localhost/);
  const admin = createClient(TEST_URL, TEST_SECRET, opts), anon = createClient(TEST_URL, TEST_KEY, opts);
  const ok = async (q) => { const { data, error } = await q; assert.ifError(error); return data; };
  const login = async () => {
    const email = `${randomUUID()}@example.com`, password = randomUUID();
    assert.ifError((await admin.auth.admin.createUser({ email, password, email_confirm: true })).error);
    const db = createClient(TEST_URL, TEST_KEY, opts);
    assert.ifError((await db.auth.signInWithPassword({ email, password })).error);
    return { db, email };
  };
  const { db } = await login(), jess = await login();
  const ws = (await ok(db.from("workspaces").insert({}).select().single())).id, payload = toPayload(sampleDraft(randomUUID, "2026-12-27"));
  payload.properties = payload.properties.slice(0, 1);
  const home = payload.properties[0].id, cleaner = randomUUID();
  payload.properties[0].entry_notes = "Side gate";
  payload.cleaners = [{ id: cleaner, name: "Jess", email: jess.email, property_ids: [home] }];
  await ok(db.rpc("save_setup", { payload }));
  await ok(jess.db.rpc("accept_invite", { invite: (await ok(jess.db.rpc("cleaner_home"))).invites[0].id }));
  const book = async (from, to) => (await ok(db.from("bookings").insert({ workspace_id: ws, property_id: home, guest_name: "G", checkin: day(from), checkout: day(to) }).select("id").single())).id;
  const code = async (id) => (await ok(db.from("bookings").select("door_code").eq("id", id).single())).door_code;
  const door = (x) => ok(db.from("door_codes").upsert({ property_id: home, workspace_id: ws, ...x }).select().single());
  const clean = async (id) => (await ok(db.from("cleans").select("id").eq("booking_id", id).single())).id;
  const old = await book(-9, -6), leaving = await book(-2, 0), next = await book(0, 3), later = await book(5, 8);
  await ok(db.from("cleans").update({ cleaner_id: cleaner }).eq("property_id", home).select());
  const sheet = async (id) => (await ok(jess.db.rpc("job_sheet", { clean: await clean(id) }))).entry;
  await ok(db.from("guest_guides").update({ live: true }).eq("property_id", home).select());
  const key = (await ok(db.from("guest_guides").select("key").eq("property_id", home).single())).key;
  const guide = async () => (await ok(anon.rpc("guide_page", { guide_key: key }))).entry;

  await t.test("nothing set up changes nothing", async () => {
    assert.equal(await code(next), "");
    assert.equal(await sheet(leaving), "Side gate");
  });

  await t.test("one code for everyone", async () => {
    assert.equal((await door({ code: "5937" })).changed_on, day(0));
    await ok(admin.from("door_codes").update({ changed_on: day(-90) }).eq("property_id", home).select());
    assert.equal((await door({ code: "5937", remind_months: 3 })).changed_on, day(-90), "only a new code counts as a change");
    assert.equal(await code(next), "");
    assert.equal(await sheet(leaving), "Side gate\nDoor code: 5937");
    assert.equal(await sheet(next), null, "not before the day");
    assert.equal(await guide(), "", "off until the host says so");
    await ok(db.from("guest_guides").update({ off: [] }).eq("property_id", home).select());
    assert.match(await guide(), /Door code: 5937/);
  });

  await t.test("a new code for every stay", async () => {
    await door({ code: "5937", every_stay: true, digits: 5 });
    const [a, b] = [await code(next), await code(later)];
    assert.match(a, /^\d{5}$/); assert.match(b, /^\d{5}$/); assert.notEqual(a, b);
    assert.deepEqual([await code(old), await code(leaving)], ["", "5937"], "whoever is in keeps theirs");
    assert.match(await code(await book(20, 22)), /^\d{5}$/);
    assert.equal(await code(await book(-20, -18)), "");
    await door({ code: "5937", every_stay: true, digits: 6 });
    assert.equal(await code(next), a, "codes already given out never change by themselves");
    assert.ok(!/\d{4}/.test(await guide()), "never on the shared link");

    assert.equal(await sheet(leaving), "Side gate\nDoor code: 5937");
    await door({ code: "5937", every_stay: true, cleaner_changes: true });
    assert.equal(await sheet(leaving), `Side gate\nDoor code: 5937\nWhen you finish, change it to ${a} for the next guest.`);
    await ok(db.from("bookings").update({ door_set_at: new Date().toISOString() }).eq("id", next).select());
    assert.equal(await sheet(leaving), `Side gate\nDoor code: ${a}`);
  });

  await t.test("nobody else gets near them", async () => {
    for (const x of [jess.db, anon, (await login()).db]) {
      assert.deepEqual((await x.from("door_codes").select("*")).data ?? [], []);
      assert.ok((await x.from("door_codes").update({ code: "1" }).eq("property_id", home).select()).data?.length !== 1);
    }
    assert.ok(!JSON.stringify(await ok(jess.db.rpc("cleaner_home"))).includes("5937"));
  });
});
