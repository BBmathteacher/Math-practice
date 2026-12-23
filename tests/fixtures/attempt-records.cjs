"use strict";
// Synthetic learning records in the form the app writes (attempt-outbox.js), plus the older forms.
const crypto = require("node:crypto"), DAY = 86400000;
const time = (s, ns = 0) => ({seconds: s, nanoseconds: ns, toMillis: () => s * 1000 + Math.floor(ns / 1e6)});
const jst = ms => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);
function rng(seed) { let x = seed >>> 0; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
const uuid = r => { const h = Array.from({length: 32}, () => "0123456789abcdef"[Math.floor(r() * 16)]).join(""); return h.slice(0, 8) + "-" + h.slice(8, 12) + "-4" + h.slice(13, 16) + "-a" + h.slice(17, 20) + "-" + h.slice(20); };
// A bank of `size` questions: 60 materials, about 40 questions a unit, 5 versions of an original.
function bank(size) {
  const subjects = ["数学Ⅰ", "数学A", "数学Ⅱ", "数学B", "数学Ⅲ", "数学C"], out = [];
  for (let i = 0; i < size; i++) { const u = Math.floor(i / 40), m = u % 60;
    out.push({id: `bbqx-m${m}-u${u}-${String(i).padStart(6, "0")}`, materialId: `bbqx-m${m}-std`, originalId: "O" + Math.floor(i / 5), answer: i * 7 % 4, materialTitle: `合成の章${m}（${subjects[m % 6]}・標準）`, subject: subjects[m % 6], chapter: "合成の章" + m, section: "合成の節" + u % 9, subunit: "合成の単元名" + u, problemNumber: "類題 " + (i % 40 + 1), kind: "類題"}); }
  return out;
}
// Records of one student over `days` days from `start` (ms): perDay records of up to 5 answers on 20 days a month.
function student(uid, classId, questions, {start, days, perDay = 6, seed = 1, odd = 0}) {
  const r = rng(seed), out = [], past = [];
  for (let d = 0; d < days; d++) { if (r() > 2 / 3) continue;
    for (let k = 0; k < perDay; k++) {
      const at = start + d * DAY + 8 * 3600000 + k * 900000 + Math.floor(r() * 600000), base = Math.floor(r() * questions.length / 40) * 40, mode = ["normal", "normal", "normal", "weekly", "weak", "spaced"][Math.floor(r() * 6)];
      const late = r() < 0.02 ? Math.floor(r() * 20) * DAY : 1500, made = at + 240000 + late, answers = [];
      for (let i = 0; i < 5; i++) { const q = (mode === "weak" || mode === "spaced") && past.length ? past[Math.floor(r() * past.length)] : questions[base + Math.floor(r() * 40)] || questions[0], selected = r() < 0.7 ? q.answer : Math.floor(r() * 4); past.push(q); if (past.length > 300) past.shift();
        answers.push({id: uuid(r), materialId: q.materialId, materialTitle: q.materialTitle, questionId: q.id, subject: q.subject, chapter: q.chapter, section: q.section, subunit: q.subunit, problemNumber: q.problemNumber, kind: q.kind, correct: selected === q.answer, selected, practiceMode: mode,
          reviewKey: mode === "weak" ? "weak3:" + JSON.stringify([q.materialId, q.originalId]) : mode === "spaced" ? q.materialId + "|" + q.originalId + "|" + jst(at - 3 * DAY) + "|3" : "", answeredAt: at + i * 45000}); }
      let rec = {id: uuid(r), data: {uid, classId, studentEmail: uid + "@example.invalid", date: jst(at), v: 2, n: 5, ids: answers.map(a => a.id), answers, createdAt: time(Math.floor(made / 1000), Math.floor(r() * 1e6) * 1000)}};
      if (r() < odd) { const {id, answeredAt, ...one} = answers[0], kind = Math.floor(r() * 5); // forms the columns do not cover
        if (kind === 0) rec.data = {uid, classId, date: rec.data.date, ...one, createdAt: rec.data.createdAt};
        if (kind === 1) rec.data.note = {深い: [1.5, null, true, time(5, 7000)]};
        if (kind === 2) rec.id = "legacy_" + uid + "_" + d + "_" + k;
        if (kind === 3) delete rec.data.studentEmail;
        if (kind === 4) rec.data.answers[2].problemNumber = 12; }
      out.push(rec);
    } }
  return out;
}
module.exports = {bank, student, time, jst, DAY};
