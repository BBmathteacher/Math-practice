// 5min Review studio (teacher) and class review (student).
// Teacher: write items (problem, formulas, blanks, answers, solution) → save as draft → automatic checks →
// student-screen preview → approve → choose approved items and deliver to a class → see results.
// Student: the class's current delivery, a timed attempt (number and choice input), submission, then marks
// and solutions. Firestore traffic is on demand only: no realtime listeners, no polling.
//   teacher: item list 1 query (≤100 docs, cached for the session), each save 1 write, delivery 1 batch (2 writes),
//            results 1 query (≤100 docs) + 1 key read, on request.
//   student: 1 query at sign-in (+1 get while a delivery is open), 1 write to submit, 1 read for the key.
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
  const math = (text, tag = "span") => { const n = el(tag, {className:"rv-math"}); n.innerHTML = window.MathPracticeMath.render(text, "texlite1"); return n; };
  const explain = text => { const n = el("div", {className:"rv-solution-body"}); n.innerHTML = window.MathPracticeMath.explanation(text, "texlite1"); return n; };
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
      else stem.append(math(part.text));
    }
    box.append(stem);
    const sheet = el("div", {className:"rv-sheet", role:"group", "aria-label":"問" + (index + 1) + "の解答欄"});
    q.blanks.forEach((b, j) => {
      const name = q.format === "final" ? "答え" : b.label;
      const current = values?.[j] ?? "";
      if (b.kind === "choice") {
        const group = el("div", {className:"rv-choices", role:"radiogroup", "aria-label":name});
        b.choices.forEach((choice, k) => {
          const input = el("input", {type:"radio", name:"rv-" + index + "-" + j + "-" + Math.random().toString(36).slice(2, 6), value:String(k), checked:current === String(k), disabled});
          input.addEventListener("change", () => onInput?.(j, String(k)));
          group.append(el("label", {className:"rv-choice"}, input, el("span", {className:"rv-choice-no", textContent:"①②③④⑤⑥"[k]}), math(choice)));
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
    const wrap = el("div", {className:"rv-results"}, el("p", {className:"rv-score", textContent:"正解 " + ok + " / " + total + " 欄"}));
    questions.forEach((q, i) => {
      const section = questionView(q, i, {values:responses[i], disabled:true});
      const list = el("ul", {className:"rv-marks"});
      graded[i].blanks.forEach(b => {
        const show = v => b.kind === "choice" ? (v === "" || v === null || v === undefined ? "—" : "①②③④⑤⑥"[Number(v)] || "—") : (v || "—");
        list.append(el("li", {className:"rv-mark is-" + b.status},
          el("span", {className:"rv-mark-sign", textContent:{correct:"〇", incorrect:"×", blank:"未"}[b.status]}),
          el("span", {className:"rv-chip", textContent:q.format === "final" ? "答え" : b.label}),
          el("span", {textContent:"あなた " + show(b.response) + "　正答 "}),
          b.kind === "choice" ? el("span", {}, "①②③④⑤⑥"[b.answer], " ", math(b.choices[b.answer])) : el("strong", {textContent:show(b.answer)})));
      });
      section.append(list, el("details", {className:"rv-solution", open:true}, el("summary", {textContent:"解説"}), explain(key[i].solution)));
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
  const T = {host:null, items:null, loading:null, tab:"list", editing:null, filter:{mine:false, status:"active", text:""}, picked:[], deliveries:new Map()};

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
    const names = [["list", "教材一覧"], ["edit", T.editing?.id ? "編集" : "新規作成"], ["deliver", "クラス配信"], ["results", "配信と結果"]];
    return el("div", {className:"rv-tabs", role:"tablist"}, names.map(([k, label]) => {
      const b = el("button", {type:"button", role:"tab", className:"tab-button" + (T.tab === k ? " active" : ""), "aria-selected":String(T.tab === k), textContent:label});
      b.onclick = () => { T.tab = k; renderTeacher(); };
      return b;
    }));
  }
  function renderTeacher() {
    const view = el("div", {className:"rv-studio"});
    view.append(el("p", {className:"auth-note rv-lead", textContent:"問題文・数式・正答・解説を入力して教材を作り、承認した問題だけをクラスに配信します。原資料（写真・PDF）は保存・公開しません。"}), tabs());
    const pane = el("div", {className:"rv-pane"});
    view.append(pane);
    T.host.replaceChildren(view);
    ({list:renderList, edit:renderEditor, deliver:renderDeliver, results:renderResults}[T.tab])(pane);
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
          el("small", {textContent:d.n + "問・" + d.minutes + "分・配信 " + fmt(d.createdAt) + "・受付 " + fmt(d.until) + " まで"})),
        el("div", {className:"rv-row-actions"}, show, stop));
    }));
  }
  async function showResults(detail, classId, d) {
    detail.replaceChildren(el("p", {className:"empty-state", textContent:"結果を読み込み中…"}));
    try {
      const cref = db().collection("mpClasses").doc(classId);
      const [keySnap, subs] = await Promise.all([cref.collection("reviewKeys").doc(d.id).get({source:"server"}),
        db().collection("mpReviewSubmissions").where("classId", "==", classId).where("deliveryId", "==", d.id).limit(100).get({source:"server"})]);
      const key = JSON.parse(keySnap.data()?.key || "[]");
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
    let s;
    try { s = await studentState(); }
    catch { tag.textContent = "読み込めません"; button.disabled = false; button.textContent = "再読み込み"; button.onclick = () => { S.state = null; renderStudent(); }; return; }
    if (s.none || (!s.open && !s.submitted && !s.delivery)) { tag.textContent = "配信なし"; button.disabled = true; button.textContent = "配信なし"; return; }
    const d = s.delivery;
    card.querySelector("p").textContent = d.title + "（" + d.n + "問・" + d.minutes + "分）";
    if (s.submitted) { tag.textContent = "提出済み"; button.disabled = false; button.textContent = "結果を見る"; button.onclick = () => openResult(d); }
    else if (s.open) { tag.textContent = "受付中 " + fmt(d.until) + "まで"; button.disabled = false; button.textContent = store.get(runKey(d.id)) ? "続きから" : "挑戦する"; button.onclick = () => startAttempt(d); }
    else { tag.textContent = "受付終了"; button.disabled = false; button.textContent = "答えを見る"; button.onclick = () => openResult(d); }
    renderTask(s);
  }
  function renderTask(s) {
    const host = $("student-tasks");
    if (!host || !s?.delivery || !s.open) return;
    host.querySelector(".rv-task")?.remove();
    const row = el("div", {className:"task rv-task" + (s.submitted ? " is-done" : "")}, el("span", {className:"task-kind", textContent:"先生の5min"}),
      el("strong", {textContent:s.delivery.title}), el("small", {textContent:s.submitted ? "提出済み" : s.delivery.n + "問・" + s.delivery.minutes + "分・" + fmt(s.delivery.until) + "まで"}));
    host.querySelector(".auth-note")?.remove();
    host.prepend(row);
  }
  function startAttempt(d) {
    if (store.get(doneKey(d.id))) return openResult(d);
    const saved = store.get(runKey(d.id)) || {startedAt:Date.now(), values:[]};
    if (!store.get(runKey(d.id)) && !confirm("「" + d.title + "」を始めます。制限時間は " + d.minutes + " 分で、時間になると自動で提出されます。提出は1回だけです。")) return;
    store.set(runKey(d.id), saved);
    const classId = session.profile.classId;
    runAttempt({delivery:{...d, until:ms(d.until) + 60000}, startedAt:saved.startedAt, values:saved.values,
      onSave:values => store.set(runKey(d.id), {startedAt:saved.startedAt, values}),
      submit:async (values, elapsed) => {
        const answers = core.encodeResponses(d, values);
        const ref = db().collection("mpReviewSubmissions").doc(d.id + "_" + uid());
        try {
          await ref.set({uid:uid(), classId, deliveryId:d.id, title:d.title, seat:session.profile.number, answers, elapsedMs:Math.round(Math.min(elapsed, 3660000)), submittedAt:FV().serverTimestamp()});
        } catch (error) {
          // A resend after a lost reply finds the first submission already stored.
          const existing = await ref.get({source:"server"}).catch(() => null);
          if (!existing?.exists) throw error;
        }
        store.set(doneKey(d.id), {answers}); store.del(runKey(d.id));
        if (S.state?.delivery?.id === d.id) S.state.submitted = true;
        try { return await fetchKey(classId, d.id); } catch { return null; }
      },
      onClose:() => renderStudent()});
  }
  async function openResult(d) {
    try {
      const done = store.get(doneKey(d.id));
      let answers = done?.answers;
      if (!answers) {
        const sub = await db().collection("mpReviewSubmissions").doc(d.id + "_" + uid()).get({source:"server"});
        answers = sub.exists ? sub.data().answers : "[]";
        if (sub.exists) store.set(doneKey(d.id), {answers});
      }
      const key = await fetchKey(session.profile.classId, d.id);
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
    if (event.target.closest("#teacher-review-studio")) {
      if (!isStaff()) return;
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

  window.MathPracticeReviewStudio = {openTeacher, renderStudent, previewItems, _state:{T, S}};
})();
