import test from "node:test";
import assert from "node:assert/strict";
import { isCalendarHost, parseCalendar } from "../lib/ical.ts";
import { alertsFor, cleanWindow, clashes, liveStays, nextClean, nextDue, payouts, rowToStay } from "../lib/stays.ts";

const cal = (...events) => ["BEGIN:VCALENDAR", "VERSION:2.0", ...events.flatMap((e) => ["BEGIN:VEVENT", ...e, "END:VEVENT"]), "END:VCALENDAR", ""].join("\r\n");

test("Airbnb: guests come in, blocked dates don't, folded lines are joined", () => {
  const text = cal(
    ["DTEND;VALUE=DATE:20270108", "DTSTART;VALUE=DATE:20270105", "UID:abc@airbnb.com",
      "DESCRIPTION:Reservation URL: https://www.airbnb.com/hosting/reservations/de", " tails/HMABC12345\\nPhone Number (Last 4 Digits): 1234", "SUMMARY:Reserved"],
    ["DTSTART;VALUE=DATE:20270110", "DTEND;VALUE=DATE:20270112", "UID:x@airbnb.com", "SUMMARY:Airbnb (Not available)"],
  );
  assert.deepEqual(parseCalendar(text, "airbnb"), [
    { uid: "abc@airbnb.com", ref: "HMABC12345", name: "", checkin: "2027-01-05", checkout: "2027-01-08", maybe: false },
  ]);
});

test("Stayz gives names; Booking.com can't tell guests from blocks", () => {
  const s = parseCalendar(cal(
    ["UID:1", "DTSTART;VALUE=DATE:20270105", "DTEND;VALUE=DATE:20270108", "SUMMARY:Reserved - Priya\\, N"],
    ["UID:2", "DTSTART;VALUE=DATE:20270205", "DTEND;VALUE=DATE:20270208", "SUMMARY:Blocked"]), "stayz");
  assert.deepEqual(s.map((x) => x.name), ["Priya, N"]);
  const b = parseCalendar(cal(["UID:1", "DTSTART;VALUE=DATE:20270105", "DTEND;VALUE=DATE:20270108", "SUMMARY:CLOSED - Not available"]), "booking");
  assert.equal(b[0].maybe, true);
});

test("times with a zone land on the Australian day; nonsense is skipped", () => {
  const s = parseCalendar(cal(
    ["UID:1", "DTSTART:20270104T140000Z", "DTEND:20270108T000000Z", "SUMMARY:Reserved", "BEGIN:VALARM", "UID:alarm", "END:VALARM"],
    ["UID:2", "DTSTART;VALUE=DATE:20270230", "DTEND;VALUE=DATE:20270301", "SUMMARY:Reserved"],
    ["UID:3", "DTSTART;VALUE=DATE:20270108", "DTEND;VALUE=DATE:20270108", "SUMMARY:Reserved"],
    ["UID:4", "DTSTART;VALUE=DATE:20270301", "DTEND;VALUE=DATE:20270302", "STATUS:CANCELLED"]), "airbnb");
  assert.deepEqual(s.map((x) => [x.uid, x.checkin, x.checkout]), [["1", "2027-01-05", "2027-01-08"]]);
});

test("a web page or a half-finished download is refused, not read as 'no bookings'", () => {
  assert.throws(() => parseCalendar("<html>Sign in</html>", "airbnb"));
  assert.throws(() => parseCalendar("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:1", "airbnb"));
  assert.deepEqual(parseCalendar(cal(), "airbnb"), []);
});

test("only the booking sites themselves are ever fetched", () => {
  for (const [p, u] of [["airbnb", "https://www.airbnb.com.au/calendar/ical/1.ics?t=x"], ["airbnb", "https://airbnb.co.uk/x"], ["booking", "https://ical.booking.com/v1/export?t=x"], ["stayz", "https://www.stayz.com.au/icalendar/x.ics"]]) assert.ok(isCalendarHost(p, u), u);
  for (const u of ["http://www.airbnb.com.au/x", "https://airbnb.com.evil.com/x", "https://evilairbnb.com/x", "https://www.airbnb.com:8080/x", "https://a@www.airbnb.com/x", "https://169.254.169.254/x", "https://localhost/x", "https://www.booking.com/x", "nope"]) assert.ok(!isCalendarHost("airbnb", u), u);
});

const stay = (id, checkin, checkout, more = {}) => rowToStay({
  id, property_id: "p", source: "manual", guest_name: id, checkin, checkout, guests: 2, payout: null, paid_on: null, dog: false, notes: "",
  acked_at: "x", cancelled_at: null, hidden: false, cleans: [{ host_cleans: false, cleaner_id: null, done_at: null }], ...more,
});
const times = { checkin: "14:00:00", checkout: "10:00:00", cleanHours: 5 };
const today = "2026-12-27";

test("same-day changeovers, clashes and alerts", () => {
  const a = stay("a", "2026-12-25", "2026-12-28"), b = stay("b", "2026-12-28", "2026-12-31", { cleans: { host_cleans: true, cleaner_id: null, done_at: null } });
  assert.deepEqual(cleanWindow(times, a, b), { out: 600, end: 840, same: true, gap: 4, tight: true });
  assert.equal(cleanWindow(times, b, undefined).tight, false);
  assert.equal(clashes(liveStays([a, b])).length, 0, "back-to-back is not a clash");
  const c = stay("c", "2026-12-30", "2027-01-02");
  assert.equal(clashes(liveStays([a, b, c])).length, 1);
  assert.equal(clashes(liveStays([a, b, stay("c", "2026-12-30", "2027-01-02", { cancelled_at: "2026-12-20T00:00:00Z" })])).length, 0);
  const titles = alertsFor({ name: "H", times, stays: [a, b, c], feeds: [], outOfStock: ["Soap"], today, warningDays: 5 }).map((x) => x.title);
  assert.deepEqual(titles, ["Double booking", "No cleaner", "Tight changeover", "Out of stock"]);
});

test("the next clean is an unfinished recent one first", () => {
  const old = stay("old", "2026-12-20", "2026-12-24"), ancient = stay("x", "2026-12-01", "2026-12-05"), next = stay("n", "2026-12-26", "2026-12-29");
  assert.equal(nextClean(liveStays([next, old, ancient]), today).id, "old");
  assert.equal(nextClean(liveStays([next, ancient]), today).id, "n");
});

test("payouts: paid, expected, overdue ones roll into this month, cancelled ones don't count", () => {
  const p = payouts([
    stay("paid", "2026-12-01", "2026-12-03", { payout: 100, paid_on: "2026-12-02" }),
    stay("late", "2026-11-01", "2026-11-03", { payout: 50 }),
    stay("soon", "2027-01-31", "2027-02-03", { payout: 70 }),
    stay("off", "2027-01-05", "2027-01-08", { payout: 999, cancelled_at: "2026-12-20T00:00:00Z" }),
  ], today);
  assert.equal(p.paidTotal, 100);
  assert.equal(p.expectedTotal, 120);
  assert.deepEqual(p.months.map(([m]) => m), ["2026-12", "2027-02"]);
});

test("monthly bills: short months and year ends", () => {
  assert.equal(nextDue(11, "2026-12-27"), "2027-01-11");
  assert.equal(nextDue(27, "2026-12-27"), "2026-12-27");
  assert.equal(nextDue(31, "2027-02-01"), "2027-02-28");
  assert.equal(nextDue(30, "2027-01-31"), "2027-02-28");
});
