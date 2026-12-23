// One document that lists the published materials, so a student's sign-in reads 1 document instead of one per
// material. It is a copy of what the student may already read (published materials only) and lives in the same
// collection under the same Rules: staff write it, approved students read it, nothing else changes.
// The copy is used only while it belongs to the live catalog release and is recent; otherwise the app asks for the
// materials themselves, as before. Scripts that change what is published delete it in the same write. Staff sign-ins compare it with the materials they read anyway and repair it.
(function (root) {
  const ID = "_index", DAY = 86400000, REFRESH = DAY / 2, MAX_AGE = 1.5 * DAY, MAX_BYTES = 700000;
  const plain = value => value === null || ["string", "number", "boolean"].includes(typeof value)
    || (Array.isArray(value) ? value.every(v => !Array.isArray(v) && plain(v))
      : typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype && Object.values(value).every(plain));
  // Fields without server timestamps and other SDK objects; the ID is the key.
  const fields = m => Object.fromEntries(Object.entries(m).filter(([k, v]) => k !== "id" && v !== undefined && plain(v)));
  const canonical = value => Array.isArray(value) ? "[" + value.map(canonical).join(",") + "]"
    : value && typeof value === "object" ? "{" + Object.keys(value).sort().map(k => JSON.stringify(k) + ":" + canonical(value[k])).join(",") + "}"
    : JSON.stringify(value);

  function build(materials, release, now = Date.now()) {
    return {title: "（教材一覧の控え）", published: true, index: true, release, builtAt: now,
      items: Object.fromEntries(materials.filter(m => m.id !== ID && m.published === true).map(m => [m.id, fields(m)]))};
  }
  // The materials for a student, or null when the copy must not be used.
  function read(doc, release, now = Date.now()) {
    if (!doc || doc.index !== true || !release || doc.release !== release || !doc.items || typeof doc.items !== "object") return null;
    if (!Number.isFinite(doc.builtAt) || now - doc.builtAt > MAX_AGE || doc.builtAt - now > DAY) return null;
    return Object.entries(doc.items).filter(([, m]) => m?.published === true && typeof m.title === "string").map(([id, m]) => ({...m, id}));
  }
  // The document staff should write, or null when the present copy is right and was written within half a day.
  function repair(doc, materials, release, now = Date.now()) {
    if (!release) return null;
    const next = build(materials, release, now);
    if (JSON.stringify(next).length > MAX_BYTES) return null;
    if (doc?.index === true && doc.published === true && doc.release === release && now - doc.builtAt < REFRESH && doc.builtAt <= now + DAY
        && canonical(doc.items || {}) === canonical(next.items)) return null;
    return next;
  }
  const api = {ID, build, read, repair, fields};
  root.MathPracticeMaterialIndex = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
