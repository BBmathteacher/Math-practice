/* 学習のまとめ（1人・1種類につき1文書）と、そこから計算する経験値・克服率。通信も保存もしない計算だけの部品。
   まとめ = {v:1, n:解いた回数, items:{問題:{Level:[回数, 最高点(0〜100), 初めて自力で正解した日, 最後の日]}}, mis:{誤答の型:{o:[まだ直していない「問題/Level」], d:克服した数}}, done:{Lensの題:[終えた回数, 最高の正答率, 最後の日]}}
   ・経験値の決まりは仮。まとめには点数の元だけを残すので、決まりを変えても過去の分から計算し直せる。
   ・「克服」＝誤答の型が出た問題を、後でヒントなしで正解すること。 */
(function (root) {
  "use strict";
  const RULE = {level: {0: 20, 1: 10, 2: 15, 3: 15, 4: 25}, tried: 2, step: 100};    // 0 は Level のない Detective
  const empty = () => ({v: 1, n: 0, items: {}, mis: {}});
  /** r は記録の1回分（training-records.js） */
  function add(before, r, date) {
    const s = structuredClone(before || empty()), level = r.level || 0, at = r.itemId + "/" + level;
    const alone = r.result === 1 && !r.hints;
    if (r.mis === "#done") { const d = (s.done ||= {})[r.itemId] || [0, 0, ""]; s.done[r.itemId] = [d[0] + 1, Math.max(d[1], r.point), date > d[2] ? date : d[2]]; return s; }
    const item = s.items[r.itemId] ||= {}, x = item[level] || [0, 0, "", ""];
    s.n++; item[level] = [x[0] + 1, Math.max(x[1], r.point), x[2] || (alone ? date : ""), date > x[3] ? date : x[3]];
    if (alone) for (const m of Object.values(s.mis)) if (m.o.includes(at)) { m.o = m.o.filter(i => i !== at); m.d++; }
    if (r.result === 0) for (const c of r.mis.split(" ").filter(Boolean)) { const m = s.mis[c] ||= {o: [], d: 0}; if (!m.o.includes(at)) m.o.push(at); }
    return s;
  }
  function xp(s, rule = RULE) {
    let sum = 0;
    for (const levels of Object.values(s?.items || {})) for (const [level, [, , alone]] of Object.entries(levels)) sum += alone ? rule.level[level] : rule.tried;
    return {xp: sum, rank: 1 + Math.floor(sum / rule.step), next: rule.step - sum % rule.step};
  }
  /** 克服率：直した数 ÷（直した数＋残り）。まだ誤答がなければ null */
  function overcome(s) {
    const rows = Object.entries(s?.mis || {}).map(([id, m]) => ({id, open: m.o.length, done: m.d})), done = rows.reduce((n, r) => n + r.done, 0), all = done + rows.reduce((n, r) => n + r.open, 0);
    return {rate: all ? done / all : null, done, open: all - done, rows: rows.sort((a, b) => b.open - a.open)};
  }
  const api = {RULE, empty, add, xp, overcome};
  root.MathTrainingGrowth = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
