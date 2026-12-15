// Batched records and monthly checkpoints must not change 苦手克服, 間隔反復, 学習カルテ, class status or
// migration results. Random synthetic histories (no real student data).
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
require("../learning-aggregate.js");
require("../learning-review-state.js");
require("../learning-migration-preview.js");
const monthly = require("../learning-monthly.js");
const outbox = require("../attempt-outbox.js");

function rng(seed) { let x = seed >>> 0; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const questions = [];
for (const m of ["m1", "m2"]) for (const o of ["1", "2", "3"]) for (let v = 0; v < 4; v++)
  questions.push({id: `${m}-${o}-${v}`, materialId: m, originalId: o});
const family = q => JSON.stringify([q.materialId, q.originalId]);

function history(seed, uid = "u1", days = 120) {
  const r = rng(seed), rows = [];
  let t = Date.UTC(2026, 3, 1);
  for (let d = 0; d < days; d++) {
    const date = new Date(Date.UTC(2026, 3, 1) + d * 86400000).toISOString().slice(0, 10);
    const n = Math.floor(r() * 4);
    for (let i = 0; i < n; i++) {
      const q = questions[Math.floor(r() * questions.length)];
      const mode = ["normal", "normal", "normal", "spaced", "retry", "daily5"][Math.floor(r() * 6)];
      rows.push({id: crypto.randomUUID(), uid, classId: "c1", studentEmail: "s@example.invalid", date,
        materialId: q.materialId, materialTitle: "教材", questionId: q.id, subject: "数学A", chapter: "c",
        section: "s", subunit: "u" + q.originalId, problemNumber: q.originalId, kind: "類題", correct: r() < 0.9,
        selected: Math.floor(r() * 4), practiceMode: mode,
        reviewKey: mode === "weak" ? "weak3:" + family(q) : mode === "spaced" ? `k${q.originalId}-${d % 7}` : "",
        answeredAt: (t += 60000 + Math.floor(r() * 3600000))});
    }
    // 苦手克服 practice: two different questions of one family answered correctly in weak mode, so the
    // three-day progress rule is exercised (and completed) regularly.
    if (r() < 0.5) {
      const base = Math.floor(r() * 6) * 4;
      for (const v of [0, 1]) {
        const q = questions[base + v];
        rows.push({id: crypto.randomUUID(), uid, classId: "c1", studentEmail: "s@example.invalid", date,
          materialId: q.materialId, materialTitle: "教材", questionId: q.id, subject: "数学A", chapter: "c", section: "s",
          subunit: "u" + q.originalId, problemNumber: q.originalId, kind: "類題", correct: r() < 0.95, selected: 0,
          practiceMode: "weak", reviewKey: "weak3:" + family(q), answeredAt: (t += 60000)});
      }
    }
  }
  return rows;
}
// The same answers stored as legacy documents (one each) and as batches (≤5, one date), then read back.
function stores(rows) {
  const legacy = rows.map(({answeredAt, ...h}, i) => ({id: h.id, data: {...h, createdAt: {toMillis: () => answeredAt}}}));
  const batches = [];
  for (let i = 0; i < rows.length;) {
    const date = rows[i].date, part = [];
    while (i < rows.length && part.length < 5 && rows[i].date === date) part.push(rows[i++]);
    const answers = part.map(({uid, classId, studentEmail, date: _, ...a}) => a);
    batches.push({id: crypto.randomUUID(), data: {uid: part[0].uid, classId: "c1", studentEmail: "s@example.invalid",
      date, v: 2, n: part.length, ids: answers.map(a => a.id), answers, createdAt: {toMillis: () => part.at(-1).answeredAt + 5000}}});
  }
  const read = docs => docs.flatMap(d => outbox.expand(d.id, d.data)).sort(outbox.byAnswerTime);
  return {legacy: read(legacy), batched: read(batches), docs: {legacy: legacy.length, batched: batches.length}};
}
const APP_FIELDS = ["id", "uid", "classId", "date", "materialId", "materialTitle", "questionId", "subject", "chapter",
  "section", "subunit", "problemNumber", "kind", "correct", "selected", "practiceMode", "reviewKey"];
const pick = rows => rows.map(h => Object.fromEntries(APP_FIELDS.map(k => [k, h[k]])));
// Arrays inside review states are sets; compare them order-insensitively.
const norm = v => Array.isArray(v) ? v.map(norm).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map(k => [k, norm(v[k])])) : v;

