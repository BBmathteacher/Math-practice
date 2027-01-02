/* Math Lens：教材の一覧と、1題の表示。数式は KaTeX。通信・保存はしない（入口が source と onResult を渡す）。
   MathLens.mount(host, {katex, source, onResult, teacher}) -> {destroy, open}
     source.index()     一覧 [{id,subject,chapter,section,title,size,minutes,hook,questions}]
     source.item(id)    {face, key}
     source.teacher(id) 教員用（teacher:true の時だけ呼ぶ）
     onResult(event)    1問答えるごとに {schema:1, kind:"lens", id, itemId, level:null, size, subject, unit, contentHash, correct, score:{got,of}, hints, misconceptionIds:[], response, at}
                        1題を終えた時に {schema:1, kind:"lens-done", id, size, subject, unit, contentHash, correct:正解数, of:採点する問いの数, at}
   見た目を作り替える時は、engine/ とデータの形を変えずに、このファイルと lens.css だけを替える（docs/AI_STUDIO.md）。 */
(function (root) {
  "use strict";
  const CONFIG = {lens: false}, SIZES = {mini: "Mini", standard: "Standard", deep: "Deep"}, TIME = {mini: "3〜5分", standard: "10〜20分", deep: "30〜50分"};
  const esc = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const btn = (html, act, cls) => { const b = el("button", cls, html); b.type = "button"; b.addEventListener("click", act); return b; };
  function mount(host, {katex, source, config = CONFIG, onResult = () => {}, teacher = false, now = () => new Date().toISOString()}) {
    if (!config.lens) return null;
    const G = root.LensGrade, F = root.LensFigure, cache = new Map(), pick = {subject: "", chapter: "", size: ""}; let list = null, gone = false, turn = 0;
    const tex = (m, big) => { const k = big + m; if (!cache.has(k)) cache.set(k, katex.renderToString((big ? "" : "\\displaystyle ") + m, {throwOnError: false, displayMode: !!big, output: "htmlAndMathml"})); return cache.get(k); };
    const R = s => { const m = [], put = html => "\u0001" + (m.push(html) - 1) + "\u0002"; return esc(s).replace(/\$\$([^$]+)\$\$/g, (_, x) => put('<span class="ml-big">' + tex(raw(x), 1) + "</span>")).replace(/\$([^$]+)\$/g, (_, x) => put('<span class="ml-x">' + tex(raw(x), 0) + "</span>")).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
      .replace(/\u0001(\d+)\u0002([、。，．）」]?)/g, (_, i, t) => t ? '<span class="ml-nb">' + m[i] + t + "</span>" : m[i]); };
    const raw = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
    const show = (...rows) => { if (!gone) { host.replaceChildren(...rows); host.scrollIntoView?.({block: "start"}); } };
    async function wait(job, again) {
      const mine = ++turn; show(el("p", "ml-note", "読み込んでいます…"));
      try { const v = await job(); return mine === turn && !gone ? v : null; } catch { if (mine === turn && !gone) show(el("p", "", "読み込めませんでした。通信を確かめて、もう一度押してください。"), btn("もう一度読み込む", again)); return null; }
    }
    async function home() {
      if (!list) { const v = await wait(() => source.index(), home); if (!v) return; list = v; } else turn++;
      const head = el("header", "ml-head", "<h2>Math Lens</h2><p>身のまわりを、数学のレンズで見てみよう。</p>"), bar = el("div", "ml-pick"), box = el("div", "ml-list");
      const choose = (name, label, options) => { const s = el("select"); s.setAttribute("aria-label", label); s.append(new Option(label + "：すべて", ""), ...options.map(([v, t]) => new Option(t, v))); s.value = pick[name]; s.addEventListener("change", () => { pick[name] = s.value; if (name === "subject") pick.chapter = ""; home(); }); return s; };
      const uniq = k => [...new Set(list.filter(r => k === "subject" || !pick.subject || r.subject === pick.subject).map(r => r[k]))].map(v => [v, v]);
      bar.append(choose("subject", "科目", uniq("subject")), choose("chapter", "単元", uniq("chapter")), choose("size", "時間", Object.keys(SIZES).map(k => [k, SIZES[k] + "（" + TIME[k] + "）"])));
      const order = new Map(); for (const r of list) { const k = r.subject + "|" + r.chapter; if (!order.has(k)) order.set(k, order.size); }
      const rows = list.filter(r => Object.entries(pick).every(([k, v]) => !v || r[k] === v)).sort((a, b) => order.get(a.subject + "|" + a.chapter) - order.get(b.subject + "|" + b.chapter));
      let group = "";
      for (const r of rows) { const name = r.subject + "　" + r.chapter; if (name !== group) { group = name; box.append(el("h3", "ml-group", esc(name) + "<small>" + rows.filter(x => x.subject === r.subject && x.chapter === r.chapter).length + "題</small>")); } box.append(btn(`<span class="ml-tag ml-${r.size}">${SIZES[r.size]}・約${r.minutes}分</span><b>${R(r.title)}</b><span>${R(r.hook)}</span><small>${esc(r.section || "")}</small>`, () => open(r.id), "ml-card")); }
      if (!rows.length) box.append(el("p", "ml-note", "この条件の教材は、まだありません。"));
      show(head, bar, box);
    }
    function figure(f) {
      const box = el("figure", "ml-fig"); box.append(el("figcaption", "", R(f.title)));
      if (f.kind === "static") box.append(el("div", "ml-static", f.svg));
      else if (f.kind === "sim") {
        const out = el("div"), text = el("p", "ml-read"); let seed = 1; text.setAttribute("role", "status");
        const run = () => { const r = root.LensSim.run(f.model, f.params, seed++); out.innerHTML = F.bars(r.bars, f.title); text.textContent = r.text; };
        box.append(btn("実験する", run, "ml-go"), out, text);
      } else {
        const vars = F.start(f), view = el("div"), names = el("p", "ml-legend"), read = el("p", "ml-read"), knobs = el("div", "ml-knobs"); read.setAttribute("aria-live", "polite");
        const draw = () => { const r = F.draw(f, vars); view.innerHTML = r.svg; names.innerHTML = r.legend.map(([c, n]) => `<span><i style="background:${c}"></i>${esc(n)}</span>`).join(""); read.innerHTML = r.read.map(x => `<span>${esc(x.label)} <b>${esc(x.text)}</b></span>`).join(""); };
        for (const p of f.params) { const l = el("label", "", `<span>${esc(p.label)}</span>`), i = el("input"), v = el("output"); Object.assign(i, {type: "range", min: p.min, max: p.max, step: p.step, value: p.value}); const set = () => { vars[p.name] = Number(i.value); v.textContent = i.value + p.unit; }; set(); i.addEventListener("input", () => { set(); draw(); }); l.append(i, v); knobs.append(l); }
        draw(); box.append(view, names, knobs, read);
      }
      if (f.note) box.append(el("p", "ml-note", R(f.note)));
      // 図を画面いっぱいに広げる（同じ図のまま。動かした値も残る）。Esc は、教材を閉じずに、広げた図だけを閉じる
      const big = on => { box.classList.toggle("is-big", on); zoom.textContent = on ? "閉じる" : "⤢ 図を大きく見る"; zoom.setAttribute("aria-expanded", on); }, zoom = btn("", () => big(!box.classList.contains("is-big")), "ml-zoom"); big(false);
      box.addEventListener("keydown", e => { if (e.key === "Escape" && box.classList.contains("is-big")) { e.preventDefault(); e.stopPropagation(); big(false); } });
      box.querySelector("figcaption").after(zoom); return box;
    }
    async function open(id) {
      const got = await wait(() => source.item(id), () => open(id)); if (!got) return;
      const {face, key} = got, done = new Map(), scored = face.stages.flatMap(s => s.blocks).filter(b => b.t === "num" || b.t === "sel").length, main = el("article", "ml-item"), end = el("section", "ml-end"); let finished = false;
      main.append(btn("← 一覧に戻る", home, "ml-back"), el("header", "ml-head", `<span class="ml-tag ml-${face.size}">${SIZES[face.size]}・約${face.minutes}分</span><h2>${R(face.title)}</h2><small>${esc(face.subject + "　" + face.chapter + "　" + face.section)}</small><p class="ml-hook">${R(face.hook)}</p>${face.notice ? `<p class="ml-notice" role="note">${R(face.notice)}</p>` : ""}`));
      const goals = face.size === "mini" ? "" : `<h3>この教材の問い</h3><p>${R(face.task)}</p><h3>めあて</h3><ul>${face.goals.map(g => "<li>" + R(g) + "</li>").join("")}</ul>`;
      if (goals) main.append(el("section", "ml-goal", goals));
      const sections = face.stages.map((s, n) => { const x = el("section", "ml-stage"); if (s.title) x.append(el("h3", "", `<i>${n + 1}</i>${R(s.title)}<small>約${s.minutes}分</small>`)); for (const b of s.blocks) x.append(block(b)); return x; });
      let at = 0; const steps = el("p", "ml-note"), next = btn("次の段階へ", () => { at++; draw(); sections[at]?.scrollIntoView?.({block: "start"}); if (at >= sections.length) end.scrollIntoView?.({block: "start"}); }, "ml-go");
      const last = () => { const right = [...done.values()].filter(Boolean).length; if (!finished) { finished = true; onResult({schema: 1, kind: "lens-done", id: face.id, size: face.size, subject: face.subject, unit: face.chapter, contentHash: face.contentHash, correct: right, of: scored, at: now()}); }
        const list = (t, v) => v.length ? `<h3>${t}</h3><ul>${v.map(x => "<li>" + R(x) + "</li>").join("")}</ul>` : "";
        end.innerHTML = `<h3>まとめ</h3><p>${R(key.summary)}</p><h3>日常とのつながり</h3><p>${R(key.link)}</p>${list("このモデルで仮定したこと", face.assume)}${list("モデルの限界", key.limits)}${list("さらに考える", key.more)}<h3>データについて</h3><p>【${esc(face.nature.kind)}】${R(face.nature.note)}</p>${list("出典", face.sources)}`; };
      const draw = () => { sections.forEach((s, i) => { s.hidden = i > at; }); const over = at >= sections.length; end.hidden = !over; next.hidden = over; steps.textContent = over ? "" : sections.length > 1 ? "段階 " + (at + 1) + " / " + sections.length : ""; next.textContent = at === sections.length - 1 ? "まとめを見る" : "次の段階へ"; if (over) last(); };
      main.append(...sections, steps, next, end); draw();
      if (teacher && source.teacher) main.append(await guide(id)); show(main);
      function block(b) {
        if (b.t === "p") return el("p", "", R(b.text));
        if (b.t === "tab") return el("div", "ml-table", "<table><tr>" + b.head.map(h => "<th>" + R(h) + "</th>").join("") + "</tr>" + b.rows.map(r => "<tr>" + r.map((c, i) => (i ? "<td>" : '<th scope="row">') + R(c) + (i ? "</td>" : "</th>")).join("") + "</tr>").join("") + "</table>");
        if (b.t === "fig") return figure(face.figures[b.id]);
        const k = key.questions[b.id], box = el("div", "ml-q ml-q-" + b.t), out = el("div", "ml-out"); box.dataset.q = b.id; out.setAttribute("role", "status"); box.append(el("p", "ml-ask", (b.t === "guess" ? "<em>予想</em>" : b.t === "think" ? "<em>考える</em>" : "<em>問い</em>") + R(b.text)));
        if (b.t === "think") { const go = btn("自分の考えを書いたら、考え方の例を見る", () => { go.remove(); out.innerHTML = "<b>考え方の例</b><p>" + R(k.model) + "</p>"; }); box.append(go, out); return box; }
        let answer = b.t === "num" ? b.parts.map(() => "") : [], hints = 0, open = false; const send = btn(b.t === "guess" ? "この予想で進む" : "答え合わせ", submit, "ml-go");
        const ready = () => { send.disabled = !G.ready(b, answer); }, fields = el("div", b.t === "num" ? "ml-nums" : "ml-opts"), controls = [];
        if (b.t === "num") b.parts.forEach(([n, u], i) => { const l = el("label", "", `<span>${esc(n)}</span>`), x = el("input"); Object.assign(x, {type: "text", inputMode: "text", autocomplete: "off", enterKeyHint: "done"}); x.addEventListener("input", () => { answer[i] = x.value; ready(); }); x.addEventListener("keydown", e => { if (e.key === "Enter" && !send.disabled) submit(); }); l.append(x, el("span", "", esc(u))); controls.push(x); fields.append(l); });
        else { if (b.many) box.append(el("p", "ml-note", "あてはまるものをすべて選ぶ")); b.opts.forEach((t, i) => { const x = btn(R(t), () => { answer = b.many ? answer.includes(i) ? answer.filter(v => v !== i) : [...answer, i] : [i]; controls.forEach((c, j) => c.setAttribute("aria-pressed", answer.includes(j))); ready(); }); x.setAttribute("aria-pressed", "false"); controls.push(x); fields.append(x); }); }
        const tip = btn("ヒント", () => { if (hints < k.hint.length) { hints++; tips.append(el("p", "ml-tip", "<b>ヒント" + hints + "</b> " + R(k.hint[hints - 1]))); } tip.hidden = hints >= k.hint.length; }), tips = el("div"), reveal = btn("答えと解説を見る", () => finish(null)), act = el("div", "ml-act");
        tip.hidden = !k.hint?.length; reveal.hidden = true; act.append(send, tip, reveal); box.append(fields, tips, act, out); ready();
        const right = () => b.t === "num" ? b.parts.map(([n, u], i) => esc(n) + " ＝ " + Number(k.ans[i].toFixed(4)).toLocaleString("ja-JP", {maximumFractionDigits: 4}) + esc(u)).join("、") : k.ans.map(i => R(b.opts[i])).join("、");
        function finish(g) { open = true; controls.forEach((c, i) => { c.disabled = true; if (b.t === "sel" && k.ans.includes(i)) c.classList.add("ml-right"); }); act.hidden = true; out.className = "ml-out " + (g?.correct ? "ml-good" : "ml-see"); out.innerHTML = "<b>" + (g?.correct ? "正解" : "答え") + "</b> " + right() + "<p>" + R(k.why) + "</p>"; }
        function submit() {
          if (open || send.disabled) return;
          if (b.t === "guess") { open = true; controls.forEach(c => { c.disabled = true; }); act.hidden = true; out.textContent = "予想を残しました。この先で確かめましょう。"; return; }
          const g = G.grade(b, k, answer), first = !done.has(b.id); if (first) done.set(b.id, g.correct);
          if (first) onResult({schema: 1, kind: "lens", id: face.id + "/" + b.id, itemId: face.id, level: null, size: face.size, subject: face.subject, unit: face.chapter, contentHash: face.contentHash, correct: g.correct, score: {got: g.parts.filter(Boolean).length, of: g.parts.length}, hints, misconceptionIds: [], response: b.t === "num" ? answer.map(G.read) : [...answer], at: now()});
          if (g.correct) finish(g); else { reveal.hidden = false; out.className = "ml-out ml-see"; out.innerHTML = "<b>もう一度考えてみよう。</b>" + (b.t === "num" && b.parts.length > 1 ? " 合っているもの：" + (b.parts.filter((_, i) => g.parts[i]).map(p => esc(p[0])).join("、") || "なし") : ""); }
        }
        return box;
      }
    }
    async function guide(id) {
      const t = await source.teacher(id), rows = (n, v) => v?.length ? `<h4>${n}</h4><ul>${v.map(x => "<li>" + R(x) + "</li>").join("")}</ul>` : "", box = el("details", "ml-teacher");
      box.innerHTML = `<summary>教員用の資料</summary><h4>ねらい</h4><p>${R(t.aim)}</p>${t.prep ? "<h4>準備</h4><p>" + R(t.prep) + "</p>" : ""}${t.flow ? "<h4>授業の流れ</h4><div class='ml-table'><table>" + t.flow.map(r => `<tr><th scope="row">${esc(r[0])}</th><td>${r[1]}分</td><td>${R(r[2])}</td></tr>`).join("") + "</table></div>" : ""}${rows("発問の例", t.ask)}${rows("つまずきと手だて", t.watch)}${rows("評価の観点", t.assess)}${t.short ? "<h4>時間が足りない時</h4><p>" + R(t.short) + "</p>" : ""}`;
      return box;
    }
    host.classList.add("ml"); home();
    return {open, destroy() { gone = true; turn++; host.replaceChildren(); host.classList.remove("ml"); }};
  }
  root.MathLens = {mount, CONFIG};
})(typeof window !== "undefined" ? window : globalThis);
