/* 乱数の実験。種（seed）が同じなら、どの端末でも同じ結果になる。run(名前, 条件, 種) -> {bars:[[名前, 数]], text, stats} */
(function (root) {
  "use strict";
  const dice = seed => () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const MODELS = {
    screen({people, rate, hit, miss}, r) {                      // 検査：本当の割合 rate%、見つける力 hit%、まちがって陽性 miss%
      let tp = 0, fn = 0, fp = 0, tn = 0; for (let i = 0; i < people; i++) if (r() < rate / 100) r() < hit / 100 ? tp++ : fn++; else r() < miss / 100 ? fp++ : tn++;
      const share = tp + fp ? 100 * tp / (tp + fp) : 0;
      return {bars: [["陽性・本当", tp], ["陽性・ちがう", fp], ["陰性・本当", fn], ["陰性・ちがう", tn]], text: "陽性 " + (tp + fp) + "人のうち、本当は " + tp + "人（" + share.toFixed(1) + "％）", stats: {share}};
    },
    collect({kinds, people}, r) {                               // 全種類そろうまでの回数
      const all = []; for (let i = 0; i < people; i++) { const got = new Set(); let n = 0; while (got.size < kinds) { got.add(Math.floor(r() * kinds)); n++; } all.push(n); }
      const mean = all.reduce((a, b) => a + b) / people, w = kinds, bars = Array.from({length: 7}, (_, i) => [i < 6 ? (kinds + i * w) + "〜" + (kinds + i * w + w - 1) : (kinds + 6 * w) + "〜", 0]); all.forEach(n => bars[Math.min(6, Math.floor((n - kinds) / w))][1]++);
      return {bars, text: people + "人の平均は " + mean.toFixed(2) + "回。いちばん多かった人は " + Math.max(...all) + "回", stats: {mean}};
    },
    poll({truth, n, times}, r) {                                // 本当の割合 truth%。n人に聞くことを times 回くり返す
      let hit = 0; const all = []; for (let i = 0; i < times; i++) { let k = 0; for (let j = 0; j < n; j++) if (r() < truth / 100) k++; const p = k / n, e = 1.96 * Math.sqrt(p * (1 - p) / n); if (Math.abs(p - truth / 100) <= e) hit++; all.push(100 * p); }
      const at = [-3, -2, -1, 0, 1, 2, 3], bars = at.map(d => [(truth + d) + "％" + (d === -3 ? "以下" : d === 3 ? "以上" : ""), 0]); all.forEach(p => bars[Math.max(0, Math.min(6, Math.round(p - truth) + 3))][1]++);
      return {bars, text: times + "回の調査は " + Math.min(...all).toFixed(1) + "％〜" + Math.max(...all).toFixed(1) + "％。95％信頼区間が本当の " + truth + "％を含んだのは " + hit + "回", stats: {hit: hit / times}};
    },
    serial({top, k, times}, r) {                                // 1〜top の番号札から k枚引き、「最大＋平均のすき間」と「平均の2倍−1」で top を当てる
      const gap = [], twice = []; for (let i = 0; i < times; i++) { const got = new Set(); while (got.size < k) got.add(1 + Math.floor(r() * top)); const a = [...got], m = Math.max(...a); gap.push(m + (m - k) / k); twice.push(2 * a.reduce((x, y) => x + y) / k - 1); }
      const mean = a => a.reduce((x, y) => x + y) / a.length, sd = a => Math.sqrt(mean(a.map(x => x * x)) - mean(a) ** 2), w = top / 5, bars = Array.from({length: 7}, (_, i) => [i < 6 ? i * w + "〜" + (i * w + w) : 6 * w + "〜", 0]); gap.forEach(x => bars[Math.min(6, Math.floor(x / w))][1]++);
      return {bars, text: "すき間の方法：平均 " + mean(gap).toFixed(1) + "、ばらつき " + sd(gap).toFixed(1) + "。平均の2倍の方法：平均 " + mean(twice).toFixed(1) + "、ばらつき " + sd(twice).toFixed(1), stats: {mean: mean(gap)}};
    },
    needle({times}, r) {                                        // 間かく1の平行線に、長さ1の針を落とす（ビュフォンの針）
      let hit = 0; for (let i = 0; i < times; i++) if (r() / 2 <= Math.sin(r() * Math.PI / 2) / 2) hit++;
      return {bars: [["線に交わる", hit], ["交わらない", times - hit]], text: "交わった割合 " + (hit / times).toFixed(3) + "。2÷割合＝" + (2 * times / Math.max(1, hit)).toFixed(3), stats: {share: hit / times}};
    },
    surf({steps}, r) {                                          // 3つのページ A→B・C、B→C、C→A を、リンクをでたらめに選んで回る
      const seen = [0, 0, 0], to = [[1, 2], [2], [0]]; let at = 0; for (let i = 0; i < steps; i++) { at = to[at][Math.floor(r() * to[at].length)]; seen[at]++; }
      return {bars: ["A", "B", "C"].map((n, i) => [n, seen[i]]), text: "いた割合 A " + seen.map(x => (100 * x / steps).toFixed(1) + "％").join("、").replace("、", "、B ").replace(/、(?=[\d.]+％$)/, "、C "), stats: {c: seen[2] / steps}};
    }
  };
  const api = {names: Object.keys(MODELS), run: (name, set, seed) => MODELS[name](set, dice(seed))};
  root.LensSim = api; if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
