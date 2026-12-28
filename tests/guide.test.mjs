// The guest guide. The last test needs a local Supabase, like privacy.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { askLines, binNight, blocks, fullNumber, GUIDE_KEY, IDEAS, withLinks } from "../lib/guide.ts";
import { sampleDraft, toPayload } from "../lib/setup.ts";

test("turns typed lines into dot points, steps and paragraphs", () => {
  assert.deepEqual(blocks("Hello\n\n- One\n•  Two\n- \n1. First\n2) Second\nBye"), [
    { type: "p", lines: ["Hello"] }, { type: "ul", lines: ["One", "Two"] }, { type: "ol", lines: ["First", "Second"] }, { type: "p", lines: ["Bye"] }]);
  assert.deepEqual(blocks("2027 was good\n100. no"), [{ type: "p", lines: ["2027 was good"] }, { type: "p", lines: ["100. no"] }]);
  assert.deepEqual(withLinks("See https://www.example.com/menu, or http://a.b."), [{ text: "See " }, { text: "example.com/menu", url: "https://www.example.com/menu" }, { text: ", or " }, { text: "a.b", url: "http://a.b" }, { text: "." }]);
  assert.deepEqual(withLinks("javascript:alert(1)"), [{ text: "javascript:alert(1)" }]);
});

test("phone numbers become ones WhatsApp understands", () => {
  for (const [typed, country, want] of [["0400 000 000", "AU", "61400000000"], ["+61 400 000 000", "AU", "61400000000"], ["+61 (0)400 000 000", "AU", "61400000000"], ["0061 400 000 000", "AU", "61400000000"],
    ["021 123 4567", "NZ", "64211234567"], ["(555) 010-0199", "US", "15550100199"], ["1 555 010 0199", "US", "15550100199"], ["+44 7700 900000", "AU", "447700900000"], ["call me", "AU", ""], ["123", "AU", ""], ["", "AU", ""]])
    assert.equal(fullNumber(typed, country), want, typed);
  assert.deepEqual(askLines(" a \n\nb"), ["a", "b"]);
});

test("ideas fit what the database allows, and bins say the right night", () => {
  assert.ok(IDEAS.every((x) => x.title.length <= 60 && x.body.length <= 3000));
  assert.equal(new Set(IDEAS.map((x) => x.title)).size, IDEAS.length);
  const bins = { day: 5, weekly: ["green"], alt: ["recycle", "general"], altFirst: "recycle", altDate: "2027-01-01" };
  assert.deepEqual(binNight({ bins }, "2027-01-06"), { night: "2027-01-07", collection: "2027-01-08", bins: ["green", "general"] });
  assert.equal(binNight({ bins: { ...bins, weekly: [], alt: [] } }, "2027-01-06"), null);
  assert.equal(binNight({ bins: null }, "2027-01-06"), null);
});

const { TEST_URL, TEST_KEY, TEST_SECRET } = process.env;
const opts = { auth: { persistSession: false } };

