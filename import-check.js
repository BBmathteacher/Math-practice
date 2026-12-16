// Math Practice import checks for the teacher screen "問題データ一括登録（JSON）".
// schemaVersion 1: QS 数学A packages (material qs035-probability), unchanged behaviour.
// schemaVersion 2: several materials and subjects (e.g. 数学Ⅱ), kinds 原題・類題・演習,
//   optional mathFormat "texlite1" and optional figure {svg, alt} (math-figure.js).
//   Nothing is overwritten: callers skip existing IDs.
// Pure function, also run under Node by external package tests (keep it free of DOM access).
(function (root) {
  const MATERIAL_ID = /^[A-Za-z0-9_-]{1,80}$/;
  const KINDS = new Set(["原題", "類題", "演習"]);
  const FORMATS = new Set([undefined, null, "texlite1"]);
  const figures = () => root.MathPracticeFigure || (typeof require === "function" ? require("./math-figure.js") : null);
  const figureOk = figure => figure === undefined || figure === null || Boolean(figures()?.valid(figure));
  function checkImport(payload, existing) {
    existing = existing || {};
    if (!payload || ![1, 2].includes(payload.schemaVersion) || !Array.isArray(payload.questions) || !payload.questions.length) throw Error("形式が違います");
    const v2 = payload.schemaVersion === 2, materials = new Map();
    if (v2) {
      if (!Array.isArray(payload.materials)) throw Error("教材の情報がありません");
      for (const m of payload.materials) {
        if (!m || typeof m.id !== "string" || !MATERIAL_ID.test(m.id) || materials.has(m.id) || typeof m.title !== "string" || !m.title.trim() || typeof m.subject !== "string" || !m.subject.trim()) throw Error("不正な教材: " + (m && m.id));
        materials.set(m.id, { title: m.title.trim(), unit: m.subject.trim(), subject: m.subject.trim(), chapter: String(m.chapter || "").trim() || m.title.trim() });
      }
    }
    const known = new Set((existing.materials || []).map(m => m.id));
    const ids = new Set(), originals = new Set(payload.questions.filter(q => q && q.kind === "原題").map(q => q.originalId));
    if (v2) for (const q of existing.questions || []) if (q.kind === "原題" && q.originalId) originals.add(q.originalId);
    if (v2) {
      // 原題 referenced by ID and problem number only (the original text is not delivered).
      const refs = payload.originals === undefined ? [] : payload.originals;
      if (!Array.isArray(refs)) throw Error("原題の参照が不正です");
      for (const r of refs) {
        if (!r || typeof r.id !== "string" || !/^[A-Za-z0-9_()-]{1,80}$/.test(r.id) || typeof r.materialId !== "string" || !(materials.has(r.materialId) || known.has(r.materialId))) throw Error("不正な原題参照: " + (r && r.id));
        originals.add(r.id);
      }
    }
    const rows = payload.questions.map(q => {
      const c = q && q.classification, materialId = v2 ? q && q.materialId : "qs035-probability", practice = v2 && q && q.kind === "演習";
      const base = q && typeof q.id === "string" && q.id && !q.id.includes("/") && !ids.has(q.id) && typeof q.text === "string" && q.text.trim() && Array.isArray(q.choices) && q.choices.length === 4 && q.choices.every(x => typeof x === "string" && x.trim()) && new Set(q.choices.map(x => x.trim())).size === 4 && Number.isInteger(q.answer) && q.answer >= 0 && q.answer <= 3 && c && c.subunit;
      const linked = practice ? q.originalId === null || q.originalId === undefined : originals.has(q && q.originalId);
      const v2ok = !v2 || (KINDS.has(q.kind) && typeof materialId === "string" && (materials.has(materialId) || known.has(materialId)) && FORMATS.has(q.mathFormat) && figureOk(q.figure));
      if (!base || !linked || !v2ok) throw Error("不正な問題: " + (q && q.id));
      ids.add(q.id);
      const { source, ...fields } = q;
      return { ...fields, originalId: fields.originalId ?? null, sourceJson: JSON.stringify(source ?? null), subject: c.subject, chapter: c.chapter, section: c.section, subunit: c.subunit, materialId, published: false };
    });
    return { rows, materials: [...materials].map(([id, m]) => ({ id, ...m })) };
  }
  // Ported from PR #11. The loaded list is only a display hint: concurrent imports read the actual documents
  // inside the same transaction that creates them, so an existing ID is never overwritten.
  async function registerPrivateChunk(db, collection, rows, encode = value => value) {
    const refs = rows.map(row => db.collection(collection).doc(row.id));
    return db.runTransaction(async transaction => {
      const snapshots = await Promise.all(refs.map(ref => transaction.get(ref)));
      let created = 0;
      rows.forEach((row, index) => {
        if (snapshots[index].exists) return;
        transaction.set(refs[index], encode({...row, published: false}));
        created++;
      });
      return created;
    });
  }
  const api = { checkImport, registerPrivateChunk };
  root.MathPracticeImport = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
