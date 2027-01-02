/* Math Builder の採点。生成AIも通信も使わない（同じ答案には、いつでも同じ点が出る）。
   考え方（研究PDF 2.2節）：残せるカードの最大枚数を求め、直すのに必要な手数（取り除く・入れる）で点を決める。
   key = {level, paths:[{n,v:[カード],e:[[前提,カード]],g:[[まとまり]]}], guard:[必須], dummies:{カード:{mc,fb,pair}}, fixed:[空欄補充の骨組み（空欄は null）], order} */
(function (root) {
  "use strict";
  const CAP = 70;                                               // 必須の根拠が抜けた答案の上限（研究PDF 手順7）

  function closure(p) {                                         // r[a] = a を前提にする全カード
    const next = {}, r = {};
    p.v.forEach((v) => { next[v] = []; });
    p.e.forEach(([a, b]) => next[a].push(b));
    const visit = (v) => { if (r[v]) return r[v]; r[v] = new Set(); next[v].forEach((w) => { r[v].add(w); visit(w).forEach((x) => r[v].add(x)); }); return r[v]; };
    p.v.forEach(visit);
    return r;
  }

  function conflicts(s, p) {                                    // 同時には残せない2枚・3枚の組（位置で表す）
    const r = closure(p), g = {}, out = [];
    p.g.forEach((cards, i) => cards.forEach((c) => { g[c] = i + 1; }));
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) {
      if (s[i] === s[j]) out.push({ kind: "repeat", at: [i, j] });
      else if (r[s[j]].has(s[i])) out.push({ kind: "order", at: [i, j] });
    }
    for (let i = 0; i < s.length; i++) if (g[s[i]]) for (let k = i + 2; k < s.length; k++) if (g[s[k]] === g[s[i]])
      for (let j = i + 1; j < k; j++) if (g[s[j]] !== g[s[i]]) out.push({ kind: "split", at: [i, j, k] });
    return out;
  }

  function cover(edges, size, prefer) {                         // 最小頂点被覆。0枚から1枚ずつ増やして探す
    const go = (left, picked) => {
      const e = edges.find((x) => !x.at.some((i) => picked.includes(i)));
      if (!e) return picked;
      if (!left) return null;
      for (const i of e.at) { if (prefer && !prefer(i)) continue; const hit = go(left - 1, picked.concat(i)); if (hit) return hit; }
      return null;
    };
    for (let n = 0; n <= size; n++) { const hit = go(n, []); if (hit) return hit; }
    return null;                                                // 動かせないカードどうしがぶつかる（正しい入力では起きない）
  }

  function against(cards, p, slots) {                           // 1つの解き方と比べる
    const own = new Set(p.v), s = cards.filter((c) => own.has(c)), extra = cards.filter((c) => !own.has(c));
    const edges = conflicts(s, p), fixed = slots && new Set(slots);
    const moved = cover(edges, s.length, fixed && ((i) => !fixed.has(s[i]) || s.indexOf(s[i]) !== i));
    if (!moved) return null;
    const kept = s.length - moved.length, need = p.v.length;
    const distance = extra.length + moved.length + (need - kept);
    return { s, extra, edges, moved, kept, distance, score: 100 * Math.max(0, need - distance) / need, missing: p.v.filter((c) => !s.includes(c)) };
  }

  const round = (x) => Math.round(x * 10) / 10;

  /** 採点できる答案か。画面からは出ない答案（知らない番号、多すぎる枚数、Level 3 の空欄に入れた固定のカード）を、計算の前に断る */
  function readable(key, given) {
    const known = new Set([...key.paths.flatMap((p) => p.v), ...Object.keys(key.dummies)]), cards = given.filter((c) => c != null);
    if (key.level === 3) key.fixed.forEach((c) => known.delete(c));
    return given.length <= (key.level === 3 ? key.fixed.filter((c) => c === null).length : known.size) && cards.every((c) => known.has(c));
  }

  const refused = (key) => ({ score: 0, correct: false, path: 0, capped: false, guard: [], missing: key.paths[0].v.slice(), moved: [], order: [], split: [], dummies: [], mixed: [], misconceptions: [], invalid: true });

  /** response = カード番号の並び（Level 3 は空欄に入れたカード。入れていない所は null） */
  function grade(key, response) {
    const given = Array.isArray(response) ? response : [];
    if (!readable(key, given)) return refused(key);
    let cards = given.filter((c) => c != null), slots = null;
    if (key.level === 3) {
      let n = 0;
      cards = key.fixed.map((c) => c === null ? given[n++] : c).filter((c) => c != null);
      slots = key.fixed.filter((c) => c !== null);
    }
    let best = null, at = 0;
    key.paths.forEach((p, i) => { const r = against(cards, p, slots); if (r && (!best || r.score > best.score || (r.score === best.score && r.distance < best.distance))) { best = r; at = i; } });
    if (!best) return refused(key);
    const blanks = slots && key.fixed.length - slots.length;
    let score = slots ? 100 * Math.max(0, best.kept - slots.length) / blanks : best.score;
    const guard = best.missing.filter((c) => key.guard.includes(c));
    const capped = guard.length > 0 && score > CAP;
    if (capped) score = CAP;
    const chosen = best.extra.filter((c) => key.dummies[c]);
    return {
      score: round(score), correct: best.distance === 0, path: at, capped, guard, missing: best.missing,
      moved: best.moved.map((i) => best.s[i]),
      order: best.edges.filter((e) => e.kind === "order").map((e) => e.at.map((i) => best.s[i])),
      split: best.edges.filter((e) => e.kind === "split").map((e) => e.at.map((i) => best.s[i])),
      dummies: chosen, mixed: best.extra.filter((c) => !key.dummies[c]),
      misconceptions: [...new Set(chosen.map((c) => key.dummies[c].mc))]
    };
  }

  const api = { grade, CAP };
  if (typeof module === "object" && module.exports) module.exports = api; else root.MathBuilderGrade = api;
})(typeof self !== "undefined" ? self : this);
