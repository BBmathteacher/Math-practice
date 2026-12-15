// Class learning status for teachers (reading-reduction plan D).
// Learning records are append-only (Rules: create only), so a record read once never changes. This keeps a
// compact summary of every record already read for a class on the teacher's device and asks the server only
// for records created since the last read. Only counts are kept (student uid, date, answers, correct): no
// question text, no e-mail address. Cleared on logout together with the student history cache.
(function (root) {
  const PREFIX = "mp-class-records-v1:";
  const OVERLAP_MS = 5 * 60 * 1000; // records committed around the previous read are read again, not missed
  const PAGE = 500, MAX_DOCS = 30000;

  function storage(store) { try { return store ?? root.localStorage ?? null; } catch { return null; } }
  const keyOf = (uid, classId) => PREFIX + uid + ":" + classId;

  function load(uid, classId, store) {
    const s = storage(store);
    try {
      const body = JSON.parse(s?.getItem(keyOf(uid, classId)) || "null");
      if (body && body.uid === uid && body.classId === classId && body.docs && typeof body.from === "string") return body;
    } catch {}
    return null;
  }
  function save(cache, store) {
    const s = storage(store);
    if (!s) return false;
    let entries = Object.entries(cache.docs);
    if (entries.length > MAX_DOCS) { // keep the newest dates; the covered range starts later
      entries.sort((a, b) => a[1][1].localeCompare(b[1][1]));
      entries = entries.slice(-MAX_DOCS);
      cache.docs = Object.fromEntries(entries);
      cache.from = entries[0][1][1];
    }
    try { s.setItem(keyOf(cache.uid, cache.classId), JSON.stringify(cache)); return true; }
    catch { try { s.removeItem(keyOf(cache.uid, cache.classId)); } catch {} return false; }
  }
  function clearAll(store) {
    const s = storage(store);
    if (!s) return;
    for (let i = s.length - 1; i >= 0; i--) { const k = s.key(i); if (k && k.startsWith(PREFIX)) s.removeItem(k); }
  }
  // [student uid, date, answers, correct, createdAt ms] for a legacy (1 answer) or batched (v: 2) record.
  function compact(data) {
    const answers = data.v === 2 && Array.isArray(data.answers) ? data.answers : [data];
    return [data.uid, data.date, answers.length, answers.filter(a => a.correct === true).length,
      data.createdAt?.toMillis?.() ?? 0];
  }
  async function pages(query, stats) {
    const out = [];
    let cursor = null;
    for (;;) {
      let q = query.limit(PAGE);
      if (cursor) q = q.startAfter(cursor);
      const snapshot = await q.get({source: "server"});
      stats.queries++; stats.reads += Math.max(1, snapshot.size);
      out.push(...snapshot.docs);
      if (snapshot.size < PAGE) return out;
      cursor = snapshot.docs.at(-1);
    }
  }
  // Brings the device copy up to date for records dated `from` or later. Returns {cache, stats}.
  // ctx: {db, uid (teacher), classId, Timestamp, store?}
  async function sync(ctx, from) {
    const stats = {queries: 0, reads: 0, fetched: 0, mode: ""};
    const base = ctx.db.collection("mathPracticeAttempts").where("classId", "==", ctx.classId);
    let cache = load(ctx.uid, ctx.classId, ctx.store);
    let docs;
    if (!cache || from < cache.from) {
      // First read for this class on this device, or an earlier start date than before: read the range once.
      stats.mode = "full";
      docs = await pages(base.where("date", ">=", from).orderBy("date"), stats);
      cache = {uid: ctx.uid, classId: ctx.classId, from, cursor: 0, docs: {}};
    } else {
      stats.mode = "diff";
      const since = ctx.Timestamp.fromMillis(Math.max(0, cache.cursor - OVERLAP_MS));
      docs = await pages(base.where("createdAt", ">=", since).orderBy("createdAt"), stats);
    }
    for (const doc of docs) {
      const row = compact(doc.data());
      cache.docs[doc.id] = row;
      cache.cursor = Math.max(cache.cursor, row[4]);
    }
    stats.fetched = docs.length;
    save(cache, ctx.store);
    return {cache, stats};
  }
  // Per student {n, ok, last} for records dated within [from, to].
  function summarize(cache, from, to) {
    const byUid = new Map();
    let total = 0;
    for (const [uid, date, n, ok] of Object.values(cache?.docs || {})) {
      if (date < from || date > to) continue;
      const s = byUid.get(uid) || {n: 0, ok: 0, last: ""};
      s.n += n; s.ok += ok; if (date > s.last) s.last = date;
      byUid.set(uid, s);
      total += n;
    }
    return {byUid, total};
  }
  const api = {load, save, sync, summarize, clearAll, compact, PREFIX};
  root.MathPracticeClassRecords = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
