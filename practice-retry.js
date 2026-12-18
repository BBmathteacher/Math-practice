// Plan a free-practice retry from the already loaded, published catalog. No cloud writes.
(function (root) {
  "use strict";
  const variant = q => ["類題", "variant"].includes(q.kind);
  const family = q => q.originalId ? JSON.stringify([q.materialId, q.originalId]) : null;
  function plan(results, questions, catalog, random = Math.random) {
    const byId = new Map(questions.map(q => [q.id, q]));
    const wrong = results.filter(r => !r.correct).map(r => byId.get(r.id)).filter(Boolean);
    const used = new Set(wrong.map(q => q.id)), practiced = new Set(results.map(r => r.id));
    const groups = new Map();
    for (const q of catalog) {
      const key = family(q);
      if (!key || !q.published || !variant(q)) continue;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(q);
    }
    return wrong.map(q => {
      const pool = (groups.get(family(q)) || []).filter(x => x.id !== q.id);
      const fresh = pool.filter(x => !used.has(x.id) && !practiced.has(x.id));
      const unseen = pool.filter(x => !used.has(x.id));
      // If a family contains only two questions, the other question is still a genuine variant.
      const available = fresh.length ? fresh : unseen.length ? unseen : pool;
      const similar = available[Math.floor(random() * available.length)] || null;
      if (similar) used.add(similar.id);
      return {question:q, similar};
    });
  }
  const api = {plan};
  root.MathPracticeRetry = api;
  if (typeof module !== "undefined") module.exports = api;
})(globalThis);
