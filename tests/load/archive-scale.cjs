"use strict";
// 300 students, 100,000 questions, 72 months: packs every student-month with attempt-archive.js, checks it, and measures
// size and time. node tests/load/archive-scale.cjs OUT.json [students] [months] [shard/of]
const fs = require("node:fs"), Z = require("../../attempt-archive.js"), F = require("../fixtures/attempt-records.cjs");
const [out, S = "300", M = "72", part = "0/1"] = process.argv.slice(2), [shard, of] = part.split("/").map(Number), b = s => Buffer.byteLength(s) + 1;
// Firestore's documented storage size: names + values + 32; index entries as declared in firestore.indexes.json.
const val = v => v === null || typeof v === "boolean" ? 1 : typeof v === "number" ? 8 : typeof v === "string" ? b(v) : v.toMillis ? 8 : Array.isArray(v) ? v.reduce((n, x) => n + val(x), 0) : Object.entries(v).reduce((n, [k, x]) => n + b(k) + val(x), 0);
const COL = b("mathPracticeAttempts"), rawBytes = r => { const name = COL + b(r.id) + 16, d = r.data, u = b(d.uid), c = b(d.classId), t = 8, day = 11, single = (f, v) => name + COL + b(f) + v + 32, multi = v => name + v + 32;
  return [name + val(d) + 32, single("uid", u) + single("classId", c) + single("date", day) + single("createdAt", t) + multi(u + t) + multi(c + day) + multi(c + t) + multi(c + u + t)]; };
(async () => {
  const questions = F.bank(100000), t = {records: 0, answers: 0, body: 0, index: 0, archive: 0, docs: 0, packMs: 0, unpackMs: 0, maxDoc: 0, maxUnpackMs: 0, studentMonths: 0}, START = Date.UTC(2027, 3, 1);
  for (let s = shard; s < Number(S); s += of) {
    const months = new Map(); for (const r of F.student("student-" + String(s).padStart(20, "0"), "2027-" + s % 8, questions, {start: START, days: Math.round(Number(M) * 30.44), seed: 1000 + s})) { const k = r.data.date.slice(0, 7); (months.get(k) || months.set(k, []).get(k)).push(r); }
    for (const [month, list] of months) {
      for (const r of list) { const [x, y] = rawBytes(r); t.body += x; t.index += y; t.records++; t.answers += r.data.n; }
      let a = performance.now(); const parts = await Z.pack(list); t.packMs += performance.now() - a; t.studentMonths++;
      for (const p of parts) { const name = b("mpAttemptArchives") + 45 + 16, size = name + p.data.length + 330 + 2 * (name + 60 + 32); // fields uid, month, part, n, answers, classes, digest, createdAt; two index entries
        a = performance.now(); const back = await Z.unpack(p.data), ms = performance.now() - a; if (back.length !== p.n) throw Error("differs"); t.unpackMs += ms; t.maxUnpackMs = Math.max(t.maxUnpackMs, ms); t.archive += size; t.docs++; t.maxDoc = Math.max(t.maxDoc, p.data.length); }
    }
  }
  fs.writeFileSync(out, JSON.stringify(t)); console.log(JSON.stringify(t));
})();
