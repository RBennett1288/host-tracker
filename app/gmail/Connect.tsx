"use client";

import { useSyncExternalStore } from "react";
import { connectGmail, disconnectGmail } from "../actions";
import { ask } from "../ask";
import { useSave } from "../useSave";

const listen = (f: () => void) => { addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); };
const fromLink = () => (/^#[0-9a-f-]{72}$/.test(location.hash) ? location.hash.slice(1) : "");
const forget = () => { history.replaceState(null, "", location.pathname); dispatchEvent(new HashChangeEvent("hashchange")); };

/** One button out to Google, and one to finish on the way back. The key arrives after the #, which browsers don't send to servers. */
export default function Connect({ url, ws, host, again }: { url: string; ws: string; host: string; again: boolean }) {
  const key = useSyncExternalStore(listen, fromLink, () => "");
  const { busy, run, problem } = useSave();
  if (key) return (
    <div className="su-card" role="status">
      <h3>One last tap</h3>
      <p className="su-p">Use the Gmail you just allowed to fill in guest names for {host ? `${host}'s` : "your"} homes?</p>
      <p className="muted su-p">Only say yes if you&apos;ve just come from Connect Gmail.</p>
      <div className="rv-b"><button type="button" className="go" disabled={busy} onClick={() => run(() => connectGmail(key, ws), forget)}>{busy ? "Connecting…" : "Yes, connect it"}</button>
        <button type="button" className="ghost" disabled={busy} onClick={forget}>No</button></div>
      {problem}
    </div>
  );
  if (!url) return null;
  return (
    <div className="su-card">
      <h3>{again ? "Connect again" : "Connect your Gmail"}</h3>
      <p className="su-p">It takes about a minute, on a phone or a computer. Use the Gmail that gets your Airbnb emails.</p>
      <p><a className="btnlink go gm-go" href={url} target="_blank" rel="noreferrer">Connect Gmail</a></p>
      <ol className="ap-steps">
        <li>Tap <b>Review permissions</b> and pick your account.</li>
        <li>Google says it <b>hasn&apos;t verified this app</b>. That&apos;s expected while Host Tracker is in its trial. Tap <b>Advanced</b>, then <b>Go to Host Tracker</b>.</li>
        <li>Tick every box and tap <b>Continue</b>.</li>
        <li>Tap <b>Finish</b> to come back here.</li>
      </ol>
      <details className="add"><summary>Google says it can&apos;t open the page</summary><p className="muted">This can happen when you&apos;re signed in to more than one Google account. Open Host Tracker in a private window, sign in, and tap Connect Gmail from there.</p></details>
    </div>
  );
}

export function Disconnect({ ws }: { ws: string }) {
  const { busy, run, problem } = useSave();
  return <><button type="button" className="soft" disabled={busy} onClick={() => ask("Disconnect Gmail? Names already filled in stay. New bookings won't get theirs.").then((ok) => ok && run(() => disconnectGmail(ws)))}>{busy ? "Disconnecting…" : "Disconnect"}</button>{problem}</>;
}
