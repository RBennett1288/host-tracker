"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import BinIcon from "../BinIcon";
import { BIN_KINDS, BINS, DAYS, nextBinNight, type BinKind } from "@/lib/bins";
import { niceDate } from "@/lib/dates";
import {
  blankCleaner, blankProperty, PLATFORMS, realCleaners, sampleDraft, stepProblem,
  type CleanerDraft, type PropertyDraft, type SetupDraft,
} from "@/lib/setup";
import { saveSetup, uploadPhoto } from "./actions";

const STEPS = ["Properties", "Bins", "Cleaners", "Laundry", "Bookings", "Finish"];
const HOURS = ["1", "1.5", "2", "2.5", "3", "3.5", "4", "4.5", "5", "6", "7", "8"];
const WARN_DAYS = ["3", "5", "7", "10", "14", "21", "30"];
const DRAFT_KEY = "ht-setup-draft-v1";

type Props = { initial: SetupDraft; done: boolean; workspaceId: string; today: string };

export default function Setup({ initial, done, workspaceId, today }: Props) {
  const [d, setD] = useState(initial);
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState<string | null>(null);
  const [saving, startSave] = useTransition();
  const [ready, setReady] = useState(false);
  const errorBox = useRef<HTMLParagraphElement>(null);

  // First-run answers are kept on this phone until setup is finished, so a
  // phone call or closed tab doesn't lose them.
  useEffect(() => {
    try {
      const kept = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null");
      if (done || kept?.workspaceId !== workspaceId) localStorage.removeItem(DRAFT_KEY);
      else {
        setD(kept.draft);
        setStep(kept.step);
      }
    } catch {}
    setReady(true);
  }, [done, workspaceId]);
  useEffect(() => {
    if (!ready || done) return;
    try {
      // While saving, the draft is dropped; if the save fails this puts it back.
      if (saving) localStorage.removeItem(DRAFT_KEY);
      else localStorage.setItem(DRAFT_KEY, JSON.stringify({ workspaceId, draft: d, step }));
    } catch {}
  }, [d, step, ready, done, saving, workspaceId]);
  useEffect(() => {
    if (error) errorBox.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [error]);

  const patch = (x: Partial<SetupDraft>) => { setError(""); setD((o) => ({ ...o, ...x })); };
  const setProp = (id: string, x: Partial<PropertyDraft>) => {
    setError("");
    setD((o) => ({ ...o, props: o.props.map((p) => (p.id === id ? { ...p, ...x } : p)) }));
  };
  const setBins = (p: PropertyDraft, x: Partial<PropertyDraft["bins"]>) => setProp(p.id, { bins: { ...p.bins, ...x } });
  const setCleaner = (id: string, x: Partial<CleanerDraft>) => {
    setError("");
    setD((o) => ({ ...o, cleaners: o.cleaners.map((c) => (c.id === id ? { ...c, ...x } : c)) }));
  };
  const go = (n: number) => { setError(""); setStep(n); window.scrollTo(0, 0); };

  function next() {
    const problem = stepProblem(d, step);
    if (problem) return setError(problem);
    if (step < 5) return go(step + 1);
    startSave(async () => {
      const r = await saveSetup(d);
      if (r?.error) {
        if (r.step !== undefined) go(r.step);
        setError(r.error);
      }
    });
  }

  async function addPhoto(id: string, file: File | undefined) {
    if (!file) return;
    setError("");
    setUploading(id);
    try {
      const form = new FormData();
      form.set("photo", await shrink(file), "photo.jpg");
      const r = await uploadPhoto(form);
      if ("error" in r) setError(r.error);
      else setProp(id, { photoPath: r.path });
    } catch {
      setError("That photo couldn't be added. Try another one.");
    }
    setUploading(null);
  }

  function removeProperty(p: PropertyDraft) {
    if (p.name.trim() && !confirm(`Remove ${p.name.trim()} and everything saved for it, including its bookings and money? This can't be undone.`)) return;
    setError("");
    setD((o) => ({
      ...o,
      props: o.props.filter((x) => x.id !== p.id),
      cleaners: o.cleaners.map((c) => ({ ...c, props: c.props && c.props.filter((x) => x !== p.id) })),
    }));
  }

  const cleaners = realCleaners(d);
  const text = (value: string, onChange: (v: string) => void, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input {...extra} value={value} onChange={(e) => onChange(e.target.value)} />
  );
  const money = { type: "number", min: 0, step: "any", inputMode: "decimal" } as const;
  const count = { type: "number", min: 0, inputMode: "numeric" } as const;
  const link = { type: "text", inputMode: "url", autoCapitalize: "none", autoCorrect: "off", placeholder: "https://" } as const;

  return (
    <div>
      <div className="su-head">
        <span className="lg-logo">H</span>
        <div>
          <b>{done ? "Your setup" : "Welcome to Host Tracker"}</b>
          <small>{done ? "Change anything, then save on the last page" : "Set up once, then it runs itself"}</small>
        </div>
        {done && <a href="/" className="lg-out" style={{ textDecoration: "none" }}>Close</a>}
      </div>
      <div className="su-steps" aria-label={`Step ${step + 1} of 6`}>
        {STEPS.map((s, i) => (
          <span key={s} className={i === step ? "on" : i < step ? "done" : ""}>{i < step ? "✓" : i + 1}</span>
        ))}
      </div>
      <h2 className="su-h">{STEPS[step]}</h2>

      {step === 0 && (
        <>
          {!done && (
            <button type="button" className="su-sample" onClick={() => {
              if (!d.props.some((p) => p.name.trim()) || confirm("Replace what you've typed with sample details?"))
                patch(sampleDraft(newId, today));
            }}>Fill with sample details</button>
          )}
          {d.props.map((p, i) => (
            <div className="su-card" key={p.id}>
              <h3>
                Property {i + 1}
                {d.props.length > 1 && <button type="button" className="su-x" onClick={() => removeProperty(p)}>Remove</button>}
              </h3>
              <label className="su-f">What do you call this property?
                {text(p.name, (v) => setProp(p.id, { name: v }), { placeholder: "e.g. Beach House, The Cottage" })}
              </label>
              <div className="su-g2">
                <label className="su-f">Town{text(p.town, (v) => setProp(p.id, { town: v }), { placeholder: "e.g. Byron Bay" })}</label>
                <label className="su-f">Bedrooms{text(p.beds, (v) => setProp(p.id, { beds: v }), count)}</label>
                <label className="su-f">Sleeps{text(p.sleeps, (v) => setProp(p.id, { sleeps: v }), count)}</label>
                <label className="su-f">Pets allowed?
                  <select value={p.pets ? "yes" : "no"} onChange={(e) => setProp(p.id, { pets: e.target.value === "yes" })}>
                    <option value="no">No</option>
                    <option value="yes">Yes</option>
                  </select>
                </label>
                <label className="su-f">Check-in time{text(p.checkin, (v) => setProp(p.id, { checkin: v }), { placeholder: "e.g. 3pm" })}</label>
                <label className="su-f">Check-out time{text(p.checkout, (v) => setProp(p.id, { checkout: v }), { placeholder: "e.g. 10am" })}</label>
                <label className="su-f">A standard clean takes
                  <select value={p.cleanHrs} onChange={(e) => setProp(p.id, { cleanHrs: e.target.value })}>
                    {HOURS.map((h) => <option key={h} value={h}>{h} {h === "1" ? "hour" : "hours"}</option>)}
                  </select>
                </label>
                <label className="su-f">Cleaning fee guests pay ($)
                  {text(p.cleanFee, (v) => setProp(p.id, { cleanFee: v }), { ...money, placeholder: "e.g. 150" })}
                </label>
              </div>
              <label className="su-f">Photo for the header
                <span className="su-photo" style={{ position: "relative", backgroundImage: p.photoPath ? `url(${photoUrl(p.photoPath)})` : undefined }}>
                  <span className={p.photoPath ? "su-tag" : ""}>{uploading === p.id ? "Adding photo…" : p.photoPath ? "Change photo" : "Tap to add a photo"}</span>
                  <input type="file" accept="image/*" disabled={!!uploading}
                    onChange={(e) => { addPhoto(p.id, e.target.files?.[0]); e.target.value = ""; }} />
                </span>
              </label>
              <label className="su-f">How do guests and cleaners get in? <small>Only shown to the cleaner on the day of their clean</small>
                {text(p.entry, (v) => setProp(p.id, { entry: v }), { placeholder: "e.g. Lockbox by the side gate, code 1234", autoComplete: "off" })}
              </label>
              <p className="su-l">Listing links</p>
              <div className="su-g2">
                {([...PLATFORMS, { key: "other", label: "Other" }] as const).map((pl) => (
                  <label className="su-f" key={pl.key}>{pl.label}
                    {text(p.links[pl.key], (v) => setProp(p.id, { links: { ...p.links, [pl.key]: v } }), link)}
                  </label>
                ))}
              </div>
            </div>
          ))}
          <button type="button" className="su-add" style={{ marginBottom: 12 }}
            onClick={() => patch({ props: [...d.props, blankProperty(newId())] })}>+ Add another property</button>
        </>
      )}

      {step === 1 && d.props.map((p) => {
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
          setBins(p, changed);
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
          <div className="su-card" key={p.id}>
            <h3>{p.name}</h3>
            <div className="su-g2">
              <label className="su-f">Council{text(b.council, (v) => setBins(p, { council: v }), { placeholder: "e.g. Byron Shire Council" })}</label>
              <label className="su-f">Collection day
                <select value={b.day} onChange={(e) => setBins(p, { day: +e.target.value })}>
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
                  <select value={b.altFirst} onChange={(e) => setBins(p, { altFirst: e.target.value as BinKind })}>
                    {b.alt.map((k) => <option key={k} value={k}>{BINS[k].label}</option>)}
                  </select>
                </label>
                <label className="su-f">…in the week of{text(b.altDate, (v) => setBins(p, { altDate: v }), { type: "date" })}</label>
              </div>
            )}
            <label className="su-f">Council bin calendar link <small>Paste the link from your council&apos;s website</small>
              {text(b.calLink, (v) => setBins(p, { calLink: v }), link)}
            </label>
            {night && (!b.alt.length || b.altDate) && (
              <div className="su-prev">
                {night.bins.map((k) => <BinIcon key={k} kind={k} />)}
                <span>
                  Next bin night: <b>{night.night === today ? "tonight" : niceDate(night.night)}</b> · {night.bins.map((k) => BINS[k].label.toLowerCase().replace("fogo", "FOGO")).join(" + ")}
                </span>
              </div>
            )}
          </div>
        );
      })}

      {step === 2 && (
        <div className="su-card">
          <h3>Who cleans your properties?</h3>
          <p className="muted su-p">You can email each cleaner an invite from the home page once you finish. They only see their cleaning jobs, never bookings or money.</p>
          {d.cleaners.map((c) => (
            <div key={c.id}>
              <div className="su-g2 su-row">
                <label className="su-f">Name{text(c.name, (v) => setCleaner(c.id, { name: v }), { placeholder: "e.g. Jess", autoComplete: "off" })}</label>
                <label className="su-f">Email{text(c.email, (v) => setCleaner(c.id, { email: v }), { type: "email", placeholder: "jess@email.com", autoCapitalize: "none", autoComplete: "off" })}</label>
              </div>
              {d.props.length > 1 && (
                <>
                  <p className="su-l" style={{ marginTop: 0 }}>{c.name.trim() || "This cleaner"} cleans:</p>
                  <div className="su-cks su-pp">
                    {d.props.map((p) => {
                      const all = d.props.map((x) => x.id);
                      const mine = c.props ?? all;
                      const on = mine.includes(p.id);
                      return (
                        <label className="su-ck" key={p.id}>
                          <input type="checkbox" checked={on}
                            onChange={() => setCleaner(c.id, { props: on ? mine.filter((x) => x !== p.id) : [...mine, p.id] })} /> {p.name}
                        </label>
                      );
                    })}
                  </div>
                </>
              )}
              <button type="button" className="su-x" style={{ padding: "4px 0 10px" }}
                onClick={() => patch({ cleaners: d.cleaners.filter((x) => x.id !== c.id) })}>Remove {c.name.trim() || "cleaner"}</button>
              <hr className="su-hr" />
            </div>
          ))}
          <button type="button" className="su-add" onClick={() => patch({ cleaners: [...d.cleaners, blankCleaner(newId())] })}>+ Add a cleaner</button>
          <label className="su-ck" style={{ margin: "12px 0" }}>
            <input type="checkbox" checked={d.selfClean} onChange={(e) => patch({ selfClean: e.target.checked })} /> I do some cleans myself too
          </label>
          <div className="su-g2">
            <label className="su-f">Cleaner pay ($ per hour){text(d.rate, (v) => patch({ rate: v }), { ...money, placeholder: "e.g. 45" })}</label>
            <label className="su-f">Warn me if no cleaner is booked
              <select value={d.deadline} onChange={(e) => patch({ deadline: e.target.value })}>
                {WARN_DAYS.map((x) => <option key={x} value={x}>{x} days before</option>)}
              </select>
            </label>
          </div>
          <p className="muted su-p">You&apos;ll get a warning on the home screen when a clean is that close and nobody has it yet, plus a heads-up if a same-day changeover is shorter than your standard clean.</p>
        </div>
      )}

      {step === 3 && (
        <div className="su-card">
          <h3>Do you use a laundry service?</h3>
          <div className="su-seg">
            <button type="button" aria-pressed={d.laundry.use} className={d.laundry.use ? "on" : ""} onClick={() => patch({ laundry: { ...d.laundry, use: true } })}>Yes</button>
            <button type="button" aria-pressed={!d.laundry.use} className={d.laundry.use ? "" : "on"} onClick={() => patch({ laundry: { ...d.laundry, use: false } })}>No, we wash ourselves</button>
          </div>
          {d.laundry.use ? (
            <>
              <label className="su-f">Laundry name{text(d.laundry.name, (v) => patch({ laundry: { ...d.laundry, name: v } }), { placeholder: "e.g. Byron Linen Co." })}</label>
              <div className="su-g2">
                <label className="su-f">Phone or email{text(d.laundry.contact, (v) => patch({ laundry: { ...d.laundry, contact: v } }))}</label>
                <label className="su-f">Cost per bag ($){text(d.laundry.cost, (v) => patch({ laundry: { ...d.laundry, cost: v } }), money)}</label>
              </div>
              <p className="muted su-p">You&apos;ll get a laundry tracker: bags sent, when they&apos;re due back, and what it&apos;s costing.</p>
            </>
          ) : (
            <p className="muted su-p">No problem. The laundry tracker stays hidden.</p>
          )}
        </div>
      )}

      {step === 4 && (
        <>
          <div className="su-card">
            <h3>Bring bookings in automatically</h3>
            <p className="muted su-p">Paste the calendar (iCal) link from each site. Look for &ldquo;Export calendar&rdquo; in your listing&apos;s calendar settings. You can skip this and add them later.</p>
            {d.props.map((p) => (
              <div key={p.id}>
                <p className="su-l">{p.name}</p>
                {PLATFORMS.map((pl) => (
                  <label className="su-f" key={pl.key}>{pl.label} calendar link
                    {text(p.ical[pl.key], (v) => setProp(p.id, { ical: { ...p.ical, [pl.key]: v } }), link)}
                  </label>
                ))}
              </div>
            ))}
          </div>
          <div className="su-card">
            <h3>Money (optional)</h3>
            <div className="su-g2">
              <label className="su-f">Mortgage or rent ($){text(d.money.mortgage, (v) => patch({ money: { ...d.money, mortgage: v } }), money)}</label>
              <label className="su-f">Due day of the month{text(d.money.due, (v) => patch({ money: { ...d.money, due: v } }), { ...count, min: 1, max: 31 })}</label>
            </div>
          </div>
        </>
      )}

      {step === 5 && (
        <div className="su-card">
          <h3>Ready to go</h3>
          <div className="su-sum">
            <div><b>{d.props.length}</b><span>propert{d.props.length === 1 ? "y" : "ies"}</span></div>
            <div><b>{cleaners.length}</b><span>cleaner{cleaners.length === 1 ? "" : "s"}</span></div>
            <div><b>{d.laundry.use ? "Yes" : "No"}</b><span>laundry</span></div>
          </div>
          <ul className="su-list">
            {d.props.map((p) => (
              <li key={p.id}>
                <b>{p.name}</b>{p.town && ` · ${p.town}`} · {p.cleanHrs}h clean{p.cleanFee && ` · $${p.cleanFee} fee`} · bins {DAYS[p.bins.day]}{p.photoPath && " · photo added"}
              </li>
            ))}
            {cleaners.map((c) => (
              <li key={c.id}>
                <b>{c.name}</b> cleans {d.props.filter((p) => !c.props || c.props.includes(p.id)).map((p) => p.name).join(", ") || "no properties yet"}
              </li>
            ))}
            <li>Warn me when a clean has no cleaner {d.deadline} days out</li>
            <li>{icalCount(d) ? `${icalCount(d)} booking calendar${icalCount(d) === 1 ? "" : "s"} saved` : "No booking calendars yet. You can add bookings by hand."}</li>
          </ul>
        </div>
      )}

      {error && <p className="su-err" role="alert" ref={errorBox}>{error}</p>}
      <div className="su-nav">
        {step > 0 && <button type="button" className="ghost" disabled={saving} onClick={() => go(step - 1)}>Back</button>}
        <button type="button" disabled={saving || !!uploading} onClick={next}>
          {saving ? "Saving…" : step < 5 ? "Next" : done ? "Save changes" : "Finish setup"}
        </button>
      </div>
      {!done && step < 5 && <p className="su-saved">Your answers are kept on this phone until you finish.</p>}
    </div>
  );
}

const newId = () => crypto.randomUUID();
const photoUrl = (path: string) => `/photo?p=${encodeURIComponent(path)}`;
const icalCount = (d: SetupDraft) => d.props.reduce((n, p) => n + PLATFORMS.filter((pl) => p.ical[pl.key].trim()).length, 0);

/** Shrinks a phone photo before upload. Redrawing it also strips the hidden location data. */
async function shrink(file: File): Promise<Blob> {
  const img = new Image();
  img.src = URL.createObjectURL(file);
  try {
    await img.decode();
    const scale = Math.min(1, 1400 / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("no image"))), "image/jpeg", 0.78));
  } finally {
    URL.revokeObjectURL(img.src);
  }
}
