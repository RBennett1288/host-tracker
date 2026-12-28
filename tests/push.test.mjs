// Phone notifications: who gets told what. Needs a local Supabase, like privacy.test.mjs, with
// PUSH_TEST_SECRET set to a password whose sha256 is in private.push_secret.
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { sampleDraft, toPayload } from "../lib/setup.ts";

const { TEST_URL, TEST_KEY, TEST_SECRET, PUSH_TEST_SECRET } = process.env;
const opts = { auth: { persistSession: false } };
const day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

test("the right people are told, and nobody else can listen in", { skip: !(TEST_SECRET && PUSH_TEST_SECRET) && "no local Supabase" }, async (t) => {
  assert.match(TEST_URL, /127\.0\.0\.1|localhost/);
  const admin = createClient(TEST_URL, TEST_SECRET, opts), anon = createClient(TEST_URL, TEST_KEY, opts);
  const ok = async (q) => { const r = await q; assert.ifError(r.error); return r.data; };
  const person = async () => {
    const email = `${randomUUID()}@example.com`, password = randomUUID(), db = createClient(TEST_URL, TEST_KEY, opts);
    await ok(admin.auth.admin.createUser({ email, password, email_confirm: true }));
    await ok(db.auth.signInWithPassword({ email, password }));
    return { db, email };
  };
  const keys = () => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`, p256dh: randomBytes(65).toString("base64url"), auth: randomBytes(16).toString("base64url") });
  const [host, cleaner, other, manager] = await Promise.all([person(), person(), person(), person()]);
  const ws = (await ok(host.db.from("workspaces").insert({}).select().single())).id, payload = toPayload(sampleDraft(randomUUID, "2026-12-27")), home = payload.properties[0].id;
  payload.cleaners = [{ ...payload.cleaners[0], email: cleaner.email, property_ids: [home] }];
  await ok(host.db.rpc("save_setup", { payload }));
  await ok(other.db.from("workspaces").insert({}).select().single());
  await ok(cleaner.db.rpc("accept_invite", { invite: payload.cleaners[0].id }));
  const invite = (await ok(host.db.from("managers").insert({ workspace_id: ws, name: "Mo", email: manager.email }).select().single())).id;
  await ok(manager.db.rpc("accept_manager", { invite }));
  const ids = {};
  for (const [name, p] of Object.entries({ host, cleaner, other, manager })) ids[await ok(p.db.rpc("push_on", keys()))] = name;
  // Only this test's devices; other tests may be running.
  const take = async () => { const list = (await ok(anon.rpc("push_take", { secret: PUSH_TEST_SECRET }))).filter((x) => ids[x.device_id]); await ok(anon.rpc("push_done", { secret: PUSH_TEST_SECRET, sent: list.map((x) => x.id), gone: [] })); return list.map((x) => [ids[x.device_id], x.title, x.body]).sort((a, b) => a[0].localeCompare(b[0])); };
  const token = await ok(host.db.rpc("sync_begin", {}));
  const sync = (events) => ok(host.db.rpc("sync_apply", { token, prop: home, plat: "airbnb", events, problem: "" }));
  const stay = (uid, a, b) => ({ uid, ref: "", name: "Secret Name", checkin: day(a), checkout: day(b), maybe: false });

  await t.test("new bookings go to the owner and managers, without the guest's name", async () => {
    await sync([stay("a", 5, 7)]);
    assert.deepEqual(await take(), [], "stays already there when a calendar is linked aren't news");
    await sync([stay("a", 5, 7), stay("b", 9, 10)]);
    const got = await take();
    assert.deepEqual(got.map((x) => x[0]), ["host", "manager"]);
    assert.equal(got[0][1], "New booking at Banksia House");
    assert.match(got[0][2], /^Airbnb, \w{3} \d{1,2} \w{3} to \w{3} \d{1,2} \w{3}, 1 night$/);
    await sync([stay("a", 5, 7), stay("b", 9, 10)]);
    await ok(host.db.from("bookings").insert({ workspace_id: ws, property_id: home, guest_name: "x", checkin: day(20), checkout: day(22) }));
    assert.deepEqual(await take(), [], "nothing for the same booking again, or one typed in");
  });

  await t.test("cancellations, answers, jobs and finished cleans", async () => {
    const booking = (await ok(host.db.from("bookings").select("id, cleans(id)").eq("uid", "b").single())), clean = [booking.cleans].flat()[0].id;
    await ok(cleaner.db.rpc("set_availability", { clean, is_free: true }));
    await ok(cleaner.db.rpc("set_availability", { clean, is_free: true }));
    let got = await take();
    assert.deepEqual(got.map((x) => x[0]), ["host", "manager"]);
    assert.match(got[0][1], /can clean Banksia House$/);
    await ok(host.db.from("cleans").update({ cleaner_id: payload.cleaners[0].id }).eq("id", clean).select().single());
    const mail = await ok(host.db.rpc("job_mail_take", { token }));
    assert.deepEqual(await take(), [], "not until the email has gone");
    await ok(host.db.rpc("job_mail_sent", { token, clean, cleaner: mail[0].cleaner_id, seq: mail[0].seq, problem: "" }));
    got = await take();
    assert.deepEqual(got.map((x) => x.slice(0, 2)), [["cleaner", "New clean: Banksia House"]]);
    assert.match(got[0][2], /, from \d{1,2}:\d\d(am|pm)$/);
    await ok(admin.from("cleans").update({ clean_date: day(0) }).eq("id", clean).select());
    assert.equal(await ok(cleaner.db.rpc("close_job", { clean, restock: ["Soap"], damage: true, damage_text: "Lamp", notes: "", photos: [] })), true);
    got = await take();
    assert.deepEqual(got.map((x) => x[0]), ["host", "manager"]);
    assert.equal(got[0][1], "Damage reported at Banksia House");
    assert.match(got[0][2], /Running low: Soap\.$/);
    await ok(admin.from("bookings").update({ cancelled_at: new Date().toISOString() }).eq("uid", "a").eq("workspace_id", ws).select());
    assert.equal((await take())[0][1], "Booking cancelled at Banksia House");
  });

  await t.test("the queue and other people's devices stay closed", async () => {
    for (const db of [anon, host.db]) for (const secret of ["", "guess"]) assert.ok((await db.rpc("push_take", { secret })).error);
    assert.ok((await host.db.rpc("push_done", { secret: "x", sent: [], gone: [] })).error);
    assert.ok((await anon.rpc("push_on", keys())).error);
    assert.ok((await anon.from("push_devices").select("id")).error);
    assert.equal((await ok(host.db.from("push_devices").select("id"))).length, 1);
    assert.ok((await host.db.from("push_devices").select("auth")).error);
    const theirs = Object.keys(ids).find((k) => ids[k] === "cleaner");
    assert.equal(await ok(host.db.rpc("push_test", { device: theirs })), false);
    await ok(host.db.from("push_devices").delete().eq("id", theirs));
    assert.equal((await ok(cleaner.db.from("push_devices").select("id"))).length, 1);
  });

  await t.test("only real notification services, and a shared phone changes hands", async () => {
    for (const endpoint of ["https://example.com/x", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.com/x", "https://169.254.169.254/", "https://x@fcm.googleapis.com/"]) assert.ok((await host.db.rpc("push_on", { ...keys(), endpoint })).error, endpoint);
    const k = keys();
    await ok(cleaner.db.rpc("push_on", k));
    await ok(other.db.rpc("push_on", k));
    assert.equal((await ok(cleaner.db.from("push_devices").select("id").eq("endpoint", k.endpoint))).length, 0);
  });
});
