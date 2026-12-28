import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dateOrder, guessColumns, guessSite, matchHome, planImport, readAmount, readCsv, readDate, readStays, ready, splitTable, TEMPLATE } from "../lib/pastStays.ts";
import { readSheet } from "../lib/sheet.ts";

const bytes = (t) => new TextEncoder().encode(t);
const open = async (b, currency = "AUD") => {
  const { headings, rows } = splitTable(await readSheet(b)), c = guessColumns(headings), site = guessSite(headings, rows, c), { order } = dateOrder(rows, c, site === "airbnb" ? "mdy" : "dmy");
  assert.ok(ready(c));
  return { c, site, order, ...readStays(rows, c, { order, site: site || "manual", currency }) };
};
const brief = (s) => [s.ref, s.name, s.checkin, s.checkout, s.guests, s.payout, s.paidOn];

test("amounts and dates however they're written", () => {
  assert.deepEqual(["$1,234.50", "1.234,50 AUD", "A$1,234", "450", "(20.00)", "-20", "0.125", "", "n/a", "1,234,567", "12,5"].map(readAmount), [1234.5, 1234.5, 1234, 450, -20, -20, 0.125, null, null, 1234567, 12.5]);
  for (const t of ["2026-07-03", "2026-07-03 14:00:00", "03/07/2026", "3 Jul 2026", "Jul 3, 2026", "Fri, 3 July 2026", "Friday, July 3, 2026", "3/7/26", "03-Jul-2026"]) assert.equal(readDate(t, "dmy"), "2026-07-03", t);
  assert.equal(readDate("07/03/2026", "mdy"), "2026-07-03");
  for (const t of ["31/02/2026", "soon", "", "13/13/2026"]) assert.equal(readDate(t, "dmy"), "", t);
});

test("Airbnb payments: bank lines ignored, split payments added up, month first", async () => {
  const f = await open(bytes(`Date,Arriving by date,Type,Confirmation code,Start date,End date,Nights,Guest,Listing,Details,Currency,Amount,Paid out,Service fee,Gross earnings
07/04/2026,07/08/2026,Payout,,,,,,,Transfer to bank,AUD,,970.00,,
07/04/2026,,Reservation,HMAAAA1111,07/03/2026,07/05/2026,2,Priya Test,"Beach, House",,AUD,"1,000.00",,30.00,1030.00
07/04/2026,,Adjustment,HMAAAA1111,07/03/2026,07/05/2026,2,Priya Test,"Beach, House",,AUD,-30.00,,,
08/02/2026,,Reservation,HMBBBB2222,08/01/2026,09/20/2026,50,Tom Test,"Beach, House",,AUD,2000.00,,,
09/01/2026,,Reservation,HMBBBB2222,08/01/2026,09/20/2026,50,Tom Test,"Beach, House",,AUD,1500.00,,,
09/01/2026,,Reservation,HMCCCC3333,08/01/2026,08/03/2026,2,Far Away,Paris,,EUR,10.00,,,
`));
  assert.deepEqual([f.site, f.order], ["airbnb", "mdy"]);
  assert.deepEqual(f.stays.map(brief), [["HMAAAA1111", "Priya Test", "2026-07-03", "2026-07-05", null, 970, "2026-07-04"], ["HMBBBB2222", "Tom Test", "2026-08-01", "2026-09-20", null, 3500, "2026-08-02"]]);
  assert.deepEqual(f.left.map((x) => x.why), ["In EUR, and your app uses AUD"]);
});

test("Airbnb reservations: no payment dates, adults and children", async () => {
  const f = await open(bytes(`Confirmation code,Status,Guest name,# of adults,# of children,# of infants,Start date,End date,# of nights,Booked,Listing,Earnings
HMAAAA1111,Past guest,Priya Test,2,1,1,7/3/2026,7/5/2026,2,2026-06-01,Beach,"$970.00"
HMDDDD4444,Canceled by guest,Gone Test,2,0,0,7/9/2026,7/12/2026,3,2026-06-01,Beach,$0.00`));
  assert.deepEqual(f.stays.map(brief), [["HMAAAA1111", "Priya Test", "2026-07-03", "2026-07-05", 3, 970, null]]);
  assert.deepEqual(f.left.map((x) => x.why), ["Cancelled"]);
});

