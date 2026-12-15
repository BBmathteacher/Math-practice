// Device queue of unsent answers (reading-reduction plans B and C). Fake Firestore with create-only
// documents, like the Rules: writing an existing document is refused.
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
globalThis.crypto ??= crypto.webcrypto;
const outbox = require("../attempt-outbox.js");

function storage() {
  const m = new Map();
  return {getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k), key: i => [...m.keys()][i] ?? null, get length() { return m.size; }, m};
}
function fakeDb({failSet = () => null, hangFirst = false, late = false} = {}) {
  const docs = new Map(), log = {sets: 0, gets: 0}, queued = [];
  let hung = false;
  const db = {docs, log, collection: name => ({doc: id => ({
    async set(data) {
      log.sets++;
      const fail = failSet(id, data);
      if (fail) throw Object.assign(new Error(fail), {code: fail});
      if (docs.has(name + "/" + id)) throw Object.assign(new Error("denied"), {code: "permission-denied"});
      if (late && !hung) { hung = true; queued.push(() => docs.set(name + "/" + id, {...data})); return new Promise(() => {}); }
      docs.set(name + "/" + id, {...data, createdAt: "server-time"});
      if (hangFirst && !hung) { hung = true; return new Promise(() => {}); } // stored, ack lost
    },
    async get() {
      log.gets++;
      const data = docs.get(name + "/" + id);
      // Like the Rules: a missing record cannot be read (its owner is unknown).
      if (!data) throw Object.assign(new Error("denied"), {code: "permission-denied"});
      return {exists: true, data: () => data};
    }})})};
  db.deliver = () => queued.splice(0).forEach(f => f()); // the SDK sends the offline write later
  return db;
}
let clock = Date.UTC(2026, 11, 14, 3);
function answer(over = {}) {
  return {id: crypto.randomUUID(), date: "2026-12-14", materialId: "m1", materialTitle: "教材", questionId: "q" + clock,
    subject: "数学A", chapter: "c", section: "s", subunit: "u", problemNumber: "1", kind: "類題", correct: true,
    selected: 1, practiceMode: "normal", reviewKey: "", answeredAt: clock++, ...over};
}
const ctx = db => ({db, classId: "2026-a", studentEmail: "s@example.test", serverTimestamp: () => "SERVER", timeoutMs: 50});
const stored = db => [...db.docs.values()];

test("answers are kept on the device and sent five per document", async () => {
  const store = storage(), db = fakeDb(), q = outbox.open("u1", {store});
  for (let i = 0; i < 4; i++) q.add(answer());
  assert.equal(q.form(false).length, 0, "four answers do not form a batch yet");
  let r = await q.flush(ctx(db));
  assert.equal(db.log.sets, 0, "nothing is sent before five answers");
  q.add(answer());
  r = await q.flush(ctx(db));
  assert.equal(db.log.sets, 1);
  assert.equal(r.confirmed.length, 5);
  assert.equal(r.pending, 0);
  const [doc] = stored(db);
  assert.equal(doc.v, 2); assert.equal(doc.n, 5); assert.equal(doc.answers.length, 5);
  assert.deepEqual(doc.ids, doc.answers.map(a => a.id));
  assert.equal(doc.uid, "u1"); assert.equal(doc.classId, "2026-a"); assert.equal(doc.createdAt, "server-time");
  assert.ok(doc.answers.every(a => Object.keys(a).length === 15), "every answer carries all 15 fields");
  assert.equal(db.log.gets, 0, "no read before or after a new save");
  assert.equal(store.m.size, 0, "queue is removed once everything is confirmed");
});

test("fewer than five are sent at the end of practice; a date change closes a batch", async () => {
  const db = fakeDb(), q = outbox.open("u1", {store: storage()});
  q.add(answer({date: "2026-12-13"})); q.add(answer({date: "2026-12-13"}));
  q.add(answer({date: "2026-12-14"}));
  let r = await q.flush(ctx(db));
  assert.equal(r.confirmed.length, 2, "the earlier day's two answers can no longer grow and are sent");
  assert.equal(r.pending, 1);
  r = await q.flush(ctx(db), {all: true});
  assert.equal(r.confirmed.length, 1);
  assert.deepEqual(stored(db).map(d => [d.date, d.n]), [["2026-12-13", 2], ["2026-12-14", 1]]);
});

test("a reload or forced close keeps unsent answers (durable storage)", async () => {
  const store = storage();
  const first = outbox.open("u1", {store});
  first.add(answer()); first.add(answer()); first.add(answer());
  first.form(true); // a batch was formed but the tab closed before the send finished
  const again = outbox.open("u1", {store});
  assert.equal(again.count(), 3);
  assert.ok(again.rows().every(r => r.pending && r.uid === "u1"));
  const db = fakeDb();
  const r = await again.flush(ctx(db), {all: true});
  assert.equal(r.confirmed.length, 3);
  assert.equal(stored(db).length, 1, "the formed batch keeps its ID and is sent once");
});

