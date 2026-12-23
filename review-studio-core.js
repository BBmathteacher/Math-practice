// 5min Review studio: teacher-made review items, checks, grading and class-delivery payloads.
// Pure functions only (no DOM, no Firestore) so the same code runs in the browser and in node tests.
// Content is written in texlite1 (see math-render.js). Answers never travel in the student payload:
// the delivery is split into a question document (no answers) and a key document that Rules release
// to a student only after the student's own submission exists, or after the delivery has ended.
(function (root) {
  const LABELS = [..."アイウエオカキクケコサシスセソタチツテト"];
  const PLACEHOLDER = /\{\{([^{}]{1,2})\}\}/g;
  const LIMITS = {title:80, subject:40, scope:120, stem:6000, solution:10000, choice:300, choices:6, blanks:LABELS.length,
    content:20000, questions:10, minutes:60, response:32, answersText:4000};
  const DEFAULTS = {questions:2, minutes:5};
  const FORMATS = {final:"最終解答のみ", guided:"誘導付き（複数の空欄）"};
  const ORIGINS = {own:"自作問題", variant:"独自類題", original:"原題（利用権限確認済み）"};
  const STATUS = {draft:"下書き", approved:"承認済み", archived:"保管（非表示）"};

  // Numeric answers: integers and decimals, with an optional sign. Full-width input is accepted.
  // Fractions and roots are split into separate blanks (numerator / denominator, coefficient / radicand).
  function numeric(value) {
    const text = String(value ?? "").normalize("NFKC").trim().replace(/^[−‐ー－]/u, "-");
    if (!text || text.length > LIMITS.response || !/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return null;
    const unsigned = text.replace(/^[+-]/, "");
    const [whole, decimal = ""] = unsigned.split(".");
    const integer = whole.replace(/^0+/, "") || "0";
    const fraction = decimal.replace(/0+$/, "");
    const negative = text.startsWith("-") && (integer !== "0" || fraction);
    return (negative ? "-" : "") + integer + (fraction ? "." + fraction : "");
  }

  const str = (v, max) => typeof v === "string" ? v.slice(0, max) : "";
  const placeholders = stem => [...String(stem || "").matchAll(PLACEHOLDER)].map(m => m[1]);

  // A normalised copy of an item's teaching content. Unknown fields are dropped.
  function normalize(input) {
    const format = input?.format === "guided" ? "guided" : "final";
    const blanks = Array.isArray(input?.blanks) ? input.blanks.slice(0, LIMITS.blanks) : [];
    return {
      format,
      stem: str(input?.stem, LIMITS.stem).replace(/\r\n?/g, "\n"),
      blanks: blanks.map((b, i) => {
        const kind = b?.kind === "choice" ? "choice" : "number";
        const label = format === "final" ? "答" : LABELS[i];
        if (kind === "choice") {
          const choices = (Array.isArray(b.choices) ? b.choices : []).slice(0, LIMITS.choices).map(c => str(c, LIMITS.choice).trim());
          return {label, kind, choices, answer:Number.isInteger(b.answer) ? b.answer : -1};
        }
        return {label, kind, answer:str(String(b?.answer ?? ""), LIMITS.response).trim()};
      }),
      solution: str(input?.solution, LIMITS.solution).replace(/\r\n?/g, "\n")
    };
  }

  // Mechanical checks of one item. Returns a list of problems in Japanese; empty means the item can be approved.
  // This is not a mathematical verification: the teacher still checks that the answers are right.
  function check(content, meta = {}) {
    const c = normalize(content), problems = [];
    if (meta.title !== undefined && !String(meta.title).trim()) problems.push("題名を入力してください。");
    if (meta.origin === "original" && meta.rightsConfirmed !== true) problems.push("原題を使う場合は、利用権限の確認が必要です。");
    if (!c.stem.trim()) problems.push("問題文を入力してください。");
    if (!c.solution.trim()) problems.push("解説（模範解答）を入力してください。");
    if (!c.blanks.length) problems.push("解答欄を1つ以上設定してください。");
    const used = placeholders(c.stem);
    if (c.format === "final") {
      if (used.length) problems.push("最終解答のみの形式では、問題文に空欄記号 {{ア}} を入れません（誘導付き形式を選んでください）。");
      if (c.blanks.length > 1) problems.push("最終解答のみの形式の解答欄は1つです。");
    } else {
      const expected = LABELS.slice(0, c.blanks.length);
      if (!used.length) problems.push("誘導付き形式では、問題文に {{ア}}、{{イ}} … の空欄を入れてください。");
      else if (used.length !== new Set(used).size) problems.push("同じ空欄記号が2回以上あります。");
      else if (used.join() !== expected.join()) problems.push("空欄記号は {{ア}} から順に、解答欄の数（" + c.blanks.length + "個）と同じだけ入れてください。現在：" + used.join("・"));
    }
    c.blanks.forEach(b => {
      const name = c.format === "final" ? "解答" : "空欄「" + b.label + "」";
      if (b.kind === "number") {
        if (numeric(b.answer) === null) problems.push(name + "の正答は整数または小数で入力してください（分数・根号は欄を分けます）。");
      } else {
        if (b.choices.length < 2) problems.push(name + "の選択肢は2つ以上必要です。");
        if (b.choices.some(x => !x)) problems.push(name + "に空の選択肢があります。");
        if (new Set(b.choices).size !== b.choices.length) problems.push(name + "に同じ選択肢があります。");
        if (!(b.answer >= 0 && b.answer < b.choices.length)) problems.push(name + "の正しい選択肢を選んでください。");
      }
    });
    const texts = [c.stem, c.solution, ...c.blanks.flatMap(b => b.choices || [])];
    if (texts.some(t => (String(t).split("$").length - 1) % 2)) problems.push("数式の $ が閉じていません。");
    if (serialize(c).length > LIMITS.content) problems.push("内容が長すぎます。");
    return problems;
  }

  // Deterministic text of the content (key order fixed): what is stored, hashed and approved.
  function serialize(content) {
    const c = normalize(content);
    return JSON.stringify({format:c.format, stem:c.stem, blanks:c.blanks.map(b => b.kind === "choice"
      ? {label:b.label, kind:b.kind, choices:b.choices, answer:b.answer}
      : {label:b.label, kind:b.kind, answer:numeric(b.answer) ?? b.answer}), solution:c.solution});
  }
  function parse(text) {
    try { return normalize(JSON.parse(text)); } catch { return null; }
  }

  // SHA-256 of the serialized content (hex). Any change of stem, blanks, answers or solution changes it,
  // and Rules keep an item approved only while approvedHash equals the hash of the content it carries.
  async function digest(content) {
    const text = serialize(content);
    if (root.crypto?.subtle && typeof TextEncoder !== "undefined") {
      const bytes = await root.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
      return [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, "0")).join("");
    }
    return require("node:crypto").createHash("sha256").update(text).digest("hex");
  }

  // Split the stem around {{ア}} placeholders: [{text}, {blank:0}, {text}, ...]. Final format: text only.
  function segments(stem) {
    const out = [];
    let last = 0, index = 0;
    for (const m of String(stem || "").matchAll(PLACEHOLDER)) {
      out.push({text:stem.slice(last, m.index)});
      out.push({blank:index++, label:m[1]});
      last = m.index + m[0].length;
    }
    out.push({text:String(stem || "").slice(last)});
    return out.filter(s => s.blank !== undefined || s.text);
  }

  function markBlank(blank, response) {
    const raw = String(response ?? "").trim();
    if (!raw) return "blank";
    if (blank.kind === "choice") return Number(raw) === blank.answer ? "correct" : "incorrect";
    return numeric(raw) !== null && numeric(raw) === numeric(blank.answer) ? "correct" : "incorrect";
  }
  // responses: one list of strings per question (choice blanks hold the chosen index as a string).
  function grade(keyQuestions, responses) {
    return keyQuestions.map((q, i) => {
      const row = Array.isArray(responses?.[i]) ? responses[i] : [];
      const blanks = q.blanks.map((b, j) => ({label:b.label, kind:b.kind, response:String(row[j] ?? ""), status:markBlank(b, row[j]),
        answer:b.kind === "choice" ? b.answer : numeric(b.answer), choices:b.choices}));
      return {blanks, correct:blanks.filter(b => b.status === "correct").length, total:blanks.length};
    });
  }

  // ---- Class delivery -------------------------------------------------------------------------------
  // items: [{id, title, hash, approvedHash, status, content}] in the order the teacher chose.
  function buildDelivery(items, {minutes = DEFAULTS.minutes, title = ""} = {}) {
    if (!Array.isArray(items) || !items.length || items.length > LIMITS.questions) throw Error("出題する問題を1〜" + LIMITS.questions + "問選んでください。");
    if (!(Number.isInteger(minutes) && minutes >= 1 && minutes <= LIMITS.minutes)) throw Error("制限時間は1〜" + LIMITS.minutes + "分です。");
    if (new Set(items.map(i => i.id)).size !== items.length) throw Error("同じ問題が2回選ばれています。");
    const parsed = items.map(item => {
      if (item.status !== "approved" || !item.hash || item.approvedHash !== item.hash) throw Error("承認済みの問題だけを配信できます：" + (item.title || item.id));
      const content = typeof item.content === "string" ? parse(item.content) : normalize(item.content);
      if (!content || check(content).length) throw Error("内容の検査に通らない問題があります：" + (item.title || item.id));
      return {item, content};
    });
    const questions = parsed.map(({item, content}) => ({id:item.id, title:str(item.title, LIMITS.title), format:content.format, stem:content.stem,
      blanks:content.blanks.map(b => b.kind === "choice" ? {label:b.label, kind:b.kind, choices:b.choices} : {label:b.label, kind:b.kind})}));
    const key = parsed.map(({content}) => ({blanks:content.blanks.map(b => b.kind === "choice"
      ? {label:b.label, kind:b.kind, choices:b.choices, answer:b.answer} : {label:b.label, kind:b.kind, answer:numeric(b.answer)}), solution:content.solution}));
    return {
      public:{title:str(title || parsed.map(p => p.item.title).join("・"), LIMITS.title), minutes, n:questions.length, questions,
        itemIds:parsed.map(p => p.item.id), hashes:parsed.map(p => p.item.hash)},
      key:JSON.stringify(key)
    };
  }

  // A student's responses, stored as one JSON string (Rules check its type and size only).
  function encodeResponses(delivery, values) {
    const rows = delivery.questions.map((q, i) => q.blanks.map((b, j) => {
      const v = String(values?.[i]?.[j] ?? "").normalize("NFKC").trim().slice(0, LIMITS.response);
      return b.kind === "choice" ? (/^\d$/.test(v) && Number(v) < b.choices.length ? v : "") : v;
    }));
    const text = JSON.stringify(rows);
    if (text.length > LIMITS.answersText) throw Error("解答が長すぎます。");
    return text;
  }
  function decodeResponses(text) {
    try { const rows = JSON.parse(text); return Array.isArray(rows) ? rows.map(r => Array.isArray(r) ? r.map(x => String(x ?? "")) : []) : []; }
    catch { return []; }
  }

  // Teacher summary: per-student marks and per-blank rates, computed from raw responses and the key
  // (a student's own score is never trusted). roster: optional list of {seat} for not-submitted counts.
  function summarize(keyQuestions, submissions, rosterSize = null) {
    const students = submissions.map(s => {
      const graded = grade(keyQuestions, decodeResponses(s.answers));
      return {uid:s.uid, seat:s.seat ?? null, submittedAt:s.submittedAt ?? null, graded,
        correct:graded.reduce((n, g) => n + g.correct, 0), total:graded.reduce((n, g) => n + g.total, 0)};
    }).sort((a, b) => (a.seat ?? 1e9) - (b.seat ?? 1e9));
    const blanks = keyQuestions.map((q, i) => q.blanks.map((b, j) => {
      const rows = students.map(s => s.graded[i].blanks[j]);
      const correct = rows.filter(r => r.status === "correct").length, blank = rows.filter(r => r.status === "blank").length;
      const wrong = new Map();
      for (const r of rows) if (r.status === "incorrect") wrong.set(r.response, (wrong.get(r.response) || 0) + 1);
      return {question:i, label:b.label, correct, blank, incorrect:rows.length - correct - blank,
        rate:rows.length ? Math.round(correct / rows.length * 100) : null,
        commonWrong:[...wrong].sort((x, y) => y[1] - x[1]).slice(0, 3)};
    }));
    return {submitted:students.length, notSubmitted:Number.isInteger(rosterSize) ? Math.max(0, rosterSize - students.length) : null,
      students, blanks};
  }

  // ---- Deliveries from the approved question bank (教材から作成) -----------------------------------------
  // A bank delivery stores references only ({s: subject, m: materialId, q: question id}); bodies, answers and
  // explanations stay in the content-addressed catalog that students already read and cache for practice.
  // A bank question is a 4-choice item: one choice blank, graded with the same code as teacher items.
  const REF = 200;
  const refOf = q => ({s:String(q.subject || "").slice(0, REF), m:String(q.materialId || "").slice(0, REF), q:String(q.id || "").slice(0, REF)});
  const unitName = q => [q.chapter, q.section, q.subunit].filter(Boolean).join(" ＞ ");
  function bankUsable(q) {
    return Boolean(q && typeof q.id === "string" && q.id && typeof q.text === "string" && q.text.trim() && Array.isArray(q.choices)
      && q.choices.length >= 2 && q.choices.length <= LIMITS.choices && q.choices.every(c => typeof c === "string" && c.trim())
      && Number.isInteger(q.answer) && q.answer >= 0 && q.answer < q.choices.length);
  }
  // One catalog question as {question, key} in the studio's format (question has no answer).
  function fromBank(q) {
    if (!bankUsable(q)) throw Error("この問題は読み込めません：" + (q?.id || ""));
    const blank = {label:"答", kind:"choice", choices:q.choices.map(String)};
    return {
      question:{id:q.id, title:str(q.subunit || q.section || q.chapter || "", LIMITS.title), format:"final", stem:q.text,
        mathFormat:q.mathFormat === "texlite1" ? "texlite1" : "", figure:q.figure || null, source:q, blanks:[blank]},
      key:{blanks:[{...blank, answer:q.answer}], solution:String(q.explanation || "解説はまだ登録されていません。")}
    };
  }
  function buildBankDelivery(questions, {minutes = DEFAULTS.minutes, title = ""} = {}) {
    if (!Array.isArray(questions) || !questions.length || questions.length > LIMITS.questions) throw Error("出題する問題を1〜" + LIMITS.questions + "問選んでください。");
    if (!(Number.isInteger(minutes) && minutes >= 1 && minutes <= LIMITS.minutes)) throw Error("制限時間は1〜" + LIMITS.minutes + "分です。");
    if (new Set(questions.map(q => q?.id)).size !== questions.length) throw Error("同じ問題が2回選ばれています。");
    questions.forEach(q => { if (!bankUsable(q)) throw Error("この問題は配信できません：" + (q?.id || "")); });
    const names = [...new Set(questions.map(q => q.subunit || q.section || q.chapter).filter(Boolean))];
    const auto = names.length ? names.slice(0, 2).join("・") + (names.length > 2 ? " ほか" : "") : "5min Review";
    return {title:str(title || auto, LIMITS.title), minutes, n:questions.length, source:"bank", refs:questions.map(refOf)};
  }
  // Valid stored references of a bank delivery (clients never trust a document blindly).
  function bankRefs(delivery) {
    const refs = Array.isArray(delivery?.refs) ? delivery.refs : [];
    return refs.filter(r => r && ["s", "m", "q"].every(k => typeof r[k] === "string" && r[k] && r[k].length <= REF)).slice(0, LIMITS.questions);
  }

  // Learning records for a submitted catalog delivery: one per answered question (blank answers are not
  // attempts). questions: from fromBank (question.source = the catalog row). Choice index 0–3 only.
  function historyRows(deliveryId, questions, responses) {
    const rows = [];
    (questions || []).forEach((q, i) => {
      const src = q?.source, raw = String(responses?.[i]?.[0] ?? "").trim();
      if (!src || !/^[0-3]$/.test(raw) || Number(raw) >= src.choices.length) return;
      const selected = Number(raw);
      rows.push({materialId:src.materialId, questionId:src.id, subject:src.subject || "", chapter:src.chapter || "", section:src.section || "",
        subunit:src.subunit || "", problemNumber:src.problemNumber || "", kind:src.kind || "", selected, correct:selected === src.answer,
        reviewKey:("rv:" + deliveryId).slice(0, 80)});
    });
    return rows;
  }

  // 章・節・小単元 as shown to teachers: the common curriculum (curriculum.js) when it is loaded, else the registered names.
  // Learning records and delivery references keep the registered names.
  function placed(q) {
    const p = root.MathPracticeCurriculum?.place(q);
    return p ? {chapter:p.chapter, section:p.section, subunit:p.unit, form:p.known ? p.form : "", rank:p.rank}
      : {chapter:q.chapter || "（章なし）", section:q.section || "（節なし）", subunit:q.subunit || "（小単元なし）", form:"", rank:[0, 0, 0, 0]};
  }
  // Catalog metadata (no bodies) → chapter / section / subunit outline with counts, in textbook order.
  function outline(meta) {
    const chapters = new Map(), order = (map, name, rank, make) => { let x = map.get(name); if (!x) map.set(name, x = {name, count:0, rank, ...make}); x.rank = Math.min(x.rank, rank); x.count++; return x; };
    for (const q of meta || []) {
      const p = placed(q), ch = order(chapters, p.chapter, p.rank[0], {sections:null});
      const se = order(ch.sections ||= new Map(), p.section, p.rank[1], {subunits:null});
      order(se.subunits ||= new Map(), p.subunit, p.rank[2]);
    }
    const sorted = map => [...map.values()].sort((a, b) => a.rank - b.rank);
    return sorted(chapters).map(c => ({name:c.name, count:c.count, sections:sorted(c.sections).map(s => ({name:s.name, count:s.count,
      subunits:sorted(s.subunits).map(u => ({name:u.name, count:u.count}))}))}));
  }
  // 出題形式: variants made from the same original share its ID (same structure and solution method).
  const familyOf = q => q.originalId ? "o:" + q.originalId : "q:" + q.id;
  function filterBank(meta, f = {}) {
    const any = !f.chapter && !f.section && !f.subunit;
    return (meta || []).filter(q => {
      if (f.kind && q.kind !== f.kind || f.family && familyOf(q) !== f.family) return false;
      if (any) return true;
      const p = placed(q);
      return (!f.chapter || p.chapter === f.chapter) && (!f.section || p.section === f.section) && (!f.subunit || p.subunit === f.subunit);
    });
  }
  // Same type grouping across all subjects, using the catalog's stable source IDs.
  function groupFamilies(meta) {
    const groups=new Map();
    for(const q of meta||[]) {
      const key=familyOf(q);
      if(!groups.has(key))groups.set(key,{key,representative:q,rows:[]});
      groups.get(key).rows.push(q);
    }
    // The picker names a type by its 出題形式; the list follows the textbook.
    return [...groups.values()].map(g=>({g,p:placed(g.representative)}))
      .sort((a,b)=>compareRank(a.p.rank,b.p.rank))
      .map(({g,p})=>p.form?{...g,representative:{...g.representative,subunit:p.form}}:g);
  }
  const compareRank=(a,b)=>{const i=a.findIndex((v,k)=>v!==b[k]);return i<0?0:a[i]-b[i];};
  // Random choice of n questions: different 出題形式 first, recently delivered questions last. rand: () → [0, 1).
  function pickRandom(pool, n, {exclude = new Set(), rand = Math.random} = {}) {
    const shuffled = [...(pool || [])];
    for (let i = shuffled.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]; }
    const picked = [], ids = new Set(), families = new Set();
    const take = q => { picked.push(q); ids.add(q.id); families.add(familyOf(q)); };
    for (const pass of [q => !exclude.has(q.id) && !families.has(familyOf(q)), q => !exclude.has(q.id), () => true])
      for (const q of shuffled) { if (picked.length >= n) break; if (!ids.has(q.id) && pass(q)) take(q); }
    return picked;
  }

  // Deadline of one attempt: the earlier of (start + minutes) and the end of the delivery.
  function deadline(startedAt, minutes, until) {
    return Math.min(startedAt + minutes * 60000, until);
  }

  const api = {LABELS, LIMITS, DEFAULTS, FORMATS, ORIGINS, STATUS, numeric, normalize, check, serialize, parse, digest, segments,
    placeholders, markBlank, grade, buildDelivery, encodeResponses, decodeResponses, summarize, deadline,
    bankUsable, fromBank, buildBankDelivery, bankRefs, historyRows, placed, outline, filterBank, familyOf, groupFamilies, pickRandom, unitName};
  if (typeof module !== "undefined") module.exports = api; else root.MathPracticeReviewCore = api;
})(typeof window === "undefined" ? globalThis : window);
