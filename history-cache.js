// On-device cache of the signed-in student's own learning records, so a new session fetches only records
// created since the last one. Records are append-only (enforced by the Firestore Rules), so a cached record
// never goes stale. Cleared on logout; one entry per account on this device.
(function (root) {
  const PREFIX = "mp-history-v1:";
  // With the monthly state (learning-state.js) only answers after `through` are kept, under another name: code that
  // does not know the state must never take them for the full history.
  const RECENT = "mp-history-v2:";
  const MAX_ROWS = 20000;
  const FIELDS = ["uid","classId","date","materialId","materialTitle","questionId","subject","chapter","section",
    "subunit","problemNumber","kind","correct","selected","practiceMode","reviewKey","answeredAt","batchId"];
  const millisOf = row => row?.createdAt?.toMillis?.() ?? (Number.isFinite(row?.createdAtMillis) ? row.createdAtMillis : NaN);
  const stamp = ms => ({toMillis: () => ms, seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1e6});

  function storage(store) {
    try { return store ?? root.localStorage ?? null; } catch { return null; }
  }
  function load(uid, store) {
    const s = storage(store);
    if (!s || typeof uid !== "string" || !uid) return {rows: [], cursor: null};
    try {
      const body = JSON.parse(s.getItem(RECENT + uid) || s.getItem(PREFIX + uid) || "null");
      if (!body || body.uid !== uid || !Array.isArray(body.rows)) return {rows: [], cursor: null};
      const rows = body.rows.filter(r => r && typeof r.id === "string" && r.uid === uid && Number.isFinite(r.createdAtMillis))
        .map(({createdAtMillis, ...r}) => ({...r, createdAt: stamp(createdAtMillis)}));
      const cursor = rows.reduce((max, r) => Math.max(max, r.createdAt.toMillis()), -Infinity);
      return {rows, cursor: Number.isFinite(cursor) ? cursor : null, ...(body.through ? {through: body.through} : {})};
    } catch { return {rows: [], cursor: null}; }
  }
  function save(uid, rows, store, through = "") {
    const s = storage(store);
    if (!s || typeof uid !== "string" || !uid) return false;
    const clean = [];
    for (const row of rows) {
      const ms = millisOf(row);
      if (!row || row.uid !== uid || typeof row.id !== "string" || !Number.isFinite(ms)) continue;
      const out = {id: row.id, createdAtMillis: ms};
      for (const k of FIELDS) if (row[k] !== undefined) out[k] = row[k];
      clean.push(out);
    }
    clean.sort((a, b) => a.createdAtMillis - b.createdAtMillis);
    try {
      s.removeItem((through ? PREFIX : RECENT) + uid);
      s.setItem((through ? RECENT : PREFIX) + uid, JSON.stringify({uid, savedAt: Date.now(), ...(through ? {through} : {}), rows: clean.slice(-MAX_ROWS)}));
      return true;
    } catch { // quota: fall back to fetching from the server next time
      try { s.removeItem(PREFIX + uid); s.removeItem(RECENT + uid); } catch {}
      return false;
    }
  }
  // Sign-out: everything on this device that belongs to a person. What the server has not received yet stays, so that
  // it is not lost: the answer queue (mp-outbox-v1, the student is asked), a Weekly attempt that is not saved yet and
  // an unsubmitted 5min Review. They hold question IDs and answers, no names and no question text.
  const PERSONAL = ["mp-history-", "mp-learning-", "mp-class-records-", "mp-weekly-claim:", "mp-review-done:", "mp-review-hist:", "mp-review-scope:", "mp-adaptive-plan-", "mp-insight-"];
  const KEEP_MS = 33 * 86400000; // longer than any delivery period
  function unsent(k, value, now) {
    try {
      const row = JSON.parse(value);
      return k.startsWith("mp-review-run:") ? now - row.startedAt < KEEP_MS : row.saved !== true && now - row.started < KEEP_MS;
    } catch { return false; }
  }
  function clearAll(store, session, now = Date.now()) {
    const s = storage(store);
    if (s) for (let i = s.length - 1; i >= 0; i--) {
      const k = s.key(i);
      if (!k) continue;
      const attempt = k.startsWith("math-practice-weekly") || k.startsWith("mp-review-run:");
      if (PERSONAL.some(p => k.startsWith(p)) || attempt && !unsent(k, s.getItem(k), now)) s.removeItem(k);
    }
    let tab = session;
    if (tab === undefined) { try { tab = root.sessionStorage; } catch {} }
    if (tab) for (let i = tab.length - 1; i >= 0; i--) if (tab.key(i)?.startsWith("mp-")) tab.removeItem(tab.key(i));
  }
  const api = {load, save, clearAll, PREFIX};
  root.MathPracticeHistoryCache = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
