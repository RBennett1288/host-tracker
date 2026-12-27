import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import vm from "node:vm";
import { createClient } from "@supabase/supabase-js";
import { parseConfirmation } from "../lib/airbnbMail.ts";
import { MANIFEST, gmailScript } from "../lib/gmailScript.ts";
import { sampleDraft, toPayload } from "../lib/setup.ts";

// Same shape as Airbnb's plain-text email, with an invented guest.
const subject = "Reservation confirmed - Priya Müller arrives Dec 30";
const body = (o = {}) => `NEW BOOKING CONFIRMED! PRIYA ARRIVES DEC 30.

https://www.airbnb.com.au/hosting/reservations/details/HMTEST1234?x=1 Priya Müller

Check-in Checkout

${o.dates ?? "Thu, Dec 30, 2027 Sun, Jan 2, 2028"}

3:00 PM 10:00 AM

GUESTS

${o.guests ?? "8 adults, 1 child, 2 infants, 1 pet"}

MORE DETAILS ABOUT WHO’S COMING
Guests will now let you know if they’re bringing children and infants.

CONFIRMATION CODE
${o.ref ?? "HMTEST1234"}

GUEST PAID
TOTAL (AUD) A$2,804.95

HOST PAYOUT
Host service fee (15.5% + VAT) -A$478.25

YOU EARN A$2,326.70
`;

test("reads name, guests, payout, pet and dates; infants aren't counted", () => {
  assert.deepEqual(parseConfirmation(subject, body()), {
    ref: "HMTEST1234", name: "Priya Müller", guests: 9, payout: 2326.7, pet: true, in_md: "12-30", out_md: "01-02",
  });
  const b = parseConfirmation(subject, body({ guests: "4 adults", dates: "Fri, Feb 5 Sun, Feb 7" }));
  assert.deepEqual([b.guests, b.pet, b.in_md, b.out_md], [4, false, "02-05", "02-07"]);
});

test("the host's own trips and other emails are ignored", () => {
  assert.equal(parseConfirmation("Reservation confirmed for Praiano", body()), null);
  assert.equal(parseConfirmation(subject, "hello"), null);
  assert.equal(parseConfirmation("Reservation updated", body()), null);
});

test("the Google script sends only guest bookings, over two pages, and sets its own timer", () => {
  assert.deepEqual(JSON.parse(MANIFEST).oauthScopes.filter((s) => s.includes("gmail")), ["https://www.googleapis.com/auth/gmail.readonly"]);
  const bytes = (s) => [...Buffer.from(s)];
  const mail = (subj, parts) => ({ payload: { mimeType: "multipart/alternative", headers: [{ name: "Subject", value: subj }], parts } });
  const box = {
    1: mail(subject, [{ mimeType: "text/plain", body: { data: bytes(body()) } }, { mimeType: "text/html", body: { data: bytes("<p>x</p>") } }]),
    2: mail("Reservation confirmed for Praiano", [{ mimeType: "text/plain", body: { data: bytes("my own holiday") } }]),
    3: mail(subject, [{ mimeType: "text/html", body: { data: Buffer.from("<style>a{}</style><h2>Confirmation code</h2><p>HMHTML1234</p><p>You earn</p><p>A$90.00</p>").toString("base64url") } }]),
  };
  const store = new Map(), sent = [], queries = [], timers = ["old"];
  const ctx = vm.createContext({
    console: { log() {} },
    ScriptApp: {
      getProjectTriggers: () => [...timers], deleteTrigger: (t) => timers.splice(timers.indexOf(t), 1),
      newTrigger: (fn) => ({ timeBased: () => ({ everyHours: (h) => ({ create: () => timers.push(`${fn}/${h}`) }) }) }),
    },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => store.get(k) ?? null, setProperty: (k, v) => store.set(k, v), deleteAllProperties: () => store.clear() }) },
    Gmail: { Users: { Messages: {
      list: (_, o) => (queries.push(o.q), o.pageToken ? { messages: [{ id: 3 }] } : { messages: [{ id: 1 }, { id: 2 }], nextPageToken: "p2" }),
      get: (_, id) => box[id],
    } } },
    Utilities: { base64DecodeWebSafe: (s) => [...Buffer.from(s, "base64url")], newBlob: (b) => ({ getDataAsString: () => Buffer.from(b).toString("utf8") }) },
    UrlFetchApp: { fetch: (url, o) => (sent.push([url, o]), { getResponseCode: () => ctx.code ?? 200, getContentText: () => '{"read":1,"filled":1}' }) },
  });
  vm.runInContext(gmailScript("https://app.example", "k"), ctx);
  ctx.start();
  assert.deepEqual(timers, ["check/1"]);
  const emails = sent.flatMap(([, o]) => JSON.parse(o.payload).emails);
  assert.deepEqual(emails.map((e) => parseConfirmation(e.subject, e.text).ref), ["HMTEST1234", "HMHTML1234"]);
  assert.equal(parseConfirmation(emails[0].subject, emails[0].text).payout, 2326.7);
  assert.equal(parseConfirmation(emails[1].subject, emails[1].text).payout, 90);
  assert.equal(sent[0][0], "https://app.example/api/mail");
  assert.ok(!JSON.stringify(sent).includes("my own holiday"));
  const since = () => Number(queries.at(-1).match(/after:(\d+)/)[1]);
  const first = since();
  ctx.check();
  assert.ok(since() > first + 300 * 86400, "later checks only look back a few days");
  ctx.code = 401;
  assert.throws(() => ctx.check(), /didn't accept the key/);
});

