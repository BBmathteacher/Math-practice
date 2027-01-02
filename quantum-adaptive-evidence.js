/* 「今日のおすすめ演習」に渡す、本人の学習記録の証拠を作る。通信も保存もしない（画面がすでに持っている物だけを使う）。
   1つでも足りない・食い違う時は null を返し、機能は出ない。
   - 記録：サーバーが受け取った本人の回答だけ。未送信と、前のクラスの回答は使わない。
     正誤は記録のまま使う（採点の鍵とは照合していない）。本人へのおすすめだけに使い、成績・教員の集計には使わない。
   - 範囲：クラスの先生の設定（quantum-adaptive-class.js）で決まる。設定がない・切なら出ない。
     「この30日」＝本人がこの30日に自由演習・復習をした小単元だけ。「選んだ単元」＝先生が選んだ小単元だけ（まだ解いていなくても出す）。1日の間は変えない。
   - 復習：今の「間隔反復」と同じ計算をし、画面の一覧と1問でも違えば止める。
   - 教材：公開中の目録にあり、重要度（CORE など）の分類がある4択だけ。上級編は出さない。先生が「初級まで」にした時は、標準編も出さない。 */
(function (root) {
  "use strict";
  const DAYS = 30, REVIEW = new Set(["retry", "spaced", "weak", "freeRetry", "weeklyRetry"]), LEVEL = {beginner: "basic", standard: "standard", advanced: "advanced"};
  const text = x => typeof x === "string" && x.trim().length > 0, unitOf = q => [q.subject, q.chapter, q.section, q.subunit], id = (m, q) => JSON.stringify([m, q]);
  const shift = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
  /** クラスの番号を公開のファイルに書かないための印（秘密を守る物ではない。権限は Rules が守る） */
  function classMark(classId) { let h = 0x811c9dc5; for (const ch of "adaptive/" + classId) h = Math.imul(h ^ ch.codePointAt(0), 0x01000193); return (h >>> 0).toString(16).padStart(8, "0"); }

  function create({bridge, spacedState}) {
    let catalog = null, scope = null, revision = 0, last = "", why = "";
    const no = reason => { why = reason; return null; };
    /** 目録は数万件あるので、変わった時だけ作り直す */
    function index(h) {
      const basicOnly = h.setting.level === "basic", c = catalog; if (c && c.basicOnly === basicOnly && c.rows === h.questions && c.size === h.questions.length && c.release === h.releaseId && c.materials === h.materials) return c;
      const open = new Map(h.materials.filter(m => m.published).map(m => [m.id, LEVEL[h.levelOf(m)]])), available = h.questions.filter(q => q.published && open.has(q.materialId));
      const named = available.filter(q => unitOf(q).every(text)), key = q => JSON.stringify(unitOf(q)), easy = new Set(named.filter(q => open.get(q.materialId) === "basic").map(key));
      // 初級編がない単元は、標準編を入口（basic）として扱う。そうしないと、始めたばかりの単元で1問も出せない
      const level = q => { const d = open.get(q.materialId); return !basicOnly && d === "standard" && !easy.has(key(q)) ? "basic" : d; };
      const rows = named.map(q => ({...q, releaseId: h.releaseId, approved: true, active: true, format: "four-choice", difficulty: level(q), tier: h.tierOf(q) || "UNCLASSIFIED"}));
      return catalog = {basicOnly, rows: h.questions, size: h.questions.length, release: h.releaseId, materials: h.materials, available, byId: new Map(available.map(q => [q.id, q])), index: bridge.indexCatalog(rows, h.releaseId), live: new Map(rows.map(q => [id(q.materialId, q.id), q]))};
    }
    function history(h, c) {
      const from = shift(h.today, -DAYS + 1), rows = [];
      for (const r of h.history) {
        if (r.uid !== h.uid || r.pending || (r.classId || (r.localTime ? h.classId : "")) !== h.classId) continue;
        const q = c.byId.get(r.questionId); if (!q || q.materialId !== r.materialId || !text(r.id) || typeof r.correct !== "boolean" || !text(r.date) || r.date > h.today) continue;
        rows.push({id: r.id, uid: h.uid, classId: h.classId, materialId: r.materialId, questionId: r.questionId, date: r.date, correct: r.correct, practiceMode: r.practiceMode || "normal", answeredAt: Number.isFinite(r.answeredAt) ? r.answeredAt : r.createdAt?.toMillis?.() || 0, verified: true});
      }
      rows.sort((a, b) => a.answeredAt - b.answeredAt || a.id.localeCompare(b.id));
      // 30日の中で初めての回答だけを数える。初めが復習だった問題は数えない（Math Intelligence と同じ決まり）
      const seen = new Set(), units = new Map();
      for (const r of rows) {
        const k = id(r.materialId, r.questionId); if (r.date < from) continue; const u = JSON.stringify(unitOf(c.byId.get(r.questionId))), cell = units.get(u) || {n: 0, c: 0}; units.set(u, cell);
        if (seen.has(k)) continue; seen.add(k); if (!REVIEW.has(r.practiceMode)) { cell.n++; cell.c += Number(r.correct); }
      }
      return {rows, units};
    }
    /** h = 画面の今の状態。返すのは bridge の約束どおりの証拠か null */
    function read(h) {
      if (!h.enabled) return no("切"); if (!text(h.classId) || !h.classes?.includes(classMark(h.classId))) return no("対象のクラスではない");
      if (!h.setting?.on) return no("先生の設定が切か、まだ読んでいない");
      if (!h.ready || h.preview || h.role !== "student" || h.status !== "approved" || !text(h.uid)) return no("ログインの状態");
      if (!h.historyWhole) return no("記録を読み終えていない"); if (!h.catalogWhole || !text(h.releaseId)) return no("目録を読み終えていない"); if (!h.traitsReady) return no("分類を読んでいない");
      if (h.pending && !h.running) return no("未送信の回答がある");
      const c = index(h), own = history(h, c), key = JSON.stringify([h.epoch, h.uid, h.classId, h.today, h.releaseId, h.setting]);
      if (scope?.key !== key) {
        const top = h.setting.level === "basic" ? ["basic"] : ["basic", "standard"], from = h.setting.units.length ? h.setting.units : [...own.units.keys()];
        const usable = from.filter(u => c.index.byUnit.get(u)?.some(q => q.tier !== "UNCLASSIFIED" && top.includes(q.difficulty))).sort(); if (!usable.length) return no(h.setting.units.length ? "選んだ単元に、出せる問題がない" : "この30日の記録か、出せる問題がない");
        // 読み込み直した時は、今日の計画を作った時の範囲を続ける（計画の後に新しい単元を解いても、計画は変わらない）
        const held = h.held?.length && h.held.every(u => usable.includes(u)) ? h.held : usable;
        scope = {key, units: held.map(u => JSON.parse(u))};
      }
      const queue = bridge.deriveExistingQueue({available: c.available, spacedState: spacedState(h.history.filter(r => r.uid === h.uid), c.byId), asOf: h.today, uid: h.uid, classId: h.classId, releaseId: h.releaseId});
      const shown = h.reviews(), a = queue.groups.flatMap(g => g.questions.map(q => q.questionId + "\n" + g.reviewKey)).sort(), b = shown.spaced.map(q => q.id + "\n" + shown.tags.get(q.id)).sort();
      if (a.join("\n\n") !== b.join("\n\n")) return no("復習の一覧と合わない");
      const now = JSON.stringify([key, c.size, own.rows.length, own.rows.at(-1)?.id, h.pending, a.length]); if (now !== last) { last = now; revision++; }
      why = "";
      return {enabled: true, eligibleClass: true, approved: true, paused: false, epoch: h.epoch, revision, uid: h.uid, classId: h.classId, today: h.today, releaseId: h.releaseId,
        releaseVerified: true, catalogComplete: true, historyComplete: true, reportVerified: true, policyVerified: true, queueComplete: true,
        index: c.index, liveRows: c.live, history: own.rows, report: {uid: h.uid, units: scope.units.map(unit => ({unit, first: own.units.get(JSON.stringify(unit)) || {n: 0, c: 0}}))}, reportAsOf: h.today,
        queue, allowedUnits: scope.units, maxDifficulty: h.setting.level, allowReserve: true};
    }
    return Object.freeze({read, reason: () => why, clear() { catalog = scope = null; last = ""; revision++; }});
  }
  const api = {create, classMark};
  root.QuantumAdaptiveEvidence = api; if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
