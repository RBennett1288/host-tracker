"use client";

import { useState } from "react";
import { saveSettings } from "@/app/actions";
import { useSave } from "@/app/useSave";
import { COUNTRIES, CURRENCIES, moneyFormat, zoneName, type SettingsForm } from "@/lib/region";

export default function Form({ initial, owner, ws }: { initial: SettingsForm; owner: boolean; ws: string }) {
  const [f, setF] = useState(initial);
  const [saved, setSaved] = useState(false);
  const { busy, run, problem } = useSave();
  const set = (part: Partial<SettingsForm>) => { setSaved(false); setF({ ...f, ...part }); };
  const country = COUNTRIES.find((c) => c.code === f.country)!;
  return (
    <form onSubmit={(e) => { e.preventDefault(); run(() => saveSettings(f, ws), () => setSaved(true)); }}>
      <h2>{owner ? "About you" : "About the host"}</h2>
      <div className="card">
        <label className="su-f">{owner ? "Your name" : "Host's name"}<small>{owner ? "Used to greet you, and what your cleaners see" : "What cleaners see on their jobs and emails"}</small>
          <input maxLength={80} autoComplete={owner ? "given-name" : "off"} value={f.name} onChange={(e) => set({ name: e.target.value })} />
        </label>
      </div>
      <section>
        <h2>Country and money</h2>
        <div className="card">
          <label className="su-f">Country
            <select value={f.country} onChange={(e) => { const c = COUNTRIES.find((x) => x.code === e.target.value)!; set({ country: c.code, currency: c.currency, zone: c.zones[0], taxName: c.tax, taxRate: "" }); }}>
              {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </label>
          <div className="su-g2">
            <label className="su-f">Currency
              <select value={f.currency} onChange={(e) => set({ currency: e.target.value })}>{CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}</select>
            </label>
            <label className="su-f">Time zone
              <select value={f.zone} onChange={(e) => set({ zone: e.target.value })}>{country.zones.map((z) => <option key={z} value={z}>{zoneName(z)}</option>)}</select>
            </label>
          </div>
          <p className="muted">Amounts will look like {moneyFormat({ country: f.country, currency: f.currency }).dollars(1250)}. Changing the currency doesn&apos;t convert amounts you&apos;ve already saved.</p>
        </div>
      </section>
      <section>
        <h2>Tax</h2>
        <div className="card">
          <div className="su-g2">
            <label className="su-f">What it&apos;s called<input maxLength={20} value={f.taxName} onChange={(e) => set({ taxName: e.target.value })} /></label>
            <label className="su-f">Your rate (%)<input inputMode="decimal" placeholder="Blank if you don't charge it" value={f.taxRate} onChange={(e) => set({ taxRate: e.target.value })} /></label>
          </div>
          <p className="muted">With a rate here, each cost you add gets a tick box for tax, and your Money page adds it up. Your accountant can tell you if you can claim it.</p>
        </div>
      </section>
      <button type="submit" className="go" disabled={busy}>{busy ? "Saving…" : "Save settings"}</button>
      {saved && <p role="status" className="ok">Saved.</p>}
      {problem}
    </form>
  );
}