test("a guide's link opens that guide and nothing else", { skip: !TEST_SECRET && "no local Supabase" }, async (t) => {
  assert.match(TEST_URL, /127\.0\.0\.1|localhost/);
  const admin = createClient(TEST_URL, TEST_SECRET, opts), anon = createClient(TEST_URL, TEST_KEY, opts);
  const ok = async (q) => { const r = await q; assert.ifError(r.error); return r.data; };
  const host = async () => {
    const email = `${randomUUID()}@example.com`, password = randomUUID();
    await ok(admin.auth.admin.createUser({ email, password, email_confirm: true }));
    const db = createClient(TEST_URL, TEST_KEY, opts);
    await ok(db.auth.signInWithPassword({ email, password }));
    const ws = (await ok(db.from("workspaces").insert({}).select().single())).id, payload = toPayload(sampleDraft(randomUUID, "2026-12-27"));
    await ok(db.rpc("save_setup", { payload }));
    const [home, other] = payload.properties.map((p) => p.id);
    await ok(db.from("guest_info").insert({ workspace_id: ws, property_id: home, address: "1 Example St", getting_in: "Code 4321", wifi_name: "Net", wifi_password: "pw", good_to_know: "Tap sticks" }));
    const key = (await ok(db.from("guest_guides").select("key").eq("property_id", home).single())).key;
    return { db, ws, home, other, key };
  };
  const [a, b] = await Promise.all([host(), host()]);
  const page = (key) => ok(anon.rpc("guide_page", { guide_key: key }));
  const path = `${a.ws}/guide/${randomUUID()}.jpg`, hidden = `${a.ws}/guide/${randomUUID()}.jpg`;
  for (const p of [path, hidden]) await ok(a.db.storage.from("property-photos").upload(p, Buffer.from("x"), { contentType: "image/jpeg" }));
  const section = (await ok(a.db.from("guide_sections").insert({ workspace_id: a.ws, property_id: a.home, title: "Pool", body: "- Gate", photo_path: path }).select().single())).id;
  const elsewhere = (await ok(a.db.from("guide_sections").insert({ workspace_id: a.ws, property_id: a.other, title: "Spa", body: "x", photo_path: hidden }).select().single())).id;
  const guest = (key) => createClient(TEST_URL, TEST_KEY, { ...opts, global: { headers: { "x-guide-key": key } } });
  const sign = (db, p) => db.storage.from("property-photos").createSignedUrl(p, 60);

  await t.test("off until the host turns it on", async () => {
    assert.match(a.key, GUIDE_KEY);
    assert.equal(await page(a.key), null);
    assert.equal(await ok(anon.rpc("guide_photo", { guide_key: a.key, section })), null);
    assert.ok((await sign(guest(a.key), path)).error);
    assert.equal((await ok(a.db.rpc("guide_preview", { prop: a.home }))).wifi.name, "Net");
  });

  await t.test("filled in from what's saved, door code left out", async () => {
    await ok(a.db.from("guest_guides").update({ live: true }).eq("property_id", a.home).select().single());
    const g = await page(a.key);
    assert.deepEqual([g.name, g.arrive.address, g.wifi.password, g.know, g.entry, g.photo], ["Banksia House", "1 Example St", "pw", "Tap sticks", "", false]);
    assert.deepEqual(g.sections.map((s) => s.title), ["House rules", "Pool", "Before you leave"]);
    assert.ok(!JSON.stringify(g).includes("4321") && !JSON.stringify(g).includes(a.ws));
  });

  await t.test("a part that's off never leaves the database", async () => {
    await ok(a.db.from("guest_guides").update({ off: ["arrive", "wifi", "bins", "pets", "know", "help"] }).eq("property_id", a.home).select().single());
    const g = await page(a.key);
    assert.deepEqual([g.arrive, g.wifi, g.bins, g.pets, g.know, g.phone, g.asks, g.entry], [null, null, null, null, "", "", "", "Code 4321"]);
  });

  await t.test("photos open only with the right guide's key", async () => {
    assert.equal(await ok(anon.rpc("guide_photo", { guide_key: a.key, section })), path);
    assert.equal(await ok(anon.rpc("guide_photo", { guide_key: a.key, section: elsewhere })), null);
    assert.ifError((await sign(guest(a.key), path)).error);
    assert.ok((await sign(guest(a.key), hidden)).error, "another home's photo");
    for (const db of [anon, guest(""), guest(b.key), b.db]) assert.ok((await sign(db, path)).error);
    assert.deepEqual((await anon.storage.from("property-photos").list(`${a.ws}/guide`)).data ?? [], []);
  });

  await t.test("guests can't change a guide, and other hosts can't reach it", async () => {
    for (const table of ["guest_guides", "guide_sections"]) {
      assert.ok((await anon.from(table).select("*")).error);
      assert.deepEqual(await ok(b.db.from(table).select("*").eq("workspace_id", a.ws)), []);
    }
    assert.equal(await ok(b.db.rpc("guide_preview", { prop: a.home })), null);
    assert.equal(await ok(b.db.rpc("new_guide_key", { prop: a.home })), false);
    assert.ok((await anon.rpc("new_guide_key", { prop: a.home })).error);
    assert.ok((await b.db.from("guide_sections").insert({ workspace_id: a.ws, property_id: a.home, title: "x" })).error);
    assert.ok((await b.db.from("guide_sections").insert({ workspace_id: b.ws, property_id: a.home, title: "x" })).error);
    assert.ok((await b.db.from("guide_sections").insert({ workspace_id: b.ws, property_id: b.home, title: "x", photo_path: path })).error, "someone else's photo");
    assert.ok((await a.db.from("guest_guides").update({ key: "easy" }).eq("property_id", a.home)).error, "keys only come from the database");
  });

  await t.test("a new link stops the old one", async () => {
    assert.equal(await ok(a.db.rpc("new_guide_key", { prop: a.home })), true);
    assert.equal(await page(a.key), null);
    const { key } = await ok(a.db.from("guest_guides").select("key").eq("property_id", a.home).single());
    assert.match(key, GUIDE_KEY);
    assert.equal((await page(key)).name, "Banksia House");
  });
});
