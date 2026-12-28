"use client";

import { useState } from "react";
import BinIcon from "../BinIcon";
import { BIN_KINDS, BINS, DAYS, nextBinNight, type BinKind } from "@/lib/bins";
import { niceDate } from "@/lib/dates";
import { PLATFORMS, type PropertyDraft, type SetupDraft } from "@/lib/setup";
import { shrink } from "@/lib/shrink";
import { uploadPhoto } from "./actions";

// The full questions, used by the pages in Settings. A first visit asks shorter ones (First.tsx).

export const HOURS = ["1", "1.5", "2", "2.5", "3", "3.5", "4", "4.5", "5", "6", "7", "8"];
const WARN_DAYS = ["3", "5", "7", "10", "14", "21", "30"];

const text = (value: string, onChange: (v: string) => void, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
  <input {...extra} value={value} onChange={(e) => onChange(e.target.value)} />
);
const money = { type: "number", min: 0, step: "any", inputMode: "decimal" } as const;
const count = { type: "number", min: 0, inputMode: "numeric" } as const;
const link = { type: "text", inputMode: "url", autoCapitalize: "none", autoCorrect: "off", placeholder: "https://" } as const;
const photoUrl = (path: string) => `/photo?p=${encodeURIComponent(path)}`;

type HomeProps = { p: PropertyDraft; set: (x: Partial<PropertyDraft>) => void };
type HostProps = { d: Pick<SetupDraft, "selfClean" | "rate" | "deadline" | "laundry">; set: (x: Partial<SetupDraft>) => void; symbol: string };

/** Shrinks and uploads a home's photo as soon as it's picked. */
export function usePhoto(p: PropertyDraft, set: HomeProps["set"], onPhoto: (busy: boolean, error: string) => void) {
  const [uploading, setUploading] = useState(false);
  async function addPhoto(file: File | undefined) {
    if (!file) return;
    let error = "";
    setUploading(true);
    onPhoto(true, "");
    try {
      const form = new FormData();
      form.set("photo", await shrink(file), "photo.jpg");
      const r = await uploadPhoto(form);
      if ("error" in r) error = r.error;
      else set({ photoPath: r.path });
    } catch {
      error = "That photo couldn't be added. Try another one.";
    }
    setUploading(false);
    onPhoto(false, error);
  }
  const input = <input type="file" accept="image/*" disabled={uploading} onChange={(e) => { addPhoto(e.target.files?.[0]); e.target.value = ""; }} />;
  return { uploading, url: p.photoPath ? photoUrl(p.photoPath) : undefined, input };
}

export function HomeDetails({ p, set, symbol, onPhoto }: HomeProps & { symbol: string; onPhoto: (busy: boolean, error: string) => void }) {
  const { uploading, url, input } = usePhoto(p, set, onPhoto);
  return (
    <>
              <label className="su-f">What do you call this property?
                {text(p.name, (v) => set({ name: v }), { placeholder: "e.g. Beach House, The Cottage" })}
              </label>
              <div className="su-g2">
                <label className="su-f">Town{text(p.town, (v) => set({ town: v }), { placeholder: "e.g. Byron Bay" })}</label>
                <label className="su-f">Bedrooms{text(p.beds, (v) => set({ beds: v }), count)}</label>
                <label className="su-f">Sleeps{text(p.sleeps, (v) => set({ sleeps: v }), count)}</label>
                <label className="su-f">Pets allowed?
                  <select value={p.pets ? "yes" : "no"} onChange={(e) => set({ pets: e.target.value === "yes" })}>
                    <option value="no">No</option>
                    <option value="yes">Yes</option>
                  </select>
                </label>
                <label className="su-f">Check-in time{text(p.checkin, (v) => set({ checkin: v }), { placeholder: "e.g. 3pm" })}</label>
                <label className="su-f">Check-out time{text(p.checkout, (v) => set({ checkout: v }), { placeholder: "e.g. 10am" })}</label>
                <label className="su-f">A standard clean takes
                  <select value={p.cleanHrs} onChange={(e) => set({ cleanHrs: e.target.value })}>
                    {HOURS.map((h) => <option key={h} value={h}>{h} {h === "1" ? "hour" : "hours"}</option>)}
                  </select>
                </label>
                <label className="su-f">Cleaning fee guests pay ({symbol})
                  {text(p.cleanFee, (v) => set({ cleanFee: v }), { ...money, placeholder: "e.g. 150" })}
                </label>
              </div>
              <label className="su-f">Photo for the header
                <span className="su-photo" style={{ position: "relative", backgroundImage: url && `url(${url})` }}>
                  <span className={p.photoPath ? "su-tag" : ""}>{uploading ? "Adding photo…" : p.photoPath ? "Change photo" : "Tap to add a photo"}</span>
                  {input}
                </span>
              </label>
              <label className="su-f">How do guests and cleaners get in? <small>Only shown to the cleaner on the day of their clean</small>
                {text(p.entry, (v) => set({ entry: v }), { placeholder: "e.g. Lockbox by the side gate, code 1234", autoComplete: "off" })}
              </label>
    </>
  );
}

