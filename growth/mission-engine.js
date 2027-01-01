/* ミッションの計算（通信も保存もしない部品）。生徒の端末・教員の確認・試験で、同じ式を使う。生成AIも定期実行も使わない。
   1. 教員の課題（BASIC・STANDARD・MASTER・CUSTOM）：配信した範囲と期間の学習記録から、進み具合と達成を出す
   2. デイリー・ウィークリー：本人・日付・前日までの学習から、いつ・どの端末で作っても同じミッションを選ぶ */
(function (root) {
  "use strict";
  const E = root.MathGrowthEngine || (typeof require !== "undefined" ? require("./growth-engine.js") : null), ms = x => typeof x?.toMillis === "function" ? x.toMillis() : Number(x) || 0;
  const FORMS = {any: "すべて", choice: "選択式だけ", sheet: "記述入力だけ", detective: "Math Detective", builder: "Math Builder", lens: "Math Lens"}, TRAINING = ["detective", "builder", "lens"];
  const LEVELS = ["beginner", "standard", "advanced"];
  const modeOf = (m, C) => C.aliases[m] || m;                                          // 旧名（MASTERY）も読める

  // ---- 1. 教員の課題 ----
  /** goal = {count, accuracy, overcome, days, units}。なし（0）の条件は問わない */
  function validate(a, C) {
    const bad = [], g = a.goal || {}, L = C.limits, int = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi, mode = C.modes[modeOf(a.mode, C)];
    if (!mode) return ["モードを選んでください。"];
    if (!a.title?.trim() || a.title.length > 80) bad.push("課題名を入れてください（80字まで）。"); if ((a.note || "").length > 300) bad.push("説明は300字までです。");
    if (!FORMS[a.form]) bad.push("出題形式を選んでください。"); if (!a.scopes?.length || a.scopes.length > L.scopes) bad.push("出題範囲を1〜" + L.scopes + "件選んでください。");
    for (const k of mode.needs) if (!g[k]) bad.push({count: "問題数", accuracy: "正答率", overcome: "誤答克服"}[k] + "の条件を入れてください。");
    if (!["count", "accuracy", "overcome", "days", "units"].some(k => g[k])) bad.push("条件を1つ以上入れてください。");
    if (g.count && !int(g.count, 1, L.count)) bad.push("問題数は1〜" + L.count + "問です。"); for (const k of ["accuracy", "overcome"]) if (g[k] && !int(g[k], 1, 100)) bad.push((k === "accuracy" ? "正答率" : "誤答克服") + "は1〜100％です。");
    if (g.count > a.pool) bad.push("選んだ範囲の問題は" + a.pool + "問です。問題数を減らすか、範囲を広げてください。");
    if (g.days && !int(g.days, 1, 28)) bad.push("学習日数は1〜28日です。"); if (g.units && (!int(g.units, 1, 40) || g.units > a.scopes.length)) bad.push("取り組む範囲の数は、選んだ範囲の数までです。");
    if (!(ms(a.until) > ms(a.from))) bad.push("提出期限は、開始日時より後にしてください。"); else if (ms(a.until) - ms(a.from) > L.termDays * E.DAY) bad.push("期間は" + L.termDays + "日までです。");
    return bad;
  }
  const status = (a, now) => a.published === false ? "取り消し" : now < ms(a.from) ? "開始前" : now < ms(a.until) ? "配信中" : "期限終了";
  /** 演習の記録1件 → 課題の1回分。範囲の外なら null */
  function practiceRow(h, a) {
    if (TRAINING.includes(a.form) || !a.scopes.includes(E.unitOf(h))) return null;
    const sheet = String(h.kind || "").endsWith("・回答欄"); if ((a.form === "choice" && sheet) || (a.form === "sheet" && !sheet)) return null;
    return {id: h.id, key: h.questionId, unit: E.unitOf(h), ok: h.correct === true, t: E.timeOf(h), sent: h.localTime ? 0 : ms(h.createdAt)};
  }
  /** 教材の記録1回分（mpTrainingAttempts の rows）→ 課題の1回分。Lens は1題を終えた印だけを数える */
  function trainingRow(kind, r, sent, a, C) {
    if (a.form !== kind || !a.scopes.includes(r.itemId)) return null;
    if (kind === "lens") return r.mis === "#done" ? {id: r.id, key: r.itemId, unit: r.itemId, ok: r.point >= C.lensPass, t: r.at, sent} : null;
    return r.result === 2 ? null : {id: r.id, key: r.screenId, unit: r.itemId, ok: r.result === 1, t: r.at, sent};
  }
  /** 進み具合。初回正答率（初めて解いた時に合った割合）と、誤答克服率（間違えた問題を後で正解した割合）は別々に数える。
      正答率の条件は「直近 count 問の初回正答率」。足りない時は、まだ解いていない問題を解けば上げられる。範囲を全部解いた後は、最後の答えで数える（達成できなくなることがない） */
  function progress(a, rows) {
    const g = a.goal, from = ms(a.from), until = ms(a.until), seen = new Set(), q = new Map(), days = new Set(), units = new Set(); let late = 0, n = 0;
    for (const r of rows.filter(r => r && r.t >= from && r.t < until && !seen.has(r.id) && seen.add(r.id)).sort((x, y) => x.t - y.t || (x.id < y.id ? -1 : 1))) {
      n++; if (r.sent >= until) late++; days.add(E.dayNow(r.t)); units.add(r.unit);
      const x = q.get(r.key); if (!x) q.set(r.key, {first: r.ok, ok: r.ok, wrong: !r.ok}); else { x.ok = r.ok; if (!r.ok) x.wrong = true; }
    }
    const all = [...q.values()], solved = all.length, wrong = all.filter(x => x.wrong), fixed = wrong.filter(x => x.ok).length, spent = a.pool > 0 && solved >= a.pool;
    const pct = (x, y) => y ? Math.floor(100 * x / y) : null, firstRate = pct(all.filter(x => x.first).length, solved), overcomeRate = pct(fixed, wrong.length);
    const last = g.count ? all.slice(-g.count) : all, accuracy = spent ? pct(all.filter(x => x.ok).length, solved) : pct(last.filter(x => x.first).length, last.length);
    const needs = [];
    if (g.count) needs.push({id: "count", label: "問題数", have: solved, need: g.count, unit: "問", ok: solved >= g.count});
    if (g.accuracy) needs.push({id: "accuracy", label: "正答率", have: accuracy, need: g.accuracy, unit: "％", ok: solved >= (g.count || 1) && accuracy >= g.accuracy});
    if (g.overcome) needs.push({id: "overcome", label: "誤答の克服", have: wrong.length ? overcomeRate : 100, need: g.overcome, unit: "％", ok: solved > 0 && (!wrong.length || 100 * fixed >= g.overcome * wrong.length), left: Math.max(0, Math.ceil(g.overcome * wrong.length / 100) - fixed)});
    if (g.days) needs.push({id: "days", label: "学習日数", have: days.size, need: g.days, unit: "日", ok: days.size >= g.days});
    if (g.units) needs.push({id: "units", label: "取り組む範囲", have: units.size, need: g.units, unit: "か所", ok: units.size >= g.units});
    return {n, solved, left: Math.max(0, (g.count || 0) - solved), firstRate, accuracy, wrong: wrong.length, fixed, overcomeRate, needs, done: needs.length > 0 && needs.every(x => x.ok), late, solvedKeys: new Set(q.keys()), wrongKeys: [...q].filter(([, x]) => !x.ok).map(([k]) => k)};
  }
  /** 達成した時刻（まだなら null）。一度達成したら、その後の誤答で取り消さない。生徒の端末と教員の確認で同じ答えになる */
  function achieved(a, rows) {
    const list = rows.filter(r => r && r.t >= ms(a.from) && r.t < ms(a.until)).sort((x, y) => x.t - y.t || (x.id < y.id ? -1 : 1));
    for (let i = Math.max(1, a.goal.count || 1); i <= list.length; i++) if (progress(a, list.slice(0, i)).done) return list[i - 1].t;
    return null;
  }
  /** 出す問題を選ぶ。まだ解いていない問題を先に。retry＝まだ克服していない問題だけ */
  function choose(a, p, bank, {retry = false, size = 10, levelOf = () => "standard", seed = ""} = {}) {
    if (retry) { const by = new Map(bank.map(q => [q.id, q])); return p.wrongKeys.map(k => by.get(k)).filter(Boolean).slice(0, size); }
    const inScope = bank.filter(q => q.published !== false && q.kind !== "原題" && a.scopes.includes(E.unitOf(q)) && (!a.level || levelOf(q.materialId) === a.level)), fresh = inScope.filter(q => !p.solvedKeys.has(q.id));
    const order = rows => rows.map(q => [hash(seed + "|" + q.id), q]).sort((x, y) => x[0] - y[0]).map(x => x[1]), low = p.needs.some(x => x.id === "accuracy" && !x.ok), want = p.left || (low || !a.goal.count ? size : 0);
    return order(fresh.length ? fresh : inScope).slice(0, Math.min(size, Math.max(1, want)));
  }
  /** 教員の一覧に出す、小さなまとめ [解いた数, 初回正答率, 直した数, 間違えた数, 達成した日(0=まだ), 条件の達成数, 条件の数, 正答率] */
  const brief = (p, day) => [p.solved, p.firstRate ?? -1, p.fixed, p.wrong, day || 0, p.needs.filter(x => x.ok).length, p.needs.length, p.accuracy ?? -1];
  function reward(a, X, C) { const mode = modeOf(a.mode, C); return X.assignment[mode] + Math.min(X.assignment.maxExtra, Math.floor((a.goal.count || 0) / 10) * X.assignment.perTenQuestions); }

  // ---- 2. デイリー・ウィークリー ----
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13; return h >>> 0; }
  /** 前日までの記録から、その人に合う量と、できるミッションを決める材料を作る */
  function situation(rows, day, {units = 0, on = {}} = {}) {
    const per = new Map(), last = new Map(), seen = new Set();
    for (const h of [...rows].sort((x, y) => E.timeOf(x) - E.timeOf(y))) { const d = E.dayOf(h.date); if (seen.has(h.id) || d >= day || d < day - 28) continue; seen.add(h.id); const x = per.get(d) || [0, 0]; x[0]++; if (h.correct) x[1]++; per.set(d, x); last.set(h.questionId, h.correct); }
    const n = per.size, sum = i => [...per.values()].reduce((s, x) => s + x[i], 0);
    return {days: n, perDay: n ? sum(0) / n : 0, rightPerDay: n ? sum(1) / n : 0, perWeek: n / 4, wrong: [...last.values()].filter(ok => !ok).length, units, detective: !!on.detective, builder: !!on.builder, lens: !!on.lens, explore: !!(on.detective || on.builder || on.lens)};
  }
  const possible = (t, s) => !t.need || (t.need === "wrong" ? s.wrong >= t.targets[0] : t.need === "units" ? s.units >= t.targets[0] : s[t.need] === true);
  function amount(t, s, week) {
    const usual = {answered: s.perDay, correct: s.rightPerDay, days: s.perWeek, overcome: t.need === "wrong" ? s.wrong * 0.5 : 0}[t.stat] ?? 0, goal = usual * (t.share || 1) * (week && t.stat === "answered" ? Math.max(2, s.perWeek) : 1);
    return t.targets.filter(n => n <= goal).at(-1) ?? t.targets[0];                    // いつもの量に合わせる。初めての人は一番小さい数
  }
  /** period: "daily" | "weekly"、day: 日番号（ウィークリーは月曜の日番号）。結果は [[番号, 目標, 経験値]]。保存したものがあれば、そちらを使う */
  function pick(period, uid, day, s, C) {
    const rows = C[period].types.filter(t => possible(t, s)).map(t => ({t, r: Math.pow((hash([uid, period, day, t.id].join("|")) + 1) / 4294967297, 1 / t.weight)})).sort((x, y) => y.r - x.r);
    return rows.slice(0, C[period].show).map(({t}) => [t.id, amount(t, s, period === "weekly"), t.xp]);
  }
  /** 今日・今週の値で、選んだミッションの進み具合を出す */
  function track(period, picked, day, state, C) {
    const sum = Array(E.NAMES.length).fill(0); for (const [d, v] of Object.entries(state.days)) if (Number(d) === day || (period === "weekly" && d > day && d < day + 7)) v.forEach((x, i) => { sum[i] += x; });
    const value = stat => stat === "explore" ? ["detective", "builder", "lens"].reduce((n, k) => n + sum[E.at[k]], 0) : sum[E.at[stat]];
    return picked.map(([id, n, xp]) => { const t = C[period].types.find(x => x.id === id), have = t ? value(t.stat) : 0, key = period[0] + ":" + day + ":" + id; return {id, key, xp, need: n, have: Math.min(have, n), stat: t?.stat, text: t ? t.text.replace("{n}", n) : "", done: have >= n || key in state.done}; }).filter(x => x.text);
  }
  const api = {FORMS, TRAINING, LEVELS, ms, modeOf, validate, status, practiceRow, trainingRow, progress, achieved, choose, brief, reward, hash, situation, possible, amount, pick, track};
  root.MathMissionEngine = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
