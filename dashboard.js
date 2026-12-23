// Screen layout for the teacher home, the administrator home and the student home.
// Reads nothing from Firestore by itself: it arranges panels that other modules fill and draws the
// student's own figures from the history already on the device.
(function () {
  const $ = id => document.getElementById(id);
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(child => child !== null && child !== undefined && child !== false));
    return node;
  };
  const shiftDay = (d, n) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const jstToday = () => new Date().toLocaleDateString("sv-SE", {timeZone:"Asia/Tokyo"});

  // ---- Teacher home: one work area below the action cards ------------------------------------------
  const TITLES = {review:"5min Review（教材作成・承認・配信・結果）", delivery:"範囲指定の配信（授業前5分チャレンジ・単元確認テスト）", analysis:"学習状況・分析", roster:"生徒管理（名簿・承認）"};
  let openName = "", analysisDays = 7;
  function open(name) {
    const work = $("teacher-work");
    if (!work || !TITLES[name]) return;
    openName = name;
    work.hidden = false;
    $("teacher-work-title").textContent = TITLES[name] + (name === "delivery" || name === "review" ? "" : "　" + (window.MathPracticeStaff?.className?.() || ""));
    work.querySelectorAll("[data-work]").forEach(part => { part.hidden = part.dataset.work !== name; });
    document.querySelectorAll("#teacher-home-view .action-card").forEach(card => card.classList.toggle("is-open", card.dataset.action === name));
    if (name === "analysis") refreshAnalysis();
    work.scrollIntoView({block:"start", behavior:matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
  }
  function close() {
    const work = $("teacher-work");
    if (work) work.hidden = true;
    openName = "";
    document.querySelectorAll("#teacher-home-view .action-card").forEach(card => card.classList.remove("is-open"));
  }
  function refreshAnalysis() {
    if (openName === "roster" || openName === "analysis") $("teacher-work-title").textContent = TITLES[openName] + "　" + (window.MathPracticeStaff?.className?.() || "");
    if (openName !== "analysis") return;
    window.MathPracticeStaff?.renderAnalysis($("teacher-analysis-host"), analysisDays);
  }
  $("teacher-work-close")?.addEventListener("click", close);
  $("teacher-accounts")?.addEventListener("click", () => open("roster"));
  $("teacher-analysis")?.addEventListener("click", () => open("analysis"));
  $("teacher-analysis-host")?.addEventListener("change", event => {
    if (event.target.matches("select[aria-label='期間']")) analysisDays = Number(event.target.value) || 7;
  });
  const dateLine = $("dash-date");
  if (dateLine) dateLine.textContent = new Date().toLocaleDateString("ja-JP", {timeZone:"Asia/Tokyo", year:"numeric", month:"long", day:"numeric", weekday:"short"});
  window.addEventListener("mathpractice-authenticated", () => {close(); $("student-tasks")?.replaceChildren();});
  window.addEventListener("mathpractice-access-revoked", () => $("student-tasks")?.replaceChildren());

  // ---- Administrator home tiles ------------------------------------------------------------------
  document.querySelectorAll("[data-go]").forEach(tile => tile.addEventListener("click", () => {
    document.querySelector('.tab-button[data-tab="' + tile.dataset.go + '"]')?.click();
  }));

  // ---- Student home ------------------------------------------------------------------------------
  function setCount(id, value, unit) {
    const node = $(id);
    if (!node) return;
    node.replaceChildren(String(value), el("span", {textContent:unit}));
  }
  function renderStudentHome() {
    const app = window.MathPracticeApp;
    if (!app) return;
    const today = app.today ? app.today() : jstToday();
    const own = app.ownHistory();
    const monday = shiftDay(today, -((new Date(today + "T00:00:00Z").getUTCDay() + 6) % 7));
    setCount("week-count", own.filter(h => h.date >= monday && h.date <= today).length, "問");
    const recent = own.filter(h => h.date >= shiftDay(today, -6) && h.date <= today);
    const past = app.pastTotals?.() || {n:0, c:0};
    const base = recent.length >= 5 ? recent : own, use = base === recent ? {n:0, c:0} : past, n = base.length + use.n;
    const rate = $("accuracy-rate");
    if (rate) rate.textContent = n ? Math.round((base.filter(h => h.correct).length + use.c) / n * 100) + "%" : "—";
    const rateNote = $("accuracy-note");
    if (rateNote) rateNote.textContent = !n ? "まだ記録がありません" : base === recent ? "直近7日" : "これまで全体";
    // 14-day chart
    const trend = $("student-trend");
    if (trend) {
      const days = []; for (let i = 13; i >= 0; i--) days.push(shiftDay(today, -i));
      const counts = days.map(d => { const rows = own.filter(h => h.date === d); return {d, n:rows.length, ok:rows.filter(h => h.correct).length}; });
      const max = Math.max(1, ...counts.map(c => c.n));
      trend.replaceChildren(...counts.map(c => el("div", {className:"trend-col" + (c.d === today ? " is-today" : ""), title:c.d + "：" + c.n + "問"},
        el("span", {className:"trend-value", textContent:c.n ? String(c.n) : ""}),
        el("span", {className:"trend-bar", style:"height:" + Math.round(c.n / max * 100) + "%"}),
        el("small", {textContent:c.d === today ? "今日" : String(Number(c.d.slice(8)))}))));
      const note = $("student-trend-note");
      if (note) note.textContent = "14日で " + counts.reduce((n, c) => n + c.n, 0) + "問";
    }
    renderTasks();
    // Cards that cannot be used yet are not shown in a row of "準備中" buttons.
    document.querySelectorAll("#student-view .student-mode").forEach(card => {
      const button = card.querySelector("button");
      if(card.dataset.mode==="exam"||card.dataset.mode==="detective")return;
      card.hidden = Boolean(button && button.disabled && /準備中/.test(button.textContent));
    });
    const extra = document.querySelector("#student-view .student-extra");
    if (extra) extra.hidden = ![...extra.querySelectorAll(".student-mode")].some(card => !card.hidden);
  }
  function renderTasks() {
    const host = $("student-tasks"), app = window.MathPracticeApp;
    if (!host || !app) return;
    const items = [];
    for (const task of app.dailyOptions()) {
      const row = el("button", {type:"button", className:"task task-action" + (task.done ? " is-done" : ""), disabled:task.done},
        el("span", {className:"task-kind", textContent:"5分演習"}),
        el("strong", {textContent:task.title}),
        el("small", {textContent:task.done ? "今日は完了" : task.count + "問・5分"}),
        el("span", {className:"task-cta", textContent:task.done ? "完了" : "取り組む →"}));
      row.onclick = () => app.openDaily(task.id);
      items.push(row);
    }
    let weekly = window.MathPracticeWeeklyStatus?.get();
    if (!weekly) {window.MathPracticeWeeklyStatus?.refresh();weekly=window.MathPracticeWeeklyStatus?.get();}
    // One entry per running challenge of the class (several can run at once).
    for (const w of weekly?.list || []) {
      const detail = w.state === "受験済み" ? w.score + "/" + w.n + "問正解"
        : w.state === "未受験" ? w.n + "問・" + w.min + "分・" + (w.attempts === "once" ? "期間中1回" : "今日1回")
        : w.state === "受験中" ? "この端末で再開できます" : "";
      const row = el("button", {type:"button", className:"task task-action" + (w.state === "受験済み" ? " is-done" : "")},
        el("span", {className:"task-kind weekly", textContent:"Weekly Challenge"}),
        el("strong", {textContent:(w.title || "Weekly Challenge") + "　" + w.state}),
        el("small", {textContent:detail}), el("span", {className:"task-cta", textContent:w.state==="受験済み"?"結果を見る →":w.state==="受験中"?"再開する →":"参加する →"}));
      row.onclick = () => window.MathPracticeWeeklyStatus?.open(w.id);
      items.push(row);
    }
    const review = host.querySelector(".rv-task");
    if (review) items.unshift(review);
    const emptyText = !weekly || weekly.state==="確認中" ? "配信状況を確認中…" : ["未確認","準備中"].includes(weekly.state) ? "Weeklyの配信状況を確認できません。チャレンジ一覧をご確認ください。" : "現在配信中の課題はありません。";
    host.replaceChildren(...(items.length ? items : [el("p", {className:"auth-note", textContent:emptyText})]));
    // The Weekly card on the menu shows the same state.
    const card = [...document.querySelectorAll("#student-view .student-mode")].find(c => c.querySelector("h3")?.textContent === "ウィークリーチャレンジ");
    const tag = card?.querySelector(".material-tag");
    if (tag) tag.textContent = weekly?.state || "配信確認中";
  }
  window.addEventListener("mathpractice-weekly-status", renderTasks);
  $("student-tasks-refresh")?.addEventListener("click", async event => {
    const button=event.currentTarget; button.disabled=true;button.textContent="確認中…";
    try {await Promise.allSettled([window.MathPracticeWeeklyStatus?.refresh(true),window.MathPracticeReviewStudio?.refreshStudentTasks?.()]);}
    finally {button.disabled=false;button.textContent="更新";renderTasks();}
  });

  window.MathPracticeDashboard = {open, close, refreshAnalysis, renderStudentHome, refreshTasks:renderTasks};
})();
