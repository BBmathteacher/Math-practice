// 5min Review studio (teacher) and class review (student).
// Teacher: write items (problem, formulas, blanks, answers, solution) → save as draft → automatic checks →
// student-screen preview → approve → choose approved items and deliver to a class → see results.
// Student: the class's current delivery, a timed attempt (number and choice input), submission, then marks
// and solutions. Firestore traffic is on demand only: no realtime listeners, no polling.
//   teacher: item list 1 query (≤100 docs, cached for the session), each save 1 write, delivery 1 batch (2 writes),
//            results 1 query (≤100 docs) + 1 key read, on request.
//   student: 1 query at sign-in (+1 get while a delivery is open), 1 write to submit, 1 read for the key.
// 教材から作成・写真から作成 (catalog deliveries): references only; bodies and answers come from the approved catalog
// (content-addressed unit files cached on the device), 1 write to deliver, no key document.
(function () {
  const core = window.MathPracticeReviewCore;
  const $ = id => document.getElementById(id);
  const el = (tag, props = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k in node && !k.startsWith("aria") && !k.startsWith("data")) node[k] = v; else node.setAttribute(k, v === true ? "" : v);
    }
    node.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
    return node;
  };
  // Native append() prints null as text: drop empty slots first.
  const add = (node, ...children) => { node.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false)); return node; };
  // Teacher items are written in texlite1. Catalog questions carry their own format ("" = plain text).
  const math = (text, tag = "span", format = "texlite1") => {
    const n = el(tag, {className:"rv-math"});
    if (format === "texlite1") n.innerHTML = window.MathPracticeMath.render(text, "texlite1"); else n.textContent = String(text ?? "");
    return n;
  };
  const explain = (text, format = "texlite1") => {
    const n = el("div", {className:"rv-solution-body"});
    if (format === "texlite1") n.innerHTML = window.MathPracticeMath.explanation(text, "texlite1"); else n.textContent = String(text ?? "");
    return n;
  };
  const formatOf = q => q?.mathFormat === undefined ? "texlite1" : q.mathFormat;
  // 数学C figures of catalog questions: validated SVG (math-figure.js), never stored in a delivery.
  const figure = q => {
    if (!q?.source?.figure || !window.MathPracticeFigure) return null;
    const box = el("div", {className:"rv-figure"}); box.innerHTML = window.MathPracticeFigure.html(q.source); return box;
  };
  const db = () => window.mathPracticeFirebase?.db;
  const FV = () => firebase.firestore.FieldValue;
  const TS = () => firebase.firestore.Timestamp;
  const ms = t => t?.toMillis ? t.toMillis() : (t instanceof Date ? t.getTime() : Number(t) || 0);
  const fmt = t => t ? new Date(ms(t)).toLocaleString("ja-JP", {timeZone:"Asia/Tokyo", month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit"}) : "—";
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
    del(k) { try { localStorage.removeItem(k); } catch {} }
  };
  let session = null; // {user, profile, viewRole, preview}
  const uid = () => session?.user?.uid;
  const isStaff = () => ["teacher", "admin"].includes(session?.profile?.role) && session?.viewRole === "teacher";

  // ---- Shared: question and answer sheet ----------------------------------------------------------
  function questionView(q, index, {values, onInput, disabled} = {}) {
    const box = el("section", {className:"rv-question"});
    box.append(el("div", {className:"rv-question-head"}, el("span", {className:"rv-qno", textContent:"問" + (index + 1)}),
      el("strong", {textContent:q.title || ""}), el("span", {className:"rv-format", textContent:core.FORMATS[q.format] || ""})));
    const stem = el("div", {className:"rv-stem"});
    for (const part of core.segments(q.stem)) {
      if (part.blank !== undefined) stem.append(el("span", {className:"rv-chip", textContent:part.label, "aria-label":"空欄" + part.label}));
      else stem.append(math(part.text, "span", formatOf(q)));
    }
    add(box, stem, figure(q));
    const sheet = el("div", {className:"rv-sheet", role:"group", "aria-label":"問" + (index + 1) + "の解答欄"});
    q.blanks.forEach((b, j) => {
      const name = q.format === "final" ? "答え" : b.label;
      const current = values?.[j] ?? "";
      if (b.kind === "choice") {
        const group = el("div", {className:"rv-choices", role:"radiogroup", "aria-label":name});
        b.choices.forEach((choice, k) => {
          const input = el("input", {type:"radio", name:"rv-" + index + "-" + j + "-" + Math.random().toString(36).slice(2, 6), value:String(k), checked:current === String(k), disabled});
          input.addEventListener("change", () => onInput?.(j, String(k)));
          group.append(el("label", {className:"rv-choice"}, input, el("span", {className:"rv-choice-no", textContent:"①②③④⑤⑥"[k]}), math(choice, "span", formatOf(q))));
        });
        sheet.append(el("div", {className:"rv-row"}, el("span", {className:"rv-chip", textContent:name}), group));
      } else {
        const input = el("input", {type:"text", inputMode:"decimal", autocomplete:"off", maxLength:core.LIMITS.response, value:current,
          className:"rv-number", disabled, "aria-label":name + "（数値）", placeholder:"数値"});
        input.addEventListener("input", () => onInput?.(j, input.value));
        sheet.append(el("label", {className:"rv-row"}, el("span", {className:"rv-chip", textContent:name}), input));
      }
    });
    box.append(sheet);
    return box;
  }

  function resultView(questions, key, responses) {
    const graded = core.grade(key, responses);
    const total = graded.reduce((n, g) => n + g.total, 0), ok = graded.reduce((n, g) => n + g.correct, 0);
    const wrap = el("div", {className:"rv-results"}, el("p", {className:"rv-score", textContent:"正解 " + ok + " / " + total + " 欄"}), window.MathPracticeGrade?.stamp(ok,total));
    questions.forEach((q, i) => {
      const section = questionView(q, i, {values:responses[i], disabled:true});
      const list = el("ul", {className:"rv-marks"});
      graded[i].blanks.forEach(b => {
        const show = v => b.kind === "choice" ? (v === "" || v === null || v === undefined ? "—" : "①②③④⑤⑥"[Number(v)] || "—") : (v || "—");
        list.append(el("li", {className:"rv-mark is-" + b.status},
          el("span", {className:"rv-mark-sign", textContent:{correct:"〇", incorrect:"×", blank:"未"}[b.status]}),
          el("span", {className:"rv-chip", textContent:q.format === "final" ? "答え" : b.label}),
          el("span", {textContent:"あなた " + show(b.response) + "　正答 "}),
          b.kind === "choice" ? el("span", {}, "①②③④⑤⑥"[b.answer], " ", math(b.choices[b.answer], "span", formatOf(q))) : el("strong", {textContent:show(b.answer)})));
      });
      section.append(list, el("details", {className:"rv-solution", open:true}, el("summary", {textContent:"解説"}), explain(key[i].solution, formatOf(q))));
      wrap.append(section);
    });
    return wrap;
  }

  // ---- Shared: the timed attempt (student delivery and teacher preview) ---------------------------------
  // opts: {delivery:{title,minutes,questions,until}, startedAt, values, preview, onSave(values), submit(values, elapsed) → key|null, key (preview)}
  function runAttempt(opts) {
    const dialog = el("dialog", {className:"rv-run", "aria-label":"5min Review"});
    const clock = el("p", {className:"rv-clock", role:"timer", "aria-live":"off"});
    const status = el("p", {className:"rv-status", role:"status"});
    const body = el("div", {className:"rv-run-body"});
    const close = el("button", {type:"button", className:"secondary-button compact", textContent:"閉じる"});
    add(dialog, el("div", {className:"rv-run-head"}, el("div", {}, el("span", {className:"eyebrow", textContent:"5MIN REVIEW"}),
      el("h2", {textContent:opts.delivery.title || "5min Review"})), clock, close),
      opts.preview ? el("p", {className:"preview-note", textContent:"教員プレビュー：生徒と同じ画面です。回答は保存されません。"}) : null, status, body);
    const values = opts.delivery.questions.map((q, i) => q.blanks.map((_, j) => String(opts.values?.[i]?.[j] ?? "")));
    const startedAt = opts.startedAt || Date.now();
    const end = core.deadline(startedAt, opts.delivery.minutes, opts.delivery.until || Infinity);
    let timer = null, done = false, sending = false;
    const form = el("form", {className:"rv-form", noValidate:true});
    opts.delivery.questions.forEach((q, i) => form.append(questionView(q, i, {values:values[i], onInput:(j, v) => { values[i][j] = v; opts.onSave?.(values); }})));
    const submit = el("button", {type:"submit", className:"primary-button", textContent:"提出して答え合わせ"});
    form.append(el("div", {className:"rv-actions"}, submit));
    body.append(form);
    async function finish(auto) {
      if (done || sending) return;
      if (!auto && values.flat().some(v => !v) && !confirm("未入力の欄があります。提出しますか？（提出後はやり直せません）")) return;
      sending = true; submit.disabled = true;
      status.textContent = auto ? "時間になりました。提出しています…" : "提出しています…";
      try {
        const key = await opts.submit(values, Math.max(0, Math.min(Date.now(), end) - startedAt));
        done = true; clearInterval(timer); clock.textContent = "提出済み";
        status.textContent = key ? "" : "提出しました。答え合わせは配信終了後に見られます。";
        if (key) body.replaceChildren(resultView(opts.delivery.questions, key, values));
        else form.querySelectorAll("input").forEach(i => { i.disabled = true; });
      } catch (error) {
        sending = false; submit.disabled = false;
        status.textContent = "提出できませんでした（" + (error.message || "通信エラー") + "）。解答はこの端末に保存されています。通信を確認して、もう一度「提出」を押してください。";
      }
    }
    form.onsubmit = event => { event.preventDefault(); finish(false); };
    function tick() {
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      clock.textContent = "残り " + Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0");
      if (!left && !done) { form.querySelectorAll("input").forEach(i => { i.disabled = true; }); finish(true); }
    }
    close.onclick = () => dialog.close();
    dialog.addEventListener("close", () => { clearInterval(timer); dialog.remove(); opts.onClose?.(done); }, {once:true});
    document.body.append(dialog);
    dialog.showModal();
    if (opts.showResult) { done = true; clock.textContent = "提出済み"; body.replaceChildren(resultView(opts.delivery.questions, opts.showResult, values)); return dialog; }
    timer = setInterval(tick, 500); tick();
    return dialog;
  }

  function previewItems(items, minutes) {
    const built = core.buildDelivery(items.map(i => ({...i, status:"approved", approvedHash:"x", hash:"x"})), {minutes});
    const key = JSON.parse(built.key);
    runAttempt({delivery:{...built.public, until:Infinity}, preview:true, submit:async () => key});
  }

  // ---- Teacher studio --------------------------------------------------------------------------------
  const T = {host:null, items:null, loading:null, tab:"bank", editing:null, filter:{mine:false, status:"active", text:""}, picked:[], deliveries:new Map(),
    tray:[], scope:null, filter2:{}, photo:{text:"", explanation:"", results:null, problems:null, url:null}};

  async function loadItems(force) {
    if (T.items && !force) return T.items;
    if (!T.loading) {
      T.loading = db().collection("mpReviewItems").orderBy("updatedAt", "desc").limit(100).get({source:"server"})
        .then(snap => { T.items = snap.docs.map(d => ({id:d.id, ...d.data()})); return T.items; })
        .finally(() => { T.loading = null; });
    }
    return T.loading;
  }
  const itemContent = item => core.parse(item.content) || core.normalize({});
  const statusOf = item => item.status === "approved" && item.approvedHash === item.hash ? "approved" : item.status === "archived" ? "archived" : "draft";
  const canEdit = item => !item || item.createdBy === uid() || session?.profile?.role === "admin";

  function openTeacher(host) {
    T.host = host || T.host;
    if (!T.host || !isStaff()) return;
    renderTeacher();
  }
  function tabs() {
    const names = [["bank", "教材から作成"], ["photo", "写真・データから作成"], ["list", "教材一覧"], ["edit", T.editing?.id ? "編集" : "新規作成"], ["deliver", "クラス配信"], ["results", "配信と結果"]];
    return el("div", {className:"rv-tabs", role:"tablist"}, names.map(([k, label]) => {
      const b = el("button", {type:"button", role:"tab", className:"tab-button" + (T.tab === k ? " active" : ""), "aria-selected":String(T.tab === k), textContent:label});
      b.onclick = () => { if (T.tab === "photo" && k !== "photo") dropPhoto(); T.tab = k; renderTeacher(); };
      return b;
    }));
  }
  function renderTeacher() {
    const view = el("div", {className:"rv-studio"});
    view.append(el("p", {className:"auth-note rv-lead", textContent:"登録済みの教材から選んで配信するか（教材から作成・写真から作成）、問題を入力して自作の教材を作ります（教材一覧）。写真・原資料は保存・公開しません。"}), tabs());
    const pane = el("div", {className:"rv-pane"});
    view.append(pane);
    T.host.replaceChildren(view);
    ({bank:renderBank, photo:renderPhoto, list:renderList, edit:renderEditor, deliver:renderDeliver, results:renderResults}[T.tab])(pane);
  }

  async function renderList(pane) {
    pane.append(el("p", {className:"empty-state", textContent:"読み込み中…"}));
    let items;
    try { items = await loadItems(); }
    catch (error) { pane.replaceChildren(el("p", {className:"auth-error", textContent:"教材を読み込めませんでした。通信と権限を確認してください。"})); return; }
    const search = el("input", {type:"search", placeholder:"題名・範囲で検索", value:T.filter.text, "aria-label":"検索"});
    const status = el("select", {"aria-label":"状態"}, [["active", "下書き・承認済み"], ["approved", "承認済みのみ"], ["draft", "下書きのみ"], ["archived", "保管"], ["all", "すべて"]]
      .map(([v, t]) => el("option", {value:v, textContent:t, selected:T.filter.status === v})));
    const mine = el("input", {type:"checkbox", checked:T.filter.mine});
    const reload = el("button", {type:"button", className:"secondary-button compact", textContent:"再読み込み"});
    const create = el("button", {type:"button", className:"primary-button compact", textContent:"＋ 新しい問題"});
    const list = el("div", {className:"rv-item-list"});
    const draw = () => {
      const text = T.filter.text.trim().toLowerCase();
      const rows = items.filter(i => {
        const s = statusOf(i);
        if (T.filter.mine && i.createdBy !== uid()) return false;
        if (T.filter.status === "active" ? s === "archived" : T.filter.status !== "all" && s !== T.filter.status) return false;
        return !text || [i.title, i.subject, i.scope].join(" ").toLowerCase().includes(text);
      });
      list.replaceChildren(...(rows.length ? rows.map(itemRow) : [el("p", {className:"empty-state", textContent:items.length ? "条件に合う問題はありません。" : "まだ問題がありません。「＋ 新しい問題」から作成してください。"})]));
    };
    search.oninput = () => { T.filter.text = search.value; draw(); };
    status.onchange = () => { T.filter.status = status.value; draw(); };
    mine.onchange = () => { T.filter.mine = mine.checked; draw(); };
    reload.onclick = async () => { reload.disabled = true; try { items = await loadItems(true); draw(); } catch { alert("読み込めませんでした。"); } reload.disabled = false; };
    create.onclick = () => { T.editing = null; T.tab = "edit"; renderTeacher(); };
    pane.replaceChildren(el("div", {className:"rv-toolbar"}, create, search, status, el("label", {className:"rv-check"}, mine, "自分の問題のみ"), reload),
      el("p", {className:"auth-note", textContent:"承認済み " + items.filter(i => statusOf(i) === "approved").length + "問・全 " + items.length + "問（最新100件）。他の先生の問題は「複製」して編集できます。"}), list);
    draw();
  }

  function badge(item) {
    const s = statusOf(item);
    return el("span", {className:"rv-badge is-" + s, textContent:core.STATUS[s]});
  }
  function itemRow(item) {
    const content = itemContent(item);
    const actions = el("div", {className:"rv-row-actions"});
    const button = (label, fn, cls = "secondary-button compact") => { const b = el("button", {type:"button", className:cls, textContent:label}); b.onclick = () => fn(b); actions.append(b); return b; };
    if (canEdit(item)) button("編集", () => { T.editing = item; T.tab = "edit"; renderTeacher(); });
    button("複製", () => { T.editing = {...item, id:null, title:item.title + "（複製）", status:"draft", createdBy:uid()}; T.tab = "edit"; renderTeacher(); });
    button("生徒画面で確認", () => { try { previewItems([item], 5); } catch (e) { alert(e.message); } });
    const s = statusOf(item);
    if (canEdit(item) && s === "draft" && !core.check(content, item).length) button("承認", b => approve(item, b), "primary-button compact");
    if (canEdit(item) && s !== "archived") button("保管", b => setStatus(item, "archived", b));
    if (canEdit(item) && s === "archived") button("下書きに戻す", b => setStatus(item, "draft", b));
    if (canEdit(item) && s !== "approved") button("削除", b => removeItem(item, b));
    const problems = core.check(content, item);
    return el("article", {className:"rv-item"},
      el("div", {className:"rv-item-main"},
        el("div", {className:"rv-item-title"}, badge(item), el("strong", {textContent:item.title})),
        el("small", {textContent:[item.subject, item.scope, core.FORMATS[item.format], core.ORIGINS[item.origin], "解答欄 " + content.blanks.length, "更新 " + fmt(item.updatedAt),
          item.createdBy === uid() ? "自分" : "他の先生"].filter(Boolean).join("・")}),
        problems.length ? el("small", {className:"rv-warn", textContent:"検査：" + problems[0] + (problems.length > 1 ? " ほか" + (problems.length - 1) + "件" : "")}) : null,
        el("div", {className:"rv-item-stem"}, math(content.stem.replace(/\{\{([^{}]{1,2})\}\}/g, "［$1］").slice(0, 160)))),
      actions);
  }

  function localUpdate(item, patch) {
    Object.assign(item, patch, {updatedAt:new Date(), updatedBy:uid()});
    if (T.items && !T.items.includes(item)) T.items.unshift(item);
  }
  async function approve(item, button) {
    const problems = core.check(itemContent(item), item);
    if (problems.length) { alert("承認できません：\n" + problems.join("\n")); return; }
    if (!confirm("「" + item.title + "」を承認します。正答と解説を確認しましたか？\n承認後に内容を変えると、承認は自動的に外れます。")) return;
    button && (button.disabled = true);
    try {
      await db().collection("mpReviewItems").doc(item.id).update({status:"approved", approvedHash:item.hash, approvedBy:uid(), updatedBy:uid(), updatedAt:FV().serverTimestamp()});
      localUpdate(item, {status:"approved", approvedHash:item.hash, approvedBy:uid()});
      renderTeacher();
    } catch (error) { alert("承認できませんでした（" + (error.code || error.message) + "）。"); button && (button.disabled = false); }
  }
  async function setStatus(item, status, button) {
    if (statusOf(item) === "approved" && !confirm("承認を外して" + core.STATUS[status] + "にします。よろしいですか？")) return;
    button && (button.disabled = true);
    try {
      await db().collection("mpReviewItems").doc(item.id).update({status, approvedHash:"", approvedBy:"", updatedBy:uid(), updatedAt:FV().serverTimestamp()});
      localUpdate(item, {status, approvedHash:"", approvedBy:""});
      renderTeacher();
    } catch (error) { alert("変更できませんでした（" + (error.code || error.message) + "）。"); button && (button.disabled = false); }
  }
  async function removeItem(item, button) {
    if (!confirm("「" + item.title + "」を削除します。配信済みの記録は残ります。元に戻せません。")) return;
    button.disabled = true;
    try {
      await db().collection("mpReviewItems").doc(item.id).delete();
      T.items = T.items.filter(i => i !== item);
      renderTeacher();
    } catch (error) { alert("削除できませんでした（" + (error.code || error.message) + "）。"); button.disabled = false; }
  }

  // Editor -------------------------------------------------------------------------------------------
  function renderEditor(pane) {
    const item = T.editing;
    const content = item ? itemContent(item) : core.normalize({format:"guided", blanks:[{kind:"number"}]});
    const state = {format:content.format, blanks:content.blanks.map(b => ({...b}))};
    if (!state.blanks.length) state.blanks.push({kind:"number", answer:""});
    const field = (label, input, hint) => el("label", {className:"rv-field"}, el("span", {textContent:label}), input, hint ? el("small", {textContent:hint}) : null);
    const title = el("input", {value:item?.title || "", maxLength:core.LIMITS.title, required:true});
    const subject = el("input", {value:item?.subject || "", maxLength:core.LIMITS.subject, placeholder:"例：数学Ⅱ"});
    const scope = el("input", {value:item?.scope || "", maxLength:core.LIMITS.scope, placeholder:"例：式と証明／二項定理"});
    const origin = el("select", {}, Object.entries(core.ORIGINS).map(([v, t]) => el("option", {value:v, textContent:t, selected:(item?.origin || "own") === v})));
    const rights = el("input", {type:"checkbox", checked:item?.rightsConfirmed === true});
    const rightsRow = el("label", {className:"rv-check"}, rights, "原題の利用権限（著作権・使用許諾）を確認済み");
    const formats = el("div", {className:"rv-segment", role:"radiogroup", "aria-label":"形式"});
    for (const [v, t] of Object.entries(core.FORMATS)) {
      const input = el("input", {type:"radio", name:"rv-format", value:v, checked:state.format === v});
      input.onchange = () => { state.format = v; if (v === "final") state.blanks = state.blanks.slice(0, 1); syncBlanks(); refresh(); };
      formats.append(el("label", {}, input, t));
    }
    const stem = el("textarea", {rows:6, maxLength:core.LIMITS.stem, value:content.stem, placeholder:"例：$x^2-5x+6=0$ の解は $x=$ {{ア}}, {{イ}} である。"});
    const insert = el("button", {type:"button", className:"secondary-button compact", textContent:"空欄を挿入"});
    const solution = el("textarea", {rows:6, maxLength:core.LIMITS.solution, value:content.solution, placeholder:"方針：…\n途中式：…\n答え：…"});
    const blanksBox = el("div", {className:"rv-blanks"});
    const preview = el("div", {className:"rv-live"});
    const checks = el("div", {className:"rv-checks", role:"status"});
    const saveBtn = el("button", {type:"button", className:"primary-button", textContent:"下書き保存"});
    const approveBtn = el("button", {type:"button", className:"primary-button", textContent:"承認"});
    const tryBtn = el("button", {type:"button", className:"secondary-button", textContent:"生徒画面でプレビュー"});
    const newBtn = el("button", {type:"button", className:"secondary-button", textContent:"新規作成に切り替え"});
    const note = el("p", {className:"rv-status", role:"status"});

    function current() {
      return core.normalize({format:state.format, stem:stem.value, solution:solution.value, blanks:state.blanks});
    }
    function meta() { return {title:title.value.trim(), origin:origin.value, rightsConfirmed:rights.checked}; }
    function syncBlanks() {
      // Guided: one answer field per {{ア}} in the stem (count follows the stem). Final: exactly one.
      const need = state.format === "final" ? 1 : Math.max(1, core.placeholders(stem.value).length);
      while (state.blanks.length < need) state.blanks.push({kind:"number", answer:""});
      if (state.blanks.length > need) state.blanks.length = need;
      blanksBox.replaceChildren(...state.blanks.map((b, i) => blankEditor(b, i)));
    }
    function blankEditor(b, i) {
      const label = state.format === "final" ? "答え" : core.LABELS[i];
      const kind = el("select", {"aria-label":label + "の形式"}, el("option", {value:"number", textContent:"数字入力", selected:b.kind !== "choice"}), el("option", {value:"choice", textContent:"選択式", selected:b.kind === "choice"}));
      const row = el("div", {className:"rv-blank-edit"}, el("span", {className:"rv-chip", textContent:label}), kind);
      kind.onchange = () => { b.kind = kind.value; if (b.kind === "choice") { b.choices = b.choices?.length ? b.choices : ["", ""]; b.answer = Number.isInteger(b.answer) ? b.answer : 0; } else b.answer = ""; syncBlanks(); refresh(); };
      if (b.kind === "choice") {
        const lines = el("textarea", {rows:3, value:(b.choices || []).join("\n"), "aria-label":label + "の選択肢（1行に1つ）", placeholder:"選択肢を1行に1つ（2〜6個）"});
        const pick = el("select", {"aria-label":label + "の正しい選択肢"});
        const fill = () => { pick.replaceChildren(...(b.choices || []).map((c, k) => el("option", {value:String(k), textContent:"①②③④⑤⑥"[k] + " " + c.slice(0, 20), selected:b.answer === k}))); };
        lines.oninput = () => { b.choices = lines.value.split("\n").slice(0, core.LIMITS.choices); if (b.answer >= b.choices.length) b.answer = 0; fill(); refresh(); };
        pick.onchange = () => { b.answer = Number(pick.value); refresh(); };
        fill();
        row.append(el("label", {className:"rv-field"}, el("span", {textContent:"選択肢（1行に1つ）"}), lines), el("label", {className:"rv-field"}, el("span", {textContent:"正答"}), pick));
      } else {
        const answer = el("input", {value:b.answer ?? "", inputMode:"decimal", maxLength:core.LIMITS.response, "aria-label":label + "の正答", placeholder:"例：-3、0.5"});
        answer.oninput = () => { b.answer = answer.value; refresh(); };
        row.append(el("label", {className:"rv-field"}, el("span", {textContent:"正答（整数・小数）"}), answer));
      }
      return row;
    }
    function refresh() {
      const c = current(), problems = core.check(c, meta());
      rightsRow.hidden = origin.value !== "original";
      preview.replaceChildren(); add(preview, el("span", {className:"eyebrow", textContent:"生徒の画面（表示確認）"}), questionView({title:title.value, format:c.format, stem:c.stem, blanks:c.blanks}, 0, {disabled:true}),
        c.solution.trim() ? el("details", {className:"rv-solution"}, el("summary", {textContent:"解説の表示"}), explain(c.solution)) : null);
      checks.replaceChildren(problems.length ? el("ul", {className:"rv-problems"}, problems.map(p => el("li", {textContent:p})))
        : el("p", {className:"rv-ok", textContent:"自動検査：問題なし（数値・選択肢・空欄の対応）。正答の数学的な正しさは先生が確認してください。"}));
      const saved = item?.id && item.hash && core.serialize(c) === item.content;
      approveBtn.hidden = !(item?.id && canEdit(item));
      approveBtn.disabled = !saved || problems.length > 0 || statusOf(item) === "approved";
      approveBtn.title = !saved ? "保存してから承認します" : "";
      tryBtn.disabled = problems.filter(p => !/題名|権限/.test(p)).length > 0;
    }
    insert.onclick = () => {
      if (state.format !== "guided") { state.format = "guided"; formats.querySelector('[value="guided"]').checked = true; }
      const next = core.LABELS[core.placeholders(stem.value).length];
      if (!next) return;
      const at = stem.selectionStart ?? stem.value.length;
      stem.value = stem.value.slice(0, at) + "{{" + next + "}}" + stem.value.slice(stem.selectionEnd ?? at);
      stem.focus(); syncBlanks(); refresh();
    };
    stem.oninput = () => { if (state.format === "guided") syncBlanks(); refresh(); };
    for (const input of [title, subject, scope, solution]) input.oninput = refresh;
    origin.onchange = refresh; rights.onchange = refresh;
    tryBtn.onclick = () => { try { previewItems([{id:item?.id || "preview", title:title.value || "（題名未入力）", content:current()}], 5); } catch (e) { alert(e.message); } };
    newBtn.onclick = () => { T.editing = null; renderTeacher(); };
    saveBtn.onclick = async () => {
      const c = current(), m = meta();
      if (!m.title) { note.textContent = "題名を入力してください。"; title.focus(); return; }
      if (m.origin === "original" && !m.rightsConfirmed) { note.textContent = "原題を使う場合は利用権限の確認が必要です。"; return; }
      saveBtn.disabled = true; note.textContent = "保存しています…";
      try {
        const text = core.serialize(c), hash = await core.digest(c);
        const sameContent = item?.id && item.content === text && item.origin === m.origin && item.rightsConfirmed === m.rightsConfirmed && item.format === c.format;
        const keepApproval = sameContent && statusOf(item) === "approved";
        const row = {title:m.title, subject:subject.value.trim(), scope:scope.value.trim(), format:c.format, origin:m.origin, rightsConfirmed:m.rightsConfirmed,
          content:text, hash, status:keepApproval ? "approved" : (item?.status === "archived" && sameContent ? "archived" : "draft"),
          approvedHash:keepApproval ? item.approvedHash : "", approvedBy:keepApproval ? item.approvedBy : "", updatedBy:uid(), updatedAt:FV().serverTimestamp()};
        if (item?.id) {
          // update() leaves createdBy / createdAt as stored (Rules require them unchanged).
          await db().collection("mpReviewItems").doc(item.id).update(row);
          const message = keepApproval ? "保存しました（問題の内容は変わっていないため承認を維持）。"
            : T.wasApproved ? "保存しました。内容を変更したため承認を外しました。もう一度確認して承認してください。"
            : "保存しました。内容を確認して「承認」を押すと配信できます。";
          localUpdate(item, {...row, updatedAt:new Date()});
          renderTeacher();
          T.host.querySelector(".rv-pane .rv-status").textContent = message;
          return;
        } else {
          const ref = db().collection("mpReviewItems").doc();
          await ref.set({...row, createdBy:uid(), createdAt:FV().serverTimestamp()});
          const created = {id:ref.id, ...row, createdBy:uid(), createdAt:new Date(), updatedAt:new Date()};
          T.items = [created, ...(T.items || [])];
          T.editing = created;
          renderTeacher();
          T.host.querySelector(".rv-pane .rv-status").textContent = "下書きを保存しました。内容を確認して「承認」を押すと配信できます。";
          return;
        }
      } catch (error) { note.textContent = "保存できませんでした（" + (error.code || error.message) + "）。"; }
      saveBtn.disabled = false; refresh();
    };
    approveBtn.onclick = () => approve(item, approveBtn);
    T.wasApproved = item ? statusOf(item) === "approved" : false;

    const readOnly = item?.id && !canEdit(item);
    add(pane,
      el("div", {className:"rv-edit-head"}, item?.id ? badge(item) : el("span", {className:"rv-badge is-draft", textContent:"新規"}),
        el("strong", {textContent:item?.id ? "問題の編集" : "新しい問題"}), item?.id ? newBtn : null),
      statusOf(item || {}) === "approved" ? el("p", {className:"rv-warn", textContent:"承認済みの問題です。問題文・空欄・正答・解説を変えて保存すると承認が外れます（題名・範囲だけの変更は承認を維持）。"}) : null,
      readOnly ? el("p", {className:"rv-warn", textContent:"他の先生の問題は編集できません。「複製」してから編集してください。"}) : null,
      el("div", {className:"rv-edit-grid"},
        el("div", {className:"rv-edit-form"},
          field("題名", title),
          el("div", {className:"rv-two"}, field("科目", subject), field("出題範囲", scope)),
          field("問題の出典", origin, "原題は利用権限を確認した場合のみ。写真・PDFなどの原資料はアップロードせず、内容を入力します。"), rightsRow,
          el("div", {className:"rv-field"}, el("span", {textContent:"形式"}), formats),
          field("問題文（数式は $...$、空欄は {{ア}}）", stem, "例：$\\frac{1}{2}$、$\\sqrt{3}$、$x^2$。分数・根号の答えは分子と分母などで空欄を分けます。"),
          el("div", {className:"rv-inline"}, insert, el("small", {textContent:"カーソル位置に次の空欄（ア→イ→ウ…）を入れます"})),
          el("div", {className:"rv-field"}, el("span", {textContent:"解答欄と正答"}), blanksBox),
          field("解説（模範解答）", solution, "「方針：」「途中式：」「答え：」で始まる行は見出しとして表示されます。")),
        el("div", {className:"rv-edit-side"}, preview, checks)),
      el("div", {className:"rv-actions"}, saveBtn, tryBtn, approveBtn), note);
    if (readOnly) pane.querySelectorAll("input,textarea,select").forEach(n => { n.disabled = true; }), saveBtn.disabled = true;
    syncBlanks(); refresh();
  }

  // Delivery -----------------------------------------------------------------------------------------
  function classes() {
    const list = window.MathPracticeStaff?.classes?.() || [];
    return list.filter(c => c.active);
  }
  function untilOptions() {
    const now = Date.now();
    const endOfDay = (() => { const d = new Date(new Date(now).toLocaleString("en-US", {timeZone:"Asia/Tokyo"})); const offset = now - d.getTime(); d.setHours(23, 59, 0, 0); return d.getTime() + offset; })();
    return [["today", "今日の23:59まで", endOfDay], ["60", "今から60分", now + 3600000], ["3d", "3日間", now + 3 * 86400000], ["7d", "7日間", now + 7 * 86400000]];
  }
  async function renderDeliver(pane) {
    pane.append(el("p", {className:"empty-state", textContent:"読み込み中…"}));
    let items;
    try { items = (await loadItems()).filter(i => statusOf(i) === "approved"); }
    catch { pane.replaceChildren(el("p", {className:"auth-error", textContent:"教材を読み込めませんでした。"})); return; }
    const list = classes();
    const classSel = el("select", {"aria-label":"配信先クラス"}, list.map(c => el("option", {value:c.id, textContent:c.name + (c.schoolYear ? "（" + c.schoolYear + "）" : ""), selected:c.id === window.MathPracticeStaff?.classId?.()})));
    const count = el("input", {type:"number", min:1, max:core.LIMITS.questions, value:T.count || core.DEFAULTS.questions, className:"rv-small", "aria-label":"問題数"});
    const minutes = el("input", {type:"number", min:1, max:core.LIMITS.minutes, value:T.minutes || core.DEFAULTS.minutes, className:"rv-small", "aria-label":"制限時間（分）"});
    const until = el("select", {"aria-label":"受付期間"}, untilOptions().map(([v, t]) => el("option", {value:v, textContent:t})));
    const title = el("input", {maxLength:core.LIMITS.title, placeholder:"空欄なら問題の題名をつなげます", "aria-label":"配信名"});
    const search = el("input", {type:"search", placeholder:"題名・範囲で絞り込み", "aria-label":"絞り込み"});
    const box = el("div", {className:"rv-pick-list"});
    const summary = el("p", {className:"rv-status", role:"status"});
    const send = el("button", {type:"button", className:"primary-button", textContent:"配信する"});
    const tryBtn = el("button", {type:"button", className:"secondary-button", textContent:"生徒画面でプレビュー"});
    T.picked = T.picked.filter(id => items.some(i => i.id === id));
    const limit = () => Math.max(1, Math.min(core.LIMITS.questions, Number(count.value) || core.DEFAULTS.questions));
    function draw() {
      const text = search.value.trim().toLowerCase();
      const rows = items.filter(i => !text || [i.title, i.subject, i.scope].join(" ").toLowerCase().includes(text));
      box.replaceChildren(...(rows.length ? rows.map(item => {
        const order = T.picked.indexOf(item.id);
        const cb = el("input", {type:"checkbox", checked:order >= 0, disabled:order < 0 && T.picked.length >= limit()});
        cb.onchange = () => { if (cb.checked) T.picked.push(item.id); else T.picked = T.picked.filter(id => id !== item.id); draw(); };
        const c = itemContent(item);
        return el("label", {className:"rv-pick" + (order >= 0 ? " is-picked" : "")}, cb, el("span", {className:"rv-pick-no", textContent:order >= 0 ? String(order + 1) : ""}),
          el("span", {}, el("strong", {textContent:item.title}), el("small", {textContent:[item.subject, item.scope, core.FORMATS[c.format], "解答欄 " + c.blanks.length].filter(Boolean).join("・")})));
      }) : [el("p", {className:"empty-state", textContent:items.length ? "該当する問題はありません。" : "承認済みの問題がありません。「教材一覧」で問題を作成・承認してください。"})]));
      const n = limit();
      summary.textContent = "選択 " + T.picked.length + " / " + n + "問・制限時間 " + (Number(minutes.value) || core.DEFAULTS.minutes) + "分" + (T.picked.length !== n ? "（問題数と同じ数を選んでください）" : "");
      send.disabled = !list.length || T.picked.length !== n;
      tryBtn.disabled = !T.picked.length;
    }
    count.oninput = () => { T.count = limit(); if (T.picked.length > limit()) T.picked.length = limit(); draw(); };
    minutes.oninput = () => { T.minutes = Number(minutes.value); draw(); };
    search.oninput = draw;
    const chosen = () => T.picked.map(id => items.find(i => i.id === id));
    tryBtn.onclick = () => { try { previewItems(chosen(), Math.max(1, Math.min(60, Number(minutes.value) || 5))); } catch (e) { alert(e.message); } };
    send.onclick = async () => {
      const classId = classSel.value, cls = list.find(c => c.id === classId);
      let built;
      const mins = Number(minutes.value);
      try { built = core.buildDelivery(chosen(), {minutes:mins, title:title.value.trim()}); } catch (e) { summary.textContent = e.message; return; }
      const end = untilOptions().find(o => o[0] === until.value)[2];
      if (!confirm((cls?.name || classId) + " に「" + built.public.title + "」（" + built.public.n + "問・" + mins + "分）を配信します。\n受付：" + fmt(end) + " まで\nよろしいですか？")) return;
      send.disabled = true; summary.textContent = "配信しています…";
      try {
        const id = crypto.randomUUID();
        const cref = db().collection("mpClasses").doc(classId);
        const batch = db().batch();
        batch.set(cref.collection("reviews").doc(id), {...built.public, from:FV().serverTimestamp(), until:TS().fromMillis(end), createdBy:uid(), createdAt:FV().serverTimestamp()});
        batch.set(cref.collection("reviewKeys").doc(id), {key:built.key, createdBy:uid()});
        await batch.commit();
        T.deliveries.delete(classId);
        T.picked = []; T.resultsClass = classId; T.tab = "results"; renderTeacher();
      } catch (error) { summary.textContent = "配信できませんでした（" + (error.code || error.message) + "）。承認後に内容が変わった問題がないか、担当クラスかを確認してください。"; send.disabled = false; }
    };
    pane.replaceChildren(); add(pane,
      list.length ? null : el("p", {className:"rv-warn", textContent:"配信できる担当クラスがありません（管理者に担当登録を依頼してください）。"}),
      el("div", {className:"rv-deliver-grid"},
        el("label", {className:"rv-field"}, el("span", {textContent:"配信先クラス"}), classSel),
        el("label", {className:"rv-field"}, el("span", {textContent:"問題数（初期値2）"}), count),
        el("label", {className:"rv-field"}, el("span", {textContent:"制限時間・分（初期値5）"}), minutes),
        el("label", {className:"rv-field"}, el("span", {textContent:"受付期間"}), until),
        el("label", {className:"rv-field rv-wide"}, el("span", {textContent:"配信名（任意）"}), title)),
      el("div", {className:"rv-toolbar"}, search),
      el("p", {className:"auth-note", textContent:"承認済みの問題だけが表示されます。選んだ順に出題します。答えは提出後（または受付終了後）にだけ生徒に表示されます。"}),
      box, summary, el("div", {className:"rv-actions"}, send, tryBtn),
      el("p", {className:"auth-note"}, "範囲を指定して既存の問題から出す「授業前5分チャレンジ」「単元確認テスト」は ",
        (() => { const b = el("button", {type:"button", className:"secondary-button compact", textContent:"範囲指定の配信設定"}); b.onclick = () => window.MathPracticeDashboard?.open("delivery"); return b; })(), " から設定できます。"));
    draw();
  }


  // ---- 教材から作成 / 写真から作成: deliveries that reference approved catalog questions -----------------------
  // Reads: the material page (1 read, cached on the device by content hash) and only the unit files of the
  // questions shown (1 read per unit, cached). A delivery is 1 write holding references only.
  const app = () => window.MathPracticeApp;
  const catalog = () => { const b = app()?.bank?.(); if (!b) throw Error("教材の目録をまだ読み込んでいません。少し待ってからもう一度お試しください。"); return b; };
  const scopeKey = () => "mp-review-scope:" + uid();
  // Catalog questions with bodies for a list of references, in order. Missing ones are reported, not skipped.
  async function resolveRefs(refs) {
    const bank = catalog();
    const scopes = [...new Map(refs.map(r => [r.s + "\u0000" + r.m, r])).values()];
    for (const r of scopes) await bank.load(r.s, r.m);
    return bank.questions(refs.map(r => r.q));
  }
  // {questions, key} of a bank delivery, as runAttempt and summarize expect them.
  async function bankContent(delivery) {
    const rows = await resolveRefs(core.bankRefs(delivery));
    if (rows.length !== delivery.n || rows.some(r => !r)) throw Error("配信した問題の一部が現在の教材にありません。");
    const parts = rows.map(core.fromBank);
    return {questions:parts.map(p => p.question), key:parts.map(p => ({...p.key, mathFormat:p.question.mathFormat}))};
  }
  const isBank = d => d?.source === "bank";

  function materialChoices() {
    const list = (app()?.materials?.() || []).filter(m => m.id && m.published);
    const subjects = [...new Set(list.map(m => m.subject || "（教科なし）"))];
    return {list, subjects};
  }
  // Subject → material selector (remembered on this device). onChange({subject, materialId}).
  function scopePicker(onChange) {
    const {list, subjects} = materialChoices();
    T.scope = T.scope || store.get(scopeKey());
    const subject = el("select", {"aria-label":"科目"}, subjects.map(x => el("option", {value:x, textContent:x, selected:T.scope?.subject === x})));
    const material = el("select", {"aria-label":"教材"});
    const fill = () => {
      const rows = list.filter(m => (m.subject || "（教科なし）") === subject.value);
      material.replaceChildren(...rows.map(m => el("option", {value:m.id, textContent:m.title + (m.published ? "" : "（非公開）"), selected:T.scope?.materialId === m.id})));
    };
    const changed = () => { T.scope = {subject:subject.value, materialId:material.value}; store.set(scopeKey(), T.scope); T.filter2 = {}; T.shown = null; T.browsing = false; onChange(T.scope); };
    subject.onchange = () => { fill(); changed(); };
    material.onchange = changed;
    fill();
    if (!T.scope || T.scope.subject !== subject.value || T.scope.materialId !== material.value) T.scope = {subject:subject.value, materialId:material.value};
    return {node:el("div", {className:"rv-deliver-grid"}, el("label", {className:"rv-field"}, el("span", {textContent:"科目"}), subject),
      el("label", {className:"rv-field"}, el("span", {textContent:"教材"}), material)), empty:!list.length};
  }
  async function loadScope(scope) {
    const meta = await catalog().load(scope.subject, scope.materialId);
    return meta.filter(q => q.published !== false && q.kind !== "原題");
  }
  const scopeError = error => error?.code === "missing-catalog-scope" ? "この教材の問題はまだ公開（目録に登録）されていません。" : (error?.message || "教材を読み込めませんでした。");

  // Questions picked for the next delivery (shared by both tabs): catalog rows with bodies.
  function trayAdd(rows) {
    for (const q of rows) if (q && !T.tray.some(x => x.id === q.id) && T.tray.length < core.LIMITS.questions) T.tray.push(q);
  }
  function questionCard(q, {picked, onToggle, extra} = {}) {
    const {question} = core.fromBank(q);
    const toggle = el("button", {type:"button", className:(picked ? "secondary-button" : "primary-button") + " compact", textContent:picked ? "外す" : "選ぶ"});
    toggle.onclick = () => onToggle(q);
    const head = el("div", {className:"rv-cand-head"}, el("small", {textContent:[core.unitName(q), q.kind, q.problemNumber].filter(Boolean).join("・")}), extra || null, toggle);
    const stem = math(q.text, "div", question.mathFormat);
    stem.classList.add("rv-cand-text");
    const choices = el("ul", {className:"rv-cand-choices"}, q.choices.map((c, k) => el("li", {}, el("span", {className:"rv-choice-no", textContent:"①②③④⑤⑥"[k] + " "}), math(c, "span", question.mathFormat))));
    return add(el("article", {className:"rv-cand" + (picked ? " is-picked" : "")}), head, stem, figure(question), choices);
  }

  // The tray and the delivery settings: class, number of questions (default 2), minutes (default 5), period.
  function renderTray(host, onChange) {
    const list = classes();
    const count = el("input", {type:"number", min:1, max:core.LIMITS.questions, value:T.count || core.DEFAULTS.questions, className:"rv-small", "aria-label":"問題数"});
    const minutes = el("input", {type:"number", min:1, max:core.LIMITS.minutes, value:T.minutes || core.DEFAULTS.minutes, className:"rv-small", "aria-label":"制限時間（分）"});
    const classSel = el("select", {"aria-label":"配信先クラス"}, list.map(c => el("option", {value:c.id, textContent:c.name + (c.schoolYear ? "（" + c.schoolYear + "）" : ""), selected:c.id === (T.trayClass || window.MathPracticeStaff?.classId?.())})));
    const until = el("select", {"aria-label":"受付期間"}, untilOptions().map(([v, t]) => el("option", {value:v, textContent:t})));
    const title = el("input", {maxLength:core.LIMITS.title, placeholder:"空欄なら単元名", "aria-label":"配信名"});
    const rows = el("ol", {className:"rv-tray-list"});
    const status = el("p", {className:"rv-status", role:"status"});
    const send = el("button", {type:"button", className:"primary-button", textContent:"配信する"});
    const tryBtn = el("button", {type:"button", className:"secondary-button", textContent:"生徒画面でプレビュー"});
    const clear = el("button", {type:"button", className:"secondary-button compact", textContent:"選択をすべて外す"});
    const limit = () => Math.max(1, Math.min(core.LIMITS.questions, Number(count.value) || core.DEFAULTS.questions));
    function draw() {
      rows.replaceChildren(...T.tray.map((q, i) => {
        const out = el("button", {type:"button", className:"secondary-button compact", textContent:"外す", "aria-label":"問" + (i + 1) + "を外す"});
        out.onclick = () => { T.tray.splice(i, 1); draw(); onChange?.(); };
        const text = q.mathFormat === "texlite1" ? window.MathPracticeMath.plain(q.text, "texlite1") : q.text;
        return el("li", {className:"rv-tray-row"}, el("span", {}, el("strong", {textContent:"問" + (i + 1) + " "}), el("small", {textContent:core.unitName(q)}),
          el("span", {className:"rv-tray-text", textContent:String(text).slice(0, 60)})), out);
      }));
      const n = limit();
      status.textContent = T.tray.length ? "選択 " + T.tray.length + " / " + n + "問・制限時間 " + (Number(minutes.value) || core.DEFAULTS.minutes) + "分" + (T.tray.length !== n ? "（問題数と同じ数を選んでください）" : "")
        : "問題が選ばれていません。上の一覧で「選ぶ」か「ランダムに選ぶ」を押してください。";
      send.disabled = !list.length || T.tray.length !== n;
      tryBtn.disabled = !T.tray.length; clear.hidden = !T.tray.length;
    }
    count.oninput = () => { T.count = limit(); draw(); onChange?.(); };
    minutes.oninput = () => { T.minutes = Number(minutes.value); draw(); };
    classSel.onchange = () => { T.trayClass = classSel.value; };
    clear.onclick = () => { T.tray = []; draw(); onChange?.(); };
    tryBtn.onclick = () => {
      try {
        const parts = T.tray.map(core.fromBank), mins = Math.max(1, Math.min(60, Number(minutes.value) || 5));
        runAttempt({delivery:{title:"プレビュー", minutes:mins, n:parts.length, questions:parts.map(p => p.question), until:Infinity}, preview:true,
          submit:async () => parts.map(p => ({...p.key, mathFormat:p.question.mathFormat}))});
      } catch (e) { alert(e.message); }
    };
    send.onclick = async () => {
      const classId = classSel.value, cls = list.find(c => c.id === classId), mins = Number(minutes.value);
      let built;
      try { built = core.buildBankDelivery(T.tray, {minutes:mins, title:title.value.trim()}); } catch (e) { status.textContent = e.message; return; }
      const end = untilOptions().find(o => o[0] === until.value)[2];
      if (!confirm((cls?.name || classId) + " に「" + built.title + "」（" + built.n + "問・" + mins + "分）を配信します。\n受付：" + fmt(end) + " まで\nよろしいですか？")) return;
      send.disabled = true; status.textContent = "配信しています…";
      try {
        const id = crypto.randomUUID();
        await db().collection("mpClasses").doc(classId).collection("reviews").doc(id)
          .set({...built, from:FV().serverTimestamp(), until:TS().fromMillis(end), createdBy:uid(), createdAt:FV().serverTimestamp()});
        T.deliveries.delete(classId);
        T.tray = []; T.resultsClass = classId; T.tab = "results"; dropPhoto(); renderTeacher();
      } catch (error) { status.textContent = "配信できませんでした（" + (error.code || error.message) + "）。担当クラスかを確認してください。"; send.disabled = false; }
    };
    host.replaceChildren(); add(host, el("h3", {className:"rv-tray-title", textContent:"配信する問題"}),
      list.length ? null : el("p", {className:"rv-warn", textContent:"配信できる担当クラスがありません（管理者に担当登録を依頼してください）。"}),
      rows, el("div", {className:"rv-deliver-grid"},
        el("label", {className:"rv-field"}, el("span", {textContent:"配信先クラス"}), classSel),
        el("label", {className:"rv-field"}, el("span", {textContent:"問題数（初期値2）"}), count),
        el("label", {className:"rv-field"}, el("span", {textContent:"制限時間・分（初期値5）"}), minutes),
        el("label", {className:"rv-field"}, el("span", {textContent:"受付期間"}), until),
        el("label", {className:"rv-field rv-wide"}, el("span", {textContent:"配信名（任意）"}), title)),
      status, el("div", {className:"rv-actions"}, send, tryBtn, clear),
      el("p", {className:"auth-note", textContent:"答え・解説・採点は登録済み教材のものをそのまま使います（4択）。配信には問題の参照だけを保存し、本文は複製しません。"}));
    draw();
    return {limit, redraw:draw};
  }

  async function renderBank(pane) {
    const picker = scopePicker(() => renderTeacher());
    if (picker.empty) { pane.append(el("p", {className:"empty-state", textContent:"教材がありません。"})); return; }
    const filters = el("div", {className:"rv-deliver-grid"});
    const info = el("p", {className:"auth-note", role:"status", textContent:"読み込み中…"});
    const tools = el("div", {className:"rv-actions"});
    const results = el("div", {className:"rv-cands"});
    const tray = el("section", {className:"rv-tray"});
    pane.append(picker.node, filters, info, tools, results, tray);
    let settings = null;
    const redrawCards = () => { const shown = T.shown || []; results.replaceChildren(...shown.map(q => questionCard(q, {picked:T.tray.some(x => x.id === q.id),
      onToggle:x => { const i = T.tray.findIndex(y => y.id === x.id); if (i >= 0) T.tray.splice(i, 1); else trayAdd([x]); settings.redraw(); redrawCards(); }}))); };
    settings = renderTray(tray, redrawCards);
    let meta;
    try { meta = await loadScope(T.scope); }
    catch (error) { info.textContent = scopeError(error); info.className = "rv-warn"; return; }
    if (!pane.isConnected) return;
    const tree = core.outline(meta), f = T.filter2;
    const sel = (label, value, options, key) => {
      const s = el("select", {"aria-label":label}, el("option", {value:"", textContent:"すべて"}), options.map(([v, t]) => el("option", {value:v, textContent:t, selected:value === v})));
      s.onchange = () => { f[key] = s.value; if (key === "chapter") { f.section = ""; f.subunit = ""; } if (key === "section") f.subunit = ""; f.family = ""; T.shown = null; renderTeacher(); };
      return el("label", {className:"rv-field"}, el("span", {textContent:label}), s);
    };
    const chapter = tree.find(c => c.name === f.chapter), section = chapter?.sections.find(x => x.name === f.section);
    const kinds = [...new Set(meta.map(q => q.kind).filter(Boolean))];
    const scoped = core.filterBank(meta, {...f, family:""});
    const families = core.groupFamilies(scoped);
    add(filters,
      sel("章", f.chapter, tree.map(c => [c.name, c.name + "（" + c.count + "）"]), "chapter"),
      sel("節", f.section, (chapter?.sections || []).map(x => [x.name, x.name + "（" + x.count + "）"]), "section"),
      sel("小単元", f.subunit, (section?.subunits || []).map(x => [x.name, x.name + "（" + x.count + "）"]), "subunit"),
      sel("出題形式", f.family, families.map(({key,representative:q,rows},i) => [key, [q.subunit || "形式", q.problemNumber || (i+1)].join(" ") + "（" + rows.length + "問）"]), "family"),
      kinds.length > 1 ? sel("種類", f.kind, kinds.map(k => [k, k]), "kind") : null);
    const pool = core.filterBank(meta, f);
    info.textContent = "条件に合う問題 " + pool.length + "問（全 " + meta.length + "問）。「ランダムに選ぶ」は異なる出題形式から選び、このクラスに最近配信した問題を後回しにします。";
    const random = el("button", {type:"button", className:"primary-button", textContent:"ランダムに選ぶ"});
    const browse = el("button", {type:"button", className:"secondary-button", textContent:"問題を見て選ぶ"});
    const more = el("button", {type:"button", className:"secondary-button compact", textContent:"さらに表示"});
    random.disabled = browse.disabled = !pool.length;
    const PAGE = 5;
    let browseOffset=0;
    async function show(rows, append, browsing) {
      tools.querySelectorAll("button").forEach(b => { b.disabled = true; });
      try {
        const bodies = (await catalog().questions(rows.map(q => q.id))).filter(core.bankUsable);
        if (!pane.isConnected) return;
        T.shown = append ? [...(T.shown || []), ...bodies] : bodies;
        redrawCards();
      } catch (error) { info.textContent = "問題を読み込めませんでした（" + (error.message || error.code) + "）。"; }
      tools.querySelectorAll("button").forEach(b => { b.disabled = false; });
      more.hidden = !(browsing && T.shown && browseOffset < pool.length);
      T.browsing = Boolean(browsing);
    }
    random.onclick = async () => {
      let recent = new Set();
      const classId = T.trayClass || window.MathPracticeStaff?.classId?.() || classes()[0]?.id;
      try { if (classId) for (const d of await deliveriesOf(classId)) for (const r of core.bankRefs(d)) recent.add(r.q); } catch {}
      const want = Math.max(0, settings.limit() - T.tray.length) || settings.limit();
      const chosen = core.pickRandom(pool.filter(q => !T.tray.some(x => x.id === q.id)), want, {exclude:recent});
      await show(chosen);
      if (pane.isConnected && T.shown && T.tray.length + T.shown.length <= settings.limit()) { trayAdd(T.shown); settings.redraw(); redrawCards(); }
    };
    browse.onclick = () => { browseOffset=Math.min(PAGE,pool.length); return show(pool.slice(0,browseOffset),false,true); };
    more.onclick = () => { const start=browseOffset; browseOffset=Math.min(pool.length,start+PAGE); return show(pool.slice(start,browseOffset),false,true); };
    more.textContent="次の候補";
    const types=el("section",{className:"rv-type-picker"});
    const search=el("input",{type:"search",placeholder:"単元・形式を検索","aria-label":"出題形式を検索"});
    const groupList=el("div",{className:"rv-type-list"});
    const prev=el("button",{type:"button",className:"secondary-button compact",textContent:"前の形式"});
    const next=el("button",{type:"button",className:"secondary-button compact",textContent:"次の形式"});
    let groupOffset=0;
    const groupPage=12;
    function groupsDraw(){
      const term=search.value.trim().toLowerCase();
      const rows=core.groupFamilies(pool).map((g,i)=>({...g,label:[g.representative.subunit||"形式",g.representative.problemNumber||String(i+1)].join(" ")}))
        .filter(g=>!term||g.label.toLowerCase().includes(term));
      const buttons=rows.slice(groupOffset,groupOffset+groupPage).map(g=>{
        const b=el("button",{type:"button",className:"secondary-button compact",textContent:g.label+"（"+g.rows.length+"問）"});
        b.onclick=async()=>{f.family=g.key;T.shown=null;T.browsing=false;renderTeacher();};
        return b;
      });
      groupList.replaceChildren(...buttons);prev.disabled=groupOffset===0;next.disabled=groupOffset+groupPage>=rows.length;
    }
    search.oninput=()=>{groupOffset=0;groupsDraw();};
    prev.onclick=()=>{groupOffset=Math.max(0,groupOffset-groupPage);groupsDraw();};
    next.onclick=()=>{groupOffset+=groupPage;groupsDraw();};
    if(!f.family){types.append(el("h3",{textContent:"出題形式から絞る"}),search,groupList,el("div",{className:"rv-actions"},prev,next)); tools.before(types);groupsDraw();}
    else {const preview=el("button",{type:"button",className:"secondary-button",textContent:"代表問題を表示"});preview.onclick=()=>{browseOffset=1;return show(pool.slice(0,1),false,true);};tools.append(preview);}
    const swap=el("button",{type:"button",className:"secondary-button compact",textContent:"候補を入れ替える"});
    swap.disabled=!pool.length;swap.onclick=()=>show(core.pickRandom(pool.filter(q=>!T.tray.some(x=>x.id===q.id)),5),false,false);
    tools.append(swap);
    more.hidden = true;
    tools.append(random, browse, more);
    if (T.shown) { redrawCards(); more.hidden = true; }
  }

  // 写真から作成: the photo stays on this device (object URL, revoked on leaving). The search uses the text the
  // teacher types (or a BB SPECTRA export), never the image itself, and no AI.
  function dropPhoto() { if (T.photo.url) URL.revokeObjectURL(T.photo.url); T.photo.url = null; T.photo.hash = null; T.photo.found = null; T.photo.advice = []; }
  // Results of the photo search that this device has already seen, by the hash of the photo: question IDs and scores only,
  // neither the photo nor the text that was read. The newest 30 stay.
  const foundKey = () => "mp-review-photos:" + uid();
  function keepFound(f) {
    const all = store.get(foundKey()) || {}, {read, ...row} = f;
    all[f.photo] = {...row, at:Date.now()};
    store.set(foundKey(), Object.fromEntries(Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 30)));
  }
  async function renderPhoto(pane) {
    const picker = scopePicker(() => { T.photo.results = null; renderTeacher(); });
    if (picker.empty) { pane.append(el("p", {className:"empty-state", textContent:"教材がありません。"})); return; }
    const P = T.photo, match = window.MathPracticeReviewMatch;
    const camera = el("input", {type:"file", accept:"image/*", capture:"environment", className:"rv-file", "aria-label":"問題の写真を撮る・選ぶ"});
    const json = el("input", {type:"file", accept:".json,application/json", className:"rv-file", "aria-label":"BB SPECTRA の解析結果（JSON）"});
    const photo = el("div", {className:"rv-photo"});
    const text = el("textarea", {rows:4, maxLength:6000, value:P.text, placeholder:"写真の問題文の主な部分（式・条件・何を求めるか）を入力します。例：x^3-2x^2+ax+6 が x-1 で割り切れるとき a を求めよ", "aria-label":"問題文（主要な部分）"});
    const method = el("input", {maxLength:300, value:P.explanation, placeholder:"任意：解き方（例：因数定理、判別式、相加相乗）", "aria-label":"解き方（任意）"});
    const problems = el("div", {className:"rv-actions"});
    const go = el("button", {type:"button", className:"primary-button", textContent:"似た問題を探す"});
    const status = el("p", {className:"rv-status", role:"status"});
    const results = el("div", {className:"rv-cands"});
    const tray = el("section", {className:"rv-tray"});
    const drawPhoto = () => photo.replaceChildren(...(P.url ? [el("img", {src:P.url, alt:"撮影した問題（この端末だけに表示）"}),
      ...(P.advice || []).map(a => el("p", {className:"rv-warn", textContent:a})),
      el("small", {textContent:"写真はこの端末の画面に表示するだけで、保存・送信しません。"})] : []));
    // Candidates of BB SPECTRA's photo search. A misread photo can only suggest a wrong question, never deliver one: every
    // candidate has to be confirmed next to the photo before it can be chosen, also when the search was sure.
    const found = el("div", {className:"rv-cands rv-found"});
    let drawing = 0;
    async function drawFound() {
      const f = P.found, turn = ++drawing; if (!f) { found.replaceChildren(); return; }
      const same = P.hash ? P.hash === f.photo : null, look = [];
      const rows = [], missing = [];
      for (const c of f.candidates) { try { const [q] = await resolveRefs([{s:c.subject, m:c.material, q:c.id}]); if (core.bankUsable(q)) rows.push([c, q]); else missing.push(c); } catch { missing.push(c); } }
      if (turn !== drawing || P.found !== f || !found.isConnected) return;
      found.replaceChildren();
      add(found, el("p", {className:f.confidence === "low" || same === false ? "rv-warn" : "auth-note", textContent:
        (same === false ? "表示中の写真と、この結果の写真は別のものです。" : "") + ({high:"写真とよく一致する問題が見つかりました。", check:"候補が見つかりました。写真と見比べて選んでください。", low:"確かな候補がありません。撮り直すか、問題文を入力して検索してください。"})[f.confidence]
        + (f.reasons.length ? "（" + f.reasons.join("・") + "）" : "")}));
      f.candidates.forEach(c => {
        const q = rows.find(([x]) => x === c)?.[1]; if (!q) return;
        const sure = P.sure ||= new Set(), key = f.photo + c.id, must = !sure.has(key), picked = T.tray.some(y => y.id === q.id);
        const card = questionCard(q, {picked, extra:el("span", {className:"rv-match", textContent:"写真との一致 " + Math.round(c.score * 100) + "％" + (c.numbers !== null && c.numbers < 1 ? "・数値の違いあり" : "")}),
          onToggle:x => { const k = T.tray.findIndex(y => y.id === x.id); if (k >= 0) T.tray.splice(k, 1); else trayAdd([x]); settings.redraw(); drawFound(); drawResults(); }});
        if (must && !picked) {
          const button = card.querySelector(".rv-cand-head button"), tick = el("input", {type:"checkbox"});
          button.disabled = true; tick.onchange = () => { button.disabled = !tick.checked; if (tick.checked) sure.add(key); else sure.delete(key); };
          card.append(el("label", {className:"rv-look"}, tick, " 写真と見比べて、この問題でよいことを確認しました"));
        }
        look.push(card);
      });
      add(found, look, missing.length ? el("p", {className:"auth-note", textContent:"候補のうち " + missing.length + "問は、公開中の教材にないため表示していません。"}) : null);
    }
    camera.onchange = async () => {
      dropPhoto(); const file = camera.files[0]; camera.value = "";
      if (!file) { drawPhoto(); drawFound(); return; }
      P.url = URL.createObjectURL(file); P.results = null; P.problems = []; P.text = text.value = ""; P.explanation = method.value = "";
      results.replaceChildren(); problems.replaceChildren(); drawPhoto(); drawFound();
      status.textContent = "写真を選択しました。BB SPECTRA の写真検索の結果を読み込むか、問題文を入力して検索してください。";
      const url = P.url, tools = window.MathPracticePhotoCheck;
      const [hash, advice] = await Promise.all([tools.digest(file).catch(() => null), tools.check(file).catch(() => [])]);
      if (P.url !== url) return;                      // another photo was chosen meanwhile
      P.hash = hash; P.advice = advice; drawPhoto();
      const kept = hash && (store.get(foundKey()) || {})[hash];
      if (kept) { P.found = match.reviewCandidates({...kept, schema:"bb/review-candidates/v1"}); status.textContent = "この写真は検索済みです。前回の候補を表示します。"; drawFound(); }
    };
    const drawProblems = () => problems.replaceChildren(...(P.problems || []).map(p => {
      const b = el("button", {type:"button", className:"secondary-button compact", textContent:p.label});
      b.onclick = () => { text.value = P.text = p.text.slice(0, 6000); method.value = P.explanation = p.explanation.slice(0, 300); };
      return b;
    }));
    json.onchange = async () => {
      const file = json.files[0]; json.value = "";
      if (!file) return;
      try {
        if (file.size > 2e6) throw Error("ファイルが大きすぎます（2MBまで）。");
        const raw = await file.text(), search = match.reviewCandidates(raw);
        if (search) {
          P.found = search; P.results = null; P.problems = []; results.replaceChildren(); problems.replaceChildren();
          if (search.read) text.value = P.text = search.read.replaceAll("[unreadable]", " ");
          keepFound(search); status.textContent = "写真検索の結果を読み込みました。"; await drawFound(); return;
        }
        P.results=null; P.found=null; drawFound(); results.replaceChildren(); P.problems = match.fromSpectra(raw);
        text.value = P.text = P.problems[0].text; method.value = P.explanation = P.problems[0].explanation.slice(0, 300);
        status.textContent = "BB SPECTRA の解析結果から " + P.problems.length + "問を読み取りました。対象の問題を選び、文面を確認してから検索してください。";
        drawProblems();
      } catch (error) { status.textContent = error instanceof SyntaxError ? "JSONを読み取れませんでした。" : error.message; }
    };
    text.oninput = () => { P.text = text.value; };
    method.oninput = () => { P.explanation = method.value; };
    let settings = null;
    const redraw = () => { drawResults(); drawFound(); };
    function drawResults() {
      const r = P.results;
      if (!r) { results.replaceChildren(); return; }
      const good = r.ranked.filter(x => x.score >= 20);
      const cards = r.ranked.map(x => questionCard(x.question, {picked:T.tray.some(y => y.id === x.question.id),
        extra:el("span", {className:"rv-match", title:"構造 " + x.structure + "％・文面 " + x.wording + "％", textContent:"一致 " + x.score + "％" + (x.reasons.length ? "（" + x.reasons.slice(0, 4).join("・") + "）" : "") + (x.siblings > 1 ? "・同じ形式 " + x.siblings + "問" : "")}),
        onToggle:q => { const i = T.tray.findIndex(y => y.id === q.id); if (i >= 0) T.tray.splice(i, 1); else trayAdd([q]); settings.redraw(); drawResults(); }}));
      const shortage = good.length < 3 ? el("div", {className:"rv-warn"}, "似た問題が十分に見つかりません（" + good.length + "件）。",
        "範囲を変えて探すか、「教材から作成」で単元を選んでください。",
        (() => { const b = el("button", {type:"button", className:"secondary-button compact", textContent:"教材から作成で「" + (r.units[0]?.subunit || "単元") + "」を開く"});
          b.onclick = () => { const u = r.units[0]; T.filter2 = u ? {chapter:u.chapter || "（章なし）", section:u.section || "（節なし）", subunit:u.subunit || "（小単元なし）"} : {}; T.shown = null; dropPhoto(); T.tab = "bank"; renderTeacher(); };
          return b; })()) : null;
      results.replaceChildren(); add(results, el("p", {className:"auth-note", textContent:"探した範囲：" + r.units.map(u => u.subunit || u.section).join("・") + "（" + r.searched + "問）。数式の形・解き方・問われ方の一致を優先し、文面の一致は少しだけ数えます。"}),
        shortage, cards, quantumPanel(r.units[0], good.length < 3));
    }
    // P2: no suitable question → a request file for BB QUANTUM (saved on this device, handed over by the teacher).
    function quantumPanel(unit, open) {
      const answer = el("input", {maxLength:300, placeholder:"例：12", "aria-label":"正答"});
      const sol = el("textarea", {rows:3, maxLength:10000, placeholder:"任意：模範解答・解き方", "aria-label":"模範解答"});
      const chapter = el("input", {maxLength:120, value:unit?.chapter || "", "aria-label":"章"});
      const subunit = el("input", {maxLength:120, value:unit?.subunit || "", "aria-label":"小単元"});
      const note = el("p", {className:"rv-status", role:"status"});
      const save = el("button", {type:"button", className:"secondary-button", textContent:"依頼ファイルを保存"});
      save.onclick = () => {
        const {row, problems} = match.quantumRequest({subject:T.scope?.subject, materialId:T.scope?.materialId, chapter:chapter.value, subunit:subunit.value,
          text:text.value, answer:answer.value, explanation:sol.value}, "mp-" + crypto.randomUUID().slice(0, 8));
        if (problems.length) { note.textContent = problems.join(" "); return; }
        const url = URL.createObjectURL(new Blob([JSON.stringify([row], null, 2)], {type:"application/json"}));
        const a = el("a", {href:url, download:"quantum-request-" + row.id + ".json"});
        document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
        note.textContent = "保存しました（原題ID " + row.id + "）。このファイルには問題文が含まれます。共有フォルダや公開の場所に置かないでください。";
      };
      return el("details", {className:"rv-quantum", open},
        el("summary", {textContent:"該当がないとき：BB QUANTUM で類題を作る"}),
        el("p", {className:"auth-note", textContent:"正答を入力して依頼ファイルを保存し、BB QUANTUM の教材取込で読み込みます。BB QUANTUM がテンプレートで類題・正答・解説を作り、独立に検証して教員承認待ちにします。承認された問題は Math Practice の取込ファイル（非公開で登録）で戻り、公開後に「教材から作成」で選べます。AI・有料APIは使いません。"}),
        match.QUANTUM_SUBJECTS.includes(T.scope?.subject) ? null : el("p", {className:"rv-warn", textContent:"BB QUANTUM の教材取込は現在 " + match.QUANTUM_SUBJECTS.join("・") + " だけに対応しています。この科目は「教材一覧」で自作問題として下書きを作れます。"}),
        el("div", {className:"rv-deliver-grid"}, el("label", {className:"rv-field"}, el("span", {textContent:"章"}), chapter),
          el("label", {className:"rv-field"}, el("span", {textContent:"小単元"}), subunit),
          el("label", {className:"rv-field"}, el("span", {textContent:"正答（必須）"}), answer)),
        el("label", {className:"rv-field rv-wide"}, el("span", {textContent:"模範解答（任意）"}), sol), el("div", {className:"rv-actions"}, save), note);
    }
    go.onclick = async () => {
      const query = text.value.trim();
      if (query.length < 4) { status.textContent = "問題文（式や条件）を入力してください。"; return; }
      go.disabled = true; status.textContent = "探しています…";
      try {
        const meta = await loadScope(T.scope);
        const units = match.rankUnits(query + " " + method.value, meta, 6);
        const keys = new Set(units.map(u => u.key));
        const ids = meta.filter(q => keys.has(JSON.stringify([q.chapter || "", q.section || "", q.subunit || ""]))).slice(0, 240).map(q => q.id);
        const bodies = (await catalog().questions(ids)).filter(core.bankUsable);
        P.results = {units, searched:bodies.length, ranked:match.rank(query, bodies, {explanation:method.value, limit:5})};
        status.textContent = "";
        drawResults();
      } catch (error) { status.textContent = scopeError(error); }
      go.disabled = false;
    };
    pane.append(el("p", {className:"auth-note", textContent:"写真またはSPECTRA解析JSON → 文面の確認 → 類題選択・配信"}),
      el("div", {className:"rv-photo-input"}, el("label", {className:"rv-field"}, el("span", {textContent:"写真（この端末だけで表示）"}), camera),
        el("label", {className:"rv-field"}, el("span", {textContent:"BB SPECTRA の写真検索・解析結果（任意）"}), json)),
      photo, problems, picker.node, el("label", {className:"rv-field rv-wide"}, el("span", {textContent:"問題文（式・条件・求めるもの）"}), text),
      el("label", {className:"rv-field rv-wide"}, el("span", {textContent:"解き方（任意）"}), method), el("div", {className:"rv-actions"}, go), status, found, results, tray);
    settings = renderTray(tray, redraw);
    drawPhoto(); drawProblems(); drawResults(); drawFound();
  }

  // Results ------------------------------------------------------------------------------------------
  async function deliveriesOf(classId, force) {
    if (!force && T.deliveries.has(classId)) return T.deliveries.get(classId);
    const snap = await db().collection("mpClasses").doc(classId).collection("reviews").orderBy("createdAt", "desc").limit(10).get({source:"server"});
    const rows = snap.docs.map(d => ({id:d.id, ...d.data()}));
    T.deliveries.set(classId, rows);
    return rows;
  }
  async function renderResults(pane) {
    const list = window.MathPracticeStaff?.classes?.() || [];
    const classId = T.resultsClass || window.MathPracticeStaff?.classId?.() || list[0]?.id;
    const classSel = el("select", {"aria-label":"クラス"}, list.map(c => el("option", {value:c.id, textContent:c.name, selected:c.id === classId})));
    const reload = el("button", {type:"button", className:"secondary-button compact", textContent:"再読み込み"});
    const host = el("div", {className:"rv-deliveries"}, el("p", {className:"empty-state", textContent:"読み込み中…"}));
    const detail = el("div", {className:"rv-detail"});
    classSel.onchange = () => { T.resultsClass = classSel.value; renderTeacher(); };
    reload.onclick = () => { T.deliveries.delete(classSel.value); renderTeacher(); };
    pane.append(el("div", {className:"rv-toolbar"}, el("label", {className:"rv-field"}, el("span", {textContent:"クラス"}), classSel), reload), host, detail);
    if (!classId) { host.replaceChildren(el("p", {className:"empty-state", textContent:"担当クラスがありません。"})); return; }
    let rows;
    try { rows = await deliveriesOf(classId); }
    catch (error) { host.replaceChildren(el("p", {className:"auth-error", textContent:"配信を読み込めませんでした（" + (error.code || error.message) + "）。"})); return; }
    if (!rows.length) { host.replaceChildren(el("p", {className:"empty-state", textContent:"このクラスへの5min Reviewの配信はまだありません。"})); return; }
    host.replaceChildren(...rows.map(d => {
      const open = ms(d.until) > Date.now();
      const show = el("button", {type:"button", className:"primary-button compact", textContent:"結果を見る"});
      const stop = el("button", {type:"button", className:"secondary-button compact", textContent:"受付を終了"});
      show.onclick = () => showResults(detail, classId, d);
      stop.hidden = !open;
      stop.onclick = async () => {
        if (!confirm("「" + d.title + "」の受付を今すぐ終了します。終了後は生徒全員が答えと解説を見られます。")) return;
        stop.disabled = true;
        try { await db().collection("mpClasses").doc(classId).collection("reviews").doc(d.id).update({until:FV().serverTimestamp()}); d.until = new Date(); renderTeacher(); }
        catch (error) { alert("終了できませんでした（" + (error.code || error.message) + "）。"); stop.disabled = false; }
      };
      return el("article", {className:"rv-delivery"},
        el("div", {}, el("span", {className:"rv-badge is-" + (open ? "approved" : "archived"), textContent:open ? "受付中" : "終了"}), " ", el("strong", {textContent:d.title}),
          el("small", {textContent:(isBank(d) ? "登録教材・" : "") + d.n + "問・" + d.minutes + "分・配信 " + fmt(d.createdAt) + "・受付 " + fmt(d.until) + " まで"})),
        el("div", {className:"rv-row-actions"}, show, stop));
    }));
  }
  async function showResults(detail, classId, d) {
    detail.replaceChildren(el("p", {className:"empty-state", textContent:"結果を読み込み中…"}));
    try {
      const cref = db().collection("mpClasses").doc(classId);
      // Bank deliveries: the key comes from the catalog (device cache), teacher items: from reviewKeys.
      const [keyed, subs] = await Promise.all([isBank(d) ? bankContent(d) : cref.collection("reviewKeys").doc(d.id).get({source:"server"}).then(x => ({key:JSON.parse(x.data()?.key || "[]")})),
        db().collection("mpReviewSubmissions").where("classId", "==", classId).where("deliveryId", "==", d.id).limit(100).get({source:"server"})]);
      const key = keyed.key;
      if (keyed.questions) d = {...d, questions:keyed.questions};
      const rosterSize = window.MathPracticeStaff?.rosterCount?.(classId) ?? null;
      const sum = core.summarize(key, subs.docs.map(s => s.data()), rosterSize);
      const nameOf = s => window.MathPracticeStaff?.nameOf?.(s.uid) || "";
      const blankTable = el("div", {className:"rv-rates"}, sum.blanks.flatMap((qs, i) => qs.map(b => el("div", {className:"rv-rate"},
        el("span", {className:"rv-chip", textContent:"問" + (i + 1) + (d.questions[i]?.format === "final" ? " 答え" : " " + b.label)}),
        el("span", {className:"rv-bar"}, el("span", {style:"width:" + (b.rate ?? 0) + "%"})),
        el("strong", {textContent:b.rate === null ? "—" : b.rate + "%"}),
        el("small", {textContent:"正" + b.correct + "・誤" + b.incorrect + "・未" + b.blank + (b.commonWrong.length ? "　多い誤答：" + b.commonWrong.map(([v, n]) => (key[i].blanks[qs.indexOf(b)].kind === "choice" ? "①②③④⑤⑥"[Number(v)] || v : v) + "（" + n + "）").join("、") : "")})))));
      const header = el("tr", {}, el("th", {textContent:"番号"}), el("th", {textContent:"氏名"}),
        d.questions.flatMap((q, i) => q.blanks.map(b => el("th", {textContent:(i + 1) + (q.format === "final" ? "" : b.label)}))), el("th", {textContent:"正解"}));
      const body = sum.students.map(s => el("tr", {}, el("td", {textContent:s.seat ?? "—"}), el("td", {textContent:nameOf(s)}),
        s.graded.flatMap(g => g.blanks.map(b => el("td", {className:"is-" + b.status, title:b.response, textContent:{correct:"〇", incorrect:"×", blank:"−"}[b.status]}))),
        el("td", {textContent:s.correct + "/" + s.total})));
      detail.replaceChildren(el("h3", {textContent:d.title}),
        el("p", {className:"rv-score", textContent:"提出 " + sum.submitted + "人" + (sum.notSubmitted === null ? "" : "・未提出 " + sum.notSubmitted + "人（名簿の登録数から）")}),
        el("h4", {textContent:"空欄別の正答率"}), blankTable,
        el("h4", {textContent:"生徒別（〇 正解・× 誤り・− 未回答）"}),
        sum.students.length ? el("div", {className:"rv-table-wrap"}, el("table", {className:"rv-table"}, el("thead", {}, header), el("tbody", {}, body))) : el("p", {className:"empty-state", textContent:"まだ提出はありません。"}),
        el("details", {className:"rv-solution"}, el("summary", {textContent:"問題と解説を表示"}), resultView(d.questions, key, d.questions.map(q => q.blanks.map(() => "")))));
    } catch (error) {
      detail.replaceChildren(el("p", {className:"auth-error", textContent:"結果を読み込めませんでした（" + (error.code || error.message) + "）。"}));
    }
  }

  // ---- Student -------------------------------------------------------------------------------------
  const S = {state:null, loading:null};
  const runKey = id => "mp-review-run:" + uid() + ":" + id;
  const doneKey = id => "mp-review-done:" + uid() + ":" + id;
  const histKey = id => "mp-review-hist:" + uid() + ":" + id;
  async function studentState(force) {
    const classId = session?.profile?.classId;
    if (!classId || session.preview) return {none:true};
    if (S.state && !force) return S.state;
    if (S.loading) return S.loading;
    S.loading = (async () => {
      const snap = await db().collection("mpClasses").doc(classId).collection("reviews").orderBy("until", "desc").limit(1).get({source:"server"});
      const doc = snap.docs[0];
      if (!doc) return {none:true};
      const delivery = {id:doc.id, ...doc.data()};
      const open = ms(delivery.until) > Date.now();
      let submitted = Boolean(store.get(doneKey(delivery.id)));
      if (open && !submitted) {
        const sub = await db().collection("mpReviewSubmissions").doc(delivery.id + "_" + uid()).get({source:"server"});
        submitted = sub.exists;
        if (submitted) store.set(doneKey(delivery.id), {answers:sub.data().answers});
      }
      return {delivery, open, submitted};
    })().then(s => { S.state = s; return s; }).finally(() => { S.loading = null; });
    return S.loading;
  }
  async function fetchKey(classId, deliveryId) {
    const snap = await db().collection("mpClasses").doc(classId).collection("reviewKeys").doc(deliveryId).get({source:"server"});
    return JSON.parse(snap.data().key);
  }
  // Bank deliveries carry references only: questions and key come from the catalog the student already uses
  // for practice (same unit files, cached on the device), so they cost no extra Firestore reads after the first.
  async function withQuestions(d) {
    if (!isBank(d)) return {delivery:d, key:null};
    const content = await bankContent(d);
    return {delivery:{...d, questions:content.questions}, key:content.key};
  }
  function studentCard() {
    let card = $("student-review-card");
    if (card) return card;
    const grid = document.querySelector("#student-view > .student-modes, #student-view .material-grid.student-modes");
    if (!grid) return null;
    card = el("article", {id:"student-review-card", className:"material-card student-mode rv-student-card"},
      el("span", {className:"material-tag", textContent:"確認中"}), el("span", {className:"student-mode-label", textContent:"00 / CLASS"}),
      el("h3", {textContent:"先生の5min Review"}), el("p", {textContent:"先生が配信した問題に挑戦"}),
      el("button", {type:"button", className:"primary-button", textContent:"確認中", disabled:true}),
      el("button", {type:"button", className:"back-link rv-history-link", textContent:"これまでの結果"}));
    grid.prepend(card);
    card.querySelector(".rv-history-link").onclick = openHistory;
    return card;
  }
  async function renderStudent() {
    if (session?.viewRole !== "student") return;
    const card = studentCard();
    if (!card) return;
    const tag = card.querySelector(".material-tag"), button = card.querySelector(".primary-button");
    if (session.preview) {
      tag.textContent = "教員の試用"; button.disabled = true; button.textContent = "教員画面でプレビュー";
      card.querySelector("p").textContent = "教員は「5min Review」の教材作成画面から生徒画面を確認できます。";
      return;
    }
    const current = session;
    let s;
    try { s = await studentState(); }
    catch { tag.textContent = "読み込めません"; button.disabled = false; button.textContent = "再読み込み"; button.onclick = () => { S.state = null; renderStudent(); }; return; }
    if (current !== session) return;
    if (s.none || (!s.open && !s.submitted && !s.delivery)) { $("student-tasks")?.querySelector(".rv-task")?.remove(); window.MathPracticeDashboard?.refreshTasks?.(); tag.textContent = "配信なし"; button.disabled = true; button.textContent = "配信なし"; return; }
    const d = s.delivery;
    card.querySelector("p").textContent = d.title + "（" + d.n + "問・" + d.minutes + "分）";
    if (s.submitted) { tag.textContent = "提出済み"; button.disabled = false; button.textContent = "結果を見る"; button.onclick = () => openResult(d); }
    else if (s.open) { tag.textContent = "受付中 " + fmt(d.until) + "まで"; button.disabled = false; button.textContent = store.get(runKey(d.id)) ? "続きから" : "挑戦する"; button.onclick = () => startAttempt(d); }
    else { tag.textContent = "受付終了"; button.disabled = false; button.textContent = "答えを見る"; button.onclick = () => openResult(d); }
    renderTask(s);
  }
  function renderTask(s) {
    const host = $("student-tasks");
    if (!host) return;
    host.querySelector(".rv-task")?.remove();
    if (!s?.delivery || !s.open) {window.MathPracticeDashboard?.refreshTasks?.();return;}
    const row = el("button", {type:"button", className:"task task-action rv-task" + (s.submitted ? " is-done" : "")}, el("span", {className:"task-kind", textContent:"先生の5min"}),
      el("strong", {textContent:s.delivery.title}), el("small", {textContent:s.submitted ? "提出済み" : s.delivery.n + "問・" + s.delivery.minutes + "分・" + fmt(s.delivery.until) + "まで"}), el("span", {className:"task-cta", textContent:s.submitted ? "結果を見る →" : "取り組む →"}));
    row.onclick = () => s.submitted ? openResult(s.delivery) : startAttempt(s.delivery);
    host.querySelector(".auth-note")?.remove();
    host.prepend(row);
  }
  async function startAttempt(raw) {
    if (store.get(doneKey(raw.id))) return openResult(raw);
    let d, bankKey;
    try { ({delivery:d, key:bankKey} = await withQuestions(raw)); }
    catch (error) { alert("問題を読み込めませんでした（" + (error.message || error.code) + "）。通信を確認して、もう一度押してください。"); return; }
    const saved = store.get(runKey(d.id)) || {startedAt:Date.now(), values:[]};
    if (!store.get(runKey(d.id)) && !confirm("「" + d.title + "」を始めます。制限時間は " + d.minutes + " 分で、時間になると自動で提出されます。提出は1回だけです。")) return;
    store.set(runKey(d.id), saved);
    const classId = session.profile.classId;
    runAttempt({delivery:{...d, until:ms(d.until) + 60000}, startedAt:saved.startedAt, values:saved.values,
      onSave:values => store.set(runKey(d.id), {startedAt:saved.startedAt, values}),
      submit:async (values, elapsed) => {
        const answers = core.encodeResponses(d, values);
        const ref = db().collection("mpReviewSubmissions").doc(d.id + "_" + uid());
        let fresh = true;
        try {
          await ref.set({uid:uid(), classId, deliveryId:d.id, title:d.title, seat:session.profile.number, answers, elapsedMs:Math.round(Math.min(elapsed, 3660000)), submittedAt:FV().serverTimestamp()});
        } catch (error) {
          // A resend after a lost reply finds the first submission already stored.
          const existing = await ref.get({source:"server"}).catch(() => null);
          if (!existing?.exists) throw error;
          fresh = false;
        }
        store.set(doneKey(d.id), {answers}); store.del(runKey(d.id));
        if (S.state?.delivery?.id === d.id) S.state.submitted = true;
        // Catalog questions: the answers also join the learning history (苦手克服・カルテ), once per delivery.
        // Not when the submission was already stored (another device or a lost reply): no double records.
        if (bankKey && fresh && !store.get(histKey(d.id))) {
          try {
            const rows = core.historyRows(d.id, d.questions, core.decodeResponses(answers)).map((r, i) => ({...r,
              questionText:window.MathPracticeMath.plain(d.questions.find(q => q.id === r.questionId)?.stem || "", "texlite1").slice(0, 200)}));
            window.MathPracticeRecordReview?.(rows);
            store.set(histKey(d.id), 1);
          } catch {}
        }
        if (bankKey) return bankKey;
        try { return await fetchKey(classId, d.id); } catch { return null; }
      },
      onClose:() => renderStudent()});
  }
  async function openResult(raw) {
    try {
      const {delivery:d, key:bankKey} = await withQuestions(raw);
      const done = store.get(doneKey(d.id));
      let answers = done?.answers;
      if (!answers) {
        const sub = await db().collection("mpReviewSubmissions").doc(d.id + "_" + uid()).get({source:"server"});
        answers = sub.exists ? sub.data().answers : "[]";
        if (sub.exists) store.set(doneKey(d.id), {answers});
      }
      const key = bankKey || await fetchKey(session.profile.classId, d.id);
      runAttempt({delivery:{...d, until:ms(d.until)}, values:core.decodeResponses(answers), showResult:key, submit:async () => key});
    } catch (error) {
      alert(error.code === "permission-denied" ? "答えと解説は、提出後か受付終了の2分後から見られます。" : "結果を表示できませんでした（" + (error.code || error.message) + "）。");
    }
  }
  async function openHistory() {
    if (session?.preview || !session?.profile?.classId) return;
    const dialog = el("dialog", {className:"rv-run"});
    const close = el("button", {type:"button", className:"secondary-button compact", textContent:"閉じる"});
    const body = el("div", {}, el("p", {className:"empty-state", textContent:"読み込み中…"}));
    dialog.append(el("div", {className:"rv-run-head"}, el("h2", {textContent:"5min Review の記録"}), close), body);
    close.onclick = () => dialog.close();
    dialog.addEventListener("close", () => dialog.remove(), {once:true});
    document.body.append(dialog); dialog.showModal();
    try {
      const snap = await db().collection("mpReviewSubmissions").where("uid", "==", uid()).limit(30).get({source:"server"});
      const rows = snap.docs.map(d => d.data()).sort((a, b) => ms(b.submittedAt) - ms(a.submittedAt));
      body.replaceChildren(...(rows.length ? rows.map(r => {
        const b = el("button", {type:"button", className:"secondary-button compact", textContent:"答え合わせを見る"});
        b.onclick = async () => {
          b.disabled = true;
          try {
            if (r.classId !== session.profile.classId) throw Error("以前のクラスの記録です");
            const doc = await db().collection("mpClasses").doc(r.classId).collection("reviews").doc(r.deliveryId).get({source:"server"});
            dialog.close();
            openResult({id:r.deliveryId, ...doc.data()});
          } catch (error) { b.disabled = false; alert("表示できませんでした（" + (error.message || error.code) + "）。"); }
        };
        return el("div", {className:"history-row"}, el("div", {}, el("strong", {textContent:r.title || "5min Review"}), el("small", {textContent:"提出 " + fmt(r.submittedAt)})), b);
      }) : [el("p", {className:"empty-state", textContent:"まだ記録がありません。"})]));
    } catch (error) { body.replaceChildren(el("p", {className:"auth-error", textContent:"読み込めませんでした（" + (error.code || error.message) + "）。"})); }
  }

  // ---- Wiring ----------------------------------------------------------------------------------------
  window.addEventListener("mathpractice-authenticated", event => {
    session = event.detail;
    T.items = null; T.deliveries.clear(); T.editing = null; T.tab = "list"; T.picked = [];
    S.state = null;
    if (session.viewRole === "student") setTimeout(renderStudent, 0);
  });
  window.addEventListener("mathpractice-access-revoked", () => { session = null; T.items = null; S.state = null; $("student-review-card")?.remove(); });
  document.addEventListener("click", event => {
    const entry = event.target.closest("#teacher-review-studio, [data-review-tab]");
    if (entry) {
      if (!isStaff()) return;
      if (T.tab === "photo") dropPhoto();
      T.tab = entry.dataset.reviewTab || "list";
      window.MathPracticeDashboard?.open("review");
      openTeacher($("teacher-review-host"));
    }
  });

  // The student home is redrawn by app.js after each practice (dashboard.js); keep the card and task in step.
  const dashboard = window.MathPracticeDashboard;
  if (dashboard?.renderStudentHome) {
    const base = dashboard.renderStudentHome;
    dashboard.renderStudentHome = function () { base.apply(this, arguments); if (session?.viewRole === "student") renderStudent(); };
  }

  window.MathPracticeReviewStudio = {openTeacher, renderStudent, previewItems, refreshStudentTasks:async()=>{if(session?.viewRole!=="student"||session.preview)return;S.state=null;await renderStudent();}, _state:{T, S}};
})();
