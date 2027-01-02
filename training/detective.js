/* Math Detective：1問分の画面（練習用の部品）。アプリに載せる時はこの1ファイルと judge.js を使う。
 *   MathDetective.mount(host, {face, katex, loadKey, onSubmit}) -> {response, destroy}
 *     face      問題だけ（正答・ヒント・解説・誤答への返答を含まない。build.py の faces）
 *     loadKey   () => Promise<key>。最初のヒント・提出・「解説を見る」の時に初めて呼ぶ
 *     onSubmit  ({id, contentHash, correct, score, hints, misconceptionIds, response}) 練習の結果。保存するかはアプリが決める
 * 解答の操作は教員確認画面（math-detective-builder/review_src/app.js）と同じ。 */
(function (root) {
  "use strict";
  const AZ = "ABCDEFGHIJKL";
  const esc = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const btn = (html, act, cls) => { const b = el("button", cls, html); b.type = "button"; b.addEventListener("click", act); return b; };
  const plain = s => s.replace(/\$|\\/g, "");
  const ASK = {single_choice: "1つ選ぶ", multi_select: "当てはまるものをすべて選ぶ", step_select: "誤りのある行を選ぶ", number_input: "数を入れる（分数は 3/4）", match: "それぞれに合うものを1つずつ選ぶ。同じものを何度選んでもよい", order: "カードを順に押す", free_response: "証明を書く", fields: "空欄をすべてうめる", table_fill: "表の空欄をすべてうめる", expression_input: "式を入れる（例：2x^2-3x+1）", construct: "条件に合う数を自分で決める", stages: "すべての段階に答える", point_select: "図か、下の一覧から、当てはまる点をすべて選ぶ"};
  const blank = q => ({choiceIds: [], value: "", mapping: {}, order: [], text: "", selfChecks: [], values: {}, stages: (q.stages || []).map(blank)});
  // 端末の中だけで分かる未入力（正答は使わない）
  const empty = (q, r) => q.interactionType === "stages" ? q.stages.some((s, i) => empty(s, r.stages[i])) : q.fields ? q.fields.some(f => !String(r.values[f.id] ?? "").trim())
    : q.matchItems ? q.matchItems.some(i => !r.mapping[i.id]) : q.cards ? r.order.length < q.cards.length
    : q.interactionType === "number_input" ? !r.value.trim() : q.interactionType === "free_response" ? !r.text.trim() : !r.choiceIds.length;
  /* face と key から、判定と解説に使う1問を作る */
  function merge(face, key) {
    const join = (rows, more, id = "id") => rows?.map(x => ({...x, ...more?.[x[id]]}));
    const one = (f, k) => ({...f, ...k, choices: join(f.choices, k.choices) || [], ...(f.fields ? {fields: join(f.fields, k.fields)} : {}), ...(f.stages ? {stages: f.stages.map(s => one(s, k.stages[s.id]))} : {})});
    if (key.id !== face.id || key.contentHash !== face.contentHash) throw new Error("問題と正答の版が違います");
    return one(face, key);
  }

  function mount(host, {face, katex, loadKey, judge = root.MathDetectiveJudge, onSubmit = () => {}}) {
    const cache = new Map();
    const tex = m => { if (!cache.has(m)) cache.set(m, '<span class="md-x">' + katex.renderToString("\\displaystyle " + m, {throwOnError: false, output: "htmlAndMathml"}) + "</span>"); return cache.get(m); };
    const R = s => { const m = []; return esc(String(s).replace(/\$([^$]+)\$/g, (_, x) => "\u0001" + (m.push(x) - 1) + "\u0002")).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/\n/g, "<br>")
      .replace(/\u0001(\d+)\u0002([、。，．）」]?)/g, (_, i, t) => t ? '<span class="md-nb">' + tex(m[i]) + t + "</span>" : tex(m[i])); };
    let r = blank(face), hints = 0, q = null, result = null, open = false, busy = false, focused = null, gone = false;
    const say = t => { status.textContent = t; };
    async function key() { if (!q) q = merge(face, await loadKey()); return q; }

    // ---- 解答欄（locked＝判定の後。f は face、A は判定の後だけ使う正答）
    function typed(f, r, res, type) {
      const good = res ? res.fieldResults?.[f.id] : undefined, mark = good === undefined ? "" : good ? " good" : " bad";
      if (f.judge === "choice" && type === "table_fill") { const s = el("select", mark.trim()); s.innerHTML = '<option value="">—</option>' + f.options.map(o => '<option value="' + o.id + '">' + esc(plain(o.text)) + "</option>").join(""); s.value = r.values[f.id] || ""; s.disabled = open; s.dataset.f = f.id; s.setAttribute("aria-label", plain(f.label)); s.addEventListener("change", () => { r.values[f.id] = s.value; ready(); }); return s; }
      if (f.judge === "choice") { const g = el("div", "md-chips"); g.setAttribute("role", "group"); g.setAttribute("aria-label", plain(f.label)); for (const o of f.options) { const on = r.values[f.id] === o.id, b = btn(R(o.text), () => { r.values[f.id] = o.id; draw(); }, "md-chip" + (on ? " on" + mark : "")); b.dataset.f = f.id; b.dataset.id = o.id; b.setAttribute("aria-pressed", on); b.disabled = open; g.append(b); } return g; }
      const n = el("input", mark.trim()); Object.assign(n, {type: "text", autocomplete: "off", spellcheck: false, inputMode: f.judge === "expression" ? "text" : "decimal", value: r.values[f.id] || "", disabled: open}); n.autocapitalize = "off"; n.dataset.f = f.id; n.setAttribute("aria-label", plain(f.label));
      n.addEventListener("input", () => { r.values[f.id] = n.value; ready(); }); n.addEventListener("focus", () => { focused = n; }); return n;
    }
    function keys(marks, box) {
      const w = el("div", "md-keys");
      for (const c of marks) { const b = btn(c, () => { const n = focused && box.contains(focused) ? focused : box.querySelector("input[data-f]"); if (!n) return; const t = c === "−" ? "-" : c, a = n.selectionStart ?? n.value.length, z = n.selectionEnd ?? a; n.value = n.value.slice(0, a) + t + n.value.slice(z); n.dispatchEvent(new Event("input")); n.focus(); n.setSelectionRange(a + t.length, a + t.length); });
        b.addEventListener("pointerdown", e => e.preventDefault()); b.setAttribute("aria-label", {"−": "マイナス", "/": "分数の線", "^": "累乗", "(": "かっこ", ")": "かっことじ"}[c] || c); w.append(b); }
      return w;
    }
    function points(f, r, A, toggle) {
      const fig = el("figure", "md-map", face.figure.svg), g = fig.querySelector("svg"), [x0, y1, k, sy, pad] = g.dataset.map.split(" ").map(Number);
      const mk = (t, a) => { const e = document.createElementNS("http://www.w3.org/2000/svg", t); for (const n in a) e.setAttribute(n, a[n]); return e; };
      g.setAttribute("aria-label", face.figure.alt);
      f.choices.forEach((c, n) => { const X = pad + (c.spot[0] - x0) * k, Y = pad + (y1 - c.spot[1]) * sy, on = r.choiceIds.includes(c.id), good = A?.choiceIds.includes(c.id), col = good ? "#0f7b55" : A && on ? "#be2a36" : on ? "#4338ca" : "#fff", G = mk("g", {"data-p": c.id});
        const t = mk("text", {x: X, y: Y + 4.5, "text-anchor": "middle", "font-size": 12, "font-weight": 700, fill: col === "#fff" ? "#4338ca" : "#fff"}); t.textContent = AZ[n];
        G.append(mk("circle", {cx: X, cy: Y, r: 20, fill: "transparent"}), mk("circle", {cx: X, cy: Y, r: 10, fill: col, stroke: col === "#fff" ? "#4338ca" : col, "stroke-width": 2}), t); if (!open) G.addEventListener("click", () => toggle(c.id)); g.append(G); });
      return fig;
    }
    function answers(f, r, A, res) {
      const t = f.interactionType, box = el("div", "md-answers"), many = t === "multi_select" || t === "point_select";
      const toggle = id => { r.choiceIds = !many ? [id] : r.choiceIds.includes(id) ? r.choiceIds.filter(x => x !== id) : [...r.choiceIds, id]; draw(); };
      if (t === "point_select") box.append(points(f, r, A, toggle));
      if (f.choices?.length) f.choices.forEach((c, k) => { const on = r.choiceIds.includes(c.id), good = A?.choiceIds.includes(c.id), bad = A && on && !good;
        const b = btn((t === "step_select" ? "" : '<i aria-hidden="true">' + AZ[k] + "</i>") + "<span>" + R(c.text) + "</span>" + (good ? "<em>" + (t === "step_select" ? "最初の誤り" : "正しい") + "</em>" : bad ? "<em>選んだ答え</em>" : ""), () => toggle(c.id), "md-opt" + (on ? " on" : "") + (good ? " good" : bad ? " bad" : "")); b.dataset.id = c.id; b.setAttribute("aria-pressed", on); b.disabled = open; box.append(b); });
      else if (t === "number_input") { const v = {values: {get value() { return r.value; }, set value(x) { r.value = x; }}}; box.append(typed({id: "value", label: "答え", judge: "number"}, v, A && res ? {fieldResults: {value: res.correct}} : null)); if (!open) box.append(keys(["−", "/"], box)); }
      else if (t === "match") for (const it of f.matchItems) { const row = el("div", "md-row", "<p>" + R(it.text) + "</p>"), g = el("div", "md-chips"); g.setAttribute("role", "group"); g.setAttribute("aria-label", plain(it.text)); for (const o of f.matchOptions) { const on = r.mapping[it.id] === o.id, good = A?.mapping[it.id] === o.id, b = btn(R(o.text), () => { r.mapping[it.id] = o.id; draw(); }, "md-chip" + (on ? " on" : "") + (good ? " good" : A && on ? " bad" : "")); b.dataset.item = it.id; b.dataset.id = o.id; b.setAttribute("aria-pressed", on); b.disabled = open; g.append(b); } row.append(g); box.append(row); }
      else if (t === "order") {
        const list = el("ol", "md-placed"); box.append(el("p", "md-lab", "並べた順（" + r.order.length + "／" + f.cards.length + "枚）"), list);
        r.order.forEach((id, k) => { const li = el("li", "", "<div>" + R(f.cards.find(c => c.id === id).text) + "</div>"); if (!open) { const up = btn("↑", () => { [r.order[k - 1], r.order[k]] = [r.order[k], r.order[k - 1]]; draw(); }), x = btn("×", () => { r.order.splice(k, 1); draw(); }); up.disabled = !k; up.setAttribute("aria-label", (k + 1) + "番目を1つ前へ"); x.setAttribute("aria-label", (k + 1) + "番目を戻す"); li.append(up, x); } list.append(li); });
        for (const c of f.cards) if (!r.order.includes(c.id)) { const b = btn("<i>" + esc(c.label) + "</i><span>" + R(c.text) + "</span>", () => { r.order.push(c.id); draw(); }, "md-opt"); b.dataset.id = c.id; b.disabled = open; box.append(b); }
      } else if (t === "free_response") { const x = el("textarea"); Object.assign(x, {rows: 6, value: r.text, disabled: open, placeholder: "ここに証明を書く"}); x.setAttribute("aria-label", "証明"); x.addEventListener("input", () => { r.text = x.value; ready(); }); box.append(x); if (!open) box.append(btn("紙に書いた", () => { r.text = r.text.trim() || "（紙に書いた）"; draw(); }, "md-link")); }
      else if (t === "table_fill") { const w = el("div", "md-table"), tb = el("table", "", "<tr>" + f.table.columns.map(c => "<th>" + R(c) + "</th>").join("") + "</tr>"); for (const row of f.table.rows) { const tr = el("tr"); row.forEach((c, k) => { const m = /^\{(\w+)\}$/.exec(c), td = el(k ? "td" : "th", "", m ? "" : R(c)); if (m) td.append(typed(f.fields.find(x => x.id === m[1]), r, res, t)); tr.append(td); }); tb.append(tr); } w.append(tb); box.append(w); if (!open && f.fields.some(x => x.judge === "number")) box.append(keys(["−", "/"], box)); }
      else if (t === "stages") f.stages.forEach((s, k) => { const x = res?.stageResults?.[k], sec = el("section", "md-stage", "<h4>" + esc(s.title) + (x ? "<em>" + (x.correct ? "正解" : "もう一度") + "</em>" : "") + "</h4><p>" + R(s.prompt) + '</p><p class="md-lab">' + ASK[s.interactionType] + "</p>"); sec.append(answers(s, r.stages[k], A && q.stages[k].correctAnswer, x)); box.append(sec); });
      else { for (const x of f.fields) { const row = el("div", "md-field", "<span>" + R(x.label) + "</span>"); row.append(typed(x, r, res, t)); box.append(row); } if (!open && f.fields.some(x => x.judge !== "choice")) box.append(keys(f.fields.some(x => x.judge === "expression") ? ["−", "/", "^", "(", ")", ...new Set(f.fields.flatMap(x => x.variables || []))] : ["−", "/"], box)); }
      return box;
    }

    // ---- 組み立て
    host.replaceChildren(); host.classList.add("md");
    const head = el("header", "md-paper", "<h2>" + esc(face.title) + '</h2><p class="md-lab">' + esc([face.chapter, face.typeName, "約" + face.minutes + "分"].join("・")) + '</p><p class="md-step"><b>STEP 1</b>問題と資料を読む</p><div class="md-q">' + R(face.question) + "</div>");
    if (face.figure && face.interactionType !== "point_select") { const f = el("figure", "", face.figure.svg); f.querySelector("svg").setAttribute("aria-label", face.figure.alt); head.append(f); }
    for (const e of face.evidence) head.append(el("div", "md-ev", "<b>" + esc(e.label) + "</b><div>" + R(e.content) + "</div>"));
    const ask = el("p", "md-ask", "<b>STEP 2</b>" + ASK[face.interactionType]), state = el("p", "md-state"), work = el("section", "md-work"), ui = el("div"), tips = el("div"), act = el("div", "md-act"), status = el("p", "md-status"), out = el("div", "md-out"); status.setAttribute("role", "status");
    const submit = btn("推理を提出する", () => run(send), "md-main"), tip = btn("", () => run(hint)), reveal = btn("答えと解説を見る", () => run(async () => { await key(); result = null; finish(); }), "md-link"), again = btn("解き直す", reset);
    act.append(submit, tip, reveal, again); work.append(ask, state, ui, tips, act, status); host.append(head, work, out);
    async function run(job) { if (busy) return; busy = true; say(""); try { await job(); } catch (e) { if (!gone) say("読み込めませんでした。通信を確かめて、もう一度押してください。"); } finally { busy = false; } }
    async function hint() { await key(); if (hints < 3) hints++; drawTips(); }
    function drawTips() { tips.replaceChildren(...(q ? q.hints.slice(0, hints) : []).map((h, i) => el("p", "md-tip", "<b>ヒント" + (i + 1) + "</b> " + R(h)))); tip.textContent = hints < 3 ? "ヒント（" + hints + "／3）" : "ヒントはここまで"; tip.disabled = hints > 2; }
    async function send() {
      const full = await key(); if (gone) return;
      const x = judge.judge(full, r);
      if (!x.complete) return say(x.reason === "invalid_number" ? "数として読めません。例：3、-2、3/4" : x.reason === "invalid_expression" ? "式として読めません。例：2x^2-3x+1" : "まだ答えがそろっていません");
      result = x; finish();
      const notes = [...x.feedback, ...(x.stageResults || []).flatMap(s => s.feedback)];
      onSubmit({id: face.id, contentHash: face.contentHash, correct: x.correct, score: x.score, hints, misconceptionIds: x.correct === false ? [...new Set(notes.map(n => n.misconceptionId).filter(Boolean))] : [], response: structuredClone(r)});
    }
    function finish() {
      if (gone) return; open = true; draw(); const e = q.explanation, x = result, all = x ? [...new Set([...x.feedback, ...(x.stageResults || []).flatMap(s => s.feedback)].map(n => n.text))] : [];
      const sec = (h, body) => el("section", "", "<h3>" + h + "</h3>" + body), A = q.correctAnswer;
      const verdict = el("section", "md-verdict " + (!x || x.correct === null ? "" : x.correct ? "good" : "bad"), "<h3>" + (!x ? "解説" : x.correct ? "推理成立" : x.correct === false ? "まだ穴がある" : "模範解答と見くらべよう") + "</h3>" + (x?.correct === false && x.score.of > 1 ? "<p>" + x.score.of + "つのうち" + x.score.got + "つが合っています。</p>" : "") + all.map(t => "<p>" + R(t) + "</p>").join(""));
      out.replaceChildren(verdict);
      if (q.rubric && x) { const s = sec("自分で確かめる", ""); q.rubric.forEach((t, k) => { const l = el("label"), c = el("input"); c.type = "checkbox"; c.addEventListener("change", () => { r.selfChecks[k] = c.checked; }); l.append(c, el("span", "", R(t))); s.append(l); }); out.append(s); }
      const model = q.cards ? "<ol>" + A.acceptedOrders[0].map(i => "<li>" + R(q.cards.find(c => c.id === i).text) + "</li>").join("") + "</ol>" + (A.acceptedOrders.length > 1 ? "<p>ほかに正しい並べ方が" + (A.acceptedOrders.length - 1) + "通りある。</p>" : "") : q.matchItems ? "<ul>" + q.matchItems.map(i => "<li>" + R(i.text) + " → <b>" + R(q.matchOptions.find(o => o.id === A.mapping[i.id]).text) + "</b></li>").join("") + "</ul>" : "<p>" + R(A.modelAnswer || A.display) + "</p>";
      out.append(sec("模範解答", model), sec("推理の過程", "<ol>" + q.reasoningSteps.map(t => "<li>" + R(t) + "</li>").join("") + "</ol>"), sec("詳しい解説", "<p>" + R(e.rationale) + "</p>"));
      if (q.explanationFigure) { const f = el("figure", "", q.explanationFigure.svg); f.querySelector("svg").setAttribute("aria-label", q.explanationFigure.alt); out.append(f); }
      out.append(sec("つまずきやすい所", "<p>" + R(e.flawInThinking) + "</p><p>" + R(e.correction) + "</p>"), sec("次に使える教訓", "<p>" + R(e.transferableLesson) + "</p>"));
      verdict.tabIndex = -1; verdict.focus({preventScroll: true}); verdict.scrollIntoView({block: "nearest"});
    }
    function ready() { submit.disabled = empty(face, r); }
    function draw() {
      const f = ui.contains(document.activeElement) ? document.activeElement.dataset : null, at = f && {...f};
      ui.replaceChildren(answers(face, r, open ? q.correctAnswer : null, open ? result : null));
      if (at) [...ui.querySelectorAll("button,input,select")].find(b => b.dataset.id === at.id && b.dataset.item === at.item && b.dataset.f === at.f)?.focus({preventScroll: true});
      ready(); submit.hidden = tip.hidden = reveal.hidden = open; again.hidden = !open; host.dataset.state = open ? "checked" : "thinking"; state.textContent = !open ? "考え中（まだ判定していません）" : result ? "判定しました" : "解説を表示しています"; drawTips();
    }
    function reset() { r = blank(face); hints = 0; result = null; open = false; out.replaceChildren(); say(""); draw(); }
    draw();
    return {response: () => r, destroy() { gone = true; host.replaceChildren(); host.classList.remove("md"); delete host.dataset.state; }};
  }
  const api = {mount, merge, blank, empty};
  root.MathDetective = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
