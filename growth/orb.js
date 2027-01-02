/* 成長オブジェクトのつなぎ役。図形・王冠・演出は AI Studio の素材（evolution-*.js・crown.js）をそのまま使い、ここでは本番のレベルと色だけを渡す。
   通信・保存はしない。図形の部品は、初めて表示する時に読み込む。読み込めない時は「Lv◯」の文字だけを出す。
   MathOrb.make({level, color, label, slot}) → 要素、MathOrb.figure(level) → 図形の名前、MathOrb.celebrate(前, 後, {color, opened}) → 演出 */
(function (root) {
  "use strict";
  const PARTS = ["evolution-meshes-ext.js", "evolution-renderer.js", "evolution-fx.js"], CROWNS = [30, 50, 70, 100];
  const COLOR = {blue: "sapphire", green: "emerald", purple: "amethyst", gold: "royal_gold"};            // 本番で選べる4色 → AI Studio の色
  const SLOT = {cockpit: {size: 184, rotationMode: "gentle"}, hero: {size: 290, rotationMode: "gentle"}, small: {size: 230, rotationMode: "static"}};
  const D = () => root.MathEvolutionData, clamp = n => Math.max(1, Math.min(100, Math.round(Number(n) || 1)));
  const crownAt = level => CROWNS.filter(c => level >= c).pop() || 0;
  /** レベルと色 → 図形の設定。段階は AI Studio の21段階（5レベルごと）、形は各段階の基本形 */
  function config(level, color = "blue") {
    const lv = clamp(level), s = D().stageForLevel(lv);
    return {stageId: s.id, variantId: s.defaultVariant, mainColorId: COLOR[color] || COLOR.blue, subColorId: "aqua", dualEnabled: lv >= D().PROVISIONAL_DUAL_COLOR_LEVEL, materialId: "CRYSTAL", glow: 0.62, crownLevel: crownAt(lv)};
  }
  const figure = level => { const s = D().stageForLevel(clamp(level)); return {index: s.index, of: D().STAGES.length, name: s.jp.split("・").pop().replace(/（.*$/, ""), from: s.minLevel}; };
  /** 前と後のレベル → 出す演出を1つだけ決める（マスター証 > 王冠 > 図形の進化 > レベルアップ）。上がっていなければ null */
  function plan(from, to, {color = "blue", opened = []} = {}) {
    const a = clamp(from), b = clamp(to); if (b <= a) return null;
    const before = config(a, color), after = config(b, color), f = figure(b), more = opened.length ? "「" + opened.slice(0, 2).join("」「") + "」が使えるようになりました。" : "";
    const base = {before, after, kicker: "LEVEL UP", title: "Lv." + b + " に到達しました", detail: more || "学習の積み重ねが、経験値に反映されました。"};
    if (b === 100) return {...base, kind: "lv100", kicker: "INFINITY ASCENSION", title: "Lv.100 に到達しました", detail: "マスター証を獲得し、図形が最後の姿になりました。" + more};
    if (after.crownLevel > before.crownLevel) return {...base, kind: "crown", kicker: "CROWN AWARDED", title: {30: "銅", 50: "銀", 70: "金"}[after.crownLevel] + "の王冠を獲得しました", detail: "Lv." + b + " に到達しました。図形は「" + f.name + "」になりました。" + more, done: "王冠 獲得"};
    if (after.stageId !== before.stageId) return {...base, kind: "evolve", kicker: "OBJECT EVOLUTION", title: "図形が「" + f.name + "」に進化しました", detail: "Lv." + b + " に到達しました。" + more};
    return {...base, kind: "levelup"};
  }

  let ready = null; const slots = new Map();
  const load = name => new Promise((ok, no) => { const n = Object.assign(document.createElement("script"), {src: "growth/" + name + "?v=1", async: false}); n.onload = ok; n.onerror = () => { n.remove(); no(Error(name)); }; document.head.append(n); });
  function parts() {
    return ready ||= Promise.all(PARTS.map(load)).then(() => { const m = root.matchMedia?.("(prefers-reduced-motion: reduce)"); m?.addEventListener?.("change", () => root.MathEvolutionRenderer.setReducedMotion(m.matches)); }).catch(e => { ready = null; throw e; });
  }
  /** 図形の枠。同じ場所（slot）は描き直しの時も同じものを使い回す（回転が最初に戻らず、canvas も増えない） */
  function make({level, color = "blue", label = "", slot = "hero"}) {
    const sign = [clamp(level), color, label].join("|"), old = slots.get(slot); if (old?.sign === sign && old.box.isConnected) return old.box;
    const box = document.createElement("div"), text = document.createElement("b"); box.className = "mg-orb is-" + slot; box.dataset.color = color; box.setAttribute("role", "img"); box.setAttribute("aria-label", label || "成長オブジェクト Lv." + clamp(level)); text.textContent = "Lv" + clamp(level); box.append(text); slots.set(slot, {sign, box});
    parts().then(() => { const art = document.createElement("span"); art.className = "mg-orb-art"; art.setAttribute("aria-hidden", "true"); root.MathEvolutionRenderer.createInstance(art, {...config(level, color), ...SLOT[slot], showGrid: slot === "hero"}); box.classList.add("is-drawn"); box.append(art); }).catch(e => console.warn("orb", e?.message));
    return box;
  }
  /** 演出を出す。出せたら true */
  async function celebrate(from, to, options) { const p = plan(from, to, options); if (!p) return false; await parts(); root.MathEvolutionFX.play(p.kind, p); return true; }
  function stop() { root.MathEvolutionFX?.close(); slots.clear(); }
  const api = {config, figure, plan, make, celebrate, stop, parts}; root.MathOrb = api; if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