export function HomeLinks({ p, set }: HomeProps) {
  return (
              <div className="su-g2">
                {([...PLATFORMS, { key: "other", label: "Other" }] as const).map((pl) => (
                  <label className="su-f" key={pl.key}>{pl.label}
                    {text(p.links[pl.key], (v) => set({ links: { ...p.links, [pl.key]: v } }), link)}
                  </label>
                ))}
              </div>
  );
}

export function HomeCalendars({ p, set }: HomeProps) {
  return (
    <>
                {PLATFORMS.map((pl) => (
                  <label className="su-f" key={pl.key}>{pl.label} calendar link
                    {text(p.ical[pl.key], (v) => set({ ical: { ...p.ical, [pl.key]: v } }), link)}
                  </label>
                ))}
    </>
  );
}

export function HomeBins({ p, set, today }: HomeProps & { today: string }) {
  const setBins = (x: Partial<PropertyDraft["bins"]>) => set({ bins: { ...p.bins, ...x } });
        const b = p.bins;
        const toggle = (list: "weekly" | "alt", k: BinKind) => {
          const on = b[list].includes(k);
          const other = list === "weekly" ? "alt" : "weekly";
          const changed = {
            ...b,
            [list]: on ? b[list].filter((x) => x !== k) : [...b[list], k],
            [other]: b[other].filter((x) => x !== k), // a bin is weekly or fortnightly, not both
          };
          if (!changed.alt.includes(changed.altFirst as BinKind)) changed.altFirst = changed.alt[0] ?? "";
          setBins(changed);
        };
        const ticks = (list: "weekly" | "alt") => (
          <div className="su-cks">
            {BIN_KINDS.map((k) => (
              <label className="su-ck" key={k}>
                <input type="checkbox" checked={b[list].includes(k)} onChange={() => toggle(list, k)}
                  disabled={list === "alt" && b.alt.length === 2 && !b.alt.includes(k)} />
                <BinIcon kind={k} /> {BINS[k].label}
              </label>
            ))}
          </div>
        );
        const night = nextBinNight(b, today);
        return (
          <>
            <div className="su-g2">
              <label className="su-f">Council{text(b.council, (v) => setBins({ council: v }), { placeholder: "e.g. Byron Shire Council" })}</label>
              <label className="su-f">Collection day
                <select value={b.day} onChange={(e) => setBins({ day: +e.target.value })}>
                  {DAYS.map((x, i) => <option key={x} value={i}>{x}</option>)}
                </select>
              </label>
            </div>
            <p className="su-l">Goes out every week</p>
            {ticks("weekly")}
            <p className="su-l">Every second week, swapping</p>
            {ticks("alt")}
            {b.alt.length > 0 && (
              <div className="su-g2">
                <label className="su-f">Which one goes out…
                  <select value={b.altFirst} onChange={(e) => setBins({ altFirst: e.target.value as BinKind })}>
                    {b.alt.map((k) => <option key={k} value={k}>{BINS[k].label}</option>)}
                  </select>
                </label>
                <label className="su-f">…in the week of{text(b.altDate, (v) => setBins({ altDate: v }), { type: "date" })}</label>
              </div>
            )}
            <label className="su-f">Council bin calendar link <small>Paste the link from your council&apos;s website</small>
              {text(b.calLink, (v) => setBins({ calLink: v }), link)}
            </label>
            {night && (!b.alt.length || b.altDate) && (
              <div className="su-prev">
                {night.bins.map((k) => <BinIcon key={k} kind={k} />)}
                <span>
                  Next bin night: <b>{night.night === today ? "tonight" : niceDate(night.night)}</b> · {night.bins.map((k) => BINS[k].label.toLowerCase().replace("fogo", "FOGO")).join(" + ")}
                </span>
              </div>
            )}
          </>
        );
}

