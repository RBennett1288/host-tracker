import test from "node:test";
import assert from "node:assert/strict";
import { binsFor, nextBinNight } from "../lib/bins.ts";
import { formatTime, parseTime } from "../lib/dates.ts";
import { blankDraft, firstDraft, firstProblem, looksLikeCalendar, stepProblem, sampleDraft, tidyLink, toPayload } from "../lib/setup.ts";

const rules = { day: 4, weekly: ["general"], alt: ["recycle", "green"], altFirst: "recycle", altDate: "2026-12-28" };

test("alternate bins swap week about, any day in the chosen week counts", () => {
  for (const altDate of ["2026-12-28", "2026-12-31", "2027-01-03"]) {
    const r = { ...rules, altDate };
    assert.deepEqual(binsFor(r, "2026-12-24"), ["general", "green"]);
    assert.deepEqual(binsFor(r, "2026-12-31"), ["general", "recycle"]);
    assert.deepEqual(binsFor(r, "2027-01-07"), ["general", "green"]);
  }
});

test("bin night is the evening before collection", () => {
  assert.equal(nextBinNight(rules, "2026-12-27").night, "2026-12-30");
  assert.equal(nextBinNight(rules, "2026-12-30").night, "2026-12-30"); // tonight
  assert.equal(nextBinNight(rules, "2026-12-31").night, "2027-01-06"); // collected today, so next week
  assert.equal(nextBinNight({ ...rules, day: 1 }, "2026-12-27").night, "2026-12-27");
});

test("a lone fortnightly bin skips the off week", () => {
  const r = { ...rules, weekly: [], alt: ["green"], altFirst: "green", altDate: "2027-01-04" };
  assert.equal(nextBinNight(r, "2026-12-27").collection, "2027-01-07");
  assert.equal(nextBinNight({ ...r, alt: [] }, "2026-12-27"), null);
});

test("times", () => {
  const ok = { "3pm": "15:00", "2:30 PM": "14:30", "12am": "00:00", "12pm": "12:00", "15:00": "15:00", "10.30am": "10:30" };
  for (const [a, b] of Object.entries(ok)) assert.equal(parseTime(a), b);
  for (const bad of ["", "3", "13pm", "25:00", "3:75pm", "noon"]) assert.equal(parseTime(bad), null);
  assert.equal(formatTime("15:00:00"), "3pm");
  assert.equal(formatTime("00:30:00"), "12:30am");
});

test("links", () => {
  assert.equal(tidyLink("www.airbnb.com.au/rooms/1"), "https://www.airbnb.com.au/rooms/1");
  assert.equal(tidyLink("webcal://x.com/a.ics"), "https://x.com/a.ics");
  let n = 0;
  const d = sampleDraft(() => String(n++), "2026-12-27");
  assert.equal(firstProblem(d), null);
  d.props[0].links.airbnb = "javascript:alert(1)";
  assert.equal(firstProblem(d).step, 0);
});

test("blank cleaner rows are ignored; 'all properties' is filled in on save", () => {
  const d = blankDraft("p1", "c1");
  assert.equal(firstProblem(d).step, 0);
  d.props[0].name = "Beach House";
  d.props[0].bins.altDate = "2026-12-28";
  assert.equal(firstProblem(d), null);
  assert.deepEqual(toPayload(d).cleaners, []);
  Object.assign(d.cleaners[0], { name: "Jess", email: " Jess@Example.com " });
  assert.deepEqual(toPayload(d).cleaners, [{ id: "c1", name: "Jess", email: "jess@example.com", property_ids: ["p1"] }]);
});

test("a first visit can skip everything but the name", () => {
  const d = firstDraft("p1");
  d.props[0].name = "Beach House";
  assert.equal(firstProblem(d), null);
  const [p] = toPayload(d).properties;
  assert.deepEqual([p.collection_day, p.weekly, p.alternating, p.alternate_week_of], [4, [], [], null]);
  assert.deepEqual(toPayload(d).cleaners, []);
  Object.assign(d.props[0].bins, { weekly: ["general"], alt: ["recycle", "green"] });
  assert.match(stepProblem(d, 1), /tap the day/);
  d.props[0].bins.day = 2;
  assert.match(stepProblem(d, 1), /fortnightly bin goes out next/);
  Object.assign(d.props[0].bins, { altFirst: "recycle", altDate: "2026-12-29" });
  assert.equal(firstProblem(d), null);
});

test("a listing page isn't mistaken for a calendar link", () => {
  for (const l of ["https://www.airbnb.com.au/calendar/ical/1.ics?t=x", "https://ical.booking.com/v1/export?t=x", "http://www.stayz.com.au/icalendar/x.ics"]) assert.ok(looksLikeCalendar(l), l);
  for (const l of ["https://www.airbnb.com.au/rooms/123", "https://www.booking.com/hotel/au/x.html", ""]) assert.ok(!looksLikeCalendar(l), l);
});
