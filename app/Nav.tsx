import Link from "next/link";

/** Switches between homes. Hidden when there's only one. */
export default function Nav({ homes, on, base }: { homes: { id: string; name: string }[]; on?: string; base: "/house?home=" | "/bookings?home=" | "/maintenance?home=" | "/guides?home=" | "/cleaning/guide/" | "/cleaning/report/" }) {
  if (homes.length < 2) return null;
  return (
    <nav className="pswitch" aria-label="Homes">
      {(base === "/bookings?home=" || base === "/maintenance?home=") && <Link href={base.split("?")[0]} className={on ? "" : "on"} aria-current={on ? undefined : "page"}>All homes</Link>}
      {homes.map((p) => <Link key={p.id} href={base + p.id} className={on === p.id ? "on" : ""} aria-current={on === p.id ? "page" : undefined}>{p.name}</Link>)}
    </nav>
  );
}
