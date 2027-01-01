/* 図の式を計算する小さな部品。eval は使わない。使えるもの：数、変数、pi、+ - * / ^ ( )、比較 < >（1か0）、下の関数。 */
(function (root) {
  "use strict";
  const F = {sin: Math.sin, cos: Math.cos, tan: Math.tan, sqrt: Math.sqrt, exp: Math.exp, ln: Math.log, log2: Math.log2, log10: Math.log10, abs: Math.abs, floor: Math.floor, round: Math.round, atan: Math.atan, min: Math.min, max: Math.max,
    if: (c, a, b) => c ? a : b};
  const saved = new Map();
  function compile(text) {
    if (saved.has(text)) return saved.get(text);
    const tokens = String(text).match(/\d+\.?\d*(?:e-?\d+)?|[a-zA-Z_]\w*|[-+*/^(),<>]|\S/g) || []; let i = 0;
    const is = t => tokens[i] === t && ++i, need = t => { if (!is(t)) throw Error("式: " + text); };
    const left = (next, ops) => () => { let a = next(); for (;;) { const op = ops[tokens[i]]; if (!op) return a; i++; const x = a, b = next(); a = v => op(x(v), b(v)); } };
    const atom = () => {
      const t = tokens[i++];
      if (t === "(") { const a = compare(); need(")"); return a; }
      if (/^\d/.test(t)) { const n = Number(t); return () => n; }
      if (!/^[a-zA-Z_]/.test(t || "")) throw Error("式: " + text);
      if (is("(")) { const f = Object.hasOwn(F, t) && F[t], args = []; if (!f) throw Error("関数: " + t); do args.push(compare()); while (is(",")); need(")"); return v => f(...args.map(a => a(v))); }
      if (t === "pi") return () => Math.PI;
      return v => { if (!Object.hasOwn(v, t)) throw Error("変数: " + t); return v[t]; };
    };
    const power = () => { const a = atom(); if (!is("^")) return a; const b = unary(); return v => a(v) ** b(v); };
    const unary = () => { if (!is("-")) return power(); const a = unary(); return v => -a(v); };
    const product = left(unary, {"*": (a, b) => a * b, "/": (a, b) => a / b}), sum = left(product, {"+": (a, b) => a + b, "-": (a, b) => a - b}), compare = left(sum, {"<": (a, b) => a < b ? 1 : 0, ">": (a, b) => a > b ? 1 : 0});
    const f = compare(); if (i < tokens.length) throw Error("式: " + text);
    saved.set(text, f); return f;
  }
  const api = {compile, value: (text, vars) => compile(text)(vars)};
  root.LensExpr = api; if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
