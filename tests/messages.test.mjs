// Messages to guests. The last test needs a local Supabase, like privacy.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { sampleDraft, toPayload } from "../lib/setup.ts";
import { addDays, todayIn } from "../lib/dates.ts";
import { BLANK_INFO, fill, gaps, outbox, readTemplate, sendWindow, siteLink, unknownFills, whenLabel } from "../lib/messages.ts";
import { rowToStay } from "../lib/stays.ts";

const T = "2027-01-10";
const stay = (from, to, more = {}) => rowToStay({
  id: "s1", property_id: "p1", source: "airbnb", ref: "HMTEST1234", guest_name: "Priya Example", checkin: addDays(T, from), checkout: addDays(T, to), guests: 2, payout: null,
  paid_on: null, dog: false, notes: "", acked_at: null, cancelled_at: null, hidden: false, created_at: "2027-01-09T22:00:00+00:00", cleans: null, ...more,
});
const tpl = (event, days = 0, more = {}) => ({ id: event + days, title: "T", body: "B", event, days, created_at: "2027-01-01T00:00:00+00:00", ...more });
const place = { id: "p1", name: "Banksia House", times: { checkin: "15:00:00", checkout: "10:00:00" }, info: BLANK_INFO };
const due = (s, t, log = [], today = T) => { const o = outbox([s], [t], log, today); return o.now.length ? "now" : o.soon.length ? "soon" : ""; };

test("fills in the guest, the home and the dates", () => {
  const text = fill("Hi {First Name}, {home} from {check-in date} at {check-in time}, {nights}. {your name}", { stay: stay(2, 3), place, host: "Rach" });
  assert.equal(text, "Hi Priya, Banksia House from Tuesday 12 January at 3pm, 1 night. Rach");
  assert.equal(fill("Hi {first name}", { stay: stay(2, 3, { guest_name: "" }), place, host: "" }), "Hi there");
});

test("blanks are easy to see, and nothing a guest typed gets filled in", () => {
  const text = fill("Wi-Fi: {wifi password} {your name}", { stay: stay(2, 3), place, host: " " });
  assert.equal(text, "Wi-Fi: [wifi password] [your name]");
  assert.deepEqual(gaps(text), [{ key: "your name", info: false }, { key: "wifi password", info: true }]);
  const info = { ...BLANK_INFO, wifi_password: "door$& code" };
  assert.equal(fill("{first name}: {wifi password}", { stay: stay(2, 3, { guest_name: "{wifi password}" }), place: { ...place, info }, host: "" }), "{wifi: door$& code");
  assert.deepEqual(unknownFills("{first name} {door cod}"), ["{door cod}"]);
});

test("each message is due in its own window", () => {
  assert.equal(due(stay(2, 5), tpl("checkin", -2)), "now");
  assert.equal(due(stay(3, 5), tpl("checkin", -2)), "soon");
  assert.equal(due(stay(30, 35), tpl("checkin", -2)), "");
  assert.equal(due(stay(0, 5), tpl("checkin", -2)), "now", "still useful on the day they arrive");
  assert.equal(due(stay(-1, 5), tpl("checkin", -2)), "", "too late once they're in");
  assert.equal(due(stay(-1, 5), tpl("checkin", 1)), "now");
  assert.equal(due(stay(-1, 0), tpl("checkin", 1)), "", "gone after one night");
  assert.equal(due(stay(-5, 5), tpl("checkin", 1)), "", "a first-morning hello doesn't linger");
  assert.equal(due(stay(-2, 1), tpl("checkout", -1)), "now");
  assert.equal(sendWindow(tpl("checkout", -3), stay(0, 1)).due, T, "never before they arrive");
  assert.equal(due(stay(-3, -1), tpl("checkout", 1)), "now");
  assert.equal(due(stay(-13, -9), tpl("checkout", 1)), "");
  assert.equal(due(stay(2, 5), tpl("ask")), "");
  assert.equal(due(stay(2, 5, { cancelled_at: "2027-01-09T23:00:00Z" }), tpl("checkin", -2)), "");
  assert.equal(due(stay(2, 5, { hidden: true }), tpl("checkin", -2)), "");
});

test("thanks for booking is only for new bookings", () => {
  const t = tpl("booked");
  assert.equal(due(stay(20, 22), t), "now");
  assert.equal(due(stay(20, 22, { created_at: "2026-12-30T00:00:00+00:00" }), t), "", "booked before the message existed");
  const at = "2027-01-09T22:00:00+00:00";
  assert.equal(due(stay(20, 22, { acked_at: at }), t), "", "already there when the calendar was linked");
  assert.equal(due(stay(20, 22, { acked_at: "2027-01-09T23:00:00+00:00" }), t), "now", "the host tapping Got it changes nothing");
  assert.equal(due(stay(20, 22, { source: "manual", acked_at: at }), t), "now");
  assert.equal(due(stay(20, 22), t, [], addDays(T, 8)), "", "a week is long enough");
});

test("sent once, unless the dates move", () => {
  const t = tpl("checkin", -2), s = stay(2, 5), log = (d) => [{ booking_id: "s1", template_id: t.id, for_date: d, skipped: false, sent_at: "" }];
  assert.equal(due(s, t, log(s.checkin)), "");
  const again = outbox([s], [t], log(addDays(s.checkin, 1)), T).now;
  assert.equal(again.length, 1);
  assert.equal(again[0].moved, true);
});

