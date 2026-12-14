// Tracing retired trial questions to BB QUANTUM IDs (synthetic rows only).
const test = require("node:test");
const assert = require("node:assert/strict");
const {reconcile} = require("../scripts/trial-bank-reconcile.cjs");

const q = (id, text, choices, answer, status = "verified") => ({id, text, choices, answer, status});
const quantum = [q("m2-1", "式 $x^2$ を展開せよ", ["a", "b", "c", "d"], 1), q("m2-2", "別の問題", ["1", "2", "3", "4"], 0, "withdrawn"),
  q("m2-3", "同じ本文", ["p", "q", "r", "s"], 2), q("m2-4", "同じ本文", ["s", "r", "q", "p"], 1)];

test("rows without IDs are traced by content, whatever the choice order", () => {
  const trial = [{text: "式  $x^2$ を展開せよ", choices: ["d", "b", "c", "a"], answer: 1}, {text: "別の問題", choices: ["4", "3", "2", "1"], answer: 3}];
  const r = reconcile(trial, quantum);
  assert.equal(r.matchedByContent, 2);
  assert.deepEqual(r.quantumIds.map(x => x.id), ["m2-1", "m2-2"]);
  assert.deepEqual(r.statuses, {verified: 1, withdrawn: 1}, "a withdrawn QUANTUM question is reported, not hidden");
  assert.equal(r.complete, true);
});

test("rows with IDs are traced by ID and content changes are reported", () => {
  const r = reconcile([{...quantum[0]}, {...quantum[1], text: "変更された本文"}], quantum);
  assert.equal(r.matchedById, 2);
  assert.deepEqual(r.contentDiffers, ["m2-2"]);
  assert.equal(r.complete, false);
});

test("ambiguous, unmatched and duplicate trial rows are reported", () => {
  const trial = [{text: "同じ本文", choices: ["p", "q", "r", "s"], answer: 2}, {text: "同じ本文", choices: ["p", "q", "r", "s"], answer: 2},
    {text: "ない問題", choices: ["1", "2", "3", "4"], answer: 0}];
  const dupQuantum = [...quantum, q("m2-5", "同じ本文", ["p", "q", "r", "s"], 2)];
  const r = reconcile(trial, dupQuantum);
  assert.equal(r.ambiguous.length, 2);
  assert.deepEqual(r.unmatched, ["#2"]);
  assert.equal(r.trialDuplicates.sameContent, 2);
  assert.equal(r.complete, false);
  assert.ok(!JSON.stringify(r).includes("同じ本文"), "report holds IDs and counts only, no question text");
});
