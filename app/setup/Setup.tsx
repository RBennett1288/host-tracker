"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { saveSettings } from "@/app/actions";
import { ask } from "@/app/ask";
import deck from "@/app/pics/home.webp";
import { DAYS } from "@/lib/bins";
import { COUNTRIES, moneyFormat, zoneName, type SettingsForm } from "@/lib/region";
import { blankCleaner, firstProperty, looksLikeCalendar, PLATFORMS, realCleaners, sampleDraft, stepProblem, type CleanerDraft, type PropertyDraft, type SetupDraft } from "@/lib/setup";
import { plural } from "@/lib/stays";
import { saveSetup } from "./actions";
import { LaundryFields } from "./Fields";
import { Basics, Bins, Photo, Sites } from "./First";

const WELCOME = 0, PLACE = 1, BASICS = 2, SITES = 3, CLEANS = 4, BINS_ = 5, READY = 6;
const HEADS: Record<number, [string, string]> = {
  [PLACE]: ["What's your place called?", "A short name works best, as you'll see it all over the app."],
  [BASICS]: ["The basics", "We've filled in the usual times. Change any that are different."],
  [SITES]: ["Bring your bookings in", "Add each site you use, and new bookings will show up on their own."],
  [CLEANS]: ["Who does the cleaning?", "Cleaners only ever see their own jobs. Never your bookings or money."],
  [BINS_]: ["Never miss bin night", "Tap the one that matches, then the day. You and your cleaner will see what goes out next."],
  [READY]: ["You're ready to go", "Tap anything below to change it."],
};
// Which checks (stepProblem) belong to each screen, and the screen to go back to if saving finds a problem.
const CHECKS: Record<number, number[]> = { [BASICS]: [0], [SITES]: [4], [CLEANS]: [2, 3], [BINS_]: [1] };
const SCREEN_FOR = [BASICS, BINS_, CLEANS, CLEANS, SITES];
const DRAFT_KEY = "ht-setup-draft-v3";

type Who = "" | "me" | "cleaner" | "both";
type Props = { initial: SetupDraft; workspaceId: string; today: string; you: SettingsForm };

