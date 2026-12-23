"use strict";
// 300 students, 100,000 questions, 6 years: storage, operations and list-price cost of the ways to keep learning records.
// Measured: archive-2026-12-23.json, long-2026-12-23.json. Calculated: everything else. node tests/load/archive-cost.cjs
const m = require("./archive-2026-12-23.json"), long = require("./long-2026-12-23.json"), GIB = 2 ** 30, price = {read: 0.03 / 1e5, write: 0.09 / 1e5, del: 0.01 / 1e5, storage: 0.15};
const perMonth = m.records / m.months, raw = (m.body + m.index) / m.records, arch = m.archive / m.records, docs = m.docs / m.months;
const agg = long.sizes.find(x => x.bank === "q100k" && x.records === 10000), other = month => long.bank.q100k.MB * 1e6 + m.students * (agg.stateBytes + agg.recentBytes + agg.monthBytes * month / 82); // bank and monthly figures
const SHORT = 492 + m.index / m.records; // body of the short form: dev-core tests/load/record_storage.py
const HOT = 5; // months of originals at most: 3 kept, the month being archived, 30 days of both
const ways = {
  "今のまま": {bytes: n => n * perMonth * raw, ops: 0},
  "新しい記録を短い形式に": {bytes: n => n * perMonth * SHORT, ops: 0},
  "月次圧縮＋元の記録も残す": {bytes: n => n * perMonth * raw + Math.max(0, n - 3) * perMonth * arch, ops: price.read * (perMonth + 2 * docs) + price.write * docs},
  "月次圧縮＋30日後に元を消す": {bytes: n => Math.min(n, HOT) * perMonth * raw + Math.max(0, n - 3) * perMonth * arch, ops: price.read * (2 * perMonth + 4 * docs) + price.write * docs + price.del * perMonth}};
const row = ([name, w]) => { const at = n => (w.bytes(n) + other(n)) / GIB, cost = n => Math.max(0, at(n) - 1) * price.storage + (n > 3 ? w.ops : 0); let sum = 0; for (let n = 1; n <= 72; n++) sum += cost(n);
  return {name, GiB1: +at(12).toFixed(2), GiB3: +at(36).toFixed(2), GiB6: +at(72).toFixed(2), usdMonth6: +cost(72).toFixed(3), usd6years: +sum.toFixed(1)}; };
const out = {perRecord: {raw: Math.round(raw), archive: Math.round(arch), ratio: +(raw / arch).toFixed(1)}, months: {records: Math.round(perMonth), archiveDocuments: docs, packSeconds: Math.round(m.packMs / m.months / 100) / 10, maxDocumentKB: Math.round(m.maxDoc / 1000)}, recordsPerStudent: Math.round(m.records / m.students),
  reads: {studentOldMonth: [Math.round(perMonth / m.students), 1], rebuildStudent6Years: [Math.round(m.records / m.students), 69 + Math.round(3 * perMonth / m.students)], class40Of6Years: [Math.round(m.records / m.students * 40), 40 * 69 + Math.round(40 * 3 * perMonth / m.students)]}, ways: Object.entries(ways).map(row)};
if (require.main === module) { console.log(JSON.stringify({...out, ways: undefined}, null, 1)); console.table(out.ways); }
module.exports = out;
