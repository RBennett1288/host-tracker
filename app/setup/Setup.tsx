"use client";

import { ask } from "@/app/ask";
import { useEffect, useRef, useState, useTransition } from "react";
import { DAYS } from "@/lib/bins";
import {
  blankCleaner, blankProperty, PLATFORMS, realCleaners, sampleDraft, stepProblem,
  type CleanerDraft, type PropertyDraft, type SetupDraft,
} from "@/lib/setup";
import { saveSetup } from "./actions";
import { CleaningFields, HomeBins, HomeCalendars, HomeDetails, HomeLinks, LaundryFields, MortgageFields } from "./Fields";

const STEPS = ["Properties", "Bins", "Cleaners", "Laundry", "Bookings", "Finish"];
const DRAFT_KEY = "ht-setup-draft-v2";

type Props = { initial: SetupDraft; workspaceId: string; today: string; symbol: string };

export default function Setup({ initial, workspaceId, today, symbol }: Props) {
  const [d, setD] = useState(initial);
  const [step, setStep] = useState(0);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [saving, startSave] = useTransition();
  const [ready, setReady] = useState(false);
  const errorBox = useRef<HTMLParagraphElement>(null);

  // First-run answers are kept on this phone until setup is finished, so a
  // phone call or closed tab doesn't lose them.
  useEffect(() => {
    try {
      const kept = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null");
      if (kept?.workspaceId !== workspaceId) localStorage.removeItem(DRAFT_KEY);
      else {
        setD(kept.draft);
        setStep(kept.step);
      }
    } catch {}
    setReady(true);
  }, [workspaceId]);
  useEffect(() => {
    if (!ready) return;
    try {
      // While saving, the draft is dropped; if the save fails this puts it back.
      if (saving) localStorage.removeItem(DRAFT_KEY);
      else localStorage.setItem(DRAFT_KEY, JSON.stringify({ workspaceId, draft: d, step }));
    } catch {}
  }, [d, step, ready, saving, workspaceId]);
  useEffect(() => {
    if (error) errorBox.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [error]);

  const patch = (x: Partial<SetupDraft>) => { setError(""); setD((o) => ({ ...o, ...x })); };
  const setProp = (id: string, x: Partial<PropertyDraft>) => {
    setError("");
    setD((o) => ({ ...o, props: o.props.map((p) => (p.id === id ? { ...p, ...x } : p)) }));
  };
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
      const r = await saveSetup(d, workspaceId);
      if (r?.error) {
        if (r.step !== undefined) go(r.step);
        setError(r.error);
      }
    });
  }

  async function removeProperty(p: PropertyDraft) {
    if (p.name.trim() && !(await ask(`Remove ${p.name.trim()} and everything saved for it, including its bookings and money? This can't be undone.`))) return;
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

  return (
    <main className="wrap setup">
      <div className="su-head">
        <span className="lg-logo">H</span>
        <div>
          <b>Welcome to Host Tracker</b>
          <small>Set up once. You can change anything later in Settings.</small>
        </div>
      </div>
      <div className="su-steps" aria-label={`Step ${step + 1} of 6`}>
        {STEPS.map((s, i) => (
          <span key={s} className={i === step ? "on" : i < step ? "done" : ""}>{i < step ? "✓" : i + 1}</span>
        ))}
      </div>
      <h2 className="su-h">{STEPS[step]}</h2>

      {step === 0 && (
        <>
            <button type="button" className="su-sample" onClick={async () => {
              if (!d.props.some((p) => p.name.trim()) || await ask("Replace what you've typed with sample details?"))
                patch(sampleDraft(newId, today));
            }}>Fill with sample details</button>
          <p className="muted su-p">Not in Australia? <a href="/settings/you">Set your country and currency first</a>.</p>
          {d.props.map((p, i) => (
            <div className="su-card" key={p.id}>
              <h3>
                Property {i + 1}
                {d.props.length > 1 && <button type="button" className="su-x" onClick={() => removeProperty(p)}>Remove</button>}
              </h3>
              <HomeDetails p={p} set={(x) => setProp(p.id, x)} symbol={symbol} onPhoto={(busy, problem) => { setUploading(busy); setError(problem); }} />
              <p className="su-l">Listing links</p>
              <HomeLinks p={p} set={(x) => setProp(p.id, x)} />
            </div>
          ))}
          <button type="button" className="su-add" style={{ marginBottom: 12 }}
            onClick={() => patch({ props: [...d.props, blankProperty(newId())] })}>+ Add another property</button>
        </>
      )}

      {step === 1 && d.props.map((p) => (
        <div className="su-card" key={p.id}>
          <h3>{p.name}</h3>
          <HomeBins p={p} set={(x) => setProp(p.id, x)} today={today} />
        </div>
      ))}

      {step === 2 && (
        <div className="su-card">
          <h3>Who cleans your properties?</h3>
          <p className="muted su-p">You can email each cleaner an invite from the Cleaning page once you finish. They only see their cleaning jobs, never bookings or money.</p>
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
          <CleaningFields d={d} set={patch} symbol={symbol} />
        </div>
      )}

      {step === 3 && (
        <div className="su-card">
          <h3>Do you use a laundry service?</h3>
          <LaundryFields d={d} set={patch} symbol={symbol} />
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
                <HomeCalendars p={p} set={(x) => setProp(p.id, x)} />
              </div>
            ))}
          </div>
          <div className="su-card">
            <h3>Mortgage or rent (optional)</h3>
            {d.props.map((p) => (
              <div key={p.id}>
                {d.props.length > 1 && <p className="su-l">{p.name}</p>}
                <MortgageFields p={p} set={(x) => setProp(p.id, x)} symbol={symbol} />
              </div>
            ))}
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
                <b>{p.name}</b>{p.town && ` · ${p.town}`} · {p.cleanHrs}h clean{p.cleanFee && ` · ${symbol}${p.cleanFee} fee`} · bins {DAYS[p.bins.day]}{p.photoPath && " · photo added"}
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
        <button type="button" disabled={saving || uploading} onClick={next}>
          {saving ? "Saving…" : step < 5 ? "Next" : "Finish setup"}
        </button>
      </div>
      {step < 5 && <p className="su-saved">Your answers are kept on this phone until you finish.</p>}
    </main>
  );
}

const newId = () => crypto.randomUUID();
const icalCount = (d: SetupDraft) => d.props.reduce((n, p) => n + PLATFORMS.filter((pl) => p.ical[pl.key].trim()).length, 0);
