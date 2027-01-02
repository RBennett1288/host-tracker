"use client";

import { ask } from "@/app/ask";
import { useState } from "react";
import { addCode, addListItem, addStock, changeListItem, clearBought, removeRow, setStock, type ListKind } from "@/app/actions";
import { useRegion } from "@/app/Region";
import { useSave } from "@/app/useSave";
import type { Home, StockItem } from "@/lib/board";
import { dateOf, niceDate } from "@/lib/dates";
import { plural } from "@/lib/stays";
import DoorCard from "./DoorCard";

export type ListItem = { id: string; kind: "reminder" | "buy" | "wish"; body: string; done_at: string | null; created_at: string };
export type Code = { id: string; label: string; code: string; note: string };

/** A home's reminders, shopping, keys and listing links. */
export default function House({ home, lists, codes }: { home: Home; lists: ListItem[]; codes: Code[] }) {
  const { country } = useRegion(), low = home.stock.filter((x) => x.have <= x.low);
  const of = (kind: ListKind) => lists.filter((x) => x.kind === kind);
  const buy = of("buy"), wish = of("wish"), reminders = of("reminder");
  const save = useSave();
  return (
    <div className="cols">
      <div>
      <section>
        <h2>Reminders</h2>
        <div className="card"><AddLine propertyId={home.id} kind="reminder" placeholder="e.g. take the office key back Sunday" button="Add reminder" long /></div>
        <div className="card"><div className="rows">
          {reminders.map((x) => <Reminder key={x.id} item={x} />)}
          {!reminders.length && <p className="muted" style={{ margin: 0 }}>All done. No reminders.</p>}
        </div></div>
      </section>
      <section>
        <h2>Things to buy</h2>
        <div className="card">
          <ul className="items">
            {[...buy].reverse().map((x) => <BuyRow key={x.id} item={x} />)}
            {!buy.length && <li className="muted">Nothing on the list.</li>}
          </ul>
          <AddLine propertyId={home.id} kind="buy" placeholder="Add something, e.g. bath towels" button="Add" />
          {buy.some((x) => x.done_at) && <button type="button" className="ghost" style={{ marginTop: 6 }} disabled={save.busy} onClick={() => save.run(() => clearBought(home.id))}>Clear bought items</button>}
          {save.problem}
        </div>
        <details className="card fold">
          <summary><span>Wish list</span><b className="muted">{wish.length || ""}</b></summary>
          <p className="muted" style={{ margin: "8px 0" }}>Nice to have one day. Tap ↑ to move one onto the buy list. On the buy list, tap ☆ to move something here.</p>
          <ul className="items">{[...wish].reverse().map((x) => <WishRow key={x.id} item={x} />)}</ul>
          <AddLine propertyId={home.id} kind="wish" placeholder="e.g. robot lawnmower" button="Add" />
        </details>
      </section>
      <section id="restock">
        <h2>Restock</h2>
        {low.length > 0 && (
          <details className="card restock">
            <summary><span>Items to restock</span><b>{plural(low.length, "item")}</b></summary>
            {country === "AU" && <p className="muted" style={{ fontSize: 13, margin: "8px 0 0" }}>Tap <b>Coles</b> to find that item on Coles and add it to your cart.</p>}
            <div className="rows">
              {low.map((x) => (
                <div className="row" key={x.id}>
                  <span>{x.name}<br /><small style={{ color: "var(--bad)", fontWeight: 600 }}>{x.have ? `Low · ${x.have} left` : "Out"}</small></span>
                  {country === "AU" && <a className="coles" target="_blank" rel="noopener noreferrer" href={`https://www.coles.com.au/search/products?q=${encodeURIComponent(x.name)}`}>Coles ›</a>}
                </div>
              ))}
            </div>
            <div className="restock-acts"><CopyList names={low.map((x) => x.name)} /></div>
          </details>
        )}
        <div className="card">
          <p className="muted" style={{ margin: "0 0 6px" }}>Things the house always runs through. Tap − or + to update what&apos;s in the cupboard. Anything running low shows on Today.</p>
          <div className="rows stk">
            {home.stock.map((x) => <StockRow key={x.id} item={x} />)}
          </div>
          <AddStock propertyId={home.id} />
        </div>
      </section>
      </div>
      <div>
      <section id="door">
        <h2>Keys and codes</h2>
        <DoorCard home={home} />
        <div className="card">
          <div className="rows">
            {home.entry && <div className="row"><span><strong>Getting in</strong><br /><span className="muted" style={{ whiteSpace: "pre-wrap" }}>{home.entry}</span></span></div>}
            {codes.map((c) => (
              <div className="row" key={c.id}>
                <span style={{ flex: 1 }}><strong>{c.label}</strong>{c.note && <><br /><span className="muted">{c.note}</span></>}</span>
                {c.code && <span className="code">{c.code}</span>}
                <Remove table="access_codes" id={c.id} name={c.label} />
              </div>
            ))}
            {!codes.length && !home.entry && <p className="muted" style={{ margin: 0 }}>Nothing saved yet.</p>}
          </div>
          <AddCode propertyId={home.id} />
        </div>
      </section>
      <section>
        <h2>Your listing</h2>
        {home.links.map((l) => (
          <div className="card" key={l.label}>
            <p style={{ margin: "0 0 10px", fontWeight: 700, fontSize: 17 }}>{l.label === "Booking" ? "Your booking page" : `${l.label} listing`}</p>
            <a className="btnlink" href={l.url} target="_blank" rel="noopener noreferrer">Open the listing</a>
            <a className="btnlink ghostlink" href={`https://wa.me/?text=${encodeURIComponent(`Here's ${home.name}: ${l.url}`)}`} target="_blank" rel="noopener noreferrer">Share on WhatsApp</a>
            <label className="f" style={{ marginTop: 14 }}>Link to copy<input type="text" readOnly value={l.url} onFocus={(e) => e.target.select()} /></label>
          </div>
        ))}
        {!home.links.length && <div className="card"><p className="muted" style={{ margin: 0 }}>Add your listing links in <a href={`/settings/home/${home.id}?tab=sites`}>Settings</a> to open and share them from here.</p></div>}
      </section>
      </div>
    </div>
  );
}

function AddLine({ propertyId, kind, placeholder, button, long }: { propertyId: string; kind: ListKind; placeholder: string; button: string; long?: boolean }) {
  const [t, setT] = useState("");
  const { busy, run, problem } = useSave();
  const box = { value: t, placeholder, "aria-label": placeholder, required: true, maxLength: 500, onChange: (e: { target: { value: string } }) => setT(e.target.value) };
  return (
    <>
      <form className={long ? "" : "inline"} onSubmit={(e) => { e.preventDefault(); run(() => addListItem(propertyId, kind, t), () => setT("")); }}>
        {long ? <textarea {...box} /> : <input type="text" {...box} />}
        <button type="submit" disabled={busy} style={long ? { marginTop: 8 } : undefined}>{busy ? "…" : button}</button>
      </form>
      {problem}
    </>
  );
}

function Remove({ table, id, name }: { table: "list_items" | "access_codes" | "stock_items"; id: string; name: string }) {
  const { busy, run, error } = useSave();
  return <button type="button" className="ghost small ap-x" disabled={busy} title={error || undefined} aria-label={`Remove ${name}`} onClick={() => ask(`Remove ${name}?`).then((ok) => ok && run(() => removeRow(table, id)))}>{error ? "Try again" : "✕"}</button>;
}

function Reminder({ item }: { item: ListItem }) {
  const { zone } = useRegion();
  const { busy, run, problem } = useSave();
  return (
    <div className="row" style={{ alignItems: "flex-start", opacity: busy ? 0.4 : 1 }}>
      <button type="button" className="tick" aria-label={`Done: ${item.body}`} disabled={busy} onClick={() => run(() => removeRow("list_items", item.id))} />
      <span style={{ whiteSpace: "pre-wrap", flex: 1 }}>{item.body}<br /><span className="muted">Added {niceDate(dateOf(item.created_at, zone))}</span>{problem}</span>
    </div>
  );
}

function BuyRow({ item }: { item: ListItem }) {
  const { busy, run, problem } = useSave();
  const done = busy ? !item.done_at : !!item.done_at;
  return (
    <li className={done ? "done" : ""}>
      <input type="checkbox" checked={done} disabled={busy} aria-label={item.body} onChange={() => run(() => changeListItem(item.id, { done: !item.done_at }))} />
      <span style={{ flex: 1 }}>{item.body}{problem}</span>
      <button type="button" className="ghost small" aria-label={`Move ${item.body} to the wish list`} disabled={busy} onClick={() => run(() => changeListItem(item.id, { kind: "wish", done: false }))}>☆</button>
    </li>
  );
}

function WishRow({ item }: { item: ListItem }) {
  const { busy, run, problem } = useSave();
  return (
    <li>
      <span style={{ flex: 1 }}>{item.body}{problem}</span>
      <button type="button" className="ghost small" aria-label={`Move ${item.body} to the buy list`} disabled={busy} onClick={() => run(() => changeListItem(item.id, { kind: "buy" }))}>↑</button>
      <Remove table="list_items" id={item.id} name={item.body} />
    </li>
  );
}

function AddCode({ propertyId }: { propertyId: string }) {
  const blank = { label: "", code: "", note: "" };
  const [f, setF] = useState(blank);
  const [open, setOpen] = useState(false);
  const { busy, run, problem } = useSave();
  return (
    <details className="add" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>+ Add a key or code</summary>
      <form className="grid2" onSubmit={(e) => { e.preventDefault(); run(() => addCode(propertyId, f.label, f.code, f.note), () => { setF(blank); setOpen(false); }); }}>
        <label className="f">What is it<input type="text" required maxLength={80} placeholder="e.g. Key lockbox" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} /></label>
        <label className="f">Code (optional)<input type="text" maxLength={40} autoComplete="off" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></label>
        <label className="f full">Note<input type="text" maxLength={300} placeholder="e.g. beside the front door" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
        <button type="submit" className="full" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      </form>
      {problem}
    </details>
  );
}

