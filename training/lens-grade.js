/* 採点。決まった計算だけで行い、生成AIも通信も使わない。grade(問い, 正答, 答え) -> {correct, parts} */
(function (root) {
  "use strict";
  /** 数の読み取り：全角、カンマ、分数、最後の単位を受けつける。読めなければ null */
  function read(text) {
    const s = String(text ?? "").normalize("NFKC").replace(/[\s,]/g, "").replace(/[−ー–]/g, "-"), m = s.match(/^([-+]?(?:\d+\.?\d*|\.\d+))(?:\/(\d+\.?\d*))?(?:[^\d.\/+*^-]*)$/);
    if (!m) return null; const v = Number(m[1]) / (m[2] ? Number(m[2]) : 1); return Number.isFinite(v) ? v : null;
  }
  function grade(q, key, answer) {
    if (q.t === "num") { const parts = key.ans.map((a, i) => { const v = read(answer[i]); return v !== null && Math.abs(v - a) <= key.tol[i] + 1e-9; }); return {correct: parts.every(Boolean), parts}; }
    if (q.t === "sel") { const parts = q.opts.map((_, i) => answer.includes(i) === key.ans.includes(i)); return {correct: parts.every(Boolean), parts}; }
    return {correct: null, parts: []};                          // 予想（guess）と考察（think）は採点しない
  }
  const ready = (q, a) => q.t === "num" ? q.parts.every((_, i) => read(a[i]) !== null) : q.t === "think" || a.length > 0;
  const api = {read, grade, ready};
  root.LensGrade = api; if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
