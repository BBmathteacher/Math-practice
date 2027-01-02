/* 成長とミッションの入口（生徒の画面）。スイッチ（features.js の growth・mission）が切なら、何も読まず、何も出さない。
   mission＝教員の課題、growth＝経験値・レベル・デイリー・ウィークリー・進化・解放・実績。growth だけを止めても、課題と学習は今までどおり使える。
   ここで失敗しても、問題を解く・記録する動きには影響しない（すべて後から、記録を読むだけ）。 */
(function () {
  "use strict";
  const F = window.MathPracticeFeatures || {}, CONFIG = {growth: F.growth === true, mission: F.mission === true};
  const BASE = ["growth-config.js", "growth-engine.js", "mission-engine.js", "study-engine.js", "crown.js", "evolution-data.js", "orb.js", "growth-store.js", "growth.css"], MORE = ["creator-engine.js", "more-store.js", "growth-more.js"];
  const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(x => x != null && x !== false)); return e; };
  const loaded = new Map(), app = () => window.MathPracticeApp, db = () => window.mathPracticeFirebase.db, stopped = () => window.mathPracticeGate?.growth === false;
  const asset = name => { if (!loaded.has(name)) loaded.set(name, new Promise((ok, no) => { const css = name.endsWith(".css"), src = "growth/" + name + (name === "growth.css" ? "?v=3" : ["growth-store.js", "crown.js", "orb.js", "creator-engine.js", "creator-teacher.js"].includes(name) ? "?v=2" : "?v=1"), n = make(css ? "link" : "script", css ? {rel: "stylesheet", href: src} : {src, async: false}); n.onload = ok; n.onerror = () => { n.remove(); loaded.delete(name); no(Error(name)); }; document.head.append(n); })); return loaded.get(name); };
  const parts = () => Promise.all(BASE.map(asset));
  let who = null, now = null, panel = null, dialog = null, tab = "growth", more = "", sheet = null, timer = null, last = "";
  const E = () => window.MathGrowthEngine, M = () => window.MathMissionEngine, G = () => window.MathGrowthConfig, SE = () => window.MathStudyEngine;
  const analysis = state => SE().analyze(who.preview ? [] : app().ownHistory(), who.bodies, G().skills, {levelOf: app().levelOf, today: E().dayOf(app().today()), saved: SE().latest(state)});

  // ---- 計算：台帳と記録 → 今の姿。何回呼んでも同じ結果になる ----
  function compute(state, missions, limit = n => n) {
    const A = app(), e = E(), m = M(), g = G(), X = g.experience, today = e.dayOf(A.today()), rows = who.preview ? [] : A.ownHistory(), level = A.levelOf, out = {}, live = [];
    for (const a of who.assignments) {
      const list = m.TRAINING.includes(a.form) ? who.training.flatMap(d => d.rows.map(r => m.trainingRow(d.kind, r, d.sent, a, g.missions))) : rows.map(h => m.practiceRow(h, a)), p = m.progress(a, list), done = missions[a.id]?.[4] || (t => t ? e.dayNow(t) : 0)(p.solved ? m.achieved(a, list) : null);
      if (p.n || done) out[a.id] = m.brief(p, done); live.push({a, p, done, status: m.status(a, Date.now())});
    }
    live.sort((x, y) => (x.done ? 1 : 0) - (y.done ? 1 : 0) || m.ms(x.a.until) - m.ms(y.a.until));
    const kept = Object.fromEntries(Object.entries({...missions, ...out}).filter(([id]) => out[id] || missions[id]?.[4]).slice(-30)), base = {missions: kept, live, today};
    if (!CONFIG.growth && !who.preview) return base;
    if (stopped()) return {...base, stopped: true};
    // 1. 演習の記録。記録がたりない古い日は、まだ値がない日だけに使う。初めての時は、それより前の学習も経験値にする
    const first = !state.upTo && !Object.keys(state.days).length, lo = first ? today - e.KEEP : state.upTo + 1, since = A.historySince(), days = e.daily(rows, X, {level, from: lo, to: today});
    if (first) { const old = rows.filter(h => e.dayOf(h.date) < lo), sum = A.pastTotals(); state.past = Math.min(X.past.max, (sum.n + old.length) * X.past.perAnswer + (sum.c + old.filter(h => h.correct).length) * X.past.perCorrect); }
    e.apply(state, days, since ? e.dayOf(since) + 1 + X.window : 0);
    // 2. Detective・Builder・Lens（まとめを読んである時だけ。ここから追加では読まない）
    for (const kind of m.TRAINING) { const body = who.bodies[kind]; if (!body) continue; const t = e.training(kind, body, X, A.today()); state.tr[kind] = Math.max(state.tr[kind] || 0, t.xp); if (t.touched) { const v = state.days[today] ||= Array(e.NAMES.length).fill(0); v[e.at[kind]] = Math.max(v[e.at[kind]], t.touched); } }
    // 3. 課題の達成（1つの課題で1回だけ）
    for (const x of live) if (x.done && !state.done["a:" + x.a.id]) state.done["a:" + x.a.id] = [today, "assign", m.reward(x.a, X, g.missions)];
    // 4. デイリー・ウィークリー。一度決めたものは、その日・その週のあいだ変えない
    const have = e.view(e.fold(structuredClone(state), today), g, today, limit), shut = k => have.unlocks.some(u => u.gate === k && !u.open), use = window.MathTrainingApp?.CONFIG || {}, track = {};
    const on = Object.fromEntries(m.TRAINING.map(k => [k, use[k] === true && !shut(k)]));       // まだ開いていない機能は、ミッションに選ばない
    for (const [period, day] of [["daily", today], ["weekly", e.weekOf(today)]]) {
      const key = period[0] + ":" + day, picked = state.pick[key] ||= m.pick(period, who.uid, day, m.situation(rows, day, {units: A.materials().length ? 2 : 0, on}), g.missions);
      track[period] = m.track(period, picked, day, state, g.missions);
      for (const t of track[period]) if (t.done && !state.done[t.key]) state.done[t.key] = [today, "steady", t.xp];
    }
    const v = e.view(e.fold(SE().keep(state, analysis(state), today), today), g, today, limit);
    return {...base, ...v, track, state: v.state, level: v.level, xp: v.xp};
  }
  const write = (state, missions, limit) => { const c = compute(state, missions, limit); return c.state ? {state: c.state, xp: c.xp, level: c.level.level, missions: c.missions} : {missions: c.missions}; };

  async function refresh({save = false} = {}) {
    const me = who; if (!me?.ready) return;
    try {
      const k = me.store.known(), before = now; now = compute(structuredClone(k.state), k.missions, me.preview ? undefined : total => me.store.plan(k, total).xp);
      const sign = (xp, missions, state) => JSON.stringify([xp, missions, state?.days?.[now.today] || 0]), mark = sign(now.xp || k.xp, now.missions, now.state || k.state), dirty = mark !== sign(k.xp, k.missions, k.state), big = now.live.some(x => x.done && !k.missions[x.a.id]?.[4]) || (now.level && now.level.level > k.level);
      draw(); gates(); keepBank(); if (before?.level && now.level && now.level.level > before.level.level) { say("レベル " + now.level.level + " になりました！"); rise(me, before.level.level); }
      if (dirty && !me.preview && !me.refused && mark !== last && (save || big || Date.now() - me.savedAt > G().unlocks.sync.saveMinutes * 60000)) { last = mark; me.savedAt = Date.now(); await me.store.save(write).catch(e => { last = ""; if (e.code === "permission-denied") { me.refused = true; say("成長の記録を保存できません。端末の日付と時刻を確かめてください。学習の記録には影響ありません。"); } }); if (who === me) draw(); }
    } catch (e) { console.warn("growth", e?.message); }
  }
  /** レベルアップの演出。この画面を開いてから解いた分で上がった時だけ、1回出す（読み込みの途中で値がそろっただけの時は出さない）。問題を解いている間と、ほかの窓が開いている間は待つ */
  let up = null, upTimer = null;
  function rise(me, from) {
    if (me.preview || !(me.acted || app().ownHistory().some(h => M().ms(h.answeredAt || h.createdAt) >= me.since))) return;
    up = {from: up?.from ?? from}; clearTimeout(upTimer); upTimer = setTimeout(show, 400);
    function show() {
      if (who !== me || !now?.level || !up) return; const busy = document.hidden || document.querySelector("dialog[open]") || document.getElementById("student-view").classList.contains("hidden");
      if (busy) { upTimer = setTimeout(show, 1500); return; }
      const {from} = up, to = now.level.level; up = null; window.MathOrb.celebrate(from, to, {color: color(), opened: now.unlocks.filter(u => u.lv > from && u.lv <= to && u.state !== "planned" && !G().unlocks.crowns.some(c => c.lv === u.lv)).map(u => u.title)}).catch(e => console.warn("orb", e?.message));
    }
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(refresh, 300); };

  async function load(me) {
    await parts(); if (who !== me) return;
    me.store = window.MathGrowthStore.open({db: db(), uid: me.uid, classId: me.classId, stamp: () => firebase.firestore.FieldValue.serverTimestamp(), isCurrent: () => who === me, cap: G().experience.perDay, days: G().unlocks.sync.growthDays});
    if (me.preview) me.store.known = () => ({state: E().empty(), missions: {}, xp: 0, level: 1});
    else {
      const TS = firebase.firestore.Timestamp;
      const [, list] = await Promise.all([me.store.load(), CONFIG.mission ? window.MathGrowthStore.forStudent(db(), me.classId, me.uid, TS, {keepMs: me.fresh ? 0 : G().unlocks.sync.assignmentMinutes * 60000}) : []]); if (who !== me) return;
      me.assignments = list.map(a => ({...a, mode: M().modeOf(a.mode, G().missions)})).filter(a => M().ms(a.from) <= Date.now());
      // Detective・Builder・Lens の課題が出ている時だけ、その期間の自分の記録を読む
      const need = me.assignments.filter(a => M().TRAINING.includes(a.form)); if (need.length) {
        const from = Math.min(...need.map(a => M().ms(a.from))), s = await db().collection("mpTrainingAttempts").where("uid", "==", me.uid).where("createdAt", ">=", TS.fromMillis(from)).orderBy("createdAt").limit(200).get({source: "server"});
        me.training = s.docs.map(d => ({id: d.id, kind: d.data().kind, sent: M().ms(d.data().createdAt), rows: d.data().rows}));
      }
    }
    if (who !== me) return; me.ready = true; later();
    if (CONFIG.growth && !me.preview) star();
  }

  // ---- 画面 ----
  let note = "", noteTimer = null; const say = text => { note = text; clearTimeout(noteTimer); noteTimer = setTimeout(() => { note = ""; draw(); }, 8000); draw(); };
  const bar = (have, need, label) => { const b = make("div", {className: "mg-bar", role: "progressbar"}, make("i")); b.setAttribute("aria-valuenow", have); b.setAttribute("aria-valuemax", need); b.setAttribute("aria-label", label); b.firstChild.style.width = Math.min(100, need ? 100 * have / need : 100) + "%"; return b; };
  const button = (text, run, main) => make("button", {type: "button", className: main ? "primary-button compact" : "secondary-button compact", textContent: text, onclick: run});
  const pct = n => n === null || n === undefined || n < 0 ? "—" : n + "％";
  const until = a => { const d = new Date(M().ms(a.until) + 32400000).toISOString(); return Number(d.slice(5, 7)) + "/" + Number(d.slice(8, 10)) + " " + d.slice(11, 16) + " まで"; };
  async function start(x, retry) {
    if (who.preview) return say("お試し中は、課題を始められません。");
    if (M().TRAINING.includes(x.a.form)) { dialog?.close(); return window.MathTrainingApp?.open(x.a.form === "lens" ? "lens" : "practice"); }
    const rows = M().choose(x.a, x.p, app().questions(), {retry, levelOf: app().levelOf, seed: who.uid + x.p.n});
    if (!rows.length) return say("範囲の問題をまだ読み込めていません。少し待ってから、もう一度押してください。");
    if (await app().startSet(rows)) dialog?.close(); else say("問題を読み込めませんでした。通信を確かめてください。");
  }
  function assignment(x) {
    const {a, p, done, status} = x, open = status === "配信中", needs = make("ul", {className: "mg-needs"}, ...p.needs.map(n => make("li", {className: n.ok || done ? "is-done" : ""}, make("span", {textContent: (n.ok || done ? "✓ " : "") + n.label}), bar(n.have ?? 0, n.need, n.label), make("b", {textContent: (n.id === "count" ? Math.min(n.have, n.need) : n.have ?? "—") + " / " + n.need + n.unit}))));
    return make("article", {className: "mg-assignment" + (done ? " is-done" : "")},
      make("header", {}, make("span", {className: "e4-assign-status " + (done ? "is-done" : "is-pending"), textContent: done ? "✓ 完了済み" : open ? "● 未完了" : status}), make("span", {className: "mg-mode", textContent: a.mode}), make("strong", {textContent: a.title}), (open || done) && make("small", {textContent: done ? "達成しました" : until(a)})),
      a.note && make("p", {textContent: a.note}), needs,
      make("p", {className: "mg-figures", textContent: (p.left && !done ? "残り " + p.left + "問　" : "") + "初回正答率 " + pct(p.firstRate) + "　誤答克服率 " + pct(p.overcomeRate) + (p.wrongKeys.length ? "（未克服 " + p.wrongKeys.length + "問）" : "")}),
      open && make("div", {className: "mg-actions"}, button(done ? "もう一度解く" : p.solved ? "続きを解く" : "課題を始める", () => start(x, false), !done), p.wrongKeys.length > 0 && !M().TRAINING.includes(a.form) && button("間違えた問題を解き直す（" + p.wrongKeys.length + "問）", () => start(x, true), !p.left && !done)));
  }
  const quest = t => make("li", {className: t.done ? "is-done" : ""}, make("span", {textContent: (t.done ? "✓ " : "") + t.text}), make("b", {textContent: t.have + " / " + t.need}), make("small", {textContent: "+" + t.xp}));
  const color = () => { const c = now.state?.look?.color; return now.colors?.find(x => x.id === c && x.open)?.id || "blue"; };
  /** 成長オブジェクト（図形は growth/orb.js。AI Studio の21段階）。slot＝cockpit（ホーム）・small（成長の見出し）・hero（成長の詳細） */
  const orb = slot => { const f = window.MathOrb.figure(now.level.level); return window.MathOrb.make({level: now.level.level, color: color(), slot, label: "成長オブジェクト " + f.name + "（" + f.index + " / " + f.of + "）"}); };
  const progress = () => (now.level.max ? "最高レベルです" : "次のレベルまで あと " + now.level.left.toLocaleString()) + "　累計 " + now.xp.toLocaleString() + (now.waiting ? "（ほかに " + now.waiting.toLocaleString() + " は、次に開いた日に入ります）" : "");
  let folded = true;                                                                // 完了した課題は折りたたむ（開いたままかは、描き直しても覚えておく）
  const doneFold = list => { const d = make("details", {className: "e4-done-fold", open: !folded}, make("summary", {textContent: "✓ 完了済みの課題（" + list.length + "件）"}), ...list.map(assignment)); d.addEventListener("toggle", () => { folded = !d.open; }); return d; };
  function draw() {
    const host = document.querySelector("#student-view .student-overview"); if (!host || !who?.ready || !now) return;
    if (!panel?.isConnected) { panel = make("section", {className: "panel mg-panel"}); panel.setAttribute("aria-label", "課題と成長"); host.after(panel); }
    const live = now.live.filter(x => x.status === "配信中"), todo = live.filter(x => !x.done).slice(0, 3), finished = live.filter(x => x.done).slice(0, 5), kids = [];
    if (CONFIG.mission || who.preview) kids.push(make("div", {className: "mg-block"}, make("div", {className: "mini-head"}, make("h3", {textContent: "先生からの課題"}), make("small", {textContent: live.length ? "未完了 " + live.filter(x => !x.done).length + "件" : "配信中の課題はありません"})), ...todo.map(assignment), !todo.length && make("div", {className: "e4-empty"}, make("p", {textContent: finished.length ? "✓ 配信中の課題は、すべて完了しました。" : "いま、未完了の課題はありません。"})), finished.length > 0 && doneFold(finished), now.live.length > todo.length + finished.length && button("すべての課題を見る", () => open("tasks")), CONFIG.mission && !who.preview && button("新しい課題を確かめる", () => { who.fresh = true; who.ready = false; load(who).then(() => say("課題を読み直しました。"), () => { who.ready = true; say("読み込めませんでした。"); }); })));
    if (now.level) {
      const t = now.state.look?.title && now.got[now.state.look.title] !== undefined ? G().achievements.items.find(a => a.id === now.state.look.title)?.title : "";
      kids.push(make("div", {className: "mg-block mg-growth"}, make("div", {className: "mg-head"}, orb("small"), make("div", {}, make("h3", {}, "レベル " + now.level.level + "　" + now.evolution.stage.id + " ", window.MathCrown.badge(now.level.level)), t && make("small", {textContent: "称号：" + t}), bar(now.level.have, now.level.need, "次のレベルまで"), make("small", {textContent: progress()})), make("div", {className: "mg-actions"}, button("成長を見る", () => open("growth"), true), button("できること", () => open("unlocks")))),
        make("div", {className: "mg-quests"}, make("section", {}, make("h4", {textContent: "今日のミッション"}), make("ul", {}, ...now.track.daily.map(quest))), make("section", {}, make("h4", {textContent: "今週のミッション"}), make("ul", {}, ...now.track.weekly.map(quest))))));
    } else if (now.stopped) kids.push(make("p", {className: "auth-note", textContent: "経験値・レベルの表示は、いま止まっています。学習と課題は、いつもどおり使えます。"}));
    kids.push(make("p", {className: "mg-note", role: "status", textContent: note})); panel.replaceChildren(...kids); if (dialog) { if (tab === "more" && sheet) dialog.querySelector(".mg-note").textContent = note; else body(); }
  }
  function open(which) {
    tab = which; sheet = null; if (dialog) return body();
    dialog = make("dialog", {className: "editor-dialog mg-dialog mg-student"}); dialog.setAttribute("aria-label", "成長の記録"); dialog.addEventListener("close", () => { dialog.remove(); dialog = null; }, {once: true}); document.body.append(dialog); body(); dialog.showModal();
  }
  const TABS = [["growth", "成長"], ["tasks", "課題"], ["titles", "称号・コレクション"], ["unlocks", "できること"]];
  function body() {
    const tabs = TABS.filter(([id]) => id === "tasks" ? CONFIG.mission || who.preview : now.level), pages = {growth: pageGrowth, tasks: () => [now.live.length ? "" : make("p", {textContent: "課題はありません。"}), ...now.live.map(assignment)], titles: pageTitles, unlocks: pageUnlocks, more: () => [button("← できること", () => { tab = "unlocks"; sheet = null; body(); }), make("h3", {textContent: G().unlocks.items.find(u => u.id === more)?.title || "みんなの作品"}), sheet]};
    if (tab !== "more" && !tabs.some(t => t[0] === tab)) tab = tabs[0]?.[0]; if (!tab) return dialog.close();
    const nav = make("div", {className: "mg-tabs"}, ...tabs.map(([id, label]) => { const b = make("button", {type: "button", textContent: label, onclick: () => { tab = id; sheet = null; body(); }}); b.setAttribute("aria-pressed", id === tab); return b; }));
    dialog.replaceChildren(make("header", {className: "dialog-heading"}, make("h2", {textContent: "課題と成長"}), button("閉じる", () => dialog.close())), nav, make("p", {className: "mg-note", role: "status", textContent: note}), make("div", {className: "mg-page"}, ...pages[tab]().filter(Boolean)));
  }
  const item = id => now?.unlocks?.find(u => u.id === id), allowed = id => who.preview || item(id)?.open, need = u => "Lv." + u.lv + " で解放されます（あと" + u.left + "レベル）", locked = id => make("p", {className: "mg-locked", textContent: "🔒 " + item(id).title + "：" + need(item(id))});
  /** その機能がまだ閉じているか（閉じている時は、その理由の文）。成長機能が切・停止中・お試し中・読み込み前と、先生の課題が出ている間は、必ず開いている */
  function closed(gate) {
    if (!CONFIG.growth || !who?.ready || who.preview) return ""; const u = now?.unlocks?.find(u => u.gate === gate); if (!u || u.open) return "";
    return now.live.some(x => x.a.form === gate && x.status === "配信中") ? "" : need(u);
  }
  /** トップの入口に、まだ閉じていることを示す。閉じている間も、何ができるかは見える */
  function gates() {
    const all = [["weak", ["weak"]], ["detective", ["detective", "builder"].filter(k => window.MathTrainingApp?.CONFIG[k])], ["lens", ["lens"]]];
    for (const [mode, ids] of all) { const c = document.querySelector('#student-view [data-mode="' + mode + '"]'); if (!c || !ids.length) continue; const why = ids.map(closed), shut = why.every(Boolean); c.classList.toggle("mg-shut", shut); let tag = c.querySelector(".mg-shut-note"); if (!shut) { tag?.remove(); continue; } if (!tag) c.append(tag = make("p", {className: "mg-shut-note"})); tag.textContent = "🔒 " + why[0]; }
  }
  document.addEventListener("click", ev => { const c = ev.target.closest?.("#student-view .mg-shut"); if (!c) return; ev.preventDefault(); ev.stopPropagation(); say(c.querySelector(".mg-shut-note").textContent); }, true);

  // ---- 開いた時だけ読み込む画面（growth-more.js） ----
  const moreStore = async () => { await Promise.all(MORE.map(asset)); return who.more ||= window.MathMoreStore.open(db(), who.uid, who.classId); };
  async function go(id) {
    const me = who; try { await moreStore(); } catch { return say("読み込めませんでした。通信を確かめてください。"); } if (who !== me || !dialog) return;
    more = id; tab = "more"; sheet = window.MathGrowthMore.page(id, {app, who: me, now, store: me.more, say, orb: () => orb("hero"), go, close: () => dialog?.close(), analysis: () => analysis(now.state), redraw: () => go(id), save: change, made}); body();
  }
  /** 台帳を変えて保存する（称号・認定・特別ミッション・作品の公開） */
  async function change(f, strict = false) { const me = who; if (me.preview) return say("お試し中は保存しません。"); await me.store.save((s, m, limit) => { f(s); return write(s, m, limit); }).catch(e => { say("保存できませんでした。もう一度ためしてください。"); if (strict) throw e; }); if (who === me) await refresh(); }
  /** 先生が公開した自分の作品に、1つにつき1回だけ経験値を付ける（使われた回数では増えない。1か月の上限あり） */
  function made(works) {
    const X = G().experience.creator, fresh = works.filter(w => w.publishedAt && now.state && !now.state.done["c:" + w.id]); if (!fresh.length || who.preview) return;
    change(s => { const month = E().dateOf(now.today).slice(0, 7); let sum = Object.entries(s.done).filter(([k, v]) => k[0] === "c" && E().dateOf(v[0]).startsWith(month)).reduce((n, [, v]) => n + v[2], 0); for (const w of fresh) if (!s.done["c:" + w.id]) { const xp = Math.min(w.kind === "drill" ? X.drill : X.joint, Math.max(0, X.perMonth - sum)); sum += xp; s.done["c:" + w.id] = [now.today, "inquiry", xp]; } });
  }
  // 解いた問題の「☆ 保存」（MY BANK）。押すたびには書かず、演習を終えた時にまとめて1回で書く
  let saved = new Map(), starButton = null;
  function star() {
    const host = document.querySelector("#practice-view .practice-header"); if (!host || starButton?.isConnected) return;
    starButton = button("☆ 保存", () => { const id = app().currentQuestion?.(); if (!id) return; saved.set(id, !saved.get(id)); mark(); }); host.append(starButton);
    const mark = () => { const id = app().currentQuestion?.(); starButton.hidden = !who || !item("bank")?.open; starButton.textContent = saved.get(id) ? "★ 保存ずみ" : "☆ 保存"; }; new MutationObserver(mark).observe(document.querySelector("#practice-progress"), {childList: true, characterData: true, subtree: true}); mark();
  }
  async function keepBank() {
    const add = [...saved].filter(x => x[1]).map(x => x[0]); if (!add.length || !document.querySelector("#practice-view")?.classList.contains("hidden")) return; saved = new Map();
    try { const s = await moreStore(); await s.change(b => { for (const id of add) if (Object.keys(b.bank).length < 200) b.bank[id] = now.today; }); say("MY BANK に " + add.length + "問 保存しました。"); } catch { for (const id of add) saved.set(id, true); say("MY BANK に保存できませんでした。次の演習の後に、もう一度保存します。"); }
  }
  function pageGrowth() {
    const e = now.evolution, g = G(), i = g.evolution.stages.findIndex(s => s.id === e.stage.id), most = Math.max(1, ...E().AXES.map(a => now.totals[a]));
    return [make("div", {className: "mg-hero"}, orb("hero"), make("div", {}, make("h3", {textContent: e.stage.id + (e.branch ? "　" + e.branch + "（" + g.evolution.branches[e.branch].label + "）" : "")}), make("p", {textContent: e.stage.text}), make("p", {textContent: "レベル " + now.level.level + "　" + progress()}), bar(now.level.have, now.level.need, "次のレベルまで"))),
      make("ol", {className: "mg-stages"}, ...g.evolution.stages.map((s, n) => make("li", {className: n < i ? "is-done" : n === i ? "is-now" : ""}, make("b", {textContent: s.id}), make("small", {textContent: "Lv" + s.level + "〜"})))),
      e.next && make("p", {textContent: "次の進化「" + e.next.id + "」まで：" + (e.next.levelLeft ? "あと " + e.next.levelLeft + "レベル" : "レベルは達成") + (e.next.abilitiesLeft ? "・得意な力をあと " + e.next.abilitiesLeft + "つ（どれでもよい。レベル " + e.next.anyway + " なら、力がなくても進化）" : "")}),
      e.branch && make("section", {}, make("h4", {textContent: "身についた力"}), ...Object.entries(g.evolution.branches).map(([id, b]) => make("div", {className: "mg-row"}, make("span", {textContent: (e.abilities.have.includes(id) ? "✓ " : "") + b.label}), bar(Math.round(e.abilities.score[id]), b.ability, b.label), make("small", {textContent: Math.round(e.abilities.score[id]).toLocaleString() + " / " + b.ability.toLocaleString()})))),
      make("h4", {textContent: "進化の記録"}), make("ul", {className: "mg-log"}, ...now.state.evo.slice().reverse().map(([id, d]) => make("li", {textContent: E().dateOf(d) + "　" + (id[0] === "+" ? "分岐：" + g.evolution.branches[id.slice(1)]?.label : id + " に進化")}))),
      make("p", {className: "auth-note", textContent: "経験値は、学習をはげますための目安です。成績や順位には使いません。休んでも減りません。"})];
  }
  const look = x => { const at = Date.now(); return change(s => { s.look = {...s.look, ...x, at}; }); };
  function pageTitles() {
    const g = G(), mine = now.state.look?.title || "";
    return [allowed("bronze") ? null : locked("bronze"), ...Object.entries(g.achievements.series).map(([id, name]) => { const rows = now.achievements.filter(a => a.series === id), n = rows.filter(a => a.day !== null).length; return make("section", {className: "mg-series"}, make("h4", {textContent: name + "　" + n + " / " + rows.length + (n === rows.length ? "　コンプリート" : "")}), make("ul", {className: "mg-badges"}, ...rows.map(a => make("li", {className: a.day !== null ? "is-done" : ""}, make("b", {textContent: a.day !== null ? "🏅 " + a.title : a.title}), make("small", {textContent: a.day !== null ? E().dateOf(a.day) : a.have.toLocaleString() + " / " + a.at.toLocaleString()}), a.day !== null && allowed("bronze") && button(mine === a.id ? "使用中" : "名のる", () => look({title: mine === a.id ? "" : a.id}))))));  })];
  }
  const OPENS = {core: "library", radar: "radar", bank: "bank", tree: "tree", custom: "custom", creator: "creator", compare: "compare", lab: "lab", special: "special", joint: "joint", detail: "detail", portfolio: "portfolio", master: "master", collection: "collection", archive: "archive"};
  function pageUnlocks() {
    const nextOne = now.unlocks.find(u => !u.open);
    return [nextOne && make("p", {className: "mg-locked", textContent: "次に開くのは「" + nextOne.title + "」。あと" + nextOne.left + "レベル"}), make("ul", {className: "mg-unlocks"}, ...now.unlocks.map(u => { const ok = u.open || who.preview, crown = G().unlocks.crowns.find(c => c.lv === u.lv); return make("li", {className: u.open ? "is-done" : ""}, make("b", {}, (u.open ? "" : "🔒 ") + u.title + " ", crown && window.MathCrown.badge(crown.lv)), make("small", {textContent: u.text}), make("small", {className: "mg-when", textContent: u.state === "planned" ? "準備中（Lv." + u.lv + " で解放の予定）" : u.open ? "Lv." + u.lv + "　使えます" + (u.state === "part" ? "（" + u.note + "）" : "") : need(u)}), ok && u.state !== "planned" && OPENS[u.id] && button(u.id === "core" ? "みんなの作品を見る" : "開く", () => go(OPENS[u.id]))); })),
      make("h4", {textContent: "成長オブジェクトの色"}), make("div", {className: "mg-actions"}, ...now.colors.map(c => { const b = button(c.label + (c.open ? "" : "（Lv" + c.level + "）"), () => look({color: c.id})); b.disabled = !c.open; b.setAttribute("aria-pressed", color() === c.id); return b; })),
      make("p", {className: "auth-note", textContent: "授業・先生の課題・基本の演習・解き直し・間隔反復・5min Review・Weekly・テストは、レベルに関係なく、いつでも全部使えます。先生が配信した教材も、レベルに関係なく使えます。"})];
  }

  // ---- つなぎ ----
  const leave = () => { clearTimeout(timer); clearTimeout(upTimer); up = null; window.MathOrb?.stop(); starButton?.remove(); starButton = null; saved = new Map(); for (const c of document.querySelectorAll(".mg-shut")) { c.classList.remove("mg-shut"); c.querySelector(".mg-shut-note")?.remove(); } sheet = null; who = null; now = null; last = ""; dialog?.close(); panel?.remove(); panel = null; };
  window.addEventListener("mathpractice-authenticated", ev => {
    const d = ev.detail; leave(); teacher?.remove(); teacher = null;
    if (d?.viewRole === "teacher" || d?.viewRole === "admin") return staff(d);
    const preview = !!d?.preview; if (d?.viewRole !== "student" || !(CONFIG.growth || CONFIG.mission || preview)) return;
    who = {uid: d.user.uid, classId: d.profile.classId || "", preview, assignments: [], training: [], bodies: {}, savedAt: 0, since: Date.now(), acted: false, ready: false}; const me = who; load(me).catch(e => { console.warn("growth", e?.message); });
  });
  window.addEventListener("mathpractice-access-revoked", () => { leave(); teacher?.remove(); teacher = null; });
  window.addEventListener("mathpractice-gate", () => { if (who?.ready) later(); });
  window.addEventListener("mathpractice-training-saved", ev => {                      // 教材の練習を閉じた時。すでに端末にあるまとめだけを使う
    if (!who || who.preview) return; who.acted = true; for (const [kind, x] of Object.entries(ev.detail || {})) { who.bodies[kind] = x.body; for (const b of x.sent) if (!who.training.some(t => t.id === b.id)) who.training.push({id: b.id, kind, sent: Date.now(), rows: b.rows}); } refresh({save: true});
  });
  document.addEventListener("visibilitychange", () => { if (document.hidden && who?.ready) refresh({save: true}); });
  const before = window.mathPracticeBeforeLogout;
  window.mathPracticeBeforeLogout = async (...a) => { if (who?.ready) await Promise.race([refresh({save: true}), new Promise(ok => setTimeout(ok, 4000))]); const ok = await before?.(...a); if (ok !== false) { leave(); window.MathGrowthStore?.clear(); window.MathMoreStore?.clear(); window.MathPracticeFeed?.clear({personal: true}); } return ok ?? true; };
  // 教員：「課題（ミッション）」のカード。切のうちは管理者にだけ見せる（確認用）
  let teacher = null;
  function staff(d) {
    const host = document.querySelector("#teacher-home-view .teacher-dispatch-actions"); if (!host || !(CONFIG.mission || d.profile.role === "admin")) return;
    const b = button("課題を作る・進み具合", async () => { b.disabled = true; try { await parts(); await asset("mission-teacher.js"); window.MathMissionTeacher.open(d, CONFIG); } catch { alert("読み込めませんでした。通信を確かめてください。"); } finally { b.disabled = false; } }, true);
    const c = CONFIG.growth || d.profile.role === "admin" ? button("生徒の作品・資格", async () => { c.disabled = true; try { await parts(); await Promise.all(["creator-engine.js", "more-store.js", "creator-teacher.js"].map(asset)); window.MathCreatorTeacher.open(d); } catch { alert("読み込めませんでした。通信を確かめてください。"); } finally { c.disabled = false; } }) : "";
    teacher = make("article", {className: "material-card action-card"}, make("div", {className: "action-title"}, make("span", {className: "action-symbol", textContent: "◎"}), make("h3", {textContent: "課題（ミッション）" + (CONFIG.mission ? "" : "　準備中")})), make("p", {textContent: "範囲と条件を決めて、クラスや生徒に配信"}), b, c); teacher.dataset.action = "mission"; host.append(teacher);
  }
  /** 教員の端末：月を閉じる時に読んだ学習記録そのものから、その月の経験値を計算して残す（mpGrowthProof）。生徒の端末の値は使わない */
  let kept = null;
  async function prove(db, classId, by, month, rows) {
    if (!CONFIG.growth) return; await parts(); const from = E().dayOf(month + "-01"), old = kept?.classId === classId && E().dateOf(from - 1).slice(0, 7) === kept.month ? kept.rows : [], people = new Map(), b = db.batch();
    for (const h of old) if (h.uid) (people.get(h.uid) || people.set(h.uid, {old: [], now: []}).get(h.uid)).old.push(h); for (const h of rows) if (h.uid) (people.get(h.uid) || people.set(h.uid, {old: [], now: []}).get(h.uid)).now.push(h);
    for (const [uid, x] of people) if (x.now.length) b.set(db.collection("mpGrowthProof").doc(uid), {uid, classId, key: classId + "_" + month, by, at: firebase.firestore.FieldValue.serverTimestamp(), months: {[classId + "_" + month]: SE().proofOf(E().daily([...x.old, ...x.now], G().experience, {level: app().levelOf, from}), G())}}, {merge: true});
    kept = {classId, month, rows}; await b.commit().catch(e => { if (e.code !== "permission-denied") throw e; console.warn("growth proof", month, e.code); });   // すでに残した月は変えられない。集計は続ける
  }
  window.MathPracticeGrowthApp = {CONFIG, prove, closed, crown: () => now?.level && !who?.preview ? window.MathCrown.badge(now.level.level) : null, render: () => { if (who?.ready) later(); }, refresh, open, orb: slot => now?.level ? orb(slot) : null, say: text => who?.ready && say(text), view: () => now, store: () => who?.store};
})();
