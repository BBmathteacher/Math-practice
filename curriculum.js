// 科目 → 章 → 節 → 小単元 → 出題形式. The order and the names come from curriculum-master.js; question data, saved
// ranges and learning records keep their registered 節・小単元 names, and nothing here reads or writes Firestore.
(function (root) {
  "use strict";
  const LEVELS = ["chapter", "section", "unit", "form"], OTHER = "その他の問題", NONE = "未分類", LAST = 1e9;

  function parse(text) {
    const subjects = [], problems = [];
    let subject, chapter, section, unit, order = 0;
    const child = (parent, key, name, line) => {
      if (!parent) { problems.push("階層の誤り: " + line); parent = {[key]: []}; }
      if (parent[key].some(x => x.name === name)) problems.push("名称の重複: " + line);
      const node = {name, order: ++order};
      parent[key].push(node);
      return node;
    };
    for (const raw of text.split("\n")) {
      const line = raw.trim();
      if (!line) continue;
      const mark = line.slice(0, line.indexOf(" ")), [name, keys = ""] = line.slice(mark.length + 1).split(" :: ");
      const tokens = keys.split(" ; ").filter(Boolean).map(t => [t.slice(0, t.indexOf(":")), t.slice(t.indexOf(":") + 1)]);
      if (mark === "@") { subject = {name, order: ++order, chapters: []}; subjects.push(subject); chapter = section = unit = null; }
      else if (mark === "#") { chapter = child(subject, "chapters", name, line); chapter.sections = []; chapter.subject = subject; section = unit = null; }
      else if (mark === "##") { section = child(chapter, "sections", name, line); section.units = []; section.chapter = chapter; unit = null; }
      else if (mark === "-") { unit = child(section, "units", name, line); unit.forms = []; unit.section = section; unit.aliases = tokens.map(t => t[1]); }
      else if (mark === "*") { const form = child(unit, "forms", name, line); form.unit = unit; form.keys = tokens; }
      else problems.push("読めない行: " + line);
    }
    return {subjects, problems};
  }

  function create(text) {
    const {subjects, problems} = parse(text);
    const bySubject = new Map(subjects.map(s => [s.name, s]));
    // One map for all keys. A key that points to two places is a mistake in the master and is reported by the test.
    const index = new Map();
    const put = (key, node) => { if (index.has(key) && index.get(key) !== node) problems.push("対応キーの重複: " + key); else index.set(key, node); };
    for (const s of subjects) for (const c of s.chapters) {
      const at = s.name + "|" + c.name + "|";
      for (const sec of c.sections) for (const u of sec.units) {
        if (!index.has("u:" + at + u.name)) index.set("u:" + at + u.name, u);
        for (const a of u.aliases) put("u:" + at + a, u);
        for (const f of u.forms) for (const [type, value] of f.keys) {
          if (type === "o") for (const o of value.split(" ")) put("o:" + s.name + "|" + o, f);
          else if (type === "r" || type === "s") put(type + ":" + at + value, f);
          else if (type === "b" || type === "f") put(type + ":" + value, f);
          else if (type === "i") { const [code, ids] = value.split(":"); for (const id of ids.split(",")) put("i:" + code + ":" + id, f); }
          else problems.push("不明な対応キー: " + type + ":" + value);
        }
      }
    }

    function findForm(q, subject, chapter) {
      const id = String(q.id || q.questionId || ""), raw = q.subunit || "";
      const own = chapter && subject.chapters.includes(chapter) ? subject.name + "|" + chapter.name + "|" : null;
      const fits = f => f && f.unit.section.chapter.subject === subject && (!chapter || f.unit.section.chapter === chapter) ? f : null;
      const code = /^BBQX-(.+)-([0-9a-f]{5})[0-9a-f]*$/.exec(id);
      if (code) {
        const f = fits(index.get("i:" + code[1] + ":" + code[2])) || fits(index.get("b:" + code[1] + "|" + raw)) || fits(index.get("b:" + code[1]));
        if (f) return f;
      }
      const original = q.originalId || /^qs035-(.+)-\d+$/.exec(id)?.[1] || "";
      if (original) {
        let o = original;
        for (;;) {
          const f = fits(index.get("o:" + subject.name + "|" + o));
          if (f) return f;
          const base = o.replace(/\(\d+\)$/, "");
          if (base === o) break;
          o = base;
        }
      }
      const practice = /^m2q-(.+)-[0-9a-f]+$/.exec(id);
      if (practice) { const f = fits(index.get("f:" + practice[1])); if (f) return f; }
      return own ? index.get("s:" + own + (q.section || "") + "|" + raw) || index.get("r:" + own + raw) || null : null;
    }

    const cache = new WeakMap();
    // → {chapter, section, unit, form, rank:[章, 節, 小単元, 出題形式], known}. Never empty: a question that the master does not
    // know keeps its registered names and stays selectable, after the known ones.
    function place(q) {
      const seen = cache.get(q);
      if (seen) return seen;
      const subject = bySubject.get(normalize(q.subject)), chapterName = q.chapter || "";
      const chapter = subject?.chapters.find(c => c.name === chapterName);
      let result = null;
      if (subject) {
        const form = findForm(q, subject, chapter);
        let unit = form?.unit;
        if (!unit) for (const c of chapter ? [chapter] : subject.chapters) {
          unit = index.get("u:" + subject.name + "|" + c.name + "|" + (q.subunit || ""));
          if (unit) break;
        }
        if (unit) {
          const section = unit.section, home = section.chapter;
          result = {chapter: chapterName || home.name, section: section.name, unit: unit.name, form: form ? form.name : OTHER,
            rank: [home.order, section.order, unit.order, form ? form.order : LAST], known: Boolean(form)};
        }
      }
      if (!result) {
        const section = chapter?.sections.find(s => s.name === q.section);
        result = {chapter: chapterName || NONE, section: q.section || NONE, unit: q.subunit || NONE, form: OTHER,
          rank: [chapter ? chapter.order : LAST, section ? section.order : LAST, LAST, LAST], known: false};
      }
      cache.set(q, result);
      return result;
    }

    const byName = (a, b) => a.name.localeCompare(b.name, "ja", {numeric: true});
    // Questions → nested groups in textbook order: [{level, name, path, rank, rows, children}]. from: first level (0 = 章).
    function tree(rows, {from = 0, chapterOf = null} = {}) {
      const build = (list, depth, path) => {
        const groups = new Map();
        for (const q of list) {
          const p = place(q), name = depth === 0 && chapterOf ? chapterOf(q) : p[LEVELS[depth]];
          let g = groups.get(name);
          if (!g) groups.set(name, g = {level: LEVELS[depth], name, path: [...path, name], rank: LAST, rows: []});
          g.rank = Math.min(g.rank, p.rank[depth]);
          g.rows.push(q);
        }
        const out = [...groups.values()].sort((a, b) => a.rank - b.rank || byName(a, b));
        for (const g of out) g.children = depth < LEVELS.length - 1 ? build(g.rows, depth + 1, g.path) : [];
        return out;
      };
      return build(rows, from, []);
    }
    // Registered unit names (saved delivery settings use them) in textbook order, each with the 章・節 where it starts.
    // A name that covers several 小単元 is listed at the first one that holds at least a tenth of its questions.
    function labels(rows, keyOf = q => q.subunit || NONE) {
      const groups = new Map();
      for (const q of rows) { const k = keyOf(q), g = groups.get(k); if (g) g.push(q); else groups.set(k, [q]); }
      return [...groups].map(([key, list]) => {
        const at = new Map();
        for (const q of list) { const p = place(q), k = p.rank.slice(0, 3).join(), x = at.get(k); if (x) x.n++; else at.set(k, {n: 1, p}); }
        const p = [...at.values()].filter(x => x.n * 10 >= list.length).sort((a, b) => compareRank(a.p.rank, b.p.rank))[0].p;
        return {key, name: String(key), count: list.length, chapter: p.chapter, section: p.section, rank: p.rank.slice(0, 3)};
      }).sort((a, b) => compareRank(a.rank, b.rank) || byName(a, b));
    }
    const chapters = subject => (bySubject.get(normalize(subject))?.chapters || []).map(c => c.name);
    return {subjects: subjects.map(s => s.name), chapters, place, tree, labels, master: subjects, problems,
      // Registered names in textbook order; unknown names follow.
      sortChapters: (subject, names) => { const known = chapters(subject), at = n => { const i = known.indexOf(n); return i < 0 ? LAST : i; };
        return [...new Set(names)].sort((a, b) => at(a) - at(b) || a.localeCompare(b, "ja", {numeric: true})); }};
  }
  function compareRank(a, b) { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; }
  // The same spelling rule as question-catalog.js (数学2 / 数学II / 数学２ → 数学Ⅱ).
  const normalize = s => root.MathPracticeQuestionCatalog?.normalizeSubject ? root.MathPracticeQuestionCatalog.normalizeSubject(s) : String(s || "");

  const master = root.MathPracticeCurriculumMaster ?? (typeof require === "function" ? require("./curriculum-master.js") : "");
  const api = {...create(master), create, LEVELS, OTHER};
  root.MathPracticeCurriculum = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window === "undefined" ? globalThis : window);
