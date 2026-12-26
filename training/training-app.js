/* Math Practice につなぐ部品：Math Detective・Builder・Lens の入口。スイッチ（features.js）が切の種類は、生徒には出さず、通信もしない。
   教員・管理者の「生徒画面で試す」では、切のままでも全種類を試せる（記録はしない）。
   ログイン・役割・利用停止・端末の控え・再送は、すべて今あるものを使う。部品は初めて開いた時に読み込む。 */
(function () {
  "use strict";
  const F = window.MathPracticeFeatures || {}, KINDS = ["detective", "builder", "lens"], ALL = {detective: true, builder: true, lens: true};
  const CONFIG = {detective: F.detective === true, builder: F.builder === true, lens: F.lens === true, records: F.records === true};
  const BASE = ["training-bank.js", "training.css"], PARTS = {practice: ["judge.js", "detective.js", "grade.js", "view.js", "builder.js", "training.js"], lens: ["lens-expr.js", "lens-grade.js", "lens-sim.js", "lens-figure.js", "lens.js"]};
  const RECORD = ["training-growth.js", "training-records.js"], NAMES = {detective: "Math Detective", builder: "Math Builder", lens: "Math Lens"};
  const card = document.querySelector("[data-mode=detective]");
  if (!card) return;
  const make = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const plain = card.innerHTML, wasOff = card.querySelector("button").disabled, loaded = new Map();
  let who = null, turn = 0, records = null, screen = null, box = null, lensCard = null;
  const today = () => window.MathPracticeApp.today(), firestore = () => window.mathPracticeFirebase.db;
  const asset = name => { if (!loaded.has(name)) loaded.set(name, new Promise((ok, no) => { const css = name.endsWith(".css"), src = "training/" + name + "?v=1", n = make(css ? "link" : "script", css ? {rel: "stylesheet", href: src} : {src, async: false}); n.onload = ok; n.onerror = () => { n.remove(); loaded.delete(name); no(Error("読み込めませんでした")); }; document.head.append(n); })); return loaded.get(name); };
  async function parts(area) {
    const engine = window.MathPracticeMath.engine();
    await Promise.all([...BASE, ...PARTS[area], ...(who?.save ? RECORD : [])].map(asset));
    return engine;
  }
  const flush = () => records ? Promise.all(KINDS.map(k => records.count(k) ? records.flush(k) : true)) : Promise.resolve();
  // 成長と課題（growth/）に、いま送った分とまとめを伝える。読み取りは増えない
  const told = () => { if (records) window.dispatchEvent(new CustomEvent("mathpractice-training-saved", {detail: Object.fromEntries(KINDS.map(k => [k, records.state(k)]).filter(x => x[1]))})); };
  function close() { turn++; screen?.destroy(); screen = null; const b = box; box = null; if (b) { if (b.open) b.close(); b.remove(); } }
  const kindsOf = me => Object.fromEntries(Object.entries(me.on).map(([k, v]) => [k, v && !window.MathPracticeGrowthApp?.closed(k)]));
  async function open(area) {
    if (!who || box) return;
    const mine = ++turn, me = who, current = () => who === me, host = make("div", {textContent: "読み込んでいます…"});
    box = make("dialog", {className: "training-dialog"}); box.setAttribute("aria-label", area === "lens" ? NAMES.lens : "練習コーナー");
    const x = make("button", {type: "button", className: "training-close", textContent: "閉じる"});
    x.addEventListener("click", () => box?.close()); box.addEventListener("close", () => { close(); flush().then(told, () => {}); });
    box.append(x, host); document.body.append(box); box.showModal();
    try {
      const katex = await parts(area);
      if (mine !== turn || !current()) return;
      if (me.save && !records) { records = window.MathTrainingRecords.open({db: firestore(), uid: me.uid, classId: me.classId, stamp: () => firebase.firestore.FieldValue.serverTimestamp(), today, isCurrent: current}); flush().catch(() => {}); }
      const bank = me.bank ||= window.MathTrainingBank.create(firestore()), onResult = e => { if (me.save) records.add(e).catch(() => {}); };
      screen = area === "lens" ? window.MathLens.mount(host, {katex, source: bank.lens, config: kindsOf(me), teacher: me.staff, onResult})
        : window.MathTraining.mount(host, {katex, source: bank, config: kindsOf(me), note: me.save ? "解いた結果は、学習の記録に残ります。" : undefined, onResult});
      if (me.admin) box.append(control());
    } catch { if (mine === turn) host.textContent = "読み込めませんでした。通信を確かめて、開き直してください。"; }
  }
  // 管理者だけ：種類ごとの公開の状態と、緊急停止・再開。止められるのは「見える・見えない」だけで、教材と記録は変わらない（Rules でも同じ制限）
  function control() {
    const list = make("div"), d = make("details", {className: "training-control"}, make("summary", {textContent: "管理者：公開の状態と緊急停止"}), list);
    const ref = k => firestore().collection("mpTraining").doc(k);
    async function draw() {
      list.textContent = "確認しています…";
      try {
        const rows = await Promise.all(KINDS.map(async k => { const s = await ref(k).get({source: "server"}); return [k, s.exists ? s.data() : null]; }));
        list.replaceChildren(...rows.map(([k, v]) => {
          const p = make("p", {}, make("b", {textContent: NAMES[k]}), "　" + (!v ? "未登録" : v.published ? "公開中 " + v.count : v.stage === "public" ? "停止中 " + v.count : "非公開で登録済み " + v.count));
          if (v?.published || v?.stage === "public") p.append(" ", make("button", {type: "button", textContent: v.published ? "停止する" : "再開する", onclick: async () => {
            if (!confirm(NAMES[k] + (v.published ? "を、今すぐ生徒から見えなくします。よろしいですか？" : "を、もう一度生徒に公開します。よろしいですか？"))) return;
            try { await ref(k).update({published: !v.published, changedAt: firebase.firestore.FieldValue.serverTimestamp()}); } catch { alert("変更できませんでした。"); }
            draw();
          }}));
          return p;
        }));
      } catch { list.textContent = "確認できませんでした。"; }
    }
    d.addEventListener("toggle", () => { if (d.open) draw(); });
    return d;
  }
  function label(c, title, tag, text, area) {
    c.querySelector("h3").textContent = title; c.querySelector(".material-tag").textContent = tag; c.querySelector("p").textContent = text;
    const b = c.querySelector("button"); b.disabled = false; b.textContent = "開く"; b.onclick = () => open(area);
  }
  function cards(on) {
    lensCard?.remove(); lensCard = null; card.innerHTML = plain; card.querySelector("button").disabled = wasOff; card.classList.add("detective-placeholder");
    if (on.detective || on.builder) { card.classList.remove("detective-placeholder"); label(card, on.detective && on.builder ? "Math Detective・Builder" : on.detective ? NAMES.detective : NAMES.builder, "練習", "推理と答案づくりで、考える力をのばす", "practice"); }
    if (on.lens) { lensCard = card.cloneNode(true); lensCard.dataset.mode = "lens"; lensCard.classList.remove("detective-placeholder"); lensCard.querySelectorAll("[id]").forEach(n => n.removeAttribute("id")); label(lensCard, NAMES.lens, "探究", "身のまわりを、数学のレンズで見る", "lens"); card.after(lensCard); }
  }
  const leave = () => { close(); who = null; records = null; };
  window.addEventListener("mathpractice-authenticated", e => {
    const d = e.detail; leave();
    if (d?.viewRole !== "student") return cards({});
    const staff = !!d.preview && ["teacher", "admin"].includes(d.profile.role), on = staff ? ALL : CONFIG;
    who = {uid: d.user.uid, classId: d.profile.classId || "", on, staff, admin: staff && d.profile.role === "admin", save: CONFIG.records && !d.preview && d.profile.role === "student"};
    cards(on);
  });
  window.addEventListener("mathpractice-access-revoked", leave);
  const before = window.mathPracticeBeforeLogout;
  window.mathPracticeBeforeLogout = async (...a) => { await flush().catch(() => {}); leave(); return before?.(...a); };
  window.MathTrainingApp = {CONFIG, open, records: () => records, bank: () => who?.bank};
})();
