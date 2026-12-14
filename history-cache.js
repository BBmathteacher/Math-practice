// On-device cache of the signed-in student's own learning records, so a new session fetches only records
// created since the last one. Records are append-only (enforced by the Firestore Rules), so a cached record
// never goes stale. Cleared on logout; one entry per account on this device.
(function (root) {
  const PREFIX = "mp-history-v1:";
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
      const body = JSON.parse(s.getItem(PREFIX + uid) || "null");
      if (!body || body.uid !== uid || !Array.isArray(body.rows)) return {rows: [], cursor: null};
      const rows = body.rows.filter(r => r && typeof r.id === "string" && r.uid === uid && Number.isFinite(r.createdAtMillis))
        .map(({createdAtMillis, ...r}) => ({...r, createdAt: stamp(createdAtMillis)}));
      const cursor = rows.reduce((max, r) => Math.max(max, r.createdAt.toMillis()), -Infinity);
      return {rows, cursor: Number.isFinite(cursor) ? cursor : null};
    } catch { return {rows: [], cursor: null}; }
  }
  function save(uid, rows, store) {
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
      s.setItem(PREFIX + uid, JSON.stringify({uid, savedAt: Date.now(), rows: clean.slice(-MAX_ROWS)}));
      return true;
    } catch { // quota: fall back to fetching from the server next time
      try { s.removeItem(PREFIX + uid); } catch {}
      return false;
    }
  }
  function clearAll(store) {
    const s = storage(store);
    if (!s) return;
    // Also the teachers' class summaries (class-records.js).
    for (let i = s.length - 1; i >= 0; i--) {
      const k = s.key(i);
      if (k && (k.startsWith(PREFIX) || k.startsWith("mp-class-records-v1:"))) s.removeItem(k);
    }
  }
  const api = {load, save, clearAll, PREFIX};
  root.MathPracticeHistoryCache = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
