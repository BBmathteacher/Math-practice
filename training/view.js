/* 1問の元データ（マスター）から、ある Level の画面（face）と採点の情報（key）を作る。tools/master.py の view と同じ結果になる。
   端末には1問を1回だけ送り、4つの Level はここで作る（Level ごとの写しを保存しない）。 */
(function (root) {
  "use strict";
  function mark(text) { let h = 0x811c9dc5; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0; return h; }
  /** 同じ意味のカード（m.same = {解き方の番号: {カード: 入れかえてよいカード}}）。Level 4 だけ、入れかえた道すじを採点の情報に足す。of は元の道すじの番号 */
  function expand(paths, same) {
    return [...paths, ...paths.flatMap((p, i) => {
      const s = same[i] || {}, from = Object.keys(s).sort();
      return Array.from({length: (1 << from.length) - 1}, (_, n) => { const f = c => from.some((x, b) => (n + 1) >> b & 1 && x === c) ? s[c] : c; return {n: p.n, v: p.v.map(f), e: p.e.map(([a, b]) => [f(a), f(b)]), g: p.g.map(g => g.map(f)), of: i}; });
    })];
  }
  /** m = {id,s,u,t,q,ans,c,p,d,hide,levels,D,hash,same}、words = {roles, names} */
  function view(m, level, words) {
    const paths = level === 4 ? m.p : m.p.slice(0, 1), used = paths.flatMap(p => p.v), usable = c => used.includes(c);
    const dummies = level === 1 ? [] : level === 4 ? m.d : [...m.d.filter(d => usable(d[5])), ...m.d.filter(d => !usable(d[5]))].slice(0, 2);
    const text = Object.fromEntries([...m.c.map(c => [c[0], c[2]]), ...dummies.map(d => [d[0], d[3]])]);
    const pool = [...(level === 3 ? m.hide : used), ...dummies.map(d => d[0])], shown = [...pool, ...used.filter(c => !pool.includes(c))];
    const at = Object.fromEntries(shown.map(c => [c, mark(m.id + "/" + level + "/" + text[c])]));
    let rank = [...shown].sort((a, b) => at[a] - at[b] || (text[a] < text[b] ? -1 : 1));
    if (level === 1 && rank.join() === m.p[0].v.join()) rank = [...rank.slice(1), rank[0]];
    const name = Object.fromEntries(rank.map((c, i) => [c, "k" + (i + 1)])), fixed = level === 3 ? paths[0].v.map(c => m.hide.includes(c) ? null : name[c]) : null;
    const id = m.id + "-L" + level, contentHash = m.hash + "-L" + level;
    const face = {id, level, subject: m.s, unit: m.u, title: m.t, problem: m.q, cards: Object.fromEntries(rank.map(c => [name[c], text[c]])), pool: rank.filter(c => pool.includes(c)).map(c => name[c]), contentHash, master: m.id, difficulty: m.D[level]};
    if (level === 2) face.pairs = dummies.filter(d => usable(d[5])).map(d => face.pool.filter(c => c === name[d[0]] || c === name[d[5]]));
    if (level === 3) face.fixed = fixed;
    const key = {id, level, answer: m.ans, contentHash, paths: (level === 4 && m.same ? expand(paths, m.same) : paths).map(p => ({...(p.of === undefined ? {} : {of: p.of}), n: p.n, v: p.v.map(c => name[c]), e: p.e.map(([a, b]) => [name[a], name[b]]), g: p.g.map(g => g.map(c => name[c]))})),
      guard: m.c.filter(c => c[3] && usable(c[0])).map(c => name[c[0]]), roles: Object.fromEntries(m.c.filter(c => usable(c[0])).map(c => [name[c[0]], words.roles[c[1]]])),
      dummies: Object.fromEntries(dummies.map(d => [name[d[0]], {mc: d[2], fb: d[4], pair: name[d[5]] ?? null}])), names: Object.fromEntries(dummies.map(d => [d[2], words.names[d[2]]]))};
    if (level === 3) key.fixed = fixed;
    return {face, key};
  }
  const api = {view, mark};
  root.MathBuilderView = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof self !== "undefined" ? self : globalThis);
