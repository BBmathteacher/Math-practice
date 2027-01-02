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
  // Attendance numbers: 1-99 (accounts registered so far) or 4 digits such as 2301 (grade, class, number).
  const validNumber = value => Number.isInteger(value) && value >= 1 && value <= 9999;
  const NUMBER_HINT = "出席番号（4桁の場合は 学年・組・番号。例：2301）";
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
      const number = el("input", {name:"number", type:"number", min:1, max:9999, required:true, inputMode:"numeric", placeholder:"例：2301"});
      const submit = el("button", {className:"primary-button auth-submit", type:"submit", textContent:"申請する"});
      const cancel = el("button", {className:"secondary-button", type:"button", textContent:"やめる"});
      const form = el("form", {},
        el("div", {className:"dialog-heading"}, el("div", {},
          el("span", {className:"eyebrow", textContent:"FIRST REGISTRATION"}), el("h2", {textContent:"Math Practice 利用申請"}))),
        el("p", {className:"auth-note", textContent:"先生が表示したクラスコードを入力してください。先生が承認すると演習を始められます。"}),
        el("label", {}, "クラスコード（6文字）", code), found, el("label", {}, "氏名", name), el("label", {}, NUMBER_HINT, number),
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
          fail("氏名と出席番号（1〜9999。4桁の例：2301）を入力してください。");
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

  // ---- Staff workspace ---------------------------------------------------------------------------
  // Teacher home: teaching-group cards, the day's key figures, the class roster (table) and the class
  // learning analysis. Administrator screen: class settings and system settings. Reads are kept small:
  // the selected class's roster is watched live (it changes while students apply); the other groups'
  // counts are read once and kept for 10 minutes in this tab; learning records come from the device
  // copy (class-records.js) and only new records are asked for.
  let ctx = null, version = 0, roster = [], classes = [], records = null, recordsState = "none";
  const groupInfo = new Map(); // classId -> {count, pending, suspended, code}
  const panel = el("section", {id:"account-panel", className:"panel account-workspace"});
  const classSelect = el("select", {name:"classId", "aria-label":"授業集団"});
  const search = el("input", {type:"search", placeholder:"氏名・出席番号で検索", "aria-label":"生徒検索"});
  const statusFilter = el("select", {"aria-label":"状態"},
    el("option", {value:"", textContent:"すべての状態"}),
    ...Object.entries(STATUS).map(([value,label]) => el("option", {value, textContent:label})));
  const loadButton = el("button", {type:"button", className:"secondary-button compact", textContent:"名簿を更新", title:"名簿を読み込み直す"});
  const status = el("p", {role:"status", className:"roster-status"});
  const chips = el("div", {className:"roster-chips"});
  const list = el("div", {className:"account-list"});
  const bulk = el("details", {className:"account-bulk", hidden:true});
  const codesArea = el("div", {className:"account-codes"});
  const approvalBar = el("div", {className:"account-approval"});
  const gapsArea = el("div", {className:"roster-gaps"});
  const selected = new Set();
  let unwatch = null;
  const stopWatch = () => { if (unwatch) { unwatch(); unwatch = null; } };
  const learning = el("div", {className:"account-learning"});
  const adminArea = el("div", {className:"account-admin", hidden:true});
  panel.append(
    el("div", {className:"account-controls roster-toolbar"}, el("label", {}, "授業集団 ", classSelect), search, statusFilter, loadButton),
    el("div", {className:"roster-head"}, codesArea, chips), status, approvalBar, list, gapsArea, learning, bulk);

  const isAdmin = () => ctx?.profile.role === "admin";
  const actor = () => ctx.user.uid;
  const className = id => classes.find(row => row.id === id)?.name || id;
  const today = () => new Date().toLocaleDateString("sv-SE", {timeZone:"Asia/Tokyo"});
  const shiftDay = (d, n) => { const t = new Date(d + "T00:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const pct = (ok, n) => n ? Math.round(ok / n * 100) + "%" : "—";
  const host = id => document.getElementById(id);
  // A stable colour per group (subject words first, then a hash of the name).
  function groupColor(name) {
    const text = String(name || "");
    const subject = [["Ⅲ","#7c3aed"],["Ⅱ","#2563eb"],["Ⅰ","#0891b2"],["A","#059669"],["B","#d97706"],["C","#db2777"]]
      .find(([k]) => text.includes("数学" + k) || text.includes("数" + k));
    if (subject) return subject[1];
    const palette = ["#2563eb","#059669","#d97706","#7c3aed","#db2777","#0891b2","#4d7c0f","#b45309"];
    let h = 0; for (const c of text) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return palette[h % palette.length];
  }

  async function refreshClasses() {
    const db = ctx.db;
    const snapshot = await db.collection("mpClasses").limit(PAGE).get({source:"server"});
    const all = snapshot.docs.map(doc => ({id:doc.id, ...doc.data()}));
    const allowed = isAdmin() ? all : all.filter(row => (ctx.profile.classIds || []).includes(row.id));
    const assigned = isAdmin() ? [] : (ctx.profile.classIds || []).filter(id => !all.some(row => row.id === id))
      .map(id => ({id, name:id, schoolYear:0, active:false}));
    classes = [...allowed, ...assigned].sort((a,b) => (b.schoolYear - a.schoolYear) || String(a.name).localeCompare(b.name,"ja"));
    const keep = classSelect.value || sessionGet("mp-staff-class");
    classSelect.replaceChildren(...classes.map(row => el("option", {value:row.id,
      textContent:row.name+(row.schoolYear ? "（"+row.schoolYear+"）" : "")+(row.active ? "" : "・受付停止")})));
    if (classes.some(row => row.id === keep)) classSelect.value = keep;
    if (isAdmin() && ctx.viewRole !== "teacher") renderClassAdmin();
    renderGroups();
  }
  function sessionGet(key) { try { return sessionStorage.getItem(key) || ""; } catch { return ""; } }
  function sessionSet(key, value) { try { sessionStorage.setItem(key, value); } catch {} }

  // ---- Teaching groups (cards) --------------------------------------------------------------------
  const GROUP_TTL = 10 * 60 * 1000;
  function groupCache() { try { return JSON.parse(sessionStorage.getItem("mp-staff-groups:" + ctx.user.uid) || "{}"); } catch { return {}; } }
  function rememberGroup(classId, info) {
    groupInfo.set(classId, info);
    const all = groupCache(); all[classId] = {...info, at:Date.now()};
    sessionSet("mp-staff-groups:" + ctx.user.uid, JSON.stringify(all));
  }
  // Counts of the groups that are not open: one read of each roster, at most every 10 minutes per tab.
  async function loadGroupCounts(current) {
    const cached = groupCache();
    const visible = classes.filter(row => ctx.viewRole === "teacher" ? true : false);
    // The open class: its roster and codes are read by loadRoster() at the same time, so they are not asked twice.
    // In saving mode the other classes show 「—」 until they are opened.
    const more = window.MathPracticeSaver?.allows("overview") !== false;
    const targets = visible.filter(row => row.id !== classSelect.value && (more || cached[row.id])).slice(0, 12);
    await Promise.all(targets.map(async row => {
      const hit = cached[row.id];
      if (hit && (!more || Date.now() - hit.at < GROUP_TTL)) { groupInfo.set(row.id, hit); return; }
      try {
        const [people, codes] = await Promise.all([
          ctx.db.collection("mpAccess").where("classId","==",row.id).where("role","==","student").limit(PAGE).get({source:"server"}),
          ctx.db.collection("mpClassCodes").where("classId","==",row.id).limit(20).get({source:"server"})]);
        const rows = people.docs.map(doc => doc.data()).filter(r => r.status !== "graduated");
        const code = codes.docs.filter(doc => doc.data().active).sort((a,b) => (b.data().createdAt?.toMillis?.() || 0) - (a.data().createdAt?.toMillis?.() || 0))[0]?.id || "";
        rememberGroup(row.id, {count:rows.length, pending:rows.filter(r => r.status === "pending").length,
          suspended:rows.filter(r => r.status === "suspended").length, code});
      } catch {}
    }));
    if (current === version) renderGroups();
  }
  function renderGroups() {
    const target = host("teacher-groups");
    if (!target || !ctx || ctx.viewRole !== "teacher") return;
    if (!classes.length) {
      target.replaceChildren(el("p", {className:"empty-state", textContent:isAdmin()
        ? "授業集団がまだありません。「＋ 新規集団作成」から作成してください。"
        : "担当の授業集団が登録されていません。管理者に担当の登録を依頼してください。"}));
      return;
    }
    target.replaceChildren(...classes.map(row => {
      const info = groupInfo.get(row.id), current = row.id === classSelect.value;
      const open = el("button", {type:"button", className:"primary-button compact", textContent:"名簿・承認"});
      open.onclick = event => { event.stopPropagation(); selectGroup(row.id); window.MathPracticeDashboard?.open("roster"); };
      const study = el("button", {type:"button", className:"secondary-button compact", textContent:"学習状況"});
      study.onclick = event => { event.stopPropagation(); selectGroup(row.id); window.MathPracticeDashboard?.open("analysis"); };
      const card = el("article", {className:"group-card" + (current ? " is-current" : "") + (row.active ? "" : " is-inactive"),
        tabIndex:0, "aria-pressed":String(current)},
        el("div", {className:"group-top"},
          el("strong", {className:"group-name", textContent:row.name}),
          current ? el("span", {className:"group-badge", textContent:"選択中"}) : null),
        el("div", {className:"group-meta"},
          el("span", {textContent:info ? "登録 " + info.count + "人" : "登録 —"}),
          info?.pending ? el("span", {className:"group-pending", textContent:"承認待ち " + info.pending}) : null,
          el("span", {className:"group-code", textContent:info?.code ? "コード " + info.code : (info ? "コード未発行" : "")})),
        el("small", {className:"group-sub", textContent:(row.schoolYear ? row.schoolYear + "年度" : "") + (row.active ? "" : "・申請受付停止")}),
        el("div", {className:"group-actions"}, open, study));
      card.style.setProperty("--group", groupColor(row.name));
      card.onclick = () => selectGroup(row.id);
      card.onkeydown = event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); selectGroup(row.id); } };
      return card;
    }));
  }
  function selectGroup(classId) {
    if (!classes.some(row => row.id === classId)) return;
    if (classSelect.value !== classId) { classSelect.value = classId; loadRoster(); }
    renderGroups();
  }

  // ---- Key figures (teacher home) -------------------------------------------------------------------
  function kpi(label, value, note, tone) {
    return el("div", {className:"kpi" + (tone ? " kpi-" + tone : "")}, el("span", {className:"kpi-label", textContent:label}),
      el("strong", {className:"kpi-value", textContent:value}), el("small", {textContent:note || ""}));
  }
  let deliveryNote = null; // {weekly: "配信中" | "なし" | null, daily: number}
  function renderKpis() {
    const target = host("teacher-kpis");
    if (!target || !ctx || ctx.viewRole !== "teacher") return;
    const classId = classSelect.value;
    if (!classId) { target.replaceChildren(); return; }
    const live = roster.filter(row => row.status !== "graduated");
    const pending = live.filter(row => row.status === "pending").length;
    let todayPeople = "—", todayN = "—", rate = "—", note = "未取得";
    if (recordsState === "ready" && records) {
      const {byUid, total} = window.MathPracticeClassRecords.summarize(records, today(), today());
      let ok = 0; for (const s of byUid.values()) ok += s.ok;
      todayPeople = byUid.size + "人"; todayN = total + "問"; rate = pct(ok, total); note = "本日・送信済みの記録";
    } else if (recordsState === "loading") note = "読み込み中";
    else if (recordsState === "error") note = "取得できません";
    const daily = window.MathPracticeApp?.dailyCount?.() ?? null;
    const weeklyText = deliveryNote?.weekly;
    const weeklyRunning = Number(/^配信中 (\d+)件/.exec(weeklyText || "")?.[1] || 0);
    const tasks = daily === null && !weeklyText ? "—" : String((daily || 0) + weeklyRunning) + "件";
    const taskNote = [daily ? "5min Review " + daily : "", weeklyRunning || /予約/.test(weeklyText || "") ? "Weekly " + weeklyText : weeklyText === "未有効" ? "Weekly 未有効" : ""]
      .filter(Boolean).join("・") || (daily === null ? "未取得" : "配信なし");
    target.replaceChildren(
      el("p", {className:"kpi-caption", textContent:className(classId) + " の状況"}),
      kpi("登録生徒", live.length + "人", "承認待ち・停止を含む"),
      kpi("承認待ち", pending + "人", pending ? "名簿から承認できます" : "", pending ? "alert" : ""),
      kpi("本日の学習", todayPeople, note),
      kpi("本日の延べ演習", todayN, note),
      kpi("本日の全体正答率", rate, note),
      kpi("配信中の課題", tasks, taskNote));
    const tile = target.querySelector(".kpi-alert");
    if (tile) { tile.tabIndex = 0; tile.onclick = () => window.MathPracticeDashboard?.open("roster"); }
    // Running challenges: open the Weekly screen, which lists them with their ranking first.
    const tasksTile = [...target.querySelectorAll(".kpi")].find(k => k.querySelector(".kpi-label")?.textContent === "配信中の課題");
    const weeklyButton = document.querySelector('#teacher-home-view [data-action="weekly"] button');
    if (tasksTile && weeklyButton && weeklyRunning) {
      tasksTile.tabIndex = 0; tasksTile.classList.add("kpi-link"); tasksTile.title = "ランキング・参加状況を開く";
      tasksTile.onclick = () => weeklyButton.click();
      tasksTile.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); weeklyButton.click(); } };
    }
  }
  async function loadDeliveryNote(classId, current) {
    deliveryNote = {weekly:null};
    try {
      // Running challenges of the class (several per class): one bounded query, plus a delivery made before
      // several challenges were possible (mpClasses/{classId}/weekly/event) until it ends.
      const now = Date.now(), cls = ctx.db.collection("mpClasses").doc(classId);
      const [list, legacy] = await Promise.all([
        cls.collection("weeklyEvents").where("until", ">", window.firebase.firestore.Timestamp.fromMillis(now)).limit(20).get({source:"server"}),
        cls.collection("weekly").doc("event").get({source:"server"}).catch(() => null)]);
      const events = list.docs.map(d => d.data()).filter(e => !e.endedAt);
      const old = legacy?.data();
      if (old && now < old.until.toMillis()) events.push(old);
      const running = events.filter(e => e.from.toMillis() <= now).length, planned = events.length - running;
      deliveryNote.weekly = running ? "配信中 " + running + "件" + (planned ? "・予約 " + planned + "件" : "")
        : planned ? "予約 " + planned + "件" : "なし";
    } catch (error) { deliveryNote.weekly = error?.code === "permission-denied" ? "未有効" : null; }
    if (current === version) renderKpis();
  }

  // The roster of the selected class is watched live, so applications appear while students register.
  async function loadRoster() {
    const classId = classSelect.value, current = ++version;
    stopWatch();
    selected.clear();
    records = null; recordsState = "none";
    if (!ctx || !classId) {
      status.textContent = isAdmin() ? "授業集団を作成すると名簿が表示されます。" : "担当の授業集団が登録されていません。管理者に確認してください。";
      renderKpis();
      return;
    }
    sessionSet("mp-staff-class", classId);
    status.textContent = "読み込み中…";
    renderCodes(classId, current);
    let first = true;
    unwatch = ctx.db.collection("mpAccess").where("classId","==",classId).where("role","==","student").limit(PAGE)
      .onSnapshot(snapshot => {
        if (current !== version) return;
        roster = snapshot.docs.map(doc => ({uid:doc.id, ...doc.data()})).sort((a,b) => a.number - b.number);
        for (const uid of [...selected]) if (!roster.some(row => row.uid === uid && row.status === "pending")) selected.delete(uid);
        status.textContent = snapshot.size === PAGE ? "100人を超える分は表示されません。" : "";
        const live = roster.filter(r => r.status !== "graduated");
        rememberGroup(classId, {...(groupInfo.get(classId) || {}), count:live.length,
          pending:live.filter(r => r.status === "pending").length, suspended:live.filter(r => r.status === "suspended").length});
        renderChips(); renderRoster(); renderBulk(); renderKpis(); renderGroups();
        if (first) {
          first = false;
          renderLearningControls();
          if (ctx.viewRole === "teacher") { syncRecords(today(), current); loadDeliveryNote(classId, current); }
        }
        window.MathPracticeDashboard?.refreshAnalysis?.();
      }, () => {
        if (current === version) status.textContent = "名簿を取得できませんでした。担当の授業集団・権限・接続を確認してください。";
      });
  }

  function renderChips() {
    const count = state => roster.filter(row => row.status === state).length;
    const live = roster.filter(row => row.status !== "graduated");
    const chip = (label, value, tone) => el("span", {className:"chip" + (tone ? " chip-" + tone : "")}, label + " ", el("b", {textContent:String(value)}));
    // replaceChildren は null を「null」という文字にするので、出さない札は先に外す
    chips.replaceChildren(...[el("strong", {className:"roster-class", textContent:className(classSelect.value)}),
      chip("登録", live.length), chip("承認待ち", count("pending"), count("pending") ? "alert" : ""),
      chip("利用可", count("approved")), chip("利用停止", count("suspended"), count("suspended") ? "muted" : ""),
      count("graduated") ? chip("年度終了", count("graduated"), "muted") : null].filter(Boolean));
    // Missing attendance numbers, per hundred block for 4-digit numbers (2301-2340 ...), collapsed.
    const numbers = new Set(live.map(row => row.number));
    const blocks = new Map();
    for (const n of numbers) { const b = n >= 100 ? Math.floor(n / 100) : 0; blocks.set(b, Math.max(blocks.get(b) || 0, n)); }
    const gaps = [];
    for (const [b, top] of blocks) for (let n = b ? b * 100 + 1 : 1; n < top; n++) if (!numbers.has(n)) gaps.push(n);
    gaps.sort((a,b) => a - b);
    gapsArea.replaceChildren(...(gaps.length ? [el("details", {className:"gaps"},
      el("summary", {textContent:"未登録の番号 " + gaps.length + "件（出席番号の重複は仕組み上ありません）"}),
      el("p", {textContent:gaps.join("、")}))] : []));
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
    if (!pending.length) { approvalBar.replaceChildren(); approvalBar.hidden = true; return; }
    approvalBar.hidden = false;
    const all = el("button", {type:"button", className:"secondary-button compact",
      textContent:selected.size === pending.length ? "選択を解除" : "承認待ちをすべて選択"});
    all.onclick = () => {
      if (selected.size === pending.length) selected.clear(); else for (const row of pending) selected.add(row.uid);
      renderRoster();
    };
    const go = el("button", {type:"button", className:"primary-button compact", textContent:"選択した " + selected.size + "人を承認",
      disabled:!selected.size});
    go.onclick = () => approveSelected(go);
    approvalBar.replaceChildren(el("strong", {textContent:"承認待ち " + pending.length + "人"}),
      el("span", {className:"auth-note", textContent:"氏名と出席番号を確かめて承認してください。誤りは「却下」で取り消すと番号が空きます。"}), all, go);
  }

  // ---- Class codes (teacher of the class or administrator) ------------------------------------------
  async function renderCodes(classId, current) {
    codesArea.replaceChildren(el("span", {className:"auth-note", textContent:"クラスコードを確認中…"}));
    let codes = [];
    try {
      const snap = await ctx.db.collection("mpClassCodes").where("classId","==",classId).limit(20).get({source:"server"});
      codes = snap.docs.map(doc => ({code:doc.id, ...doc.data()})).filter(row => row.active)
        .sort((a,b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
    } catch {
      if (current === version) codesArea.replaceChildren(el("span", {className:"auth-note", textContent:"クラスコードを取得できませんでした。"}));
      return;
    }
    if (current !== version) return;
    const active = codes[0]?.code;
    rememberGroup(classId, {...(groupInfo.get(classId) || {}), code:active || ""});
    renderGroups();
    const issue = el("button", {type:"button", className:active ? "secondary-button compact" : "primary-button compact",
      textContent:active ? "コードを変更" : "クラスコードを発行"});
    issue.onclick = async () => {
      if (active && !confirm("新しいコードに変えると、今のコードでは申請できなくなります（申請済みの生徒には影響しません）。変更しますか？")) return;
      issue.disabled = true;
      try {
        const batch = ctx.db.batch();
        for (const row of codes) batch.update(ctx.db.collection("mpClassCodes").doc(row.code), {active:false, updatedAt:stamp(), updatedBy:actor()});
        batch.set(ctx.db.collection("mpClassCodes").doc(newCode()), {classId, active:true, createdAt:stamp(), createdBy:actor()});
        await batch.commit();
      } catch { alert("コードを発行できませんでした。授業集団が申請受付中か確認してください。"); }
      renderCodes(classId, version);
    };
    if (!active) {
      codesArea.replaceChildren(el("div", {className:"join-code-box"}, el("span", {textContent:"クラスコード未発行"}), issue));
      return;
    }
    const showBig = el("button", {type:"button", className:"primary-button compact", textContent:"大きく表示"});
    showBig.onclick = () => showCode(active, className(classId));
    const copy = el("button", {type:"button", className:"secondary-button compact", textContent:"申請リンクをコピー"});
    copy.onclick = async () => {
      try { await navigator.clipboard.writeText(joinLink(active)); copy.textContent = "コピーしました"; }
      catch { prompt("申請用リンク", joinLink(active)); }
    };
    codesArea.replaceChildren(el("div", {className:"join-code-box"},
      el("span", {textContent:"クラスコード"}), el("strong", {className:"join-code", textContent:active}), showBig, copy, issue));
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

  // Learning figures per student for the roster table: this week (Monday-based) from the device copy.
  function weekStats() {
    if (recordsState !== "ready" || !records) return null;
    const t = today(), d = new Date(t + "T00:00:00Z"), monday = shiftDay(t, -((d.getUTCDay() + 6) % 7));
    return window.MathPracticeClassRecords.summarize(records, monday, t).byUid;
  }

  function renderRoster() {
    const term = search.value.trim().toLowerCase(), wanted = statusFilter.value;
    const rows = roster.filter(row => (!wanted || row.status === wanted)
      && (!term || String(row.name || "").toLowerCase().includes(term) || String(row.number).includes(term)));
    const week = weekStats();
    const body = el("tbody");
    for (const row of rows) {
      const actions = el("div", {className:"account-actions"});
      const act = (label, run, variant = "secondary-button") => {
        const button = el("button", {type:"button", className:variant + " compact", textContent:label});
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
      const s = week?.get(row.uid);
      const menu = row.status === "pending" ? actions
        : el("details", {className:"account-row-menu"}, el("summary", {"aria-label":row.number+"番の操作", textContent:"操作"}), actions);
      body.append(el("tr", {className:"account-row status-" + row.status + (row.status === "pending" ? " is-pending" : "")},
        el("td", {className:"col-pick"}, pick),
        el("td", {className:"col-number", textContent:String(row.number)}),
        el("td", {className:"col-name"}, row.status === "pending" ? el("strong", {textContent:row.name || "（氏名未登録）"}) : el("button", {type:"button",className:"link-button",textContent:row.name || "（氏名未登録）",onclick:()=>openIndividual(row)})),
        el("td", {className:"col-status"}, el("span", {className:"status-pill status-" + row.status, textContent:STATUS[row.status] || row.status})),
        el("td", {className:"col-n", textContent:week ? String(s?.n || 0) : "—"}),
        el("td", {className:"col-rate", textContent:week ? pct(s?.ok || 0, s?.n || 0) : "—"}),
        el("td", {className:"col-last", textContent:week ? (s?.last ? s.last.slice(5).replace("-", "/") : "—") : "—"}),
        el("td", {className:"col-actions"}, menu)));
    }
    const table = el("table", {className:"roster-table"},
      el("thead", {}, el("tr", {}, ...["", "番号", "氏名", "状態", "今週の延べ演習", "全体正答率", "最終学習", "操作"]
        .map((h, i) => el("th", {textContent:h, className:["col-pick","col-number","col-name","col-status","col-n","col-rate","col-last","col-actions"][i]})))),
      body);
    list.replaceChildren(el("div", {className:"table-scroll"}, table));
    if (!rows.length) list.append(el("p", {className:"empty-state", textContent:roster.length ? "条件に合う生徒はいません。" : "この授業集団の申請はまだありません。クラスコードを生徒に示してください。"}));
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
    return new Promise(resolve => {
      const name = el("input", {value:row.name || "", maxLength:40, required:true});
      const target = el("select", {}, ...classes.filter(c => c.active || c.id === row.classId)
        .map(c => el("option", {value:c.id, textContent:c.name+(c.schoolYear ? "（"+c.schoolYear+"）" : "")})));
      target.value = row.classId;
      const number = el("input", {type:"number", min:1, max:9999, value:row.number, required:true});
      const message = el("p", {className:"auth-error hidden", role:"alert"});
      const save = el("button", {type:"submit", className:"primary-button", textContent:"保存"});
      const cancel = el("button", {type:"button", className:"secondary-button", textContent:"キャンセル"});
      const form = el("form", {}, el("h2", {textContent:"生徒情報の修正・クラス変更"}),
        el("label", {}, "氏名", name), el("label", {}, "授業集団", target), el("label", {}, NUMBER_HINT, number),
        message, el("div", {className:"dialog-actions"}, cancel, save));
      const dialog = el("dialog", {className:"editor-dialog"}, form);
      document.body.append(dialog);
      const close = () => { dialog.close(); dialog.remove(); };
      cancel.onclick = () => { close(); resolve(); };
      form.onsubmit = async event => {
        event.preventDefault();
        const next = {name:name.value.trim(), classId:target.value, number:Number(number.value)};
        if (!validName(next.name) || !validNumber(next.number)) {
          message.textContent = "氏名と出席番号（1〜9999）を確認してください。"; message.classList.remove("hidden"); return;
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
            ? "保存できません。移動先の出席番号が使用中か、移動先の授業集団の担当ではありません（4桁番号は Rules 更新後に使えます）。"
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
      textContent:"この授業集団の在籍生徒 "+targets.length+"人を卒業・年度終了にする", disabled:!targets.length});
    button.onclick = async () => {
      if (!confirm(className(classSelect.value)+" の "+targets.length+"人を卒業・年度終了にします。よろしいですか？")) return;
      button.disabled = true;
      try {
        for (let i = 0; i < targets.length; i += 100) {
          const batch = ctx.db.batch();
          for (const row of targets.slice(i, i + 100)) batch.update(ctx.db.collection("mpAccess").doc(row.uid), {status:"graduated", updatedAt:stamp(), updatedBy:actor()});
          await batch.commit();
        }
      } catch { status.textContent = "一括更新できませんでした。"; button.disabled = false; }
    };
    bulk.replaceChildren(el("summary", {textContent:"年度終了の一括処理（管理者）"}),
      el("p", {className:"auth-note", textContent:"進級する生徒は「編集・クラス変更」で新年度の授業集団へ移します。卒業・転出した生徒は年度終了にします。学習記録は削除されません。"}),
      button);
  }

  // ---- Class learning records (device copy, only new records are read) ---------------------------
  async function syncRecords(from, current = version) {
    const classId = classSelect.value;
    if (!ctx || !classId) return null;
    recordsState = "loading"; renderKpis();
    try {
      const result = await window.MathPracticeClassRecords.sync({db:ctx.db, uid:ctx.user.uid, classId,
        Timestamp:firebase.firestore.Timestamp}, from);
      if (current !== version) return null;
      records = result.cache; recordsState = "ready";
      window.mathPracticeClassStats = result.stats;
      renderKpis(); renderRoster();
      window.MathPracticeDashboard?.refreshAnalysis?.();
      return result;
    } catch {
      if (current === version) { recordsState = "error"; renderKpis(); }
      throw new Error("records");
    }
  }

  function renderLearningControls() {
    const from = el("input", {type:"date", value:today()}), to = el("input", {type:"date", value:today()});
    const go = el("button", {type:"button", className:"secondary-button compact", textContent:"学習状況を読み込む"});
    const out = el("div", {}), note = el("p", {role:"status"});
    let token = 0;
    async function fetch() {
      const current = ++token;
      go.disabled = true;
      note.textContent = "読み込み中…";
      try {
        const result = await syncRecords(from.value);
        if (current !== token || !result) return;
        note.textContent = (result.stats.mode === "full" ? "学習記録を読み込みました" : "新しい学習記録 "+result.stats.fetched+"件を取得しました（それ以前の分はこの端末に保存済み）")+"。";
        draw();
      } catch {
        if (current === token) note.textContent = "学習状況を取得できませんでした。権限・接続・索引の設定を確認してください。";
      } finally { if (current === token) go.disabled = false; }
    }
    function draw() {
      if (!records) return;
      const {byUid, total} = window.MathPracticeClassRecords.summarize(records, from.value, to.value);
      const people = roster.filter(row => row.status === "approved");
      const active = people.filter(row => byUid.get(row.uid)?.n).length;
      out.replaceChildren(el("p", {textContent:"取組 "+active+"人／利用可 "+people.length+"人・総演習 "+total+"問（生徒の端末で未送信の分は含みません）"}));
    }
    go.onclick = () => fetch();
    to.onchange = () => draw();
    learning.replaceChildren(el("details", {className:"learning-range"},
      el("summary", {textContent:"期間を指定して学習状況を読み込む"}),
      el("div", {className:"account-controls"}, el("label", {}, "開始 ", from), el("label", {}, "終了 ", to), go), note, out));
  }

  // ---- Learning analysis (teacher work area) ------------------------------------------------------
  function bar(rate, tone) {
    const outer = el("span", {className:"bar" + (tone ? " bar-" + tone : "")});
    outer.append(el("span", {className:"bar-fill", style:"width:" + Math.round(Math.max(0, Math.min(1, rate)) * 100) + "%"}));
    return outer;
  }
  // First-answer analysis is opt-in and paged so teaching activity never triggers an unbounded history read.
  // Only aggregated counts may be exported. The long-term private checkpoint is maintained by the operator CLI.
  const firstAccuracy = new Map();
  window.addEventListener("mathpractice-authenticated", () => firstAccuracy.clear());
  window.addEventListener("mathpractice-access-revoked", () => firstAccuracy.clear());
  // Only the selected student's records are queried; 500 documents per explicit action.
  // No permanent personal history cache. Close/switch/logout invalidates in-flight responses.
  let individualDialog=null;
  function closeIndividual(){ if(individualDialog?.open)individualDialog.close(); individualDialog=null; }
  window.addEventListener("mathpractice-authenticated",closeIndividual);
  window.addEventListener("mathpractice-access-revoked",closeIndividual);
  classSelect.addEventListener("change",closeIndividual);
  function openIndividual(row) {
    if(!ctx || row.classId!==classSelect.value || !roster.some(r=>r.uid===row.uid)) return;
    closeIndividual();
    const lib=window.MathPracticeFirstAccuracy, state=lib.individual(), current=version, classId=classSelect.value;
    const dialog=el("dialog",{className:"editor-dialog individual-karte"});
    individualDialog=dialog;
    const note=el("p",{role:"status",className:"auth-note"}), out=el("div",{}),
      next=el("button",{type:"button",className:"primary-button",textContent:"学習記録を取得"}),
      close=el("button",{type:"button",className:"secondary-button",textContent:"閉じる"});
    let cursor=null, complete=false, pages=0;
    const valid=()=>individualDialog===dialog&&dialog.open&&version===current&&classSelect.value===classId;
    close.onclick=()=>dialog.close();
    dialog.addEventListener("close",()=>{if(individualDialog===dialog)individualDialog=null;dialog.remove();},{once:true});
    async function load(){
      if(!valid()||complete)return;
      next.disabled=true;note.textContent="読み込み中…";
      try {
        let q=ctx.db.collection("mathPracticeAttempts").where("classId","==",classId).where("uid","==",row.uid).orderBy("createdAt").orderBy(firebase.firestore.FieldPath.documentId());
        if(cursor)q=q.startAfter(cursor);
        const snap=await q.limit(500).get({source:"server"});
        if(!valid())return;
        for(const doc of snap.docs)lib.addIndividual(state,doc.id,doc.data());
        if(snap.size)cursor=snap.docs.at(-1);
        complete=snap.size<500;pages++;
        const a=lib.individualReport(state);
        note.textContent=complete?"担当クラスの送信済み全記録を集計しました。":"取得途中です。全期間の数値は取得完了後に表示します。";
        if(complete)out.replaceChildren(el("div",{className:"kpi-row compact"},
          kpi("延べ演習数",a.total+"問","全回答"),kpi("全体正答率",pct(a.correct,a.total),a.correct+" / "+a.total+"問"),
          kpi("初回正答率",pct(a.firstCorrect,a.first),a.firstCorrect+" / "+a.first+"問"),
          kpi("誤答克服率",pct(a.recovered,a.wrong),a.recovered+" / "+a.wrong+"問")));
        next.hidden=complete;next.textContent="続きを取得（最大500件）";
      } catch { if(valid())note.textContent="取得できませんでした。接続・権限・索引を確認してください。"; }
      finally{if(valid())next.disabled=false;}
    }
    next.onclick=load;
    dialog.append(el("h2",{textContent:"個人学習カルテ"}),el("p",{textContent:row.number+"番 "+(row.name||"")}),
      el("p",{className:"auth-note",textContent:"初回正答率は同じ問題の最初の回答のみ（復習から始まる記録は除外）。誤答克服率は初回不正解の問題のうち、後日または再挑戦で同じ問題に正解した割合。分母0は—。"}),note,out,el("div",{className:"dialog-actions"},close,next));
    document.body.append(dialog);dialog.showModal();load();
  }
  function firstAccuracyPanel() {
    const classId=classSelect.value, key=ctx?.user?.uid+":"+classId;
    const lib=window.MathPracticeFirstAccuracy, panel=el("section",{className:"analysis-block first-accuracy-panel"});
    if (!classId || !lib) return panel;
    const holder=firstAccuracy.get(key)||{state:lib.make(classId),loading:false};
    firstAccuracy.set(key,holder);
    const note=el("p",{className:"auth-note",role:"status"});
    const load=el("button",{type:"button",className:"primary-button compact",textContent:"初回正答率を取得"});
    const download=el("button",{type:"button",className:"secondary-button compact",textContent:"集計JSONを保存",disabled:true});
    const out=el("div",{});
    const draw=()=>{
      const a=lib.report(holder.state);
      load.disabled=holder.loading;download.disabled=holder.loading||!a.complete||!a.n;
      load.textContent=a.complete?"新しい記録を確認":a.throughCommitMillis?"続きを取得（最大500件）":"初回正答率を取得（最大500件）";
      note.textContent=holder.loading?"取得中…":a.complete?"送信済みの全期間を集計済み。再挑戦から始まった記録は除外。":"未完了：全期間の初回正答率は取得完了後に表示します。";
      out.replaceChildren();
      if(!a.complete) return;
      out.append(el("div",{className:"kpi-row compact"},kpi("初回回答数",a.n+"問","生徒×問題ごとに1回"),kpi("初回正答率",pct(a.correct,a.n),"再挑戦は加算しない")));
      const units=a.units.slice().sort((x,y)=>x.correct/x.n-y.correct/y.n||y.n-x.n).slice(0,15);
      if(units.length)out.append(el("div",{className:"unit-list"},...units.map(u=>el("div",{className:"unit-row"},el("span",{className:"unit-name",textContent:[u.subject,u.subunit].filter(Boolean).join("｜")}),bar(u.correct/u.n),el("span",{textContent:pct(u.correct,u.n)+"（"+u.n+"問）"})))));
    };
    load.onclick=async()=>{
      if(holder.loading)return;
      const current=version;holder.loading=true;draw();
      try{
        const db=ctx.db, T=firebase.firestore.Timestamp, state=holder.state;
        let q=db.collection("mathPracticeAttempts").where("classId","==",classId).orderBy("createdAt").orderBy(firebase.firestore.FieldPath.documentId());
        q=holder.resume?q.startAfter(holder.resume[0],holder.resume[1]):q.where("createdAt",">=",T.fromMillis(Math.max(0,state.cursor-300000)));
        const snap=await q.limit(500).get({source:"server"});
        if(current!==version||firstAccuracy.get(key)!==holder)return;
        for(const doc of snap.docs)lib.add(state,doc.id,doc.data());
        state.complete=snap.size<500;
        holder.resume=state.complete?null:[snap.docs.at(-1).data().createdAt,snap.docs.at(-1).id];
      }catch {note.textContent="取得できませんでした。接続・索引・権限を確認してください。";load.disabled=false;holder.loading=false;return;}
      finally {holder.loading=false;}
      if(current===version)draw();
    };
    download.onclick=()=>{
      if(!holder.state.complete)return;
      const file=new Blob([JSON.stringify(lib.report(holder.state))],{type:"application/json"});
      const url=URL.createObjectURL(file),a=el("a",{href:url,download:"first-accuracy-"+today()+".json"});
      a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
    panel.append(el("h4",{textContent:"集団別・初回正答率（定期テスト作成用）"}),
      el("p",{className:"auth-note",textContent:"同じ生徒の同じ問題は最初の記録1回だけ。問題・単元・月別の件数と正答数をJSONに保存します。未送信分は次回取得時に反映。"}),
      el("div",{className:"account-controls"},load,download),note,out,closedMonths(classId));
    draw();return panel;
  }
  // Closed months of the class, kept for years (class-months.js): built from the raw records, never changed afterwards.
  function closedMonths(classId) {
    const CM=window.MathPracticeClassMonths, LS=window.MathPracticeLearningState, app=window.MathPracticeApp, box=el("div",{className:"closed-months"});
    if(!CM||!LS) return box;
    const last=LS.closable(today()).slice(0,7), current=version, live=()=>current===version&&box.isConnected;
    const months=CM.store({db:ctx.db,classId,uid:ctx.user.uid,stamp:()=>firebase.firestore.FieldValue.serverTimestamp(),seenSet:LS.seenSet,expand:window.MathPracticeOutbox.expand,
      prove:(m,rows)=>window.MathPracticeGrowthApp?.prove(ctx.db,classId,ctx.user.uid,m,rows),
      // The key and the original question of every question of the month, from the published catalog.
      lookupFor:async rows=>{
        const bank=app.bank(), subjects=new Map(app.materials().map(m=>[m.id,m.subject])), known=new Map();
        if(!bank) throw Error("catalog");
        await Promise.all([...new Map(rows.map(r=>[r.materialId,r.subject]))].map(async([id,subject])=>{
          try {for(const q of await bank.load(subjects.get(id)||subject,id)) known.set(q.id,q);}
          catch(error) {if(error.code!=="missing-catalog-scope") throw error;}
        }));
        const ids=[...new Set(rows.map(r=>r.questionId))].filter(id=>known.has(id));
        for(const q of await bank.questions(ids)) known.set(q.id,{originalId:known.get(q.id).originalId||q.originalId,answer:Number(q.answer)});
        return id=>known.get(id)||null;
      }});
    const from=el("input",{type:"month",max:last,value:last,"aria-label":"開始月"}), to=el("input",{type:"month",max:last,value:last,"aria-label":"終了月"}), note=el("p",{className:"auth-note",role:"status"}), out=el("div",{});
    const run=el("button",{type:"button",className:"primary-button compact",textContent:"未集計の月を集計して保存"}), open=el("button",{type:"button",className:"secondary-button compact",textContent:"この期間を表示"}), file=el("button",{type:"button",className:"secondary-button compact",textContent:"集計JSONを保存（Test Craft用）",disabled:true});
    let shown=null;
    const show=async()=>{
      open.disabled=true;file.disabled=true;note.textContent="取得中…";out.replaceChildren();
      try {
        const rows=await months.read(from.value,to.value);if(!live()) return;
        const m=CM.merge(rows.map(r=>r.body),window.MathPracticeLearningLinks);
        shown={months:rows.map(r=>r.month),merged:m};file.disabled=!m.f[0];
        note.textContent=rows.length?rows.map(r=>r.month+"（"+r.students+"人）").join("・")+"：初回 "+m.f[0]+"問、正答率 "+pct(m.f[1],m.f[0])+(m.mismatch?"。正解と合わない記録 "+m.mismatch+"件を除外":"")+(m.unverified?"。公開終了などで正解を照合できない記録 "+m.unverified+"件を含む":""):"この期間の保存済みの集計はありません。";
        const rate=f=>pct(f[1],f[0])+"（"+f[0]+"問）", low=(x,y)=>x.f[1]/x.f[0]-y.f[1]/y.f[0];
        out.replaceChildren(el("div",{className:"unit-list"},...m.units.filter(u=>u.f[0]).sort(low).map(u=>el("details",{},el("summary",{className:"unit-row"},el("span",{className:"unit-name",textContent:[u.unit[0],u.unit[3]].filter(Boolean).join("｜")}),bar(u.f[1]/u.f[0]),el("span",{textContent:rate(u.f)})),
          ...u.originals.sort(low).map(o=>el("div",{className:"unit-row"},el("span",{className:"unit-name",textContent:"原題 "+(o.originalId||"不明")}),bar(o.f[1]/o.f[0]),el("span",{textContent:rate(o.f)})))))));
      } catch {if(live()) note.textContent="取得できませんでした。接続と権限を確認してください。";}
      finally {open.disabled=false;}
    };
    run.onclick=async()=>{
      run.disabled=true;
      try {
        const done=await months.close(last,{live,progress:m=>{note.textContent=m+" を集計中…（途中で閉じても、次回は続きから始まります）";}});
        if(!live()) return;
        if(done.length) from.value=done[0];
        await show();if(!done.length&&live()) note.textContent="新しく集計する月はありません。"+note.textContent;
      } catch {if(live()) note.textContent="集計を中断しました。保存済みの月はそのままです。別の先生が集計中の場合は、少し待ってからもう一度押してください。";}
      finally {run.disabled=false;}
    };
    open.onclick=show;
    file.onclick=()=>{
      if(!shown) return;
      const url=URL.createObjectURL(new Blob([JSON.stringify(CM.exportFile(classId,shown.months,shown.merged))],{type:"application/json"})),a=el("a",{href:url,download:"first-accuracy-"+from.value+"-"+to.value+".json"});
      a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
    box.append(el("h4",{textContent:"過去の月の初回正答率（長期保存）"}),el("p",{className:"auth-note",textContent:"月末から35日たった月を、元の学習記録から集計して保存します。保存後は変更できません。生徒の情報は含みません。"}),
      el("div",{className:"account-controls"},run),el("div",{className:"account-controls"},from,to,open,file),note,out);
    return box;
  }
  // 機能スイッチで入る区画（切なら何も出さず、何も読まない）。描き直しても、開いた内容はクラスを変えるまで残す
  let switched = null;
  function switchedPanels() {
    const F = window.MathPracticeFeatures || {}, classId = classSelect.value, current = version, key = classId + "|" + version;
    if (switched?.key === key) return switched.parts;
    const live = () => current === version && classSelect.value === classId, parts = [], A = window.QuantumAdaptiveClass;
    if (F.insight === true && window.MathPracticeInsight) parts.push(window.MathPracticeInsight.panel({db:ctx.db, uid:ctx.user.uid, classId, live, Timestamp:firebase.firestore.Timestamp, get today() { return today(); },
      session:{role:ctx.profile.role, status:ctx.profile.status, paused:false, classIds:ctx.profile.classIds || []},
      get roster() { return roster.map(({uid, name, number, status, role}) => ({uid, name, number, status, role, classId})); }}));
    if (F.adaptive === true && A && F.adaptiveClasses?.includes(window.QuantumAdaptiveEvidence?.classMark(classId))) parts.push(A.panel({db:ctx.db, classId, live}));
    switched = {key, parts}; return parts;
  }
  function renderAnalysis(target, days, onlyUid) {
    if (!target) return;
    const t = today(), from = shiftDay(t, -(days - 1));
    const lib = window.MathPracticeClassRecords;
    const covered = records && records.from <= from;
    const head = el("div", {className:"analysis-head"});
    const pick = el("select", {"aria-label":"期間"}, ...[[1,"今日"],[7,"直近7日"],[30,"直近30日"]].map(([v,l]) => el("option", {value:v, textContent:l, selected:v === days})));
    const load = el("button", {type:"button", className:"primary-button compact", textContent:covered ? "最新の記録を取得" : "この期間を読み込む"});
    const note = el("p", {role:"status", className:"auth-note"});
    pick.onchange = () => renderAnalysis(target, Number(pick.value), onlyUid);
    load.onclick = async () => {
      load.disabled = true; note.textContent = "読み込み中…";
      try { await syncRecords(from); renderAnalysis(target, days, onlyUid); }
      catch { note.textContent = "学習記録を取得できませんでした。接続と権限を確認してください。"; load.disabled = false; }
    };
    head.append(el("strong", {textContent:className(classSelect.value) + " の学習状況"}), pick, load);
    const parts = [head, note];
    if (!onlyUid && classSelect.value) parts.push(firstAccuracyPanel(), ...switchedPanels());
    if (!classSelect.value) { target.replaceChildren(el("p", {className:"empty-state", textContent:"授業集団を選択してください。"})); return; }
    if (!covered || recordsState !== "ready") {
      note.textContent = recordsState === "loading" ? "読み込み中…" : "この期間の記録はまだこの端末にありません。「この期間を読み込む」を押すと、送信済みの学習記録を取得します（2回目以降は新しい記録だけを取得）。";
      target.replaceChildren(...parts);
      return;
    }
    const people = roster.filter(row => row.status === "approved");
    const nameOf = new Map(roster.map(row => [row.uid, row]));
    const {byUid, total} = lib.summarize(records, from, t);
    const a = lib.analyze(records, from, t, onlyUid);
    let ok = 0; for (const [uid, s] of byUid) if (!onlyUid || uid === onlyUid) ok += s.ok;
    const n = onlyUid ? (byUid.get(onlyUid)?.n || 0) : total;
    const activeCount = onlyUid ? (n ? 1 : 0) : people.filter(row => byUid.get(row.uid)?.n).length;
    if (onlyUid) {
      const who = nameOf.get(onlyUid);
      const back = el("button", {type:"button", className:"secondary-button compact", textContent:"← クラス全体へ"});
      back.onclick = () => renderAnalysis(target, days);
      parts.push(el("div", {className:"analysis-person"}, back, el("strong", {textContent:(who ? who.number + "番 " + (who.name || "") : "") + " の個別学習"})));
    }
    parts.push(el("div", {className:"kpi-row compact"},
      kpi(onlyUid ? "学習日数" : "取組人数", onlyUid ? a.days.size + "日" : activeCount + "人", onlyUid ? "" : "利用可 " + people.length + "人中"),
      kpi("延べ演習数", n + "問", "送信済みの記録"),
      kpi("全体正答率", pct(ok, n), "再挑戦を含む全回答"),
      kpi("1人あたり", onlyUid || !activeCount ? "—" : Math.round(n / activeCount) + "問", "取組者平均")));
    // Daily trend
    const dayList = []; for (let i = days - 1; i >= 0; i--) dayList.push(shiftDay(t, -i));
    const max = Math.max(1, ...dayList.map(d => a.days.get(d)?.n || 0));
    if (days > 1) parts.push(el("section", {className:"analysis-block"}, el("h4", {textContent:"学習推移（延べ演習数）"}),
      el("div", {className:"trend", role:"img", "aria-label":"日別の延べ演習数"}, ...dayList.map(d => {
        const v = a.days.get(d); const h = Math.round((v?.n || 0) / max * 100);
        return el("div", {className:"trend-col", title:d + "：" + (v?.n || 0) + "問・全体正答率 " + pct(v?.ok || 0, v?.n || 0)},
          el("span", {className:"trend-value", textContent:v?.n ? String(v.n) : ""}),
          el("span", {className:"trend-bar", style:"height:" + h + "%"}),
          el("small", {textContent:d.slice(5).replace("-", "/")}));
      }))));
    // Unit accuracy
    const units = lib.weakUnits(a.units, onlyUid ? 1 : 5);
    parts.push(el("section", {className:"analysis-block"}, el("h4", {textContent:"単元別・全体正答率（低い順・" + (onlyUid ? "1問以上" : "5問以上") + "）"}),
      units.length ? el("div", {className:"unit-list"}, ...units.slice(0, 15).map(u => el("div", {className:"unit-row"},
        el("span", {className:"unit-name", textContent:u.label}), bar(u.rate, u.rate < 0.5 ? "low" : u.rate < 0.7 ? "mid" : "high"),
        el("span", {className:"unit-rate", textContent:pct(u.ok, u.n) + "（" + u.n + "問）"}))))
        : el("p", {className:"auth-note", textContent:"対象期間の記録が少ないため表示できません。"})));
    if (!onlyUid) {
      const rows = people.map(row => {
        const s = byUid.get(row.uid) || {n:0, ok:0, last:""};
        let weak = "";
        if (s.n) {
          const mine = [...a.units.entries()].map(([label, u]) => ({label, ...(u.byUid.get(row.uid) || {n:0, ok:0})}))
            .filter(u => u.n >= 3).sort((x, y) => x.ok / x.n - y.ok / y.n);
          weak = mine[0] && mine[0].ok / mine[0].n < 0.6 ? mine[0].label.split("｜").pop() : "";
        }
        return {row, s, weak};
      });
      const body = el("tbody", {}, ...rows.map(({row, s, weak}) => {
        const open = el("button", {type:"button", className:"link-button", textContent:row.name || "（氏名未登録）"});
        open.onclick = () => openIndividual(row);
        return el("tr", {className:s.n ? "" : "is-idle"}, el("td", {textContent:String(row.number)}), el("td", {}, open),
          el("td", {textContent:String(s.n)}), el("td", {}, s.n ? bar(s.ok / s.n, s.ok / s.n < 0.5 ? "low" : s.ok / s.n < 0.7 ? "mid" : "high") : null,
            el("span", {textContent:" " + pct(s.ok, s.n)})),
          el("td", {textContent:s.last ? s.last.slice(5).replace("-", "/") : "—"}), el("td", {textContent:weak || "—"}));
      }));
      parts.push(el("section", {className:"analysis-block"}, el("h4", {textContent:"生徒別（氏名を押すと個別の学習状況）"}),
        el("div", {className:"table-scroll"}, el("table", {className:"roster-table analysis-table"},
          el("thead", {}, el("tr", {}, ...["番号","氏名","延べ演習数","全体正答率","最終学習","苦手単元"].map(h => el("th", {textContent:h})))), body))));
    }
    note.textContent = "生徒の端末で未送信の解答は含みません。記録はこの端末に保存され、次回は新しい記録だけを取得します。";
    target.replaceChildren(...parts);
  }

  // ---- Administrator: classes and system settings -----------------------------------------------
  async function renderClassAdmin() {
    const classHost = host("admin-classes-host"), systemHost = host("admin-system-host");
    const gate = ctx.db.collection("mpSettings").doc("access");
    const weeklyFlag = ctx.db.collection("mpSettings").doc("weeklyRelease");
    let paused = false, weeklyOn = null, aggregateRanking = false;
    try { paused = (await gate.get({source:"server"})).data()?.paused === true; } catch {}
    try { const flag=(await weeklyFlag.get({source:"server"})).data();weeklyOn=flag?.enabled===true;aggregateRanking=flag?.aggregateRanking===true; } catch {}
    const stop = el("button", {type:"button", className:paused ? "primary-button" : "secondary-button danger-button",
      textContent:paused ? "緊急停止を解除する" : "緊急停止（生徒・教員の利用を止める）"});
    stop.onclick = async () => {
      const next = !paused;
      if (!confirm(next ? "生徒と教員の利用を直ちに停止します。よろしいですか？" : "緊急停止を解除し、利用を再開します。よろしいですか？")) return;
      stop.disabled = true;
      try { await gate.set({paused:next, updatedAt:stamp(), updatedBy:actor()}, {merge:true}); }
      catch { alert("緊急停止の状態を変更できませんでした。"); }
      renderClassAdmin();
    };
    const weekly = el("button", {type:"button", className:weeklyOn ? "secondary-button" : "primary-button",
      textContent:weeklyOn ? "Weekly Challenge を停止する" : "Weekly Challenge を有効にする", disabled:weeklyOn === null && false});
    weekly.onclick = async () => {
      const next = !weeklyOn;
      if (!confirm(next ? "全授業集団で Weekly Challenge の配信・受験を有効にします。よろしいですか？" : "Weekly Challenge の配信・受験を停止します（結果は残ります）。よろしいですか？")) return;
      weekly.disabled = true;
      try { await weeklyFlag.set({enabled:next, ...(aggregateRanking?{aggregateRanking:true}:{}), updatedAt:stamp(), updatedBy:actor()}); }
      catch { alert("変更できませんでした。最新の Rules が適用されているか確認してください。"); }
      renderClassAdmin();
    };
    // Monthly learning state: off, some classes (trial), or every class. Students' full records are kept either way.
    const learningFlag=ctx.db.collection("mpSettings").doc("learningState");
    let learningNow=null;try {learningNow=(await learningFlag.get({source:"server"})).data()||{};} catch {}
    const learningSet=el("select",{multiple:true,size:Math.min(6,Math.max(2,classes.length)),"aria-label":"先行運用のクラス"},...classes.filter(c=>c.active).map(c=>el("option",{value:c.id,textContent:c.name,selected:(learningNow?.classes||[]).includes(c.id)})));
    const learningSave=(text,next)=>{const b=el("button",{type:"button",className:"secondary-button compact",textContent:text,disabled:!learningNow});b.onclick=async()=>{
      const value=next();if(!value||!confirm(text+"：よろしいですか？（学習記録そのものは変わりません）")) return;
      try {await learningFlag.set({...value,updatedAt:stamp(),updatedBy:actor()});} catch {alert("変更できませんでした。最新のRulesが適用されているか確認してください。");}
      renderClassAdmin();};return b;};
    const learningBox=el("div",{className:"learning-switch"},el("h4",{textContent:"学習記録の月次集約"}),el("p",{className:"auth-note",textContent:!learningNow?"最新のRulesが未適用のため使えません。":learningNow.enabled!==true?"停止中":learningNow.all?"全クラスで有効":"先行運用中："+(learningNow.classes||[]).map(id=>className(id)).join("・")}),learningSet,
      learningSave("選んだクラスで有効にする",()=>{const ids=[...learningSet.selectedOptions].map(o=>o.value);if(!ids.length) {alert("クラスを選んでください。");return null;}return {enabled:true,all:false,classes:ids};}),
      learningSave("全クラスで有効にする",()=>({enabled:true,all:true,classes:[]})),learningSave("停止する",()=>({enabled:false,all:false,classes:[]})));
    const rankingToggle=el("button",{type:"button",className:"secondary-button",textContent:aggregateRanking?"新規配信の期間ランキングを停止":"新規配信の期間ランキングを有効化",disabled:weeklyOn!==true});
    rankingToggle.onclick=async()=>{
      if(!confirm("最新のRulesが適用済みであることを確認してください。既存配信は変更しません。新規配信の期間ランキング設定を変更しますか？"))return;
      rankingToggle.disabled=true;
      try{await weeklyFlag.set({enabled:weeklyOn,aggregateRanking:!aggregateRanking,updatedAt:stamp(),updatedBy:actor()});}
      catch{alert("設定できませんでした。Rulesの適用状況を確認してください。");}
      renderClassAdmin();
    };
    const year = el("input", {type:"number", min:2020, max:2100, value:new Date().getFullYear() + (new Date().getMonth() >= 2 ? 0 : -1)});
    const suffix = el("input", {placeholder:"例：2-3", maxLength:40, pattern:"[A-Za-z0-9_-]{1,40}"});
    const label = el("input", {placeholder:"例：2年3組", maxLength:40});
    const add = el("button", {type:"submit", className:"primary-button", textContent:"授業集団を作成"});
    const form = el("form", {className:"account-controls", id:"account-create-class"}, el("label", {}, "年度 ", year), el("label", {}, "ID（英数字）", suffix),
      el("label", {}, "表示名 ", label), add);
    const result = el("p", {role:"status"});
    form.onsubmit = async event => {
      event.preventDefault();
      const id = year.value+"-"+suffix.value.trim();
      if (!/^[0-9]{4}-[A-Za-z0-9_-]{1,40}$/.test(id) || !validName(label.value)) { alert("年度・ID（英数字と - _）・表示名を確認してください。"); return; }
      add.disabled = true;
      try {
        await ctx.db.collection("mpClasses").doc(id).set({name:label.value.trim(), schoolYear:Number(year.value), active:true, updatedAt:stamp()});
        // Every new group gets its code at once, so the teacher can show it to the students.
        const code = newCode();
        await ctx.db.collection("mpClassCodes").doc(code).set({classId:id, active:true, createdAt:stamp(), createdBy:actor()});
        result.textContent = label.value.trim() + " を作成しました。クラスコード " + code + "。担当教員の登録は管理環境の provision-staff で行います。";
        await refreshClasses();
        classSelect.value = id;
        await loadRoster();
      } catch { alert("授業集団を作成できませんでした。"); }
      add.disabled = false;
    };
    const rows = classes.map(row => {
      const toggle = el("button", {type:"button", className:"secondary-button compact", textContent:row.active ? "申請受付を止める" : "申請受付を再開"});
      toggle.onclick = async () => {
        toggle.disabled = true;
        try {
          await ctx.db.collection("mpClasses").doc(row.id).set({name:row.name, schoolYear:row.schoolYear, active:!row.active, updatedAt:stamp()});
          await refreshClasses();
        } catch { alert("変更できませんでした。"); toggle.disabled = false; }
      };
      const open = el("button", {type:"button", className:"secondary-button compact", textContent:"名簿"});
      open.onclick = () => { classSelect.value = row.id; loadRoster(); document.querySelector('[data-tab="students"]')?.click(); };
      return el("tr", {}, el("td", {}, el("span", {className:"group-dot", style:"background:" + groupColor(row.name)}), el("strong", {textContent:" " + row.name})),
        el("td", {textContent:row.id}), el("td", {textContent:row.schoolYear ? String(row.schoolYear) : "—"}),
        el("td", {}, el("span", {className:"status-pill " + (row.active ? "status-approved" : "status-suspended"), textContent:row.active ? "受付中" : "受付停止"})),
        el("td", {}, open, toggle));
    });
    adminArea.hidden = false;
    if (classHost) classHost.replaceChildren(
      el("section", {className:"panel admin-block"}, el("h3", {textContent:"授業集団の作成"}),
        el("p", {className:"auth-note", textContent:"作成と同時にクラスコードを発行します。担当教員の割り当ては管理環境（scripts/provision-staff.cjs）で行います。"}), form, result),
      el("section", {className:"panel admin-block"}, el("h3", {textContent:"授業集団一覧（" + classes.length + "）"}),
        el("div", {className:"table-scroll"}, el("table", {className:"roster-table"},
          el("thead", {}, el("tr", {}, ...["表示名","ID","年度","申請","操作"].map(h => el("th", {textContent:h})))), el("tbody", {}, ...rows)))));
    if (systemHost) systemHost.replaceChildren(
      el("section", {className:"panel admin-block"}, el("h3", {textContent:"Weekly Challenge"}),
        el("p", {className:"auth-note", textContent:weeklyOn === null ? "状態を取得できません（Rules 更新前の可能性があります）。" : weeklyOn ? "有効：教員が授業集団へ配信でき、生徒は1日1回受験できます。" : "停止中：教員の配信と生徒の受験はできません。"}), weekly,rankingToggle),
      el("section", {className:"panel admin-block"}, learningBox),
      el("section", {className:"panel admin-block danger-zone"}, el("h3", {textContent:"緊急停止"}),
        el("p", {className:"auth-note", textContent:paused ? "現在、緊急停止中です。管理者以外は利用できません。" : "通常運用中です。問題の漏えいなど緊急時のみ使用します。"}), stop),
      el("section", {className:"panel admin-block"}, el("h3", {textContent:"年度更新"}),
        el("p", {className:"auth-note", textContent:"「生徒アカウント」で授業集団を選び、名簿下の「年度終了の一括処理」を使います。進級する生徒は個別に「編集・クラス変更」で移します。学習記録は削除されません。"})));
    const createShortcut = host("teacher-create-class");
    if (createShortcut) createShortcut.hidden = true;
  }

  // Where the roster lives: the teacher work area, or the administrator's student-account tab.
  function mount() {
    const target = ctx?.viewRole === "teacher" ? host("teacher-roster-host") : host("admin-students-host");
    if (target && panel.parentElement !== target) target.append(panel);
    const createShortcut = host("teacher-create-class");
    if (createShortcut) {
      createShortcut.hidden = !(ctx?.viewRole === "teacher" && isAdmin());
      createShortcut.onclick = () => document.querySelector('[data-role="admin"]')?.click();
    }
  }
  loadButton.onclick = loadRoster;
  classSelect.onchange = () => { loadRoster(); renderGroups(); };
  search.oninput = renderRoster;
  statusFilter.onchange = renderRoster;

  window.addEventListener("mathpractice-authenticated", event => {
    version++; stopWatch();
    const {user, profile, viewRole} = event.detail || {};
    const db = window.mathPracticeFirebase?.db;
    ctx = ["teacher","admin"].includes(profile?.role) && db && viewRole !== "student" ? {db, user, profile, viewRole} : null;
    roster = []; records = null; recordsState = "none"; deliveryNote = null; groupInfo.clear();
    list.replaceChildren(); learning.replaceChildren(); bulk.hidden = true; adminArea.hidden = true; status.textContent = "";
    if (!ctx) return;
    mount();
    const activeContext = ctx, current = version;
    refreshClasses().then(() => {
      if (ctx !== activeContext) return;
      if (ctx.viewRole === "teacher") { loadGroupCounts(current); }
      return loadRoster();
    }).catch(() => { status.textContent = "授業集団の一覧を取得できませんでした。"; });
  });
  window.addEventListener("mathpractice-access-revoked", () => {
    version++; stopWatch(); ctx = null; roster = []; records = null; selected.clear(); codesArea.replaceChildren(); approvalBar.replaceChildren();
    list.replaceChildren(); learning.replaceChildren(); adminArea.replaceChildren(); status.textContent = "";
    for (const id of ["teacher-groups","teacher-kpis","admin-classes-host","admin-system-host"]) host(id)?.replaceChildren();
  });

  window.MathPracticeAccount = {apply};
  window.MathPracticeStaff = {
    renderAnalysis, selectGroup, renderKpis,
    classId: () => classSelect.value, className: () => className(classSelect.value),
    members: () => roster.filter(row => row.status === "approved" && row.role === "student").map(({uid, name, number}) => ({uid, name, number})),
    nameOf: uid => roster.find(row => row.uid === uid)?.name || "",
    // Classes this staff member manages (already loaded; no extra read) and the cached roster size.
    classes: () => classes.map(({id, name, active, schoolYear}) => ({id, name, active, schoolYear})),
    rosterCount: id => groupInfo.get(id)?.count ?? null
  };
})();
