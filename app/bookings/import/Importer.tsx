"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { useMoney, useRegion } from "@/app/Region";
import SiteTag from "@/app/Site";
import { useSave } from "@/app/useSave";
import { isDate, niceDate } from "@/lib/dates";
import { dateOrder, guessColumns, guessSite, matchHome, planImport, readStays, ready, ROLES, splitTable, TEMPLATE, type Columns, type Known, type Order, type Role, type Row, type Site } from "@/lib/pastStays";
import { PLATFORMS } from "@/lib/setup";
import { plural } from "@/lib/stays";
import { readSheet, SheetError } from "@/lib/sheet";
import { importStays, undoImport } from "./actions";

type File_ = { name: string; headings: string[]; rows: string[][] };
type Props = { ws: string; today: string; start: string; homes: { id: string; name: string }[]; known: Known[]; batches: { at: string; when: string; n: number }[] };
const HOW = [
  { key: "airbnb", steps: ["On a computer, open Airbnb and go to Menu, then Earnings.", "Open your paid earnings or transaction history and choose dates from your start date to today.", "Choose Get report or Download CSV."] },
  { key: "booking", steps: ["On a computer, open your Booking.com extranet and go to Reservations.", "Show bookings by check-out date, from your start date to today.", "Choose Download. It comes as an Excel file."] },
  { key: "stayz", steps: ["On a computer, open Stayz and look for Payments or Reports.", "Open the Payout summary and choose dates from your start date to today.", "Download it as CSV or Excel."] },
] as const;
const year = (d: string) => `${niceDate(d)} ${d.slice(0, 4)}`;

