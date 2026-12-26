/* 教員の画面の骨組み（スイッチ shell）。今ある教員ダッシュボードの部品をそのまま使い、「ホーム・配信・生徒」の3つに並べ直す。
   通信は1回もしない。切なら何もしない。失敗したら並べ直しをやめて、元の1枚の画面に戻る。権限は今までどおり（ここでは何も変えない）。
   どの画面に何を出すかは shell-core.css、見た目は shell-view.js の staff と shell.css。 */
(function () {
  "use strict";
  const F = window.MathPracticeFeatures || {}, view = document.getElementById("teacher-home-view"), work = document.getElementById("teacher-work"); if (!view || !work) return;
  const HOME = {review: "deliver", delivery: "deliver", analysis: "students", roster: "students"}, text = n => n?.textContent.trim() || "";
  let on = false, screen = "home", host = null, bar = null, watch = null, timer = 0, turn = 0, acts = new Map();
  function collect() {
    acts = new Map(); const cards = [];
    for (const [group, box] of [["deliver", ".teacher-dispatch-actions"], ["students", ".teacher-management-actions"]]) for (const c of view.querySelectorAll(box + " .action-card")) {
      const name = c.dataset.action, buttons = [...c.querySelectorAll("button")].filter(b => !b.hidden).map((b, i) => { const id = "do:" + name + ":" + i; acts.set(id, () => { go(group); b.click(); }); return {id, title: text(b), off: b.disabled}; });
      cards.push({id: name, group, title: text(c.querySelector("h3")), text: text(c.querySelector("p")), buttons});
    }
    return window.MathShellModel.staff({date: window.MathPracticeApp?.today?.() || "", cards});
  }
  const act = id => id.startsWith("go:") ? go(id.slice(3)) : acts.get(id)?.();
  function go(name) { if (screen === name) return; screen = name; view.dataset.screen = name; draw(); window.scrollTo({top: 0}); bar?.querySelector("[aria-current]")?.focus({preventScroll: true}); }
  function draw() {
    if (!on || !host) return;
    try { const m = collect(); window.MathShellView.nav(bar, {screens: m.screens, current: screen}, act); window.MathShellView.staff(host, m, act); } catch (e) { console.warn("shell", e?.message); stop(); }
  }
  /** 名簿・分析・配信の作業欄が開いたら、それがある画面へ移る（クラスのカードを押した時など） */
  function follow() {
    const open = work.hidden ? "" : [...work.querySelectorAll("[data-work]")].find(p => !p.hidden)?.dataset.work || "", place = HOME[open] || ""; view.dataset.work = place;
    if (place && screen !== place) { go(place); work.scrollIntoView({block: "start"}); }
  }
  function stop() { turn++; clearTimeout(timer); watch?.disconnect(); watch = null; host?.remove(); bar?.remove(); host = bar = null; on = false; acts.clear(); delete view.dataset.screen; delete view.dataset.work; }
  async function start() {
    on = true; const mine = ++turn; try { await window.MathPracticeShell.parts(); } catch { if (mine === turn) on = false; return; } if (mine !== turn) return;
    screen = "home"; bar = Object.assign(document.createElement("nav"), {className: "shell-nav"}); bar.setAttribute("aria-label", "教員の画面"); host = Object.assign(document.createElement("div"), {className: "shell-host"});
    view.querySelector(".dash-head").after(bar); view.querySelector("#teacher-kpis").after(host); view.dataset.screen = screen;
    const later = () => { clearTimeout(timer); timer = setTimeout(draw, 120); }; watch = new MutationObserver(list => { if (list.some(r => r.target === work || r.target.parentElement === work)) follow(); if (list.some(r => r.target.closest?.(".action-grid"))) later(); });
    for (const n of [work, ...work.querySelectorAll("[data-work]")]) watch.observe(n, {attributes: true, attributeFilter: ["hidden"]}); for (const g of view.querySelectorAll(".action-grid")) watch.observe(g, {subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "disabled"]}); follow(); draw();
  }
  window.addEventListener("mathpractice-authenticated", e => { stop(); if (e.detail?.viewRole === "teacher" && (F.shell === true || new URLSearchParams(location.search).get("shell") === "1")) start(); });
  window.addEventListener("mathpractice-access-revoked", stop);
  window.MathPracticeStaffShell = {go, screen: () => screen, model: () => on && window.MathShellModel ? collect() : null};
})();