const { TEST_URL, TEST_KEY, TEST_SECRET } = process.env;
test("the key only fills blanks on that host's own stays", { skip: !TEST_SECRET && "no local Supabase" }, async () => {
  const opts = { auth: { persistSession: false } };
  const admin = createClient(TEST_URL, TEST_SECRET, opts), anon = createClient(TEST_URL, TEST_KEY, opts);
  const host = async () => {
    const email = `${randomUUID()}@example.com`, password = randomUUID();
    await admin.auth.admin.createUser({ email, password, email_confirm: true });
    const db = createClient(TEST_URL, TEST_KEY, opts);
    await db.auth.signInWithPassword({ email, password });
    const ws = (await db.from("workspaces").insert({}).select().single()).data.id;
    const payload = toPayload(sampleDraft(randomUUID, "2026-12-27"));
    assert.ifError((await db.rpc("save_setup", { payload })).error);
    const add = async (row) => assert.ifError((await db.from("bookings").insert({ workspace_id: ws, property_id: payload.properties[0].id, source: "airbnb", ...row })).error);
    await add({ ref: "HMTEST1234", checkin: "2027-12-30", checkout: "2028-01-02" });
    const row = async (ref) => (await db.from("bookings").select("*").eq("ref", ref).single()).data;
    return { db, add, row };
  };
  const a = await host(), b = await host();
  const item = parseConfirmation(subject, body());
  assert.ok((await anon.rpc("mail_key")).error);
  assert.equal((await a.db.rpc("mail_status")).data.length, 0);
  const old = (await a.db.rpc("mail_key")).data, key = (await a.db.rpc("mail_key")).data;
  assert.match(key, /^[0-9a-f-]{72}$/);
  for (const bad of [old, "x".repeat(72), ""]) assert.ok((await anon.rpc("mail_fill", { key: bad, items: [item] })).error);
  assert.equal((await a.row("HMTEST1234")).guest_name, "");

  // changed dates: everything but the payout. Typed-in details stay.
  await a.add({ ref: "HMMOVED111", checkin: "2027-03-01", checkout: "2027-03-05" });
  await a.add({ ref: "HMTYPED111", checkin: "2027-12-30", checkout: "2028-01-02", guest_name: "Mine", guests: 2, payout: 5 });
  const items = ["HMTEST1234", "HMMOVED111", "HMTYPED111", "HMNOTHERE1"].map((ref) => ({ ...item, ref }));
  assert.equal((await anon.rpc("mail_fill", { key, items })).data, 2);
  const show = (r) => [r.guest_name, r.guests, r.payout && Number(r.payout), r.dog];
  assert.deepEqual(show(await a.row("HMTEST1234")), ["Priya Müller", 9, 2326.7, true]);
  assert.deepEqual(show(await a.row("HMMOVED111")), ["Priya Müller", 9, null, true]);
  assert.deepEqual(show(await a.row("HMTYPED111")), ["Mine", 2, 5, false]);
  assert.equal((await b.row("HMTEST1234")).guest_name, "", "same code in another workspace is untouched");
  assert.equal((await anon.rpc("mail_fill", { key, items })).data, 0, "sending again changes nothing");
  assert.ok((await a.db.rpc("mail_status")).data[0].seen_at);
  assert.equal((await b.db.rpc("mail_status")).data.length, 0);
  assert.ok((await a.db.schema("private").from("mail_keys").select("*")).error);
});
