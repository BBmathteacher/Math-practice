/* 教材づくりの計算（通信も保存もしない部品）。計算問題のテンプレート、入力の検査、進む順番。生徒の端末と教員の承認画面で、同じ式から同じ問題を作り直して確かめる。
   テンプレート：数を決めると、問題・正答・典型的な誤答・解説が決まった式で出る。生成AIは使わない。全部の数の組は tests/check_templates.py で別の計算（Python）と照合する */
(function (root) {
  "use strict";
  const gcd = (a, b) => b ? gcd(b, a % b) : Math.abs(a);
  const frac = (p, q) => { if (!q) throw Error("0で割っています"); const s = p * q < 0 ? "-" : "", g = gcd(p, q); p = Math.abs(p) / g; q = Math.abs(q) / g; return q === 1 ? s + p : s + "\\frac{" + p + "}{" + q + "}"; };
  const S = n => n < 0 ? " - " + -n : " + " + n;                                     // 後ろに続く数
  const C = (n, v, head) => !n ? "" : (head ? (n < 0 ? "-" : "") : n < 0 ? " - " : " + ") + (Math.abs(n) === 1 && v ? "" : Math.abs(n)) + v;
  const poly = (cs, v = "x") => { let s = ""; cs.forEach((c, i) => { const d = cs.length - 1 - i; s += C(c, d ? v + (d > 1 ? "^" + d : "") : "", !s); }); return s || "0"; };
  const P = n => n < 0 ? "(" + n + ")" : String(n), perm = (n, r) => { let x = 1; for (let i = 0; i < r; i++) x *= n - i; return x; }, comb = (n, r) => perm(n, r) / perm(r, r);
  const F = (p, q, v) => frac(p, q).replace(/^(-?)1$/, "$1").replace(/^(-?)(\\frac\{)(1?)(\d*)\}/, (m, sign, f, one, rest) => sign + f + (one && !rest ? "" : one + rest) + v + "}").replace(/^(-?\d*)$/, "$1" + v);   // p/q × v
  const pair = (p, q) => p === q ? "x = " + p : "x = " + Math.min(p, q) + ",\\ " + Math.max(p, q), point = (x, y) => "(" + x + ",\\ " + y + ")", cx = (a, b) => !b ? String(a) : !a ? C(b, "i", true) : a + C(b, "i");
  const R = (key, label, lo, hi, not = []) => ({key, label, lo, hi, not}), D = "$";
  /** 計算問題の形式。準備中 */
  const T = {};
  /** 決めた数 → 問題。4つの選択肢はすべてちがう。並びは番号から決まる */
  function make(id, values, salt = "") {
    const t = T[id]; if (!t) throw Error("ない形式です");
    if (Object.keys(values || {}).length !== t.params.length) throw Error("数がたりません");
    const v = Object.fromEntries(t.params.map(p => [p.key, values[p.key]])); for (const p of t.params) if (!Number.isInteger(v[p.key]) || v[p.key] < p.lo || v[p.key] > p.hi || p.not.includes(v[p.key])) throw Error(p.label + " は " + p.lo + "〜" + p.hi + (p.not.length ? "（" + p.not.join("・") + " をのぞく）" : "") + " の整数です");
    if (t.ok && !t.ok(v)) throw Error("この数の組では、問題になりません。別の数にしてください");
    const [text, answer, wrong, why] = t.make(v), bad = [...new Set(wrong)].filter(w => w !== answer).slice(0, 3); if (bad.length < 3) throw Error("選択肢が重なります。別の数にしてください");
    const rows = [answer, ...bad].map((c, i) => [hash(id + JSON.stringify(v) + salt + i), c]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
    return {text, choices: rows.map(c => D + c + D), answer: rows.indexOf(answer), why};
  }
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13; return h >>> 0; }
  /** 使える数を、番号から決めて出す（「数を入れる」のおまかせ） */
  function suggest(id, seed) { for (let k = 0; k < 200; k++) { const v = Object.fromEntries(T[id].params.map(p => [p.key, p.lo + hash(seed + "|" + k + p.key) % (p.hi - p.lo + 1)])); try { make(id, v); return v; } catch {} } throw Error("作れませんでした"); }

  // ---- 作品 ----
  const KINDS = {drill: {label: "計算ドリル", lv: 50}, problem: {label: "オリジナル問題", lv: 70}, detective: {label: "Math Detective", lv: 70}, builder: {label: "Math Builder", lv: 70}, lens: {label: "Math Lens", lv: 70}, special: {label: "特別チャレンジ", lv: 70}, idea: {label: "新しい学習コンテンツ", lv: 70}, archive: {label: "次世代アーカイブ", lv: 95}};
  const STATUS = {draft: "下書き", submitted: "確認待ち", working: "共同制作中", trial: "LABで試用中", published: "公開中", returned: "差し戻し", declined: "見送り", stopped: "公開停止"};
  const NEXT = {student: {draft: ["submitted"], returned: ["submitted", "draft"], submitted: ["draft"], working: [], trial: [], published: [], declined: [], stopped: []},
    teacher: {draft: [], submitted: ["returned", "declined", "working", "trial", "published"], working: ["returned", "declined", "trial", "published"], trial: ["working", "published", "stopped"], published: ["stopped"], stopped: ["working", "published"], returned: [], declined: []}};
  const can = (role, from, to, kind) => NEXT[role][from]?.includes(to) && !(kind === "drill" && to === "working" && from === "submitted");
  const need = kind => KINDS[kind].lv >= 70 ? 70 : 50;                                // 教員の確認が要る資格（50 か 70）
  const LIMIT = {title: 40, note: 200, min: 5, max: 20, text: 2000, talk: 300, body: 40000, waiting: 2};
  const FIELDS = {problem: ["問題文", "解答", "解説"], detective: ["問題文", "答案の行", "まちがいの行", "理由", "正しい行"], builder: ["問題文", "答え", "部品", "まぎらわしい部品"], lens: ["場面と疑問", "数学のモデル", "問い", "考え方", "まとめ", "数の出どころ"], special: ["ねらい", "取り組む内容", "達成の条件"], idea: ["どんな学習か", "やり方の例", "数学のどこが身につくか"], archive: ["後輩への助言"]};
  // 書き方の案内。Detective・Builder・Lens は、この形で書くと、そのまま解けて、正式な教材の候補として書き出せる
  const HINT = {"答案の行": "1行に1つの手順を、上から順に（3〜8行）。最初のまちがいは1か所だけ", "まちがいの行": "上から何行目か、数字だけ", "理由": "なぜまちがいか", "正しい行": "その行の、正しい形",
    "部品": "正しい答案を、1行に1つずつ、正しい順に（3〜9行）", "まぎらわしい部品": "1行に1つ（1〜4行）。　まちがった部品｜代わりになる部品の行番号｜なぜちがうか", "問い": "1行に1つ（1〜5行）。　問いの文｜選択肢｜選択肢…　正しい選択肢の前に ○ を付ける",
    "場面と疑問": "身近な場面と、知りたいこと", "数学のモデル": "どの式・考え方で表すか", "数の出どころ": "調べた本や統計の名前。自分で決めた数なら「仮の値」"};
  /** 解き終わるまで見せない欄 */
  const SECRET = ["答案の行", "まちがいの行", "理由", "正しい行", "答え", "部品", "まぎらわしい部品", "問い", "考え方", "まとめ", "解答", "解説"];
  const lines = t => String(t || "").split("\n").map(x => x.trim()).filter(Boolean);
  /** 書いた文を、正式な教材と同じ部品に分ける → {bad, parts}。parts は bad がない時だけ使う */
  function structure(kind, b) {
    const t = b.text || {}, bad = [], say = (ok, m) => { if (!ok) bad.push(m); }, one = k => String(t[k] || "").trim(); let parts = null;
    if (kind === "detective") {
      const steps = lines(t["答案の行"]), n = Number(one("まちがいの行").normalize("NFKC")); say(steps.length >= 3 && steps.length <= 8, "答案の行は3〜8行にしてください（今は" + steps.length + "行）。"); say(new Set(steps).size === steps.length, "同じ答案の行が2つあります。"); say(Number.isInteger(n) && n >= 1 && n <= steps.length, "まちがいの行は、1〜" + steps.length + " の数字にしてください。"); say(steps[n - 1] !== one("正しい行"), "正しい行が、まちがいの行と同じです。");
      parts = {question: one("問題文"), steps, wrong: n, why: one("理由"), fixed: one("正しい行")};
    } else if (kind === "builder") {
      const cards = lines(t["部品"]), dummies = lines(t["まぎらわしい部品"]).map(x => x.split("｜").map(y => y.trim())); say(cards.length >= 3 && cards.length <= 9, "部品は3〜9行にしてください（今は" + cards.length + "行）。"); say(dummies.length >= 1 && dummies.length <= 4, "まぎらわしい部品は1〜4行にしてください。");
      dummies.forEach((d, i) => { const n = Number((d[1] || "").normalize("NFKC")); say(d.length === 3 && d[0] && d[2] && Number.isInteger(n) && n >= 1 && n <= cards.length, "まぎらわしい部品の" + (i + 1) + "行目は「部品｜行番号｜理由」の形にしてください。"); }); say(new Set([...cards, ...dummies.map(d => d[0])]).size === cards.length + dummies.length, "同じ部品が2つあります。");
      parts = {question: one("問題文"), answer: one("答え"), cards, dummies: dummies.map(d => ({text: d[0], pair: Number((d[1] || "").normalize("NFKC")), why: d[2] || ""}))};
    } else if (kind === "lens") {
      const asks = lines(t["問い"]).map(x => x.split("｜").map(y => y.trim())); say(asks.length >= 1 && asks.length <= 5, "問いは1〜5行にしてください。");
      asks.forEach((a, i) => { const opts = a.slice(1), plain = opts.map(o => o.replace(/^[○◯]\s*/, "")); say(a[0] && opts.length >= 2 && opts.length <= 5 && plain.every(Boolean) && new Set(plain).size === plain.length && opts.filter(o => /^[○◯]/.test(o)).length === 1, (i + 1) + "つ目の問いは、「問いの文｜選択肢｜選択肢」（選択肢は2〜5個、○は1つ）にしてください。"); });
      parts = {scene: one("場面と疑問"), model: one("数学のモデル"), asks: asks.map(a => ({text: a[0], options: a.slice(1).map(o => o.replace(/^[○◯]\s*/, "")), answer: a.slice(1).findIndex(o => /^[○◯]/.test(o))})), why: one("考え方"), summary: one("まとめ"), source: one("数の出どころ")};
    } else return {bad: [], parts: null};
    for (const [k, x] of Object.entries(t)) if ((String(x).match(/\$/g) || []).length % 2) bad.push(k + "の $ の数が合いません（数式は $ ではさみます）。");
    return {bad, parts};
  }
  /** 解ける形にする。並べ方がちがっても正しいことがある「部品」は、対になる2〜3枚から選ぶ問いにして、正しい答えを誤りにしない */
  function quiz(kind, b) {
    const {bad, parts: p} = structure(kind, b); if (!p || bad.length) return []; const mix = (q, right, rest, why) => { const rows = [right, ...rest].map(c => [hash(q + c), c]).sort((x, y) => x[0] - y[0]).map(x => x[1]); return {text: q, choices: rows, answer: rows.indexOf(right), why}; };
    if (kind === "detective") return [{text: p.question + "\n次の答案で、最初にまちがえた行はどれですか。", choices: p.steps.map((x, i) => i + 1 + "行目：" + x), answer: p.wrong - 1, why: p.why + "　正しくは：" + p.fixed}];
    if (kind === "builder") return [...new Set(p.dummies.map(d => d.pair))].sort((x, y) => x - y).map(n => { const set = p.dummies.filter(d => d.pair === n); return mix(p.question + "\n" + (n > 1 ? "ここまでの答案：" + p.cards.slice(0, n - 1).join(" ／ ") + "\n" : "") + "次に入る部品はどれですか。", p.cards[n - 1], set.map(d => d.text), set.map(d => d.why).join("　")); });
    return p.asks.map(a => ({text: a.text, choices: a.options, answer: a.answer, why: p.why}));
  }
  /** 正式な教材の候補として書き出す形。生徒の番号・氏名は入れない */
  const formal = w => { const {bad, parts} = structure(w.kind, w.body); return bad.length || !parts ? null : {schema: 2, kind: w.kind, origin: {creation: w.id, version: w.rev}, unit: w.body.unit, level: w.body.level, title: w.body.title, parts}; };

  /** 制作者の表示。本人の希望と、教員の承認がそろった時だけ、名前かニックネームを出す */
  const MAKER = {none: "匿名にする", nick: "ニックネームを出す", real: "名前を出す"};
  const shown = w => w.nameOk && w.show !== "none" && MAKER[w.show] ? (w.show === "nick" ? w.nick : w.name) || "" : "";

  /** 中身 body = {title, note, unit, level, items:[{q:問題番号,s,m}|{t:形式,p:数}], text:{欄:文}}。clear＝自分で全問正解した中身の印 */
  const mark = b => hash(JSON.stringify([b.items || [], b.text || {}])).toString(36);
  function validate(kind, b, {submit = false} = {}) {
    const bad = [], str = (x, n) => typeof x === "string" && x.length <= n; if (!KINDS[kind]) return ["種類がありません。"];
    if (!str(b.title, LIMIT.title) || !b.title.trim()) bad.push("名前を入れてください（" + LIMIT.title + "字まで）。"); if (!str(b.note || "", LIMIT.note)) bad.push("説明は" + LIMIT.note + "字までです。"); if (!b.unit) bad.push("単元を選んでください。"); if (!["beginner", "standard", "advanced"].includes(b.level)) bad.push("難易度を選んでください。");
    const items = b.items || []; if (["drill", "archive"].includes(kind)) {
      const lo = kind === "archive" ? 5 : LIMIT.min, hi = kind === "archive" ? 5 : LIMIT.max; if (items.length < lo || items.length > hi) bad.push("問題は" + (lo === hi ? lo : lo + "〜" + hi) + "問にしてください（今は" + items.length + "問）。");
      if (new Set(items.map(i => JSON.stringify(i))).size !== items.length) bad.push("同じ問題が2回入っています。");
      items.forEach((i, n) => { if (i.q) { if (!str(i.q, 200) || !str(i.m, 200) || !str(i.s, 40)) bad.push(n + 1 + "問目を読み取れません。"); } else try { make(i.t, i.p); } catch (e) { bad.push(n + 1 + "問目：" + e.message + "。"); } });
    }
    for (const f of FIELDS[kind] || []) { const t = b.text?.[f] || ""; if (!str(t, LIMIT.text)) bad.push(f + "は" + LIMIT.text + "字までです。"); else if (submit && !t.trim()) bad.push(f + "を書いてください。"); }
    if (submit) bad.push(...structure(kind, b).bad);
    if (submit && kind === "drill" && b.clear !== mark(b)) bad.push("提出の前に、自分で全問を解いて、全問正解してください。");
    if (submit && !b.own) bad.push("「自分で作り、本やサイトから写していない」を確かめてください。"); if (JSON.stringify(b).length > LIMIT.body) bad.push("中身が大きすぎます。");
    return bad;
  }
  // ---- 反例ハンター（LAB）。if が成り立ち、then が成り立たない数が反例。never＝反例がない（本当に正しい）命題 ----
  const int = n => Number.isInteger(n), prime = n => { if (n < 2) return false; for (let i = 2; i * i <= n; i++) if (n % i === 0) return false; return true; };
  // 命題そのもの（問題と答え）は公開リポジトリに置かない。mpSettings/growthContent から、開いた時に受け取る（load）
  let HUNT = [];
  const OPS = {"+": (...a) => a.reduce((x, y) => x + y), "*": (...a) => a.reduce((x, y) => x * y), "-": (a, b) => a - b, "/": (a, b) => a / b, "%": (a, b) => a % b, "^": (a, b) => a ** b, "==": (a, b) => a === b, "!=": (a, b) => a !== b, ">": (a, b) => a > b, ">=": (a, b) => a >= b, "<": (a, b) => a < b, and: (...a) => a.every(Boolean), int, prime};
  const calc = (e, at) => Array.isArray(e) ? OPS[e[0]](...e.slice(1).map(x => calc(x, at))) : typeof e === "string" ? at[e] : e;
  const sound = (e, vars) => Array.isArray(e) ? Object.hasOwn(OPS, e[0]) && e.length > 1 && e.slice(1).every(x => sound(x, vars)) : typeof e === "string" ? vars.includes(e) : ["number", "boolean"].includes(typeof e);
  /** 登録する中身の検査。{cards: {単元: [[名前, 使う場面, 手順]]}, hunt: [{id, text, vars, if, then, why, …}]} */
  const contentBad = c => [c?.schema !== 1 && "形式が違います。", !(c?.cards && Object.values(c.cards).every(r => Array.isArray(r) && r.every(x => x.length === 3 && x.every(t => typeof t === "string" && t)))) && "解法カードを読み取れません。", !(Array.isArray(c?.hunt) && new Set(c.hunt.map(h => h.id)).size === c.hunt.length && c.hunt.every(h => h.id && h.text && h.why && h.vars?.length && sound(h.if, h.vars) && sound(h.then, h.vars))) && "反例ハンターの命題を読み取れません。"].filter(Boolean);
  const load = c => { HUNT = (c?.hunt || []).map(h => ({...h, hyp: (...x) => calc(h.if, Object.fromEntries(h.vars.map((v, i) => [v, x[i]]))), holds: (...x) => calc(h.then, Object.fromEntries(h.vars.map((v, i) => [v, x[i]])))})); return HUNT; };
  /** 答えた数 → {ok, text}。null＝「反例はない」 */
  function hunt(id, xs) {
    const h = HUNT.find(x => x.id === id); if (xs === null) return h.never ? {ok: true, text: "そのとおり、反例はありません。"} : {ok: false, text: "反例があります。0や負の数、分数、小さい数を試してみよう。"};
    if (xs.length !== h.vars.length || xs.some(x => !Number.isFinite(x) || Math.abs(x) > 1e6)) return {ok: false, again: true, text: "数を入れてください（−100万〜100万）。"};
    if (h.whole && !xs.every(int)) return {ok: false, again: true, text: "整数を入れてください。"}; if (xs.some(x => x < (h.min ?? -Infinity) || x > (h.max ?? Infinity))) return {ok: false, again: true, text: "この命題の条件に合わない数です。"};
    if (!h.hyp(...xs)) return {ok: false, text: "その数は、「ならば」の前の条件を満たしていません。"}; return h.holds(...xs) ? {ok: false, text: "その数では、命題が成り立ちます。ほかの数を試そう。"} : {ok: true, text: "反例です！"};
  }
  const api = {T, make, suggest, hash, KINDS, STATUS, NEXT, can, need, LIMIT, FIELDS, mark, validate, HINT, SECRET, structure, quiz, formal, MAKER, shown, hunts: () => HUNT, load, contentBad, hunt};
  root.MathCreatorEngine = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
