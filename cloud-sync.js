// Math Practice: fewer Firestore reads for 300 students (Ver.1.3).
//  - Students read the published questions from a few "catalog" documents (about 200 questions
//    each) instead of one read per question.  Teachers rebuild the catalog after changes.
//  - Attempts are immutable (rules allow create only), so each device keeps what it has already
//    read and asks Firestore only for newer ones.
// Pure helpers here (also run under Node by the unit tests); app.js does the Firestore calls.
(function (root) {
  const CHUNK_BYTES = 600000, CHUNK_ITEMS = 200;      // Firestore documents are limited to 1 MiB
  const OMIT = new Set(["sourceJson"]);                 // not used by the student screen

  function hashString(text) {                           // FNV-1a, 53-bit: change detection only
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
      h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
    }
    return (h2 & 0x1fffff).toString(16).padStart(6, "0") + h1.toString(16).padStart(8, "0");
  }
  function studentFields(q) {
    return Object.fromEntries(Object.entries(q).filter(([k, v]) => !OMIT.has(k) && v !== undefined));
  }
  const safeId = s => String(s || "none").replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 80);

  // Published questions → catalog documents {id, data:{published:true, materialId, part, count, hash, questions}}.
  function buildCatalog(questions) {
    const byMaterial = new Map();
    for (const q of questions) {
      if (!q || q.published !== true) continue;
      if (!byMaterial.has(q.materialId)) byMaterial.set(q.materialId, []);
      byMaterial.get(q.materialId).push(studentFields(q));
    }
    const docs = [];
    for (const [materialId, list] of [...byMaterial].sort(([a], [b]) => String(a).localeCompare(String(b)))) {
      list.sort((a, b) => String(a.id).localeCompare(String(b.id)));
      let part = 0, chunk = [], bytes = 0;
      const flush = () => {
        if (!chunk.length) return;
        const json = JSON.stringify(chunk);
        docs.push({ id: safeId(materialId) + "--" + part, data: { published: true, materialId: materialId ?? null, part,
          count: chunk.length, hash: hashString(json), questions: chunk } });
        part++; chunk = []; bytes = 0;
      };
      for (const q of list) {
        const size = JSON.stringify(q).length * 3;      // UTF-8 upper bound
        if (chunk.length && (chunk.length >= CHUNK_ITEMS || bytes + size > CHUNK_BYTES)) flush();
        chunk.push(q); bytes += size;
      }
      flush();
    }
    return docs;
  }
  // Which catalog documents to write and delete, given what is stored ({id: hash}).
  function catalogChanges(docs, stored) {
    const keep = new Set(docs.map(d => d.id));
    return { write: docs.filter(d => stored[d.id] !== d.data.hash), remove: Object.keys(stored).filter(id => !keep.has(id)) };
  }
  // Small index document: which chunks exist and their hashes, so devices fetch only changed chunks.
  function catalogIndex(docs) {
    return { published: true, count: docs.reduce((n, d) => n + d.data.count, 0), chunks: Object.fromEntries(docs.map(d => [d.id, d.data.hash])) };
  }
  // Given the index and the device cache {id: {hash, questions}}: the chunk IDs to download.
  function chunksToFetch(index, cached) {
    return Object.entries(index.chunks || {}).filter(([id, hash]) => !cached[id] || cached[id].hash !== hash).map(([id]) => id);
  }
  function catalogQuestions(chunks) {
    const seen = new Map();
    for (const c of chunks) for (const q of (c.questions || [])) if (q && q.id && q.published === true) seen.set(q.id, q);
    return [...seen.values()];
  }

  // Attempts: Firestore Timestamp ↔ milliseconds for the device cache.
  const millisOf = t => (t && typeof t.toMillis === "function") ? t.toMillis() : (typeof t === "number" ? t : (t && typeof t.seconds === "number" ? t.seconds * 1000 + Math.floor((t.nanoseconds || 0) / 1e6) : 0));
  function storeAttempt(a) { return { ...a, createdAt: millisOf(a.createdAt) }; }
  function reviveAttempt(a) { const ms = a.createdAt || 0; return { ...a, createdAt: { toMillis: () => ms } }; }
  function mergeById(cached, fresh) {
    const map = new Map(cached.map(a => [a.id, a]));
    for (const a of fresh) map.set(a.id, a);
    return [...map.values()].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  }
  function newestMillis(list) { return list.reduce((m, a) => Math.max(m, a.createdAt || 0), 0); }

  const api = { buildCatalog, catalogChanges, catalogIndex, chunksToFetch, catalogQuestions, hashString, storeAttempt, reviveAttempt, mergeById, newestMillis,
    FULL_REFRESH_MS: 7 * 24 * 3600 * 1000 };
  root.MathPracticeSync = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
