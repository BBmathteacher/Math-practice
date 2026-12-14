#!/usr/bin/env node
// Reconciles a retired public trial file (trial-questions.json / trial-math2.json, as kept in git history) with
// an export of BB QUANTUM's question rows, so that every trial question can be traced to a QUANTUM question ID
// and its verification status before the files are dropped from the public tree.
//
//   git show main:trial-math2.json > /private/dir/trial-math2.json        # never inside the repository
//   node scripts/trial-bank-reconcile.cjs /private/dir/trial-math2.json /private/dir/quantum-rows.json > report.json
//
// quantum-rows.json: JSON array of {id, text, choices, answer, status?, originalId?, kind?} (any QUANTUM export
// with these fields). Matching: by id when the trial row has one (数学A), otherwise by content — normalised text,
// the set of choices and the correct choice (数学Ⅱ rows have no id). Prints counts and IDs only: no question text.
"use strict";
const fs = require("node:fs");

const norm = s => String(s ?? "").normalize("NFKC").replace(/\s+/g, "");
const correct = q => norm(Array.isArray(q.choices) ? q.choices[Number(q.answer)] : "");
const contentKey = q => JSON.stringify([norm(q.text), [...(q.choices || [])].map(norm).sort(), correct(q)]);
const problemKey = q => JSON.stringify([norm(q.text), correct(q)]); // same question, other distractors

function reconcile(trial, quantum) {
  const byId = new Map(quantum.map(q => [String(q.id), q]));
  const byContent = new Map();
  for (const q of quantum) {
    const k = contentKey(q);
    if (!byContent.has(k)) byContent.set(k, []);
    byContent.get(k).push(q);
  }
  const report = {trialRows: trial.length, quantumRows: quantum.length, matchedById: 0, matchedByContent: 0,
    ambiguous: [], unmatched: [], contentDiffers: [], statuses: {}, trialDuplicates: {sameContent: 0, sameProblem: 0},
    quantumIds: []};
  const seenContent = new Map(), seenProblem = new Map();
  trial.forEach((row, index) => {
    const label = row.id ?? "#" + index;
    seenContent.set(contentKey(row), (seenContent.get(contentKey(row)) || 0) + 1);
    seenProblem.set(problemKey(row), (seenProblem.get(problemKey(row)) || 0) + 1);
    let match = null;
    if (row.id != null && byId.has(String(row.id))) {
      match = byId.get(String(row.id));
      report.matchedById++;
      if (contentKey(match) !== contentKey(row)) report.contentDiffers.push(label);
    } else {
      const found = byContent.get(contentKey(row)) || [];
      if (found.length === 1) { match = found[0]; report.matchedByContent++; }
      else if (found.length > 1) { report.ambiguous.push({row: label, candidates: found.map(q => q.id)}); return; }
    }
    if (!match) { report.unmatched.push(label); return; }
    const status = match.status ?? "unknown";
    report.statuses[status] = (report.statuses[status] || 0) + 1;
    report.quantumIds.push({row: label, id: match.id});
  });
  for (const n of seenContent.values()) if (n > 1) report.trialDuplicates.sameContent += n;
  for (const n of seenProblem.values()) if (n > 1) report.trialDuplicates.sameProblem += n;
  report.complete = report.unmatched.length === 0 && report.ambiguous.length === 0 && report.contentDiffers.length === 0;
  return report;
}

if (require.main === module) {
  const [trialPath, quantumPath] = process.argv.slice(2);
  if (!trialPath || !quantumPath) { console.error("usage: trial-bank-reconcile.cjs TRIAL.json QUANTUM_ROWS.json"); process.exit(2); }
  const report = reconcile(JSON.parse(fs.readFileSync(trialPath, "utf8")), JSON.parse(fs.readFileSync(quantumPath, "utf8")));
  console.log(JSON.stringify(report, null, 1));
  process.exit(report.complete ? 0 : 1);
}
module.exports = {reconcile};