test("a lost acknowledgement is confirmed with one read, never stored twice", async () => {
  const db = fakeDb({hangFirst: true}), q = outbox.open("u1", {store: storage()});
  for (let i = 0; i < 5; i++) q.add(answer());
  const r = await q.flush(ctx(db));
  assert.equal(r.error, null, "stored on the server although the acknowledgement never came");
  assert.equal(r.confirmed.length, 5);
  assert.equal(db.log.gets, 1, "one read confirms it");
  assert.equal(stored(db).length, 1);
});

test("a write delivered after its timeout is not stored again by the retry", async () => {
  const db = fakeDb({late: true}), q = outbox.open("u1", {store: storage()});
  for (let i = 0; i < 5; i++) q.add(answer());
  let r = await q.flush(ctx(db));
  assert.equal(r.error, "network"); assert.equal(r.pending, 5);
  db.deliver();
  r = await q.flush(ctx(db));
  assert.equal(r.error, null); assert.equal(r.confirmed.length, 5);
  assert.equal(stored(db).length, 1, "the retry was refused as a second create and confirmed by a read");
});

test("network failures keep everything in order for the next attempt", async () => {
  let offline = true;
  const db = fakeDb({failSet: () => (offline ? "unavailable" : null)}), q = outbox.open("u1", {store: storage()});
  for (let i = 0; i < 7; i++) q.add(answer());
  let r = await q.flush(ctx(db), {all: true});
  assert.equal(r.error, "network"); assert.equal(r.pending, 7);
  offline = false;
  r = await q.flush(ctx(db), {all: true});
  assert.equal(r.pending, 0);
  assert.deepEqual(stored(db).map(d => d.n), [5, 2]);
});

test("a refused save (suspended account or emergency stop) stays queued and is reported", async () => {
  const db = fakeDb({failSet: () => "permission-denied"}), q = outbox.open("u1", {store: storage()});
  q.add(answer());
  const r = await q.flush(ctx(db), {all: true});
  assert.equal(r.error, "denied");
  assert.equal(r.pending, 1);
  assert.equal(db.log.gets, 1, "checks once whether the batch already exists");
});

test("the same answer is queued once; concurrent flushes send once", async () => {
  const db = fakeDb(), q = outbox.open("u1", {store: storage()});
  const a = answer();
  q.add(a); q.add(a);
  assert.equal(q.count(), 1);
  for (let i = 0; i < 4; i++) q.add(answer());
  const [x, y] = await Promise.all([q.flush(ctx(db)), q.flush(ctx(db))]);
  assert.equal(x.confirmed.length + y.confirmed.length, 5);
  assert.equal(db.log.sets, 1);
});

test("queues of different accounts on one device never mix", async () => {
  const store = storage(), a = outbox.open("u1", {store}), b = outbox.open("u2", {store});
  a.add(answer()); a.add(answer());
  assert.equal(b.count(), 0);
  const db = fakeDb();
  await b.flush(ctx(db), {all: true});
  assert.equal(db.log.sets, 0, "another account sends nothing of u1");
  store.setItem(outbox.PREFIX + "u2", store.getItem(outbox.PREFIX + "u1")); // copied/forged entry
  assert.equal(outbox.open("u2", {store}).count(), 0, "an entry whose uid differs is ignored");
});

test("records already on the server are removed from the queue without extra reads", () => {
  const q = outbox.open("u1", {store: storage()});
  const a = answer(), b = answer();
  q.add(a); q.add(b); q.form(true);
  q.add(answer());
  assert.equal(q.reconcile(new Set([a.id, b.id])), 1);
});

test("invalid answers are refused; without device storage the queue lives in memory", () => {
  const q = outbox.open("u1", {store: storage()});
  assert.throws(() => q.add(answer({selected: "1"})));
  assert.throws(() => q.add(answer({date: "12/14"})));
  assert.throws(() => q.add(answer({id: "x"})));
  const broken = {getItem: () => null, setItem: () => { throw new Error("quota"); }, removeItem: () => {}};
  const m = outbox.open("u1", {store: broken});
  assert.equal(m.durable, false);
  m.add(answer());
  assert.equal(m.count(), 1);
});

test("expand turns both record shapes into the same per-answer rows", () => {
  const legacy = outbox.expand("L1", {uid: "u1", date: "2026-12-01", questionId: "q", correct: true});
  assert.deepEqual(legacy, [{uid: "u1", date: "2026-12-01", questionId: "q", correct: true, id: "L1"}]);
  const a = answer(), b = answer({correct: false});
  const rows = outbox.expand("B1", {uid: "u1", classId: "c", studentEmail: "e", date: "2026-12-14", v: 2, n: 2,
    ids: [a.id, b.id], answers: [a, b].map(({date, ...x}) => x), createdAt: "T"});
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map(r => [r.id, r.uid, r.classId, r.date, r.createdAt, r.batchId, r.correct]),
    [[a.id, "u1", "c", "2026-12-14", "T", "B1", true], [b.id, "u1", "c", "2026-12-14", "T", "B1", false]]);
  assert.equal(outbox.size({v: 2, answers: [1, 2, 3]}), 3);
  assert.equal(outbox.size({questionId: "q"}), 1);
});
