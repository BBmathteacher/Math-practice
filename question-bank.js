(function (root) {
  const digestPattern = /^[a-f0-9]{64}$/;
  const validText = value => typeof value === "string" && Boolean(value.trim());
  const optionalText = value => value === null || typeof value === "string";
  // Figures (数学C) are checked with math-figure.js, loaded before this file in the app and required under Node.
  const validFigure = figure => Boolean((root.MathPracticeFigure || (typeof require === "function" ? require("./math-figure.js") : null))?.valid(figure));

  function catalog(manifest) {
    if (manifest?.schemaVersion !== 2 || !Array.isArray(manifest.units)) {
      throw Error("Invalid question catalog");
    }
    const byId = new Map();
    for (const unit of manifest.units) {
      if (!Array.isArray(unit?.key) || unit.key.length !== 5 ||
          !unit.key.every(value => typeof value === "string") ||
          !digestPattern.test(unit.sha256) || unit.file !== unit.sha256 + ".json" ||
          !Array.isArray(unit.items) || unit.items.length !== unit.count) {
        throw Error("Invalid unit catalog entry");
      }
      const [subject, materialId, chapter, section, subunit] = unit.key;
      for (const item of unit.items) {
        if (!Array.isArray(item) || item.length !== 4) throw Error("Invalid question index entry");
        const [id, originalId, problemNumber, kind] = item;
        // Variants reference an original; standalone exercises (演習) have none. Originals are never delivered.
        const eligibleKind = ((kind === "類題" || kind === "variant") && validText(originalId)) || (kind === "演習" && originalId === null);
        if (!eligibleKind || !validText(id) || byId.has(id) || !optionalText(originalId) || !optionalText(problemNumber)) {
          throw Error("Invalid or duplicate question ID");
        }
        const meta = { id, originalId, problemNumber, subject, materialId, chapter, section, subunit, published: true, kind };
        byId.set(id, { meta, unit });
      }
    }
    if (byId.size !== manifest.count) throw Error("Question catalog count mismatch");
    return byId;
  }

  function create(base, { fetcher = root.fetch.bind(root), subtle = root.crypto.subtle, decodedUnits = new Map(), cacheScope = "" } = {}) {
    const loaded = decodedUnits;
    const pending = new Map();
    const failed = new Set();
    const maxUnits = 16;

    let byId = new Map(), openVersion = 0;

    async function open() {
      const version = ++openVersion;
      const response = await fetcher(new URL("manifest.json", base), { cache: "no-cache" });
      if (!response.ok) throw Error("Question catalog unavailable");
      const next = catalog(await response.json());
      if (version === openVersion) {
        const currentFiles = new Set([...next.values()].map(entry => entry.unit.file));
        byId = next;
        for (const file of failed) if (!currentFiles.has(file)) failed.delete(file);
        for (const entry of loaded.keys()) {
          if (entry.startsWith(cacheScope+"|") && !currentFiles.has(entry.slice(cacheScope.length+1))) loaded.delete(entry);
        }
      }
      return [...next.values()].map(entry => entry.meta);
    }

    async function decode(response, unit) {
      const bytes = await response.arrayBuffer();
      const digest = new Uint8Array(await subtle.digest("SHA-256", bytes));
      const hex = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
      if (hex !== unit.sha256) throw Error("Question unit hash mismatch");
      const questions = JSON.parse(new TextDecoder().decode(bytes));
      if (!Array.isArray(questions) || questions.length !== unit.count) throw Error("Question unit count mismatch");
      const byQuestionId = new Map();
      questions.forEach((q, index) => {
        const [id, originalId, problemNumber, kind] = unit.items[index];
        const key = [q.subject, q.materialId, q.chapter || "", q.section || "", q.subunit];
        if (Object.keys(q).some(key => ![
          "id","originalId","problemNumber","kind","subject","materialId","chapter","section","subunit",
          "text","choices","answer","explanation","published","mathFormat","figure"
        ].includes(key)) || q.id !== id || (q.originalId ?? null) !== originalId || (q.problemNumber ?? null) !== problemNumber ||
            key.some((value, i) => unit.key[i] !== value) || q.kind !== kind || q.published !== true ||
            !validText(q.text) || !Array.isArray(q.choices) || q.choices.length !== 4 ||
            !q.choices.every(validText) || !Number.isInteger(q.answer) || q.answer < 0 || q.answer > 3 ||
            (q.figure != null && !validFigure(q.figure))) {
          throw Error("Question unit does not match catalog");
        }
        byQuestionId.set(id, q);
      });
      return byQuestionId;
    }

    async function readUnit(unit) {
      const url = new URL(unit.file, base);
      const response = await fetcher(url, {cache: failed.has(unit.file) ? "reload" : "force-cache"});
      if (!response.ok) throw Error("Question unit unavailable");
      return decode(response, unit);
    }

    function loadUnit(unit) {
      const cacheKey = cacheScope+"|"+unit.file;
      if (loaded.has(cacheKey)) {
        const hit = loaded.get(cacheKey);
        loaded.delete(cacheKey);
        loaded.set(cacheKey, hit);
        return Promise.resolve(hit);
      }
      if (!pending.has(unit.file)) {
        pending.set(unit.file, readUnit(unit).then(rows => {
          failed.delete(unit.file);
          loaded.set(cacheKey, rows);
          if (loaded.size > maxUnits) loaded.delete(loaded.keys().next().value);
          return rows;
        }).catch(error => {
          failed.add(unit.file);
          throw error;
        }).finally(() => pending.delete(unit.file)));
      }
      return pending.get(unit.file);
    }

    async function questions(ids) {
      const entries = ids.map(id => {
        const entry = byId.get(id);
        if (!entry) throw Error("Question ID missing from catalog");
        return entry;
      });
      return Promise.all(entries.map(async ({ unit, meta }) => (await loadUnit(unit)).get(meta.id)));
    }

    return { open, questions };
  }

  root.MathPracticeQuestionBank = { create };
  if (typeof module !== "undefined") module.exports = { create };
})(globalThis);