export default function Importer({ ws, today, start, homes, known, batches }: Props) {
  const { dollars } = useMoney(), { country, currency } = useRegion();
  const { busy, run, problem } = useSave();
  const [from, setFrom] = useState(start);
  const [file, setFile] = useState<File_ | null>(null);
  const [columns, setColumns] = useState<Columns>({});
  const [site, setSite] = useState<Site | "">("");
  const [picked, setPicked] = useState<Order | null>(null);
  const [places, setPlaces] = useState<Record<string, string>>({});
  const [assume, setAssume] = useState(true);
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [picking, setPicking] = useState(false);
  const [wrong, setWrong] = useState("");
  const [done, setDone] = useState<{ added: number; filled: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  async function open(f: File) {
    setWrong(""); setDone(null); setFile(null);
    try {
      if (f.size > 8_000_000) throw new SheetError("That file is too big. Download a shorter stretch of dates.");
      const t = splitTable(await readSheet(new Uint8Array(await f.arrayBuffer())));
      if (t.headings.length < 2 || !t.rows.length) throw new SheetError("There are no bookings in that file. Check the dates you chose when you downloaded it.");
      const c = guessColumns(t.headings);
      setColumns(c); setPicking(!ready(c)); setSite(guessSite(t.headings, t.rows, c)); setPicked(null); setPlaces({}); setSkip(new Set());
      setFile({ name: f.name, ...t });
    } catch (e) {
      setWrong(e instanceof SheetError ? e.message : "That file couldn't be read. Try downloading it again as CSV.");
    }
  }

  const order = useMemo(() => dateOrder(file?.rows ?? [], columns, country === "US" || site === "airbnb" ? "mdy" : "dmy"), [file, columns, country, site]);
  const use = picked ?? order.order;
  const read = useMemo(() => (file && ready(columns) && site ? readStays(file.rows, columns, { order: use, site, currency }) : null), [file, columns, use, site, currency]);
  // The same home can go by a few names in one file, or several homes can share a file.
  const names = useMemo(() => [...new Set(read?.stays.map((s) => s.listing) ?? [])], [read]);
  const homeOf = (name: string) => places[name] ?? (matchHome(name, homes) || (homes.length === 1 && names.length === 1 ? homes[0].id : ""));
  const okFrom = isDate(from) && from <= today;
  const undecided = names.filter((n) => !homeOf(n)), kept = (read?.stays ?? []).filter((s) => !["", "no"].includes(homeOf(s.listing)));
  const plan = planImport(kept.map(({ listing, ...s }): Row => ({ ...s, home: homeOf(listing) })), known, { from: okFrom ? from : start, today, assumePaid: assume });
  const id = (r: Row) => `${r.home}${r.checkin}${r.checkout}${r.ref}`;
  const adding = plan.add.filter((r) => !skip.has(id(r))), sum = (list: Row[]) => list.reduce((n, r) => n + Math.round((r.payout ?? 0) * 100), 0) / 100;
  const left = [...plan.left.map((x) => ({ what: `${x.row.name || "Guest"}, ${year(x.row.checkin)}`, why: x.why })), ...(read?.left ?? [])];
  const undated = plan.add.some((r) => r.payout) && kept.some((s) => s.payout && !s.paidOn);
  const homeName = (h: string) => homes.find((x) => x.id === h)?.name ?? "";
  const setColumn = (role: Role, i: string) => setColumns(({ [role]: _, ...rest }) => (i === "" ? rest : { ...rest, [role]: +i }));
  const line = (r: Row) => `${homes.length > 1 ? `${homeName(r.home)}, ` : ""}${niceDate(r.checkin)} to ${year(r.checkout)}`;

  function template() {
    const url = URL.createObjectURL(new Blob([TEMPLATE], { type: "text/csv;charset=utf-8" }));
    Object.assign(document.createElement("a"), { href: url, download: "past-bookings.csv" }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const save = () => run(async () => {
    const r = await importStays([...adding, ...plan.fill.map((f) => f.row)], from, ws);
    if (!r.error) { setDone({ added: r.added ?? 0, filled: r.filled ?? 0 }); setFile(null); }
    return r;
  });

  return (
    <div className="set-w im">
      {done && <div className="card" role="status"><p className="ok">{done.added ? `${plural(done.added, "stay")} added.` : "Done."}{done.filled > 0 && ` Missing details filled in on ${plural(done.filled, "stay")} already here.`}</p><p>See them in <Link className="ap-link" href="/reports">Reports</Link> and <Link className="ap-link" href="/money">Money</Link>, or add another file below.</p></div>}

      <section>
        <h2>1. Start from</h2>
        <div className="card"><label className="su-f"><span>Bring in stays since</span><input type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} /></label>
          {okFrom ? <p className="muted">{from === start ? "That's the start of this tax year. " : ""}Change it to go back further.</p> : <p className="ap-err">Pick a date that isn&apos;t in the future.</p>}</div>
      </section>

      <section>
        <h2>2. Download your bookings</h2>
        <div className="card">
          {HOW.map((h) => <details key={h.key} className="add im-h"><summary>{PLATFORMS.find((p) => p.key === h.key)!.label}</summary><ol className="nt-l">{h.steps.map((s) => <li key={s}>{s}</li>)}</ol></details>)}
          <details className="add im-h"><summary>Direct bookings, or another site</summary><p>Fill in our spreadsheet, one stay on each line, then upload it here.</p><button type="button" className="soft" onClick={template}>Get the spreadsheet</button></details>
          <p className="muted">The sites move things around, so your screens may look a little different.</p>
        </div>
      </section>

      <section>
        <h2>3. Upload the file</h2>
        <div className="card">
          <input ref={input} id="im-file" className="sr" type="file" accept=".csv,.xls,.xlsx,.txt,.tsv,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void open(f); }} />
          <button type="button" className={file ? "soft" : "go"} onClick={() => input.current?.click()}>{file ? "Choose a different file" : "Choose a file"}</button>
          <p className="muted">{file ? file.name : "One file at a time, CSV or Excel. You'll check everything before it's saved."}</p>
          {wrong && <p className="ap-err" role="alert">{wrong}</p>}
        </div>
      </section>

      {file && (
        <section>
          <h2>4. Check it</h2>
          <div className="card">
            {columns.site === undefined && <label className="su-f"><span>Which site is this from?</span><select value={site} onChange={(e) => setSite(e.target.value as Site)}><option value="" disabled>Choose one</option>{PLATFORMS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}<option value="manual">Direct, or another site</option></select></label>}
            {!order.none && ready(columns) && <label className="su-f"><span>Dates in this file are written</span><select value={use} onChange={(e) => setPicked(e.target.value as Order)}><option value="dmy">Day first, like 31/7/2026</option><option value="mdy">Month first, like 7/31/2026</option></select></label>}
            {!order.sure && !picked && ready(columns) && <p className="muted">We couldn&apos;t be certain which way round the dates are, so check a couple below.</p>}
            {read && (names.length > 1 || names.some((n) => n) && homes.length > 1 || undecided.length > 0) && names.map((n) => (
              <label key={n} className="su-f"><span>{n ? `Which home is “${n}”?` : names.length > 1 ? "Stays with no home named" : "Which home is this for?"}</span>
                <select value={homeOf(n)} onChange={(e) => setPlaces({ ...places, [n]: e.target.value })}><option value="" disabled>Choose one</option>{homes.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}<option value="no">Leave these out</option></select></label>
            ))}
            {!ready(columns) && <p className="ap-err" role="alert">We couldn&apos;t find the check-in and check-out dates. Show us which columns they&apos;re in.</p>}
            <details className="add im-h" open={picking} onToggle={(e) => setPicking(e.currentTarget.open)}>
              <summary>Something in the wrong place? Pick the columns</summary>
              <div className="im-c">{ROLES.map(([role, label]) => <label key={role} className="su-f"><span>{label}</span><select value={columns[role] ?? ""} onChange={(e) => setColumn(role, e.target.value)}><option value="">Not in this file</option>{file.headings.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}</select></label>)}</div>
            </details>
          </div>

          {read && !undecided.length && <>
            <h3>{plan.add.length ? `${plural(adding.length, "stay")} to add, ${dollars(sum(adding))}` : "No new stays to add"}</h3>
            {read.beforeFees && <p className="ap-err">This file only shows the price before the site&apos;s fee, so the income will look higher than what you were paid.</p>}
            {undated && <label className="im-k"><input type="checkbox" checked={assume} onChange={(e) => setAssume(e.target.checked)} /><span>Count these as paid the day after check-in<small>Some have no payment date in the file. Untick this to mark them as paid yourself.</small></span></label>}
            {plan.add.length > 0 && <div className="card rows im-l">{plan.add.map((r) => (
              <label key={id(r)} className="row"><input type="checkbox" checked={!skip.has(id(r))} onChange={() => setSkip((old) => { const s = new Set(old); if (!s.delete(id(r))) s.add(id(r)); return s; })} />
                <span><strong>{r.name || "Guest"}</strong> <SiteTag stay={{ source: r.source, from: PLATFORMS.find((p) => p.key === r.source)?.label ?? "" }} /><br /><span className="muted">{line(r)}</span></span><b>{r.payout == null ? "No payout" : dollars(r.payout)}</b></label>
            ))}</div>}
            {plan.fill.length > 0 && <details className="card fold"><summary><span>Already here, with details to fill in</span><b>{plan.fill.length}</b></summary><div className="rows">{plan.fill.map(({ id, row, set }) => <div key={id} className="row"><span><strong>{row.name || "Guest"}</strong><br /><span className="muted">{line(row)}</span></span><span className="muted">{[set.payout != null && dollars(set.payout), set.paid_on && "date paid", set.guest_name && "name", set.guests && "guests", set.ref && "booking number"].filter(Boolean).join(", ")}</span></div>)}</div></details>}
            {plan.same.length > 0 && <p className="muted">{plural(plan.same.length, "stay")} already here, with nothing to change.</p>}
            {left.length > 0 && <details className="card fold"><summary><span>Left out</span><b>{left.length}</b></summary><div className="rows">{left.map((x, i) => <div key={i} className="row"><span>{x.what || "A line with no name"}</span><span className="muted">{x.why}</span></div>)}</div></details>}
            {adding.length + plan.fill.length > 0 && <button type="button" className="go" disabled={busy || !okFrom} onClick={save}>{busy ? "Saving…" : adding.length ? `Add ${plural(adding.length, "stay")}` : "Fill in the missing details"}</button>}
            {problem}
            <p className="muted">These count in Reports and Money. They don&apos;t make cleaning jobs, and nobody is emailed.</p>
          </>}
        </section>
      )}

      {batches.length > 0 && <section><h2>Files you&apos;ve added</h2><div className="card rows">{batches.map((b) => <Batch key={b.at} {...b} ws={ws} />)}</div></section>}
    </div>
  );
}

function Batch({ at, when, n, ws }: { at: string; when: string; n: number; ws: string }) {
  const { busy, run, problem } = useSave();
  const [sure, setSure] = useState(false);
  return (
    <div className="row im-b"><span><strong>{plural(n, "stay")}</strong><br /><span className="muted">Added {when}</span></span>
      {sure ? <span className="im-u"><span>Take {n === 1 ? "this stay" : `these ${n} stays`} out?</span><button type="button" className="soft" disabled={busy} onClick={() => run(() => undoImport(at, ws))}>{busy ? "Removing…" : "Yes, remove"}</button><button type="button" className="ghost" onClick={() => setSure(false)}>Keep</button></span>
        : <button type="button" className="ghost" onClick={() => setSure(true)}>Undo</button>}
      {problem}</div>
  );
}