export function CleaningFields({ d, set, symbol }: HostProps) {
  return (
    <>
          <label className="su-ck" style={{ margin: "12px 0" }}>
            <input type="checkbox" checked={d.selfClean} onChange={(e) => set({ selfClean: e.target.checked })} /> I do some cleans myself too
          </label>
          <div className="su-g2">
            <label className="su-f">Cleaner pay ({symbol} per hour){text(d.rate, (v) => set({ rate: v }), { ...money, placeholder: "e.g. 45" })}</label>
            <label className="su-f">Warn me if no cleaner is booked
              <select value={d.deadline} onChange={(e) => set({ deadline: e.target.value })}>
                {WARN_DAYS.map((x) => <option key={x} value={x}>{x} days before</option>)}
              </select>
            </label>
          </div>
          <p className="muted su-p">You&apos;ll get a warning on the home screen when a clean is that close and nobody has it yet, plus a heads-up if a same-day changeover is shorter than your standard clean.</p>
    </>
  );
}

export function LaundryFields({ d, set, symbol }: HostProps) {
  return (
    <>
          <div className="su-seg">
            <button type="button" aria-pressed={d.laundry.use} className={d.laundry.use ? "on" : ""} onClick={() => set({ laundry: { ...d.laundry, use: true } })}>Yes</button>
            <button type="button" aria-pressed={!d.laundry.use} className={d.laundry.use ? "" : "on"} onClick={() => set({ laundry: { ...d.laundry, use: false } })}>No, we wash ourselves</button>
          </div>
          {d.laundry.use ? (
            <>
              <label className="su-f">Laundry name{text(d.laundry.name, (v) => set({ laundry: { ...d.laundry, name: v } }), { placeholder: "e.g. Byron Linen Co." })}</label>
              <div className="su-g2">
                <label className="su-f">Phone or email{text(d.laundry.contact, (v) => set({ laundry: { ...d.laundry, contact: v } }))}</label>
                <label className="su-f">Cost per bag ({symbol}){text(d.laundry.cost, (v) => set({ laundry: { ...d.laundry, cost: v } }), money)}</label>
              </div>
              <p className="muted su-p">You&apos;ll get a laundry tracker: bags sent, when they&apos;re due back, and what it&apos;s costing.</p>
            </>
          ) : (
            <p className="muted su-p">No problem. The laundry tracker stays hidden.</p>
          )}
    </>
  );
}

export function MortgageFields({ p, set, symbol }: { p: Pick<PropertyDraft, "mortgage" | "mortgageDay">; set: (x: { mortgage?: string; mortgageDay?: string }) => void; symbol: string }) {
  return (
    <div className="su-g2">
      <label className="su-f">Each month ({symbol}){text(p.mortgage, (v) => set({ mortgage: v }), { ...money, placeholder: "e.g. 2400" })}</label>
      <label className="su-f">Due day of the month{text(p.mortgageDay, (v) => set({ mortgageDay: v }), { ...count, min: 1, max: 31, placeholder: "e.g. 11" })}</label>
    </div>
  );
}
