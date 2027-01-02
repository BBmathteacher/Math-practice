/* Math Builder：1問分の画面（練習用の部品）。アプリに載せる時はこの1ファイルと engine/grade.js を使う。
 *   MathBuilder.mount(host, {face, katex, loadKey, onSubmit}) -> {response, destroy}
 *     face      問題とカードだけ（正しい順・誤りカードの印・説明を含まない）
 *     loadKey   () => Promise<key>。最初のヒント・提出・「答えと解説を見る」の時に初めて呼ぶ
 *     onSubmit  Math Detective と同じ形 {id, contentHash, correct, score:{got,of}, hints, misconceptionIds, response}。保存するかはアプリが決める
 * Level 1 並べる / 2 組から選んで並べる / 3 空欄をうめる / 4 使うカードを選んで組み立てる */
(function (root) {
  "use strict";
  const esc = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const btn = (html, act, cls, label) => { const b = el("button", cls, html); b.type = "button"; if (label) b.setAttribute("aria-label", label); b.addEventListener("click", act); return b; };
  const ASK = {1: "カードを正しい順に並べて、答案を完成させよう。カードはすべて使う。", 2: "組になった2枚のうち、正しいのは1枚だけ。誤りのカードを使わずに答案を完成させよう。", 3: "空欄に入るカードを選ぼう。使わないカードもある。", 4: "使うカードを選んで、答案を組み立てよう。使わないカードもある。"};

  function mount(host, {face, katex, loadKey, grade = root.MathBuilderGrade.grade, onSubmit = () => {}}) {
    const cache = new Map(), blanks = face.level === 3 ? face.fixed.filter(c => c === null).length : 0;
    const tex = m => { if (!cache.has(m)) cache.set(m, '<span class="mb-x">' + katex.renderToString("\\displaystyle " + m, {throwOnError: false, output: "htmlAndMathml"}) + "</span>"); return cache.get(m); };
    const R = s => { const m = []; return esc(String(s).replace(/\$([^$]+)\$/g, (_, x) => "\u0001" + (m.push(x) - 1) + "\u0002")).replace(/\n/g, "<br>")
      .replace(/\u0001(\d+)\u0002([、。，．）」]?)/g, (_, i, t) => t ? '<span class="mb-nb">' + tex(m[i]) + t + "</span>" : tex(m[i])); };
    let put, at, hints, key = null, result = null, open = false, busy = false, gone = false;
    const clear = () => { put = face.level === 3 ? Array(blanks).fill(null) : []; at = 0; hints = 0; result = null; open = false; };
    const say = t => { status.textContent = t; };
    async function need() {
      if (key) return key;
      const k = await loadKey();
      if (k.id !== face.id || k.contentHash !== face.contentHash) throw new Error("問題と正答の版が違います");
      return (key = k);
    }

    // ---- 操作
    const move = (i, j) => { if (j < 0 || j >= put.length || i === j) return; put.splice(j, 0, put.splice(i, 1)[0]); draw(); };
    function place(c) {
      if (face.level === 3) { put[at] = c; const next = put.indexOf(null); if (next >= 0) at = next; }
      else put.push(c);
      draw();
    }
    function drag(handle, li, i) {                              // 指でもマウスでも同じ動き。ボタンでも同じことができる
      handle.addEventListener("pointerdown", e => {
        e.preventDefault(); handle.setPointerCapture(e.pointerId); li.classList.add("mb-lift");
        const rows = [...li.parentNode.children], y0 = e.clientY; let to = i;
        const go = x => { li.style.transform = "translateY(" + (x.clientY - y0) + "px)"; to = rows.reduce((n, r, k) => { const b = r.getBoundingClientRect(); return r !== li && x.clientY > b.top && x.clientY < b.bottom ? k : n; }, to); rows.forEach((r, k) => r.classList.toggle("mb-to", k === to && k !== i)); };
        const end = () => { handle.removeEventListener("pointermove", go); handle.removeEventListener("pointerup", drop); handle.removeEventListener("pointercancel", cancel); };
        const drop = () => { end(); if (to === i) draw(); else move(i, to); }, cancel = () => { end(); draw(); };
        handle.addEventListener("pointermove", go); handle.addEventListener("pointerup", drop); handle.addEventListener("pointercancel", cancel);
      });
    }

    // ---- 答案の欄
    function verdictOf(c) {                                     // 提出の後に、カードごとに出す言葉
      if (!result) return null;
      if (result.dummies.includes(c)) return ["bad", "誤りのカード"];
      if (result.mixed.includes(c)) return ["bad", "別の解き方のカード"];
      if (result.moved.includes(c)) return ["bad", "場所がちがう"];
      return ["good", "合っている"];
    }
    function sheet() {
      const list = el("ol", "mb-sheet"); list.setAttribute("aria-label", "答案");
      const row = (c, cls) => { const li = el("li", cls), v = open && c && verdictOf(c); li.append(el("div", "mb-t", c ? R(face.cards[c]) : "")); if (v) { li.classList.add("mb-" + v[0]); li.append(el("em", "", v[1])); } return li; };
      if (face.level === 3) {
        let n = 0;
        for (const f of face.fixed) {
          if (f) { const li = el("li", "mb-fix"); li.append(el("div", "mb-t", R(face.cards[f]))); list.append(li); continue; }
          const i = n++, c = put[i], li = row(c, "mb-hole" + (!open && at === i ? " mb-on" : ""));
          if (!open) {
            const pick = btn(c ? "ここを選ぶ" : "空欄" + (i + 1) + "（ここに入れる）", () => { at = i; draw(); }, "mb-pick", "空欄" + (i + 1) + "を選ぶ"); pick.dataset.k = "hole" + i; pick.setAttribute("aria-pressed", at === i);
            const g = el("div", "mb-tools"); g.append(pick); if (c) { const x = btn("戻す", () => { put[i] = null; at = i; draw(); }, "", "空欄" + (i + 1) + "のカードを戻す"); x.dataset.k = "x" + i; g.append(x); } li.append(g);
          } else if (!c) li.append(el("em", "", "空欄のまま"));
          list.append(li);
        }
        return list;
      }
      put.forEach((c, i) => {
        const li = row(c);
        if (!open) {
          const g = el("div", "mb-tools"), h = el("span", "mb-grip", "⠿"), up = btn("↑", () => move(i, i - 1), "", i + 1 + "枚目を上へ"), down = btn("↓", () => move(i, i + 1), "", i + 1 + "枚目を下へ"), x = btn("戻す", () => { put.splice(i, 1); draw(); }, "", i + 1 + "枚目を戻す");
          h.setAttribute("aria-hidden", "true"); up.disabled = !i; down.disabled = i === put.length - 1; up.dataset.k = c + "u"; down.dataset.k = c + "d"; x.dataset.k = c + "x";
          drag(h, li, i); g.append(h, up, down, x); li.append(g);
        }
        list.append(li);
      });
      return list;
    }
    function pool() {
      const box = el("div", "mb-pool"), rest = face.pool.filter(c => !put.includes(c));
      const card = c => { const b = btn("<span>" + R(face.cards[c]) + "</span>", () => place(c), "mb-card"); b.dataset.k = c; return b; };
      if (!rest.length) return box;
      box.append(el("p", "mb-lab", "カード（押すと答案に入る）"));
      const paired = new Set();
      for (const p of face.pairs || []) if (p.some(c => rest.includes(c))) { const g = el("div", "mb-pair"); g.append(el("p", "mb-lab", "どちらか1枚が正しい")); p.forEach(c => { paired.add(c); if (rest.includes(c)) g.append(card(c)); }); box.append(g); }
      rest.filter(c => !paired.has(c)).forEach(c => box.append(card(c)));
      return box;
    }

    // ---- 組み立て
    host.replaceChildren(); host.classList.add("mb");
    const head = el("header", "", "<h2>" + esc(face.title) + '</h2><p class="mb-lab">' + esc(face.subject + "・" + face.unit + "・Level " + face.level) + '</p><div class="mb-q">' + R(face.problem) + "</div>");
    const ui = el("div"), tips = el("div"), act = el("div", "mb-act"), status = el("p", "mb-status"), out = el("div", "mb-out"); status.setAttribute("role", "status");
    const submit = btn("答案を提出する", () => run(send), "mb-main"), tip = btn("", () => run(async () => { await need(); if (hints < 3) hints++; tell(); })), reveal = btn("答えと解説を見る", () => run(async () => { await need(); result = null; finish(); }), "mb-link"), again = btn("もう一度組み立てる", () => { clear(); out.replaceChildren(); say(""); draw(); });
    act.append(submit, tip, reveal, again); host.append(head, el("p", "mb-ask", ASK[face.level]), ui, tips, act, status, out);
    async function run(job) { if (busy) return; busy = true; say(""); try { await job(); } catch (e) { if (!gone) say("読み込めませんでした。通信を確かめて、もう一度押してください。"); } finally { busy = false; } }
    const target = () => key.paths.reduce((a, p) => p.v.filter(c => put.includes(c)).length > a.v.filter(c => put.includes(c)).length ? p : a, key.paths[0]);   // いま組み立てている解き方
    function tell() {
      const rows = [];
      if (hints) {
        const p = target(), use = face.level === 3 ? p.v.filter((c, i) => face.fixed[i] === null) : p.v, must = use.filter(c => key.guard.includes(c)), name = c => "「" + key.roles[c] + "」";
        rows.push(face.level === 3 ? "空欄には、順に " + use.map(name).join("、") + " のカードが入る。" : "この答案は、" + name(use[0]) + "のカードから始められる。使うのは全部で" + use.length + "枚。");
        if (hints > 1) rows.push(must.length ? "抜かしてはいけない根拠は、" + [...new Set(must.map(name))].join("、") + "のカード。" : "計算の前に、使う公式や根拠を示すカードがあるか確かめよう。");
        if (hints > 2) { const c = must[0] || use[0], i = p.v.indexOf(c); rows.push((i ? "次の内容のあとに入るカードを考えよう：" + face.cards[p.v[i - 1]] : "最初に置くカードは：" + face.cards[c])); }
      }
      tips.replaceChildren(...rows.map((h, i) => el("p", "mb-tip", "<b>ヒント" + (i + 1) + "</b> " + R(h))));
      tip.textContent = hints < 3 ? "ヒント（" + hints + "／3）" : "ヒントはここまで"; tip.disabled = hints > 2;
    }
    async function send() {
      const k = await need(); if (gone) return;
      result = grade(k, put); finish();
      onSubmit({id: face.id, contentHash: face.contentHash, correct: result.correct, score: {got: result.score, of: 100}, hints, misconceptionIds: result.misconceptions, response: [...put]});
    }
    function finish() {
      open = true; draw();
      const x = result, text = c => R(face.cards[c]), why = [];
      if (x) {
        for (const c of x.dummies) why.push("<b>" + esc(key.names[key.dummies[c].mc]) + "</b><br>" + text(c) + "<br>→ " + R(key.dummies[c].fb));
        for (const [a, b] of x.order.slice(0, 3)) why.push("<b>順序</b><br>次のカードは、" + "先に示しておく必要がある。<br>" + text(b) + "<br>これを使うカード：" + text(a));
        for (const [a, , c] of x.split.slice(0, 1)) why.push("<b>まとまり</b><br>次の2枚は続けて書く。間に別の話を入れない。<br>" + text(a) + "<br>" + text(c));
        if (x.mixed.length) why.push("<b>解き方の混在</b><br>2つの解き方のカードが混ざっている。どちらか1つの流れで書こう。");
        for (const c of x.missing) why.push("<b>" + (x.guard.includes(c) ? "抜けてはいけない根拠" : "足りないカード") + "（" + esc(key.roles[c]) + "）</b><br>" + text(c));
      }
      const v = el("section", "mb-verdict" + (x ? x.correct ? " mb-good" : " mb-bad" : ""), "<h3>" + (!x ? "解説" : x.correct ? "答案完成" : x.score >= 60 ? "あと少し" : "組み直してみよう") + "</h3>" + (x ? '<p class="mb-score">' + x.score + "点</p>" : "") + (x?.capped ? "<p>答えを出すために欠かせない根拠が抜けているので、70点までになる。</p>" : "") + (why.length ? "<ul>" + why.map(t => "<li>" + t + "</li>").join("") + "</ul>" : ""));
      out.replaceChildren(v);
      const own = x ? key.paths[x.path] : null, order = x ? [own, ...key.paths.filter((p, i) => i !== x.path && p.of === undefined && i !== own.of)] : key.paths.filter(p => p.of === undefined);   // 同じ意味のカードに入れかえただけの道すじは、別の解き方として並べない
      order.forEach((p, i) => out.append(el("section", "", "<h3>" + (order.length > 1 ? (i ? "別の解き方：" : "模範の答案：") + esc(p.n) : "模範の答案") + '</h3><ol class="mb-model">' + p.v.map(c => "<li>" + (key.guard.includes(c) ? "<b>大切な根拠</b> " : "") + text(c) + "</li>").join("") + "</ol>")));
      out.append(el("section", "", "<h3>答え</h3><p>" + R(key.answer) + "</p>" + (face.level === 3 ? "" : '<p class="mb-lab">前後を入れかえても筋が通る所は、どちらの順でも正解になる。</p>')));
      const left = Object.entries(key.dummies).filter(([c]) => !x?.dummies.includes(c));
      if (left.length) out.append(el("section", "", "<h3>使わないカード</h3><ul>" + left.map(([c, d]) => "<li><b>" + esc(key.names[d.mc]) + "</b><br>" + text(c) + "<br>→ " + R(d.fb) + "</li>").join("") + "</ul>"));
      v.tabIndex = -1; v.focus({preventScroll: true}); v.scrollIntoView({block: "nearest"});
    }
    const ready = () => face.level === 3 ? !put.includes(null) : face.level === 1 ? put.length === face.pool.length : put.length > 1;
    function draw() {
      const k = ui.contains(document.activeElement) ? document.activeElement.dataset.k : null;
      ui.replaceChildren(el("p", "mb-lab", face.level === 3 ? "答案" : "答案（" + put.length + "枚）"), sheet(), ...(face.level !== 3 && !put.length && !open ? [el("p", "mb-empty", "まだカードがない")] : []), ...(open ? [] : [pool()]));
      if (k) { const all = [...ui.querySelectorAll("[data-k]")]; (all.find(b => b.dataset.k === k && !b.disabled) || all.find(b => !b.disabled))?.focus({preventScroll: true}); }
      submit.disabled = !ready(); submit.hidden = tip.hidden = reveal.hidden = open; again.hidden = !open; tell();
    }
    clear(); draw();
    return {response: () => [...put], destroy() { gone = true; host.replaceChildren(); host.classList.remove("mb"); }};
  }
  const api = {mount};
  root.MathBuilder = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
