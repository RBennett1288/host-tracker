import "server-only";
import { createECDH, createHash } from "node:crypto";
import { generateRequestDetails } from "web-push";
import { after } from "next/server";
import { guestDb } from "./supabase";

// Sends phone notifications. PUSH_KEY is one random 32-byte key set in Vercel. It signs what we
// send, and a password made from it is the only way to open the queue in the database.
const key = process.env.PUSH_KEY?.trim() ?? "";
export const pushReady = /^[A-Za-z0-9_-]{43}$/.test(key);

function pair() {
  const ec = createECDH("prime256v1");
  ec.setPrivateKey(Buffer.from(key, "base64url"));
  return ec.getPublicKey().toString("base64url");
}
/** Browsers need this one to sign up. It isn't a secret. */
export const pushPublicKey = pushReady ? pair() : "";
/** The app's own password for the database, made from PUSH_KEY. Never send it to a browser. */
export const appSecret = () => createHash("sha256").update(`host-tracker push queue:${key}`).digest("hex");

type Row = { id: number; device_id: string; endpoint: string; p256dh: string; auth: string; title: string; body: string; url: string };

/** Sends everything waiting, for everyone. Anything that fails is tried again on a later run. */
export async function runPush() {
  if (!pushReady) return;
  const db = guestDb(), { data, error } = await db.rpc("push_take", { secret: appSecret() });
  if (error) return console.error("push_take failed", error.code, error.message);
  const list = data as Row[];
  if (!list.length) return;
  const sent: number[] = [], gone: string[] = [];
  await Promise.all(list.map(async (m) => {
    try {
      const r = generateRequestDetails({ endpoint: m.endpoint, keys: { p256dh: m.p256dh, auth: m.auth } }, JSON.stringify({ title: m.title, body: m.body, url: m.url }), {
        TTL: 43200, urgency: "high",
        vapidDetails: { subject: `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL || "example.com"}`, publicKey: pushPublicKey, privateKey: key },
      });
      const res = await fetch(r.endpoint, { method: "POST", headers: r.headers as Record<string, string>, body: new Uint8Array(r.body!), redirect: "manual", signal: AbortSignal.timeout(10_000) });
      if (res.ok) sent.push(m.id);
      else {
        if (res.status === 404 || res.status === 410) gone.push(m.device_id); // turned off in the browser
        console.error("push failed", new URL(m.endpoint).host, res.status);
      }
    } catch (e) {
      console.error("push failed", (e as Error).name);
    }
  }));
  const saved = await db.rpc("push_done", { secret: appSecret(), sent, gone });
  if (saved.error) console.error("push_done failed", saved.error.code, saved.error.message);
}

/** Once the page has its answer, so nobody waits for it. */
export const pushSoon = () => { if (pushReady) after(runPush); };