test("batched records give every feature the same rows, in the same order, as one-answer records", () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const {legacy, batched, docs} = stores(history(seed));
    assert.deepEqual(pick(batched), pick(legacy), "same answers, fields and order (苦手克服・間隔反復・解き直し・カルテ・連続日数 read these)");
    assert.ok(docs.batched <= Math.ceil(docs.legacy / 5) + 120, "about one fifth of the documents");
    assert.deepEqual(MathPracticeAggregate.aggregate(batched), MathPracticeAggregate.aggregate(legacy), "カルテ totals");
    assert.deepEqual(MathPracticeReviewState.project(batched, questions, "u1"), MathPracticeReviewState.project(legacy, questions, "u1"),
      "苦手克服・間隔反復 state");
    assert.deepEqual(MathPracticeMigration.preview(batched, questions).report, MathPracticeMigration.preview(legacy, questions).report,
      "migration reconciliation");
  }
});

test("a batch sent days late (offline device) keeps the answers in the order they were given", () => {
  const rows = history(9, "u1", 10);
  const late = rows.filter(h => h.date === "2026-04-03");
  const {batched} = stores(rows);
  // Server time of the late batch is after everything else; answer order must not change.
  const docs = [{id: "late", data: {uid: "u1", classId: "c1", date: "2026-04-03", v: 2, n: late.length,
    ids: late.map(a => a.id), answers: late, createdAt: {toMillis: () => Date.UTC(2027, 0, 1)}}}];
  const mixed = [...batched.filter(h => h.date !== "2026-04-03"), ...docs.flatMap(d => outbox.expand(d.id, d.data))]
    .sort(outbox.byAnswerTime);
  assert.deepEqual(mixed.map(h => h.id), batched.map(h => h.id));
});

test("monthly checkpoint + later answers equals the full history (review state and カルテ totals)", () => {
  let progressed = 0, completed = 0;
  for (const seed of [11, 12, 13, 14, 15, 16]) {
    const rows = history(seed).sort(outbox.byAnswerTime);
    for (const st of MathPracticeReviewState.project(rows, questions, "u1")) {
      if (st.weak.progress > 0) progressed++;
      if (st.weak.lastWrong && !st.weak.active) completed++;
    }
    for (const through of ["2026-04-30", "2026-05-31", "2026-06-30"]) {
      const cp = monthly.checkpoint(rows, questions, "u1", through);
      const later = rows.filter(h => h.date > through);
      const resumed = monthly.resume(cp, later, questions, {throughDate: "9999-12-31"});
      const full = MathPracticeReviewState.project(rows, questions, "u1");
      assert.deepEqual(norm(monthly.states(resumed)), norm(full), `review state after ${through}, seed ${seed}`);
      const agg = MathPracticeAggregate.aggregate(rows)[0];
      assert.deepEqual(monthly.totals(resumed), agg.total, "カルテ totals");
      const daySum = Object.values(resumed.months).reduce((n, m) => n + Object.values(m.days).reduce((x, v) => x + v.attempts, 0), 0);
      assert.equal(daySum, rows.length);
      assert.equal(resumed.ids, rows.length, "every answer counted once");
    }
  }
  assert.ok(progressed > 0 && completed > 0, `weak-point progress exercised (${progressed} in progress, ${completed} completed)`);
});

test("a record dated inside a checkpoint but sent later marks it stale (rebuild from raw records)", () => {
  const rows = history(21);
  const cp = monthly.checkpoint(rows, questions, "u1", "2026-05-31");
  assert.equal(monthly.stale(cp, rows.filter(h => h.date > "2026-05-31")), false);
  assert.equal(monthly.stale(cp, [{...rows[0], id: crypto.randomUUID()}]), true);
});

test("checkpoints never mix students", () => {
  const a = history(31, "u1", 40), b = history(32, "u2", 40);
  const cp = monthly.checkpoint([...a, ...b], questions, "u1", "2026-04-30");
  const full = MathPracticeReviewState.project(a, questions, "u1");
  const resumed = monthly.resume(cp, [...a, ...b].filter(h => h.date > "2026-04-30"), questions, {throughDate: "9999-12-31"});
  assert.deepEqual(norm(monthly.states(resumed)), norm(full));
  assert.equal(monthly.totals(resumed).attempts, a.length);
});
