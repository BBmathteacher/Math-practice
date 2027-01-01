/* 統合ホームの見た目（骨組み）。AI Studio で作り直す所：このファイルと shell.css だけ。
   約束：render(host, model, act)（生徒）・staff(host, model, act)（教員）・nav(host, {screens, current}, act) の3つを公開する。通信・保存・計算をしない。文字は textContent で入れる。
   act("assign:…"・"task:…"・"card:…")＝その機能を開く、act("go:画面の名前")＝画面を切り替える、act("growth")＝成長の詳細、act("refresh")＝配信を確かめる */
(function (root) {
  "use strict";
  const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k !== null && k !== undefined && k !== false)); return e; };
  const button = (text, run, main) => make("button", {type: "button", className: main ? "primary-button" : "secondary-button", textContent: text, onclick: run});
  const bar = (have, need, label) => { const b = make("div", {className: "shell-bar", role: "progressbar"}, make("i")); b.setAttribute("aria-label", label); b.setAttribute("aria-valuemin", 0); b.setAttribute("aria-valuemax", need); b.setAttribute("aria-valuenow", Math.min(have, need)); b.firstChild.style.width = Math.min(100, need ? 100 * have / need : 100) + "%"; return b; };
  const until = ms => { if (!ms) return ""; const d = new Date(ms + 32400000).toISOString(); return Number(d.slice(5, 7)) + "/" + Number(d.slice(8, 10)) + " " + d.slice(11, 16) + " まで"; };
  const task = (t, act, main) => make("li", {className: "shell-task" + (t.done ? " is-done" : "")}, make("div", {}, make("small", {textContent: (t.done ? "✓ " : "") + t.label}), make("strong", {textContent: t.title}), make("span", {textContent: [t.detail, until(t.until)].filter(Boolean).join("・")})), button(t.cta, () => act(t.id), main));
  const quests = (title, list) => make("section", {}, make("h3", {textContent: title}), make("ul", {}, ...list.map(q => make("li", {className: q.done ? "is-done" : ""}, make("span", {textContent: (q.done ? "✓ " : "") + q.text}), make("b", {textContent: Math.min(q.have, q.need) + " / " + q.need})))));
  function growth(g, act) {
    if (g.stopped) return make("section", {className: "panel shell-growth"}, make("p", {textContent: "レベルの表示は、いま止まっています。学習と課題は、いつもどおり使えます。"}));
    return make("section", {className: "panel shell-growth"}, make("h2", {textContent: "レベル " + g.level + "　" + g.stage}), bar(g.have, g.need, "次のレベルまで"), make("p", {textContent: g.max ? "最高レベルです" : "次のレベルまで あと " + g.left.toLocaleString()}), quests("今日のミッション", g.daily), quests("今週のミッション", g.weekly), button("成長を見る", () => act("go:growth")));
  }
  const STATE = {open: "", locked: "🔒 ", soon: "準備中　", idle: ""};
  function render(host, m, act) {
    const [first, ...rest] = m.next, s = m.stats, stat = (label, value) => make("div", {}, make("small", {textContent: label}), make("strong", {textContent: value}));
    host.replaceChildren(
      make("section", {className: "panel shell-next"}, make("div", {className: "shell-head"}, make("h2", {textContent: "次にやること"}), button("配信を確かめる", () => act("refresh"))), m.loading ? make("p", {role: "status", textContent: "配信を確かめています…"}) : make("ul", {className: "shell-tasks"}, task(first, act, true), ...rest.map(t => task(t, act))), m.more > 0 && button("ほか " + m.more + "件を見る", () => act("go:tasks")), m.finished.length > 0 && make("details", {}, make("summary", {textContent: "終わったもの " + m.finished.length + "件"}), make("ul", {className: "shell-tasks"}, ...m.finished.map(t => task(t, act))))),
      make("section", {className: "panel shell-stats"}, stat("今日", s.today + "問"), stat("今週", s.week + "問"), stat("直近7日の正答率", s.rate === null ? "—" : s.rate + "％"), stat("連続", s.streak + "日")),
      ...(m.growth ? [growth(m.growth, act)] : []),
      make("section", {className: "shell-features"}, make("h2", {textContent: "できること"}), make("div", {className: "shell-grid"}, ...m.features.map(f => { const b = make("button", {type: "button", className: "panel shell-feature", disabled: f.state !== "open", onclick: () => act(f.id)}, make("strong", {textContent: STATE[f.state] + f.title}), make("span", {textContent: f.reason || f.text}), make("small", {textContent: f.tag})); b.dataset.state = f.state; return b; }))));
  }
  /** 教員のホーム。m＝{date, actions: [{id, group, title, text, buttons: [{id, title, off}]}], screens} */
  function staff(host, m, act) {
    host.replaceChildren(make("section", {className: "shell-features"}, make("h2", {textContent: "すぐに使う"}), make("div", {className: "shell-grid"}, ...m.actions.map(a => make("article", {className: "panel shell-action"}, make("h3", {textContent: a.title}), a.text && make("p", {textContent: a.text}), ...a.buttons.map(b => { const n = button(b.title, () => act(b.id)); n.disabled = b.off; return n; }))))));
  }
  function nav(host, {screens, current}, act) {
    host.replaceChildren(...screens.map(s => { const b = make("button", {type: "button", onclick: () => act("go:" + s.id)}, make("span", {textContent: s.title}), s.count > 0 && make("b", {textContent: s.count})); if (s.count > 0) b.setAttribute("aria-label", s.title + "　未完了 " + s.count + "件"); if (s.id === current) b.setAttribute("aria-current", "page"); return b; }));
  }
  root.MathShellView = {render, staff, nav};
})(window);
