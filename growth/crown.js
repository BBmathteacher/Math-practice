/* 名前の横の王冠（共通の部品）。色だけでなく、形でも区別できる：銅＝3つの山、銀＝5つの山と宝石、金＝5つの山と月桂樹、マスター証＝八つの角の紋章。
   MathCrown.badge(レベル) → SVG か null。MathCrown.maker() は「制作者」の印（王冠とは別の形。レベルの代わりにはならない） */
(function (root) {
  "use strict";
  const NS = "http://www.w3.org/2000/svg", RANK = [[100, "master", "マスター証"], [70, "gold", "金の王冠"], [50, "silver", "銀の王冠"], [30, "bronze", "銅の王冠"]];
  const three = "M4 24 2 9l8 6 6-10 6 10 8-6-2 15z", five = "M4 24 2 9l6 5 3-8 5 7 5-7 3 8 6-5-2 15z";
  const ART = {bronze: [["path", {d: three, fill: "#b87333", stroke: "#6d3f16"}]], silver: [["path", {d: five, fill: "#c3c9d0", stroke: "#59616b"}], ["circle", {cx: 16, cy: 20, r: 2.4, fill: "#245cc2"}]],
    gold: [["path", {d: five, fill: "#d4af37", stroke: "#7a5c00"}], ["path", {d: "M3 27q13 6 26 0M7 28l-3 3M12 29l-2 3M25 28l3 3M20 29l2 3", fill: "none", stroke: "#2f7d4f"}]],
    master: [["path", {d: "M16 1l4 6 7-2-2 7 6 4-6 4 2 7-7-2-4 6-4-6-7 2 2-7-6-4 6-4-2-7 7 2z", fill: "#174ea6", stroke: "#d4af37"}], ["path", {d: "M10 20V12l6 5 6-5v8", fill: "none", stroke: "#fff", "stroke-width": 2}]],
    maker: [["path", {d: "M6 26l2-8L22 4l6 6L14 24z", fill: "#e8f1ff", stroke: "#245cc2"}], ["path", {d: "M8 18l6 6", stroke: "#245cc2"}]]};
  function draw(id, label) { const s = document.createElementNS(NS, "svg"); for (const [k, v] of Object.entries({viewBox: "0 0 32 33", width: "1.35em", height: "1.35em", role: "img", "aria-label": label, class: "mg-crown is-" + id})) s.setAttribute(k, v); const t = document.createElementNS(NS, "title"); t.textContent = label; s.append(t); for (const [tag, a] of ART[id]) { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries({"stroke-width": 1.5, "stroke-linejoin": "round", ...a})) e.setAttribute(k, v); s.append(e); } return s; }
  root.MathCrown = {rank: lv => RANK.find(r => lv >= r[0])?.[1] || "", badge: lv => { const r = RANK.find(r => lv >= r[0]); return r ? draw(r[1], r[2]) : null; }, maker: () => draw("maker", "教材の制作者")};
})(typeof window !== "undefined" ? window : globalThis);
