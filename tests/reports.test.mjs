import test from "node:test";
import assert from "node:assert/strict";
import { byMonth, niceTop, rangeDates, startOf, summary } from "../lib/reports.ts";
import { rowToStay } from "../lib/stays.ts";

const stay = (checkin, checkout, x = {}) => rowToStay({ id: checkin + checkout, property_id: "p", source: "airbnb", guest_name: "", checkin, checkout, guests: null, payout: null, paid_on: null, dog: false, notes: "", acked_at: null, cancelled_at: null, hidden: false, cleans: null, ...x });
const home = (stays, since = "2026-01-01") => ({ id: "p", name: "Home", since, stays });
const JAN = ["2027-01-01", "2027-01-31"];

test("nights and money are shared out by the nights in the range", () => {
  const s = summary([home([stay("2026-12-30", "2027-01-03", { payout: 400 }), stay("2027-01-10", "2027-01-15", { payout: 1000, source: "stayz" }), stay("2027-01-30", "2027-02-02", { source: "booking" }), stay("2027-01-20", "2027-01-22", { cancelled_at: "2027-01-01T00:00:00Z", payout: 999 }), stay("2027-02-01", "2027-02-03", { payout: 5 })])], JAN);
  assert.deepEqual([s.booked, s.open, s.earned, s.stays, s.unpriced], [9, 31, 1200, 3, 1]);
  assert.equal(s.rate, 1200 / 7, "nights without a payout don't water down the average");
  assert.deepEqual(s.sites.map((x) => [x.source, x.nights, x.earned, x.rate]), [["stayz", 5, 1000, 200], ["airbnb", 2, 200, 100], ["booking", 2, 0, null]]);
});
test("a double-booked night is one night, and a home only counts from when it started", () => {
  const s = summary([home([stay("2027-01-20", "2027-01-23"), stay("2027-01-21", "2027-01-24", { source: "manual" })], "2027-01-20")], JAN);
  assert.deepEqual([s.booked, s.open], [4, 12]);
  assert.deepEqual([summary([home([], "2027-03-01")], JAN).filled, summary([], JAN).rate, summary([home([])], JAN).length], [null, null, null]);
  assert.equal(startOf("2026-12-27", [stay("2026-12-01", "2026-12-03")]), "2026-12-01");
  assert.equal(startOf("2026-12-27", [stay("2027-12-01", "2027-12-03")]), "2026-12-27");
});
test("how far ahead leaves out stays that were there when the calendar was linked", () => {
  const at = "2026-12-21T00:00:00Z", s = summary([home([stay("2027-01-10", "2027-01-12", { created_at: at }), stay("2027-01-20", "2027-01-22", { created_at: at, acked_at: at })])], JAN);
  assert.equal(s.ahead, 20);
});
test("date ranges and the chart", () => {
  assert.deepEqual(rangeDates("next3", "2026-12-28", "AU"), ["2026-12-01", "2027-02-28"]);
  assert.deepEqual(rangeDates("past3", "2026-12-28", "AU"), ["2026-09-01", "2026-11-30"]);
  assert.deepEqual(rangeDates("year", "2026-12-28", "AU"), ["2026-07-01", "2026-12-28"]);
  assert.deepEqual(rangeDates("prev", "2026-12-28", "AU"), ["2025-07-01", "2026-06-30"]);
  const m = byMonth([home([stay("2027-01-01", "2027-02-01", { payout: 3100 })], "2026-12-15")], "2026-12-28");
  assert.deepEqual([m.length, m[0].month, m[11].month, m[0].filled, m[5].open, m[6].filled, m[6].earned], [12, "2026-07-01", "2027-06-01", null, 17, 1, 3100]);
  assert.deepEqual([0, 1, 99, 230, 3100, 5000].map(niceTop), [100, 1, 100, 400, 4000, 5000]);
});
