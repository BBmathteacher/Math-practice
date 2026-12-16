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

  // Class codes: 6 characters without look-alikes (0/O, 1/I/L). A code only lets a student apply.
  const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const CODE = /^[A-HJKMNP-Z2-9]{6}$/;
  const normalizeCode = value => String(value || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
  function newCode() {
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    return [...bytes].map(b => CODE_CHARS[b % CODE_CHARS.length]).join("");
  }
  function joinLink(code) { return location.origin + location.pathname + "?code=" + code; }
  // A code from the join link (?code=XXXXXX) is remembered for this browser tab until the application is sent.
  const linkCode = (() => {
    const fromUrl = normalizeCode(new URLSearchParams(location.search).get("code"));
    if (CODE.test(fromUrl)) { try { sessionStorage.setItem("mp-join-code", fromUrl); } catch {} return fromUrl; }
    try { return sessionStorage.getItem("mp-join-code") || ""; } catch { return ""; }
  })();
  async function lookupCode(db, code) {
    const entry = await db.collection("mpClassCodes").doc(code).get({source:"server"});
    const classId = entry.data()?.classId;
    if (!classId) throw new Error("missing");
    const row = await db.collection("mpClasses").doc(classId).get({source:"server"});
    if (!row.exists || row.data().active !== true) throw new Error("inactive");
    return {classId, name:row.data().name, schoolYear:row.data().schoolYear};
  }

  // ---- Student application -----------------------------------------------------------------------
  function apply(db, user) {
    return new Promise(resolve => {
      const message = el("p", {className:"auth-error hidden", role:"alert"});
      const code = el("input", {name:"code", required:true, maxLength:6, autocomplete:"off", autocapitalize:"characters",
        spellcheck:false, placeholder:"例：K7M2QX", className:"join-code-input", value:linkCode});
      const found = el("p", {className:"join-class", role:"status"});
      const name = el("input", {name:"name", required:true, maxLength:40, autocomplete:"name", placeholder:"例：静岡 太郎"});
      const number = el("input", {name:"number", type:"number", min:1, max:99, required:true, inputMode:"numeric", placeholder:"例：12"});
      const submit = el("button", {className:"primary-button auth-submit", type:"submit", textContent:"申請する"});
      const cancel = el("button", {className:"secondary-button", type:"button", textContent:"やめる"});
      const form = el("form", {},
        el("div", {className:"dialog-heading"}, el("div", {},
          el("span", {className:"eyebrow", textContent:"FIRST REGISTRATION"}), el("h2", {textContent:"Math Practice 利用申請"}))),
        el("p", {className:"auth-note", textContent:"先生が表示したクラスコードを入力してください。先生が承認すると演習を始められます。"}),
        el("label", {}, "クラスコード（6文字）", code), found, el("label", {}, "氏名", name), el("label", {}, "出席番号", number),
        message, submit, cancel);
      const dialog = el("dialog", {className:"editor-dialog auth-dialog", id:"apply-dialog"}, form);
      document.body.append(dialog);
      const finish = value => { dialog.close(); dialog.remove(); resolve(value); };
      const fail = text => { message.textContent = text; message.classList.remove("hidden"); };
      let target = null, lookup = 0;
      async function check() {
        const value = normalizeCode(code.value);
        if (code.value !== value) code.value = value;
        target = null;
        found.textContent = "";
        if (value.length < 6) return;
        const current = ++lookup;
        found.textContent = "確認中…";
        try {
          const row = await lookupCode(db, value);
          if (current !== lookup) return;
          target = {...row, code:value};
          found.textContent = "クラス：" + row.name + "（" + row.schoolYear + "年度）";
          if (!name.value) name.focus();
        } catch {
          if (current === lookup) found.textContent = "このクラスコードは見つかりません。先生が表示しているコードを確かめてください。";
        }
      }
      code.oninput = check;
      cancel.onclick = () => finish(false);
      dialog.addEventListener("cancel", () => finish(false));
      form.onsubmit = async event => {
        event.preventDefault();
        message.classList.add("hidden");
        if (!target) await check();
        if (!target) { fail("クラスコードを確かめてください。"); return; }
        const row = {role:"student", status:"pending", name:name.value.trim().replace(/\s+/g, " "), classId:target.classId,
          number:Number(number.value), code:target.code};
        if (!validName(row.name) || !validNumber(row.number)) {
          fail("氏名と出席番号（1〜99）を入力してください。");
          return;
        }
        submit.disabled = true;
        try {
          const batch = db.batch();
          batch.set(db.collection("mpAccess").doc(user.uid), {...row, createdAt:stamp()});
          batch.set(db.collection("mpRoster").doc(seat(row.classId,row.number)), {uid:user.uid, classId:row.classId, number:row.number});
          await batch.commit();
          try { sessionStorage.removeItem("mp-join-code"); } catch {}
          finish(true);
        } catch (error) {
          fail(error?.code === "permission-denied"
            ? "この出席番号はすでに申請されています。番号を確かめ、誤りがなければ先生に伝えてください。"
            : "申請を送信できませんでした。通信状態を確認して再度お試しください。");
          submit.disabled = false;
        }
      };
      dialog.showModal();
      if (linkCode) check(); else code.focus();
    });
  }

  // ---- Staff panel -------------------------------------------------------------------------------
  let ctx = null, version = 0, roster = [], classes = [];
  const panel = el("section", {id:"account-panel", className:"panel account-workspace"});
  const classSelect = el("select", {name:"classId", "aria-label":"クラス"});
  const search = el("input", {type:"search", placeholder:"氏名・出席番号で検索", "aria-label":"生徒検索"});
  const statusFilter = el("select", {"aria-label":"状態"},
    el("option", {value:"", textContent:"すべての状態"}),
    ...Object.entries(STATUS).map(([value,label]) => el("option", {value, textContent:label})));
  const loadButton = el("button", {type:"button", className:"secondary-button", textContent:"クラス名簿を表示"});
  const status = el("p", {role:"status"});
  const list = el("div", {className:"account-list"});
  const bulk = el("div", {className:"account-bulk", hidden:true});
  const codesArea = el("div", {className:"account-codes"});
  const approvalBar = el("div", {className:"account-approval"});
  const selected = new Set();
  let unwatch = null;
  const stopWatch = () => { if (unwatch) { unwatch(); unwatch = null; } };
  const learning = el("div", {className:"account-learning"});
  const adminArea = el("div", {className:"account-admin", hidden:true});
  panel.append(el("h3", {textContent:"生徒アカウント管理"}),
    el("p", {className:"auth-note", textContent:"クラスコードを生徒に示し、届いた申請を本人確認のうえ承認します。名簿は自動で更新されます（最大100人／クラス）。"}),
    el("div", {className:"account-controls"}, el("label", {}, "クラス ", classSelect), loadButton, search, statusFilter),
    codesArea, status, approvalBar, list, bulk, learning, adminArea);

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

  // The roster of the selected class is watched live, so applications appear while students register.
  async function loadRoster() {
    const classId = classSelect.value, current = ++version;
    stopWatch();
    selected.clear();
    if (!ctx || !classId) { status.textContent = "担当クラスが登録されていません。管理者に確認してください。"; return; }
    status.textContent = "読み込み中…";
    renderCodes(classId, current);
    let first = true;
    unwatch = ctx.db.collection("mpAccess").where("classId","==",classId).where("role","==","student").limit(PAGE)
      .onSnapshot(snapshot => {
        if (current !== version) return;
        roster = snapshot.docs.map(doc => ({uid:doc.id, ...doc.data()})).sort((a,b) => a.number - b.number);
        for (const uid of [...selected]) if (!roster.some(row => row.uid === uid && row.status === "pending")) selected.delete(uid);
        status.textContent = summary(classId, snapshot.size === PAGE);
        renderRoster();
        renderBulk();
        if (first) { first = false; renderLearningControls(); }
      }, () => {
        if (current === version) status.textContent = "名簿を取得できませんでした。担当クラス・権限・接続を確認してください。";
      });
  }

  // Counts and attendance numbers. Two accounts can never hold the same number (one roster document per
  // class and number), so the teacher only needs to look for numbers nobody has registered yet.
  function summary(classId, full) {
    const count = state => roster.filter(row => row.status === state).length;
    const numbers = new Set(roster.map(row => row.number));
    const top = Math.min(100, Math.max(0, ...numbers));
    const gaps = [];
    for (let n = 1; n < top; n++) if (!numbers.has(n)) gaps.push(n);
    return className(classId) + "：登録 " + roster.length + "人（承認待ち " + count("pending") + "・利用可 " + count("approved")
      + (count("suspended") ? "・停止 " + count("suspended") : "") + "）。出席番号の重複はありません"
      + (gaps.length ? "。未登録の番号：" + gaps.length + "件" : "") + (full ? "（100人を超える分は表示されません）" : "");
  }

  async function approveSelected(button) {
    const targets = roster.filter(row => row.status === "pending" && selected.has(row.uid));
    if (!targets.length) return;
    button.disabled = true;
    let done = 0;
    try {
      for (let i = 0; i < targets.length; i += 20) {
        const batch = ctx.db.batch();
        for (const row of targets.slice(i, i + 20)) {
          batch.update(ctx.db.collection("mpAccess").doc(row.uid), {status:"approved", updatedAt:stamp(), updatedBy:actor()});
        }
        await batch.commit();
        done += Math.min(20, targets.length - i);
      }
      status.textContent = done + "人を承認しました。";
    } catch {
      status.textContent = (done ? done + "人を承認しました。" : "") + "残りを承認できませんでした。名簿を確認してもう一度押してください。";
    } finally { button.disabled = false; }
  }

  function renderApprovalBar() {
    const pending = roster.filter(row => row.status === "pending");
    if (!pending.length) { approvalBar.replaceChildren(); return; }
    const all = el("button", {type:"button", className:"secondary-button",
      textContent:selected.size === pending.length ? "選択を解除" : "承認待ちをすべて選択"});
    all.onclick = () => {
      if (selected.size === pending.length) selected.clear(); else for (const row of pending) selected.add(row.uid);
      renderRoster();
    };
    const go = el("button", {type:"button", className:"primary-button", textContent:"選択した " + selected.size + "人を承認",
      disabled:!selected.size});
    go.onclick = () => approveSelected(go);
    approvalBar.replaceChildren(el("p", {className:"auth-note",
      textContent:"氏名と出席番号を確かめてから選択してください。番号の誤りは「却下」で取り消すと、その番号が空きます。"}), all, go);
  }

  // ---- Class codes (teacher of the class or administrator) ------------------------------------------
  async function renderCodes(classId, current) {
    codesArea.replaceChildren(el("p", {className:"auth-note", textContent:"クラスコードを確認中…"}));
    let codes = [];
    try {
      const snap = await ctx.db.collection("mpClassCodes").where("classId","==",classId).limit(20).get({source:"server"});
      codes = snap.docs.map(doc => ({code:doc.id, ...doc.data()})).filter(row => row.active)
        .sort((a,b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
    } catch {
      if (current === version) codesArea.replaceChildren(el("p", {className:"auth-note", textContent:"クラスコードを取得できませんでした。"}));
      return;
    }
    if (current !== version) return;
    const active = codes[0]?.code;
    const issue = el("button", {type:"button", className:active ? "secondary-button" : "primary-button",
      textContent:active ? "コードを変更する" : "クラスコードを発行"});
    issue.onclick = async () => {
      if (active && !confirm("新しいコードに変えると、今のコードでは申請できなくなります（申請済みの生徒には影響しません）。変更しますか？")) return;
      issue.disabled = true;
      try {
        const batch = ctx.db.batch();
        for (const row of codes) batch.update(ctx.db.collection("mpClassCodes").doc(row.code), {active:false, updatedAt:stamp(), updatedBy:actor()});
        batch.set(ctx.db.collection("mpClassCodes").doc(newCode()), {classId, active:true, createdAt:stamp(), createdBy:actor()});
        await batch.commit();
      } catch { alert("コードを発行できませんでした。クラスが申請受付中か確認してください。"); }
      renderCodes(classId, version);
    };
    if (!active) {
      codesArea.replaceChildren(el("div", {className:"join-code-box"}, el("p", {textContent:"このクラスのコードはまだありません。"}), issue));
      return;
    }
    const show = el("button", {type:"button", className:"primary-button", textContent:"大きく表示"});
    show.onclick = () => showCode(active, className(classId));
    const copy = el("button", {type:"button", className:"secondary-button", textContent:"申請用リンクをコピー"});
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(joinLink(active)); copy.textContent = "コピーしました"; }
      catch { prompt("申請用リンク", joinLink(active)); }
    };
    codesArea.replaceChildren(el("div", {className:"join-code-box"},
      el("span", {textContent:"クラスコード"}), el("strong", {className:"join-code", textContent:active}), show, copy, issue));
  }

  function showCode(code, label) {
    const close = el("button", {type:"button", className:"secondary-button", textContent:"閉じる"});
    const dialog = el("dialog", {className:"join-code-dialog"},
      el("p", {textContent:label + "　Math Practice 利用申請"}),
      el("p", {className:"join-code-big", textContent:code}),
      el("p", {textContent:"① Googleでログイン ② 生徒を選ぶ ③ このコード・氏名・出席番号を入力"}),
      el("p", {className:"join-code-link", textContent:joinLink(code)}), close);
    document.body.append(dialog);
    close.onclick = () => { dialog.close(); dialog.remove(); };
    dialog.addEventListener("close", () => dialog.remove());
    dialog.showModal();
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
          try { await run(); }
          catch { status.textContent = "更新できませんでした。最新の名簿を再表示して確認してください。"; }
          finally { button.disabled = false; }
        };
        actions.append(button);
      };
      let pick = null;
      if (row.status === "pending") {
        pick = el("input", {type:"checkbox", checked:selected.has(row.uid), "aria-label":row.number+"番を選択"});
        pick.onchange = () => { if (pick.checked) selected.add(row.uid); else selected.delete(row.uid); renderApprovalBar(); };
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
      return el("div", {className:"admin-row account-row" + (row.status === "pending" ? " is-pending" : "")},
        el("label", {className:"account-who"}, pick, el("strong", {textContent:row.number+"番 "+(row.name || "（氏名未登録）")}),
          el("small", {textContent:STATUS[row.status] || row.status})),
        row.status === "pending" ? actions : el("details", {className:"account-row-menu"}, el("summary", {"aria-label":row.number+"番の操作", textContent:"操作 …"}), actions));
    }));
    if (!rows.length) list.append(el("p", {className:"empty-state", textContent:roster.length ? "条件に合う生徒はいません。" : "このクラスの申請はまだありません。"}));
    renderApprovalBar();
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
    const out = el("div", {}), note = el("p", {role:"status"});
    let cache = null, token = 0;
    const classId = classSelect.value;
    // Plan D: only records created since this device last read the class are fetched (class-records.js).
    async function fetch() {
      const current = ++token;
      go.disabled = true;
      note.textContent = "読み込み中…";
      try {
        const result = await window.MathPracticeClassRecords.sync({db:ctx.db, uid:ctx.user.uid, classId,
          Timestamp:firebase.firestore.Timestamp}, from.value);
        if (current !== token) return;
        cache = result.cache;
        window.mathPracticeClassStats = result.stats;
        note.textContent = (result.stats.mode === "full" ? "学習記録を読み込みました" : "新しい学習記録 "+result.stats.fetched+"件を取得しました（それ以前の分はこの端末に保存済み）")+"。";
        draw();
      } catch {
        if (current === token) note.textContent = "学習状況を取得できませんでした。権限・接続・索引の設定を確認してください。";
      } finally { if (current === token) go.disabled = false; }
    }
    function draw() {
      const {byUid, total} = window.MathPracticeClassRecords.summarize(cache, from.value, to.value);
      const people = roster.filter(row => row.status === "approved");
      const lines = people.map(row => ({row, s:byUid.get(row.uid) || {n:0, ok:0, last:""}}));
      const table = el("table", {className:"account-table"},
        el("thead", {}, el("tr", {}, ...["番号","氏名","演習数","正答率","最終日"].map(h => el("th", {textContent:h})))),
        el("tbody", {}, ...lines.map(({row, s}) => el("tr", {},
          el("td", {textContent:row.number}), el("td", {textContent:row.name || ""}), el("td", {textContent:s.n}),
          el("td", {textContent:s.n ? Math.round(s.ok / s.n * 100)+"%" : "—"}), el("td", {textContent:s.last || "—"})))));
      const active = lines.filter(line => line.s.n).length;
      out.replaceChildren(el("p", {textContent:"取組 "+active+"人／利用可 "+people.length+"人・総演習 "+total+"問（生徒の端末で未送信の分は含みません）"}), table);
    }
    go.onclick = () => fetch();
    to.onchange = () => { if (cache) draw(); };
    learning.replaceChildren(el("h4", {textContent:"クラスの学習状況"}),
      el("div", {className:"account-controls"}, el("label", {}, "開始 ", from), el("label", {}, "終了 ", to), go), note, out);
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
        // Every new class gets its code at once, so the teacher can show it to the students.
        await ctx.db.collection("mpClassCodes").doc(newCode()).set({classId:id, active:true, createdAt:stamp(), createdBy:actor()});
        await refreshClasses();
        classSelect.value = id;
        await loadRoster();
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
    adminArea.replaceChildren(...(ctx.viewRole === "teacher" ? [] : [el("h4", {textContent:"緊急停止（管理者）"}),
      el("p", {className:"auth-note", textContent:paused ? "現在、緊急停止中です。管理者以外は利用できません。" : "通常運用中です。"}), stop]),
      el("h4", {textContent:"クラス設定"}), form, ...rows);
    form.id = "account-create-class";
    const createShortcut = document.getElementById("teacher-create-class");
    if (createShortcut) { createShortcut.hidden = ctx.viewRole !== "teacher"; createShortcut.onclick = () => { form.scrollIntoView({behavior:"smooth",block:"center"}); label.focus({preventScroll:true}); }; }
  }

  function mount() {
    const host = document.getElementById(ctx?.viewRole === "teacher" ? "teacher-home-view" : "teacher-insights-tab");
    if (host) (host.querySelector("#teacher-roster-column .section-heading") || host.querySelector(".section-heading"))?.after(panel);
  }
  loadButton.onclick = loadRoster;
  classSelect.onchange = () => { loadRoster(); };
  search.oninput = renderRoster;
  statusFilter.onchange = renderRoster;

  window.addEventListener("mathpractice-authenticated", event => {
    version++; stopWatch();
    const {user, profile, viewRole} = event.detail || {};
    const db = window.mathPracticeFirebase?.db;
    ctx = ["teacher","admin"].includes(profile?.role) && db ? {db, user, profile, viewRole} : null;
    roster = [];
    list.replaceChildren(); learning.replaceChildren(); bulk.hidden = true; adminArea.hidden = true; status.textContent = "";
    if (!ctx) return;
    mount();
    const activeContext = ctx;
    refreshClasses().then(() => { if (ctx === activeContext && ctx.viewRole === "teacher") return loadRoster(); }).catch(() => { status.textContent = "クラス一覧を取得できませんでした。"; });
  });
  window.addEventListener("mathpractice-access-revoked", () => {
    version++; stopWatch(); ctx = null; roster = []; selected.clear(); codesArea.replaceChildren(); approvalBar.replaceChildren();
    list.replaceChildren(); learning.replaceChildren(); adminArea.replaceChildren(); status.textContent = "";
  });

  window.MathPracticeAccount = {apply};
})();
