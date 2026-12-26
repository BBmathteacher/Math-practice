// 共通テスト型の回答欄（1問分の画面）と、3分類・回答方式の設定。
// 採点は answer-format.js（端末の中だけ。通信・生成AIなし）。欄は、読み込み済みの正答から毎回組み立てる。
(function (root) {
  "use strict";
  // 停止スイッチ。sheet＝共通テスト型の回答欄、select＝CORE/STANDARD/RESERVE による出題。
  // sheet を true にするのは、selected=4 を許す Rules の反映後（docs/answer-sheet.md）。教員のプレビューでは常に試せる。
  const F = root.MathPracticeFeatures || {}, CONFIG = {sheet: F.sheet === true, select: F.select === true}; // features.js
  // 点数や順位・配信設定に関わる演習は4択のまま
  const MODES = new Set(["normal", "freeRetry", "retry", "spaced", "weak"]);
  const OTHER = 4;                         // どの選択肢とも違う答えの記録（mathPracticeAttempts の selected）
  const KIND = "・回答欄";                 // 学習記録の種別に付ける印
  const KANA = "アイウエオカキクケコサシスセソタチツテト", CIRCLE = "⓪①②③④⑤⑥⑦⑧⑨";
  const NOTES = {
    unit: "係数や値が 1 や 0 のときも、1・0 と答える。",
    frac: "分数は、それ以上約分できない形で答える。マイナスは分子につける。",
    reduce: "分数式は、それ以上約分できない形で答える。",
    root: "根号の中は、できるだけ小さい自然数にする。",
    factors: "かっこの順序は問わない。",
    multiple: "両辺を何倍かした方程式も正解になる。",
    ratio: "何倍かした比も正解になる。",
    all: "あてはまる値をすべて答える。2つ以上あるときは「，」で区切る。",
    order: "答えの順序は問わない。",
    sequence: "問題文の順に答える。",
    either: "「または」の前と後の順序は問わない。"
  };

  // ---- 3分類と、回答欄に対応しているか --------------------------------------------------------------------
  // question-select.js は教材ごとに「問題IDの昇順に1問1文字」。並びの印が合わない教材は、分類なし・4択で動く。
  function mark(ids) {
    let h = 0x811c9dc5;
    for (const ch of ids.join("\n")) h = Math.imul(h ^ ch.codePointAt(0), 0x01000193);
    return (h >>> 0).toString(16).padStart(8, "0");
  }
  const CLASS = {c: "CORE", s: "STANDARD", r: "RESERVE"};
  function index(data) {
    const done = new Map();
    let rows, size, groups;
    return (questions, q) => {
      if (rows !== questions || size !== questions.length) {
        rows = questions; size = questions.length; groups = new Map(); done.clear();
        for (const x of questions) { const own = groups.get(x.materialId); if (own) own.push(x.id); else groups.set(x.materialId, [x.id]); }
      }
      let table = done.get(q.materialId);
      if (!table) {
        const own = data?.[q.materialId], ids = [...new Set(groups.get(q.materialId) || [])].sort();
        table = own && own.k.length === ids.length && own.h === mark(ids) ? new Map(ids.map((id, i) => [id, own.k[i]])) : new Map();
        done.set(q.materialId, table);
      }
      const letter = table.get(q.id);
      return letter ? {select: CLASS[letter.toLowerCase()], sheet: letter !== letter.toLowerCase()} : {select: "", sheet: false};
    };
  }
  // CORE → STANDARD（分類のない問題も同じ扱い）→ RESERVE。すでに正解した問題は後ろ。同じ順位の中は渡された順（無作為）のまま
  function prioritize(questions, traitOf, solved = new Set()) {
    const rank = q => ({CORE: 0, RESERVE: 2}[traitOf(q).select] ?? 1) + (solved.has(q.id) ? 3 : 0);
    return questions.map((q, i) => [rank(q), i, q]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
  }

  // ---- 表示 -----------------------------------------------------------------------------------------------
  const esc = s => String(s).replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[c]);
  const HOLE = /⟦(\d+)⟧/g, SPOT = /[\uE100-\uE10F]/g;
  const COMMANDS = new Set("frac sqrt vec overrightarrow alpha beta gamma omega theta pi pm cdot times div le ge ne quad sin cos tan log left right".split(" "));
  const JAPANESE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+/gu;
  function fragment(source, holeTeX) {
    for (const m of source.matchAll(/\\([A-Za-z]+|.)/gs)) if (!COMMANDS.has(m[1]) && ![",", "!", " "].includes(m[1])) throw new Error("Unsupported command");
    return source.replace(HOLE, (_, n) => String.fromCharCode(0xE100 + Number(n))).replace(JAPANESE, w => "\\text{" + w + "}")
      .replace(SPOT, c => holeTeX(c.charCodeAt(0) - 0xE100));
  }
  function richText(katex, source, holeTeX = () => "", holeHTML = () => "") {
    return String(source).split("$").map((s, i) => i % 2
      ? '<span class="as-math">' + katex.renderToString("\\displaystyle " + fragment(s, holeTeX),
        {throwOnError: true, strict: "ignore", trust: c => c.command === "\\htmlData", output: "htmlAndMathml", maxExpand: 100, maxSize: 10}) + "</span>"
      : esc(s).replace(HOLE, (_, n) => holeHTML(Number(n)))).join("");
  }

  // 「1・0 と答える」は、答えに 1・0 がある時だけ出すとヒントになるため、数を入れる欄があれば必ず出す。
  const notesOf = sheet => [...(sheet.f.some(k => !Array.isArray(k)) ? ["unit"] : []), ...sheet.notes.filter(k => k !== "unit" && NOTES[k])];

  /* 1問分の回答欄を host に作る。
   *   sheet     answer-format.js の build() の結果
   *   onChange  入力が変わった時  onSubmit  Enter キー
   *   → {judge(), reveal(result), destroy()} */
  function mount(host, {sheet, katex, format = root.QuantumAnswerFormat, onChange = () => {}, onSubmit = () => {}}) {
    const kinds = sheet.f, values = kinds.map(() => ""), name = i => KANA[i];
    let at = 0, wrong = null;                 // wrong は採点後だけ
    const state = i => wrong ? (wrong.has(i) ? "bad" : "good") : i === at ? "now" : values[i] !== "" ? "in" : "none";
    const shown = i => values[i] === "" ? name(i) : Array.isArray(kinds[i]) ? CIRCLE[values[i]] : values[i].replace(/-/g, "−").replace(/,/g, "，");
    const boxTeX = i => {
      const v = values[i], number = v !== "" && !Array.isArray(kinds[i]);
      return "\\htmlData{hole=" + i + ",state=" + state(i) + "}{\\boxed{" + (number ? v.replace(/,/g, "{,}\\ ") : "\\text{" + shown(i) + "}") + "}}";
    };
    const boxHTML = i => '<span class="as-box" data-hole="' + i + '" data-state="' + state(i) + '">' + esc(shown(i)) + "</span>";

    host.innerHTML = '<p class="as-lay"></p><div class="as-strip" role="group" aria-label="回答欄"></div><div class="as-pick"></div>'
      + '<div class="as-pad" role="group" aria-label="入力キー"></div><ul class="as-notes"></ul>';
    const $ = s => host.querySelector(s);
    $(".as-notes").innerHTML = notesOf(sheet).map(k => "<li>" + NOTES[k] + "</li>").join("");

    function draw() {
      $(".as-lay").innerHTML = richText(katex, sheet.lay, boxTeX, boxHTML);
      $(".as-strip").innerHTML = kinds.map((_, i) => '<button type="button" data-hole="' + i + '" data-state="' + state(i) + '"' + (wrong ? " disabled" : "")
        + (i === at && !wrong ? ' aria-current="true"' : "") + ' aria-label="' + name(i) + "の欄 " + (values[i] === "" ? "未入力" : esc(shown(i))) + (wrong ? wrong.has(i) ? " 誤り" : " 正しい" : "")
        + '"><small>' + name(i) + "</small><b>" + (values[i] === "" ? "　" : esc(shown(i))) + "</b>" + (wrong ? "<i>" + (wrong.has(i) ? "×" : "○") + "</i>" : "") + "</button>").join("");
      const kind = kinds[at], choice = Array.isArray(kind);
      $(".as-pick").innerHTML = wrong || !choice ? "" : "<p>" + name(at) + " に入るものを選ぶ</p>" + kind.map((o, j) =>
        '<button type="button" data-key="' + j + '" aria-pressed="' + (values[at] === String(j)) + '"><b>' + CIRCLE[j] + "</b><span>" + richText(katex, o) + "</span></button>").join("");
      const keys = choice ? [] : ["7", "8", "9", "4", "5", "6", "1", "2", "3", "-", "0", ...(kind === "l" ? ["/", ".", ","] : kind === "d" ? ["."] : []), "back"];
      const label = {"-": "−", ",": "，", back: "消す"}, aria = {"-": "マイナス", ",": "区切り", ".": "小数点", "/": "分数の線", back: "1文字消す"};
      $(".as-pad").innerHTML = wrong ? "" : keys.map(k => '<button type="button" data-key="' + k + '"' + (aria[k] ? ' aria-label="' + aria[k] + '"' : "") + ">" + (label[k] || k) + "</button>").join("")
        + (kinds.length > 1 ? '<button type="button" class="as-next" data-key="next">次の欄へ</button>' : "");
    }
    // 描き直してもキーボードの位置を失わない
    function redraw() {
      const focus = host.contains(host.ownerDocument.activeElement) ? host.ownerDocument.activeElement : null;
      const find = focus?.dataset.key !== undefined ? '[data-key="' + focus.dataset.key + '"]' : focus?.dataset.hole !== undefined ? '.as-strip [data-hole="' + at + '"]' : "";
      draw();
      if (find) (host.querySelector(find) || host.querySelector('.as-strip [data-hole="' + at + '"]'))?.focus({preventScroll: true});
    }
    const move = i => { at = (i + kinds.length) % kinds.length; redraw(); };
    function press(key) {
      if (wrong) return;
      if (key === "next") return move(at + 1);
      const kind = kinds[at], now = values[at];
      if (key === "back") values[at] = Array.isArray(kind) ? "" : now.slice(0, -1);
      else if (Array.isArray(kind)) {
        if (!/^\d$/.test(key) || Number(key) >= kind.length) return;
        values[at] = key;
        for (let k = 1; k < kinds.length; k++) if (values[(at + k) % kinds.length] === "") { at = (at + k) % kinds.length; break; }
      } else {
        if (!(kind === "l" ? /^[-\d/.,]$/ : kind === "d" ? /^[-\d.]$/ : /^[-\d]$/).test(key) || now.length >= (kind === "l" ? 40 : 10)) return;
        // 「−」は先頭（並びの欄は区切りの後も）だけ。途中で押した時は符号を入れ替える
        if (key === "-" && kind !== "l") values[at] = now.startsWith("-") ? now.slice(1) : "-" + now;
        else values[at] += key;
      }
      onChange(values.every(v => v !== ""));
      redraw();
    }
    const click = e => {
      const b = e.target.closest("[data-key],[data-hole]");
      if (!b || !host.contains(b) || wrong) return;
      if (b.dataset.key !== undefined) press(b.dataset.key); else move(Number(b.dataset.hole));
    };
    const doc = host.ownerDocument;
    const type = e => {
      if (wrong || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || !host.getClientRects().length || doc.querySelector("dialog[open]") || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      const key = {Backspace: "back", "−": "-", "ー": "-", "、": ",", "，": ",", "。": "."}[e.key] ?? e.key.normalize("NFKC");
      if (e.key === "Enter") { if (!e.target.closest?.("button,summary,a")) { e.preventDefault(); onSubmit(); } }
      else if (e.key === "ArrowRight") move(at + 1);
      else if (e.key === "ArrowLeft") move(at - 1);
      else if (/^(?:[-\d/.,]|back)$/.test(key)) { e.preventDefault(); press(key); }
    };
    host.addEventListener("click", click);
    doc.addEventListener("keydown", type);
    draw();
    return {
      values: () => [...values],
      judge() {
        const r = format.judge(sheet, values);
        if (r.status === "blank") { const i = values.indexOf(""); if (i >= 0) move(i); }
        return r;
      },
      reveal(r) { wrong = new Set(r.wrong); draw(); },
      destroy() { host.removeEventListener("click", click); doc.removeEventListener("keydown", type); host.replaceChildren(); }
    };
  }

  // ---- 必要になった時だけ読み込む ---------------------------------------------------------------------------
  const pending = new Map(), base = root.document?.currentScript?.src;
  function script(path) {
    if (!pending.has(path)) pending.set(path, new Promise((resolve, reject) => {
      const node = root.document.createElement("script");
      const timer = root.setTimeout(() => node.onerror(), 10000);
      node.onload = () => { root.clearTimeout(timer); resolve(); };
      node.onerror = () => { root.clearTimeout(timer); node.remove(); pending.delete(path); reject(new Error("answer asset unavailable")); };
      node.src = new URL(path, base).href;
      root.document.head.append(node);
    }));
    return pending.get(path);
  }
  let lookup = null;
  const loadTraits = async () => { await script("question-select.js?v=1"); lookup ??= index(root.QuestionSelectData); };
  const loadSheet = async () => { const [, , katex] = await Promise.all([loadTraits(), script("answer-format.js?v=1"), root.MathPracticeMath.engine()]); return katex; };

  const PREF = "math-practice-answer-form";
  const preferred = () => { try { return root.localStorage.getItem(PREF) === "sheet" ? "sheet" : "choice"; } catch { return "choice"; } };
  const prefer = form => { try { root.localStorage.setItem(PREF, form); } catch { /* 保存できない端末では、その場だけ */ } };

  const api = {CONFIG, MODES, OTHER, KIND, NOTES, notesOf, mark, index, prioritize, fragment, richText, mount, loadTraits, loadSheet, preferred, prefer,
    traitOf: (questions, q) => lookup ? lookup(questions, q) : {select: "", sheet: false}};
  root.MathPracticeAnswerSheet = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