function StockRow({ item }: { item: StockItem }) {
  const { busy, run, problem } = useSave();
  const low = item.have <= item.low;
  const change = (by: number) => run(() => setStock(item.id, item.have + by));
  return (
    <div className={`row${low ? " low" : ""}`}>
      <span style={{ flex: 1 }}><strong>{item.name}</strong><br /><span className="muted">{low ? (item.have ? "Running low" : "Out") : `Low at ${item.low}`}{item.unit && ` · ${item.unit}`}</span>{problem}</span>
      <div className="qty">
        <button type="button" aria-label={`One less ${item.name}`} disabled={busy || item.have === 0} onClick={() => change(-1)}>−</button>
        <b>{item.have}</b>
        <button type="button" aria-label={`One more ${item.name}`} disabled={busy} onClick={() => change(1)}>+</button>
      </div>
      <Remove table="stock_items" id={item.id} name={item.name} />
    </div>
  );
}

function AddStock({ propertyId }: { propertyId: string }) {
  const blank = { name: "", unit: "", low: "1", have: "" };
  const [f, setF] = useState(blank);
  const [open, setOpen] = useState(false);
  const { busy, run, problem } = useSave();
  return (
    <details className="add" style={{ marginTop: 8 }} open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>+ Add a restock item</summary>
      <form className="grid2" onSubmit={(e) => { e.preventDefault(); run(() => addStock(propertyId, f.name, f.unit, f.low, f.have), () => { setF(blank); setOpen(false); }); }}>
        <label className="f full">Item<input type="text" required maxLength={80} placeholder="e.g. paper towel" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <label className="f">In the cupboard now<input type="number" required min="0" max="999" inputMode="numeric" value={f.have} onChange={(e) => setF({ ...f, have: e.target.value })} /></label>
        <label className="f">Low when at or under<input type="number" min="0" max="999" inputMode="numeric" value={f.low} onChange={(e) => setF({ ...f, low: e.target.value })} /></label>
        <label className="f full">Counted in<input type="text" maxLength={30} placeholder="e.g. rolls, bottles" value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} /></label>
        <button type="submit" className="full" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      </form>
      {problem}
    </details>
  );
}

function CopyList({ names }: { names: string[] }) {
  const [label, setLabel] = useState("Copy shopping list");
  return (
    <button type="button" className="ghost small" onClick={async () => {
      try {
        await navigator.clipboard.writeText("Shopping list:\n" + names.map((n) => "• " + n).join("\n"));
        setLabel("✓ Copied");
      } catch {
        setLabel("Couldn't copy");
      }
      setTimeout(() => setLabel("Copy shopping list"), 2000);
    }}>{label}</button>
  );
}