export default function Setup({ initial, workspaceId, today, you }: Props) {
  const [d, setD] = useState(initial);
  const [me, setMe] = useState(you);
  const [who, setWho] = useState<Who>("");
  const [step, setStep] = useState(WELCOME);
  const [error, setError] = useState("");
  const [uploading, setUploading] = useState(false);
  const [saving, startSave] = useTransition();
  const [ready, setReady] = useState(false);
  const errorBox = useRef<HTMLParagraphElement>(null), head = useRef<HTMLHeadingElement>(null);

  // First-run answers are kept on this phone until setup is finished, so a
  // phone call or closed tab doesn't lose them.
  useEffect(() => {
    try {
      const kept = JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null");
      if (kept?.workspaceId !== workspaceId) {
        localStorage.removeItem(DRAFT_KEY);
        // Start from where this phone is, unless they've already chosen.
        const zone = Intl.DateTimeFormat().resolvedOptions().timeZone, c = COUNTRIES.find((x) => x.zones.includes(zone));
        if (c && !you.name) setMe((o) => ({ ...o, country: c.code, currency: c.currency, zone, taxName: c.tax }));
      } else {
        setD(kept.draft);
        setWho(kept.who);
        setStep(kept.step);
        setMe(kept.me);
      }
    } catch {}
    setReady(true);
  }, [workspaceId, you.name]);
  useEffect(() => {
    if (!ready) return;
    try {
      // While the last page saves, the draft is dropped; if the save fails this puts it back.
      if (saving && step === READY) localStorage.removeItem(DRAFT_KEY);
      else localStorage.setItem(DRAFT_KEY, JSON.stringify({ workspaceId, draft: d, who, step, me }));
    } catch {}
  }, [d, who, step, me, ready, saving, workspaceId]);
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
  const go = (n: number) => { setError(""); setStep(n); window.scrollTo(0, 0); setTimeout(() => head.current?.focus({ preventScroll: true })); };

  const problemOn = (n: number) => {
    if (n === PLACE) {
      const i = d.props.findIndex((p) => !p.name.trim());
      return i < 0 ? null : i ? `Give home ${i + 1} a name, or remove it.` : "Type a name for your place first.";
    }
    return (CHECKS[n] ?? []).map((c) => stepProblem(d, c)).find(Boolean) ?? null;
  };

  function next() {
    const problem = problemOn(step);
    if (problem) return setError(problem);
    if (step !== WELCOME && step !== READY) return go(step + 1);
    startSave(async () => {
      try {
        if (step === WELCOME) {
          const r = await saveSettings(me, workspaceId);
          return r.error ? setError(r.error) : go(PLACE);
        }
        const r = await saveSetup(d, workspaceId);
        if (r?.error) {
          if (r.step !== undefined) go(SCREEN_FOR[r.step]);
          setError(r.error);
        }
      } catch (e) {
        // The move to the finished app travels as an error, so let that one through.
        if ((e as { digest?: string })?.digest?.startsWith("NEXT_REDIRECT")) throw e;
        setError("No connection. Check your internet and try again.");
      }
    });
  }

  async function removeProperty(p: PropertyDraft) {
    if (p.name.trim() && !(await ask(`Remove ${p.name.trim()}?`))) return;
    setError("");
    setD((o) => ({
      ...o,
      props: o.props.filter((x) => x.id !== p.id),
      cleaners: o.cleaners.map((c) => ({ ...c, props: c.props && c.props.filter((x) => x !== p.id) })),
    }));
  }

  function chooseWho(w: Who) {
    setWho(w);
    patch({ selfClean: w !== "cleaner", cleaners: w === "me" ? [] : d.cleaners.length ? d.cleaners : [blankCleaner(newId())] });
  }

  const cleaners = realCleaners(d), many = d.props.length > 1;
  const country = COUNTRIES.find((c) => c.code === me.country)!, { symbol } = moneyFormat(me);
  const calendars = PLATFORMS.filter((pl) => d.props.some((p) => p.ical[pl.key].trim())).map((pl) => pl.label);
  const linked = calendars.length > 0 && d.props.every((p) => PLATFORMS.every((pl) => !p.ical[pl.key].trim() || looksLikeCalendar(p.ical[pl.key])));
  const binned = d.props.filter((p) => p.bins.weekly.length + p.bins.alt.length);
  // Nothing filled in on an optional page: the same button says so.
  const skip = (step === SITES && !calendars.length) || (step === CLEANS && !who) || (step === BINS_ && !binned.length);
  const photo = d.props.find((p) => p.photoPath)?.photoPath;
  const perHome = (body: (p: PropertyDraft) => React.ReactNode) => d.props.map((p) => (
    <div className="su-card" key={p.id}>{many && <h3>{p.name}</h3>}{body(p)}</div>
  ));

  const summary: [number, string, string, boolean][] = [
    [PLACE, many ? plural(d.props.length, "home") : "Your place", d.props.map((p) => p.name).join(", "), true],
    [SITES, "Bookings", calendars.length ? linked ? `Coming in from ${calendars.join(", ")}` : `Check your ${calendars.join(", ")} link` : "Not connected yet. You can add them by hand.", linked],
    [CLEANS, "Cleaning", !who && !cleaners.length ? "Not set yet" : [...(d.selfClean ? ["You"] : []), ...cleaners.map((c) => c.name)].join(", ") || "No cleaner added yet", d.selfClean && !!who || cleaners.length > 0],
    [BINS_, "Bin night", binned.length ? many ? `Set for ${binned.map((p) => p.name).join(", ")}` : `Collected on ${DAYS[binned[0].bins.day]}s` : "Not set yet", binned.length > 0],
  ];

  return (
    <main className={`fs${step === WELCOME || step === READY ? " pic-on" : ""}`}>
      {(step === WELCOME || step === READY) && (
        <div className={`pic${step === WELCOME ? " tall" : ""}`} style={{ backgroundImage: `url(${step === READY && photo ? `/photo?p=${encodeURIComponent(photo)}` : deck.src})` }}>
          <div className="pic-t"><div>
            <h1 ref={head} tabIndex={-1}>{step === WELCOME ? "Welcome to Host Tracker" : HEADS[READY][0]}</h1>
            <p>{step === WELCOME ? "Bookings, cleans and costs, all in one place." : HEADS[READY][1]}</p>
          </div></div>
        </div>
      )}
      <div className="fs-in">
        {step > WELCOME && step < READY && (
          <>
            <div className="fs-bar" role="progressbar" aria-label="Setup" aria-valuemin={1} aria-valuemax={5} aria-valuenow={step} aria-valuetext={`Step ${step} of 5`}>
              {[1, 2, 3, 4, 5].map((n) => <i key={n} className={n <= step ? "on" : ""} />)}
            </div>
            <p className="fs-of">Step {step} of 5</p>
            <h1 ref={head} tabIndex={-1}>{HEADS[step][0]}</h1>
            <p className="fs-sub">{HEADS[step][1]}</p>
          </>
        )}

        {step === WELCOME && (
          <>
            <p className="fs-sub">Let&apos;s set up your place. It takes about three minutes, and you can skip anything you don&apos;t have handy.</p>
            <div className="su-card">
              <label className="su-f">What should we call you?
                <input value={me.name} maxLength={80} autoComplete="given-name" placeholder="Your first name" onChange={(e) => { setError(""); setMe({ ...me, name: e.target.value }); }} />
              </label>
              <div className={country.zones.length > 1 ? "su-g2" : ""}>
                <label className="su-f">Country
                  <select value={me.country} onChange={(e) => { const c = COUNTRIES.find((x) => x.code === e.target.value)!; setMe({ ...me, country: c.code, currency: c.currency, zone: c.zones[0], taxName: c.tax }); }}>
                    {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
                  </select>
                </label>
                {country.zones.length > 1 && (
                  <label className="su-f">Time zone
                    <select value={me.zone} onChange={(e) => setMe({ ...me, zone: e.target.value })}>{country.zones.map((z) => <option key={z} value={z}>{zoneName(z)}</option>)}</select>
                  </label>
                )}
              </div>
            </div>
          </>
        )}

        {step === PLACE && (
          <>
            {d.props.map((p, i) => (
              <div className="su-card" key={p.id}>
                {many && <h3>Home {i + 1}<button type="button" className="su-x" onClick={() => removeProperty(p)}>Remove</button></h3>}
                <Photo p={p} set={(x) => setProp(p.id, x)} onPhoto={(busy, problem) => { setUploading(busy); setError(problem); }} />
                <label className="su-f">Name<input value={p.name} maxLength={80} autoComplete="off" placeholder="e.g. Beach House" onChange={(e) => setProp(p.id, { name: e.target.value })} /></label>
                <label className="su-f">Town or suburb<input value={p.town} maxLength={80} autoComplete="off" placeholder="e.g. Byron Bay" onChange={(e) => setProp(p.id, { town: e.target.value })} /></label>
              </div>
            ))}
            <button type="button" className="su-add" onClick={() => patch({ props: [...d.props, firstProperty(newId())] })}>+ I have another home</button>
          </>
        )}

        {step === BASICS && perHome((p) => <Basics p={p} set={(x) => setProp(p.id, x)} />)}
        {step === SITES && perHome((p) => <Sites p={p} set={(x) => setProp(p.id, x)} />)}

        {step === CLEANS && (
          <>
            <div className="fs-who" role="group" aria-label="Who does the cleaning?">
              {([["me", "I do", "No cleaner to organise"], ["cleaner", "A cleaner", "Send them jobs and checklists"], ["both", "A bit of both", "Choose for each clean"]] as const).map(([w, label, sub]) => (
                <button type="button" key={w} className={who === w ? "on" : ""} aria-pressed={who === w} onClick={() => chooseWho(w)}><b>{label}</b><small>{sub}</small></button>
              ))}
            </div>
            {(who === "cleaner" || who === "both") && (
              <div className="su-card">
                <h3>Your {d.cleaners.length > 1 ? "cleaners" : "cleaner"}</h3>
                <p className="muted su-p">You send their invite yourself from the Cleaning page, once you&apos;re set up.</p>
                {d.cleaners.map((c) => (
                  <div className="fs-c" key={c.id}>
                    <label className="su-f">Name<input value={c.name} autoComplete="off" placeholder="e.g. Jess" onChange={(e) => setCleaner(c.id, { name: e.target.value })} /></label>
                    <label className="su-f">Email<input type="email" value={c.email} autoCapitalize="none" autoComplete="off" placeholder="jess@email.com" onChange={(e) => setCleaner(c.id, { email: e.target.value })} /></label>
                    {many && (
                      <div className="su-cks" role="group" aria-label={`Homes ${c.name.trim() || "this cleaner"} cleans`}>
                        {d.props.map((p) => {
                          const mine = c.props ?? d.props.map((x) => x.id), on = mine.includes(p.id);
                          return <label className="su-ck" key={p.id}><input type="checkbox" checked={on} onChange={() => setCleaner(c.id, { props: on ? mine.filter((x) => x !== p.id) : [...mine, p.id] })} /> {p.name}</label>;
                        })}
                      </div>
                    )}
                    {d.cleaners.length > 1 && <button type="button" className="su-x" onClick={() => patch({ cleaners: d.cleaners.filter((x) => x.id !== c.id) })}>Remove {c.name.trim() || "this cleaner"}</button>}
                  </div>
                ))}
                <button type="button" className="su-add" onClick={() => patch({ cleaners: [...d.cleaners, blankCleaner(newId())] })}>+ Add another cleaner</button>
              </div>
            )}
            {who && (
              <div className="su-card">
                <h3>Do you use a laundry service?</h3>
                <LaundryFields d={d} set={patch} symbol={symbol} />
              </div>
            )}
          </>
        )}

        {step === BINS_ && perHome((p) => <Bins p={p} set={(x) => setProp(p.id, x)} today={today} />)}

        {step === READY && (
          <>
            <div className="su-card fs-sum">
              {summary.map(([n, title, sub, done]) => (
                <button type="button" key={n} disabled={saving} onClick={() => go(n)}>
                  <i className={done ? "ok" : ""} aria-hidden="true">{done ? "✓" : ""}</i><span><b>{title}</b><small>{sub}</small></span><em>{done ? "Edit" : "Add"}</em>
                </button>
              ))}
            </div>
            <p className="fs-sub">When you have a minute, add your cleaning fee, mortgage or rent, and listing links in Settings.</p>
          </>
        )}

        {error && <p className="su-err" role="alert" ref={errorBox}>{error}</p>}
      </div>
      <div className="su-nav fs-nav"><div>
        {step > WELCOME && <button type="button" className="ghost" disabled={saving} onClick={() => go(step - 1)}>Back</button>}
        <button type="button" disabled={!ready || saving || uploading} onClick={next}>
          {saving ? "Saving…" : uploading ? "Adding photo…" : step === WELCOME ? "Get started" : step === READY ? "Open my app" : skip ? "Skip for now" : "Next"}
        </button>
      </div></div>
      {step === WELCOME && (
        <p className="fs-look">Just looking? <button type="button" className="su-sample" onClick={async () => {
          if (d.props.some((p) => p.name.trim()) && !(await ask("Replace what you've typed with sample homes?"))) return;
          patch(sampleDraft(newId, today));
          setWho("cleaner");
        }}>Fill it with sample homes</button>{d.cleaners.length > 0 && d.props.length > 2 && <span role="status"> Done. Tap Get started.</span>}</p>
      )}
    </main>
  );
}

const newId = () => crypto.randomUUID();
