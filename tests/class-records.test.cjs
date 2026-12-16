// Teachers' class status reads only records created since the device last read the class (plan D).
const test = require("node:test");
const assert = require("node:assert/strict");
const records = require("../class-records.js");

function storage() {
  const m = new Map();
  return {getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k), key: i => [...m.keys()][i] ?? null, get length() { return m.size; }};
}
const ts = ms => ({toMillis: () => ms});
const Timestamp = {fromMillis: ts};
function fakeDb(rows) {
  // rows: [{id, data}] in the class; supports where(field, op, value), orderBy, limit, startAfter.
  const log = {queries: 0, docs: 0};
  const make = (filters = [], order = null, lim = Infinity, after = null) => ({
    where: (f, op, v) => make([...filters, [f, op, v]], order, lim, after),
    orderBy: f => make(filters, f, lim, after),
    limit: n => make(filters, order, n, after),
    startAfter: d => make(filters, order, lim, d),
    async get() {
      const val = (r, f) => (f === "createdAt" ? r.data.createdAt.toMillis() : r.data[f]);
      let out = rows.filter(r => filters.every(([f, op, v]) => {
        const x = val(r, f), y = v?.toMillis ? v.toMillis() : v;
        return op === "==" ? x === y : op === ">=" ? x >= y : true;
      }));
      out.sort((a, b) => (val(a, order) < val(b, order) ? -1 : val(a, order) > val(b, order) ? 1 : a.id.localeCompare(b.id)));
      if (after) out = out.slice(out.findIndex(r => r.id === after.id) + 1);
      out = out.slice(0, lim);
      log.queries++; log.docs += out.length;
      return {size: out.length, docs: out.map(r => ({id: r.id, data: () => r.data}))};
    }});
  return {log, collection: () => make()};
}
let t = 1_000_000;
const batch = (id, uid, date, correct) => ({id, data: {classId: "c1", uid, date, v: 2, createdAt: ts(t += 600_000),
  answers: correct.map(c => ({correct: c}))}});
const legacy = (id, uid, date, correct) => ({id, data: {classId: "c1", uid, date, correct, createdAt: ts(t += 600_000)}});

test("first view reads the range; later views read only new records", async () => {
  const rows = [legacy("L1", "s1", "2026-12-13", true), batch("B1", "s1", "2026-12-14", [true, false, true, true, true]),
    batch("B2", "s2", "2026-12-14", [false])];
  const db = fakeDb(rows), store = storage(), ctx = {db, uid: "t1", classId: "c1", Timestamp, store};
  let r = await records.sync(ctx, "2026-12-13");
  assert.equal(r.stats.mode, "full");
  assert.equal(r.stats.reads, 3);
  let s = records.summarize(r.cache, "2026-12-13", "2026-12-14");
  assert.deepEqual(s.byUid.get("s1"), {n: 6, ok: 5, last: "2026-12-14"});
  assert.deepEqual(s.byUid.get("s2"), {n: 1, ok: 0, last: "2026-12-14"});
  assert.equal(s.total, 7);

  t += 3_600_000;
  rows.push(batch("B3", "s2", "2026-12-14", [true, true]));
  rows.push(batch("B4", "s1", "2026-12-10", [true])); // queued offline for days, sent now with its own date
  r = await records.sync(ctx, "2026-12-14");
  assert.equal(r.stats.mode, "diff");
  assert.equal(r.stats.reads, 3, "the two new records, plus the last one read before (5-minute overlap)");
  s = records.summarize(r.cache, "2026-12-14", "2026-12-14");
  assert.deepEqual(s.byUid.get("s2"), {n: 3, ok: 2, last: "2026-12-14"});
  assert.equal(records.summarize(r.cache, "2026-12-10", "2026-12-10").total, 1, "late record kept under its date");

  r = await records.sync(ctx, "2026-12-14");
  assert.equal(r.stats.reads, 1, "nothing new: only the last record (5-minute overlap) is read again");
});

test("records around the previous read are read again, never missed", async () => {
  const rows = [batch("B1", "s1", "2026-12-14", [true])];
  const db = fakeDb(rows), ctx = {db, uid: "t1", classId: "c1", Timestamp, store: storage()};
  await records.sync(ctx, "2026-12-14");
  rows.push({id: "B0", data: {...rows[0].data, createdAt: ts(rows[0].data.createdAt.toMillis() - 1000), answers: [{correct: false}]}});
  const r = await records.sync(ctx, "2026-12-14");
  assert.equal(records.summarize(r.cache, "2026-12-14", "2026-12-14").total, 2);
});

test("an earlier start date than the device holds reads that range again", async () => {
  const rows = [legacy("L1", "s1", "2026-12-01", true), legacy("L2", "s1", "2026-12-14", false)];
  const db = fakeDb(rows), ctx = {db, uid: "t1", classId: "c1", Timestamp, store: storage()};
  await records.sync(ctx, "2026-12-14");
  const r = await records.sync(ctx, "2026-12-01");
  assert.equal(r.stats.mode, "full");
  assert.equal(records.summarize(r.cache, "2026-12-01", "2026-12-14").total, 2);
});

test("device copies are per teacher and class, hold counts only, and are cleared together", async () => {
  const store = storage(), rows = [batch("B1", "s1", "2026-12-14", [true])];
  await records.sync({db: fakeDb(rows), uid: "t1", classId: "c1", Timestamp, store}, "2026-12-14");
  assert.equal(records.load("t2", "c1", store), null);
  assert.equal(records.load("t1", "c2", store), null);
  const saved = JSON.stringify(records.load("t1", "c1", store));
  assert.ok(!/@|questionId|text/.test(saved), "no e-mail or question data on the device");
  records.clearAll(store);
  assert.equal(records.load("t1", "c1", store), null);
});

test("analysis groups answers by day and unit without question text", () => {
  const docs = {
    a: records.compact({uid: "s1", date: "2026-12-15", v: 2, createdAt: ts(1), answers: [
      {subject: "数学Ⅱ", subunit: "整式の除法", correct: true}, {subject: "数学Ⅱ", subunit: "整式の除法", correct: false},
      {subject: "数学A", subunit: "順列", correct: false}]}),
    b: records.compact({uid: "s2", date: "2026-12-16", subject: "数学A", subunit: "順列", correct: false, createdAt: ts(2)}),
    c: records.compact({uid: "s2", date: "2026-12-10", subject: "数学A", subunit: "順列", correct: true, createdAt: ts(3)})
  };
  const cache = {docs, from: "2026-12-01"};
  const a = records.analyze(cache, "2026-12-14", "2026-12-16");
  assert.equal(a.people, 2);
  assert.deepEqual([...a.days.keys()].sort(), ["2026-12-15", "2026-12-16"]);
  assert.equal(a.units.get("数学A｜順列").n, 2);
  assert.equal(a.units.get("数学A｜順列").ok, 0);
  assert.equal(a.units.get("数学Ⅱ｜整式の除法").byUid.get("s1").ok, 1);
  const weak = records.weakUnits(a.units, 1);
  assert.equal(weak[0].label, "数学A｜順列");
  assert.equal(records.analyze(cache, "2026-12-01", "2026-12-31", "s2").units.get("数学A｜順列").n, 2);
  assert.ok(!JSON.stringify(docs).includes("text"));
});
