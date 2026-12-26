/* 教員：課題（ミッション）の作成・配信・進み具合。開いた時に初めて読み込む。
   進み具合は、生徒の端末が残したまとめ（mpGrowth。1クラス40人なら40回の読み取り）から出す。「記録から確かめる」を押した時だけ、学習記録そのものから計算し直す。 */
(function () {
  "use strict";
  const E = window.MathGrowthEngine, M = window.MathMissionEngine, G = window.MathGrowthConfig, S = window.MathGrowthStore, C = G.missions, LEVEL = {beginner: "初級", standard: "標準", advanced: "発展"};
  const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(x => x != null && x !== false)); return e; };
  const button = (text, run, main) => make("button", {type: "button", className: (main ? "primary-button" : "secondary-button") + " compact", textContent: text, onclick: run});
  const field = (name, input, note) => make("label", {className: "mg-field"}, make("span", {textContent: name}), input, note && make("small", {textContent: note}));
  const select = (rows, value) => { const n = make("select", {}, ...rows.map(([v, t]) => new Option(t, v))); if (value != null) n.value = value; return n; };
  const local = t => new Date(t + 32400000).toISOString().slice(0, 16), jst = v => Date.parse(v + ":00+09:00"), show = t => { const s = local(M.ms(t)); return Number(s.slice(5, 7)) + "/" + Number(s.slice(8, 10)) + " " + s.slice(11); };
  const pct = n => n === null || n === undefined || n < 0 ? "—" : n + "％", stamp = () => firebase.firestore.FieldValue.serverTimestamp(), TS = t => firebase.firestore.Timestamp.fromMillis(t), app = () => window.MathPracticeApp, staff = () => window.MathPracticeStaff;
  let box = null;
  function open(d, CONFIG) {
    box?.close(); const db = window.mathPracticeFirebase.db, admin = d.profile.role === "admin", dialog = box = make("dialog", {className: "editor-dialog mg-dialog mg-teacher"}), out = make("div"), status = make("p", {className: "mg-note", role: "status"});
    const alive = () => box === dialog && dialog.isConnected, classes = staff().classes().filter(c => c.active), csel = select(classes.map(c => [c.id, c.name]), staff().classId()); let turn = 0, growth = null, sent = [];
    const revoke = () => dialog.close(); window.addEventListener("mathpractice-access-revoked", revoke);
    dialog.addEventListener("close", () => { window.removeEventListener("mathpractice-access-revoked", revoke); dialog.remove(); if (box === dialog) box = null; }, {once: true}); dialog.setAttribute("aria-label", "課題（ミッション）");
    dialog.append(make("header", {className: "dialog-heading"}, make("h2", {textContent: "課題（ミッション）"}), button("閉じる", () => dialog.close())), field("クラス", csel), out, status); document.body.append(dialog); dialog.showModal();
    const cls = () => csel.value, col = () => S.missions(db, cls()); csel.onchange = () => { staff().selectGroup(cls()); growth = null; list(); };
    if (!classes.length) { out.textContent = "担当クラスがありません。"; return; }
    const members = async () => { for (let i = 0; i < 40 && (staff().classId() !== cls() || !staff().members().length); i++) await new Promise(ok => setTimeout(ok, 100)); return staff().classId() === cls() ? staff().members() : []; };
    async function readGrowth(fresh) { if (!growth || fresh) { const s = await db.collection("mpGrowth").where("classId", "==", cls()).limit(100).get({source: "server"}); growth = new Map(s.docs.map(x => [x.id, x.data()])); } return growth; }

    // ---- 一覧 ----
    async function list() {
      const my = ++turn; out.textContent = "読み込み中…"; status.textContent = "";
      try {
        const snap = await col().orderBy("until", "desc").limit(100).get({source: "server"}); if (my !== turn || !alive()) return;
        const groups = new Map(); for (const x of snap.docs) { const a = {id: x.id, ...x.data()}; a.mode = M.modeOf(a.mode, C); if (!groups.has(a.gid)) groups.set(a.gid, []); groups.get(a.gid).push(a); } sent = [...groups.values()];
        out.replaceChildren(make("div", {className: "mg-actions"}, button("新しい課題を作る", () => editor(), true), button("生徒ごとの学習状況", overview), admin && button(window.mathPracticeGate?.growth === false ? "経験値の停止を解除する" : "経験値だけを緊急停止する", stop)),
          ...(sent.length ? sent.map(rows => { const a = rows[0]; return make("section", {className: "mg-assignment"}, make("header", {}, make("span", {className: "mg-mode", textContent: a.mode}), make("strong", {textContent: a.title}), make("small", {textContent: M.status(a, Date.now()) + "　" + show(a.from) + " 〜 " + show(a.until)})),
            make("p", {textContent: a.subject + "・" + M.FORMS[a.form] + (a.level ? "・" + LEVEL[a.level] : "") + "　" + words(a.goal) + "　" + (a.to === "*" ? "クラス全員" : rows.length + "人に配信")}), make("p", {className: "auth-note", textContent: a.labels.join("／")}),
            make("div", {className: "mg-actions"}, button("進み具合", () => detail(rows), true), button("複製して作る", () => editor(a)), a.published && button("期限・題名を変える", () => change(rows)), a.published && button("取り消す", async () => { if (confirm("「" + a.title + "」を取り消しますか？ 生徒の画面から消えます（学習の記録は残ります）。")) await update(rows, {published: false}); }))); }) : [make("p", {className: "empty-state", textContent: "まだ課題はありません。"})]));
      } catch { if (my === turn && alive()) out.replaceChildren(make("p", {textContent: "読み込めませんでした。通信と担当クラスを確かめてください。"}), button("もう一度", list)); }
    }
    const words = g => [g.count && g.count + "問", g.accuracy && "正答率" + g.accuracy + "％以上", g.overcome && "誤答の" + g.overcome + "％を克服", g.days && g.days + "日以上", g.units && g.units + "か所以上"].filter(Boolean).join("・");
    async function update(rows, change) { try { const w = db.batch(); for (const a of rows) w.update(col().doc(a.id), {...change, updatedAt: stamp()}); await window.MathPracticeFeed.touch(w, cls(), "task").commit(); list(); } catch { status.textContent = "変更できませんでした。"; } }
    function change(rows) {
      const a = rows[0], title = make("input", {value: a.title, maxLength: 80}), note = make("textarea", {value: a.note, maxLength: 300}), until = make("input", {type: "datetime-local", value: local(M.ms(a.until))});
      out.replaceChildren(make("p", {textContent: "範囲と条件は、進み具合の意味が変わるため、配信した後は変えられません。変えたい時は、取り消してから「複製して作る」を使ってください。"}), field("課題名", title), field("説明", note), field("提出期限（日本時間）", until),
        make("div", {className: "mg-actions"}, button("保存する", () => { const t = jst(until.value), bad = M.validate({...a, title: title.value, note: note.value, until: t}, C); if (bad.length) return status.textContent = bad.join(" "); update(rows, {title: title.value.trim(), note: note.value.trim(), until: TS(t)}); }, true), button("戻る", list)));
    }
    async function stop() {
      const next = window.mathPracticeGate?.growth === false; if (!confirm(next ? "経験値・レベルを再開しますか？" : "経験値・レベル・デイリーを、全員分すぐに止めますか？ 学習・記録・課題は、そのまま使えます。")) return;
      try { await db.collection("mpSettings").doc("access").set({growth: next, paused: false, updatedAt: stamp(), updatedBy: d.user.uid}, {merge: true}); window.mathPracticeGate = {...window.mathPracticeGate, growth: next}; list(); } catch { status.textContent = "変更できませんでした。"; }
    }

    // ---- 進み具合 ----
    const table = (heads, rows) => make("div", {className: "mg-scroll"}, make("table", {className: "mg-table"}, make("thead", {}, make("tr", {}, ...heads.map(h => make("th", {scope: "col", textContent: h})))), make("tbody", {}, ...rows.map(r => make("tr", {className: r.done ? "is-done" : ""}, ...r.cells.map(c => make("td", {textContent: c})))))));
    async function detail(rows) {
      const my = ++turn, a = rows[0], byUid = new Map(rows.map(x => [x.to, x])); out.textContent = "読み込み中…"; status.textContent = "";
      try {
        const [people, grown] = await Promise.all([members(), readGrowth(true)]); if (my !== turn || !alive()) return;
        const target = a.to === "*" ? people : people.filter(p => byUid.has(p.uid)), idOf = p => (byUid.get(p.uid) || a).id, host = make("div");
        const draw = (get, source) => {
          const all = target.map(p => ({p, b: get(p)})), begun = all.filter(x => x.b?.[0] > 0), done = all.filter(x => x.b?.[4]), sum = i => begun.reduce((n, x) => n + Math.max(0, x.b[i]), 0), wrong = sum(3);
          host.replaceChildren(make("div", {className: "mg-kpis"}, ...[["達成", done.length + " / " + target.length + "人"], ["達成率", target.length ? Math.round(100 * done.length / target.length) + "％" : "—"], ["取り組み中", begun.length - done.length + "人"], ["未着手", target.length - begun.length + "人"], ["初回正答率", begun.length ? Math.round(begun.reduce((n, x) => n + Math.max(0, x.b[1]) * x.b[0], 0) / sum(0)) + "％" : "—"], ["誤答克服率", wrong ? Math.round(100 * sum(2) / wrong) + "％" : "—"]].map(([k, v]) => make("div", {}, make("small", {textContent: k}), make("strong", {textContent: v})))),
            table(["番号", "氏名", "状態", "問題数", "初回正答率", "誤答の克服", "未達成の条件"], all.map(({p, b}) => ({done: !!b?.[4], cells: [p.number, p.name, !b?.[0] ? "未着手" : b[4] ? "達成 " + E.dateOf(b[4]).slice(5).replace("-", "/") : "取り組み中", (b?.[0] || 0) + (a.goal.count ? " / " + a.goal.count : ""), pct(b?.[1]), b?.[3] ? pct(Math.floor(100 * b[2] / b[3])) + "（" + b[2] + "/" + b[3] + "）" : "—", b?.[4] ? "" : left(a, b)]}))), make("p", {className: "auth-note", textContent: source}));
        };
        draw(p => { const b = grown.get(p.uid)?.missions?.[idOf(p)]; return Array.isArray(b) ? b.map(Number) : null; }, "生徒の端末が残したまとめです。演習を終えた後、10分ほど遅れて変わることがあります。");
        const verify = button("記録から確かめる", async () => {
          verify.disabled = true; status.textContent = "学習記録を読んでいます…";
          try { const r = await fromRecords(a); if (my !== turn || !alive()) return; draw(p => { const list = r.rows.get(p.uid) || [], x = M.progress(a, list), t = x.solved ? M.achieved(a, list) : null; return M.brief(x, t ? E.dayNow(t) : 0); }, "学習記録そのものから計算した、正しい値です（" + r.reads + "件を読み取り）。" + (r.late ? "期限の後に届いた記録が " + r.late + "件あります（通信が切れていた端末など）。" : "")); status.textContent = ""; }
          catch { status.textContent = "確かめられませんでした。通信を確かめてください。"; } finally { verify.disabled = false; }
        });
        out.replaceChildren(make("div", {className: "mg-actions"}, button("一覧へ", list), verify), make("h3", {textContent: a.title + "　" + a.mode}), make("p", {textContent: words(a.goal) + "　期限 " + show(a.until)}), host);
      } catch { if (my === turn && alive()) out.replaceChildren(make("p", {textContent: "読み込めませんでした。"}), button("一覧へ", list)); }
    }
    function left(a, b) {
      const g = a.goal, x = b || [0, -1, 0, 0, 0, 0, 0, -1], out = [];
      if (g.count > x[0]) out.push("あと" + (g.count - x[0]) + "問"); if (g.accuracy && x[7] < g.accuracy) out.push("正答率 " + pct(x[7]) + "→" + g.accuracy + "％"); if (g.overcome && x[3] && 100 * x[2] < g.overcome * x[3]) out.push("未克服 " + (Math.ceil(g.overcome * x[3] / 100) - x[2]) + "問");
      if (!out.length) out.push(x[0] ? "学習日数・範囲など" : "未着手"); return out.join("、");
    }
    async function fromRecords(a) {
      const training = M.TRAINING.includes(a.form), from = new Date(M.ms(a.from) + 32400000).toISOString().slice(0, 10), rows = new Map(); let reads = 0, late = 0, last = null;
      for (let page = 0; page < 40; page++) {
        let q = db.collection(training ? "mpTrainingAttempts" : "mathPracticeAttempts").where("classId", "==", cls()).where("date", ">=", from).orderBy("date").limit(300); if (last) q = q.startAfter(last);
        const s = await q.get({source: "server"}); reads += Math.max(1, s.size);
        for (const x of s.docs) { const v = x.data(), at = M.ms(v.createdAt), list = training ? v.rows.map(r => M.trainingRow(v.kind, r, at, a, C)) : window.MathPracticeOutbox.expand(x.id, v).map(h => M.practiceRow({...h, createdAt: v.createdAt, subunit: app().unitName(h, h.subunit)}, a)); for (const r of list) if (r) { if (r.t < M.ms(a.until) && r.sent >= M.ms(a.until)) late++; if (!rows.has(v.uid)) rows.set(v.uid, []); rows.get(v.uid).push(r); } }
        if (s.size < 300) return {rows, reads, late}; last = s.docs.at(-1);
      }
      throw Error("too many");
    }
    async function overview() {
      const my = ++turn; out.textContent = "読み込み中…";
      try {
        const [people, grown] = await Promise.all([members(), readGrowth(true)]); if (my !== turn || !alive()) return; const now = Date.now(), live = sent.map(r => ({r, a: r[0]})).filter(x => M.status(x.a, now) === "配信中");
        const rows = people.map(p => { const g = grown.get(p.uid), s = g ? E.read(JSON.parse(g.body)) : null, day = E.dayNow(now), week = Array(E.NAMES.length).fill(0); if (s) for (const [k, v] of Object.entries(s.days)) if (Number(k) > day - 7) v.forEach((n, i) => { week[i] += n; });
          const mine = live.map(({r, a}) => a.to === "*" ? a : r.find(x => x.to === p.uid)).filter(Boolean), done = mine.filter(a => g?.missions?.[a.id]?.[4]).length;
          return {cells: [p.number, p.name, mine.length ? done + " / " + mine.length : "—", s ? week[E.at.answered] : "—", s && week[E.at.answered] ? Math.round(100 * week[E.at.correct] / week[E.at.answered]) + "％" : "—", s ? week[E.at.overcome] : "—", s ? week[E.at.days] : "—", CONFIG.growth && g ? "Lv" + g.level : "—"]}; });
        out.replaceChildren(button("一覧へ", list), make("h3", {textContent: "生徒ごとの学習状況（直近7日）"}), table(["番号", "氏名", "課題の達成", "回答数", "正答率", "克服した問題", "学習日数", "レベル"], rows), make("p", {className: "auth-note", textContent: "レベルは、はげますための目安です。成績には使わないでください。正確な回答数・正答率は「学習状況・分析」で確かめられます。"}));
      } catch { if (my === turn && alive()) out.replaceChildren(make("p", {textContent: "読み込めませんでした。"}), button("一覧へ", list)); }
    }

    // ---- 作成 ----
    async function editor(old) {
      const my = ++turn, D = C.defaults, F = window.MathTrainingApp?.CONFIG || {}, people = await members(); if (my !== turn || !alive()) return;
      const g = old?.goal || {}, title = make("input", {value: old?.title || "", maxLength: 80, placeholder: "例：2次関数の復習"}), note = make("textarea", {value: old?.note || "", maxLength: 300}), mode = select(Object.entries(C.modes).map(([k, m]) => [k, m.label + "：" + m.note]), old?.mode || "BASIC");
      const forms = Object.entries(M.FORMS).filter(([k]) => (k !== "sheet" || window.MathPracticeFeatures?.sheet) && (!M.TRAINING.includes(k) || F[k])), form = select(forms, forms.some(f => f[0] === old?.form) ? old.form : "any"), subjects = [...new Set(app().materials().filter(x => x.published).map(x => x.subject))], subject = select(subjects.map(x => [x, x]), subjects.includes(old?.subject) ? old.subject : subjects[0]);
      const level = select([["", "すべて"], ...Object.entries(LEVEL)], old?.level || ""), chapter = select([]), units = make("div", {className: "mg-units"}), picked = new Map((old?.scopes || []).map((s, i) => [s, {label: old.labels[i] || "", n: 0}]));
      const num = (v, lo, hi) => make("input", {type: "number", min: lo, max: hi, value: v || ""}), goal = {count: num(g.count || D.count, 1, C.limits.count), accuracy: num(g.accuracy || D.accuracy, 1, 100), overcome: num(g.overcome || D.overcome, 1, 100), days: num(g.days, 1, 28), units: num(g.units, 1, 40)};
      const names = {count: "問題数", accuracy: "正答率（％以上）", overcome: "誤答の克服（間違えた問題の何％を、後で正解するか）", days: "学習日数（何日以上）", units: "取り組む範囲の数（何か所以上）"}, rows = Object.fromEntries(Object.keys(goal).map(k => { const use = make("input", {type: "checkbox", checked: old ? !!g[k] : ["count"].includes(k)}); use.setAttribute("aria-label", names[k] + "を条件にする"); return [k, {use, box: make("div", {className: "mg-goal"}, use, field(names[k], goal[k]))}]; }));
      const from = make("input", {type: "datetime-local", value: local(Date.now())}), until = make("input", {type: "datetime-local", value: local(Date.now() + D.termDays * E.DAY)}), target = select([["*", "クラス全員"], ["some", "選んだ生徒だけ"]], "*"), pupils = make("div", {className: "mg-pupils", hidden: true}, ...people.map(p => make("label", {}, make("input", {type: "checkbox", value: p.uid}), " " + p.number + " " + p.name))), sum = make("p", {className: "mg-sum", role: "status"});
      const modes = () => { const need = C.modes[mode.value].needs, free = mode.value === "CUSTOM"; for (const [k, r] of Object.entries(rows)) { r.box.hidden = !free && !need.includes(k); r.use.hidden = !free; goal[k].disabled = free && !r.use.checked; } };
      const total = () => [...picked.values()].reduce((n, x) => n + x.n, 0), tell = () => { sum.textContent = "選んだ範囲 " + picked.size + "か所・" + total() + "問"; };
      let bank = [];                                                                   // [範囲の鍵, 章, 表示名, 問題数]
      async function load() {
        const s = subject.value, f = form.value, my2 = load.turn = (load.turn || 0) + 1; units.textContent = "読み込み中…"; bank = [];
        try {
          if (M.TRAINING.includes(f)) { const x = await db.collection("mpTraining").doc(f).get({source: "server"}); if (x.exists && x.data().published) for (const u of JSON.parse(x.data().body)) if (u.subject === s) for (const it of f === "lens" ? [[u.id, u.title]] : u.items) bank.push([it[0], u.unit || u.chapter, it[1], it[2]?.length || 1]); }
          else for (const m of app().materials().filter(x => x.published && x.subject === s && (!level.value || app().levelOf(x.id) === level.value))) { const by = new Map(); for (const q of window.MathPracticeCurriculum.sorted((await app().bank().load(s, m.id)).filter(q => q.published && q.kind !== "原題"))) { const k = E.unitOf({...q, subunit: app().unitName(q, q.subunit)}); by.set(k, (by.get(k) || 0) + 1); } for (const [k, n] of by) { const p = JSON.parse(k); bank.push([k, p[2], p.slice(3).join(" / ") + "（" + m.title + "）", n]); } }
        } catch { if (my2 === load.turn) units.textContent = "範囲を読み込めませんでした。"; return; }
        if (my2 !== load.turn || !alive()) return; for (const [k] of picked) { const b = bank.find(x => x[0] === k); if (b) picked.set(k, {label: b[2], n: b[3]}); else picked.delete(k); }
        const all = [...new Set(bank.map(b => b[1]))]; chapter.replaceChildren(...all.map(c => new Option(c, c))); unitsOf(); tell();
      }
      function unitsOf() { units.replaceChildren(...bank.filter(b => b[1] === chapter.value).map(([k, , label, n]) => { const c = make("input", {type: "checkbox", checked: picked.has(k)}); c.onchange = () => { if (c.checked) picked.set(k, {label, n}); else picked.delete(k); tell(); }; return make("label", {}, c, " " + label + "　" + n + "問"); })); if (!units.childElementCount) units.textContent = "この条件で使える範囲がありません。"; }
      subject.onchange = form.onchange = level.onchange = () => { level.disabled = M.TRAINING.includes(form.value); if (level.disabled) level.value = ""; load(); }; chapter.onchange = unitsOf; mode.onchange = modes; for (const r of Object.values(rows)) r.use.onchange = modes; target.onchange = () => { pupils.hidden = target.value === "*"; };
      const send = button("配信する", async () => {
        const free = mode.value === "CUSTOM", use = k => free ? rows[k].use.checked : C.modes[mode.value].needs.includes(k), goals = Object.fromEntries(Object.keys(goal).map(k => [k, use(k) ? Number(goal[k].value) || 0 : 0])), to = target.value === "*" ? ["*"] : [...pupils.querySelectorAll("input:checked")].map(x => x.value);
        const a = {title: title.value.trim(), note: note.value.trim(), mode: mode.value, subject: subject.value, form: form.value, level: level.value, scopes: [...picked.keys()], labels: [...picked.values()].map(x => x.label.slice(0, 120)), pool: total(), goal: goals, from: jst(from.value), until: jst(until.value)}, bad = M.validate(a, C);
        if (!to.length) bad.push("生徒を選んでください。"); if (a.until <= Date.now()) bad.push("提出期限は、今より後にしてください。"); if (sent.filter(r => M.status(r[0], Date.now()) === "配信中").length >= C.limits.live) bad.push("同時に配信できる課題は" + C.limits.live + "件までです。"); if (bad.length) return status.textContent = bad.join(" ");
        if (!confirm("「" + a.title + "」を " + (to[0] === "*" ? "クラス全員" : to.length + "人") + " に配信しますか？\n" + a.mode + "：" + words(a.goal))) return; send.disabled = true;
        try { const w = db.batch(), gid = crypto.randomUUID(); for (const t of to) w.set(col().doc(crypto.randomUUID()), {...a, gid, to: t, from: TS(a.from), until: TS(a.until), published: true, createdBy: d.user.uid, updatedAt: stamp()}); await window.MathPracticeFeed.touch(w, cls(), "task").commit(); await list(); status.textContent = "配信しました。"; } catch { send.disabled = false; status.textContent = "配信できませんでした。通信と担当クラスを確かめてください。"; }
      }, true);
      out.replaceChildren(make("div", {className: "mg-form"}, field("課題名", title), field("モード", mode), ...Object.values(rows).map(r => r.box), field("科目", subject), field("出題形式", form), field("難易度", level), field("章", chapter), make("fieldset", {}, make("legend", {textContent: "範囲（節・小単元）"}), units), sum, field("開始日時（日本時間）", from), field("提出期限（日本時間）", until, C.limits.termDays + "日まで"), field("配信先", target), pupils, field("説明（なくてもよい）", note)), make("div", {className: "mg-actions"}, send, button("一覧へ", list)));
      modes(); level.disabled = M.TRAINING.includes(form.value); load();
    }
    staff().selectGroup(cls()); list();
  }
  window.MathMissionTeacher = {open};
})();