test("Booking.com's old Excel file: fee taken off, cancelled left out", async () => {
  for (const name of ["small.xls", "small.xlsx"]) {
    const f = await open(new Uint8Array(readFileSync(new URL(`files/${name}`, import.meta.url))));
    assert.equal(f.site, "booking");
    assert.deepEqual(f.stays.map(brief), [["4000000001", "Guest 李1", "2026-07-04", "2026-07-06", 3, 256.42, null], ["4000000002", "Guest 2", "2026-07-07", "2026-07-09", 4, 257.42, null]]);
    assert.deepEqual([f.left.length, f.beforeFees], [1, false]);
  }
  const big = await readSheet(new Uint8Array(readFileSync(new URL("files/big.xls", import.meta.url))));
  assert.deepEqual([big.length, big[62][11].length, big[5][11].length], [63, 359, 302], "text cut across records is joined up");
});

test("payout statement, Stayz summary, web page tables, and our template", async () => {
  const b = await open(bytes("Reference number;Check-in;Checkout;Guest name;Reservation status;Currency;Amount;Commission;Payments Service Fee;Net;Payout date\n4000000009;1 Jul 2026;4 Jul 2026;Ana Test;ok;AUD;500.00;-75.00;-7.00;418.00;9 Jul 2026"));
  assert.deepEqual([b.site, brief(b.stays[0])], ["booking", ["4000000009", "Ana Test", "2026-07-01", "2026-07-04", null, 418, "2026-07-09"]]);
  const g = await open(bytes("Reservation number,Arrival,Departure,Guest name,Amount,Commission\n4000000009,2026-07-01,2026-07-04,Ana Test,500,75"));
  assert.equal(g.stays[0].payout, 425, "amount beside a commission is before fees");
  const v = await open(bytes("Payout summary\nJul 2026\n\nReservation ID,Property ID,Traveler name,Check-in,Check-out,Gross booking amount,Deductions,Payout amount,Payout date\nHA-XYZ123,321.9,Lee Test,2026-07-10,2026-07-12,600,60,540,2026-07-11"));
  assert.deepEqual([v.site, v.stays[0].payout, v.stays[0].listing], ["stayz", 540, "321.9"]);
  const h = await open(bytes("<html><table><tr><th>Book number</th><th>Guest name(s)</th><th>Check-in</th><th>Check-out</th><th>Status</th><th>Price</th></tr><tr><td>4000000001</td><td>A &amp; B</td><td>2026-07-01</td><td>2026-07-02</td><td>ok</td><td>99 AUD</td></tr></table></html>"));
  assert.deepEqual([h.stays[0].name, h.stays[0].payout, h.beforeFees], ["A & B", 99, true]);
  const t = await open(bytes(TEMPLATE + "4/8/2026,6/8/2026,Kim Test,2,300,,Stayz,Beach\r\n"));
  assert.deepEqual(t.stays.map((s) => [s.source, s.checkin, s.payout, s.listing]), [["manual", "2026-07-03", 650, ""], ["stayz", "2026-08-04", 300, "Beach"]]);
});

test("bad files say so, and tricky text survives", async () => {
  await assert.rejects(readSheet(bytes("%PDF-1.7 x")), /PDF/);
  await assert.rejects(readSheet(new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3])), /couldn't be opened/);
  await assert.rejects(readSheet(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, ...Array(600).fill(0)])), /couldn't be opened/);
  assert.deepEqual(readCsv('a,"b ""c"", d"\r\n"two\nlines",e'), [["a", 'b "c", d'], ["two\nlines", "e"]]);
  assert.equal(ready(guessColumns(["Datum", "Betrag"])), false);
  assert.equal(matchHome("Banksia House by the sea", [{ id: "1", name: "Banksia House" }, { id: "2", name: "Wattle" }]), "1");
  assert.equal(matchHome("", [{ id: "1", name: "Banksia House" }]), "");
});

test("which way round the dates are", () => {
  const c = { checkin: 0, checkout: 1, nights: 2 }, o = (...rows) => dateOrder(rows, c, "dmy");
  assert.deepEqual(o(["07/13/2026", "07/15/2026", "2"]), { order: "mdy", sure: true, none: false });
  assert.deepEqual(o(["07/03/2026", "07/05/2026", "2"]), { order: "mdy", sure: false, none: false });
  assert.equal(o(["2026-07-03", "2026-07-05", "2"]).none, true);
});

