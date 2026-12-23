// 5min Review「写真から作成」: find similar questions in the approved catalog without AI.
// The teacher's problem (typed, or read from a BB SPECTRA analysis export) is reduced to structural features:
// the kind of expression (powers, logs, trig, roots, fractions, absolute values, vectors, sums, limits, integrals,
// derivatives, permutations and combinations), relations (equations, inequalities), what is asked (value, range,
// maximum, number of ways, proof, …) and solution-method words (factor theorem, discriminant, AM-GM, …).
// Candidates are ranked by those features first; the wording counts only a little. Pure functions: no DOM, no
// Firestore. The photo itself is never stored or sent: it stays on the teacher's device as a preview.
(function (root) {
  // Topic and method words. Each entry: [feature, weight, ...words]. Method words weigh most (same solution).
  const WORDS = [
    // solution methods
    ["m:因数定理", 3, "因数定理", "割り切れ"], ["m:剰余の定理", 3, "剰余の定理", "余りの定理"], ["m:判別式", 3, "判別式", "実数解", "重解", "虚数解"],
    ["m:解と係数", 3, "解と係数"], ["m:相加相乗", 3, "相加平均", "相乗平均", "相加・相乗"], ["m:二項定理", 3, "二項定理", "二項係数"],
    ["m:恒等式", 3, "恒等式"], ["m:加法定理", 3, "加法定理"], ["m:倍角", 3, "倍角", "半角"], ["m:合成", 3, "三角関数の合成", "合成"],
    ["m:増減表", 3, "増減表", "増減"], ["m:接線", 3, "接線", "法線"], ["m:極値", 3, "極値", "極大", "極小"], ["m:面積", 2.5, "面積"],
    ["m:漸化式", 3, "漸化式"], ["m:数学的帰納法", 3, "数学的帰納法"], ["m:内積", 3, "内積"], ["m:余事象", 3, "余事象", "少なくとも"],
    ["m:条件付き確率", 3, "条件付き確率"], ["m:反復試行", 3, "反復試行"], ["m:期待値", 3, "期待値"], ["m:補集合", 2, "補集合"],
    ["m:置換積分", 3, "置換積分"], ["m:部分積分", 3, "部分積分"], ["m:底の変換", 3, "底の変換"], ["m:点と直線の距離", 3, "点と直線の距離"],
    ["m:内分外分", 2.5, "内分", "外分"], ["m:軌跡", 3, "軌跡"], ["m:領域", 3, "領域"], ["m:円順列", 3, "円順列"], ["m:重複順列", 3, "重複順列"],
    ["m:組分け", 2.5, "組に分け", "組分け"], ["m:最短経路", 3, "最短", "道順"], ["m:ユークリッド", 3, "互除法"], ["m:不定方程式", 3, "整数解"],
    ["m:背理法", 3, "背理法"], ["m:対偶", 3, "対偶"], ["m:正弦定理", 3, "正弦定理"], ["m:余弦定理", 3, "余弦定理"],
    ["m:平方完成", 3, "平方完成"], ["m:頂点", 2, "頂点"], ["m:軸", 1.5, "軸"], ["m:共役", 2.5, "共役"], ["m:複素数", 2.5, "複素数", "虚数"],
    // topics
    ["t:確率", 1.5, "確率"], ["t:場合の数", 1.5, "何通り", "場合の数"], ["t:順列", 1.5, "順列", "並べ"], ["t:組合せ", 1.5, "組合せ", "選ぶ", "選び"],
    ["t:整数", 1.5, "整数", "約数", "倍数", "余り"], ["t:三角比", 1.5, "三角比", "三角形"], ["t:円", 1.2, "円"], ["t:直線", 1.2, "直線"],
    ["t:放物線", 1.5, "放物線"], ["t:二次関数", 1.5, "2次関数", "二次関数"], ["t:方程式", 1, "方程式"], ["t:不等式", 1, "不等式"],
    ["t:数列", 1.5, "数列", "等差", "等比", "一般項", "和"], ["t:ベクトル", 1.5, "ベクトル"], ["t:指数", 1.5, "指数"], ["t:対数", 1.5, "対数"],
    ["t:三角関数", 1.5, "三角関数"], ["t:微分", 1.5, "微分", "導関数"], ["t:積分", 1.5, "積分", "原始関数"], ["t:証明", 1, "証明"],
    ["t:集合", 1.2, "集合"], ["t:命題", 1.2, "命題", "必要条件", "十分条件"], ["t:データ", 1.5, "平均値", "分散", "標準偏差", "中央値", "箱ひげ"],
    ["t:図形", 1, "角", "辺", "面積", "体積"], ["t:座標", 1, "座標"], ["t:空間", 1.5, "空間", "四面体"], ["t:平面", 1, "平面"],
    // what is asked
    ["a:最大最小", 2, "最大", "最小"], ["a:範囲", 2, "範囲", "とりうる値"], ["a:値", 0.6, "値を求め", "求めよ", "求めなさい"],
    ["a:個数", 1.5, "何個", "個数", "何通り"], ["a:解", 1.2, "解け", "解きなさい", "解を求め"], ["a:証明", 1.5, "証明せよ", "示せ"],
    ["a:一般項", 2, "一般項"], ["a:式", 1, "式を求め", "方程式を求め"], ["a:展開因数分解", 2, "展開", "因数分解"]
  ];
  // Structure of the formulas (TeX or plain text).
  const SHAPES = [
    ["f:log", 2.5, /\\log|log|対数|\\ln/], ["f:trig", 2.5, /\\(?:sin|cos|tan)|sin|cos|tan/], ["f:root", 1.5, /\\sqrt|√/],
    ["f:frac", 1, /\\frac|\d\s*\/\s*\d/], ["f:abs", 2, /\|[^|]+\|/], ["f:vec", 2, /\\vec|\\overrightarrow|→/],
    ["f:sum", 2.5, /\\sum|Σ/], ["f:lim", 2.5, /\\lim|lim/], ["f:int", 2.5, /\\int|∫/], ["f:diff", 2, /f'|y'|\\prime|d\s*\/\s*dx|\\frac\{d/],
    ["f:perm", 2.5, /[_\s]?\{?\d+\}?\s*[PC]\s*_?\{?\d+|_\{?n\}?[PC]|[PC]_\{?\d/], ["f:fact", 2, /\d+\s*!|n\s*!/],
    ["f:imag", 2, /(?:^|[^a-z])i(?:[^a-z]|$)|虚数単位/], ["f:exp", 1.5, /\d\s*\^\s*\{?\s*[a-z]/], ["f:pi", 1, /\\pi|π/],
    ["f:ineq", 1.5, /[<>≦≧≤≥]|\\le|\\ge|\\leq|\\geq/], ["f:eq", 0.4, /=/], ["f:theta", 1.5, /\\theta|θ/],
    ["f:seq", 2, /a_\{?n|a_n|\{a_n\}|S_n/], ["f:poly3", 1.5, /\^\s*\{?3|³/], ["f:poly2", 0.8, /\^\s*\{?2|²/]
  ];

  const normalize = text => String(text ?? "").normalize("NFKC").replace(/\s+/g, " ").trim();
  // Words without formulas (TeX commands removed) for the wording overlap.
  const prose = text => normalize(text).replace(/\$[^$]*\$/g, " ").replace(/\\[a-zA-Z]+/g, " ").replace(/[0-9a-zA-Z{}_^$\\()=+\-*/.,，。、:;!?<>|[\]]/g, " ");
  function bigrams(text) {
    const s = prose(text).replace(/\s+/g, ""), out = new Set();
    for (let i = 0; i + 1 < s.length; i++) out.add(s.slice(i, i + 2));
    return out;
  }

  // Features of one problem (text, and optionally its explanation, whose method words count fully).
  function features(text, explanation = "") {
    const body = normalize(text), method = normalize(explanation), all = body + " " + method;
    const f = new Map();
    for (const [name, weight, ...words] of WORDS) {
      const inBody = words.some(w => body.includes(w)), inMethod = words.some(w => method.includes(w));
      if (inBody || (inMethod && name.startsWith("m:"))) f.set(name, weight);
    }
    for (const [name, weight, pattern] of SHAPES) if (pattern.test(all)) f.set(name, weight);
    // Degree words in Japanese problems: 3次関数, 2次方程式.
    const degree = /([2-4])次(?:関数|方程式|不等式|式)/.exec(body);
    if (degree) f.set("d:" + degree[1], 2);
    return f;
  }

  const overlap = (a, b) => {
    let shared = 0, total = 0;
    for (const [k, w] of a) { total += w; if (b.has(k)) shared += w; }
    for (const [k, w] of b) if (!a.has(k)) total += w;
    return total ? shared / total : 0;
  };
  const dice = (a, b) => {
    if (!a.size || !b.size) return 0;
    let n = 0; for (const x of a) if (b.has(x)) n++;
    return 2 * n / (a.size + b.size);
  };

  // Rank the units (chapter / section / subunit names from catalog metadata) for the query, so that only the
  // bodies of the most likely units are loaded. meta: catalog metadata rows (no bodies). Returns unit keys.
  function rankUnits(query, meta, limit = 6) {
    const q = normalize(query), qb = bigrams(query), qf = features(query);
    const units = new Map();
    for (const row of meta || []) {
      const key = JSON.stringify([row.chapter || "", row.section || "", row.subunit || ""]);
      if (!units.has(key)) units.set(key, {key, chapter:row.chapter || "", section:row.section || "", subunit:row.subunit || "", count:0});
      units.get(key).count++;
    }
    const scored = [...units.values()].map(u => {
      const name = [u.chapter, u.section, u.subunit].join(" ");
      const named = [u.subunit, u.section, u.chapter].filter(Boolean).filter(n => q.includes(normalize(n))).length;
      return {...u, score:named * 2 + overlap(qf, features(name)) * 3 + dice(qb, bigrams(name))};
    });
    scored.sort((a, b) => b.score - a.score || b.count - a.count);
    return scored.slice(0, limit);
  }

  // Score catalog questions (with bodies) against the query. Returns the best per 出題形式 (originalId family),
  // highest first, each with a 0–100 score and the shared features as reasons.
  function rank(query, questions, {explanation = "", limit = 5} = {}) {
    const qf = features(query, explanation), qb = bigrams(query);
    const best = new Map();
    for (const q of questions || []) {
      if (!q || typeof q.text !== "string") continue;
      const f = features(q.text, q.explanation || "");
      const structure = overlap(qf, f), wording = dice(qb, bigrams(q.text));
      const score = Math.round((structure * 0.8 + wording * 0.2) * 100);
      const reasons = [...qf.keys()].filter(k => f.has(k)).sort((a, b) => qf.get(b) - qf.get(a)).map(label);
      const family = q.originalId ? "o:" + q.originalId : "q:" + q.id;
      const row = {question:q, score, structure:Math.round(structure * 100), wording:Math.round(wording * 100), reasons, family};
      const prev = best.get(family);
      if (!prev) best.set(family, {...row, siblings:1});
      else { prev.siblings++; if (row.score > prev.score) best.set(family, {...row, siblings:prev.siblings}); }
    }
    return [...best.values()].sort((a, b) => b.score - a.score).slice(0, limit);
  }

  const LABELS = {"f:log":"対数", "f:trig":"三角関数", "f:root":"根号", "f:frac":"分数", "f:abs":"絶対値", "f:vec":"ベクトル", "f:sum":"Σ",
    "f:lim":"極限", "f:int":"積分", "f:diff":"微分", "f:perm":"順列・組合せの記号", "f:fact":"階乗", "f:imag":"虚数", "f:exp":"指数",
    "f:pi":"π", "f:ineq":"不等号", "f:eq":"等式", "f:theta":"角θ", "f:seq":"数列の記号", "f:poly3":"3次式", "f:poly2":"2次式"};
  function label(key) {
    if (LABELS[key]) return LABELS[key];
    if (key.startsWith("d:")) return key.slice(2) + "次";
    return key.slice(2);
  }

  // A BB SPECTRA export (basic export {problems:[…]}, or QS JSON {questions:[…]}) → problems to search with.
  // Only the problem text and SPECTRA's classification hints are read; nothing is stored.
  function fromSpectra(json) {
    const data = typeof json === "string" ? JSON.parse(json) : json;
    const out = [];
    for (const p of Array.isArray(data?.problems) ? data.problems : []) {
      const text = [].concat(p.problem_text || [], p.conditions || []).filter(x => typeof x === "string").join("\n");
      if (!text.trim()) continue;
      out.push({label:String(p.label || p.problem_id || out.length + 1).slice(0, 40), text:text.slice(0, 6000),
        explanation:[].concat(p.explanations || [], p.model_answers || []).filter(x => typeof x === "string").join("\n").slice(0, 6000),
        hints:(p.classification_candidates || []).map(c => c?.course).filter(x => typeof x === "string")});
    }
    for (const q of Array.isArray(data?.questions) ? data.questions : []) {
      if (typeof q?.text !== "string" || !q.text.trim()) continue;
      const c = q.classification || {};
      out.push({label:String(q.id || out.length + 1).slice(0, 40), text:q.text.slice(0, 6000), explanation:String(q.explanation || "").slice(0, 6000),
        hints:[c.subject, c.chapter, c.section, c.subunit].filter(x => typeof x === "string" && x)});
    }
    if (!out.length) throw Error("問題文が見つかりません（BB SPECTRA の出力JSONを選んでください）。");
    return out.slice(0, 20);
  }

  // BB SPECTRA's photo search (bb/review-candidates/v1): question IDs of the approved catalog with a confidence, no photo.
  // Everything is checked and cut to known fields. The file suggests; the teacher compares with the photo and chooses.
  const REVIEW = "bb/review-candidates/v1", LEVELS = ["high", "check", "low"];
  function reviewCandidates(json) {
    const d = typeof json === "string" ? JSON.parse(json) : json;
    if (d?.schema !== REVIEW) return null;
    const short = (v, n) => typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n) : "";
    const seen = new Set(), rate = v => typeof v === "number" && v >= 0 && v <= 1 ? v : null;
    const candidates = (Array.isArray(d.candidates) ? d.candidates : []).map(c => ({id:short(c?.id, 200), subject:short(c?.subject, 200), material:short(c?.material, 200), score:rate(c?.score) ?? 0, numbers:rate(c?.numbers)}))
      .filter(c => c.id && c.subject && c.material && !seen.has(c.id) && seen.add(c.id)).slice(0, 10);
    if (!/^[a-f0-9]{64}$/.test(d.photo || "")) throw Error("写真検索の結果ファイルが壊れています。");
    const confidence = LEVELS.includes(d.confidence) && candidates.length ? d.confidence : "low"; // unknown = not trusted
    return {photo:d.photo, confidence, reasons:(Array.isArray(d.reasons) ? d.reasons : []).map(r => short(r, 80)).filter(Boolean).slice(0, 6), candidates, read:short(d.read, 2000)};
  }
  // P2: no similar question → a request file for BB QUANTUM's private material intake (/api/admin/model-solutions/intake,
  // JSON rows: subject, materialId, chapter, subunit, id, text, answer, explanation). QUANTUM generates variants from
  // its templates, verifies them independently and holds them for teacher approval; approved ones come back through
  // the existing Math Practice import (unpublished). Math Practice has no server and holds no QUANTUM token, so the
  // file is saved on the teacher's device and handed over by the teacher. 数学Ⅱ originals need the textbook's
  // bibliographic IDs in QUANTUM, so only 数学A requests are accepted there for now.
  const QUANTUM_SUBJECTS = ["数学A"];
  function quantumRequest({subject, materialId, chapter, subunit, text, answer, explanation = ""}, id) {
    const clean = v => normalize(v).slice(0, 6000);
    const row = {subject:clean(subject), materialId:clean(materialId), chapter:clean(chapter), subunit:clean(subunit),
      id:String(id || ""), text:String(text ?? "").replace(/\r\n?/g, "\n").trim().slice(0, 6000), answer:clean(answer), explanation:String(explanation ?? "").trim().slice(0, 10000)};
    const problems = [];
    if (!QUANTUM_SUBJECTS.includes(row.subject)) problems.push("BB QUANTUM の教材取込は現在 " + QUANTUM_SUBJECTS.join("・") + " だけに対応しています。");
    if (!/^[A-Za-z0-9_()-]{1,80}$/.test(row.id)) problems.push("原題IDの形式が正しくありません。");
    for (const [k, name] of [["materialId", "教材"], ["chapter", "章"], ["subunit", "小単元"], ["text", "問題文"], ["answer", "正答"]]) if (!row[k]) problems.push(name + "を入力してください。");
    return {row, problems};
  }

  const api = {features, rank, rankUnits, fromSpectra, reviewCandidates, label, normalize, quantumRequest, QUANTUM_SUBJECTS};
  if (typeof module !== "undefined") module.exports = api; else root.MathPracticeReviewMatch = api;
})(typeof window === "undefined" ? globalThis : window);
