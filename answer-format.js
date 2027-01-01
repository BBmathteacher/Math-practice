/* QUANTUM Answer Engine 2：4択の正答から、共通テスト型の回答欄を端末の中で組み立てて採点する。
 * 依存なし・通信なし・生成AIなし。問題ごとの追加データは要らない（欄は正答の式から毎回同じ形で決まる）。
 *   build(question)               -> {ok:true, lay, f, a, notes, …} | {ok:false, why}
 *   judge(sheet, inputs)          -> {status, correct, wrong:[欄の番号], choice, reason}
 * status  "correct" | "unsimplified"（値は正しいが約分・根号の整理が足りない） | "wrong" | "blank" | "invalid"
 * choice  4択の誤答と同じ値ならその番号。どれとも違えば null
 * f の種類 "i" 整数、"d" 小数、"l" 個数を決めない数の並び、配列＝選択肢 */
(function (root) {
  "use strict";
  const VERSION = "qaf-1", MAX_HOLES = 9, MAX_MARKS = 20;
  class Unfit extends Error {}
  const no = why => { throw new Unfit(why); };

  // ---- 式の読み取り ------------------------------------------------------------------------------
  const GREEK = {alpha: "α", beta: "β", theta: "θ", omega: "ω", gamma: "γ", pi: "π"};
  const FN = new Set(["sin", "cos", "tan"]);
  const plainTeX = s => s.replace(/\\(?:left|right)(?![A-Za-z])/g, "").replace(/\\quad|\\[,;:! ]/g, " ").replace(/−/g, "-").replace(/≦/g, "\\le ").replace(/≧/g, "\\ge ");
  const TOKEN = /\s*(?:(\d+(?:\.\d+)?)|\\([A-Za-z]+)|(log|dy|dx|dt|[A-Z]{2,}|[A-Za-zα-ωℓ]\u0304?)|(\S))/uy;
  function tokens(source) {
    const s = plainTeX(source), out = [];
    TOKEN.lastIndex = 0;
    while (TOKEN.lastIndex < s.length) {
      const at = TOKEN.lastIndex, m = TOKEN.exec(s);
      if (!m) { if (/^\s*$/.test(s.slice(at))) break; no("読めない記号"); }
      if (m[1]) out.push({t: "num", v: m[1]});
      else if (m[2]) out.push(GREEK[m[2]] ? {t: "let", v: GREEK[m[2]]} : {t: "cmd", v: m[2]});
      else if (m[3]) out.push(m[3] === "log" ? {t: "cmd", v: "log"} : {t: "let", v: m[3]});
      else out.push({t: "sym", v: m[4]});
    }
    return out;
  }
  const num = v => ({k: "num", v: String(v)}), named = n => ({k: "var", n});
  function parse(source) {
    const T = tokens(source);
    let i = 0;
    const at = (v, o = 0) => T[i + o]?.v === v && T[i + o].t !== "let", eat = v => { if (!at(v)) no("式を読み取れない"); i++; };
    const group = () => { eat("{"); const x = sum(); eat("}"); return x; };
    const raw = () => { eat("{"); let s = "", d = 0; for (; T[i] && !(at("}") && !d); i++) { d += at("{") - at("}"); s += (T[i].t === "cmd" ? "\\" : "") + T[i].v; } eat("}"); return s; };
    function sum() {
      const xs = [];
      let sign = 1, first = true;
      for (;;) {
        if (at("+") || at("-")) { sign = at("-") ? -1 : 1; i++; if (at("+") || at("-")) no("符号が続く"); }
        else if (at("pm")) { i++; const b = term(); return {k: "pm", a: xs.length ? (xs.length > 1 ? {k: "add", xs} : xs[0]) : null, b}; }
        else if (!first) break;
        const x = term();
        xs.push(sign < 0 ? {k: "neg", a: x} : x);
        sign = 1; first = false;
        if (!(at("+") || at("-") || at("pm"))) break;
      }
      return xs.length > 1 ? {k: "add", xs} : xs[0];
    }
    const starts = () => T[i] && (T[i].t === "num" || T[i].t === "let" || at("(") || at("{") || at("|") && !bars || ["frac", "sqrt", "vec", "overrightarrow", "log", "sin", "cos", "tan"].some(c => T[i].t === "cmd" && T[i].v === c));
    let bars = 0;
    function term() {
      const xs = [power()];
      for (;;) {
        if (at("cdot") || at("times")) { i++; const s = at("-") ? (i++, -1) : 1, x = power(); xs.push(s < 0 ? {k: "neg", a: x} : x); }
        else if (at("div") || at("/")) { i++; const b = power(); xs.push({k: "frac", a: xs.pop(), b}); }
        else if (starts()) { if (T[i].t === "num" && T[i - 1].t === "num") no("数が続く"); xs.push(power()); }
        else break;
      }
      return xs.length > 1 ? {k: "mul", xs} : xs[0];
    }
    function exponent() {
      if (at("{")) return group();
      const t = T[i];
      if (t?.t === "num" && /^\d+$/.test(t.v)) { if (t.v.length > 1) { T[i] = {t: "num", v: t.v.slice(1)}; return num(t.v[0]); } i++; return num(t.v); }
      if (t?.t === "let") { i++; return named(t.v); }
      no("指数を読み取れない");
    }
    function power() {
      let x = atom();
      for (;;) {
        if (at("^")) { i++; x = {k: "pow", a: x, b: exponent()}; }
        else if (at("!")) { i++; x = {k: "fact", a: x}; }
        else if (at("°")) { i++; x = {k: "deg", a: x}; }
        else return x;
      }
    }
    // sin 2x、cos(x+1) の角：かっこ、または続く数・文字・分数まで
    function argument() {
      if (at("(")) { i++; const x = sum(); eat(")"); return {x, paren: true}; }
      if (at("{")) { const x = group(), whole = ["num", "var"].includes(strip(x).k); return {x, paren: !whole}; }   // log{(…)}：続く ^ は関数の累乗
      const s = at("-") ? (i++, -1) : 1, xs = [power()];
      while (T[i] && (T[i].t === "num" || T[i].t === "let" || at("frac") || at("sqrt")) && !(xs.length && xs.at(-1).k === "deg")) xs.push(power());
      const x = xs.length > 1 ? {k: "mul", xs} : xs[0];
      return {x: s < 0 ? {k: "neg", a: x} : x, paren: false};
    }
    function atom() {
      const t = T[i];
      if (!t) no("式が途中で終わる");
      if (t.t === "num") { i++; return num(t.v); }
      if (t.t === "let") {
        i++;
        let n = t.v;
        while (at("'")) { i++; n += "'"; }
        if (at("_")) { i++; n += "_{" + (at("{") ? raw() : T[i++].v) + "}"; }
        if (/^[fghFGPEVσ]'*$/.test(n) && at("(")) {
          let d = 0; n += "";
          do { d += at("(") - at(")"); n += (T[i].t === "cmd" ? "\\" + T[i].v + " " : T[i].v); i++; } while (d && T[i]);
        }
        return named(n);
      }
      if (at("(")) { i++; const x = sum(); eat(")"); return x.k === "add" || x.k === "pm" ? x : {k: "par", a: x}; }
      if (at("{") && at("}", 1) && at("^", 2)) {
        i += 3;
        const b = at("{") ? group() : num(T[i++].v);
        if (!at("sqrt") || b.k !== "num") no("読めない左上の添字");
        i++;
        return {k: "root", a: group(), b};
      }
      if (at("{")) return group();
      if (at("|")) { i++; bars++; const x = sum(); bars--; eat("|"); return {k: "abs", a: x}; }
      if (t.t !== "cmd") no("読めない記号 " + t.v);
      i++;
      if (t.v === "frac") { const a = group(), b = group(); return {k: "frac", a, b}; }
      if (t.v === "sqrt") return {k: "sqrt", a: group()};
      if (t.v === "vec" || t.v === "overrightarrow") return named("\\" + t.v + "{" + raw() + "}");
      if (FN.has(t.v)) { let p = null; if (at("^")) { i++; p = exponent(); } const {x, paren} = argument(); if (!p && at("^")) { i++; p = exponent(); } return {k: "fn", n: t.v, p, a: x, paren}; }
      if (t.v === "log") { let b = null, p = null; if (at("_")) { i++; b = at("{") ? group() : num(T[i++].v); } if (at("^")) { i++; p = exponent(); } if (at("|")) return {k: "log", b, p, a: atom(), paren: false}; const {x, paren} = argument(); if (!p && at("^")) { i++; p = exponent(); } return {k: "log", b, p, a: x, paren}; }
      no("未対応の命令 " + t.v);
    }
    const out = sum();
    if (i < T.length) no("式の後ろに余分な記号");
    return out;
  }

  // ---- 値（複素数）。文字には決まった値を入れ、3組の値で比べる ------------------------------------------
  const POINTS = 3;
  const cx = (a, b = 0) => [a, b];
  const mul = (x, y) => [x[0] * y[0] - x[1] * y[1], x[0] * y[1] + x[1] * y[0]];
  const div = (x, y) => { const d = y[0] * y[0] + y[1] * y[1]; if (!d) throw new RangeError("0で割る"); return [(x[0] * y[0] + x[1] * y[1]) / d, (x[1] * y[0] - x[0] * y[1]) / d]; };
  const ln = x => { if (!x[0] && !x[1]) throw new RangeError("log 0"); return [Math.log(Math.hypot(...x)), Math.atan2(x[1] + 0, x[0])]; };
  const exp = x => { const r = Math.exp(x[0]); return [r * Math.cos(x[1]), r * Math.sin(x[1])]; };
  function pow(x, y) {
    if (!y[1] && Number.isInteger(y[0]) && Math.abs(y[0]) <= 400) { let r = cx(1), b = y[0] < 0 ? div(cx(1), x) : x; for (let e = Math.abs(y[0]); e; e = Math.floor(e / 2)) { if (e % 2) r = mul(r, b); b = mul(b, b); } return r; }
    if (!x[0] && !x[1]) return cx(0);
    return exp(mul(y, ln(x)));
  }
  const sqrt = x => x[1] ? pow(x, cx(0.5)) : x[0] < 0 ? cx(0, Math.sqrt(-x[0])) : cx(Math.sqrt(x[0]));
  function letter(name, p) {
    if (name === "π") return cx(Math.PI);
    if (name === "i") return cx(0, 1);
    if (name === "e") return cx(Math.E);
    let h = 2166136261 ^ (p * 7919);
    for (const ch of name) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
    h ^= h >>> 13; h = Math.imul(h, 1540483477); h ^= h >>> 15;
    return cx(0.35 + (h >>> 0) / 4294967296 * 1.6);
  }
  function gamma(z) { // z > 0
    const g = [676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
    if (z < 0.5) return Math.PI / (Math.sin(Math.PI * z) * gamma(1 - z));
    z -= 1; let x = 0.99999999999980993; g.forEach((c, i) => { x += c / (z + i + 1); });
    const t = z + 7.5; return Math.sqrt(2 * Math.PI) * t ** (z + 0.5) * Math.exp(-t) * x;
  }
  /* v：欄に入れた値（数）。返り値は値の並び（± があれば2つ） */
  function value(x, p, v) {
    const one = y => { const r = value(y, p, v); if (r.length > 1) no("± が式の中にある"); return r[0]; };
    switch (x.k) {
      case "num": return [cx(Number(x.v))];
      case "hole": return [cx(v[x.i])];
      case "var": return [letter(x.n, p)];
      case "par": return value(x.a, p, v);
      case "neg": return value(x.a, p, v).map(y => [-y[0], -y[1]]);
      case "add": return [x.xs.map(one).reduce((a, b) => [a[0] + b[0], a[1] + b[1]])];
      case "mul": return [x.xs.map(one).reduce(mul)];
      case "frac": { const b = one(x.b); return value(x.a, p, v).map(a => div(a, b)); }
      case "pow": return [pow(one(x.a), one(x.b))];
      case "sqrt": return [sqrt(one(x.a))];
      case "root": { const y = one(x.a), n = Number(x.b.v); if (y[1]) no("累乗根の中の文字"); if (y[0] < 0 && n % 2 === 0) return [cx(NaN)]; return [cx(Math.sign(y[0]) * Math.abs(y[0]) ** (1 / n))]; }
      case "abs": return [cx(Math.hypot(...one(x.a)))];
      case "deg": return [mul(one(x.a), cx(Math.PI / 180))];
      case "fact": return [cx(gamma(one(x.a)[0] + 1))];
      case "pm": { const a = x.a ? one(x.a) : cx(0), b = one(x.b); return [[a[0] + b[0], a[1] + b[1]], [a[0] - b[0], a[1] - b[1]]]; }
      case "fn": { const t = one(x.a)[0], r = cx(Math[x.n](t)); return [x.p ? pow(r, one(x.p)) : r]; }
      case "log": { const r = ln(one(x.a)), y = x.b ? div(r, ln(one(x.b))) : r; return [x.p ? pow(y, one(x.p)) : y]; }
    }
    throw new Error("node " + x.k);
  }
  const vector = (x, v) => { const by = Array.from({length: POINTS}, (_, p) => value(x, p, v)); return by[0].map((_, j) => by.map(r => r[j])); };
  const near = (a, b) => { const s = Math.hypot(...a) + Math.hypot(...b); return Math.hypot(a[0] - b[0], a[1] - b[1]) <= 1e-11 * s + 1e-14; };
  const nearAll = (x, y) => x.length === y.length && x.every((a, i) => near(a, y[i]));
  const finite = x => x.every(z => Number.isFinite(z[0]) && Number.isFinite(z[1]));

  // ---- 答えの文 → 項目の並び -------------------------------------------------------------------------
  function cut(s, seps) {
    const out = [];
    let depth = 0, cur = "";
    for (const ch of s) {
      depth += "({[".includes(ch) - ")}]".includes(ch);
      if (!depth && seps.includes(ch)) { out.push(cur); cur = ""; } else cur += ch;
    }
    return [...out, cur];
  }
  const vars = x => { const out = new Set(); (function go(y) { if (!y || typeof y !== "object") return; if (y.k === "var") { if (!["π", "i", "e"].includes(y.n)) out.add(y.n); return; } for (const c of [y.a, y.b, y.p, ...(y.xs || [])]) if (c && c.k) go(c); })(x); return out; };
  const REL = /(\\le(?![a-z])|\\ge(?![a-z])|\\ne(?![a-z])|<|>|=)/;
  function relations(s) {
    const out = [""];
    let depth = 0;
    for (const bit of s.split(REL)) {
      if (!depth && REL.test(bit) && bit.length < 4) out.push(bit, "");
      else { out[out.length - 1] += bit; for (const ch of bit) depth += "({[".includes(ch) - ")}]".includes(ch); }
    }
    return out;
  }
  const strip = x => x.k === "par" ? strip(x.a) : x;
  /* 「x=」「a_n=」「sinθ=」「|a|=」「(a,b)=」のように、名前として固定で見せてよい左辺か */
  function isName(x, plain = true) {
    x = strip(x);
    if (x.k === "var") return !["π", "i"].includes(x.n) || !plain;
    if (x.k === "abs") return isName(x.a);
    if (x.k === "fn") return !x.p && isName(x.a);
    if (x.k === "mul") return x.xs.every(y => isName(y)) && !(vars(x).has("x") || vars(x).has("y"));
    if (x.k === "add") return x.xs.every(y => isName(y)) && [...vars(x)].every(n => /^[αβγ]$/.test(n));
    if (x.k === "frac") return isName(x.a) && isName(x.b) && !(vars(x).has("x") && vars(x).has("y"));
    return false;
  }
  function tuple(s) {
    const m = /^\s*([A-Z]?)\s*\((.*)\)\s*$/s.exec(s);
    if (!m) return null;
    const inner = cut(m[2], ",");
    let d = 0;
    for (const ch of m[2]) { d += (ch === "(") - (ch === ")"); if (d < 0) return null; }
    return inner.length > 1 ? {name: m[1], xs: inner} : null;
  }
  function item(source) {
    const s = plainTeX(source).trim();
    if (!s) no("空の項目");
    if (/[∪\[\]]/.test(s)) no("区間・集合の記号で書かれた答え");
    if (/[∥⊥∽≡⊂⊃∈∩∠△]/.test(s)) no("図形・集合の関係を記号で書いた答え");
    const bits = relations(s).map(x => x.trim()), sides = bits.filter((_, i) => !(i % 2)), ops = bits.filter((_, i) => i % 2);
    if (!sides[0] && ops.length === 1 && ops[0] === "=" && sides[1]) return {type: "value", label: "=", head: "=", x: parse(sides[1])};
    if (sides.some(x => !x)) no("式の片側がない");
    if (!ops.length) {
      const t = tuple(s);
      if (t) return {type: "tuple", label: t.name, head: t.name, xs: t.xs.map(parse)};
      const r = cut(s, ":");
      if (r.length > 1) return {type: "ratio", label: "", head: "", xs: r.map(parse)};
      const point = /^([A-Z])\s*\((.+)\)$/s.exec(s);                                                      // 複素数平面の点 A(2+i)
      if (point) return {type: "value", label: point[1], head: point[1] + "\\left(", tail: "\\right)", x: parse(point[2])};
      const x = parse(s);
      return x.k === "var" && !["π", "i", "e"].includes(x.n) ? {text: "$" + s + "$"} : {type: "value", label: "", head: "", x};
    }
    if (ops.every(o => o === "=" || o === "\\ne")) {
      if (ops.length > 1) no("等号が2つ以上ある答え");
      if (/^∑_\{[^{}]*\}\^\{?\w\}?\s*[A-Za-z]_\{?\w\}?$/.test(sides[0])) return {type: "value", label: sides[0].replace(/\s/g, ""), head: sides[0] + ops[0], x: parse(sides[1])};
      if (/^P\(.*\)$/.test(sides[0])) return {type: "value", label: sides[0].replace(/\s/g, ""), head: sides[0] + "=", x: parse(sides[1])};
      const t = tuple(sides[1]), l = tuple(sides[0]), head = sides[0] + ops[0], label = head.replace(/\s/g, "");
      if (t && (l ? l.xs.every(x => isName(parse(x))) : isName(parse(sides[0])))) return {type: "tuple", label, head, xs: t.xs.map(parse)};
      if (t || l) no("組の答えを読み取れない");
      const r = cut(sides[1], ":");
      if (r.length > 1) return {type: "ratio", label, head, xs: r.map(parse)};
      const a = parse(sides[0]), b = parse(sides[1]), shared = [...vars(a)].some(n => vars(b).has(n));
      if (isName(a) && !shared) return {type: "value", label, head, x: b};
      if (ops[0] !== "=") no("≠ の式");
      if (isName(b) && !shared && b.k === "var") return {type: "value", label: sides[1] + "=", head: sides[1] + "=", x: a};
      return {type: "eq", label: "", head: "", l: a, r: b};
    }
    if (ops.some(o => o === "=" || o === "\\ne")) no("等号と不等号が混ざった答え");
    const at = sides.findIndex(x => /^(?:[A-Za-z]|\\theta|\\alpha|θ|\|[a-z]\|)$/.test(x));
    if (at < 0 || sides.length > 3 || sides.length === 3 && at !== 1) no("大小の順・式どうしの不等式");
    const flip = {"<": ">", ">": "<", "\\le": "\\ge", "\\ge": "\\le"};
    let lo = null, hi = null;
    sides.forEach((x, j) => {
      if (j === at) return;
      const op = j < at ? flip[ops[j]] : ops[j - 1], end = {x: parse(x), eq: op.length > 1};
      if (op === "<" || op === "\\le") hi = hi ? no("範囲の向き") : end; else lo = lo ? no("範囲の向き") : end;
    });
    for (const e of [lo, hi]) if (e && vars(e.x).size && vars(e.x).has(sides[at])) no("範囲の端に同じ文字");
    return {type: "range", label: sides[at], head: sides[at], lo, hi};
  }
  const WORD = /[^\s、。，,；;・（）()「」：:]/;
  const NUMBER = /(?<![\d.A-Za-z])-?\d+(?:\.\d+)?/g;
  const NOT_ANSWER = /第\s*[123]\s*四分位|\d+(?=\s*点\s*[A-Z$（(]|つの)/g;                              // 用語の中の数
  /* 答えの文 → [{text}|{item…}]。文の中の数・{1, 2} も項目にする */
  function read(answer) {
    const out = [], parts = String(answer).split("$");
    if (parts.length % 2 === 0) no("数式の区切りが合わない");
    const words = t => {
      const kept = [];
      let s = t.replace(NOT_ANSWER, m => { kept.push(m); return "\u0001" + String.fromCharCode(0xE000 + kept.length - 1); });
      const back = x => x.replace(/\u0001(.)/g, (_, c) => kept[c.charCodeAt(0) - 0xE000]);
      let pos = 0;
      for (const m of s.matchAll(/\{\s*(-?\d+(?:\.\d+)?(?:\s*,\s*-?\d+(?:\.\d+)?)*)\s*\}|(?<![\d.A-Za-z])-?\d+(?:\.\d+)?/g)) {
        if (m.index > pos) out.push({text: back(s.slice(pos, m.index))});
        if (m[1]) out.push({text: "{"}, {type: "list", label: "", head: "", ns: m[1].split(",").map(Number), src: m[1].replace(/\s/g, "")}, {text: "}"});
        else out.push({type: "value", label: "", head: "", x: num(m[0]), bare: true});
        pos = m.index + m[0].length;
      }
      if (pos < s.length) out.push({text: back(s.slice(pos))});
    };
    parts.forEach((p, i) => {
      if (!(i % 2)) { if (p) words(p); return; }
      let body = plainTeX(p).trim();
      const nest = /^\(\s*(\(.*\))\s*\)$/s.exec(body);
      if (nest && cut(nest[1], ",").every(tuple)) body = nest[1];
      const pack = /^\(\s*([a-z]\s*=.*,.*=.*)\)$/s.exec(body);                                       // (x=5, y=1)
      if (pack && cut(pack[1], ",").every(y => relations(y).length === 3)) body = pack[1];
      cut(body, ",;").forEach((one, j) => {
        if (j) out.push({text: "、"});
        const m = /^(.*\S)\s+\(\s*((?:[A-Za-z]|\\theta|θ)\s*(?:=|<|>|\\le|\\ge|\\ne).*)\)\s*$/s.exec(one);
        if (m) {
          out.push({...item(m[1]), math: true}, {text: "（"});
          let label = "";
          cut(m[2], ",").forEach((y, k) => {
            if (k) out.push({text: "、"});
            const it = item(y);
            if (it.label) label = it.label; else if (it.type === "value") it.label = label;
            out.push({...it, math: true});
          });
          out.push({text: "）"});
        } else out.push({...item(one), math: true});
      });
    });
    return out;
  }

  /* 「第 25 項 …」の 25 が問題文にあるなら、答えではなく見出しとして固定する */
  const settle = (rows, fixed) => rows.map((r, i) => r.type === "value" && !r.label && r.x.k === "num" && fixed.has(r.x.v) && /第\s*$/.test(rows[i - 1]?.text ?? "") && /^\s*(?:項|群|象限)\s*$/.test(rows[i + 1]?.text ?? "") && rows[i + 2]?.type ? {text: r.x.v} : r);
  /* 項目の並び → 比べる単位。「または」で分かれた組と、同じ名前の答えの並びは順序を問わない */
  function units(rows, ordered) {
    const alternatives = [[]];
    let word = "", fresh = true;
    for (const r of rows) {
      const list = alternatives.at(-1);
      if (r.text !== undefined) {
        if (/または/.test(r.text) && !ordered) { alternatives.push([]); word = ""; fresh = true;if (WORD.test(r.text.split("または").at(-1))) word = r.text.split("または").at(-1).trim(); continue; }
        if (WORD.test(r.text)) { word = r.text.replace(/^[\s、。，,；;）]+/, "").trim(); fresh = true; }
        else if (/[（(]/.test(r.text)) { word = word + "("; fresh = true; }
        else if (/[）)]/.test(r.text)) { fresh = true; }
        continue;
      }
      const last = list.at(-1), kind = r.type === "span" || r.type === "bound" ? "range" : r.type;
      const same = last && last.kind === kind && (last.label === r.label || kind === "value" && !r.label);   // x=2, 3 の 3 も x の値
      if (!fresh && same) { last.rows.push(r); continue; }
      const key = word + "\u0001" + r.label + "\u0001" + kind;
      if (last && last.key === key && kind !== "range") { last.rows.push(r); continue; }     // 点 (1, 2)、点 (3, 4)
      list.push({key, word, kind, label: r.label, rows: [r]});
      fresh = false;
    }
    return alternatives;
  }

  const repeats = keys => { for (let n = 1; n <= keys.length / 2; n++) if (keys.length % n === 0 && keys.every((k, i) => k === keys[i % n])) return true; return false; };
  /* 常に成り立つ等式（割り算の関係式、5^3=125 など）は、部品ごとの値の並びで比べる */
  const product = x => x.k === "mul" && x.xs.some(y => strip(y).k === "add");
  function pieces(x) {
    x = strip(x);
    if (x.k === "add" && x.xs.some(product)) return x.xs.flatMap(pieces);
    if (product(x)) return x.xs.flatMap(pieces);
    if (x.k === "pow" && !vars(x).size) return [x.a, x.b];
    if (x.k === "log" && x.b) return [x.b, x.a];
    return [x];
  }
  const identical = (rows, all) => rows.map(r => r.type === "eq" && (all || !normal(members({rows: [{...r, type: "difference"}]}, [])[0])) ? {...r, type: "same"} : r);
  // 単位 → 値（順序によらず比べられる形）
  function normal(xs) { // 0でない最初の値で割り、定数倍の違いをなくす
    const at = xs.findIndex(z => Math.hypot(...z) > 1e-12);
    return at < 0 ? null : xs.map(z => div(z, xs[at]));
  }
  function members(unit, v) {
    const out = [];
    for (const r of unit.rows) {
      if (r.type === "value") out.push(...vector(r.x, v));
      else if (r.type === "tuple") out.push(...r.xs.map(x => vector(x, v)).reduce((made, ys) => made.flatMap(m => ys.map(y => [...m, ...y])), [[]]));
      else if (r.type === "ratio") out.push(normal(r.xs.flatMap(x => vector(x, v)[0])) || [cx(NaN)]);
      else if (r.type === "eq") { const [a] = vector(r.l, v), [b] = vector(r.r, v); out.push(normal(a.map((z, i) => [z[0] - b[i][0], z[1] - b[i][1]])) || [cx(NaN)]); }
      else if (r.type === "difference") { const [a] = vector(r.l, v), [b] = vector(r.r, v); out.push(a.map((z, i) => { const d = [z[0] - b[i][0], z[1] - b[i][1]]; return Math.hypot(...d) <= 1e-9 * (Math.hypot(...z) + Math.hypot(...b[i])) ? cx(0) : d; })); }
      else if (r.type === "same") out.push([...pieces(r.l), ...pieces(r.r)].flatMap(x => vector(x, v)[0]));
      else if (r.type === "list") out.push(...(r.hole === undefined ? r.ns : v[r.hole]).map(n => [cx(n)]));
      else if (r.type === "range") {
        const end = e => e ? [...vector(e.x, v)[0], cx(e.eq ? 1 : 0)] : [cx(1e99)];
        out.push([...end(r.lo), ...end(r.hi)]);
      } else if (r.type === "span") { // p, q と範囲の形
        const p = vector(r.p, v)[0], q = vector(r.q, v)[0], form = v[r.form], e = cx(form % 2);
        if (!(p[0][0] < q[0][0])) { out.push([cx(NaN)]); continue; }
        if (form < 2) out.push([...p, e, ...q, e]); else out.push([cx(1e99), ...p, e], [...q, e, cx(1e99)]);
      } else if (r.type === "bound") { // 不等号も答えさせる端
        const x = vector(r.x, v)[0], op = v[r.op], e = cx(op % 2);
        out.push(op < 2 ? [cx(1e99), ...x, e] : [...x, e, cx(1e99)]);
      }
    }
    return out;
  }
  function sameSet(a, b, ordered) {
    if (a.length !== b.length) return false;
    if (ordered) return a.every((x, i) => nearAll(x, b[i]));
    const rest = b.slice();
    return a.every(x => { const i = rest.findIndex(y => nearAll(x, y)); if (i < 0) return false; rest.splice(i, 1); return true; });
  }
  const unitKey = u => u.word + "\u0001" + u.label;
  /* 答え A（欄の値 va）と答え B の一致。[組ごとの、単位ごとの正誤]。形が違えば null */
  function compare(A, va, B, vb) {
    if (A.length !== B.length) return null;
    const line = (x, y) => x.length === y.length && x.every((u, i) => unitKey(u) === unitKey(y[i])) ? x.map((u, i) => {
      try { return sameSet(members(u, va), members(y[i], vb), u.ordered); } catch (e) { if (e instanceof RangeError || e instanceof Unfit) return false; throw e; }
    }) : null;
    if (A.length === 1) { const r = line(A[0], B[0]); return r && [r]; }
    const rest = B.slice(), out = A.map(() => null);
    A.forEach((x, i) => { const j = rest.findIndex(y => line(x, y)?.every(Boolean)); if (j >= 0) { out[i] = line(x, rest[j]); rest.splice(j, 1); } });
    A.forEach((x, i) => { if (!out[i]) out[i] = line(x, rest.shift()) || x.map(() => false); });
    return out;
  }

  // ---- 欄を作る ---------------------------------------------------------------------------------------
  class Sheet {
    constructor() { this.f = []; this.a = []; this.notes = new Set(); }
    hole(v, kind) { const s = String(v); this.f.push(kind || (s.includes(".") ? "d" : "i")); this.a.push(s); return {k: "hole", i: this.f.length - 1}; }
    signed(v, sign) { return this.hole(sign < 0 && Number(v) ? "-" + v : v); }
    /* 積の先頭にある数（整数・小数・分数）と、残り */
    static split(x) {
      const xs = x.k === "mul" ? x.xs.slice() : [x];
      let sign = 1;
      while (xs[0]?.k === "neg") { sign = -sign; const y = xs.shift().a; xs.unshift(...(y.k === "mul" ? y.xs : [y])); }
      const isNum = y => y?.k === "num" || y?.k === "frac" && y.a.k === "num" && y.b.k === "num";
      const c = isNum(xs[0]) ? xs.shift() : null;
      return {sign, c, rest: xs};
    }
    unitNote() { this.notes.add("unit"); }
    /* 1つの項。sign は外側の符号、unit は係数の1も答えさせるか、alone は指数も答えさせるか */
    term(x, sign = 1, unit = true, alone = false) {
      while (x.k === "neg" || x.k === "par") { if (x.k === "neg") sign = -sign; x = x.a; }
      if (x.k === "num") return this.signed(x.v, sign);
      if (x.k === "deg") return {k: "deg", a: this.term(x.a, sign, false)};
      if (x.k === "add") return sign > 0 ? this.sum(x, unit) : this.sum(x, unit, -1);
      if (x.k === "frac") return this.fraction(x, sign, unit);
      const {sign: s, c, rest} = Sheet.split(x);
      sign *= s;
      if (!rest.length) return this.term(c, sign, unit, alone);
      const numeric = (rest[0].k === "sqrt" || rest[0].k === "root") && rest[0].a.k === "num";
      const power = rest[0].k === "pow" && !vars(rest[0].a).size && strip(rest[0].a).k !== "var";
      const out = [];
      if (c) out.push(c.k === "num" ? this.signed(c.v, sign) : this.fraction(c, sign, unit));
      else if (sign < 0 || (unit && !power && rest[0].k !== "add" && rest[0].k !== "frac" && rest[0].k !== "deg") || numeric) { out.push(this.signed(1, sign)); this.unitNote(); }
      for (const y of rest) out.push(this.factor(y, alone && !c?.never));
      return out.length > 1 ? {k: "mul", xs: out} : out[0];
    }
    fraction(x, sign, unit) {
      let a = strip(x.a);
      const top = a.k === "add" ? this.sum(a, true, sign) : a.k === "pm" ? (sign < 0 ? no("分数の前の負号と ±") : this.pm(a)) : this.term(a, sign, true);
      const b = strip(x.b), low = b.k === "num" ? this.hole(b.v) : b.k === "add" ? this.sum(b, false) : this.term(b, 1, false);
      this.notes.add(vars(x.b).size ? "reduce" : "frac");
      return {k: "frac", a: top, b: low};
    }
    pm(x) { return {k: "pm", a: x.a ? (x.a.k === "add" ? this.sum(x.a, true) : this.term(x.a, 1, true)) : null, b: this.term(x.b, 1, true)}; }
    sum(x, unit, sign = 1) {
      return {k: "add", xs: x.xs.map(y => {
        const bare = y.k === "var" && y.n === "C" && sign > 0;               // 積分定数
        return bare ? y : this.term(y, sign, unit);
      })};
    }
    inside(x) { x = strip(x); return x.k === "add" ? this.sum(x, false) : x.k === "pm" ? this.pm(x) : this.term(x, 1, false); }
    factor(x, alone) {
      switch (x.k) {
        case "var": return x;
        case "num": return this.hole(x.v);
        case "par": { const y = this.inside(x); return y.k === "add" ? y : {k: "par", a: y}; }
        case "neg": return {k: "par", a: this.term(x, 1, false)};
        case "add": this.notes.add("factors"); return this.sum(x, false);
        case "frac": return this.fraction(x, 1, false);
        case "sqrt": this.notes.add("root"); return {k: "sqrt", a: this.inside(x.a)};
        case "abs": return {k: "abs", a: this.inside(x.a)};
        case "root": this.notes.add("root"); return {k: "root", a: this.inside(x.a), b: x.b};
        case "fact": return {k: "fact", a: x.a.k === "var" ? x.a : this.inside(x.a)};
        case "deg": return {k: "deg", a: this.inside(x.a)};
        case "fn": return {...x, p: x.p, a: this.inside(x.a)};
        case "log": return {...x, b: x.b ? this.inside(x.b) : null, a: this.inside(x.a)};
        case "pow": {
          const lettered = vars(x.a).size > 0, base = this.factor(x.a, false);
          const e = strip(x.b);
          return {k: "pow", a: base, b: e.k === "num" ? (alone || !lettered ? this.hole(e.v) : e) : this.inside(e)};
        }
      }
      no("欄を作れない式");
    }
    /* 1文字の整式・a+bi は、抜けている次数の係数（0）も答えさせる */
    polynomial(x, complex) {
      const map = new Map();
      let name = null;
      for (const t of x.k === "add" ? x.xs : [x]) {
        const got = monomial(t);
        if (!got || got.d === 0 && !/^\d+$/.test(got.n) || map.has(got.d)) return null;
        if (got.name) { if (name && name !== got.name) return null; name = got.name; }
        map.set(got.d, got);
      }
      if (complex) { if (name && name !== "i") return null; name = "i"; }
      const top = Math.max(complex ? 1 : 0, ...map.keys());
      if (!name || top < 1 || top > 4 || !complex && (x.k !== "add" || name === "i") || name === "i" && top > 1) return null;
      this.unitNote();
      const xs = [], order = name === "i" ? [0, 1] : Array.from({length: top + 1}, (_, i) => top - i);
      for (const d of order) {
        const m = map.get(d) || {s: 1, n: "0", q: null}, c = this.signed(m.n, m.s);
        if (m.q) this.notes.add("frac");
        const k = m.q ? {k: "frac", a: c, b: this.hole(m.q)} : c;
        xs.push(d ? {k: "mul", xs: [k, d === 1 ? named(name) : {k: "pow", a: named(name), b: num(d)}]} : k);
      }
      return {k: "add", xs};
    }
    expression(x, complex) {
      x = strip(x);
      const p = this.polynomial(x, complex);
      if (p) return p;
      if (x.k === "add") return this.sum(x, true);
      if (x.k === "pm") return this.pm(x);
      return this.term(x, 1, true, true);
    }
  }
  /* c·x^d（c は整数か分数）→ {s, n, q, name, d} */
  function monomial(x) {
    let s = 1, q = null;
    while (x.k === "neg" || x.k === "par") { if (x.k === "neg") s = -s; x = x.a; }
    if (x.k === "frac") { if (x.b.k !== "num" || x.b.v.includes(".")) return null; q = x.b.v; x = x.a; while (x.k === "neg") { s = -s; x = x.a; } }
    let n = null, name = null, d = 0;
    for (const y of x.k === "mul" ? x.xs : [x]) {
      if (y.k === "num" && n === null && !name && !y.v.includes(".")) n = y.v;
      else if (y.k === "frac" && n === null && !name && !q && y.a.k === "num" && y.b.k === "num") { n = y.a.v; q = y.b.v; }
      else if (y.k === "var" && !name && y.n !== "π" && y.n !== "e" && y.n.length === 1) { name = y.n; d = 1; }
      else if (y.k === "pow" && !name && y.a.k === "var" && y.a.n !== "π" && y.a.n !== "e" && y.a.n !== "i" && y.a.n.length === 1 && y.b.k === "num") { name = y.a.n; d = Number(y.b.v); }
      else return null;
    }
    return {s, n: n ?? "1", q, name, d};
  }

  // ---- 表示用の TeX ---------------------------------------------------------------------------------------
  const HOLE = i => "⟦" + i + "⟧";
  function tex(x) {
    const wrap = y => y.k === "add" || y.k === "pm" ? "\\left(" + tex(y) + "\\right)" : tex(y);
    switch (x.k) {
      case "hole": return HOLE(x.i);
      case "num": return x.v;
      case "var": return x.n.replace(/^π$/, "π");
      case "par": return "\\left(" + tex(x.a) + "\\right)";
      case "neg": return "-" + wrap(x.a);
      case "add": return x.xs.map((y, i) => (i && y.k !== "neg" ? "+" : "") + tex(y)).join("");
      case "pm": return (x.a ? tex(x.a) : "") + "\\pm " + wrap(x.b);
      case "frac": return "\\frac{" + tex(x.a) + "}{" + tex(x.b) + "}";
      case "sqrt": return "\\sqrt{" + tex(x.a) + "}";
      case "root": return "{}^{" + x.b.v + "}\\sqrt{" + tex(x.a) + "}";
      case "abs": return "\\left|" + tex(x.a) + "\\right|";
      case "fact": return wrap(x.a) + "!";
      case "deg": return tex(x.a) + "°";
      case "pow": return (["var", "hole", "num", "par", "abs"].includes(x.a.k) ? tex(x.a) : "\\left(" + tex(x.a) + "\\right)") + "^{" + tex(x.b) + "}";
      case "fn": return "\\" + x.n + (x.p ? "^{" + tex(x.p) + "}" : "") + (x.paren || x.a.k === "add" ? "\\left(" + tex(x.a) + "\\right)" : " " + tex(x.a));
      case "log": return "\\log" + (x.b ? "_{" + tex(x.b) + "}" : "") + (x.p ? "^{" + tex(x.p) + "}" : "") + (x.paren || x.a.k === "add" ? "\\left(" + tex(x.a) + "\\right)" : " " + tex(x.a));
      case "mul": return x.xs.map((y, i) => {
        const before = x.xs[i - 1], digit = y.k === "hole" || y.k === "num" || y.k === "pow" && (y.a.k === "hole" || y.a.k === "num");
        return (before && (digit || y.k === "frac" && before.k !== "frac" && before.k !== "hole" || before.k === "fn" || before.k === "log") ? "\\cdot " : "") + wrap(y);
      }).join("");
    }
    throw new Error("tex " + x.k);
  }

  // ---- 問題 → 回答欄 ---------------------------------------------------------------------------------------
  const SELECT_ONLY = [
    [/次の(?:\S{0,4}の)?(?:うち|中(?:から|で|の))|のうち[^。]*(?:選べ|選ぶ|どれ|どちら)|誤っているもの|間違っているもの|正しいものはどれ|どれか|いえるもの/, "候補から選ぶこと自体が問い"],
    [/大小関係|大小を|(?:大き|小さ)い(?:順|ものから|方を(?:選|答|求))|どちらが(?:大き|小さ)/, "大小の順を答える問い"],
    [/証明|示せ(?!る)|変形した式|整理した式|計算した結果として|等しくなる式/, "証明・変形の途中を選ぶ問い"],
  ];
  const REPHRASE = [["$ の形で表したものを選べ。", "$ の形で表せ。"], ["を1つ選べ", "を1つ作れ"], ["として正しいものを選べ", "を求めよ"], ["の値を選べ", "の値を求めよ"],
    ["成り立つときを選べ", "成り立つときの値を求めよ"], ["を選べ", "を答えよ"]];
  const wording = text => REPHRASE.reduce((s, [a, b]) => s.split(a).join(b), String(text));
  const outline = c => String(c).split("$").map((p, i) => i % 2 ? /^\s*[a-zA-Z]\s*$/.test(p) && !/[ei]/.test(p) ? p.trim() : "□" : p.replace(/\{[-\d.,\s]*\}/g, "{□}").replace(NOT_ANSWER, m => m.replace(/\d/g, d => String.fromCharCode(0xFF10 + Number(d)))).replace(NUMBER, "□")).join("").replace(/[\s、，,；]/g, "").replace(/□+/g, "□");
  const ENDS = v => /[pq]/.test(v) ? ["a", "b"] : ["p", "q"];                    // 範囲の端に付ける名前
  const FORMS = (v, [p, q] = ENDS(v)) => [`$${p}<${v}<${q}$`, `$${p}\\le ${v}\\le ${q}$`, `$${v}<${p},\\ ${q}<${v}$`, `$${v}\\le ${p},\\ ${q}\\le ${v}$`], OPS = ["$<$", "$\\le$", "$>$", "$\\ge$"];

  function build(question) {
    try { return design(question); } catch (e) {
      if (e instanceof Unfit) return {ok: false, why: e.message};
      if (e instanceof RangeError) return {ok: false, why: "値を計算できない式"};
      throw e;
    }
  }
  function design(question) {
    const fixed = new Set(), text = String(question.text ?? ""), choices = question.choices || [], answer = Number(question.answer);
    for (const [pattern, why] of SELECT_ONLY) if (pattern.test(text)) no(why);
    if (!choices[answer]) no("正答がない");
    if (choices.some(c => /[∪\[\]]/.test(c))) no("区間・集合の記号で書かれた答え");
    if (/^[\s①-⑳]*$/.test(choices[answer])) no("記号で答える問い");
    // 答えの文のことばが、ほかの選択肢と違うなら、固定で見せるだけで答えが分かる
    const shapes = choices.map(outline), wordy = /[^□{}\s]/.test(shapes[answer].replace(/または|と/g, ""));
    if (wordy && !shapes.some((s, i) => i !== answer && s === shapes[answer])) no("ことばの違いが答えになっている");
    const count = s => s.replace(/[^□]/g, "").length, verdict = s => s.replace(/または|と/g, "");
    if (wordy && shapes.some(s => count(s) === count(shapes[answer]) && verdict(s) !== verdict(shapes[answer]))) no("数とことばの両方が答えになっている");
    for (const m of String(choices[answer]).matchAll(/第\s*\$?\s*(\d+)\s*\$?\s*(?=(?:項|群|象限)\s*[$\d-])/g))
      if (new RegExp("(?<!\\d)" + m[1] + "(?!\\d)").test(text)) fixed.add(m[1]);
    const ordered = /初項から|項まで|順に|それぞれ/.test(text), rows = identical(settle(read(choices[answer]), fixed)), exact = rows.some(r => r.type === "same");
    const right = units(rows, ordered);
    for (const list of right) if (repeats(list.map(u => u.key))) no("同じ見出しの組がくり返される");
    for (const u of right.flat()) u.ordered = ordered && u.rows.length > 1 && u.kind !== "range";
    const sheet = new Sheet(), complex = choices.some(c => String(c).split("$").some((p, i) => i % 2 && /(?<![\\A-Za-z])i(?![A-Za-z])/.test(p.replace(/\\[A-Za-z]+/g, " "))));
    // 範囲：同じ文字の2つの端は「p, q と範囲の形」で答えさせ、内側・外側・端を含むかを見せない
    const made = new Map();
    if (right.length > 1 && right.flat().some(u => u.kind === "range") || right.flat().filter(u => u.kind === "range").length > 1) no("範囲とことばの組");
    const range = u => {
      const ends = u.rows.flatMap(r => [r.lo, r.hi].filter(Boolean));
      const real = e => { const y = vector(e.x, [])[0]; return y.every(z => !z[1]) && y; };
      const inner = u.rows.length === 1 && ends.length === 2, outer = u.rows.length === 2 && ends.length === 2 && u.rows.some(r => !r.lo) && u.rows.some(r => !r.hi);
      if ((inner || outer) && ends.every(real) && ends[0].eq === ends[1].eq && !ends.some(e => vars(e.x).size)) {
        const [p, q] = ends.map(e => [real(e)[0][0], e.x]).sort((a, b) => a[0] - b[0]);
        if (!(p[0] < q[0]) || outer && !(real(u.rows.find(r => !r.lo).hi)[0][0] <= real(u.rows.find(r => !r.hi).lo)[0][0])) no("範囲が重なる");
        const v = u.rows[0].head, node = {type: "span", p: sheet.expression(p[1]), q: sheet.expression(q[1])};
        node.form = sheet.hole((outer ? 2 : 0) + Number(ends[0].eq), FORMS(v)).i;
        const [P, Q] = ENDS(v);
        node.lay = `$${P}=${tex(node.p)}$、$${Q}=${tex(node.q)}$（$${P}<${Q}$）とすると、範囲は ${HOLE(node.form)}`;
        made.set(u.rows[0], node); if (outer) made.set(u.rows[1], null);
      } else for (const r of u.rows) {
        if (r.lo && r.hi) {
          const lo = {x: sheet.expression(r.lo.x), eq: r.lo.eq}, hi = {x: sheet.expression(r.hi.x), eq: r.hi.eq};
          made.set(r, {type: "range", lo, hi, lay: `$${tex(lo.x)}${lo.eq ? "\\le " : "<"}${r.head}${hi.eq ? "\\le " : "<"}${tex(hi.x)}$`});
        } else {
          const e = r.lo || r.hi, op = sheet.hole((r.lo ? 2 : 0) + Number(e.eq), OPS).i, x = sheet.expression(e.x);
          made.set(r, {type: "bound", x, op, lay: `$${r.head}$ ${HOLE(op)} $${tex(x)}$`});
        }
      }
    };
    let lay = "";
    const filled = [];
    for (const r of rows) {
      if (r.text !== undefined) { lay += r.text; filled.push(r); continue; }
      let n;
      if (r.type === "range") {
        if (!made.has(r)) range(right.flat().find(u => u.rows.includes(r)));
        n = made.get(r);
        if (n === null) { lay = lay.replace(/\s*(?:、|，|,|または)\s*$/, ""); continue; }
        n = {...n, label: r.label, head: r.head};
      } else {
        const base = {type: r.type, label: r.label, head: r.head};
        if (r.type === "value") {
          const x = r.bare ? sheet.hole(r.x.v) : sheet.expression(r.x, complex && !vars(r.x).size);
          n = {...base, x, lay: r.bare ? tex(x) : "$" + r.head + tex(x) + (r.tail || "") + "$"};
        } else if (r.type === "tuple") {
          const xs = r.xs.map(x => sheet.expression(x));
          n = {...base, xs, lay: "$" + r.head + "\\left(" + xs.map(tex).join(",\\ ") + "\\right)$"};
        } else if (r.type === "ratio") {
          const xs = r.xs.map(x => sheet.expression(x));
          sheet.notes.add("ratio");
          n = {...base, xs, lay: "$" + r.head + xs.map(tex).join(":") + "$"};
        } else if (r.type === "same") {
          const given = vars(r.l).size > 0;
          let l = r.l, right_;
          if (given) { // 左辺（割られる式）と割る式は問題文にあるので固定し、商と余りを答えさせる
            const terms = r.r.k === "add" ? r.r.xs : [r.r];
            if (terms.length > 2 || terms[0].k !== "mul" || terms[0].xs.length !== 2) no("関係式の形を読み取れない");
            const [d, q] = terms[0].xs;
            right_ = {k: "mul", xs: [d, sheet.expression(q)]};
            if (terms[1]) right_ = {k: "add", xs: [right_, sheet.expression(terms[1])]};
          } else { const plain = x => ["log", "pow"].includes(strip(x).k) ? sheet.factor(strip(x), true) : sheet.expression(x); l = plain(r.l); right_ = plain(r.r); }
          n = {...base, l, r: right_, lay: "$" + tex(l) + "=" + tex(right_) + "$"};
        } else if (r.type === "eq") {
          const zero = strip(r.r).k === "num" && strip(r.r).v === "0", side = x => { x = strip(x); return x.k === "add" ? sheet.sum(x, true) : sheet.term(x, 1, false); };
          const l = side(r.l), right_ = zero ? num(0) : side(r.r);
          sheet.notes.add("multiple");
          n = {...base, l, r: right_, lay: "$" + tex(l) + "=" + tex(right_) + "$"};
        } else {
          const h = sheet.hole(r.src, "l").i;
          sheet.notes.add("all");
          n = {...base, hole: h, lay: HOLE(h)};
        }
      }
      lay += n.lay;
      filled.push(n);
    }
    const {f, a} = sheet;
    if (!f.length) no("空欄にできる数がない");
    const marks = f.reduce((n, k, i) => n + (Array.isArray(k) ? 1 : k === "l" ? 0 : a[i].length), 0);
    if (f.length > MAX_HOLES || marks > MAX_MARKS) no("空欄が多すぎる");
    const lettered = rows.some(r => r.text === undefined && (r.type === "eq" || r.type === "same" || [r.x, ...(r.xs || [])].some(x => x && vars(x).size)));
    if ((lettered || f.length > 2) && a.every((x, i) => f[i] === "i" && /^-?[01]$/.test(x))) no("空欄が 1・0 だけになる");
    // 採点側の単位は、欄に置き換えた項目から、正答と同じ規則で作る
    const mine = units(filled.filter(r => r.text !== undefined || r.lay !== undefined), ordered);
    for (const [i, u] of mine.flat().entries()) u.ordered = right.flat()[i]?.ordered;
    if (right.length > 1) sheet.notes.add("either"); else if (right.flat().some(u => u.rows.length > 1 && u.kind !== "range")) sheet.notes.add(ordered ? "sequence" : "order");
    const out = {ok: true, v: VERSION, lay, f, a, notes: [...sheet.notes], units: mine, right, choices, answer, ordered, fixed, exact};
    const back = judge(out, a);
    if (back.status !== "correct") no("欄に正答を入れた時の照合が合わない");
    if (wordy) shapes.forEach((s, i) => { if (i !== answer && verdict(s) !== verdict(shapes[answer]) && equivalent(out, i)) no("数とことばの両方が答えになっている"); });
    for (const x of mine.flat()) for (const m of members(x, numbers(out, a))) if (!finite(m)) no("値を計算できない式");
    return out;
  }

  // ---- 採点 ---------------------------------------------------------------------------------------------
  const tidyInput = s => String(s ?? "").normalize("NFKC").replace(/[−ー–—‐]/g, "-").replace(/\s/g, "");
  class Invalid extends Error {}
  function numbers(sheet, inputs) {
    if (!Array.isArray(inputs) || inputs.length !== sheet.f.length) throw new Invalid("欄の数が合いません");
    return sheet.f.map((kind, i) => {
      const s = tidyInput(inputs[i]);
      if (kind === "l") {
        const xs = s.split(/[,、，]/).filter(Boolean);
        if (!xs.length || !xs.every(x => /^-?\d{1,9}(?:\.\d{1,6}|\/0*[1-9]\d{0,8})?$/.test(x))) throw new Invalid("数の書き方を確かめてください");
        return [...new Set(xs.map(x => { const [n, d] = x.split("/"); return Number(n) / Number(d ?? 1); }))];
      }
      if (Array.isArray(kind)) { if (!/^\d$/.test(s) || Number(s) >= kind.length) throw new Invalid("選択肢の番号を確かめてください"); return Number(s); }
      if (!(kind === "d" ? /^[+-]?\d{1,12}(?:\.\d{1,8})?$/ : /^[+-]?\d{1,12}$/).test(s)) throw new Invalid(kind === "d" ? "数の書き方を確かめてください" : "整数で答えてください");
      return Number(s);
    });
  }
  const gcd = (a, b) => { a = Math.abs(a); b = Math.abs(b); while (b) [a, b] = [b, a % b]; return a; };
  /* 約分・根号・くくり出しが終わっているか */
  function tidy(x, v) {
    if (!x || typeof x !== "object") return true;
    const lead = y => y.k === "hole" ? v[y.i] : y.k === "num" ? Number(y.v) : y.k === "mul" ? lead(y.xs[0]) : y.k === "neg" || y.k === "par" ? lead(y.a) : y.k === "add" ? y.xs.map(lead).reduce(gcd, 0) : y.k === "pm" ? gcd(y.a ? lead(y.a) : 0, lead(y.b)) : 1;
    if (x.k === "frac") {
      const b = strip(x.b);
      if (b.k === "hole") { if (v[b.i] <= 0 || gcd(lead(x.a), v[b.i]) !== 1) return false; }
      else if (gcd(lead(x.a), lead(b)) > 1) return false;
    }
    if (x.k === "sqrt" && x.a.k === "hole") { const n = Math.abs(v[x.a.i]); if (n < 2) return false; for (let k = 2; k * k <= n && k < 40000; k++) if (n % (k * k) === 0) return false; }
    if (x.k === "root" && x.a.k === "hole") { const n = Math.abs(v[x.a.i]), e = Number(x.b.v); if (n < 2) return false; for (let k = 2; k ** e <= n; k++) if (n % k ** e === 0) return false; }
    if (x.k === "mul" && x.xs.some(y => y.k === "add" && lead(y) > 1)) return false;
    return [x.a, x.b, x.p, ...(x.xs || [])].every(y => !y || !y.k || tidy(y, v));
  }
  const exprs = r => [...(r.type === "same" ? [r.l, r.r] : []), r.x, r.p, r.q, r.lo?.x, r.hi?.x, ...(r.xs || [])].filter(Boolean);
  function holesOf(r) {
    const out = [r.hole, r.form, r.op].filter(Number.isInteger);
    (function go(x) { if (!x || typeof x !== "object") return; if (x.k === "hole") out.push(x.i); for (const c of [x.a, x.b, x.p, ...(x.xs || [])]) go(c); })({xs: [...exprs(r), r.l, r.r]});
    return out;
  }
  /* 欄の値 v が、選択肢 i と同じ値か */
  function matches(sheet, v, i) {
    try {
      const raw = settle(read(sheet.choices[i]), sheet.fixed), other = units(sheet.exact ? identical(raw, true) : raw, sheet.ordered);
      for (const u of other.flat()) u.ordered = sheet.ordered && u.rows.length > 1 && u.kind !== "range";
      return Boolean(compare(sheet.units, v, other, [])?.flat().every(Boolean));
    } catch (e) { if (!(e instanceof Unfit) && !(e instanceof RangeError)) throw e; return false; }
  }
  const equivalent = (sheet, i) => matches(sheet, numbers(sheet, sheet.a), i);
  function judge(sheet, inputs, {acceptUnsimplified = false} = {}) {
    let v;
    const stop = (status, reason) => ({status, correct: null, wrong: [], choice: null, reason});
    try {
      if (Array.isArray(inputs) && inputs.length === sheet.f.length && inputs.some(x => tidyInput(x) === "")) return stop("blank", "まだ答えていない欄があります");
      v = numbers(sheet, inputs);
    } catch (e) { if (!(e instanceof Invalid)) throw e; return stop("invalid", e.message); }
    const ok = compare(sheet.units, v, sheet.right, []) || sheet.units.map(l => l.map(() => false));
    if (ok.flat().every(Boolean)) {
      const own = numbers(sheet, sheet.a), all = sheet.units.flat().flatMap(u => u.rows).flatMap(exprs);
      const simple = all.every(x => tidy(x, v)) || !all.every(x => tidy(x, own));
      return {status: simple ? "correct" : "unsimplified", correct: simple || acceptUnsimplified, wrong: [], choice: sheet.answer, reason: simple ? "" : "値は合っていますが、まだ整理できます"};
    }
    let choice = null;
    for (let i = 0; i < sheet.choices.length && choice === null; i++) if (i !== sheet.answer && matches(sheet, v, i)) choice = i;
    const wrong = [...new Set(ok.flatMap((l, i) => l.flatMap((good, j) => good ? [] : sheet.units[i][j].rows.flatMap(holesOf))))].sort((a, b) => a - b);
    return {status: "wrong", correct: false, wrong, choice, reason: ""};
  }

  const api = {VERSION, build, judge, wording, equivalent};
  root.QuantumAnswerFormat = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
