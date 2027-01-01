// 教員・管理者用：回答方式と重要度（CORE/STANDARD/RESERVE）の確認。読むだけで、公開・非公開や教材は変えない。
// 件数は question-select.js から数える（Firestore の読み取りなし）。問題の一覧は配信済みの目録（端末に保存済み）を使う。
(function (root) {
  "use strict";
  const PAGE = 20, CLASSES = ["CORE", "STANDARD", "RESERVE"];
  const $ = s => root.document.querySelector(s);
  const el = (tag, props = {}, ...kids) => { const n = Object.assign(root.document.createElement(tag), props); n.append(...kids); return n; };
  const option = (value, text) => el("option", {value, textContent: text});
  function tally(letters) {
    const out = {all: letters.length, sheet: 0, CORE: 0, STANDARD: 0, RESERVE: 0};
    for (const c of letters) { if (c !== c.toLowerCase()) out.sheet++; out[{c: "CORE", s: "STANDARD", r: "RESERVE"}[c.toLowerCase()]]++; }
    return out;
  }
  const add = (a, b) => Object.fromEntries(Object.keys(a).map(k => [k, a[k] + b[k]]));
  if (typeof module !== "undefined") module.exports = {tally, add};
  if (!root.document) return;

  async function open(host) {
    const api = root.MathPracticeAnswerSheet, app = root.MathPracticeApp;
    host.textContent = "読み込み中…";
    try { await api.loadTraits(); } catch { host.textContent = "分類を読み込めませんでした。閉じて、もう一度開いてください。"; return; }
    const data = root.QuestionSelectData, materials = app.materials();
    const cells = t => t ? [t.all, t.sheet, t.all - t.sheet, ...CLASSES.map(k => t[k])].map(n => el("td", {textContent: n.toLocaleString("ja-JP")})) : [el("td", {colSpan: 6, textContent: "分類なし（4択で配信）"})];
    const row = (name, t, head) => el("tr", {className: head ? "answer-total" : ""}, el("th", {scope: "row", textContent: name}), ...cells(t));
    const body = el("tbody"), subjects = [...new Set(materials.map(m => m.subject))];
    let total = tally("");
    for (const subject of subjects) {
      const own = materials.filter(m => m.subject === subject).map(m => [m, data[m.id] ? tally(data[m.id].k) : null]);
      const sum = own.reduce((a, [, t]) => t ? add(a, t) : a, tally(""));
      total = add(total, sum);
      body.append(row(subject || "科目なし", sum, true), ...own.map(([m, t]) => row(m.title, t)));
    }
    body.append(row("合計", total, true));
    const table = el("div", {className: "answer-table"}, el("table", {}, el("thead", {}, el("tr", {}, ...["教材", "分類済み", "回答欄あり", "4択のみ", ...CLASSES].map(t => el("th", {scope: "col", textContent: t})))), body));
    const material = el("select", {}, option("", "教材を選択"), ...materials.map(m => option(m.id, [m.subject, m.title].filter(Boolean).join(" · "))));
    const select = el("select", {}, option("", "すべて"), ...CLASSES.map(k => option(k, k)));
    const form = el("select", {}, option("", "すべて"), option("sheet", "回答欄あり"), option("choice", "4択のみ"));
    const list = el("ul", {className: "answer-list"}), status = el("p", {textContent: ""}), more = el("button", {type: "button", className: "secondary-button", textContent: "次の" + PAGE + "件", hidden: true});
    status.setAttribute("role", "status");
    let rows = [], from = 0, turn = 0;
    const known = () => app.bank();
    function page() {
      const trait = q => q.trait, shown = rows.filter(q => (!select.value || trait(q).select === select.value) && (!form.value || trait(q).sheet === (form.value === "sheet")));
      for (const q of shown.slice(from, from + PAGE)) {
        const box = el("div", {className: "answer-preview"}), detail = el("details", {}, el("summary", {textContent: [q.trait.select || "分類なし", q.trait.sheet ? "回答欄あり" : "4択のみ", q.subunit, q.problemNumber || q.id].filter(Boolean).join(" ／ ")}), box);
        detail.addEventListener("toggle", () => { if (detail.open && !box.childNodes.length) preview(box, q); });
        list.append(el("li", {}, detail));
      }
      from += PAGE;
      status.textContent = "該当 " + shown.length.toLocaleString("ja-JP") + "問";
      more.hidden = from >= shown.length;
    }
    const restart = () => { list.replaceChildren(); from = 0; if (rows.length) page(); };
    async function preview(box, meta) {
      box.textContent = "読み込み中…";
      try {
        const [q] = await known().questions([meta.id]), math = root.MathPracticeMath;
        const text = el("p"), choices = el("ol"), host = el("div", {className: "answer-sheet"}), note = el("p", {className: "auth-note"});
        choices.append(...q.choices.map((c, i) => { const li = el("li"); li.innerHTML = math.render(c, q.mathFormat) + (i === Number(q.answer) ? "　<b>（正答）</b>" : ""); return li; }));
        text.innerHTML = math.render(q.text, q.mathFormat);
        box.replaceChildren(text, choices);
        if (!meta.trait.sheet) return;
        const katex = await api.loadSheet(), sheet = root.QuantumAnswerFormat.build({text: q.text, choices: q.choices, answer: Number(q.answer)});
        if (!sheet.ok) { box.append(el("p", {className: "auth-note", textContent: "この問題は4択で出題されます（" + sheet.why + "）。"})); return; }
        const button = el("button", {type: "button", className: "secondary-button", textContent: "採点を試す（記録しません）"});
        box.append(el("strong", {textContent: "回答欄"}), host, button, note);
        const view = api.mount(host, {sheet, katex});
        button.onclick = () => {
          const r = view.judge();
          note.textContent = r.reason ? r.reason + "。" : r.correct ? "正解" : "不正解";
          if (r.correct !== null && r.status !== "unsimplified") { view.reveal(r); button.disabled = true; }
        };
      } catch { box.textContent = "問題を読み込めませんでした。閉じて、もう一度開いてください。"; box.append(""); }
    }
    material.onchange = async () => {
      const m = materials.find(x => x.id === material.value), mine = ++turn;
      rows = []; restart(); more.hidden = true;
      if (!m) { status.textContent = ""; return; }
      status.textContent = "目録を読み込み中…";
      try {
        const got = (await known().load(m.subject, m.id)).filter(q => q.materialId === m.id);
        if (mine !== turn) return;
        const look = api.index(data);
        rows = got.map(q => ({...q, trait: look(got, q)}));
        restart();
        if (!rows.length) status.textContent = "配信済みの問題がありません。";
      } catch { if (mine === turn) status.textContent = "目録を読み込めませんでした。教材を選び直してください。"; }
    };
    select.onchange = form.onchange = restart;
    more.onclick = page;
    host.replaceChildren(el("p", {className: "auth-note", textContent: "重要度は難しさとは別の「出題の優先順」です。どの問題も削除・配信停止はしていません。"}), table,
      el("div", {className: "answer-filter"}, el("label", {}, "教材 ", material), el("label", {}, "重要度 ", select), el("label", {}, "回答方式 ", form)), status, list, more);
  }
  $("#answer-overview")?.addEventListener("toggle", e => {
    const box = e.target;
    if (box.id === "answer-overview" && box.open) open(box.querySelector("div"));
  });
})(typeof window !== "undefined" ? window : globalThis);
