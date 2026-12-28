"use client";

import Link from "next/link";
import { useDropDown } from "./useDropDown";

export default function Switcher({ on, people, managers }: { on?: string; people: { id: string; name: string; joined: boolean }[]; managers: string[] }) {
  const { box, close } = useDropDown();
  const row = (href: string, name: string, what: string, here: boolean) => (
    <Link key={href} href={href} onClick={close} className={here ? "on" : ""} aria-current={here ? "true" : undefined}>
      <span><b>{name}</b><small>{what}</small></span>{here && <span aria-hidden="true">✓</span>}
    </Link>
  );
  return (
    <details className="va" ref={box}>
      <summary>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></svg>
        {on ? "Switch" : "View as"}
      </summary>
      <div>
        <p>See the app as</p>
        {row("/", "You", "Everything", !on)}
        {people.map((p) => row(`/view/${p.id}`, p.name, p.joined ? "Cleaner" : "Cleaner, hasn't joined yet", on === p.id))}
        {!people.length && <Link href="/cleaning" onClick={close}><span><b>Add a cleaner</b><small>Then you can see what they see</small></span></Link>}
        {managers.length > 0 && <p className="va-n">{managers.join(" and ")} {managers.length > 1 ? "see" : "sees"} the same pages as you, but can&apos;t add managers or reset the app.</p>}
      </div>
    </details>
  );
}
