// Billed Firestore reads of client requests: returned documents (an empty query = 1) plus every other document the
// Rules open for the request (get/exists/getAfter; once per document and request). Emulators do not bill, so the browser
// test records the requests (HOOK) and this table, taken from firestore.math-practice.rules, adds the Rules' reads.
const BASE = ["access", "settings"], WEEKLY = [...BASE, "weekly"];
function opened(path, write) {
  const p = path.split("/"), sub = p[2];
  if (p[0] === "mpSettings") return write ? ["access"] : [];
  if (p[0] === "mpWeeklyClaims" || p[0] === "mpWeeklyDaily") return write ? [...WEEKLY, "class", "event"] : WEEKLY;
  if (write && p[0] === "mpLearning") return p[2] ? [...BASE, "state"] : BASE;
  if (write && p[0] === "mpLearningMonths") return [...BASE, "record:" + path];
  if (p[0] !== "mpClasses") return BASE;
  if (!sub) return p[1] && !write ? [] : BASE;
  if (sub === "examPlans") {
    const base = [...BASE, "class"];
    if (p[4] === "missions") return [...base, "plan", "previous"];
    return p[4] === "progress" && write ? [...base, "plan", "mission", "previous"] : base;
  }
  if (sub === "weekly" || sub === "weeklyEvents" || sub === "weeklyScores") return write && p[4] ? [...WEEKLY, "class", "claim"] : [...WEEKLY, "class"];
  return [...BASE, "class"];
}
// record: {op: "get"|"query"|"listen"|"change"|"write", path | paths, docs, own}
function bill(record) {
  if (record.op === "change") return {docs: record.docs, rules: 0};
  const rules = new Set((record.paths || [record.path]).flatMap(p => record.own ? [] : opened(p, record.op === "write")));
  return {docs: record.op === "write" ? 0 : Math.max(1, record.docs), rules: rules.size};
}
function total(records) {
  const sum = {reads: 0, docs: 0, rules: 0, requests: 0, writes: 0, by: {}};
  for (const r of records) {
    const b = bill(r), key = (r.paths ? r.paths[0] : r.path).split("/").filter((_, i) => i % 2 === 0).join("/") + (r.op === "write" ? " (write)" : "");
    sum.docs += b.docs; sum.rules += b.rules; sum.reads += b.docs + b.rules;
    if (r.op !== "change") sum.requests++;
    if (r.op === "write") sum.writes += r.paths.length;
    sum.by[key] = (sum.by[key] || 0) + b.docs + b.rules;
  }
  return sum;
}
// Runs in the page after the Firestore SDK: window.__reads.list / .fly (requests without an answer yet).
const HOOK = String(function () {
  const F = firebase.firestore, D = F.DocumentReference.prototype, Q = F.Query.prototype, W = F.WriteBatch.prototype, T = F.Transaction?.prototype;
  const log = window.__reads = {list: [], fly: 0}, paths = new WeakMap(), batches = new WeakMap();
  const pathOf = q => q.path || paths.get(q) || "?", own = p => p === "mpAccess/" + window.mathPracticeFirebase?.auth?.currentUser?.uid;
  const track = (promise, done) => { log.fly++; promise.then(x => { log.fly--; done(x); }, () => { log.fly--; }); return promise; };
  for (const name of ["where", "orderBy", "limit", "startAfter", "startAt", "endAt", "endBefore", "limitToLast"]) {
    const f = Q[name]; if (f) Q[name] = function (...a) { const r = f.apply(this, a); paths.set(r, pathOf(this)); return r; };
  }
  const docGet = D.get, queryGet = Q.get, commit = W.commit;
  D.get = function (...a) { const path = this.path; return track(docGet.apply(this, a), s => s.metadata.fromCache || log.list.push({op: "get", path, docs: 1, own: own(path)})); };
  Q.get = function (...a) { const path = pathOf(this); return track(queryGet.apply(this, a), s => s.metadata.fromCache || log.list.push({op: "query", path, docs: s.size})); };
  for (const proto of [D, Q]) {
    const f = proto.onSnapshot;
    proto.onSnapshot = function (...a) {
      const path = pathOf(this), i = a.findIndex(x => typeof x === "function" || typeof x?.next === "function");
      let first = true; log.fly++;
      const seen = s => {
        if (s.metadata.fromCache) return;
        const n = s.docChanges ? s.docChanges().length : 1;
        if (first) { first = false; log.fly--; log.list.push({op: "listen", path, docs: s.docs ? s.size : 1, own: own(path)}); }
        else if (n && s.docChanges) log.list.push({op: "change", path, docs: n});
      };
      if (typeof a[i] === "function") { const next = a[i]; a[i] = s => { seen(s); next(s); }; }
      else { const o = a[i]; a[i] = {...o, next: s => { seen(s); o.next(s); }}; }
      const stop = f.apply(this, a);
      return () => { if (first) { first = false; log.fly--; } stop(); };
    };
  }
  for (const name of ["set", "update", "delete"]) {
    const one = D[name], many = W[name];
    D[name] = function (...a) { const path = this.path; return track(one.apply(this, a), () => log.list.push({op: "write", paths: [path]})); };
    W[name] = function (ref, ...a) { batches.set(this, [...(batches.get(this) || []), ref.path]); return many.call(this, ref, ...a); };
  }
  W.commit = function (...a) { const all = batches.get(this) || []; return track(commit.apply(this, a), () => all.length && log.list.push({op: "write", paths: all})); };
  if (T) { const f = T.get; T.get = function (ref) { return f.call(this, ref).then(s => { log.list.push({op: "get", path: ref.path, docs: 1}); return s; }); }; }
});
module.exports = {opened, bill, total, HOOK};
