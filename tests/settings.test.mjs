import assert from "node:assert/strict";
import test from "node:test";
import { applyChange, blankDraft, blankProperty, blankCleaner } from "../lib/setup.ts";

const saved = () => {
  const d = blankDraft("a", "x");
  d.props = [{ ...blankProperty("a"), name: "A" }, { ...blankProperty("b"), name: "B" }];
  d.cleaners = [{ ...blankCleaner("x"), name: "X", email: "x@example.com", props: ["a"] }, { ...blankCleaner("y"), name: "Y", email: "y@example.com", props: ["a", "b"] }];
  return d;
};

test("changing one home leaves the others and the other homes' cleaners alone", () => {
  const d = saved();
  const n = applyChange(d, { part: "home", isNew: false, team: ["x"], home: { ...d.props[1], name: "B2" } });
  assert.deepEqual(n.props.map((p) => p.name), ["A", "B2"]);
  assert.deepEqual(n.cleaners.map((c) => c.props), [["a", "b"], ["a"]]);
  assert.deepEqual(d, saved());
});

test("a new home is added once, and a home that's gone isn't brought back", () => {
  const d = saved(), home = { ...blankProperty("c"), name: "C" };
  const n = applyChange(d, { part: "home", isNew: true, team: ["y"], home });
  assert.deepEqual([n.props.length, n.cleaners[0].props, n.cleaners[1].props], [3, ["a"], ["a", "b", "c"]]);
  assert.equal(applyChange(n, { part: "home", isNew: true, team: [], home }), null);
  assert.equal(applyChange(d, { part: "home", isNew: false, team: [], home }), null);
});

test("cleaner, laundry, mortgage and pay changes touch only themselves", () => {
  const d = saved();
  assert.equal(applyChange(d, { part: "cleaner", cleaner: { ...d.cleaners[0], id: "gone" } }), null);
  assert.deepEqual(applyChange(d, { part: "dropCleaner", id: "x" }), { ...d, cleaners: [d.cleaners[1]] });
  const n = applyChange(d, { part: "mortgage", homes: [{ id: "b", name: "hacked", mortgage: "900", mortgageDay: "3" }] });
  assert.deepEqual(n, { ...d, props: [d.props[0], { ...d.props[1], mortgage: "900", mortgageDay: "3" }] });
  assert.equal(applyChange(d, { part: "mortgage", homes: [{ id: "gone", mortgage: "", mortgageDay: "" }] }), null);
  assert.deepEqual(applyChange(d, { part: "cleaning", selfClean: false, rate: "40", deadline: "7" }), { ...d, selfClean: false, rate: "40", deadline: "7" });
  assert.equal(applyChange(d, { part: "anything else" }), null);
});
