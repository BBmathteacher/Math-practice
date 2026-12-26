/* Math Detective 参照用の判定処理（依存なし・副作用なし）。
 * 設計書の判定規則を、動く形で示すもの。本番アプリの実装ではない。
 * Phase 1 の7種類の判定は変えていない。Phase 2 で fields・table_fill・expression_input・construct・stages・point_select を追加。
 * judge(question, response) -> {complete, correct, score, feedback, reason}
 *   correct は true / false / null（null は自動判定をしない記述式、または未完成の解答） */
(function (root) {
  "use strict";
  const KIND = {single_choice: "set", step_select: "set", multi_select: "set", number_input: "number", match: "mapping", order: "sequence", free_response: "rubric",
    fields: "composite", table_fill: "composite", expression_input: "composite", construct: "predicate", stages: "stages", point_select: "set"};
  const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));
  /* 数の読み取り: 全角、各種マイナス、分数、小数。誤差をさけるため分数のまま比べる */
  function rational(input) {
    const s = String(input).normalize("NFKC").replace(/[−ー–—]/g, "-").replace(/\s/g, "");
    const m = /^([+-]?)(\d+)(?:\.(\d+)|\/(\d+))?$/.exec(s);
    if (!m || (m[4] && /^0+$/.test(m[4]))) return null;
    const f = m[3] || "", n = BigInt(m[2] + f) * (m[1] === "-" ? -1n : 1n);
    return [n, m[4] ? BigInt(m[4]) : 10n ** BigInt(f.length)];
  }
  const sameNumber = (a, b) => a[0] * b[1] === b[0] * a[1];
  /* 式の計算（分数のまま）。+ - * / ^ ( ) | |、かけ算の省略、比較 = != < <= > >=、and / or、int(a)=整数なら1、mod(a,b) に対応。eval は使わない。
   * 読めない式は SyntaxError、0で割るなど値がない場合は null */
  function parse(text) {
    const src = String(text).normalize("NFKC").replace(/[−ー–—]/g, "-").replace(/[×・]/g, "*").replace(/÷/g, "/").replace(/≦|≤/g, "<=").replace(/≧|≥/g, ">=").replace(/≠/g, "!=");
    const tok = src.match(/\d+(?:\.\d+)?|and|or|int|mod|[a-zA-Z]|<=|>=|!=|[-+*/^()=<>,]|\S/g) || []; let i = 0;
    const err = () => { throw new SyntaxError("式を読めません"); }, eat = t => tok[i] === t ? ++i : err();
    const bin = (next, ops) => () => { let l = next(); while (ops.includes(tok[i])) { const op = tok[i++]; l = {op, a: l, b: next()}; } return l; };
    function atom() {
      const t = tok[i++]; if (t === undefined) err();
      if (/^\d/.test(t)) return {num: rational(t)};
      if (t === "(") { const e = any(); eat(")"); return e; }
      if (t === "int") { eat("("); const e = any(); eat(")"); return {op: "int", a: e}; }
      if (t === "mod") { eat("("); const a = any(); eat(","); const b = any(); eat(")"); return {op: "mod", a, b}; }
      if (/^[a-zA-Z]$/.test(t)) return {v: t}; return err();
    }
    const unary = () => tok[i] === "-" ? (i++, {op: "neg", a: unary()}) : tok[i] === "+" ? (i++, unary()) : pow();
    const pow = () => { const b = atom(); if (tok[i] !== "^") return b; i++; return {op: "^", a: b, b: unary()}; };
    const starts = t => t !== undefined && (/^[\da-zA-Z(]/.test(t) && t !== "and" && t !== "or");
    const prod = () => { let l = unary(); for (;;) { if (tok[i] === "*" || tok[i] === "/") { const op = tok[i++]; l = {op, a: l, b: unary()}; } else if (starts(tok[i])) l = {op: "*", a: l, b: pow()}; else return l; } };
    const sum = bin(prod, ["+", "-"]), cmp = () => { const l = sum(); return ["=", "!=", "<", "<=", ">", ">="].includes(tok[i]) ? {op: tok[i++], a: l, b: sum()} : l; };
    const both = bin(cmp, ["and"]), any = bin(both, ["or"]), out = any(); if (i < tok.length) err(); return out;
  }
  const gcd = (a, b) => { a = a < 0n ? -a : a; while (b) [a, b] = [b, a % b]; return a; };
  const norm = (n, d) => { if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d < 0n ? -d : d) || 1n; return [n / g, d / g]; };
  const mod = (a, b) => ((a % b) + b) % b, bool = x => [x ? 1n : 0n, 1n];
  function value(e, env) {
    if (e.num) return e.num;
    if (e.v) { if (!(e.v in env)) throw new SyntaxError("使えない文字 " + e.v); return env[e.v]; }
    const a = value(e.a, env); if (!a) return null;
    if (e.op === "neg") return [-a[0], a[1]]; if (e.op === "int") return bool(a[0] % a[1] === 0n);
    const b = value(e.b, env); if (!b) return null; const c = a[0] * b[1] - b[0] * a[1];
    switch (e.op) {
      case "+": return norm(a[0] * b[1] + b[0] * a[1], a[1] * b[1]); case "-": return norm(c, a[1] * b[1]);
      case "*": return norm(a[0] * b[0], a[1] * b[1]); case "/": return b[0] ? norm(a[0] * b[1], a[1] * b[0]) : null;
      case "^": { const [n, d] = norm(...b); if (d !== 1n || n > 400n || n < -400n || (!a[0] && n <= 0n)) return null; return n >= 0n ? norm(a[0] ** n, a[1] ** n) : norm(a[1] ** -n, a[0] ** -n); }
      case "mod": { const x = norm(...a), y = norm(...b); return x[1] === 1n && y[1] === 1n && y[0] ? [mod(x[0], y[0]), 1n] : null; }
      case "=": return bool(c === 0n); case "!=": return bool(c !== 0n); case "<": return bool(c < 0n); case "<=": return bool(c <= 0n); case ">": return bool(c > 0n); case ">=": return bool(c >= 0n);
      case "and": return bool(a[0] && b[0]); case "or": return bool(a[0] || b[0]);
    }
    return null;
  }
  const calc = (text, env) => value(parse(text), env);
  /* 欄1つの判定。null は「読めない」 */
  function field(f, input, answer) {
    if (f.judge === "choice") return f.options.some(o => o.id === input) ? input === answer : null;
    if (f.judge !== "expression") { const v = rational(input); return v && sameNumber(v, rational(answer)); }
    try { const s = parse(input), t = parse(answer); return f.samples.every(p => { const env = Object.fromEntries(Object.entries(p).map(([k, x]) => [k, rational(x)])), x = value(s, env), y = value(t, env); return Boolean(x && y) && sameNumber(x, y); }); }
    catch { return null; }
  }
  const uniq = a => new Set(a).size === a.length;
  function check(q, r) {
    const a = q.correctAnswer, bad = reason => ({complete: false, correct: null, score: null, reason});
    const done = (correct, got, of, extra) => ({complete: true, correct, score: {got, of}, ...extra});
    switch (KIND[q.interactionType]) {
      case "set": {
        const s = r.choiceIds || [], ids = q.choices.map(c => c.id), multi = ["multi_select", "point_select"].includes(q.interactionType);
        if (!s.length) return bad("empty");
        if (!uniq(s) || s.some(x => !ids.includes(x)) || (!multi && s.length !== 1)) return bad("invalid");
        const wrong = s.filter(x => !a.choiceIds.includes(x)).length, missed = a.choiceIds.filter(x => !s.includes(x)).length;
        return done(sameSet(s, a.choiceIds), s.length - wrong, a.choiceIds.length, {wrong, missed});
      }
      case "number": {
        if (r.value === undefined || String(r.value).trim() === "") return bad("empty");
        const v = rational(r.value); if (!v) return bad("invalid_number");
        const ok = sameNumber(v, rational(a.value)); return done(ok, ok ? 1 : 0, 1);
      }
      case "mapping": {
        const m = r.mapping || {}, items = q.matchItems.map(i => i.id);
        if (items.some(i => !m[i])) return bad("empty");
        if (items.some(i => !q.matchOptions.some(o => o.id === m[i]))) return bad("invalid");
        const got = items.filter(i => m[i] === a.mapping[i]).length; return done(got === items.length, got, items.length);
      }
      case "sequence": {
        const o = r.order || []; if (o.length < q.cards.length) return bad("empty");
        if (!uniq(o) || o.length !== q.cards.length || o.some(x => !q.cards.some(c => c.id === x))) return bad("invalid");
        let prefix = 0; for (const p of a.acceptedOrders) { let i = 0; while (i < p.length && p[i] === o[i]) i++; prefix = Math.max(prefix, i); }
        return done(prefix === o.length, prefix, o.length);
      }
      case "composite": { /* 欄ごとに比べ、全部合って正解。得点は合った欄の数 */
        const v = r.values || {}, fs = q.fields;
        if (fs.some(f => v[f.id] === undefined || String(v[f.id]).trim() === "")) return bad("empty");
        const m = fs.map(f => field(f, v[f.id], a.values[f.id])); if (m.includes(null)) return bad(fs[m.indexOf(null)].judge === "expression" ? "invalid_expression" : "invalid_number");
        return done(m.every(Boolean), m.filter(Boolean).length, fs.length, {fieldResults: Object.fromEntries(fs.map((f, i) => [f.id, m[i]]))});
      }
      case "predicate": { /* 生徒が作った例が、条件を1つずつ満たすかを調べる。正解は1通りではない */
        const v = r.values || {}, fs = q.fields; if (fs.some(f => v[f.id] === undefined || String(v[f.id]).trim() === "")) return bad("empty");
        const env = {}; for (const f of fs) { env[f.id] = rational(v[f.id]); if (!env[f.id]) return bad("invalid_number"); }
        const m = q.conditions.map(c => { const x = calc(c.test, env); return Boolean(x && x[0]); });
        return done(m.every(Boolean), m.filter(Boolean).length, m.length, {conditionResults: Object.fromEntries(q.conditions.map((c, i) => [c.id, m[i]]))});
      }
      case "stages": { /* 段階ごとに判定する。得点は解けた段階の数 */
        const rs = r.stages || [], out = q.stages.map((s, i) => judge({responseFeedback: [], choices: [], ...s}, rs[i])); const open = out.find(x => !x.complete); if (open) return bad(open.reason);
        return done(out.every(x => x.correct), out.filter(x => x.correct).length, out.length, {stageResults: out});
      }
      case "rubric": {
        if (!String(r.text || "").trim()) return bad("empty");
        const s = r.selfChecks || []; return done(null, s.filter(Boolean).length, q.rubric.length);
      }
    }
    throw Error("unknown interactionType: " + q.interactionType);
  }
  function hits(rule, q, r) {
    const m = rule.match;
    if (m.missing) return !(r.choiceIds || []).includes(m.missing);
    if (m.equals !== undefined) { const v = rational(r.value); return Boolean(v) && sameNumber(v, rational(m.equals)); }
    if (m.fieldEquals) { const f = q.fields.find(x => x.id === m.fieldEquals.field); return field(f, r.values[f.id], m.fieldEquals.value) === true; }
    if (m.mapped) return r.mapping[m.mapped.item] === m.mapped.option;
    if (m.orderViolates) return r.order.indexOf(m.orderViolates.before) > r.order.indexOf(m.orderViolates.after);
    return false;
  }
  function judge(q, r) {
    const out = {...check(q, r || {}), feedback: []};
    if (!out.complete) return out;
    if (["single_choice", "step_select"].includes(q.interactionType)) { const c = q.choices.find(x => x.id === r.choiceIds[0]); out.feedback.push({text: c.feedback, misconceptionId: c.misconceptionId}); }
    if (out.correct === false) {
      if (["multi_select", "point_select"].includes(q.interactionType)) for (const c of q.choices) if (r.choiceIds.includes(c.id) && !q.correctAnswer.choiceIds.includes(c.id)) out.feedback.push({text: c.feedback, misconceptionId: c.misconceptionId});
      if (out.conditionResults) for (const c of q.conditions) if (!out.conditionResults[c.id]) out.feedback.push({text: c.feedback, misconceptionId: c.misconceptionId});
      for (const rule of q.responseFeedback || []) if (hits(rule, q, r)) out.feedback.push({text: rule.feedback, misconceptionId: rule.misconceptionId});
    }
    return out;
  }
  const api = {judge, rational, calc, KIND};
  root.MathDetectiveJudge = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
