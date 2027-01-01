/* 学習分析の計算（通信も保存もしない部品）。端末にある学習記録から、6つの力・単元の習熟・認定試験・自分で作る演習を計算する。
   「正答の指標」（どれだけ正しく解けたか）と「活動の量」（どれだけ取り組んだか）は、別々に出して混ぜない。どちらも学校の成績ではない。 */
(function (root) {
  "use strict";
  const E = root.MathGrowthEngine || (typeof require !== "undefined" ? require("./growth-engine.js") : null), M = root.MathMissionEngine || (typeof require !== "undefined" ? require("./mission-engine.js") : null);
  const roman = s => String(s || "").normalize("NFKC").replace(/数学\s*(III|II|I|3|2|1)$/, (_, n) => "数学" + ({I: "Ⅰ", 1: "Ⅰ", II: "Ⅱ", 2: "Ⅱ", III: "Ⅲ", 3: "Ⅲ"}[n]));
  const unitOf = (h, S) => S.units.find(u => u.subject === roman(h.subject) && u.chapters.some(c => String(h.chapter || "").includes(c)))?.id || null;
  const sorted = rows => { const seen = new Set(); return rows.filter(h => h.id && h.questionId && typeof h.correct === "boolean" && !seen.has(h.id) && seen.add(h.id)).map(h => ({h, d: E.dayOf(h.date), t: E.timeOf(h)})).sort((a, b) => a.d - b.d || a.t - b.t || (a.h.id < b.h.id ? -1 : 1)); };
  /** 正答の指標（0〜100）。古い記録ほど軽くし、少ない記録では極端な値にしない。wide＝解けた難易度の広さ */
  function score(rows, m, today, wide) {
    let up = m.prior * m.weight, down = m.weight, n = 0, best = "none"; const order = ["none", "beginner", "standard", "advanced"];
    for (const r of rows) { const g = Math.pow(0.5, Math.max(0, today - r.d) / m.halfLifeDays), w = (r.level ? m.difficulty[r.level] : 1.5) * g; up += w * r.y; down += w; n += g; if (r.y >= 1 && order.indexOf(r.level) > order.indexOf(best)) best = r.level; }
    return {score: rows.length ? Math.round(100 * up / down * (wide ? m.width[best] : 1)) : null, n: Math.round(n * 10) / 10, count: rows.length, enough: n >= m.enough};
  }
  /** rows＝演習の記録、bodies＝教材のまとめ（読んである時だけ）。→ 6つの力と、単元 */
  function analyze(rows, bodies, S, {levelOf = () => "standard", today, saved = {}} = {}) {
    const last = new Map(), pile = {calc: [], apply: [], keep: [], logic: [], error: [], inquiry: []}, units = {}, m = S.mastery;
    for (const {h, d} of sorted(rows)) {
      const level = m.difficulty[levelOf(h.materialId)] ? levelOf(h.materialId) : "standard", before = last.get(h.questionId), y = h.correct ? 1 : 0, id = unitOf(h, S);
      if (before === undefined) pile[level === "advanced" ? "apply" : "calc"].push({d, y, level}); else if (d - before >= 2) pile.keep.push({d, y, level});
      last.set(h.questionId, d); if (id && before !== d) (units[id] ||= []).push({d, y, level});                  // 同じ日の解き直しは、習熟には数えない
    }
    for (const [axis, kind] of [["error", "detective"], ["logic", "builder"]]) for (const levels of Object.values(bodies?.[kind]?.items || {})) for (const x of Object.values(levels)) pile[axis].push({d: E.dayOf(x[3]), y: x[2] ? 1 : 0});
    for (const x of Object.values(bodies?.lens?.done || {})) pile.inquiry.push({d: E.dayOf(x[2]), y: x[1] / 100});
    const axes = Object.fromEntries(Object.keys(S.axes).map(k => { const s = score(pile[k], m, today); return [k, s.score === null && saved.axes?.[k] ? {score: saved.axes[k][0], n: saved.axes[k][1], count: 0, enough: false, old: true} : s]; }));
    const nodes = S.units.map(u => { const s = score(units[u.id] || [], m, today, true), old = saved.units?.[u.id]; return {...u, ...(s.score === null && old ? {score: old[0], n: old[1], count: 0, enough: false, old: old[2]} : s)}; });
    return {axes, units: nodes};
  }
  /** 単元の状態。認定は試験だけで決まり、戻らない */
  const state = (u, exam, S) => exam?.[1] ? "certified" : u.score === null ? "none" : u.enough && u.score >= S.mastery.candidate ? "ready" : "learning";
  const STATES = {none: "未着手", learning: "学習中", ready: "認定に挑戦できる力", certified: "認定ずみ"};
  /** 台帳に残す小さな控え：月ごとの6つの力（前の月とくらべる用）と、単元の最後の指標（35日より前の記録が端末から消えても分かるように） */
  function keep(state, a, today) {
    const month = E.dateOf(today).slice(0, 7), snap = {...state.snap}, sk = {...state.sk}, row = {...snap[month]};
    for (const [k, x] of Object.entries(a.axes)) if (x.count) row[k] = [x.score, Math.round(x.n)];
    if (Object.keys(row).length) snap[month] = row; for (const u of a.units) if (u.count) sk[u.id] = [u.score, Math.round(u.n), today];
    return {...state, snap: Object.fromEntries(Object.entries(snap).sort().slice(-40)), sk};
  }
  const latest = state => { const axes = {}; for (const [, row] of Object.entries(state.snap || {}).sort()) Object.assign(axes, row); return {axes, units: state.sk || {}}; };

  const inUnit = (bank, unit, S) => bank.filter(q => q.published !== false && q.kind !== "原題" && unitOf(q, S) === unit);
  const order = (rows, seed) => rows.map(q => [M.hash(seed + "|" + q.id), q]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  /** 認定試験の問題。標準・上級を先に。同じ日は同じ問題（とり直しで問題を選べない） */
  function exam(unit, bank, S, {levelOf, uid, day}) {
    const all = inUnit(bank, unit, S), hard = all.filter(q => levelOf(q.materialId) !== "beginner"), pool = hard.length >= S.exam.min ? hard : all;
    return pool.length < S.exam.min ? [] : order(pool, uid + "|" + unit + "|" + day).slice(0, S.exam.count);
  }
  const passed = (right, n, S) => n >= S.exam.min && 100 * right >= S.exam.pass * n;

  // ---- カスタムチャレンジ ----
  const LIMIT = {name: 30, scopes: 20, count: 50, minutes: 120, presets: 10, runs: 10};
  function checkCustom(c) {
    const bad = [], int = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;
    if (!c.name?.trim() || c.name.length > LIMIT.name) bad.push("名前を入れてください（" + LIMIT.name + "字まで）。"); if (!c.scopes?.length || c.scopes.length > LIMIT.scopes) bad.push("単元を1〜" + LIMIT.scopes + "件選んでください。");
    if (!int(c.count, 1, LIMIT.count)) bad.push("問題数は1〜" + LIMIT.count + "問です。"); if (!int(c.accuracy, 0, 100)) bad.push("目標正答率は0〜100％です。"); if (!int(c.minutes, 0, LIMIT.minutes)) bad.push("制限時間は0（なし）〜" + LIMIT.minutes + "分です。");
    return bad;
  }
  function pickCustom(c, bank, {levelOf, seed}) {
    const by = c.scopes.map(s => order(bank.filter(q => q.published !== false && q.kind !== "原題" && E.unitOf(q) === s && (!c.level || levelOf(q.materialId) === c.level)), seed)), out = [];
    for (let i = 0; out.length < c.count && by.some(x => i < x.length); i++) for (const x of by) if (x[i] && out.length < c.count) out.push(x[i]);   // 単元をかたよらせない
    return c.mix ? order(out, seed + "mix") : c.scopes.flatMap(s => out.filter(q => E.unitOf(q) === s));
  }
  /** 1回の記録 [日, 正解, 問題数, 秒, 間違えた問題]。克服は、その後の学習記録で判定する */
  function judgeCustom(c, run, rows) {
    const [, right, n, sec, wrong] = run, at = run[5] || 0, fixed = wrong.filter(id => rows.some(h => h.questionId === id && h.correct && E.timeOf(h) > at)).length, needs = [];
    if (c.accuracy) needs.push({label: "正答率", ok: n > 0 && 100 * right >= c.accuracy * n, text: Math.floor(100 * right / Math.max(1, n)) + "％ / " + c.accuracy + "％"});
    if (c.minutes) needs.push({label: "時間", ok: sec <= c.minutes * 60, text: Math.floor(sec / 60) + "分" + sec % 60 + "秒 / " + c.minutes + "分"});
    if (c.overcome) needs.push({label: "誤答の克服", ok: fixed === wrong.length, text: fixed + "問 / " + wrong.length + "問"});
    return {needs, done: n > 0 && needs.every(x => x.ok), left: wrong.length - fixed};
  }

  /** 教員が資格を許可する前の確認。台帳（端末が書いた値）を、学習記録そのものから計算し直した値とくらべる。
      ev = {growth, rows, training, full}（more-store.js の evidence）。40日より前は、教員の端末が月を閉じた時に学習記録から計算して残した値（mpGrowthProof）で確かめる */
  function audit(ev, need, G, levelOf, today) {
    const X = G.experience, warn = [], g = ev.growth, want = G.levels.total[need - 1]; if (!g) return {ok: false, xp: 0, want, warn: ["成長の記録がありません。"], notes: []};
    const s = E.read(JSON.parse(g.body)), real = E.daily(ev.rows, X, {level: levelOf}), oldest = ev.full && ev.rows.length ? Math.min(...ev.rows.map(r => E.dayOf(r.date))) + 1 : today - 39, sum = v => E.AXES.reduce((n, k) => n + (v?.[E.at[k]] || 0), 0);
    let claimed = 0, over = 0, days = 0, base = 0; for (const [d, v] of Object.entries(s.days)) { if (Number(d) < oldest || Number(d) > today) continue; const a = sum(v), b = sum(real[d]); days++; claimed += a; base += b; over += Math.max(0, a - b); }
    if (over > 30 + base * 0.1) warn.push("成長の記録が、学習記録から計算した値より " + Math.round(over) + " 多くなっています。");
    const most = {a: Math.max(...Object.values(X.assignment)) + X.assignment.maxExtra, c: Math.max(X.creator.drill, X.creator.joint), s: 150, d: Math.max(...G.missions.daily.types.map(t => t.xp)), w: Math.max(...G.missions.weekly.types.map(t => t.xp))}, per = {};
    for (const [k, [d, , xp]] of Object.entries(s.done)) { if (xp > most[k[0]]) warn.push("達成の値が大きすぎます（" + k + "）。"); if ("dw".includes(k[0])) { const key = k.split(":").slice(0, 2).join(":"); per[key] = (per[key] || 0) + 1; } if (d > today) warn.push("未来の日付の達成があります。"); }
    if (Object.entries(per).some(([k, n]) => n > G.missions[k[0] === "d" ? "daily" : "weekly"].show)) warn.push("同じ日のミッションが多すぎます。");
    const T = X.training, topOf = Math.max(...Object.values(T.level)) * 4 + T.lensDone, items = new Set(ev.training.flatMap(t => (t.rows || []).map(r => t.kind + r.itemId))).size, tr = Object.values(s.tr).reduce((a, b) => a + b, 0); if (tr > 2000 && !items) warn.push("Detective・Builder・Lens の経験値が多いのに、最近の記録がありません。");
    const t = ev.rows.map(r => r.answeredAt).filter(Number.isFinite).sort((a, b) => a - b), quick = t.filter((x, i) => i && x - t[i - 1] < 3000).length; if (t.length > 50 && quick > 0.3 * t.length) warn.push("3秒より短い間かくの解答が " + Math.round(100 * quick / t.length) + "％ あります。");
    // 合計の確認：閉じた月の検証ずみの値＋その後の再計算＋上限つきで認める分（ミッション・課題・教材・過去の学習・作品）で説明できるか
    const t0 = E.totals(s, X), past = proven(ev, s, real, today), week = Math.ceil((today - past.start) / 7) + 1, room = s.past + tr + t0.assignments * most.a + t0.created * most.c + past.days * G.missions.daily.show * most.d + week * G.missions.weekly.show * most.w + G.library.special.reduce((n, x) => n + x.xp, 0);
    if (past.missing.length) warn.push("まだ確かめていない月があります（" + past.missing.join("・") + "）。「集団別・初回正答率」の「未集計の月を集計して保存」を行うと、学習記録そのものから確かめられます。");
    else if (t0.xp > (past.xp + room) * 1.05 + 50) warn.push("合計の経験値が、学習記録から説明できる量より " + Math.round(t0.xp - past.xp - room).toLocaleString() + " 多くなっています。");
    const wrong = ev.rows.filter(r => !r.correct).length; if (ev.rows.length < 30) warn.push("最近40日の回答が " + ev.rows.length + "問 で、確かめる材料が少なめです。"); if (g.xp < want) warn.push("経験値が、必要な " + want.toLocaleString() + " にとどいていません。"); if (ev.training.length === 200 && topOf) warn.push("教材の記録が多く、一部だけを確かめました。");
    return {ok: !warn.length, xp: g.xp, want, warn, proven: past, notes: ["学習記録から確かめた経験値 " + Math.round(past.xp).toLocaleString() + "（閉じた" + past.months + "か月分と、その後）", "経験値 " + g.xp.toLocaleString() + " / 必要 " + want.toLocaleString(), "最近の " + days + "日分：記録上 " + Math.round(claimed) + "、学習記録からの計算 " + Math.round(base), "最近40日の回答 " + ev.rows.length + "問（誤答 " + wrong + "問）、教材の記録 " + ev.training.length + "件"]};
  }
  /** 1か月分の検証ずみの値：学習記録から計算した経験値・学習した日・回答数・配点の版 */
  const proofOf = (days, G) => { const o = {xp: 0, d: 0, n: 0, v: G.experience.version}; for (const v of Object.values(days)) { o.xp += E.AXES.reduce((n, k) => n + v[E.at[k]], 0); o.d += v[E.at.answered] > 0 ? 1 : 0; o.n += v[E.at.answered]; } return o; };
  /** 検証ずみの月と、その後の記録の再計算。途中の抜けも示す */
  function proven(ev, s, real, today) {
    const months = Object.entries(ev.months || {}).map(([k, x]) => [k.slice(-7), x]), start = Math.min(today, ...s.evo.map(e => e[1])), have = new Set(months.map(m => m[0])), last = [...have].sort().at(-1) || "", o = {xp: 0, days: 0, months: have.size, missing: [], start}, from = ev.from ?? today - 39;
    for (const [, x] of months) { o.xp += x.xp; o.days += x.d; } for (const [d, v] of Object.entries(real)) if (E.dateOf(Number(d)).slice(0, 7) > last) { o.xp += E.AXES.reduce((n, k) => n + v[E.at[k]], 0); if (v[E.at.answered]) o.days++; }
    for (let d = start; d < from; d++) { const m = E.dateOf(d).slice(0, 7); if (!have.has(m) && !o.missing.includes(m)) o.missing.push(m); } return o;
  }
  /** 詳しい分析：時間帯・曜日・難易度・週ごと。記録が少ない所は、数もいっしょに出す */
  function detail(rows, {levelOf = () => "standard", today}) {
    const cell = () => ({n: 0, c: 0}), hours = ["朝（4〜9時）", "昼（9〜16時）", "夕方（16〜20時）", "夜（20〜4時）"].map(label => ({label, ...cell()})), days = "月火水木金土日".split("").map(label => ({label, ...cell()})), levels = [["beginner", "初級"], ["standard", "標準"], ["advanced", "上級"]].map(([id, label]) => ({id, label, ...cell()})), weeks = Array.from({length: 5}, (_, i) => ({label: i === 4 ? "今週" : 4 - i + "週前", ...cell()}));
    for (const {h, d, t} of sorted(rows)) { const hour = Math.floor((t + 32400000) / 3600000) % 24, w = 4 - Math.floor((E.weekOf(today) - E.weekOf(d)) / 7), hit = [hours[hour >= 4 && hour < 9 ? 0 : hour >= 9 && hour < 16 ? 1 : hour >= 16 && hour < 20 ? 2 : 3], days[(d + 3) % 7], levels.find(l => l.id === levelOf(h.materialId)), weeks[w]]; for (const x of hit) if (x) { x.n++; if (h.correct) x.c++; } }
    return {hours, days, levels, weeks};
  }
  /** 別解の候補：その単元の解法カード */
  const cardsOf = (unit, content) => (content?.cards?.[unit] || []).map(([title, when, how], i) => ({id: unit + ":" + i, unit, title, when, how}));
  function check(S) {
    const bad = [], ids = new Set(S.units.map(u => u.id)); if (ids.size !== S.units.length) bad.push("単元の番号が重なっている");
    for (const u of S.units) { if (!u.after.every(a => ids.has(a))) bad.push(u.id + " の前の単元"); const seen = new Set(), walk = id => { if (seen.has(id)) return false; seen.add(id); return S.units.find(x => x.id === id).after.some(a => a === u.id || walk(a)); }; if (walk(u.id)) bad.push(u.id + " の順番が輪になっている"); }
    if (new Set(S.units.map(u => u.at.join())).size !== S.units.length) bad.push("単元の位置が重なっている"); return bad;
  }
  const api = {STATES, LIMIT, unitOf, score, analyze, state, keep, latest, inUnit, exam, passed, checkCustom, pickCustom, judgeCustom, audit, proofOf, proven, detail, cardsOf, check};
  root.MathStudyEngine = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
