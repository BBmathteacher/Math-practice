// Math Practice account management: student application, class roster review, class learning status,
// class setup and emergency stop. All authorization is enforced by firestore.math-practice.rules;
// this module only shows what the signed-in account may do.
(function () {
  const STATUS = {pending:"承認待ち", approved:"利用可", suspended:"利用停止", graduated:"卒業・年度終了"};
  const PAGE = 100;
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter(child => child !== null && child !== undefined));
    return node;
  };
  const stamp = () => firebase.firestore.FieldValue.serverTimestamp();
  const validName = value => typeof value === "string" && value.trim().length > 0 && value.trim().length <= 40;
  const validNumber = value => Number.isInteger(value) && value >= 1 && value <= 99;
  const seat = (classId, number) => classId + "_" + number;

  async function activeClasses(db) {
    const snapshot = await db.collection("mpClasses").where("active","==",true).limit(PAGE).get({source:"server"});
    return snapshot.docs.map(doc => ({id:doc.id, ...doc.data()}))
      .sort((a,b) => (b.schoolYear - a.schoolYear) || a.name.localeCompare(b.name,"ja"));
  }

  // ---- Student application -----------------------------------------------------------------------
  function apply(db, user) {
    return new Promise(resolve => {
      const message = el("p", {className:"auth-error hidden", role:"alert"});
      const name = el("input", {name:"name", required:true, maxLength:40, autocomplete:"name", placeholder:"例：静岡 太郎"});
      const classId = el("select", {name:"classId", required:true});
      const number = el("input", {name:"number", type:"number", min:1, max:99, required:true, inputMode:"numeric"});
      const submit = el("button", {className:"primary-button auth-submit", type:"submit", textContent:"利用を申請する"});
      const cancel = el("button", {className:"secondary-button", type:"button", textContent:"やめる"});
      const form = el("form", {},
        el("div", {className:"dialog-heading"}, el("div", {},
          el("span", {className:"eyebrow", textContent:"FIRST REGISTRATION"}), el("h2", {textContent:"Math Practice 利用申請"}))),
        el("p", {className:"auth-note", textContent:"先生が本人確認をして承認すると演習を始められます。申請内容は担当の先生と管理者だけが確認します。"}),
        el("label", {}, "氏名", name), el("label", {}, "クラス", classId), el("label", {}, "出席番号", number),
        message, submit, cancel);
      const dialog = el("dialog", {className:"editor-dialog auth-dialog", id:"apply-dialog"}, form);
      document.body.append(dialog);
      const finish = value => { dialog.close(); dialog.remove(); resolve(value); };
      const fail = text => { message.textContent = text; message.classList.remove("hidden"); };
      cancel.onclick = () => finish(false);
      dialog.addEventListener("cancel", () => finish(false));
      submit.disabled = true;
      activeClasses(db).then(classes => {
        classId.replaceChildren(el("option", {value:"", textContent:"クラスを選択"}),
          ...classes.map(row => el("option", {value:row.id, textContent:row.name+"（"+row.schoolYear+"年度）"})));
        submit.disabled = false;
        if (!classes.length) fail("申請できるクラスがまだありません。先生に確認してください。");
      }).catch(() => fail("クラス一覧を取得できませんでした。時間をおいて再度お試しください。"));
      form.onsubmit = async event => {
        event.preventDefault();
        message.classList.add("hidden");
        const row = {role:"student", status:"pending", name:name.value.trim(), classId:classId.value, number:Number(number.value)};
        if (!validName(row.name) || !row.classId || !validNumber(row.number)) {
          fail("氏名・クラス・出席番号（1〜99）を入力してください。");
          return;
        }
        submit.disabled = true;
        try {
          const batch = db.batch();
          batch.set(db.collection("mpAccess").doc(user.uid), {...row, createdAt:stamp()});
          batch.set(db.collection("mpRoster").doc(seat(row.classId,row.number)), {uid:user.uid, classId:row.classId, number:row.number});
          await batch.commit();
          finish(true);
        } catch (error) {
          fail(error?.code === "permission-denied"
            ? "このクラス・出席番号はすでに申請されています。番号を確かめ、誤りがなければ先生に相談してください。"
            : "申請を送信できませんでした。通信状態を確認して再度お試しください。");
          submit.disabled = false;
        }
      };
      dialog.showModal();
    });
  }

  // ---- Staff panel -------------------------------------------------------------------------------
  let ctx = null, version = 0, roster = [], classes = [];
  const panel = el("section", {id:"account-panel", className:"panel staff-page"});
  const classSelect = el("select", {name:"classId", "aria-label":"クラス"});
  const search = el("input", {type:"search", placeholder:"氏名・出席番号で検索", "aria-label":"生徒検索"});
  const statusFilter = el("select", {"aria-label":"状態"},
    el("option", {value:"", textContent:"すべての状態"}),
    ...Object.entries(STATUS).map(([value,label]) => el("option", {value, textContent:label})));
  const loadButton = el("button", {type:"button", className:"secondary-button", textContent:"クラス名簿を表示"});
  const status = el("p", {role:"status"});
  const list = el("div", {className:"account-list"});
  const bulk = el("div", {className:"account-bulk", hidden:true});
  const learning = el("div", {className:"account-learning"});
  const adminArea = el("div", {className:"account-admin", hidden:true});
  panel.append(el("h3", {textContent:"生徒アカウント管理"}),
    el("p", {className:"auth-note", textContent:"担当クラスの申請を本人確認のうえ承認します。表示は最大100人／クラスです。"}),
    el("div", {className:"account-controls"}, el("label", {}, "クラス ", classSelect), loadButton, search, statusFilter),
    status, list, bulk, learning, adminArea);

  const isAdmin = () => ctx?.profile.role === "admin";
  const actor = () => ctx.user.uid;
  const className = id => classes.find(row => row.id === id)?.name || id;

  async function refreshClasses() {
    const db = ctx.db;
    const snapshot = await db.collection("mpClasses").limit(PAGE).get({source:"server"});
    const all = snapshot.docs.map(doc => ({id:doc.id, ...doc.data()}));
    const allowed = isAdmin() ? all : all.filter(row => (ctx.profile.classIds || []).includes(row.id));
    const assigned = isAdmin() ? [] : (ctx.profile.classIds || []).filter(id => !all.some(row => row.id === id))
      .map(id => ({id, name:id, schoolYear:0, active:false}));
    classes = [...allowed, ...assigned].sort((a,b) => (b.schoolYear - a.schoolYear) || String(a.name).localeCompare(b.name,"ja"));
    const keep = classSelect.value;
    classSelect.replaceChildren(...classes.map(row => el("option", {value:row.id,
      textContent:row.name+(row.schoolYear ? "（"+row.schoolYear+"）" : "")+(row.active ? "" : "・受付停止")})));
    if (classes.some(row => row.id === keep)) classSelect.value = keep;
    if (isAdmin()) renderClassAdmin();
  }

  async function loadRoster() {
    const classId = classSelect.value, current = ++version;
    if (!ctx || !classId) { status.textContent = "担当クラスが登録されていません。管理者に確認してください。"; return; }
    loadButton.disabled = true;
    status.textContent = "読み込み中…";
    try {
      const snapshot = await ctx.db.collection("mpAccess").where("classId","==",classId).where("role","==","student")
        .limit(PAGE).get({source:"server"});
      if (current !== version) return;
      roster = snapshot.docs.map(doc => ({uid:doc.id, ...doc.data()})).sort((a,b) => a.number - b.number);
      const pending = roster.filter(row => row.status === "pending").length;
      status.textContent = className(classId)+"：登録 "+roster.length+"人・承認待ち "+pending+"人"
        + (snapshot.size === PAGE ? "（100人を超える分は表示されません）" : "");
      renderRoster();
      renderBulk();
      renderLearningControls();
    } catch {
      if (current === version) status.textContent = "名簿を取得できませんでした。担当クラス・権限・接続を確認してください。";
    } finally {
      if (current === version) loadButton.disabled = false;
    }
  }

  function renderRoster() {
    const term = search.value.trim().toLowerCase(), wanted = statusFilter.value;
    const rows = roster.filter(row => (!wanted || row.status === wanted)
      && (!term || String(row.name || "").toLowerCase().includes(term) || String(row.number) === term));
    list.replaceChildren(...rows.map(row => {
      const actions = el("div", {className:"account-actions"});
      const act = (label, run, variant = "secondary-button") => {
        const button = el("button", {type:"button", className:variant, textContent:label});
        button.onclick = async () => {
          button.disabled = true;
          try { await run(); await loadRoster(); }
          catch { status.textContent = "更新できませんでした。最新の名簿を再表示して確認してください。"; }
          finally { button.disabled = false; }
        };
        actions.append(button);
      };
      if (row.status === "pending") {
        act("承認", () => setStatus(row, "approved"), "primary-button");
        act("却下", () => confirm(row.name+" さんの申請を取り消しますか？（出席番号が空きます）") && reject(row));
      }
      if (row.status === "approved") act("利用停止", () => confirm(row.name+" さんを利用停止にしますか？") && setStatus(row, "suspended"));
      if (row.status === "suspended") act("利用再開", () => setStatus(row, "approved"));
      if (row.status !== "pending") act("編集・クラス変更", () => edit(row));
      if (isAdmin() && row.status !== "graduated" && row.status !== "pending") {
        act("卒業・年度終了", () => confirm(row.name+" さんを卒業・年度終了にしますか？") && setStatus(row, "graduated"));
      }
      if (isAdmin() && row.status === "graduated") act("利用再開", () => setStatus(row, "approved"));
      return el("div", {className:"admin-row account-row"},
        el("div", {}, el("strong", {textContent:row.number+"番 "+(row.name || "（氏名未登録）")}),
          el("small", {textContent:STATUS[row.status] || row.status})),
        actions);
    }));
    if (!rows.length) list.append(el("p", {className:"empty-state", textContent:roster.length ? "条件に合う生徒はいません。" : "このクラスの申請はまだありません。"}));
  }

  function setStatus(row, next) {
    return ctx.db.collection("mpAccess").doc(row.uid).update({status:next, updatedAt:stamp(), updatedBy:actor()});
  }
  function reject(row) {
    const batch = ctx.db.batch();
    batch.delete(ctx.db.collection("mpAccess").doc(row.uid));
    batch.delete(ctx.db.collection("mpRoster").doc(seat(row.classId,row.number)));
    return batch.commit();
  }

  function edit(row) {
    return new Promise((resolve, reject) => {
      const name = el("input", {value:row.name || "", maxLength:40, required:true});
      const target = el("select", {}, ...classes.filter(c => c.active || c.id === row.classId)
        .map(c => el("option", {value:c.id, textContent:c.name+(c.schoolYear ? "（"+c.schoolYear+"）" : "")})));
      target.value = row.classId;
      const number = el("input", {type:"number", min:1, max:99, value:row.number, required:true});
      const message = el("p", {className:"auth-error hidden", role:"alert"});
      const save = el("button", {type:"submit", className:"primary-button", textContent:"保存"});
      const cancel = el("button", {type:"button", className:"secondary-button", textContent:"キャンセル"});
      const form = el("form", {}, el("h2", {textContent:"生徒情報の修正・クラス変更"}),
        el("label", {}, "氏名", name), el("label", {}, "クラス", target), el("label", {}, "出席番号", number),
        message, el("div", {className:"dialog-actions"}, cancel, save));
      const dialog = el("dialog", {className:"editor-dialog"}, form);
      document.body.append(dialog);
      const close = () => { dialog.close(); dialog.remove(); };
      cancel.onclick = () => { close(); resolve(); };
      form.onsubmit = async event => {
        event.preventDefault();
        const next = {name:name.value.trim(), classId:target.value, number:Number(number.value)};
        if (!validName(next.name) || !validNumber(next.number)) {
          message.textContent = "氏名と出席番号（1〜99）を確認してください。"; message.classList.remove("hidden"); return;
        }
        save.disabled = true;
        try {
          const ref = ctx.db.collection("mpAccess").doc(row.uid), batch = ctx.db.batch();
          const moved = next.classId !== row.classId || next.number !== row.number;
          batch.update(ref, {...(moved ? {classId:next.classId, number:next.number} : {}), name:next.name,
            updatedAt:stamp(), updatedBy:actor()});
          if (moved) {
            batch.set(ctx.db.collection("mpRoster").doc(seat(next.classId,next.number)), {uid:row.uid, classId:next.classId, number:next.number});
            batch.delete(ctx.db.collection("mpRoster").doc(seat(row.classId,row.number)));
          }
          await batch.commit();
          close(); resolve();
        } catch (error) {
          message.textContent = error?.code === "permission-denied"
            ? "保存できません。移動先の出席番号が使用中か、移動先クラスの担当ではありません。"
            : "保存できませんでした。通信状態を確認してください。";
          message.classList.remove("hidden");
          save.disabled = false;
        }
      };
      dialog.addEventListener("cancel", () => { close(); resolve(); });
      dialog.showModal();
    });
  }

  function renderBulk() {
    bulk.hidden = !isAdmin();
    if (!isAdmin()) return;
    const targets = roster.filter(row => row.status === "approved" || row.status === "suspended");
    const button = el("button", {type:"button", className:"secondary-button",
      textContent:"このクラスの在籍生徒 "+targets.length+"人を卒業・年度終了にする", disabled:!targets.length});
    button.onclick = async () => {
      if (!confirm(className(classSelect.value)+" の "+targets.length+"人を卒業・年度終了にします。よろしいですか？")) return;
      button.disabled = true;
      try {
        const batch = ctx.db.batch();
        for (const row of targets) batch.update(ctx.db.collection("mpAccess").doc(row.uid), {status:"graduated", updatedAt:stamp(), updatedBy:actor()});
        await batch.commit();
        await loadRoster();
      } catch { status.textContent = "一括更新できませんでした。"; button.disabled = false; }
    };
    bulk.replaceChildren(el("h4", {textContent:"年度更新"}),
      el("p", {className:"auth-note", textContent:"進級する生徒は「編集・クラス変更」で新年度のクラスへ移します。卒業・転出した生徒は年度終了にします。学習記録は削除されません。"}),
      button);
  }

  // ---- Class learning status (reads only records tagged with the selected class) -----------------
  function renderLearningControls() {
    const today = new Date().toLocaleDateString("sv-SE", {timeZone:"Asia/Tokyo"});
    const from = el("input", {type:"date", value:today}), to = el("input", {type:"date", value:today});
    const go = el("button", {type:"button", className:"secondary-button", textContent:"学習状況を読み込む"});
    const more = el("button", {type:"button", className:"secondary-button", textContent:"さらに500件", hidden:true});
    const out = el("div", {}), note = el("p", {role:"status"});
    let cursor = null, rows = [], token = 0;
    const classId = classSelect.value;
    async function fetch(next) {
      const current = ++token;
      go.disabled = more.disabled = true;
      note.textContent = "読み込み中…";
      try {
        let q = ctx.db.collection("mathPracticeAttempts").where("classId","==",classId)
          .where("date",">=",from.value).where("date","<=",to.value).orderBy("date").limit(500);
        if (next && cursor) q = q.startAfter(cursor);
        const snapshot = await q.get({source:"server"});
        if (current !== token) return;
        rows = next ? rows.concat(snapshot.docs.map(doc => doc.data())) : snapshot.docs.map(doc => doc.data());
        cursor = snapshot.size === 500 ? snapshot.docs.at(-1) : null;
        more.hidden = !cursor;
        note.textContent = "学習記録 "+rows.length+"件を読み込みました"+(cursor ? "（続きがあります）" : "")+"。";
        draw();
      } catch {
        if (current === token) note.textContent = "学習状況を取得できませんでした。権限・接続・索引の設定を確認してください。";
      } finally { if (current === token) go.disabled = more.disabled = false; }
    }
    function draw() {
      const byUid = new Map();
      for (const r of rows) {
        const s = byUid.get(r.uid) || {n:0, ok:0, last:""};
        s.n++; if (r.correct) s.ok++; if (r.date > s.last) s.last = r.date;
        byUid.set(r.uid, s);
      }
      const people = roster.filter(row => row.status === "approved");
      const lines = people.map(row => ({row, s:byUid.get(row.uid) || {n:0, ok:0, last:""}}));
      const table = el("table", {className:"account-table"},
        el("thead", {}, el("tr", {}, ...["番号","氏名","演習数","正答率","最終日"].map(h => el("th", {textContent:h})))),
        el("tbody", {}, ...lines.map(({row, s}) => el("tr", {},
          el("td", {textContent:row.number}), el("td", {textContent:row.name || ""}), el("td", {textContent:s.n}),
          el("td", {textContent:s.n ? Math.round(s.ok / s.n * 100)+"%" : "—"}), el("td", {textContent:s.last || "—"})))));
      const active = lines.filter(line => line.s.n).length;
      out.replaceChildren(el("p", {textContent:"取組 "+active+"人／利用可 "+people.length+"人・総演習 "+rows.length+"問"}), table);
    }
    go.onclick = () => { cursor = null; fetch(false); };
    more.onclick = () => fetch(true);
    learning.replaceChildren(el("h4", {textContent:"クラスの学習状況"}),
      el("div", {className:"account-controls"}, el("label", {}, "開始 ", from), el("label", {}, "終了 ", to), go, more), note, out);
  }

  // ---- Administrator: classes and emergency stop -------------------------------------------------
  async function renderClassAdmin() {
    const gate = ctx.db.collection("mpSettings").doc("access");
    let paused = false;
    try { paused = (await gate.get({source:"server"})).data()?.paused === true; } catch {}
    const stop = el("button", {type:"button", className:paused ? "primary-button" : "secondary-button",
      textContent:paused ? "緊急停止を解除する" : "緊急停止（生徒・教員の利用を止める）"});
    stop.onclick = async () => {
      const next = !paused;
      if (!confirm(next ? "生徒と教員の利用を直ちに停止します。よろしいですか？" : "緊急停止を解除し、利用を再開します。よろしいですか？")) return;
      stop.disabled = true;
      try { await gate.set({paused:next, updatedAt:stamp(), updatedBy:actor()}); }
      catch { alert("緊急停止の状態を変更できませんでした。"); }
      renderClassAdmin();
    };
    const year = el("input", {type:"number", min:2020, max:2100, value:new Date().getFullYear() + (new Date().getMonth() >= 2 ? 0 : -1)});
    const suffix = el("input", {placeholder:"例：2-3", maxLength:40, pattern:"[A-Za-z0-9_-]{1,40}"});
    const label = el("input", {placeholder:"例：2年3組", maxLength:40});
    const add = el("button", {type:"submit", className:"secondary-button", textContent:"クラスを追加"});
    const form = el("form", {className:"account-controls"}, el("label", {}, "年度 ", year), el("label", {}, "ID ", suffix),
      el("label", {}, "表示名 ", label), add);
    form.onsubmit = async event => {
      event.preventDefault();
      const id = year.value+"-"+suffix.value.trim();
      if (!/^[0-9]{4}-[A-Za-z0-9_-]{1,40}$/.test(id) || !validName(label.value)) { alert("年度・ID（英数字と - _）・表示名を確認してください。"); return; }
      add.disabled = true;
      try {
        await ctx.db.collection("mpClasses").doc(id).set({name:label.value.trim(), schoolYear:Number(year.value), active:true, updatedAt:stamp()});
        await refreshClasses();
        classSelect.value = id;
      } catch { alert("クラスを追加できませんでした。"); }
      add.disabled = false;
    };
    const rows = classes.map(row => {
      const toggle = el("button", {type:"button", className:"secondary-button", textContent:row.active ? "申請受付を止める" : "申請受付を再開"});
      toggle.onclick = async () => {
        toggle.disabled = true;
        try {
          await ctx.db.collection("mpClasses").doc(row.id).set({name:row.name, schoolYear:row.schoolYear, active:!row.active, updatedAt:stamp()});
          await refreshClasses();
        } catch { alert("変更できませんでした。"); toggle.disabled = false; }
      };
      return el("div", {className:"admin-row"}, el("div", {}, el("strong", {textContent:row.name}),
        el("small", {textContent:row.id+" · "+(row.active ? "申請受付中" : "受付停止")})), toggle);
    });
    adminArea.hidden = false;
    adminArea.replaceChildren(el("h4", {textContent:"緊急停止（管理者）"}),
      el("p", {className:"auth-note", textContent:paused ? "現在、緊急停止中です。管理者以外は利用できません。" : "通常運用中です。"}), stop,
      el("h4", {textContent:"クラス設定（管理者）"}), form, ...rows);
  }

  function mount() {
    const host = document.getElementById("teacher-insights-tab");
    if (host && !panel.isConnected) host.querySelector(".section-heading")?.after(panel);
  }
  loadButton.onclick = loadRoster;
  classSelect.onchange = () => { roster = []; list.replaceChildren(); bulk.hidden = true; learning.replaceChildren(); status.textContent = ""; };
  search.oninput = renderRoster;
  statusFilter.onchange = renderRoster;

  window.addEventListener("mathpractice-authenticated", event => {
    version++;
    const {user, profile} = event.detail || {};
    const db = window.mathPracticeFirebase?.db;
    ctx = ["teacher","admin"].includes(profile?.role) && db ? {db, user, profile} : null;
    roster = [];
    list.replaceChildren(); learning.replaceChildren(); bulk.hidden = true; adminArea.hidden = true; status.textContent = "";
    if (!ctx) return;
    mount();
    refreshClasses().catch(() => { status.textContent = "クラス一覧を取得できませんでした。"; });
  });
  window.addEventListener("mathpractice-access-revoked", () => {
    version++; ctx = null; roster = [];
    list.replaceChildren(); learning.replaceChildren(); adminArea.replaceChildren(); status.textContent = "";
  });

  window.MathPracticeAccount = {apply};
})();
