/* 成長の計算（通信も保存もしない部品）。学習記録から、経験値・レベル・進化・解放・実績を決まった式で出す。生成AIは使わない。配点は config/*.json。
   台帳 state = {v, upTo, base:[], days:{日番号:[]}, done:{鍵:[日番号, 力, 経験値]}, tr:{教材の種類:経験値}, past, lv, evo:[[段階か分岐, 日番号]], got:{実績:日番号}, pick:{鍵:[選んだミッション]}, look,
                snap:{年月:{力:[指標, 記録の量]}}, sk:{単元:[指標, 量, 日番号]}, cert:{単元:[最高点, 認定された日番号か0]}}
   二重に付かない理由：足し算をせず、「その日の値」「その達成の値」を置きかえる。記録はIDで1回だけ数え、日の値は記録全体から毎回計算し直す。
   減らない理由：同じ日・同じ達成は大きい方・先の方を残す（merge）。設定を変えても、端末が2台でも、同じものを2回送っても、結果は下がらず、重ならない。 */
(function (root) {
  "use strict";
  const DAY = 86400000, JST = 32400000, KEEP = 40, DONE_KEEP = 120;
  const AXES = ["practice", "accuracy", "review", "assign", "steady", "breadth", "analysis", "logic", "inquiry"], COUNTS = ["answered", "correct", "overcome", "units", "days", "detective", "builder", "lens", "assignments", "missions", "created"];
  const NAMES = [...AXES, ...COUNTS], SIZE = NAMES.length, at = Object.fromEntries(NAMES.map((n, i) => [n, i]));
  const DONE = {a: "assignments", c: "created"};                                    // 達成の鍵の頭文字 → 数。ほか（d: w: s:）はミッション
  const zero = () => Array(SIZE).fill(0), fill = v => zero().map((_, i) => Math.max(0, Number(v?.[i]) || 0));
  const plus = (a, b) => a.map((x, i) => x + (b[i] || 0)), top = (a, b) => a.map((x, i) => Math.max(x, b[i] || 0));
  const dayOf = date => Math.round(Date.parse(date) / DAY), dateOf = n => new Date(n * DAY).toISOString().slice(0, 10), dayNow = ms => Math.floor((ms + JST) / DAY), weekOf = day => day - ((day + 3) % 7);   // 1970-01-01 は木曜。週は月曜から
  const unitOf = h => JSON.stringify([h.subject || "", h.materialId || "", h.chapter || "未分類", h.section || "未分類", h.subunit || "未分類"]);   // MathPracticeWeekly.scope と同じ形
  const timeOf = h => Number.isFinite(h.answeredAt) ? h.answeredAt : h.createdAt?.toMillis?.() || 0;
  /** 1日の中では、たくさん解くほど伸びがゆるやかになる（力ごと）。解いた分だけ必ず増える */
  function curve(x, steps) { let sum = 0, from = 0; for (const [to, rate] of steps || [[null, 1]]) { const end = to ?? Infinity; if (x > from) sum += (Math.min(x, end) - from) * rate; from = end; } return sum; }

  /** 演習の記録 → 日ごとの値。from 日以降だけを返す。前の window 日の記録は「初めてか・克服か」を決めるためだけに見る */
  function daily(rows, C, {level = () => "standard", from = 0, to = Infinity} = {}) {
    const a = C.answer, seen = new Set(), days = new Map(), known = new Map(), active = new Set();
    const list = rows.filter(h => h.id && h.questionId && typeof h.correct === "boolean" && /^\d{4}-\d\d-\d\d$/.test(h.date) && !seen.has(h.id) && seen.add(h.id)).map(h => ({h, d: dayOf(h.date), t: timeOf(h)}))
      .sort((x, y) => x.d - y.d || x.t - y.t || (x.h.id < y.h.id ? -1 : 1));
    for (const {h, d} of list) {
      if (d > to) continue;
      let x = days.get(d); if (!x) days.set(d, x = {v: zero(), units: new Map(), easy: 0});
      const v = x.v, k = h.questionId; let q = known.get(k);
      if (!q || d - q.day > C.window) known.set(k, q = {day: -1, ok: null, fixed: -1, n: 0});
      const first = q.ok === null, rank = C.difficulty[level(h.materialId)] ? level(h.materialId) : "standard"; let mul = C.difficulty[rank]; if (q.day !== d) q.n = 0; q.n++;
      const again = !first && q.ok && q.day === d;                                  // 今日もう正解した問題をくり返しても、増えない
      if (rank === "beginner" && !again) mul *= a.easyPerDay.find(([to]) => to === null || x.easy < to)[1], x.easy++;   // 初級だけを大量にくり返しても、伸びはゆるやか（克服には掛けない）
      if (q.n <= a.perQuestionPerDay && !again) v[at.practice] += a.try * mul;
      if (h.correct) {
        if (first) v[at.accuracy] += a.first * mul;
        else if (!q.ok) { if (q.fixed < 0 || d - q.fixed > C.window) { v[at.review] += a.overcome[rank][q.day === d ? "same" : "later"]; v[at.overcome]++; q.fixed = d; } }           // 直後も克服と認める。翌日以降に直した時は、追加の分が入る
        else if (d - q.day >= a.keepAfterDays) v[at.review] += a.keep * mul;         // 日をあけた復習は、正当な復習として認める
      }
      q.ok = h.correct; q.day = d; v[at.answered]++; if (h.correct) v[at.correct]++;
      const u = unitOf(h); x.units.set(u, (x.units.get(u) || 0) + 1);
    }
    for (const [d, x] of days) if (x.v[at.answered] >= C.steady.minAnswers) active.add(d);
    const out = {};
    for (const [d, x] of days) {
      if (d < from) continue;
      const v = x.v; for (const [k, steps] of Object.entries(C.dailyCurve)) v[at[k]] = curve(v[at[k]], steps);
      if (active.has(d)) { let n = 0; for (let i = 0; i < C.steady.lastDays; i++) if (active.has(d - i)) n++; v[at.steady] = C.steady.base + C.steady.perActiveDay * n; v[at.days] = 1; }
      const wide = [...x.units.values()].filter(n => n >= C.breadth.minAnswers).length; v[at.units] = wide;
      v[at.breadth] = wide > 1 ? C.breadth.perUnit * Math.min(wide, C.breadth.maxUnits) : 0;   // 2単元から
      out[d] = v.map(n => Math.round(n));
    }
    return out;
  }
  /** 記録から出した日の値を台帳に入れる。exact より前の日は「初めてか」を正しく決められないので、まだ値がない日だけに使う */
  function apply(s, days, exact = 0) { for (const [d, v] of Object.entries(days)) if (Number(d) > s.upTo && (Number(d) >= exact || !s.days[d])) s.days[d] = s.days[d] ? top(s.days[d], v) : v; return s; }
  /** Detective・Builder・Lens のまとめ（training-growth.js）→ その種類の経験値と、その日に触れた題数 */
  function training(kind, body, C, date) {
    const T = C.training; let xp = 0, touched = 0;
    for (const levels of Object.values(body?.items || {})) { let today = false; for (const [level, x] of Object.entries(levels)) { xp += x[2] ? T.level[level] || 0 : T.tried; if (x[3] === date) today = true; } if (today && kind !== "lens") touched++; }
    for (const x of Object.values(body?.done || {})) { xp += T.lensDone; if (x[2] === date) touched++; }
    return {xp, touched};
  }

  const empty = () => ({v: 1, upTo: 0, base: zero(), days: {}, done: {}, tr: {}, past: 0, lv: 1, evo: [], got: {}, pick: {}, look: {}, snap: {}, sk: {}, cert: {}});
  function read(s) {
    if (!s || s.v !== 1) return empty();
    const o = {...empty(), ...s, base: fill(s.base)}; o.days = Object.fromEntries(Object.entries(s.days || {}).map(([d, v]) => [d, fill(v)])); return o;
  }
  /** 2つの台帳を1つに。順番を入れかえても、何回合わせても、同じ結果になる */
  function merge(x, y) {
    let a = read(x), b = read(y); if (a.upTo < b.upTo) [a, b] = [b, a];
    const o = {v: 1, upTo: a.upTo, base: a.upTo === b.upTo ? top(a.base, b.base) : a.base, days: {}, done: {}, tr: {...a.tr}, past: Math.max(a.past, b.past), lv: Math.max(a.lv, b.lv), got: {...b.got}, pick: {...b.pick}, look: (b.look?.at || 0) > (a.look?.at || 0) ? b.look : a.look};
    for (const s of [a, b]) for (const [d, v] of Object.entries(s.days)) if (Number(d) > o.upTo) o.days[d] = o.days[d] ? top(o.days[d], v) : v;
    for (const s of [a, b]) for (const [k, v] of Object.entries(s.done)) if (v[0] > o.upTo - DONE_KEEP) { const w = o.done[k]; o.done[k] = !w || v[0] < w[0] || (v[0] === w[0] && v[2] > w[2]) ? v : w; }
    for (const [k, n] of Object.entries(b.tr)) o.tr[k] = Math.max(o.tr[k] || 0, n);
    for (const [k, d] of Object.entries(a.got)) o.got[k] = Math.min(d, o.got[k] ?? d);
    // 分析の控えと認定：多い記録で出した方・新しい方・よい方を残す
    const best = (p, q, key) => !p ? q : !q ? p : (key(p) - key(q) || (JSON.stringify(p) > JSON.stringify(q) ? 1 : -1)) > 0 ? p : q, both = (p, q, key) => Object.fromEntries([...new Set([...Object.keys(p), ...Object.keys(q)])].sort().map(k => [k, best(p[k], q[k], key)]));
    o.snap = Object.fromEntries([...new Set([...Object.keys(a.snap), ...Object.keys(b.snap)])].sort().slice(-40).map(m => [m, both(a.snap[m] || {}, b.snap[m] || {}, x => x[1])])); o.sk = both(a.sk, b.sk, x => x[2]);
    o.cert = Object.fromEntries([...new Set([...Object.keys(a.cert), ...Object.keys(b.cert)])].sort().map(k => { const p = a.cert[k] || [0, 0], q = b.cert[k] || [0, 0]; return [k, [Math.max(p[0], q[0]), p[1] && q[1] ? Math.min(p[1], q[1]) : p[1] || q[1]]]; }));
    const evo = new Map(); for (const [id, d] of [...a.evo, ...b.evo]) evo.set(id + "@" + d, [id, d]);
    o.evo = [...evo.values()].sort((p, q) => p[1] - q[1] || (p[0] < q[0] ? -1 : 1)); const stage = new Set(); o.evo = o.evo.filter(([id]) => id.startsWith("+") || (!stage.has(id) && stage.add(id))).slice(-60);
    for (const [k, v] of Object.entries(a.pick)) if (!o.pick[k] || JSON.stringify(v) < JSON.stringify(o.pick[k])) o.pick[k] = v;
    for (const k of Object.keys(o.pick)) if (Number(k.split(":")[1]) <= o.upTo) delete o.pick[k];
    return o;
  }
  /** 40日より前の日は、1つの合計にたたむ（文書を大きくしない） */
  function fold(s, today) {
    const o = read(s), cut = today - KEEP - 1; if (cut <= o.upTo) return o;
    for (const [d, v] of Object.entries(o.days)) if (Number(d) <= cut) { o.base = plus(o.base, v); delete o.days[d]; }
    for (const [k, [d, axis, xp]] of Object.entries(o.done)) if (d <= cut - DONE_KEEP) { o.base[at[axis]] += xp; o.base[at[DONE[k[0]] || "missions"]]++; delete o.done[k]; }
    for (const k of Object.keys(o.pick)) if (Number(k.split(":")[1]) <= cut) delete o.pick[k];
    o.upTo = cut; return o;
  }
  /** 力ごとの経験値と、数の合計 */
  function totals(s, C) {
    let v = s.base; for (const d of Object.values(s.days)) v = plus(v, d); v = [...v];
    for (const [k, [, axis, xp]] of Object.entries(s.done)) { v[at[axis]] += xp; v[at[DONE[k[0]] || "missions"]]++; }
    for (const [kind, xp] of Object.entries(s.tr)) v[at[C.training.axis[kind]]] += xp;
    v[at.practice] += s.past;
    const o = Object.fromEntries(NAMES.map((n, i) => [n, v[i]])); o.xp = AXES.reduce((n, k) => n + o[k], 0); return o;
  }
  /** 経験値 → レベル。total[n-1]＝レベル n に要る累計。floor は今までの最高（曲線を変えても下がらない）。最高レベルの後も、累計は増え続ける */
  function level(xp, L, floor = 1) {
    const T = L.total, max = T.length; let real = 1; while (real < max && xp >= T[real]) real++;
    const lv = Math.min(max, Math.max(real, floor)), from = T[lv - 1], need = lv < max ? T[lv] - from : 0;
    return {level: lv, have: Math.max(0, xp - from), need, left: lv < max ? T[lv] - xp : 0, held: real < floor, max: lv === max};
  }
  function abilities(t, E) {
    const score = Object.fromEntries(Object.entries(E.branches).map(([id, b]) => [id, Object.entries(b.from).reduce((n, [axis, w]) => n + w * t[axis], 0)]));
    return {score, share: Object.fromEntries(Object.entries(score).map(([id, n]) => [id, n / E.branches[id].ability])), have: Object.keys(score).filter(id => score[id] >= E.branches[id].ability)};
  }
  /** 段階と分岐。段階は戻らない。分岐は学び方に合わせて変わり、変わった日を残す */
  function evolve(s, t, lv, E, today) {
    const ab = abilities(t, E), has = new Set(s.evo.map(e => e[0])), evo = [...s.evo]; let stage = 0;
    E.stages.forEach((g, i) => { if (has.has(g.id) || (lv >= g.level && (ab.have.length >= (g.abilities || 0) || lv >= g.anyway))) stage = i; });
    for (const g of E.stages.slice(0, stage + 1)) if (!has.has(g.id)) evo.push([g.id, today]);
    let branch = [...evo].reverse().find(e => e[0][0] === "+")?.[0].slice(1) || "";
    if (stage >= E.stages.findIndex(g => g.id === E.branchFrom)) {
      const rows = Object.entries(ab.share).sort((p, q) => q[1] - p[1]), others = rows.filter(r => r[0] !== E.home).map(r => r[1]);
      const want = Math.min(...others) >= E.balance * Math.max(...others) && others[0] > 0.3 ? E.home : rows[0][0];
      if (!branch || (want !== branch && (want === E.home || ab.share[want] > ab.share[branch] * (1 + E.switchMargin)))) { if (branch !== want) evo.push(["+" + want, today]); branch = want; }
    }
    const next = E.stages[stage + 1];
    return {stage: E.stages[stage], branch, abilities: ab, evo, next: next ? {...next, levelLeft: Math.max(0, next.level - lv), abilitiesLeft: Math.max(0, (next.abilities || 0) - ab.have.length)} : null};
  }
  /** 台帳 → 画面に出すもの全部。台帳に残すもの（最高レベル・進化・実績の日）も新しくする。limit＝合計のうち、今日までにレベルへ反映できる分（growth-store.js） */
  function view(s, G, today, limit = n => n) {
    const t = totals(s, G.experience), xp = limit(t.xp), l = level(xp, G.levels, s.lv), e = evolve(s, t, l.level, G.evolution, today), got = {...s.got}, all = {...t, level: l.level};
    for (const a of G.achievements.items) if (!(a.id in got) && all[a.stat] >= a.at) got[a.id] = today;
    const skills = [];
    for (const k of G.achievements.skills) skills.push({...k, have: t[k.axis], open: t[k.axis] >= k.at && (!k.after || skills.find(x => x.id === k.after)?.open === true)});
    return {state: {...s, lv: l.level, evo: e.evo, got}, xp, waiting: Math.max(0, t.xp - xp), totals: all, level: l, evolution: e, got, skills, achievements: G.achievements.items.map(a => ({...a, have: Math.min(all[a.stat], a.at), day: got[a.id] ?? null})),
      unlocks: G.unlocks.items.map(u => ({...u, open: l.level >= u.lv, left: Math.max(0, u.lv - l.level)})), colors: G.unlocks.colors.map(c => ({...c, open: l.level >= c.level}))};
  }
  /** 設定の誤りを見つける（反映の前と試験で使う） */
  function check(G) {
    const bad = [], X = G.experience, need = (ok, m) => { if (!ok) bad.push(m); }, ids = (rows, m) => need(new Set(rows.map(r => r.id)).size === rows.length, m + "の番号が重なっている");
    need(AXES.every(a => X.axes[a]), "力の名前"); need(X.window + KEEP_RAW <= 35, "window は28日まで（端末にある記録は35日分以上なので）");
    const T = G.levels.total; need(T.length === 100 && T[0] === 0 && T.every((n, i) => Number.isInteger(n) && (!i || n > T[i - 1])), "レベル表（100段・増えていく整数）");
    for (const k of Object.keys(X.difficulty)) need(X.answer.overcome[k]?.same >= 0 && X.answer.overcome[k].later >= X.answer.overcome[k].same, "克服の配点 " + k); need(X.answer.easyPerDay.at(-1)[0] === null, "初級のくり返し");
    for (const [k, steps] of Object.entries(X.dailyCurve)) need(k in at && steps.at(-1)[0] === null && steps.every(s => s[1] >= 0), "1日の伸び方 " + k);
    need(["BASIC", "STANDARD", "MASTER", "CUSTOM"].every(m => G.missions.modes[m] && X.assignment[m] > 0) && Object.keys(G.missions.modes).length === 4, "課題の4種類");
    for (const p of ["daily", "weekly"]) { ids(G.missions[p].types, p); for (const m of G.missions[p].types) need(m.xp > 0 && m.weight > 0 && m.targets.length && m.text.includes("{n}"), p + " " + m.id); }
    ids(G.achievements.items, "実績"); ids(G.achievements.skills, "スキル"); ids(G.unlocks.items, "解放"); ids(G.evolution.stages, "進化");
    G.evolution.stages.forEach((g, i, a) => need(!i || g.level > a[i - 1].level, "進化の順番 " + g.id)); for (const g of G.evolution.stages) need(!g.abilities || g.anyway >= g.level, g.id + " に、力がなくても進めるレベル（anyway）がない");
    for (const b of Object.values(G.evolution.branches)) need(Object.keys(b.from).every(a => AXES.includes(a)), "分岐の力");
    for (const u of G.unlocks.items) { need(![u.id, u.gate].some(x => G.unlocks.neverLock.includes(x)), u.id + " は学習に必要な機能なので、解放の対象にできない"); need(Number.isInteger(u.lv) && u.lv >= 1 && u.lv <= 100 && ["ready", "part", "planned"].includes(u.state) && (u.state !== "part" || u.note), u.id + " の条件"); }
    need(X.perDay > 0 && X.perDay <= 1000, "1日の上限（Rules は1,000まで）"); need(X.past.max <= 3000, "過去の学習の分（Rules は3,000まで）");
    for (const a of G.achievements.items) need(NAMES.includes(a.stat) || a.stat === "level", a.id + " の数"); for (const k of G.achievements.skills) need(AXES.includes(k.axis), k.id + " の力");
    return bad;
  }
  const KEEP_RAW = 7;                                                                // さかのぼって計算し直す日数
  const api = {AXES, COUNTS, NAMES, at, DAY, KEEP, KEEP_RAW, dayOf, dateOf, dayNow, weekOf, unitOf, timeOf, curve, daily, apply, training, empty, read, merge, fold, totals, level, abilities, evolve, view, check};
  root.MathGrowthEngine = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
