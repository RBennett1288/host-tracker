"use client";

import { useState } from "react";
import { fill, gaps, siteLink, type Place } from "@/lib/messages";
import type { Stay } from "@/lib/stays";

/** The filled-in message, ready to change and copy. */
export default function Draft({ body, stay, place, host, children }: { body: string; stay: Stay; place: Place; host: string; children?: React.ReactNode }) {
  const [typed, setTyped] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const text = typed ?? fill(body, { stay, place, host });
  const missing = gaps(text), site = siteLink(stay);
  return (
    <>
      <textarea rows={Math.min(16, text.split("\n").length + 4)} maxLength={5000} aria-label="Your message" value={text} onChange={(e) => { setTyped(e.target.value); setCopied(false); }} />
      {missing.length > 0 && (
        <p className="heads" role="status">
          Still to fill in: {missing.map((m) => m.key).join(", ")}.{" "}
          {missing.some((m) => m.info) && <><a href={`#guests-${place.id}`}>Save it once for {place.name}</a>{" "}</>}
          {missing.some((m) => m.guide) && <><a href={`/guides?home=${place.id}`}>Turn on the guest guide</a>{" "}</>}
          {missing.some((m) => !m.info && !m.guide) && <><a href="/settings/you">Add your name</a>{" "}</>}
          Or type over the part in [brackets].
        </p>
      )}
      <div className="rv-b">
        <button type="button" className="go" disabled={missing.length > 0 || !text.trim()} onClick={async () => {
          try { await navigator.clipboard.writeText(text); setCopied(true); } catch { prompt("Copy your message", text); setCopied(true); }
        }}>{copied ? "Copied" : "Copy message"}</button>
        {site && <a className="btnlink soft" href={site.url} target="_blank" rel="noopener noreferrer">Open {site.label}</a>}
        {children}
      </div>
      <p className="muted">{copied ? `Now paste it ${site ? `into your chat with ${stay.name} on ${site.label}` : "into a text or email"} and press send there.` : "Nothing is sent from here. You copy it, then send it yourself."}</p>
    </>
  );
}
