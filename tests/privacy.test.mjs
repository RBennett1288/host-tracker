// Proves one host can't reach another host's data. Needs a local Supabase
// (never point this at the live project):
//   TEST_URL=http://127.0.0.1:54321 TEST_KEY=<publishable> TEST_SECRET=<secret> npm test
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { sampleDraft, toPayload } from "../lib/setup.ts";

const { TEST_URL, TEST_KEY, TEST_SECRET } = process.env;
const TABLES = ["workspaces", "properties", "property_private", "property_bins", "cleaners", "cleaner_properties"];
const opts = { auth: { persistSession: false } };

test("hosts are isolated from each other", { skip: !TEST_SECRET && "no local Supabase" }, async (t) => {
  assert.match(TEST_URL, /127\.0\.0\.1|localhost/);
  const admin = createClient(TEST_URL, TEST_SECRET, opts);
  const host = async () => {
    const email = `${randomUUID()}@example.com`, password = randomUUID();
    const made = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    assert.ifError(made.error);
    const db = createClient(TEST_URL, TEST_KEY, opts);
    assert.ifError((await db.auth.signInWithPassword({ email, password })).error);
    const ws = await db.from("workspaces").insert({}).select().single();
    assert.ifError(ws.error);
    const payload = toPayload(sampleDraft(randomUUID, "2026-12-27"));
    assert.ifError((await db.rpc("save_setup", { payload })).error);
    const path = `${ws.data.id}/${randomUUID()}.jpg`;
    const up = await db.storage.from("property-photos").upload(path, Buffer.from("x"), { contentType: "image/jpeg" });
    assert.ifError(up.error);
    return { db, ws: ws.data.id, uid: made.data.user.id, payload, path };
  };
  const [a, b] = [await host(), await host()];
  const anon = createClient(TEST_URL, TEST_KEY, opts);

  await t.test("each host sees all of their own rows and none of the other's", async () => {
    for (const table of TABLES) {
      const { data, error } = await b.db.from(table).select("*");
      assert.ifError(error);
      assert.ok(data.length > 0, table);
      assert.ok(data.every((r) => (r.workspace_id ?? r.id) === b.ws), table);
    }
  });

  await t.test("signed-out visitors see nothing", async () => {
    for (const table of TABLES) assert.ok((await anon.from(table).select("*")).error, table);
    assert.ok((await anon.rpc("save_setup", { payload: a.payload })).error);
    assert.ok((await anon.storage.from("property-photos").createSignedUrl(a.path, 60)).error);
  });

  await t.test("can't change, delete or add to another host's data", async () => {
    const pid = a.payload.properties[0].id;
    await b.db.from("properties").update({ name: "hacked" }).eq("id", pid);
    await b.db.from("properties").delete().eq("id", pid);
    await b.db.from("property_private").update({ entry_notes: "hacked" }).eq("property_id", pid);
    assert.ok((await b.db.from("properties").insert({ workspace_id: a.ws, name: "x" })).error);
    assert.ok((await b.db.from("cleaners").insert({ workspace_id: a.ws, name: "x", email: "x@x.com" })).error);
    assert.ok((await b.db.from("properties").update({ workspace_id: a.ws }).eq("workspace_id", b.ws)).error);
    assert.ok((await b.db.from("workspaces").update({ owner_id: a.uid }).eq("id", b.ws)).error);
    const mine = await a.db.from("properties").select("name, property_private(entry_notes)").eq("id", pid).single();
    assert.equal(mine.data.name, "Banksia House");
    assert.equal([mine.data.property_private].flat()[0].entry_notes, "Lockbox by the side gate");
  });

  await t.test("save_setup can't take over another host's property or link a cleaner to it", async () => {
    assert.ok((await b.db.rpc("save_setup", { payload: { ...b.payload, properties: a.payload.properties } })).error);
    const cleaners = [{ ...b.payload.cleaners[0], property_ids: [a.payload.properties[0].id] }];
    assert.ok((await b.db.rpc("save_setup", { payload: { ...b.payload, cleaners } })).error);
    const still = await b.db.from("properties").select("id");
    assert.equal(still.data.length, 3, "a failed save changes nothing");
  });

  await t.test("a host can't attach a login to a cleaner themselves", async () => {
    assert.ok((await b.db.from("cleaners").update({ user_id: a.uid }).eq("workspace_id", b.ws)).error);
  });

  await t.test("photos are private to the host", async () => {
    const box = (x) => x.db.storage.from("property-photos");
    assert.ifError((await box(a).createSignedUrl(a.path, 60)).error);
    assert.ok((await box(b).createSignedUrl(a.path, 60)).error);
    assert.ok((await box(b).upload(`${a.ws}/x.jpg`, Buffer.from("x"), { contentType: "image/jpeg" })).error);
    await box(b).remove([a.path]);
    assert.ifError((await box(a).download(a.path)).error);
    assert.equal((await fetch(`${TEST_URL}/storage/v1/object/public/property-photos/${a.path}`)).ok, false);
  });

  await t.test("saving again edits in place, and cleaner emails can swap", async () => {
    const p = structuredClone(b.payload);
    p.properties.pop();
    p.cleaners = p.cleaners.slice(0, 2);
    [p.cleaners[0].email, p.cleaners[1].email] = [p.cleaners[1].email, p.cleaners[0].email];
    p.cleaners.forEach((c) => (c.property_ids = [p.properties[0].id]));
    assert.ifError((await b.db.rpc("save_setup", { payload: p })).error);
    assert.equal((await b.db.from("properties").select("id")).data.length, 2);
    assert.equal((await b.db.from("cleaner_properties").select("*")).data.length, 2);
  });
});
