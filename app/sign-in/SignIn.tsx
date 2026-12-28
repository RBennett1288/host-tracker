"use client";

import { useState, useTransition } from "react";
import deck from "../pics/home.webp";
import { checkCode, sendCode, type Door } from "./actions";

const LENGTH = 6;

export default function SignIn({ door }: { door: Door }) {
  const cleaner = door === "cleaner", invited = door !== "host";
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [keep, setKeep] = useState(true);
  const [sent, setSent] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, start] = useTransition();

  const send = (again = false) =>
    start(async () => {
      setError("");
      setMessage("");
      try {
        const r = await sendCode(email);
        if ("error" in r) return setError(r.error);
        setSent(true);
        setCode("");
        if (again) setMessage("New code sent. Use the latest email.");
      } catch {
        setError("No connection. Check your internet and try again.");
      }
    });

  const check = () =>
    start(async () => {
      setError("");
      setMessage("");
      const r = await checkCode(email, code, keep, door);
      if (r && "error" in r) setError(r.error);
    });

  return (
    <main className="signin"><img src={deck.src} alt="" /><div className="lg-phone">
      <div className="lg-brand">
        <span className="lg-logo">H</span>
        <div>
          <b>Host Tracker</b>
          <small>{cleaner ? "Cleaner portal" : "For short-stay hosts"}</small>
        </div>
      </div>

      {!sent ? (
        <form onSubmit={(e) => { e.preventDefault(); send(); }}>
          <h1 style={{ fontSize: 24, margin: "14px 0 4px" }}>{invited ? "Sign in" : "Sign in or sign up"}</h1>
          <p className="muted" style={{ margin: 0 }}>{invited ? "Use the email your host invited you with." : "Enter your email. If you're new, this creates your account."}</p>
          <label className="lg-f">
            Email
            <input type="email" name="email" autoComplete="email" autoCapitalize="none" required
              value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </label>
          <button type="submit" className="lg-btn" disabled={busy}>{busy ? "Sending…" : "Email me a sign-in code"}</button>
          {error && <p className="lg-err" role="alert">{error}</p>}
          <p className="lg-fine">No password to remember. We send a {LENGTH}-digit code each time.</p>
        </form>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); check(); }}>
          <h1 style={{ fontSize: 24, margin: "14px 0 4px" }}>Check your email</h1>
          <p className="muted" style={{ margin: 0 }}>We sent a code to {email.trim()}</p>
          <div className="lg-codewrap">
            <div className="lg-code" aria-hidden="true">
              {Array.from({ length: LENGTH }, (_, i) => (
                <span key={i} className={i === Math.min(code.length, LENGTH - 1) ? "cur" : ""}>{code[i] ?? ""}</span>
              ))}
            </div>
            <input aria-label={`${LENGTH}-digit code`} inputMode="numeric" autoComplete="one-time-code" autoFocus
              value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, LENGTH))} />
          </div>
          <button type="submit" className="lg-btn" disabled={busy || code.length < LENGTH}>{busy ? "One moment…" : "Sign in"}</button>
          {error && <p className="lg-err" role="alert">{error}</p>}
          {message && <p className="lg-fine" role="status">{message}</p>}
          <label className="lg-keep">
            <input type="checkbox" style={{ width: 18 }} checked={keep} onChange={(e) => setKeep(e.target.checked)} /> Keep me signed in on this phone
          </label>
          <button type="button" className="lg-link" disabled={busy} onClick={() => send(true)}>Send a new code</button>
          <button type="button" className="lg-link" onClick={() => { setSent(false); setError(""); setMessage(""); }}>Use a different email</button>
        </form>
      )}
      <p className="lg-fine"><a href="/privacy">Privacy policy</a></p>
    </div></main>
  );
}
