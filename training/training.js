/* 練習コーナー：Math Detective と Math Builder の入口（練習専用。結果はどこにも保存しない）。
 *   MathTraining.mount(host, {katex, source, config, onResult}) -> {destroy} または null（両方のスイッチが切の時は何も出さない）
 *     source.index(kind)             [{file,subject,unit,items:[{id,title,screens:[{id,level}]}]}]。その種類を開いた時に1回だけ呼ぶ
 *     source.faces(kind, file)       問題だけの一覧 / source.key(kind, file, id) 1問分の正答側（必要になった時だけ呼ぶ）
 *     onResult(event)                将来の学習履歴・経験値・克服率の入口。今はアプリ側で何もしない
 * event = {schema:1, kind, id, itemId, level, subject, unit, contentHash, correct, score:{got,of}, hints, misconceptionIds, response, at} */
(function (root) {
  "use strict";
  const CONFIG = {detective: false, builder: false};            // 公開の判断まで両方とも切
  const NAMES = {detective: ["Math Detective", "証拠から推理して、答えや誤りを見つける"], builder: ["Math Builder", "カードを組み立てて、筋の通った答案を作る"]};
  const LEVEL = {1: "並べる", 2: "誤りを除く", 3: "空欄をうめる", 4: "一から組み立てる"};
  const PARTS = {detective: () => root.MathDetective, builder: () => root.MathBuilder};
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const btn = (text, act, cls) => { const b = el("button", cls, text); b.type = "button"; b.addEventListener("click", act); return b; };

  function mount(host, {katex, source, config = CONFIG, note = "練習用のため、結果や点数は記録されません。", onResult = () => {}, now = () => new Date().toISOString()}) {
    const kinds = Object.keys(NAMES).filter(k => config[k]);
    if (!kinds.length) return null;
    const done = new Map();                                     // この画面を開いている間だけの印
    const list = {};
    let part = null, gone = false, turn = 0;
    host.classList.add("mt");
    const screen = (...rows) => { part?.destroy(); part = null; if (!gone) { host.replaceChildren(...rows); host.scrollIntoView?.({block: "start"}); } };
    const title = (text, back) => { const h = el("header", "mt-head"); if (back) h.append(btn("← 戻る", back, "mt-back")); const t = el("h2", "", text); t.tabIndex = -1; h.append(t); return h; };
    async function wait(job, retry) {                           // 押し直した時に、前の読み込みが後から割り込まないようにする
      const mine = ++turn;
      try { const v = await job(); return mine === turn && !gone ? v : null; }
      catch (e) { if (mine === turn && !gone) screen(title("読み込めませんでした", home), el("p", "", "通信を確かめて、もう一度押してください。"), btn("もう一度読み込む", retry)); return null; }
    }
    function home() {
      turn++;
      const rows = kinds.map(k => { const b = btn("", () => enter(k), "mt-kind"); b.append(el("b", "", NAMES[k][0]), el("span", "", NAMES[k][1])); return b; });
      screen(title("練習コーナー"), el("p", "mt-note", note), ...rows);
    }
    async function enter(kind) {
      if (!list[kind]) { screen(title(NAMES[kind][0], home), el("p", "mt-note", "読み込んでいます…")); const v = await wait(() => source.index(kind), () => enter(kind)); if (!v) return; list[kind] = v; }
      units(kind);
    }
    function units(kind) {
      const rows = [], by = Map.groupBy ? Map.groupBy(list[kind], p => p.subject) : list[kind].reduce((m, p) => m.set(p.subject, [...(m.get(p.subject) || []), p]), new Map());
      for (const [subject, packs] of by) { const s = el("section"); s.append(el("h3", "", subject)); for (const p of packs) s.append(btn(p.unit + "（" + p.items.length + "問）", () => items(kind, p), "mt-unit")); rows.push(s); }
      screen(title(NAMES[kind][0], home), ...(rows.length ? rows : [el("p", "mt-note", "今、使える問題はありません。")]));
    }
    function items(kind, pack) {
      const rows = pack.items.map((it, i) => {
        const r = el("section", "mt-item"), g = el("div", "mt-levels"); r.append(el("h3", "", i + 1 + ". " + it.title));
        for (const s of it.screens) { const m = done.get(s.id), b = btn((s.level ? "Level " + s.level + " " + LEVEL[s.level] : "解く") + (m === undefined ? "" : m ? "　○" : "　もう一度"), () => play(kind, pack, s.id)); g.append(b); }
        r.append(g); return r;
      });
      screen(title(pack.subject + "　" + pack.unit, () => units(kind)), ...rows);
    }
    async function play(kind, pack, id) {
      const again = () => play(kind, pack, id), back = () => items(kind, pack);
      const face = await wait(async () => (await source.faces(kind, pack.file)).find(f => f.id === id), again);
      if (!face) return;
      const flat = pack.items.flatMap(it => it.screens.map(s => ({...s, item: it.id}))), n = flat.findIndex(s => s.id === id), box = el("div"), foot = el("div", "mt-foot");
      screen(title(pack.unit, back), box, foot);
      part = PARTS[kind]().mount(box, {face, katex, loadKey: () => source.key(kind, pack.file, id), onSubmit: x => {
        done.set(id, x.correct !== false);
        onResult({schema: 1, kind, ...x, itemId: flat[n].item, level: flat[n].level ?? null, subject: pack.subject, unit: pack.unit, at: now()});
      }});
      if (flat[n + 1]) foot.append(btn("次の問題へ", () => play(kind, pack, flat[n + 1].id)));
      foot.append(btn("一覧に戻る", back));
    }
    home();
    return {destroy() { gone = true; part?.destroy(); host.replaceChildren(); host.classList.remove("mt"); }};
  }
  const api = {mount, CONFIG};
  root.MathTraining = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
