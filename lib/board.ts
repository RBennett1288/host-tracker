import "server-only";
import { redirect } from "next/navigation";
import { addDays, dateOf, dayOfMonth, formatTime, minutesIn, todayIn } from "./dates";
import { rowToPolicy } from "./cancel";
import { rowToDoor, type DoorRow } from "./door";
import { mailReady } from "./mailer";
import { one, PLATFORMS } from "./setup";
import { reportLate, rowToStay, type BookingRow, type FeedRow, type Report, type Stay } from "./stays";
import { loadWorkspace } from "./workspace";

export type Laundry = {
  id: string; property_id: string; label: string; bags: number; items: string;
  sent_on: string; due_on: string; cost: number | null; status: "booked" | "out" | "back";
};
export type StockItem = { id: string; property_id: string; name: string; unit: string; low: number; have: number };

/** Everything the dashboard and the property pages share. Pass a property to load only that one, in full.
 *  "everything" also loads old stays, for the money page. */
export async function loadBoard(propertyId?: string, everything = !!propertyId) {
  const { supabase, email, workspace, isOwner, me, properties, cleaners } = await loadWorkspace();
  // Someone who only cleans for others has no properties of their own to show.
  if (!workspace.setup_done_at) redirect((await supabase.rpc("is_cleaner")).data ? "/jobs" : "/setup");
  const today = todayIn(workspace.time_zone);

  const only = <T extends { eq(column: string, value: string): T }>(q: T) => (propertyId ? q.eq("property_id", propertyId) : q);
  const page = (from: number) => {
    let q = only(supabase.from("bookings").select("*, cleans(id, host_cleans, cleaner_id, done_at, confirmed_at, report_off, clean_availability(cleaner_id, free), closeouts(cleaner_name, damage, guest_condition, guest_ticks, guest_note)), guest_reviews(*)").eq("workspace_id", workspace.id));
    // The dashboard only needs current stays and what was paid this month.
    if (!everything) q = q.or(`checkout.gte.${addDays(today, -Math.max(15, dayOfMonth(today)))},paid_on.gte.${today.slice(0, 7)}-01`);
    return q.order("checkin", { ascending: false }).order("id").range(from, from + 999);
  };
  // The database hands over 1,000 at a time, and money missing some would be wrong.
  const bookings = async () => {
    const first = await page(0), all = [...(first.data ?? [])];
    for (let got = all.length; everything && got === 1000;) {
      const more = await page(all.length);
      if (more.error) return more;
      all.push(...more.data);
      got = more.data.length;
    }
    return first.error ? first : { data: all, error: null };
  };
  let laundry = only(supabase.from("laundry").select("*").eq("workspace_id", workspace.id));
  if (!propertyId) laundry = laundry.or(`status.neq.back,sent_on.gte.${today.slice(0, 7)}-01`);

  let reports = only(supabase.from("closeouts").select("*").eq("workspace_id", workspace.id));
  if (!propertyId) reports = reports.is("acked_at", null);

  const [b, f, l, s, r, t, c, d] = await Promise.all([
    bookings(),
    only(supabase.from("feeds").select("*").eq("workspace_id", workspace.id)),
    laundry.order("sent_on", { ascending: false }).limit(300),
    only(supabase.from("stock_items").select("*").eq("workspace_id", workspace.id)).order("created_at"),
    reports.order("clean_date", { ascending: false }).limit(50),
    supabase.from("job_mail").select("clean_id, cleaner_id, told, error").eq("workspace_id", workspace.id).order("sent_at", { ascending: false, nullsFirst: true }).limit(500),
    supabase.from("cancel_policies").select("rules, clean_back, note, airbnb, airbnb_long").eq("workspace_id", workspace.id).maybeSingle(),
    supabase.from("door_codes").select("property_id, every_stay, code, changed_on, remind_months, digits, cleaner_changes").eq("workspace_id", workspace.id),
  ]);
  for (const x of [b, f, l, s, r, t, c, d]) if (x.error) throw new Error("Could not load: " + x.error.message);

  const stays = (b.data as BookingRow[]).map((x) => rowToStay(x, isOwner ? "You" : workspace.host_name.trim() || "The host", workspace.time_zone));
  // What each booked cleaner has been emailed, for the job board.
  const mail = new Map((t.data as { clean_id: string; cleaner_id: string; told: object | null; error: string }[]).map((x) => [x.clean_id + x.cleaner_id, x]));
  const doors = new Map((d.data as DoorRow[]).map((x) => [x.property_id, rowToDoor(x)]));
  const joined = new Map(cleaners.map((c) => [c.id, !!c.user_id]));
  const minutes = minutesIn(workspace.time_zone), times = new Map(properties.map((p) => [p.id, { checkin: p.checkin_time, checkout: p.checkout_time, cleanHours: Number(p.clean_hours) }]));
  for (const x of stays) {
    const door = doors.get(x.propertyId);
    if (!door?.everyStay) x.doorCode = door?.code ?? "";
    x.late = joined.get(x.cleanerId ?? "") === true && reportLate(x, times.get(x.propertyId)!, today, minutes);
    if (!x.cleanerId || x.cleaned || x.checkout < today) continue;
    if (!x.confirmed && joined.get(x.cleanerId)) x.confirmed = "waiting";
    const m = mail.get(x.cleanId + x.cleanerId);
    x.mail = m?.error ? "failed" : m?.told ? "sent" : !mailReady ? "" : joined.get(x.cleanerId) ? "soon" : "waiting";
  }
  // One missed check sorts itself out within the hour, so only raise it after three.
  const feeds = (f.data as FeedRow[]).map((x) => ({ ...x, broken: !!x.error && (!x.ok_at || Date.parse(x.ok_at) < Date.now() - 3 * 36e5) }));
  const stock = s.data as StockItem[];

  const allHomes = properties.map((p) => {
    const mine = one(p.property_private);
    const linked = PLATFORMS.filter(({ key }) => mine?.[`ical_${key}`]).map((x) => x.key);
    return {
      id: p.id,
      name: p.name,
      hidden: p.hidden,
      since: dateOf(p.created_at, workspace.time_zone),
      town: p.town,
      facts: [p.bedrooms && `${p.bedrooms} bedroom${p.bedrooms === 1 ? "" : "s"}`, p.sleeps && `sleeps ${p.sleeps}`].filter(Boolean).join(" · "),
      photo: p.photo_path ? `/photo?p=${encodeURIComponent(p.photo_path)}` : "",
      times: times.get(p.id)!,
      checkinText: formatTime(p.checkin_time),
      checkoutText: formatTime(p.checkout_time),
      mortgage: mine?.mortgage_amount && mine.mortgage_due_day ? { amount: Number(mine.mortgage_amount), day: mine.mortgage_due_day } : null,
      policy: rowToPolicy(c.data),
      cleanFee: mine?.clean_fee == null ? null : Number(mine.clean_fee),
      entry: mine?.entry_notes ?? "",
      door: doors.get(p.id) ?? null,
      links: [
        { label: "Airbnb", url: mine?.link_airbnb }, { label: "Booking.com", url: mine?.link_booking },
        { label: "Stayz", url: mine?.link_stayz }, { label: "Booking", url: mine?.link_other },
      ].filter((x): x is { label: string; url: string } => !!x.url),
      team: cleaners.filter((c) => c.cleaner_properties.some((x) => x.property_id === p.id)).map((c) => ({ id: c.id, name: c.name })),
      linked,
      stays: stays.filter((x) => x.propertyId === p.id),
      feeds: feeds.filter((x) => x.property_id === p.id && linked.includes(x.platform)),
      stock: stock.filter((x) => x.property_id === p.id),
      reports: (r.data as Report[]).filter((x) => x.property_id === p.id),
    };
  });

  // A hidden home is left off everything but Money, its own page and Settings.
  const homes = allHomes.filter((h) => !h.hidden);

  // Never checked, or the hourly timer has missed a turn: check now, while they're looking.
  const late = Date.now() - 90 * 60_000;
  const syncDue = allHomes.some((h) => (!propertyId || h.id === propertyId) && h.linked.some((key) => {
    const at = h.feeds.find((x) => x.platform === key)?.checked_at;
    return !at || Date.parse(at) < late;
  }));

  return {
    region: { country: workspace.country, currency: workspace.currency, zone: workspace.time_zone },
    supabase, email, workspace, me, isOwner, properties, homes, allHomes, today, minutes, syncDue,
    cleaners: cleaners.map((c) => ({ id: c.id, name: c.name })),
    team: cleaners.map((c) => ({ id: c.id, name: c.name, email: c.email, joined: !!c.user_id, homes: c.cleaner_properties.map((x) => x.property_id) })),
    laundry: (l.data as Laundry[]).map((x) => ({ ...x, cost: x.cost == null ? null : Number(x.cost) })),
  };
}
export type Home = Awaited<ReturnType<typeof loadBoard>>["homes"][number];
export type Person = { id: string; name: string };
export type { Stay };