test("compared with what's already here", () => {
  const row = (x) => ({ home: "h", ref: "", name: "New", checkin: "2026-07-03", checkout: "2026-07-05", guests: 2, payout: 100, paidOn: null, source: "airbnb", ...x });
  const old = (x) => ({ id: "k", property_id: "h", source: "airbnb", ref: "", guest_name: "", checkin: "2026-07-03", checkout: "2026-07-05", guests: null, payout: null, paid_on: null, cancelled_at: null, hidden: false, ...x });
  const o = { from: "2026-07-01", today: "2026-12-28", assumePaid: true }, plan = (r, k, p = o) => planImport(r, k, p);
  assert.equal(plan([row()], []).add[0].paidOn, "2026-07-04");
  assert.equal(plan([row()], [], { ...o, assumePaid: false }).add[0].paidOn, null);
  assert.deepEqual(plan([row({ ref: "HM1", paidOn: "2026-07-04" })], [old()]).fill[0].set, { guest_name: "New", guests: 2, ref: "HM1", payout: 100, paid_on: "2026-07-04" });
  assert.equal(plan([row()], [old({ guest_name: "Mine", guests: 1, payout: 55 })]).same.length, 1, "what's typed in stays, and guesses don't mark it paid");
  assert.match(plan([row()], [old({ checkout: "2026-07-04", guest_name: "Ann" })]).left[0].why, /Shares nights with Ann/);
  assert.match(plan([row(), row({ checkin: "2026-07-04", checkout: "2026-07-06" })], []).left[0].why, /another stay in this file/);
  assert.equal(plan([row({ checkin: "2026-07-05", checkout: "2026-07-06" })], [old()]).add.length, 1, "same-day changeover is fine");
  assert.match(plan([row()], [old({ hidden: true })]).left[0].why, /hidden/);
  assert.equal(plan([row({ home: "other" })], [old()]).add.length, 1);
  assert.match(plan([row({ checkin: "2026-06-01", checkout: "2026-06-03" })], []).left[0].why, /start date/);
  assert.equal(plan([row({ checkin: "2026-06-28", checkout: "2026-07-01", paidOn: "2026-07-02" })], []).add.length, 1, "paid this year");
  assert.match(plan([row({ checkin: "2026-12-27", checkout: "2026-12-29" })], []).left[0].why, /Not finished/);
  assert.equal(plan([row({ checkin: "2026-12-27", checkout: "2026-12-29" })], [old({ checkin: "2026-12-27", checkout: "2026-12-29" })]).fill.length, 1);
});

// The headings and layout of a real Airbnb earnings report (December 2026), with made-up stays.
test("Airbnb's own earnings report", () => {
  const { headings, rows } = splitTable(readCsv([
    "\uFEFFDate,Arriving by date,Type,Confirmation code,Booking date,Start date,End date,Nights,Guest,Listing,Details,Reference code,Currency,Amount,Paid out,Service fee,Fast pay fee,Cleaning fee,Gross earnings,Airbnb remitted tax,Earnings year",
    '11/12/2026,11/19/2026,Payout,,,,,,,,"Transfer to A Host, Savings 0000 (AUD)",X1,AUD,,1200.50,,,,,,',
    "11/12/2026,,Reservation,HMAAAAAAA1,10/13/2026,11/11/2026,11/14/2026,3,Ann Example,Beach House,,,AUD,1200.50,,249.50,,150.00,1450.00,0.00,2026",
    "11/08/2026,,Reservation,HMAAAAAAA2,10/25/2026,11/06/2026,11/08/2026,2,Bo Example,Beach House,,,AUD,700.00,,143.80,,150.00,843.80,0.00,2026",
  ].join("\n"))), cols = guessColumns(headings), { order } = dateOrder(rows, cols, "dmy");
  assert.equal(order, "mdy");
  assert.deepEqual(readStays(rows, cols, { order, site: "airbnb", currency: "AUD" }).stays.map((s) => [s.ref, s.checkin, s.checkout, s.payout, s.paidOn]),
    [["HMAAAAAAA2", "2026-11-06", "2026-11-08", 700, "2026-11-08"], ["HMAAAAAAA1", "2026-11-11", "2026-11-14", 1200.5, "2026-11-12"]]);
});
