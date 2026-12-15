/* Monthly checkpoints of learning state (design for three years of use). Pure functions: nothing here reads,
 * writes or deletes data, and raw learning records stay the record of truth (their deletion is not approved).
 *
 * A checkpoint for a student holds, after every answer dated up to `throughDate`:
 *  - review: the exact 苦手克服 / 間隔反復 state of each question family (same shape as
 *    MathPracticeReviewState.project), so the state can be continued with later answers only;
 *  - months: answer/correct counts per day, unit and mode for each month (学習カルテ totals are sums).
 * resume(checkpoint, later answers) equals project(all answers) — tests/learning-monthly.test.cjs checks this
 * on random histories. A record dated within a checkpoint but sent later (a device queue can hold answers for
 * up to 400 days) makes that checkpoint stale: it is rebuilt from the raw records, which are kept. */
(function (root) {
  "use strict";
  const keyOf = q => JSON.stringify([q.materialId, q.originalId || q.problemNumber || q.id]);
  const valid = (h, uid) => h && h.uid === uid && h.id && h.date && typeof h.correct === "boolean";

  function freshState() {
    return {weak: {active: false, progress: 0, lastWrong: null, seed: null, used: [], lastDay: null, partial: []},
      spaced: {first: null, completed: {}}};
  }
  function clone(s) { return JSON.parse(JSON.stringify(s)); }

  // Continues one family's state with answers of later days, exactly as MathPracticeReviewState.project does.
  function foldFamily(state, key, hs) {
    const s = clone(state), days = new Map(), used = new Set(s.weak.used);
    const completed = new Map(Object.entries(s.spaced.completed).map(([k, v]) => [k, new Set(v)]));
    for (const h of hs) {
      if (!days.has(h.date)) days.set(h.date, []);
      days.get(h.date).push(h);
      if (!h.practiceMode || h.practiceMode === "normal") { if (!s.spaced.first || h.date < s.spaced.first) s.spaced.first = h.date; }
      if (h.practiceMode === "spaced" && h.reviewKey) {
        if (!completed.has(h.reviewKey)) completed.set(h.reviewKey, new Set());
        completed.get(h.reviewKey).add(h.questionId);
      }
    }
    const w = s.weak;
    for (const [day, rs] of [...days].sort((a, b) => a[0].localeCompare(b[0]))) {
      const wrong = rs.filter(h => !h.correct), weak = rs.filter(h => h.practiceMode === "weak" && h.reviewKey === "weak3:" + key);
      weak.forEach(h => used.add(h.questionId));
      if (wrong.length) { w.active = true; w.progress = 0; w.lastWrong = day; w.seed = wrong[wrong.length - 1].questionId; }
      else if (w.active && new Set(weak.map(h => h.questionId)).size >= 2) { w.progress++; if (w.progress >= 3) w.active = false; }
    }
    if (days.size) {
      const lastDay = [...days.keys()].sort().pop();
      if (!w.lastDay || lastDay >= w.lastDay) {
        w.lastDay = lastDay;
        w.partial = days.get(lastDay).filter(h => h.practiceMode === "weak" && h.reviewKey === "weak3:" + key)
          .map(h => ({questionId: h.questionId, correct: h.correct}));
      }
    }
    w.used = [...used];
    s.spaced.completed = Object.fromEntries([...completed].map(([k, v]) => [k, [...v]]));
    return s;
  }

  function groupFamilies(rows, questions, uid, seen) {
    const byId = new Map(questions.map(q => [q.id, q])), groups = new Map();
    for (const h of rows) {
      if (!valid(h, uid) || seen.has(h.id)) continue;
      seen.add(h.id);
      const q = byId.get(h.questionId);
      if (!q) continue;
      const key = keyOf(q);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(h);
    }
    return groups;
  }
  function count(map, key, h) {
    const v = map[key] || (map[key] = {attempts: 0, correct: 0, free: 0});
    v.attempts++; v.correct += h.correct ? 1 : 0; v.free += !h.practiceMode || h.practiceMode === "normal" ? 1 : 0;
  }
  function addMonths(months, rows, uid) {
    for (const h of rows) {
      if (!valid(h, uid)) continue;
      const m = months[h.date.slice(0, 7)] || (months[h.date.slice(0, 7)] = {days: {}, units: {}, modes: {}, total: {attempts: 0, correct: 0, free: 0}});
      count(m.days, h.date, h); count(m.modes, h.practiceMode || "normal", h);
      count(m.units, JSON.stringify([h.subject || "", h.chapter || "", h.section || "", h.subunit || ""]), h);
      m.total.attempts++; m.total.correct += h.correct ? 1 : 0; m.total.free += !h.practiceMode || h.practiceMode === "normal" ? 1 : 0;
    }
    return months;
  }

  // State after every answer dated up to throughDate (YYYY-MM-DD, normally the last day of a month).
  function checkpoint(rows, questions, uid, throughDate) {
    const upto = rows.filter(h => h && h.date <= throughDate);
    return resume({uid, throughDate, review: {}, months: {}, ids: 0}, upto, questions, {throughDate});
  }
  // Continues a checkpoint with later answers (dated after its throughDate). Returns a checkpoint.
  function resume(cp, rows, questions, {throughDate = cp.throughDate} = {}) {
    const uid = cp.uid, seen = new Set();
    const later = rows.filter(h => valid(h, uid) && h.date <= throughDate);
    const dedup = [];
    for (const h of later) if (!seen.has(h.id)) { seen.add(h.id); dedup.push(h); }
    const groups = groupFamilies(dedup, questions, uid, new Set());
    const review = {...cp.review};
    for (const [key, hs] of groups) review[key] = foldFamily(review[key] || freshState(), key, hs);
    const months = addMonths(clone(cp.months), dedup, uid);
    return {uid, throughDate, review, months, ids: cp.ids + dedup.length};
  }
  // Same shape as MathPracticeReviewState.project(rows, questions, uid).
  function states(cp) {
    return Object.entries(cp.review).map(([key, s]) => ({uid: cp.uid, key, weak: s.weak, spaced: s.spaced}));
  }
  // A record dated within the checkpoint but not counted in it (sent late) makes the checkpoint stale.
  function stale(cp, rows) { return rows.some(h => valid(h, cp.uid) && h.date <= cp.throughDate); }
  // Total of all months (学習カルテ).
  function totals(cp) {
    const t = {attempts: 0, correct: 0, free: 0};
    for (const m of Object.values(cp.months)) { t.attempts += m.total.attempts; t.correct += m.total.correct; t.free += m.total.free; }
    return t;
  }
  const api = {checkpoint, resume, states, stale, totals};
  root.MathPracticeMonthly = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
