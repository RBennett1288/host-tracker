"use client";

import { useEffect, useState } from "react";
import { useSave } from "@/app/useSave";
import { isOn, sendTest, turnOff, turnOn } from "./actions";

type State = "checking" | "off" | "on" | "blocked" | "install" | "no";
const bytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !a || (a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]));

/** The switch for notifications on this phone or computer. */
export default function Notify({ publicKey, what }: { publicKey: string; what: string }) {
  const [state, setState] = useState<State>("checking");
  const [note, setNote] = useState("");
  const { busy, run, problem } = useSave();

  useEffect(() => {
    let left = false;
    (async (): Promise<State> => {
      const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      // iPhones only allow this from an app on the Home Screen.
      if (apple && !matchMedia("(display-mode: standalone)").matches) return "install";
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "no";
      if (Notification.permission === "denied") return "blocked";
      const sub = await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription();
      return sub && Notification.permission === "granted" && same(sub.options?.applicationServerKey, bytes(publicKey)) && (await isOn(sub.endpoint)) ? "on" : "off";
    })().catch((): State => "off").then((s) => { if (!left) setState(s); });
    return () => { left = true; };
  }, [publicKey]);

  const current = async () => (await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription()) ?? null;
  const on = () => run(async () => {
    setNote("");
    // Asked first: some phones only allow the question straight after a tap.
    const said = await Notification.requestPermission();
    if (said === "denied") { setState("blocked"); return {}; }
    if (said !== "granted") return { error: "Tap Allow when your phone asks." };
    await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (sub && !same(sub.options?.applicationServerKey, bytes(publicKey))) { await sub.unsubscribe(); sub = null; }
    try {
      sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(publicKey) });
    } catch {
      return { error: "Your browser wouldn't switch them on. Check you're not in a private window, then try again." };
    }
    const k = sub.toJSON().keys ?? {}, r = await turnOn({ endpoint: sub.endpoint, p256dh: k.p256dh, auth: k.auth });
    if (!r.error) setState("on");
    return r;
  });
  const off = () => run(async () => {
    setNote("");
    const sub = await current();
    if (sub) {
      const r = await turnOff(sub.endpoint);
      if (r.error) return r;
      await sub.unsubscribe();
    }
    setState("off");
    return {};
  });
  const test = () => run(async () => {
    setNote("");
    const r = await sendTest((await current())?.endpoint ?? "");
    if (!r.error) setNote("Sent. It should arrive in a few seconds.");
    return r;
  });

  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>{state === "on" ? "On for this device" : "Notifications on this device"}</h3>
      {state === "checking" && <p className="muted">Checking…</p>}
      {(state === "off" || state === "on") && <p className="muted">{what}</p>}
      {state === "off" && <button type="button" className="go" disabled={busy} onClick={on}>{busy ? "Turning on…" : "Turn on notifications"}</button>}
      {state === "on" && <div className="rv-b"><button type="button" className="soft" disabled={busy} onClick={test}>Send a test</button><button type="button" className="ghost" disabled={busy} onClick={off}>Turn off</button></div>}
      {state === "install" && <>
        <p>On an iPhone or iPad, put the app on your Home Screen first:</p>
        <ol className="nt-l"><li>Open this page in Safari.</li><li>Tap the Share button, the square with an arrow pointing up.</li><li>Scroll down and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li><li>Open Host Tracker from your Home Screen, sign in and come back here.</li></ol>
      </>}
      {state === "blocked" && <p>Notifications are blocked for this app. Open your phone or browser settings, find Host Tracker under Notifications, allow them, then refresh this page.</p>}
      {state === "no" && <p>This browser can&apos;t show notifications. Try Chrome, Edge, Firefox or Safari, and make sure it&apos;s up to date.</p>}
      {note && <p role="status" className="ok">{note}</p>}
      {problem}
    </div>
  );
}
