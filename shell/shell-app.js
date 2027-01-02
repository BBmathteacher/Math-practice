/* 統合ホームの入口（スイッチ shell）。今ある画面・部品をそのまま使い、「ホーム・学ぶ・課題・成長・記録」の5つに並べ直す。
   通信は1回もしない：すでに画面にあるもの（配信の一覧・演習メニュー・成長の計算結果）を集めて、shell-model.js に渡すだけ。
   切なら何もしない。ここで失敗しても、並べ直しをやめて元の1枚の画面に戻る。 */
(function () {
  "use strict";
  const F = window.MathPracticeFeatures || {}, $ = id => document.getElementById(id), view = $("student-view"); if (!view) return;
  const FILES = ["shell-core.css", "shell.css", "student.css", "shell-model.js", "shell-view.js", "shell-hub.js"]; let ready = null, who = null, screen = "home", host = null, bar = null, tasks = null, growth = null, timer = 0, watch = null, known = null, acts = new Map();
  const asset = name => new Promise((ok, no) => { const css = name.endsWith(".css"), src = "shell/" + name + "?v=3", n = Object.assign(document.createElement(css ? "link" : "script"), css ? {rel: "stylesheet", href: src} : {src, async: false}); n.onload = ok; n.onerror = () => { n.remove(); no(Error(name)); }; document.head.append(n); });
  const parts = () => ready ||= FILES.reduce((p, f) => p.then(() => asset(f)), Promise.resolve()).catch(e => { ready = null; throw e; });
  const text = n => n?.textContent.trim() || "";
  function collect() {
    const app = window.MathPracticeApp, rows = app.ownHistory(), g = window.MathPracticeGrowthApp; acts = new Map();
    // 配信中の課題（dashboard.js・review-studio.js が作る行）。押した時は、その行のボタンをそのまま押す
    const tasks = [...view.querySelectorAll("#student-tasks .task-action")].map((b, i) => {
      const kind = b.classList.contains("rv-task") ? "review" : b.querySelector(".weekly") ? "weekly" : "daily", id = "task:" + i; acts.set(id, () => b.click());
      return {id, kind, title: text(b.querySelector("strong")), detail: text(b.querySelector("small")), cta: text(b.querySelector(".task-cta")).replace(/\s*→$/, ""), done: b.classList.contains("is-done")};
    });
    const cards = [...view.querySelectorAll(".student-modes .student-mode")].filter(c => !c.hidden).map((c, i) => {
      const id = c.dataset.mode || (c.id === "student-review-card" ? "review" : "card" + i), b = c.querySelector(".primary-button, .secondary-button"), label = c.querySelector(".student-display-label") || c.querySelector("h3"), shut = c.classList.contains("mg-shut") ? text(c.querySelector(".mg-shut-note")).replace(/^🔒\s*/, "") : "";
      acts.set("card:" + id, () => { go("learn"); b.click(); }); return {id, title: text(label), text: text(c.querySelector("p:not(.mg-shut-note)")), tag: text(c.querySelector(".material-tag")), closed: shut, soon: !shut && b.disabled && /準備中|開発予定/.test(text(c.querySelector(".material-tag"))), idle: !shut && b.disabled};
    });
    const exam = view.querySelector(".student-mode[data-mode=exam]"); if (exam && !exam.hidden) { acts.set("task:exam", () => exam.querySelector("button").click()); tasks.push({id: "task:exam", kind: "exam", title: "定期テスト対策", detail: text(exam.querySelector(".material-tag")), cta: "プランを見る", done: false}); }
    const questions = app.questions(); if (questions.length !== known?.n) known = {n: questions.length, ids: new Set(questions.map(q => q.id))};
    return window.MathShellModel.build({today: app.today(), number: who.number, rows, past: app.pastTotals(), tasks, cards, view: g?.view(), weak: window.MathShellModel.unsolved(rows, known.ids), preview: who.preview, loading: !tasks.length && /確認中/.test(text($("student-tasks")))});
  }
  function act(id) {
    if (id.startsWith("go:")) return go(id.slice(3)); if (id === "refresh") return $("student-tasks-refresh")?.click();
    if (id.startsWith("assign:")) return window.MathPracticeGrowthApp?.open("tasks"); if (id === "growth") return window.MathPracticeGrowthApp?.open("growth"); acts.get(id)?.();
  }
  function go(name) { if (screen === name) return; screen = name; view.dataset.screen = name; draw(); window.scrollTo({top: 0}); bar?.querySelector("[aria-current]")?.focus({preventScroll: true}); }
  function draw() {
    if (!who || !host) return;
    try { const m = collect(); if (!m.screens.some(s => s.id === screen)) { screen = "home"; view.dataset.screen = screen; } window.MathShellView.nav(bar, {screens: m.screens, current: screen}, act); window.MathShellView.render(host, m, act); if (screen === "tasks") window.MathShellView.tasks(tasks, m, act); if (screen === "growth") window.MathShellView.growth(growth); if (screen === "learn") art(); }
    catch (e) { console.warn("shell", e?.message); stop(); }
  }
  // 「学ぶ」のカードの絵は、この画面を初めて開いた時だけ読み込む。読めなくても、カードはそのまま使える
  let drawn = null; const art = () => (drawn ||= asset("art.js")).then(() => { if (who) window.MathShellView.banners(); }, () => { drawn = null; });
  // 元の画面が変わった時だけ描き直す。自分が描いた所の変化は見ない
  const own = n => [host, bar, tasks, growth].some(x => x?.contains(n)) || n.classList?.contains("mi-mode-banner"), inside = n => own(n), later = list => { if (list && list.every(r => inside(r.target) || (r.addedNodes.length + r.removedNodes.length > 0 && [...r.addedNodes, ...r.removedNodes].every(own)))) return; clearTimeout(timer); timer = setTimeout(() => { if (!view.classList.contains("hidden")) draw(); }, 120); };
  function stop() { clearTimeout(timer); watch?.disconnect(); watch = null; for (const n of [host, bar, tasks, growth, ...view.querySelectorAll(".mi-mode-banner")]) n?.remove(); host = bar = tasks = growth = who = known = null; acts.clear(); delete view.dataset.screen; delete view.dataset.tasksTab; }
  async function start(me) {
    who = me; try { await parts(); } catch { if (who === me) who = null; return; } if (who !== me) return;
    screen = "home"; bar = Object.assign(document.createElement("nav"), {className: "shell-nav"}); bar.setAttribute("aria-label", "生徒の画面"); host = Object.assign(document.createElement("div"), {className: "shell-host"});
    const box = name => Object.assign(document.createElement("div"), {className: "shell-part shell-" + name + (name === "growth" ? " e3-growth-hub" : "")}), overview = view.querySelector(".student-overview"); tasks = box("tasks"); growth = box("growth"); overview.before(tasks); (view.querySelector(".mg-panel") || overview).after(growth);
    view.querySelector(".page-heading").after(bar, host); view.dataset.screen = screen; watch = new MutationObserver(later); watch.observe(view, {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["hidden", "disabled", "class"]}); draw();
  }
  window.addEventListener("mathpractice-authenticated", e => {
    const d = e.detail; stop(); const trial = d?.preview && new URLSearchParams(location.search).get("shell") === "1";      // 教員のお試し：?shell=1 を付けて開くと、切でも見られる
    if (d?.viewRole === "student" && d.profile && (F.shell === true || trial)) start({number: d.profile.number, preview: !!d.preview});
  });
  window.addEventListener("mathpractice-access-revoked", stop);
  window.MathPracticeShell = {go, parts, model: () => who && window.MathShellModel ? collect() : null, screen: () => screen};
})();
