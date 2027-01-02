/* 統合ホームの中身を決める計算だけの部品（通信・画面なし。Node でも動く）。
   build(集めた値) → 画面に渡す1つのデータ。画面（shell-view.js）は、このデータと act(id) だけを使う。形は releases/math-shell/kit/CONTRACT.md */
(function (root) {
  "use strict";
  const SCREENS = [["home", "ホーム"], ["learn", "学ぶ"], ["tasks", "課題"], ["growth", "成長"], ["record", "記録"]];
  const KIND = {assign: "先生からの課題", review: "5min Review", weekly: "Weekly", daily: "5分演習", exam: "定期テスト対策", weak: "解き直し", free: "フリー演習"};
  const ORDER = ["assign", "review", "weekly", "daily", "exam", "weak", "free"];
  const ms = x => x?.toMillis ? x.toMillis() : Number(x) || 0;
  const shift = (day, n) => { const t = new Date(day + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  function stats(rows, today, past) {
    const monday = shift(today, -((new Date(today + "T00:00:00Z").getUTCDay() + 6) % 7)), week = rows.filter(h => h.date >= shift(today, -6) && h.date <= today), days = new Set(rows.map(h => h.date));
    let at = days.has(today) ? today : shift(today, -1), streak = 0; while (days.has(at)) { streak++; at = shift(at, -1); }
    return {today: rows.filter(h => h.date === today).length, week: rows.filter(h => h.date >= monday && h.date <= today).length, total: rows.length + (past?.n || 0), rate: week.length ? Math.round(100 * week.filter(h => h.correct).length / week.length) : null, streak};
  }
  /** 最後に間違えたままの問題の数（教材にある問題だけ） */
  function unsolved(rows, known) { const last = new Map(); for (const h of [...rows].sort((a, b) => ms(a.answeredAt) - ms(b.answeredAt))) last.set(h.questionId, h.correct); return [...last].filter(([id, ok]) => ok === false && (!known || known.has(id))).length; }
  function growth(v) {
    if (!v) return null; if (v.stopped) return {stopped: true}; if (!v.level) return null;
    const quest = t => ({text: t.text, have: t.have, need: t.need, xp: t.xp, done: !!t.done});
    return {stopped: false, level: v.level.level, have: v.level.have, need: v.level.need, left: v.level.left, max: !!v.level.max, xp: v.xp, stage: v.evolution.stage.id, branch: v.evolution.branch || "", daily: v.track.daily.map(quest), weekly: v.track.weekly.map(quest)};
  }
  /** x: {today, number, rows, past, tasks[{id,kind,title,detail,cta,done}], cards[{id,title,text,tag,closed,soon,idle}], view, weak, preview, loading} */
  function build(x) {
    const live = (x.view?.live || []).filter(a => a.status === "配信中").sort((a, b) => ms(a.a.until) - ms(b.a.until));
    const all = [...live.map(a => ({id: "assign:" + a.a.id, kind: "assign", title: a.a.title, detail: a.done ? "達成しました" : a.p.left ? "残り " + a.p.left + "問" : "条件をたしかめましょう", until: ms(a.a.until), cta: a.done ? "見る" : a.p.n ? "続ける" : "始める", done: !!a.done})), ...(x.tasks || [])].map(t => ({until: 0, ...t, label: KIND[t.kind] || ""}));
    const open = all.filter(t => !t.done).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.until - b.until), card = id => (x.cards || []).find(c => c.id === id && !c.closed && !c.soon && !c.idle);
    // 出された物がなくなったら、解き直し→フリー演習をすすめる。いつも1つは押せるものがある
    if (x.weak > 0 && card("weak")) open.push({id: "card:weak", kind: "weak", label: KIND.weak, title: "間違えた問題を直す", detail: "まだ直していない問題 " + x.weak + "問", until: 0, cta: "解き直す", done: false});
    if (!open.length) open.push({id: "go:learn", kind: "free", label: KIND.free, title: "好きな単元を選んで解く", detail: "先生からの新しい課題はありません", until: 0, cta: "教材を選ぶ", done: false});
    const g = growth(x.view);
    return {v: 1, date: x.today, number: x.number || null, preview: !!x.preview, loading: !!x.loading, stats: stats(x.rows || [], x.today, x.past), next: open.slice(0, 5), more: Math.max(0, open.length - 5), finished: all.filter(t => t.done).slice(0, 5), weak: x.weak || 0, growth: g,
      features: (x.cards || []).map(c => ({id: "card:" + c.id, title: c.title, text: c.text, tag: c.tag, state: c.soon ? "soon" : c.closed ? "locked" : c.idle ? "idle" : "open", reason: c.closed || ""})),
      screens: SCREENS.filter(([id]) => id !== "growth" || g).map(([id, title]) => ({id, title, count: id === "tasks" ? all.filter(t => !t.done).length : 0}))};
  }
  const STAFF = [["home", "ホーム"], ["deliver", "配信"], ["students", "生徒"]];
  /** 教員のホーム。x: {date, cards[{id, group, title, text, buttons[{id, title, off}]}]} */
  const staff = x => ({v: 1, date: x.date, actions: x.cards.filter(c => c.buttons.length), screens: STAFF.map(([id, title]) => ({id, title, count: 0}))});
  const api = {build, staff, stats, unsolved, SCREENS, KIND}; root.MathShellModel = api; if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
