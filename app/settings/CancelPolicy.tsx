"use client";

import { useState } from "react";
import { savePolicy } from "@/app/actions";
import CopyButton from "@/app/guide/CopyButton";
import { useSave } from "@/app/useSave";
import { AIRBNB_LONG, AIRBNB_SHORT, MOST_RULES, policyLines, policyText, PRESETS, readPolicy, type Policy, type PolicyForm, type Rule } from "@/lib/cancel";

const typed = (rules: Rule[]) => rules.map((r) => ({ days: String(r.days), refund: String(r.refund) }));

export default function CancelPolicy({ ws, saved: old, au }: { ws: string; saved: Policy | null; au: boolean }) {
  const [f, setF] = useState<PolicyForm>({ rules: typed(old?.rules ?? PRESETS[2].rules), cleanBack: old?.cleanBack ?? true, note: old?.note ?? "", airbnb: old?.airbnb ?? "", airbnbLong: old?.airbnbLong ?? "" });
  const [saved, setSaved] = useState(false);
  const { busy, run, problem } = useSave();
  const set = (part: Partial<PolicyForm>) => { setSaved(false); setF({ ...f, ...part }); };
  const rule = (i: number, part: Partial<PolicyForm["rules"][number]>) => set({ rules: f.rules.map((r, n) => (n === i ? { ...r, ...part } : r)) });
  const now = readPolicy(f), same = (rules: Rule[]) => JSON.stringify(typed(rules)) === JSON.stringify(f.rules);
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(() => savePolicy(f, ws), () => { if ("policy" in now) setF({ ...f, rules: typed(now.policy.rules) }); setSaved(true); }); }}>
      <h2>Your Airbnb policy</h2>
      <p className="muted lead">Pick the same one you have on Airbnb. When a guest cancels there, the app works out about what you&apos;ll be paid. Changing it here doesn&apos;t change it on Airbnb.</p>
      <div className="card su-g2">
        <label className="su-f">Less than 28 nights<select value={f.airbnb} onChange={(e) => set({ airbnb: e.target.value })}><option value="">Not set</option>{AIRBNB_SHORT.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</select></label>
        <label className="su-f">28 nights or more<select value={f.airbnbLong} onChange={(e) => set({ airbnbLong: e.target.value })}><option value="">Not set</option>{AIRBNB_LONG.map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}</select></label>
      </div>
      <section>
      <h2>Your direct bookings</h2>
      <p className="muted lead">These rules are yours to set. Start from one that&apos;s close to Airbnb&apos;s, then change anything you like.</p>
      <div className="bfilters">{PRESETS.map((p) => <button key={p.name} type="button" aria-pressed={same(p.rules)} className={same(p.rules) ? "on" : ""} onClick={() => set({ rules: typed(p.rules) })}>{p.name}</button>)}</div>
      <div className="card">
        {f.rules.map((r, i) => (
          <div className="cx-r" key={i}>
            <label className="su-f">Days before<input type="number" inputMode="numeric" min="0" max="365" required value={r.days} onChange={(e) => rule(i, { days: e.target.value })} /></label>
            <label className="su-f">Refund (%)<input type="number" inputMode="numeric" min="0" max="100" required value={r.refund} onChange={(e) => rule(i, { refund: e.target.value })} /></label>
            {f.rules.length > 1 && <button type="button" className="ghost small" aria-label={`Remove rule ${i + 1}`} onClick={() => set({ rules: f.rules.filter((_, n) => n !== i) })}>Remove</button>}
          </div>
        ))}
        {f.rules.length < MOST_RULES && <button type="button" className="ghost small" onClick={() => set({ rules: [...f.rules, { days: "", refund: "" }] })}>+ Add a rule</button>}
        <label className="rv-m cx-c"><input type="checkbox" checked={f.cleanBack} onChange={() => set({ cleanBack: !f.cleanBack })} /> Always give the cleaning fee back</label>
        <label className="su-f">Anything else guests should know<small>For example, changing dates instead of cancelling</small><textarea rows={3} maxLength={1000} value={f.note} onChange={(e) => set({ note: e.target.value })} /></label>
      </div>
      </section>
      <section>
      <h2>What direct guests will read</h2>
      <div className="card">
        {"error" in now ? <p className="muted">Finish your rules to see it here.</p> : <>
          <ul className="cx-l">{policyLines(now.policy).map((l) => <li key={l}>{l}</li>)}</ul>
          {now.policy.note && <p style={{ whiteSpace: "pre-line" }}>{now.policy.note}</p>}
          <CopyButton text={policyText(now.policy)} label="Copy to send to a guest" />
        </>}
      </div>
      </section>
      {au && <p className="muted">Guests also have rights under Australian Consumer Law, and a policy can&apos;t take those away.</p>}
      {problem}
      <button type="submit" className="go" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      {saved && <p role="status" className="ok">Saved.</p>}
    </form>
  );
}