test("checks what the host typed", () => {
  const f = { title: " Hello ", body: "Hi {first name}", event: "checkin", days: "2", side: "before" };
  assert.deepEqual(readTemplate(f), { row: { title: "Hello", body: "Hi {first name}", event: "checkin", days: -2 } });
  assert.equal(readTemplate({ ...f, side: "on", days: "" }).row.days, 0);
  assert.equal(readTemplate({ ...f, event: "ask", days: "x" }).row.days, 0);
  assert.match(readTemplate({ ...f, body: "{wifi}" }).error, /\{wifi\}/);
  for (const bad of [{ title: " " }, { body: "" }, { event: "x" }, { days: "" }, { days: "1.5" }, { days: "31" }, { side: "after", days: "15" }]) assert.ok(readTemplate({ ...f, ...bad }).error, JSON.stringify(bad));
  assert.equal(whenLabel(tpl("checkin", -1)), "1 day before check-in");
  assert.equal(whenLabel(tpl("checkout")), "The day of check-out");
});

test("links to the right place", () => {
  assert.equal(siteLink(stay(1, 2)).url, "https://www.airbnb.com/hosting/reservations/details/HMTEST1234");
  assert.equal(siteLink(stay(1, 2, { ref: "../x" })).url, "https://www.airbnb.com/hosting");
  assert.equal(siteLink(stay(1, 2, { source: "manual" })), null);
});

const { TEST_URL, TEST_KEY, TEST_SECRET } = process.env;
test("messages stay with the host", { skip: !TEST_SECRET && "no local Supabase" }, async (t) => {
  assert.match(TEST_URL, /127\.0\.0\.1|localhost/);
  const opts = { auth: { persistSession: false } }, admin = createClient(TEST_URL, TEST_SECRET, opts);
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
  const theirs = (await ok(other.db.from("workspaces").insert({}).select().single())).id;
  const payload = toPayload(sampleDraft(randomUUID, "2026-12-27"));
  payload.cleaners = [{ id: randomUUID(), name: "Jess", email: jess.email, property_ids: payload.properties.map((p) => p.id) }];
  await ok(owner.db.rpc("save_setup", { payload }));
  const pid = payload.properties[0].id, today = todayIn("Australia/Sydney");
  await ok(owner.db.from("managers").insert({ workspace_id: ws, name: "Alex", email: boss.email }));
  await ok(boss.db.rpc("accept_manager", { invite: (await ok(boss.db.rpc("manager_invites")))[0].id }));
  for (const i of (await ok(jess.db.rpc("cleaner_home"))).invites) await ok(jess.db.rpc("accept_invite", { invite: i.id }));

  const starters = await ok(owner.db.from("message_templates").select("*").order("position"));
  const booking = (await ok(owner.db.from("bookings").insert({ workspace_id: ws, property_id: pid, guest_name: "Guest", checkin: addDays(today, 2), checkout: addDays(today, 4) }).select().single())).id;
  await ok(owner.db.from("guest_info").insert({ workspace_id: ws, property_id: pid, getting_in: "Code 4321" }));
  await ok(boss.db.from("message_log").insert({ workspace_id: ws, booking_id: booking, template_id: starters[1].id, for_date: today }));
  const tables = ["message_templates", "guest_info", "message_log"];

  await t.test("every host starts with messages the app can fill in", () => {
    assert.equal(starters.length, 9);
    for (const x of starters) assert.deepEqual(unknownFills(x.body), [], x.title);
    assert.ok(starters.every((x) => x.workspace_id === ws));
  });
  await t.test("the host and their manager see them, nobody else does", async () => {
    for (const table of tables) {
      for (const who of [owner, boss]) assert.ok((await ok(who.db.from(table).select("*").eq("workspace_id", ws))).length, table);
      for (const who of [jess, other]) assert.equal((await who.db.from(table).select("*").eq("workspace_id", ws)).data?.length ?? 0, 0, table);
      assert.ok((await createClient(TEST_URL, TEST_KEY, opts).from(table).select("*")).error, table);
    }
    assert.ok(!JSON.stringify(await ok(jess.db.rpc("cleaner_home"))).includes("4321"));
  });
  await t.test("nobody else can add or change them", async () => {
    for (const who of [jess, other]) {
      assert.ok((await who.db.from("message_templates").insert({ workspace_id: ws, title: "x", body: "x", event: "ask" })).error);
      assert.ok((await who.db.from("guest_info").upsert({ workspace_id: ws, property_id: pid, address: "x" })).error);
      await who.db.from("message_templates").delete().eq("workspace_id", ws);
      await who.db.from("message_log").delete().eq("workspace_id", ws);
    }
    // Their own workspace, but someone else's home, booking or message.
    assert.ok((await other.db.from("guest_info").insert({ workspace_id: theirs, property_id: payload.properties[1].id })).error);
    assert.ok((await other.db.from("message_log").insert({ workspace_id: theirs, booking_id: booking, template_id: starters[0].id, for_date: today })).error);
    assert.equal((await ok(owner.db.from("message_templates").select("id"))).length, 9);
    assert.equal((await ok(owner.db.from("message_log").select("booking_id"))).length, 1);
    assert.ok((await other.db.rpc("starter_messages", { ws })).error, "not a door");
  });
  await t.test("days outside the limits are refused, and deleting a message tidies up", async () => {
    const add = (row) => owner.db.from("message_templates").insert({ workspace_id: ws, title: "x", body: "x", ...row });
    for (const row of [{ event: "checkin", days: -31 }, { event: "checkout", days: 8 }, { event: "ask", days: 1 }]) assert.ok((await add(row)).error);
    await ok(owner.db.from("message_templates").delete().eq("id", starters[1].id));
    assert.equal((await ok(owner.db.from("message_log").select("booking_id"))).length, 0);
  });
});
