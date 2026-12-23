const test = require("node:test"), assert = require("node:assert");
const cache = require("../history-cache.js");
function memory() {
  const m = new Map();
  return {getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k),
    key: i => [...m.keys()][i] ?? null, get length() { return m.size; }, map: m};
}
const ts = ms => ({toMillis: () => ms});
const row = (id, uid, ms, extra = {}) => ({id, uid, createdAt: ts(ms), date: "2026-12-14", questionId: "q", correct: true, ...extra});

test("round trip keeps own records and the newest cursor", () => {
  const s = memory();
  assert.ok(cache.save("u1", [row("b", "u1", 2000), row("a", "u1", 1000), row("x", "u2", 9000)], s));
  const {rows, cursor} = cache.load("u1", s);
  assert.deepEqual(rows.map(r => r.id), ["a", "b"]);
  assert.equal(cursor, 2000);
  assert.equal(rows[1].createdAt.toMillis(), 2000);
});
test("drops derived and unknown fields", () => {
  const s = memory();
  cache.save("u1", [row("a", "u1", 1, {questionText: "本文", studentEmail: "x@example.invalid", extra: 1})], s);
  const [r] = cache.load("u1", s).rows;
  assert.equal(r.questionText, undefined); assert.equal(r.studentEmail, undefined); assert.equal(r.extra, undefined);
});
test("another account on the same device sees nothing", () => {
  const s = memory();
  cache.save("u1", [row("a", "u1", 1)], s);
  assert.deepEqual(cache.load("u2", s), {rows: [], cursor: null});
});
test("tampered or corrupt entries are ignored", () => {
  const s = memory();
  s.setItem(cache.PREFIX + "u1", "{not json");
  assert.deepEqual(cache.load("u1", s), {rows: [], cursor: null});
  s.setItem(cache.PREFIX + "u1", JSON.stringify({uid: "u2", rows: [{id: "a", uid: "u1", createdAtMillis: 1}]}));
  assert.deepEqual(cache.load("u1", s), {rows: [], cursor: null});
});
test("records without a server timestamp are not cached", () => {
  const s = memory();
  cache.save("u1", [{id: "p", uid: "u1", createdAt: null}], s);
  assert.equal(cache.load("u1", s).rows.length, 0);
});
test("clearAll removes only this app's entries", () => {
  const s = memory();
  cache.save("u1", [row("a", "u1", 1)], s); s.setItem("other", "1");
  cache.clearAll(s);
  assert.equal(s.getItem(cache.PREFIX + "u1"), null); assert.equal(s.getItem("other"), "1");
});
test("quota failure removes the entry instead of keeping a partial one", () => {
  const s = memory(); s.setItem(cache.PREFIX + "u1", "old");
  s.setItem = () => { throw new Error("QuotaExceededError"); };
  assert.equal(cache.save("u1", [row("a", "u1", 1)], s), false);
  assert.equal(s.map.has(cache.PREFIX + "u1"), false);
});

test("sign-out leaves nothing personal except work the server has not received", () => {
  const s = memory(), tab = memory(), now = Date.now();
  cache.save("u1", [row("a", "u1", 1)], s);
  s.setItem("mp-class-records-v2:t1:c1", "{}"); s.setItem("mp-weekly-claim:x", "{}");
  s.setItem("mp-review-done:u1:d", "{}"); s.setItem("mp-review-hist:u1:d", "1"); s.setItem("mp-review-scope:t1", "[]");
  s.setItem("math-practice-weekly2:u1:e:all", JSON.stringify({started: now, saved: true, result: {}}));
  s.setItem("math-practice-weekly2:u1:old:all", JSON.stringify({started: now - 40 * 86400000}));
  s.setItem("mp-review-run:u1:old", JSON.stringify({startedAt: now - 40 * 86400000}));
  tab.setItem("mp-staff-groups:t1", "{}"); tab.setItem("mp-staff-class", "c1");
  // Not received by the server yet.
  s.setItem("mp-outbox-v1:u1", "[]"); s.setItem("math-practice-weekly2:u1:now:all", JSON.stringify({started: now}));
  s.setItem("mp-review-run:u1:now", JSON.stringify({startedAt: now}));
  cache.clearAll(s, tab);
  assert.deepEqual([...s.map.keys()].sort(), ["math-practice-weekly2:u1:now:all", "mp-outbox-v1:u1", "mp-review-run:u1:now"]);
  assert.equal(tab.map.size, 0);
});

test("recent answers of the monthly state are kept apart from a full history", () => {
  const s = memory();
  cache.save("u1", [row("a", "u1", 1000)], s); cache.save("u1", [row("b", "u1", 2000)], s, "2026-10-31");
  assert.deepEqual([...s.map.keys()], ["mp-history-v2:u1"], "older code cannot take them for the full history");
  assert.equal(cache.load("u1", s).through, "2026-10-31");
  cache.save("u1", [row("a", "u1", 1000)], s); assert.equal(cache.load("u1", s).through, undefined);
  cache.save("u1", [row("b", "u1", 2000)], s, "2026-10-31"); cache.clearAll(s, null); assert.equal(s.map.size, 0);
});
