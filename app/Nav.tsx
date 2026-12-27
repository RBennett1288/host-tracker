import Link from "next/link";

export default function Nav({ homes, on }: { homes: { id: string; name: string }[]; on?: string }) {
  return (
    <nav className="pswitch" aria-label="Properties">
      <Link href="/" className={on ? "" : "on"} aria-current={on ? undefined : "page"}>🏘️ All properties</Link>
      {homes.map((p) => (
        <Link key={p.id} href={`/p/${p.id}`} className={on === p.id ? "on" : ""} aria-current={on === p.id ? "page" : undefined}>{p.name}</Link>
      ))}
      <Link href="/setup" className="su-redo">Setup</Link>
    </nav>
  );
}
