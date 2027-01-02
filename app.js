(() => {
  const textbookMap={"和の法則・積の法則":"場合の数","円順列・重複順列":"順列","同じものを含む順列":"組合せ","和事象・排反事象":"確率の基本性質","余事象の確率":"確率の基本性質","独立な試行":"独立な試行と確率","反復試行の確率":"独立な試行と確率"};const textbookUnit=u=>Object.prototype.hasOwnProperty.call(textbookMap,u)?textbookMap[u]:u;
  const reviewedIds=new Set(["28(1)","28(2)","29(1)","29(2)","30(1)","30(2)","31"]);const reviewedUnit=(q,u)=>reviewedIds.has(q.originalId||String(q.questionId||q.id||"").match(/^qs035-(.+)-\d+$/)?.[1])&&(!q.materialId||q.materialId==="qs035-probability")?"事象と確率":textbookUnit(u);
  const materialLevel = m => ["beginner","standard","advanced"].includes(m?.level) ? m.level : "standard";
  const levelLabels = {beginner:"初級編",standard:"標準編",advanced:"上級編"};
  const materialLabel = m => (m.title || m.id) + " · " + levelLabels[materialLevel(m)];
  // Materials are listed by subject, chapter and level, not in the order they were registered.
  const materialOrder = (a, b) => {
    const place = m => window.MathPracticeCurriculum.chapterOrder(m.subject || m.unit, m.chapter || String(m.title || "").replace(/（QS）$/, ""));
    return place(a) - place(b) || Object.keys(levelLabels).indexOf(materialLevel(a)) - Object.keys(levelLabels).indexOf(materialLevel(b));
  };
  const STORE = "bb-math-practice-v01";
  // Japanese calendar day (UTC+9, no daylight saving). Asked once per learning record in several places, so it is kept for
  // the running second: the locale formatter alone took about 20 s for 10,000 records on a slow phone.
  let todaySecond = 0, todayText = "";
  const today = () => { const s = Math.floor(Date.now() / 1000); if (s !== todaySecond) { todaySecond = s; todayText = new Date(s * 1000 + 32400000).toISOString().slice(0, 10); } return todayText; };
  const initial = {
    materials: [{ id: "math-a-prob", title: "場合の数と確率", unit: "数学A", published: true }],
    questions: [
      { id: "demo-q1", materialId: "math-a-prob", text: "赤玉3個、白玉2個が入った袋から玉を1個取り出すとき、白玉を取り出す確率を求めなさい。", choices: ["1/5", "2/5", "3/5", "1/2"], answer: 1, explanation: "玉は全部で3+2=5個。そのうち白玉は2個なので、確率は 2/5 です。", published: true, kind: "デモ問題" }
    ],
    history: []
  };
  let data = structuredClone(initial);
  let activeMaterial = null, activeQuestions = [], activeIndex = 0, selectedChoice = null, answered = false;
  let reviewMode="normal", reviewTags=new Map();
  let session = 0, loadVersion = 0, pendingAnswer = null;
  let bank, practiceVersion = 0, staffInventoryLoaded = false, staffQuestionRequest, staffHistoryLoaded = false;
  const studentHistory = new Map();
  let historyCursor = null, historyInitialized = false, historyIndexAvailable = true;
  // Unsent answers of the signed-in student (attempt-outbox.js); one queue per account on this device.
  let outbox = null;
  // A teacher or administrator trying the student screen: everything works, nothing is saved or sent.
  let preview = false;
  const PREVIEW_NOTE = "教員の試用中：回答は保存されません";
  const stampOf = ms => firebase.firestore.Timestamp.fromMillis(ms);
  const byTime = (a,b) => window.MathPracticeOutbox.byAnswerTime(a,b);
  function refreshHistory() { data.history = [...studentHistory.values()].sort(byTime); }
  // Answers still in the device queue are shown and used by every feature at once, marked as unsent.
  function mergePending() {
    if (!outbox) return;
    for (const row of outbox.rows()) if (!studentHistory.has(row.id) || studentHistory.get(row.id).pending) {
      studentHistory.set(row.id, {...row, createdAt: stampOf(row.answeredAt), localTime: true,
        questionText: row.problemNumber || row.questionId || ""});
    }
  }

  // ---- Monthly learning state (learning-state.js): old answers as a bounded state, recent ones as rows ----
  // null = not available (no state yet, Rules not in place, preview): every feature then uses the full history as before.
  let learning = null, learningSaved = 0, learningOff = false, learningBusy = false;
  const LS = window.MathPracticeLearningState, LEARN_KEY = "mp-learning-v1:";
  const LEARN_MIN_RECORDS = 30, LEARN_SAVE_EVERY = 10; // records
  const learningStore = () => LS.store(cloud(), cloudUser.uid, () => firebase.firestore.FieldValue.serverTimestamp());
  const noRecent = LS?.packRecent([]);
  function keepLearning() {
    if (!learning || preview) return;
    try { localStorage.setItem(LEARN_KEY + cloudUser.uid, JSON.stringify({uid: cloudUser.uid, rev: learning.rev, through: learning.through, cursor: learningSaved, body: LS.packState(learning)})); }
    catch { try { localStorage.removeItem(LEARN_KEY + cloudUser.uid); } catch {} }
  }
  const serverRows = () => [...studentHistory.values()].filter(h => !h.pending && !h.localTime);
  // Rows of closed months leave the memory; unsent and just answered ones stay.
  function useLearning(state) {
    learning = state; learningSaved = state.cursor;
    const extra = [...studentHistory.values()].filter(h => (h.pending || h.localTime || h.createdAt?.toMillis?.() > state.cursor) && h.date > state.through);
    studentHistory.clear();
    for (const row of state.recent) studentHistory.set(row.id, {...row, subunit:reviewedUnit(row,row.subunit), questionText: row.problemNumber || row.questionId || ""});
    for (const row of extra) if (!studentHistory.has(row.id)) studentHistory.set(row.id, row);
  }
  // Switched on class by class by the administrator (mpSettings/learningState). Off, or Rules not in place: full history.
  async function learningAllowed() {
    try {
      const flag = (await cloud().collection("mpSettings").doc("learningState").get({source:"server"})).data();
      return flag?.enabled === true && (flag.all === true || (flag.classes || []).includes(window.mathPracticeProfile?.classId));
    } catch { return false; }
  }
  async function hydrateLearning() {
    if (!LS || learning) return;
    const current = session, uid = cloudUser.uid, device = historyInitialized;
    const [on, server] = await Promise.all([learningAllowed(), device ? null : learningStore().read().catch(() => null)]);
    if (current !== session) return;
    learningOff = !on;
    if (on && device) try {
      const kept = JSON.parse(localStorage.getItem(LEARN_KEY + uid) || "null");
      if (kept?.uid === uid && kept.through === historyThrough && historyCursor.toMillis() + HISTORY_OVERLAP_MS >= kept.cursor) {
        const state = LS.unpackState(kept, noRecent);
        state.recent = serverRows().filter(h => h.date > state.through);
        useLearning(state);
        return;
      }
    } catch {}
    if (device && !historyThrough) return; // the full history is on this device; maintainLearning takes over from here
    if (device) { // only recent answers, and no state that fits them: read again
      studentHistory.clear(); historyInitialized = false; historyCursor = null; historyThrough = "";
      try { localStorage.removeItem(LEARN_KEY + uid); } catch {}
    }
    const state = on && (server || device && await learningStore().read().catch(() => null));
    if (current !== session || !state?.complete) return;
    useLearning(state);
    historyCursor = firebase.firestore.Timestamp.fromMillis(Math.max(0, state.cursor - HISTORY_OVERLAP_MS));
    historyInitialized = true;
  }
  // After sign-in, once the catalog is known: saves the state when enough new records came, closes finished months, and
  // builds it the first time. In the background; a failure changes nothing for the student.
  async function maintainLearning() {
    if (window.MathPracticeSaver?.allows("prepare") === false) return; // later, when there is room; nothing is lost
    if (!LS || learningBusy || learningOff || preview || cloudRole !== "student" || !cloudReady || !historyInitialized || missingCatalog(data.materials.filter(m => m.published)).length) return;
    const current = session, live = () => current === session && cloudUser, byId = new Map(data.questions.map(q => [q.id, q]));
    const records = (rows, after) => new Set(rows.filter(h => h.createdAt.toMillis() > after).map(h => h.batchId || h.id)).size;
    learningBusy = true;
    try {
      let state, stored = false;
      if (learning) {
        state = LS.unpackState({uid: cloudUser.uid, rev: learning.rev, through: learning.through, cursor: learningSaved, body: LS.packState(learning)}, noRecent);
        LS.add(state, serverRows());
        if (records(state.recent, learningSaved) < LEARN_SAVE_EVERY && !LS.due(state, today()).length) return;
      } else {
        if (records(serverRows(), 0) < LEARN_MIN_RECORDS) return;
        // Finished by another device meanwhile: nothing new to save, only to use.
        state = await buildLearning(live, byId, () => { stored = true; });
        if (!state) return;
      }
      while (!stored || LS.due(state, today()).length) { if (!live()) return; await learningStore().save(state, today(), byId); stored = true; }
      if (!live()) return;
      useLearning(state); refreshHistory(); persistHistory(); keepLearning();
      if (!$("student-view").classList.contains("hidden")) renderStudent();
    } catch (error) {
      // Another device saved first (or the Rules are not in place): use the server's state at the next sign-in.
      if (error.code === "permission-denied") { learningOff = true; try { localStorage.removeItem(LEARN_KEY + cloudUser.uid); } catch {} }
    } finally { learningBusy = false; }
  }
  // The first state. From the records already on this device when the server has none older; otherwise all pages from the
  // beginning, saved every few months so that a closed tab continues where it stopped.
  async function buildLearning(live, byId, onFinished) {
    const store = learningStore(), owned = cloud().collection("mathPracticeAttempts").where("uid", "==", cloudUser.uid);
    const at = ms => firebase.firestore.Timestamp.fromMillis(ms), rows = serverRows();
    let state = await store.read() || LS.create(cloudUser.uid);
    if (state.complete) onFinished();
    if (!live() || state.complete) return live() ? state : null;
    if (!state.rev && historyWhole) {
      const oldest = Math.min(...rows.map(h => h.createdAt.toMillis()));
      if ((await owned.where("createdAt", "<", at(oldest)).orderBy("createdAt").limit(1).get({source:"server"})).empty) {
        LS.add(state, rows); state.complete = true; return live() ? state : null;
      }
    }
    for (let last = null; ;) {
      let query = owned.where("createdAt", ">=", at(state.cursor)).orderBy("createdAt").limit(HISTORY_PAGE);
      if (last) query = query.startAfter(last);
      const snap = await netRetry(() => query.get({source:"server"}));
      if (!live()) return null;
      LS.add(state, snap.docs.flatMap(d => window.MathPracticeOutbox.expand(d.id, d.data())).map(a => ({...a, subunit:reviewedUnit(a,a.subunit)})));
      if (snap.size < HISTORY_PAGE) { state.complete = true; return state; }
      last = snap.docs.at(-1);
      while (LS.due(state, today()).length) await store.save(state, today(), byId);
    }
  }
  let historyThrough = ""; // set when this device holds only the answers after that date
  let historyWhole = false; // every record of the window was read (the per sign-in cap was not reached)

  // Overlap when resuming from the on-device cache, so records committed around the boundary are not missed.
  const HISTORY_OVERLAP_MS = 5 * 60 * 1000;
  // Upper bound of one sign-in's history read (P0 capacity): 400 days back on a new device (the Rules accept
  // answers queued up to 400 days), 300 records per query, at most 6 queries (9,000 answers in batches of 5).
  const HISTORY_WINDOW_DAYS = 400, HISTORY_PAGE = 300, HISTORY_PAGES = 6;
  // Transient read failures (slow Wi-Fi) are retried and shown; refusals by the Rules are not retried.
  function netRetry(run) {
    const net = window.MathPracticeNet;
    if (!net) return run();
    return net.retry(run, {onRetry: attempt => setCloudStatus("通信が不安定です。再試行しています（" + (attempt + 1) + "/3）…")});
  }
  function hydrateHistory() {
    const cache = window.MathPracticeHistoryCache;
    if (historyInitialized || !cache || !cloudUser) return;
    const {rows, cursor, through} = cache.load(cloudUser.uid);
    historyThrough = through || "";
    if (!rows.length || cursor === null) return;
    for (const row of rows) studentHistory.set(row.id, {...row, subunit:reviewedUnit(row,row.subunit),
      questionText: row.problemNumber || row.questionId || ""});
    historyCursor = firebase.firestore.Timestamp.fromMillis(Math.max(0, cursor - HISTORY_OVERLAP_MS));
    historyInitialized = true;
  }
  function persistHistory() {
    if (cloudRole === "student" && cloudUser && !preview) window.MathPracticeHistoryCache?.save(cloudUser.uid,
      [...studentHistory.values()].filter(row => !row.pending && !row.localTime), undefined, learning?.through);
  }
  async function historySnapshot(db, staff) {
    const attempts = db.collection("mathPracticeAttempts");
    if (staff || preview) return [];
    hydrateHistory();
    await hydrateLearning();
    historyWhole = false;
    const owned = attempts.where("uid", "==", cloudUser.uid);
    // Reads are bounded: pages of HISTORY_PAGE records in createdAt order, at most HISTORY_PAGES pages per
    // sign-in, from the cache cursor (or, on a device without a copy, from HISTORY_WINDOW_DAYS ago). When the
    // cap is reached the rest follows at the next sign-in, from the saved cursor.
    const since = historyInitialized && historyCursor ? historyCursor
      : firebase.firestore.Timestamp.fromMillis(Date.now() - HISTORY_WINDOW_DAYS * 86400000);
    if (historyIndexAvailable) {
      try {
        const docs = [];
        let cursor = null;
        for (let page = 0; page < HISTORY_PAGES; page++) {
          // Inclusive boundary avoids losing records sharing the last server timestamp.
          let query = owned.where("createdAt", ">=", since).orderBy("createdAt").limit(HISTORY_PAGE);
          if (cursor) query = query.startAfter(cursor);
          const snap = await netRetry(() => query.get({source:"server"}));
          docs.push(...snap.docs);
          if (snap.size < HISTORY_PAGE) { historyWhole = true; break; }
          cursor = snap.docs.at(-1);
        }
        return docs;
      } catch (error) {
        if (error.code !== "failed-precondition") throw error;
        // Some projects have not yet configured the composite index.
        historyIndexAvailable = false;
      }
    }
    return (await netRetry(() => owned.limit(HISTORY_PAGE * HISTORY_PAGES).get({source:"server"}))).docs;
  }
  let cloudUser = null, cloudRole = "student", cloudReady = false;
  const cloud = () => window.mathPracticeFirebase?.db;
  // Staff read every material at sign-in; if the students' one-document list differs, it is corrected here.
  async function repairMaterialIndex(db, materials) {
    const index = window.MathPracticeMaterialIndex;
    try {
      const live = (await db.collection("mpCatalog").doc("current").get({source:"server"})).data(), release = live?.release;
      const source = window.MathPracticeQuestionSource.create(db);
      // New devices read a few joined documents instead of every catalog page (shell/catalog-pack.js).
      window.MathPracticeCatalogPack?.prepare(db, live, async hash => { const r = await source.fetcher(new URL("index/" + hash + ".json", source.base)); if (!r.ok) throw Error("page"); return r.text(); }, cloudUser.uid).catch(error => console.warn("catalog pack", error?.code || error?.message));
      const next = index.repair(materials.find(m => m.id === index.ID), materials, release);
      if (next) await db.collection("mathPracticeMaterials").doc(index.ID).set(next);
    } catch { /* students read the materials themselves until the next staff sign-in */ }
  }
  async function loadCloudData() {
    const db = cloud(); if (!db || !cloudUser) return;
    const current = ++loadVersion;
    try {
      const staff = ["teacher","admin"].includes(cloudRole);
      const materialQuery = staff ? db.collection("mathPracticeMaterials") : db.collection("mathPracticeMaterials").where("published", "==", true);
      const questions = staff ? Promise.resolve([]) : bank.open().catch(() => null);
      setCloudStatus(staff ? "教材と担当クラスを読み込み中…" : "教材・学習記録を読み込み中…");
      const slow = setTimeout(() => { if (current === loadVersion && !cloudReady) setCloudStatus("読み込みに時間がかかっています（通信が遅い可能性があります）…"); }, 4000);
      const index = window.MathPracticeMaterialIndex, indexRef = db.collection("mathPracticeMaterials").doc(index.ID);
      // Pages of 200: with one page only, the 201st material would be missing without any message.
      const readMaterials = async () => {
        const docs = [];
        for (let page = 0; page < 10; page++) {
          const last = docs.at(-1), snap = await netRetry(() => (last ? materialQuery.startAfter(last) : materialQuery).limit(200).get({source:"server"}));
          docs.push(...snap.docs);
          if (snap.size < 200) break;
        }
        return docs.map(d => ({...d.data(), id:d.id}));
      };
      // Students: one document lists the published materials (material-index.js). When it is missing, old or belongs
      // to another release than the live catalog, the materials themselves are read.
      const listMaterials = async () => {
        if (staff || preview) return readMaterials();
        const [copy] = await Promise.all([indexRef.get({source:"server"}).then(d => d.data(), () => null), questions]);
        return index.read(copy, window.mathPracticeBankStats?.release) || readMaterials();
      };
      const [allMaterials, catalog, historyDocs] = await Promise.all([listMaterials(), questions, historySnapshot(db, staff)
      ]).finally(() => clearTimeout(slow));
      if (current !== loadVersion) return;
      if (staff && allMaterials.length < 2000) repairMaterialIndex(db, allMaterials);
      data.materials = allMaterials.filter(m => m.id !== index.ID).map(m => {for(const k of ["dailyChallenge","unitTest"]){if(Array.isArray(m[k]?.units))m[k]={...m[k],units:[...new Set(m[k].units.map(textbookUnit))]};}return m;}).sort(materialOrder);
      if (!staff) {
        const visible = new Set(data.materials.map(m => m.id));
        data.questions = (bank.hierarchical ? data.questions : catalog || []).filter(q => visible.has(q.materialId)).map(q => ({...q, subunit:reviewedUnit(q,q.subunit)}));
      }
      const byId = new Map(data.questions.map(q => [q.id, q]));
      const previews = new Map();
      function questionPreview(id) {
        if (!previews.has(id)) {
          const q = byId.get(id);
          previews.set(id, q ? plainText(q, q.text) : id || "");
        }
        return previews.get(id);
      }
      // A record holds one answer (legacy) or up to five (v: 2); features work on per-answer rows.
      const history = historyDocs.flatMap(d => window.MathPracticeOutbox.expand(d.id, d.data())).map(a => ({ ...a, subunit:reviewedUnit(a,a.subunit), questionText:a.questionText || (staff ? questionPreview(a.questionId) : a.problemNumber || a.questionId || "") }));
      const hadUnsentAnswers = !staff && Boolean(outbox?.count());
      if (!staff) {
        for (const item of history) {
          const millis = item.createdAt?.toMillis?.();
          if (Number.isFinite(millis) && (!historyCursor || millis > historyCursor.toMillis())) historyCursor = item.createdAt;
          studentHistory.set(item.id, item);
        }
        historyInitialized = true;
        persistHistory();
        // Batches whose acknowledgement was lost but which the server holds leave the queue here.
        outbox?.reconcile(new Set(history.map(row => row.id)));
        mergePending();
      }
      data.history = staff ? history : [...studentHistory.values()];
      data.history.sort(byTime); cloudReady = true;
      for (const view of ["student-view", "practice-view"]) {
        let note = document.querySelector("#" + view + " > .preview-note");
        if (!note) { note = document.createElement("p"); note.className = "preview-note"; note.setAttribute("role", "status"); note.textContent = PREVIEW_NOTE + "（生徒の画面と同じ内容です）"; $(view).prepend(note); }
        note.hidden = !preview;
      }
      if (cloudRole === "student") { if (learning) keepLearning(); renderStudent(); maintainLearning(); }
      else renderTeacher();
      if (["teacher","admin"].includes(cloudRole)) setCloudStatus("ログイン中 · "+(cloudRole==="admin"?"管理者":"教員"));
      if (!staff) $("retry-catalog").hidden = catalog !== null;
      else $("retry-catalog").hidden = true;
      if (!staff) setCloudStatus(catalog === null ? catalogError() : "生徒としてログイン中");
      if (!staff && outbox?.count()) syncAnswers({all:true});
      else if (hadUnsentAnswers && catalog !== null) syncState();
    } catch (e) { if (current !== loadVersion) return; console.error("Firestore load failed",e); setCloudStatus("Firebase接続済み・データ権限を確認"); }
  }
  // Weekly challenge destinations: the teacher's own classes, or every active class for an administrator.
  async function weeklyClasses() {
    const classes = cloud().collection("mpClasses");
    if (window.mathPracticeProfile?.role === "admin" || cloudRole === "admin") {
      const snap = await classes.where("active", "==", true).limit(100).get();
      return snap.docs.map(d => ({id: d.id, name: d.get("name") || d.id}));
    }
    const ids = window.mathPracticeProfile?.classIds || [];
    const docs = await Promise.all(ids.map(id => classes.doc(id).get()));
    return docs.filter(d => d.exists && d.get("active") === true).map(d => ({id: d.id, name: d.get("name") || d.id}));
  }
  function catalogError() {
    const status = window.mathPracticeBankStats?.lastStatus;
    return status === 404 ? "公開中の問題がまだありません。先生による公開をお待ちください。"
      : status === 403 ? "問題を表示する権限がありません（利用停止中または緊急停止中）。"
      : "教材目録を取得できません。通信状態を確認し「教材目録を再取得」をお試しください。";
  }
  function setCloudStatus(message) { const el=$("save-status"); if(el){el.textContent=message;el.dataset.state="connected";} }
  async function writeCloud(collection,id,payload) { const db=cloud(); if(!db||!cloudUser||!cloudReady)throw new Error("未接続"); 
    const ref=db.collection(collection).doc(id);
    if(collection!=="mathPracticeMaterials") await ref.set(payload,{merge:true});
    else {
      // The students' list changes in the same write as the material, so a new setting reaches the next sign-in.
      const index=window.MathPracticeMaterialIndex, next={...data.materials.find(m=>m.id===id),...payload}, batch=db.batch();
      batch.set(ref,payload,{merge:true});
      batch.set(db.collection(collection).doc(index.ID),{items:{[id]:next.published===true?index.fields(next):firebase.firestore.FieldValue.delete()}},{merge:true});
      await batch.commit();
    }
    setCloudStatus("Firebase保存済み"); }

  function load() {
    try { const raw = localStorage.getItem(STORE); return raw ? { ...initial, ...JSON.parse(raw) } : structuredClone(initial); }
    catch { return structuredClone(initial); }
  }
  function save() {}
  const $ = id => document.getElementById(id);
  const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
  // Questions with mathFormat "texlite1" (数学Ⅱ packages) are rendered; all others keep plain text.
  const isMath = q => q && q.mathFormat === "texlite1" && window.MathPracticeMath;
  const richHTML = (q, text) => isMath(q) ? window.MathPracticeMath.render(text, q.mathFormat) : escapeHTML(text);
  // 数学C figures: validated SVG shown as an image under the question (see math-figure.js).
  const figureHTML = q => (q && q.figure && window.MathPracticeFigure) ? window.MathPracticeFigure.html(q) : "";
  function showFigure(q) {
    let box = $("question-figure");
    if (!box) { box = document.createElement("div"); box.id = "question-figure"; $("question-text").after(box); }
    box.innerHTML = figureHTML(q);
    box.hidden = !box.innerHTML;
  }
  const plainText = (q, text) => isMath(q) ? window.MathPracticeMath.plain(text, q.mathFormat) : String(text ?? "");
  // 今日のおすすめ演習。features.js の adaptive と adaptiveClasses の両方がそろうまで、何も読まず、何も出さない。
  // そのうえで、クラスの先生が設定で「出す」にした時だけ出る（quantum-adaptive-class.js）。
  let adaptiveRun = false, adaptiveTraits = false, adaptiveClass = null, adaptiveSetting = null;
  const adaptivePlans = window.QuantumAdaptiveClass?.plans();
  const adaptiveSaved = () => cloudUser && adaptivePlans?.load(cloudUser.uid, {classId: window.mathPracticeProfile?.classId, today: today()}) || null;
  // クラスの文書は、配信の確認（class-feed.js）と同じ1回の読み取りを使う。演習の途中では設定を変えない。
  const adaptiveClassDoc = (id, doc) => { adaptiveClass = {id, setting: window.QuantumAdaptiveClass?.parse(doc?.adaptive) || null}; if (adaptiveOn() && cloudReady && cloudRole === "student") renderAdaptiveHome(); };
  window.addEventListener?.("mathpractice-class-doc", e => adaptiveClassDoc(e.detail.classId, e.detail.data));
  function adaptiveSettingNow() {
    const id = window.mathPracticeProfile?.classId;
    if (adaptiveClass?.id !== id) { adaptiveClass = {id, setting: null}; adaptiveSetting = null; window.MathPracticeFeed?.classDoc(id).then(doc => { if (adaptiveClass?.id === id) adaptiveClassDoc(id, doc); }, () => { adaptiveClass = null; }); }
    if (!adaptiveDaily.isActive()) adaptiveSetting = adaptiveClass?.setting || null;
    return adaptiveSetting;
  }
  const adaptiveOn = () => { const F = window.MathPracticeFeatures; return F?.adaptive === true && Boolean(window.QuantumAdaptiveEvidence && F.adaptiveClasses?.includes(window.QuantumAdaptiveEvidence.classMark(window.mathPracticeProfile?.classId || ""))); };
  const adaptiveEvidence = window.QuantumAdaptiveBridge && window.QuantumAdaptiveEvidence?.create({bridge: window.QuantumAdaptiveBridge, spacedState: (own, byId) => LS.spaced(learning, own, byId)});
  function readAdaptiveEvidence() {
    if (!adaptiveEvidence || !LS) return null;
    const setting = adaptiveOn() && cloudReady && cloudRole === "student" && !preview ? adaptiveSettingNow() : null;
    if (!setting) return null;
    if (!adaptiveTraits) { adaptiveTraits = "loading"; answerSheet.loadTraits().then(() => { adaptiveTraits = true; renderAdaptiveHome(); }, () => { adaptiveTraits = false; }); }
    const plan = adaptiveDaily.status();
    try {
      return adaptiveEvidence.read({setting, held: plan ? null : adaptiveSaved()?.units, enabled: adaptiveOn(), classes: window.MathPracticeFeatures.adaptiveClasses, classId: window.mathPracticeProfile?.classId, status: window.mathPracticeProfile?.status,
        ready: cloudReady, preview, role: cloudRole, uid: cloudUser?.uid, epoch: String(session), today: today(), releaseId: window.mathPracticeBankStats?.release,
        historyWhole: historyWhole && historyInitialized, catalogWhole: !missingCatalog(data.materials.filter(m => m.published)).length, traitsReady: adaptiveTraits === true,
        pending: outbox?.count() || 0, running: Boolean(plan), questions: data.questions, materials: data.materials, history: data.history,
        levelOf: materialLevel, tierOf: q => answerSheet.traitOf(data.questions, q).select, reviews: reviewQueues});
    } catch (error) { console.warn("adaptive", error?.message); return null; }
  }
  function adaptiveSnapshot() {
    if (!adaptiveOn()) return null;
    const evidence = readAdaptiveEvidence();
    if (!evidence || !cloudReady || cloudRole !== "student" || preview || !cloudUser ||
        window.mathPracticeProfile?.status !== "approved" ||
        evidence.uid !== cloudUser.uid || evidence.classId !== window.mathPracticeProfile?.classId ||
        evidence.epoch !== String(session) || evidence.today !== today()) return null;
    return {...evidence, cloudReady, role:cloudRole, preview, practiceIdle:$("practice-view").classList.contains("hidden")};
  }
  const adaptiveDaily = window.QuantumAdaptiveBridge?.createDailySession({
    snapshot:adaptiveSnapshot,
    startExisting:({rows,mode,tags,stillCurrent,onStarted}) => startReview(rows,mode,tags,{stillCurrent,onStarted})
  });
  function renderAdaptiveHome() {
    const panel=$("adaptive-panel");
    if (!panel || !adaptiveDaily) return;
    const s=adaptiveSnapshot();
    panel.hidden=!s || s.enabled!==true || s.eligibleClass!==true || s.paused!==false;
    if(panel.hidden)return;
    // 読み込み直した後は、今日の計画の続きから。答えた問題は、本人の記録から数え直す。
    if(!adaptiveDaily.status()&&s.practiceIdle){const saved=adaptiveSaved();if(saved)try{adaptiveDaily.restore(saved);}catch{adaptivePlans.drop(cloudUser.uid);}}
    const p=adaptiveDaily.status(),button=$("adaptive-start");
    $("adaptive-limit").disabled=!!p;
    $("adaptive-progress").textContent=p ? p.completed+" / "+p.goal+"問"+(p.shortage?"（候補不足 "+p.shortage+"問）":"") : "復習と個別演習を組み合わせます。";
    button.disabled=!!p&&(p.finished||p.busy);
    button.textContent=p?(p.finished?"演習終了":"残りの演習を始める"):"今日の演習を始める";
  }
  if ($("adaptive-start")) $("adaptive-start").onclick=async()=>{
    const b=$("adaptive-start");b.disabled=true;
    try{
      const limit={limit:Number($("adaptive-limit").value)};
      // 日付・教材の版・クラスが変わった前の計画は、作り直す。
      try{adaptiveDaily.prepare(limit);}catch(error){if(error?.message!=="STALE_SCOPE")throw error;adaptiveDaily.clear();adaptiveDaily.prepare(limit);}
      adaptivePlans?.save(adaptiveDaily.save());
      // 別の端末で解いた・教材が変わった問題だけを計画から外し、残りを続ける。
      try{await adaptiveDaily.launch();}catch(error){
        if(!["QUEUE_CHANGED","HISTORY_CHANGED","CATALOG_CHANGED"].includes(error?.message))throw error;
        adaptiveDaily.repair();adaptivePlans?.save(adaptiveDaily.save());await adaptiveDaily.launch();
      }
      $("adaptive-error").textContent="";
    }catch{
      $("adaptive-error").textContent="演習を安全に開始できません。同期や教材の状態を確認してください。";
    }finally{renderAdaptiveHome()}
  };
  function show(view) {
    if(view!=="practice-view"){adaptiveDaily?.leave();adaptiveRun=false;}

    if(view!=="practice-view" && weeklyRun) {weeklyRun.release();weeklyRun=null;clearInterval(weeklyTimer);clock.hidden=true;}
    if (view !== "practice-view") { pendingAnswer = null; practiceVersion++; if (outbox?.count()) syncAnswers({all:true}); }
    ["welcome-view","student-view","teacher-view","teacher-home-view","practice-view"].forEach(id => $(id).classList.toggle("hidden", id !== view));
    window.scrollTo({ top: 0, behavior: view === "practice-view" || matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    if(view==="student-view")renderAdaptiveHome();
  }
  $("title-banner")?.addEventListener("click",()=>{show("welcome-view");});
  function publishedQuestions(materialId) { return data.questions.filter(q => q.materialId === materialId && q.published); }

  function renderStudent() {
    const published = data.materials.filter(m => m.published);
    const ownHistory = data.history.filter(h => !cloudUser || h.uid === cloudUser.uid);
    const answeredToday = ownHistory.filter(h => h.date === today());
    const dates = new Set(ownHistory.map(h=>h.date).filter(d=>typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&d<=today()));
    const shift = (d,n) => {const t=new Date(d+"T00:00:00Z");t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10);};
    let cursor=dates.has(today())?today():shift(today(),-1), streak=0;
    while(dates.has(cursor)){streak++;cursor=shift(cursor,-1);}
    let best=0,run=0,prev=null;
    for(const d of [...dates].sort()){run=prev&&shift(prev,1)===d?run+1:1;best=Math.max(best,run);prev=d;}
    const week=$("streak-week");
    if(week){week.replaceChildren();for(let i=6;i>=0;i--){const d=shift(today(),-i),el=document.createElement("div");el.className="streak-day"+(dates.has(d)?" done":"");el.textContent=new Date(d+"T00:00:00Z").toLocaleDateString("ja-JP",{weekday:"short",timeZone:"UTC"})+" "+(dates.has(d)?"✓":"○");el.setAttribute("aria-label",d+(dates.has(d)?" 達成":" 未達成"));week.append(el);}}
    if($("streak-best"))$("streak-best").textContent="最高 "+best+"日";
    $("today-count").innerHTML = answeredToday.length + "<span>問</span>";
    $("total-correct").innerHTML = ownHistory.length + "<span>問</span>";
    $("accuracy").innerHTML = streak + "<span>日</span>";
    $("material-count").textContent = "公開教材 " + published.length + "件";
    $("student-materials").innerHTML = published.length ? published.map(m => {
      const count = publishedQuestions(m.id).length;
      return '<article class="material-card"><span class="material-tag">' + escapeHTML(m.unit) + '</span><h3>' + escapeHTML(materialLabel(m)) + '</h3><p>公開問題 ' + count + '問</p><button class="primary-button" data-start="' + escapeHTML(m.id) + '" ' + (count ? "" : "disabled") + '>演習を始める →</button></article>';
    }).join("") : '<div class="panel empty-state">現在公開されている教材はありません。</div>';
    $("student-history-count").textContent = ownHistory.length + (learning?.sum.n || 0) + "件";
    $("student-history-past").hidden = !learning?.sum.n;
    $("student-history").innerHTML = ownHistory.length ? [...ownHistory].reverse().slice(0, 10).map(h => '<div class="history-row"><div><strong>' + escapeHTML(h.materialTitle) + '</strong><small>' + escapeHTML(h.date) + ' · ' + richHTML({mathFormat:"texlite1"},h.questionText || h.questionId) + (h.pending ? ' · 未送信' : '') + '</small></div><span class="' + (h.correct ? "good" : "bad") + '">' + (h.correct ? "正解" : "不正解") + '</span></div>').join("") : "まだ学習記録がありません。教材を選んで演習を始めましょう。";
  }
  function renderTeacher() {
    for(const [id,count] of [["overview-materials",data.materials.length],["overview-questions",data.questions.length],["overview-published",data.questions.filter(q=>q.published===true).length]]){
      const el=document.getElementById(id);
      if(el)el.textContent=id!=="overview-materials"&&!staffInventoryLoaded?"未取得":count.toLocaleString("ja-JP");
    }
    refreshBulkMaterials();
    $("teacher-materials").innerHTML = data.materials.length ? data.materials.map(m => '<div class="admin-row"><div><strong>' + escapeHTML(materialLabel(m)) + '</strong><small>' + escapeHTML(m.unit) + ' · 問題 ' + data.questions.filter(q => q.materialId === m.id).length + '問</small></div><label class="check-label"><input type="checkbox" data-publish-material="' + escapeHTML(m.id) + '" ' + (m.published ? "checked" : "") + '> 公開</label></div>').join("") : '<div class="empty-state">教材がありません。「教材を追加」から登録してください。</div>';
    const families=new Map();for(const q of data.questions){const key=JSON.stringify([q.materialId,q.subject,q.chapter,q.section,q.subunit,q.originalId||q.problemNumber||q.id]);if(!families.has(key))families.set(key,[]);families.get(key).push(q);}
    $("teacher-questions").innerHTML = families.size ? [...families.values()].map(rows=>{const q=rows[0],published=rows.filter(x=>x.published).length;return '<details class="panel" style="margin:0 0 8px;padding:12px"><summary style="cursor:pointer"><strong>'+escapeHTML([q.subject,q.subunit,q.problemNumber||q.originalId||q.id].filter(Boolean).join(" ／ "))+'</strong> <small> · '+rows.filter(x=>x.kind==="類題").length+'類題 · 公開 '+published+'/'+rows.length+'問</small></summary><div>'+rows.map(x=>'<div class="admin-row"><div>'+escapeHTML(plainText(x,x.text))+'</div><label class="check-label"><input type="checkbox" data-publish-question="'+escapeHTML(x.id)+'" '+(x.published?"checked":"")+'> 公開</label></div>').join("")+'</div></details>';}).join("") : '<div class="empty-state">' + (staffInventoryLoaded ? "問題がありません。" : "全件一覧は未取得です。") + '</div>';
    const groups=new Map(); for(const h of data.history){if(!groups.has(h.uid))groups.set(h.uid,[]);groups.get(h.uid).push(h);}
    $("teacher-insights").innerHTML = !staffHistoryLoaded ? (cloudRole==="admin" ? "全体集計は未取得です。" : "担当クラスの学習記録は上の「クラスの学習状況」で確認できます。") : '<p>学習人数 '+groups.size+'人 · 総演習 '+data.history.length+'問</p>'+[...groups.values()].map(rows=>'<details class="panel"><summary>'+escapeHTML(rows[0].studentEmail||rows[0].uid)+' · '+rows.length+'問 · 正答率 '+Math.round(rows.filter(h=>h.correct).length/rows.length*100)+'% · 最終 '+escapeHTML(rows.at(-1).date)+'</summary>'+rows.map(h=>'<div class="history-row">'+escapeHTML(h.materialTitle)+' · '+escapeHTML(h.questionText)+' · '+(h.correct?'正解':'不正解')+'</div>').join('')+'</details>').join('');
    const staffMaterial = $("staff-question-page").elements.scope, selectedMaterial = staffMaterial.value;
    staffMaterial.replaceChildren(new Option("教材を選択",""),...data.materials.map(m=>new Option(
      [m.subject||m.unit,materialLabel(m)].filter(Boolean).join(" · "),m.id)));
    staffMaterial.value = data.materials.some(m=>m.id===selectedMaterial) ? selectedMaterial : "";
    $("question-material").innerHTML = data.materials.map(m => '<option value="' + escapeHTML(m.id) + '">' + escapeHTML(materialLabel(m)) + '</option>').join("");
  }
  function startPractice(materialId) {
    return startReview(publishedQuestions(materialId), "normal");
  }
  async function loadStaffQuestions() {
    if (!cloudReady || !["teacher","admin"].includes(cloudRole)) return;
    if (staffQuestionRequest) return staffQuestionRequest;
    const current = session;
    // The legacy editable inventory; bounded so that a large collection cannot be read in full by one click.
    const request = netRetry(() => cloud().collection("mathPracticeQuestions").limit(3000).get({source:"server"})).then(snap => {
      if (current !== session) return;
      staffInventoryLoaded = true;
      teacherInventory.clear(); // legacy edit operations may have changed registration flags
      data.questions = snap.docs.map(d => {
        const q = {id:d.id,...d.data()};
        return {...q,subunit:reviewedUnit(q,q.subunit)};
      });
      const byId = new Map(data.questions.map(q => [q.id, q]));
      for (const item of data.history) {
        const q = byId.get(item.questionId);
        if (q && item.questionText === item.questionId) item.questionText = plainText(q,q.text);
      }
      renderTeacher();
    }).finally(() => {
      if (staffQuestionRequest === request) staffQuestionRequest = null;
    });
    staffQuestionRequest = request;
    return request;
  }
  // Answers of the set in progress, for the result shown at the end of a 5-minute challenge.
  let setResults = [];
  // 共通テスト型の回答欄（answer-sheet.js）。activeSheet がある間は4択の代わりに欄で答える。
  const answerSheet = window.MathPracticeAnswerSheet;
  let activeSheet = null, sheetKatex = null;
  const sheetOn = () => Boolean(answerSheet) && cloudRole === "student" && (answerSheet.CONFIG.sheet || preview);
  const selectOn = () => Boolean(answerSheet) && cloudRole === "student" && (answerSheet.CONFIG.select || preview);
  // 読み込めない時は4択のまま進める。
  async function prepareSheet(mode) {
    if (!sheetOn() || !answerSheet.MODES.has(mode)) return;
    try {
      await answerSheet.loadTraits();
      if (answerSheet.preferred() === "sheet") sheetKatex = await answerSheet.loadSheet();
    } catch { sheetKatex = null; }
  }
  function showAnswerForm(note = "") {
    activeSheet?.destroy();
    activeSheet = null;
    const q = activeQuestions[activeIndex], bar = $("answer-form"), host = $("question-sheet"), choices = $("question-choices");
    const offered = sheetOn() && answerSheet.MODES.has(reviewMode), able = offered && answerSheet.traitOf(data.questions, q).sheet;
    if (able && sheetKatex && answerSheet.preferred() === "sheet") {
      try {
        const sheet = window.QuantumAnswerFormat.build({text: q.text, choices: q.choices, answer: Number(q.answer)});
        if (sheet.ok) activeSheet = answerSheet.mount(host, {sheet, katex: sheetKatex, onChange: () => { $("answer-status").textContent = ""; }, onSubmit: () => { if (!$("check-answer").disabled) checkAnswer(); }});
      } catch { host.replaceChildren(); activeSheet = null; }
    }
    host.hidden = !activeSheet;
    choices.classList.toggle("hidden", Boolean(activeSheet));
    bar.hidden = !offered;
    bar.querySelectorAll("[data-form]").forEach(b => {
      const sheet = b.dataset.form === "sheet";
      b.setAttribute("aria-pressed", String(sheet === Boolean(activeSheet)));
      b.disabled = answered || Boolean(pendingAnswer) || sheet && !able;
    });
    bar.querySelector("small").textContent = note || (offered && !able ? "この問題は4択で答えます。" : "");
    const text = activeSheet ? window.QuantumAnswerFormat.wording(q.text) : q.text;
    if (isMath(q)) $("question-text").innerHTML = richHTML(q, text); else $("question-text").textContent = text;
    $("check-answer").disabled = !activeSheet && selectedChoice === null;
  }
  function renderQuestion() {
    if (activeIndex === 0) setResults = [];
    const q = activeQuestions[activeIndex];
    selectedChoice = null; answered = false; pendingAnswer = null;
    $("answer-status").textContent = "";
    $("practice-progress").textContent = "QUESTION " + (activeIndex + 1) + " / " + activeQuestions.length;
    $("progress-fill").style.width = (activeIndex / activeQuestions.length * 100) + "%";
    $("practice-unit").textContent = activeMaterial.unit;
    $("practice-kind").textContent = q.kind || "演習問題";
    $("question-number").textContent = "QUESTION " + String(activeIndex + 1).padStart(2, "0");
    showFigure(q);
    $("question-choices").innerHTML = q.choices.map((choice, i) => '<button class="choice-button" data-choice="' + i + '" aria-pressed="false"><span class="choice-key">' + "ABCD"[i] + '</span><span>' + richHTML(q, choice) + '</span></button>').join("");
    $("answer-feedback").className = "feedback hidden";
    $("answer-feedback").replaceChildren();
    $("check-answer").classList.remove("hidden"); $("check-answer").disabled = true;
    $("next-question").classList.add("hidden");
    showAnswerForm();
    if (reviewMode==="weekly" && weeklyRun) weeklyRun.progress.unlock=Date.now()+weeklyRun.progress.lock;
  }
  async function checkAnswer() {
    if (reviewMode==="weekly" && (!weeklyRun || Date.now()<weeklyRun.progress.unlock || Date.now()-weeklyRun.progress.started>=weeklyRun.progress.limit)) return;
    if (answered || (["daily5","challenge10"].includes(reviewMode) && Date.now()>=dailyDeadline)) return;
    const sheet = activeSheet, marked = sheet && (pendingAnswer?.marked || sheet.judge());
    if (marked) {
      // 未入力・書き方の誤り・約分などの残りは、記録せずに書き直してもらう。
      if (marked.correct === null || marked.status === "unsimplified") { $("answer-status").textContent = marked.reason + "。"; return; }
      selectedChoice = marked.choice ?? answerSheet.OTHER;
    }
    if (selectedChoice === null) return;
    answered = true;
    const q = activeQuestions[activeIndex];
    if (!cloudReady || !q || !activeMaterial) { answered = false; return; }
    if(adaptiveRun&&!adaptiveDaily?.canAnswer(q,pendingAnswer?.id??null)){
      answered=false;$("answer-status").textContent="演習状態が変わりました。ホームへ戻ってください。";return;
    }
    const correct = marked ? marked.correct : selectedChoice === Number(q.answer);
    const message = $("answer-status");
    const answerButton = $("check-answer");
    const choices = $("question-choices").querySelectorAll("button");
    answerButton.disabled = true;
    choices.forEach(button => { button.disabled = true; });
    $("answer-form").querySelectorAll("button").forEach(button => { button.disabled = true; });
    const current = session;
    const retry = Boolean(pendingAnswer);
    const attempt = pendingAnswer ??= {
      id: crypto.randomUUID(), marked, record: {
        id: "", date: today(),
        materialId: activeMaterial.id, materialTitle: activeMaterial.title || "", questionId: q.id,
        subject: q.subject || "数学A", chapter: q.chapter || "場合の数と確率",
        section: q.section || "未分類", subunit: q.subunit || "未分類",
        problemNumber: q.problemNumber || "", kind: (q.kind || "未分類") + (marked ? answerSheet.KIND : ""),
        correct, selected: q.choiceOrder?.[selectedChoice] ?? selectedChoice, practiceMode: reviewMode, reviewKey: reviewTags.get(q.id) || "",
        answeredAt: Date.now()
      }
    };
    const {id, record} = attempt;
    record.id = id;
    if (!retry) {
      // Stored on the device first (survives a reload or a forced close), then sent five at a time.
      try { outbox.add(record); }
      catch {
        if (pendingAnswer === attempt) pendingAnswer = null;
        answered = false;
        message.textContent = "回答を記録できませんでした。未送信の記録が多すぎるか、端末の保存領域が不足しています。通信できる場所で開き直してください。";
        answerButton.disabled = false;
        choices.forEach(button => { button.disabled = false; });
        return;
      }
      // Count only after the existing outbox accepted that UUID; retry never increments again.
      if(adaptiveRun){
        try{adaptiveDaily.accepted(record)}catch{adaptiveDaily.clear();}
      }
      studentHistory.set(id, {...record, uid: cloudUser.uid, pending: true, localTime: true,
        createdAt: stampOf(record.answeredAt), questionText: plainText(q, q.text)});
      refreshHistory();
      setResults.push({unit: record.subunit, correct, id: q.id, selected: record.selected});
      if(reviewMode==="weekly") saveWeeklyProgress(true);
    }
    if (!outbox.durable) {
      // This browser cannot keep data (for example a private window with storage blocked): the answer
      // would be lost on closing, so the explanation waits for the server as before.
      message.textContent = "この端末には記録を残せないため、送信しています。";
      await syncAnswers({all:true});
      if (current !== session || pendingAnswer !== attempt) return;
      if (outbox.rows().some(row => row.id === id)) {
        answered = false;
        message.textContent = "送信できませんでした。通信を確認して、もう一度「解答する」を押してください。";
        answerButton.disabled = false;
        return;
      }
    } else if (outbox.count() >= window.MathPracticeOutbox.BATCH_SIZE) syncAnswers();
    else syncState();
    if (pendingAnswer !== attempt) return;
    if(reviewMode==="weekly" && weeklyRun && weekly.livesExhausted(weeklyRun.challenge.wrongLimit,setResults)) {finishWeekly();return;}
    showAnswerFeedback(q,correct,marked);
  }

  function showAnswerFeedback(q,correct,marked) {
    const feedback=$("answer-feedback"), choices=$("question-choices").querySelectorAll("button");
    // During a challenge even the remaining lives would reveal correctness. Show only a neutral receipt.
    if(reviewMode==="weekly") {
      feedback.className="feedback hidden";
      feedback.replaceChildren();
      choices.forEach(button=>{button.disabled=true;delete button.dataset.result;});
      $("answer-status").textContent="回答を記録しました。";
      $("check-answer").classList.add("hidden");
      $("next-question").textContent=activeIndex+1<activeQuestions.length?"次の問題へ →":"演習を終了する";
      $("next-question").classList.remove("hidden");
      return;
    }
    feedback.className = "feedback " + (correct ? "correct" : "incorrect");
    feedback.innerHTML = '<strong>解説</strong>' + window.MathPracticeMath.explanation(
      q.explanation || "解説はまだ登録されていません。", q.mathFormat);
    choices.forEach((button,i)=>{
      button.disabled=true;
      if(i===Number(q.answer)) button.dataset.result="correct";
      else if(i===selectedChoice) button.dataset.result="incorrect";
    });
    if (marked) {
      activeSheet?.reveal(marked);
      $("answer-status").innerHTML=correct ? "正解！" : "もう一歩。正解は "+richHTML(q,q.choices[Number(q.answer)])+" です。";
    } else $("answer-status").textContent=correct ? "正解！" : "もう一歩。正解は "+"ABCD"[q.answer]+" です。";
    $("check-answer").classList.add("hidden");
    $("next-question").textContent=activeIndex+1<activeQuestions.length ? "次の問題へ →" : "演習を終了する";
    $("next-question").classList.remove("hidden");
  }

  // 5min Review on catalog questions (review-studio.js): the submitted answers also become ordinary learning
  // records (practiceMode "review5"), so 苦手克服・間隔反復・カルテ・class status use them with no new collection.
  // Same device queue as practice: up to five answers per write, sent now because the attempt is over.
  function recordReview(rows) {
    if (cloudRole !== "student" || preview || !outbox || !cloudUser || !Array.isArray(rows)) return 0;
    const titles = new Map(data.materials.map(m => [m.id, m.title || ""]));
    let added = 0;
    for (const row of rows.slice(0, 10)) {
      const id = crypto.randomUUID();
      const record = {id, date: today(), materialId: row.materialId, materialTitle: titles.get(row.materialId) || "", questionId: row.questionId,
        subject: row.subject || "", chapter: row.chapter || "", section: row.section || "未分類", subunit: row.subunit || "未分類",
        problemNumber: row.problemNumber || "", kind: row.kind || "未分類", correct: row.correct === true, selected: row.selected,
        practiceMode: "review5", reviewKey: row.reviewKey || "", answeredAt: Date.now()};
      try { outbox.add(record); } catch { break; }
      studentHistory.set(id, {...record, uid: cloudUser.uid, pending: true, localTime: true, createdAt: stampOf(record.answeredAt),
        questionText: row.questionText || ""});
      added++;
    }
    if (added) { refreshHistory(); syncAnswers({all: true}); }
    return added;
  }
  window.MathPracticeRecordReview = recordReview;

  // Sends queued answers (five per record; everything when `all`). Never throws.
  let lastSyncError = null;
  async function syncAnswers({all = false} = {}) {
    const queue = outbox, current = session;
    if (preview) return {confirmed: [], pending: 0};
    if (!queue || !cloudUser || cloudRole !== "student" || !cloud()) return {confirmed: [], pending: queue?.count() || 0};
    let result;
    try {
      result = await queue.flush({db: cloud(), classId: window.mathPracticeProfile?.classId || "",
        studentEmail: cloudUser.email || "", serverTimestamp: () => firebase.firestore.FieldValue.serverTimestamp(),
        isCurrent: () => current === session && outbox === queue}, {all});
    } catch { result = {confirmed: [], error: "network", pending: queue.count()}; }
    if (current !== session || outbox !== queue) return result;
    for (const row of result.confirmed) {
      const shown = studentHistory.get(row.id);
      if (shown) studentHistory.set(row.id, {...shown, pending: false, batchId: row.batchId});
    }
    if (result.confirmed.length) refreshHistory();
    lastSyncError = result.error;
    syncState();
    if (result.confirmed.length && !$("student-view").classList.contains("hidden")) renderStudent();
    return result;
  }
  // Tells the student whether every answer is on the server, and what happens to the rest.
  function syncState() {
    if (cloudRole !== "student" || !outbox) return;
    if (preview) { setCloudStatus(PREVIEW_NOTE); return; }
    const n = outbox.count(), el = $("save-status");
    if (!n) { setCloudStatus("学習記録はすべて保存済み"); return; }
    const text = lastSyncError === "denied" ? "未送信 "+n+"問：保存が許可されていません（利用停止・緊急停止中など）。この端末に残し、利用再開後に送信します。"
      : lastSyncError ? "未送信 "+n+"問：通信できません。この端末に保存済みで、接続後に自動で再送します。"
      : "未送信 "+n+"問（この端末に保存済み・5問ごとに送信）";
    if (el) { el.textContent = text; el.dataset.state = lastSyncError ? "error" : "pending"; }
  }
  // Logout: try to send first; if answers remain, say what happens to them and let the student decide.
  window.mathPracticeBeforeLogout = async () => {
    if (preview || !outbox?.count()) return true;
    await syncAnswers({all:true});
    const n = outbox?.count() || 0;
    if (!n) return true;
    return confirm("サーバーに保存されていない学習記録が "+n+" 問あります。\n\n"
      + "通信できる場所でもう一度ログアウトを押すと、送信してからログアウトします。\n"
      + "このままログアウトすると、記録はこの端末に残り、次に同じアカウントでこの端末からログインしたときに送信されます。"
      + "その前にこの端末のブラウザデータを消すと失われます。\n\nこのままログアウトしますか？");
  };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") syncAnswers({all:true}); });
  window.addEventListener("pagehide", () => syncAnswers({all:true}));
  window.addEventListener("online", () => syncAnswers({all:true}));
  // Retry in the background; during practice only full batches are sent.
  setInterval(() => {
    if (!outbox?.count()) return;
    syncAnswers({all: $("practice-view").classList.contains("hidden")});
  }, 60000);

  window.addEventListener("mathpractice-access-revoked", () => {
    adaptiveDaily?.clear();adaptiveEvidence?.clear();adaptiveRun=false;adaptiveClass=null;if($("adaptive-panel"))$("adaptive-panel").hidden=true;
    session++;
    weeklyState=null; weeklyStateKey="";
    loadVersion++;
    cloudReady = false;
    cloudUser = null;
    bank = null;
    activeQuestions = [];
    activeMaterial = pendingAnswer = null;
    outbox = null; // unsent answers stay on this device and are sent once access is restored
    window.MathPracticeQuestionSource?.clear(); // no question bodies stay on a suspended device
    studentHistory.clear(); learning = null;
    data = {materials:[],questions:[],history:[]};
    teacherInventory.clear();
    resetStaffPages();
    stopDaily();
    if (weeklyDialog.open) weeklyClose();
    weeklyRun?.release();weeklyRun=null;clearInterval(weeklyTimer);
    document.querySelectorAll("dialog[open]").forEach(dialog=>dialog.close());
    show("welcome-view");
    setCloudStatus("利用権限が変更されました。管理者に確認してください。");
  });

  window.addEventListener("mathpractice-authenticated", async e => {
    if (e.detail?.profile?.status !== "approved") return;
    adaptiveDaily?.clear();adaptiveEvidence?.clear();adaptiveRun=false;adaptiveClass=null;
    const current = ++session;
    weeklyState=null; weeklyStateKey="";
    pendingAnswer = null;
    staffInventoryLoaded = false;
    staffHistoryLoaded = false;
    resetStaffPages();
    staffQuestionRequest = null;
    const role = e.detail.viewRole === "student" ? "student" : e.detail.viewRole === "teacher" ? "teacher" : e.detail.profile.role;
    if (cloudUser?.uid !== e.detail.user.uid || cloudRole !== role) {
      studentHistory.clear();
      learning = null; learningOff = false;
      historyCursor = null;
      historyInitialized = false;
      historyIndexAvailable = true;
      bank = null;
    }
    cloudUser = e.detail.user;
    cloudRole = role;
    lastSyncError = null;
    preview = role === "student" && e.detail.preview === true;
    // In a preview the queue lives in memory only and is never sent (syncAnswers returns at once).
    const memory = new Map(), previewStore = {getItem: k => (memory.has(k) ? memory.get(k) : null), setItem: (k, v) => void memory.set(k, String(v)),
      removeItem: k => void memory.delete(k), key: i => [...memory.keys()][i] ?? null, get length() { return memory.size; }};
    outbox = role === "student" ? window.MathPracticeOutbox.open(cloudUser.uid, preview ? {store: previewStore, locks: null} : undefined) : null;
    // Question bodies come from Firestore (approved users only, cached on the device by content hash).
    // A static directory is used only when a page explicitly opts in, e.g. for local tests with synthetic data.
    const staticBank = document.querySelector('meta[name="math-practice-catalog"]')?.content;
    if (staticBank) bank = window.MathPracticeQuestionCatalog.create(new URL(staticBank, document.baseURI));
    else {
      const source = window.MathPracticeQuestionSource.create(window.mathPracticeFirebase.db);
      window.mathPracticeBankStats = source.stats;
      bank = window.MathPracticeQuestionCatalog.create(source.base, {fetcher: source.fetcher});
    }
    cloudReady = false;
    appliedCatalogs.clear();
    teacherDelivery.clear();
    teacherInventory.clear();
    data = {materials:[],questions:[],history:[]};
    await loadCloudData();
    if (current === session && cloudReady) show(cloudRole === "admin" ? "teacher-view" : cloudRole === "teacher" ? "teacher-home-view" : "student-view");
  });
  $("retry-catalog").onclick = () => loadCloudData();
  // Older records are read only when the student asks for a month.
  $("student-history-load").onclick = async event => {
    const month = $("student-history-month").value, out = $("student-history-old"), button = event.currentTarget, current = session;
    if (!/^\d{4}-\d{2}$/.test(month) || !cloudUser || !learning) return;
    button.disabled = true; out.textContent = "読み込み中…";
    try {
      const from = Date.parse(month + "-01T00:00:00+09:00"), to = from + 33 * 86400000, T = firebase.firestore.Timestamp;
      const snap = await cloud().collection("mathPracticeAttempts").where("uid", "==", cloudUser.uid).where("createdAt", ">=", T.fromMillis(from)).where("createdAt", "<", T.fromMillis(to))
        .orderBy("createdAt").limit(HISTORY_PAGE).get({source:"server"});
      if (current !== session) return;
      const rows = snap.docs.flatMap(d => window.MathPracticeOutbox.expand(d.id, d.data())).filter(h => h.date.startsWith(month)).sort(byTime);
      out.innerHTML = rows.map(h => '<div class="history-row"><div><strong>' + escapeHTML(h.materialTitle) + '</strong><small>' + escapeHTML(h.date + " · " + (h.subunit || "") + " · " + (h.problemNumber || "")) + '</small></div><span class="' + (h.correct ? "good" : "bad") + '">' + (h.correct ? "正解" : "不正解") + '</span></div>').join("") || "この月の記録はありません。";
      if (snap.size === HISTORY_PAGE) out.insertAdjacentHTML("beforeend", '<p class="auth-note">記録が多いため、月の初めから' + rows.length + '問までを表示しています。</p>');
    } catch { if (current === session) out.textContent = "取得できませんでした。通信を確認してください。"; }
    finally { button.disabled = false; }
  };

  function staffPage(form, field, collection, draw) {
    const status = form.querySelector("[role=status]");
    const next = form.querySelector("[data-next]");
    const list = form.querySelector("ul");
    const submit = form.querySelector('button[type="submit"]');
    let after, criteria, revision = 0;
    function reset() {
      revision++;
      after = criteria = undefined;
      status.textContent = "";
      list.replaceChildren();
      submit.disabled = false;
      next.disabled = true;
    }
    async function request(value, cursor) {
      if (!cloudReady || !(field === "uid" ? cloudRole === "admin" : ["teacher","admin"].includes(cloudRole)) || !value) return;
      const current = session, token = ++revision;
      submit.disabled = next.disabled = true;
      status.textContent = "読み込み中…";
      try {
        const order = window.firebase.firestore.FieldPath.documentId();
        let query = cloud().collection(collection).where(field,"==",value);
        const subunit = field === "materialId" ? form.elements.subunit.value.trim() : "";
        if (subunit) query = query.where("subunit","==",subunit);
        query = query.orderBy(order).limit(25);
        if (cursor) query = query.startAfter(cursor);
        const snapshot = await query.get({source:"server"});
        if (current !== session || token !== revision) return;
        const rows = snapshot.docs.map(doc => {
          const item = document.createElement("li");
          item.append(draw(doc.id,doc.data()));
          return item;
        });
        if (rows.length || !cursor) list.replaceChildren(...rows);
        after = snapshot.docs.length === 25 ? snapshot.docs.at(-1) : undefined;
        status.textContent = rows.length ? rows.length+"件を表示" : cursor ? "次のページはありません" : "対象データがありません";
      } catch {
        if (current === session && token === revision) status.textContent = "取得できませんでした。権限と接続を確認してください。";
      } finally {
        if (current === session && token === revision) {
          submit.disabled = false;
          next.disabled = !after;
        }
      }
    }
    form.onsubmit = event => {
      event.preventDefault();
      reset();
      criteria = form.elements.scope.value.trim();
      request(criteria);
    };
    form.oninput = reset;
    next.onclick = () => request(criteria,after);
    return reset;
  }
  const staffQuestionPage = staffPage($("staff-question-page"),"materialId","mathPracticeQuestions",
    (id,q) => {
      const row = document.createDocumentFragment();
      const details = document.createElement("span");
      details.innerHTML = richHTML(q,q.text);
      row.append([id,q.subject,q.subunit].filter(Boolean).join(" · ") + " · ",details);
      return row;
    });
  const staffAttemptPage = staffPage($("staff-attempt-page"),"uid","mathPracticeAttempts",
    (id,a) => {
      const rows = window.MathPracticeOutbox.expand(id,a);
      if (rows.length === 1 && !a.answers) return [a.date,a.materialTitle,a.correct?"正解":"不正解"].filter(Boolean).join(" · ");
      return [a.date,rows.length+"問まとめ","正解 "+rows.filter(r=>r.correct).length+"問",
        [...new Set(rows.map(r=>r.materialTitle).filter(Boolean))].join("・")].filter(Boolean).join(" · ");
    });
  function resetStaffPages() {
    staffQuestionPage();
    staffAttemptPage();
    $("staff-attempt-page").reset();
    $("staff-question-page").reset();
  }
  const STAFF_HISTORY_DAYS = 14, STAFF_HISTORY_MAX = 2000;
  $("load-staff-history").onclick = async event => {
    if (!cloudReady || cloudRole !== "admin") return;
    const current = session, button = event.currentTarget;
    button.disabled = true;
    try {
      // Bounded (P0 capacity): the last STAFF_HISTORY_DAYS days only, at most STAFF_HISTORY_MAX records.
      // Older or per-class figures: 学習状況・分析 (class-records.js, device cache with differential reads).
      const since = firebase.firestore.Timestamp.fromMillis(Date.now() - STAFF_HISTORY_DAYS * 86400000);
      const snapshot = await netRetry(() => cloud().collection("mathPracticeAttempts").where("createdAt", ">=", since)
        .orderBy("createdAt").limit(STAFF_HISTORY_MAX).get({source:"server"}));
      if (current !== session) return;
      setCloudStatus("全体の学習集計：直近" + STAFF_HISTORY_DAYS + "日・" + snapshot.size + "件" +
        (snapshot.size >= STAFF_HISTORY_MAX ? "（上限に達したため一部のみ）" : ""));
      data.history = snapshot.docs.flatMap(doc => window.MathPracticeOutbox.expand(doc.id, doc.data())).map(row => {
        const q = data.questions.find(q=>q.id===row.questionId);
        return {...row,subunit:reviewedUnit(row,row.subunit),
          questionText:row.questionText || (q ? plainText(q,q.text) : row.questionId || "")};
      }).sort(byTime);
      staffHistoryLoaded = true;
      renderTeacher();
    } catch {
      if (current === session) setCloudStatus("全体の学習集計を取得できませんでした。");
    } finally {
      button.disabled = false;
    }
  };
  $("load-staff-questions")?.addEventListener("click", async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try { await loadStaffQuestions(); }
    catch { setCloudStatus("管理用の問題一覧を取得できません。"); }
    finally { button.disabled = false; }
  });
  $("teacher-preview")?.addEventListener("click",()=>{if(["teacher","admin"].includes(cloudRole)&&cloudReady){alert("生徒用としてトップから入り直すと演習を確認できます。");show("welcome-view");}});
  document.querySelectorAll("[data-back]").forEach(button => button.addEventListener("click", () => show("welcome-view")));
  $("back-to-student").addEventListener("click", () => { renderStudent(); show("student-view"); });
  $("student-materials").addEventListener("click", async e => {
    const button = e.target.closest("[data-start]");
    if (!button || !cloudReady || cloudRole !== "student") return;
    const material = data.materials.find(m=>m.id===button.dataset.start && m.published);
    if (!material) return;
    if (missingCatalog([material]).length) {
      const chapter = button.closest("details");
      if (await prepareCatalog(button,[material])) {
        const index = [...$("student-materials").children].indexOf(chapter);
        renderStudent();
        const replacement = $("student-materials").children[index];
        if (replacement instanceof HTMLDetailsElement) {
          replacement.open = true;
          replacement.querySelector("[data-start]")?.focus();
        }
      }
      return;
    }
    startPractice(material.id);
  });
  $("question-choices").addEventListener("click", e => {
    const button = e.target.closest("[data-choice]");
    if (!button || answered) return;
    selectedChoice = Number(button.dataset.choice);
    $("question-choices").querySelectorAll(".choice-button").forEach(b => {
      b.classList.toggle("selected", b === button);
      b.setAttribute("aria-pressed", String(b === button));
    });
    $("check-answer").disabled = reviewMode==="weekly" && weeklyRun && Date.now()<weeklyRun.progress.unlock;
  });
  $("answer-form").addEventListener("click", async e => {
    const form = e.target.closest("[data-form]")?.dataset.form, q = activeQuestions[activeIndex];
    if (!form || answered || pendingAnswer) return;
    let note = "";
    if (form === "sheet" && !sheetKatex) {
      $("answer-form").querySelector("small").textContent = "読み込み中…";
      try { sheetKatex = await answerSheet.loadSheet(); } catch { note = "回答欄を読み込めませんでした。4択で続けられます。"; }
      if (answered || q !== activeQuestions[activeIndex]) return;
    }
    if (!note) answerSheet.prefer(form);
    $("answer-status").textContent = "";
    showAnswerForm(note);
  });
  $("check-answer").addEventListener("click", checkAnswer);
  $("next-question").addEventListener("click", () => {
    if ($("next-question").classList.contains("hidden")) return;
    if(reviewMode==="weekly" && weeklyRun && weekly.livesExhausted(weeklyRun.challenge.wrongLimit,setResults)) {finishWeekly();return;}
    if (activeIndex + 1 < activeQuestions.length) { activeIndex++; renderQuestion(); if(reviewMode==="weekly") saveWeeklyProgress(false); $("question-text").focus(); }
    else if(reviewMode==="weekly") finishWeekly();
    else if(adaptiveRun){renderStudent();show("student-view");}
    else { const mode=reviewMode; if(mode==="exam"){const save=examCompletion;examCompletion=null;renderStudent();show("student-view");showSetResult(save?.title||"定期テスト対策終了",save);return;} if (["normal","freeRetry"].includes(mode)) {finishFreePractice(mode);return;} renderStudent(); show("student-view"); if (mode==="daily5") showSetResult("5分チャレンジ終了"); if(mode==="challenge10") showSetResult("10分チャレンジ終了"); if(mode==="weeklyRetry") showSetResult("解き直し終了（チャレンジの成績は変わりません）"); }
  });
  function finishFreePractice(mode) {
    const rows = setResults.slice();
    const questions = activeQuestions.slice();
    const pool = data.questions.filter(q => q.published && data.materials.some(m => m.id === q.materialId && m.published));
    const pairs = window.MathPracticeRetry.plan(rows, questions, pool);
    const n = rows.length, correct = rows.filter(r => r.correct).length;
    const count = pairs.reduce((sum, pair) => sum + 1 + Number(Boolean(pair.similar)), 0);
    const missing = pairs.filter(pair => !pair.similar).length;
    const current = session;
    show("student-view");
    renderStudent();
    const dialog = document.createElement("dialog");
    dialog.className = "editor-dialog free-result";
    dialog.innerHTML = '<header class="free-result-head"><span>演習完了</span><h2>' + (mode === "freeRetry" ? "再挑戦の結果" : "フリー演習の結果") + '</h2><p>' + (n && n === correct ? "全問正解！" : "おつかれさま！") + '</p></header>'
      + '<div class="free-result-metrics"><div><small>回答数</small><strong>' + n + '</strong></div><div><small>正解</small><strong>' + correct + '</strong></div><div><small>正答率</small><strong>' + (n ? Math.round(correct / n * 100) + '%' : '—') + '</strong></div></div>'
      + (pairs.length ? '<section class="free-result-review"><h3>間違えた問題を確認</h3><p>模範解答を確認してから、同じ問題とその類題に再挑戦できます。</p>' + pairs.map(({question:q}, i) =>
        '<details><summary>誤答 ' + (i + 1) + '　模範解答を見る</summary><div class="retry-question">' + richHTML(q,q.text) + figureHTML(q)
        + '</div><div class="retry-solution"><b>正解： </b>' + richHTML(q,q.choices[Number(q.answer)]) + window.MathPracticeMath.explanation(q.explanation || "解説はまだ登録されていません。", q.mathFormat) + '</div></details>').join('') + '</section>' : '')
      + (missing ? '<p class="auth-note">' + missing + '問は同じ系統の公開類題がないため、同じ問題だけに再挑戦します。</p>' : '')
      + '<p class="auth-note" role="status" data-retry-status></p><div class="free-result-actions"><button type="button" class="secondary-button" data-home>学習ホームへ</button>'
      + (count ? '<button type="button" class="primary-button" data-retry>再挑戦する（' + count + '問） →</button>' : '') + '</div>';
    const stamp=window.MathPracticeGrade?.stamp(correct,n);if(stamp)dialog.querySelector(".free-result-head").after(stamp);
    document.body.append(dialog);
    dialog.querySelector("[data-home]").onclick = () => dialog.close();
    dialog.addEventListener("close", () => dialog.remove(), {once:true});
    const retry = dialog.querySelector("[data-retry]");
    if (retry) retry.onclick = async () => {
      retry.disabled = true;
      const close = dialog.querySelector("[data-home]");
      close.disabled = true;
      dialog.querySelector("[data-retry-status]").textContent = "再挑戦の問題を準備中…";
      // Reuse the authorized catalog loader, not a new read per question.
      const targets = pairs.flatMap(pair => [pair.question, ...(pair.similar ? [pair.similar] : [])]);
      if (current === session && dialog.open && await startReview(targets, "freeRetry")) {
        if (dialog.open) dialog.close();
      } else if (dialog.open) {
        retry.disabled = false; close.disabled = false;
        dialog.querySelector("[data-retry-status]").textContent = "問題を取得できません。通信を確認して再試行してください。";
      }
    };
    dialog.addEventListener("cancel", event => { if (retry?.disabled) event.preventDefault(); });
    dialog.showModal();
  }
  function showSetResult(title,onComplete) {
    const rows = setResults.slice(), n = rows.length, c = rows.filter(r => r.correct).length;
    const units = new Map();
    for (const r of rows) { const u = units.get(r.unit) || {n:0,c:0}; u.n++; if (r.correct) u.c++; units.set(r.unit, u); }
    const dialog = document.createElement("dialog");
    dialog.className = "editor-dialog set-result";
    dialog.innerHTML = '<h2>' + escapeHTML(title) + '</h2><p class="set-result-score">' + c + ' / ' + n + ' 問正解'
      + (n ? '（' + Math.round(c / n * 100) + '%）' : '') + '</p>'
      + [...units].map(([u, x]) => '<p>' + escapeHTML(u) + '：' + x.c + ' / ' + x.n + '</p>').join("")
      + '<p class="auth-note">' + (n ? (["weekly","challenge10"].includes(reviewMode) ? "回答は学習記録に保存されます。" :
        '回答は学習記録に保存されます。間違えた問題は「今日の解き直し」で復習でき、次回の5分チャレンジでも優先して出題されます。') : '回答した問題はありません。') + '</p>'
      + '<button type="button" class="primary-button">閉じる</button>';
    const stamp=window.MathPracticeGrade?.stamp(c,n);if(stamp)dialog.querySelector(".set-result-score").after(stamp);
    document.body.append(dialog);
    dialog.querySelector("button").onclick = () => dialog.close();
    dialog.addEventListener("close", () => dialog.remove());
    if(onComplete){
      const note=document.createElement("p"),retry=document.createElement("button");retry.className="secondary-button";retry.textContent="達成状況を再送";retry.hidden=true;dialog.append(note,retry);
      const save=async()=>{retry.disabled=true;note.textContent="達成状況を保存中…";try{await onComplete(c,n);note.textContent="達成状況を保存しました。";retry.hidden=true;}catch{note.textContent="達成状況を保存できません。閉じる前に再送してください。";retry.hidden=false;}finally{retry.disabled=false;}};
      retry.onclick=save;dialog.showModal();save();return;
    }
    dialog.showModal();
  }
  document.querySelectorAll("[data-tab]").forEach(button => button.addEventListener("click", () => {
    document.querySelectorAll("[data-tab]").forEach(b => b.classList.toggle("active", b === button));
    document.querySelectorAll(".teacher-tab").forEach(tab => tab.classList.add("hidden"));
    $("teacher-" + button.dataset.tab + "-tab").classList.remove("hidden");
    if (button.dataset.tab === "materials") loadTeacherDelivery(scope.teacher);
  }));
  $("add-material").addEventListener("click", () => $("material-dialog").showModal());
  $("add-question").addEventListener("click", () => { renderTeacher(); if (!data.materials.length) return alert("先に教材を追加してください。"); $("question-dialog").showModal(); });
  document.querySelectorAll("[data-close]").forEach(button => button.addEventListener("click", () => $(button.dataset.close).close()));
  $("material-form").addEventListener("submit", async e => {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    const item = { id: "mat-" + Date.now(), title: f.get("title").trim(), unit: f.get("unit").trim(), published: f.get("published") === "on" }; try { await writeCloud("mathPracticeMaterials",item.id,item); data.materials.push(item); } catch(err){alert("保存できませんでした");return;}
    save(); $("material-form").reset(); $("material-dialog").close(); renderTeacher();
  });
  $("question-form").addEventListener("submit", async e => {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    const item = { id: "q-" + Date.now(), materialId: f.get("materialId"), text: f.get("text").trim(), choices: [0,1,2,3].map(i => f.get("choice" + i).trim()), answer: Number(f.get("answer")), explanation: f.get("explanation").trim(), published: f.get("published") === "on", subject:"数学A", chapter:"場合の数と確率", section:["集合の要素の個数","場合の数","順列","組合せ"].includes(f.get("subunit"))?"場合の数":"確率", subunit:f.get("subunit"), problemNumber:f.get("problemNumber").trim(), kind:f.get("kind") }; try { await writeCloud("mathPracticeQuestions",item.id,item); data.questions.push(item); } catch(err){alert("保存できませんでした");return;}
    teacherInventory.clear();
    save(); $("question-form").reset(); $("question-dialog").close(); renderTeacher();
  });
  $("teacher-materials").addEventListener("change", async e => {
    const id = e.target.dataset.publishMaterial; if (!id) return;
    const material = data.materials.find(m => m.id === id); if (material) {try {await writeCloud("mathPracticeMaterials",id,{published:e.target.checked}); material.published=e.target.checked;} catch(err){alert("保存できませんでした");}}
    save(); renderTeacher();
  });
  $("teacher-questions").addEventListener("change", async e => {
    const id = e.target.dataset.publishQuestion; if (!id) return;
    const question = data.questions.find(q => q.id === id); if (question) {try {await writeCloud("mathPracticeQuestions",id,{published:e.target.checked}); question.published=e.target.checked;} catch(err){alert("保存できませんでした");}}
    teacherInventory.clear();
    save(); renderTeacher();
  });
  function firestoreSafe(value){
    if(Array.isArray(value))return value.map(v=>Array.isArray(v)?{arrayValues:firestoreSafe(v)}:firestoreSafe(v));
    if(value!==null&&typeof value==="object")return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,firestoreSafe(v)]));
    return value;
  }
  const bulkBar=document.createElement("div");
  bulkBar.style.cssText="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0";
  const bulkMaterial=document.createElement("select");bulkMaterial.setAttribute("aria-label","一括操作する教材");
  const bulkOn=document.createElement("button"),bulkOff=document.createElement("button");
  for(const b of [bulkOn,bulkOff]){b.type="button";b.className="secondary-button";}
  bulkOn.textContent="一括公開";bulkOff.textContent="一括非公開";
  bulkBar.append(bulkMaterial,bulkOn,bulkOff);
  $("teacher-questions").before(bulkBar);
  function refreshBulkMaterials(){
    const previous=bulkMaterial.value;bulkMaterial.replaceChildren(new Option("教材を選択",""));
    for(const m of data.materials)bulkMaterial.add(new Option(materialLabel(m),m.id));
    if(data.materials.some(m=>m.id===previous))bulkMaterial.value=previous;
    else if(data.materials.length===1)bulkMaterial.value=data.materials[0].id;
  }
  async function bulkPublish(value){
    if(!["teacher","admin"].includes(cloudRole)||!cloudReady)return;
    const m=data.materials.find(m=>m.id===bulkMaterial.value);
    if(!m){alert("教材を選択してください");return;}
    // Restrict this shortcut to the existing Math A material; Math II release is separate.
    if(value&&!["数学A","数学Ａ"].includes(m.subject||m.unit)){alert("この教材は単元別の公開管理を使用してください");return;}
    const qs=data.questions.filter(q=>q.materialId===m.id&&!!q.published!==value);
    if(!confirm(m.title+"： "+qs.length+"問を"+(value?"公開":"非公開")+"にしますか？"))return;
    let done=0;bulkOn.disabled=bulkOff.disabled=bulkMaterial.disabled=true;
    try{
      const db=cloud();
      for(let i=0;i<qs.length;i+=100){const chunk=qs.slice(i,i+100),batch=db.batch();for(const q of chunk)batch.update(db.collection("mathPracticeQuestions").doc(q.id),{published:value});await batch.commit();done+=chunk.length;}
      await writeCloud("mathPracticeMaterials",m.id,{published:value});
      alert("完了："+done+"問");
    }catch(e){alert("中断："+done+"問更新済み／"+e.message);}
    finally{await loadStaffQuestions();bulkOn.disabled=bulkOff.disabled=bulkMaterial.disabled=false;}
  }
  bulkOn.onclick=()=>bulkPublish(true);bulkOff.onclick=()=>bulkPublish(false);
  const importButton=document.createElement("button");
  importButton.className="secondary-button"; importButton.textContent="問題データ一括登録（JSON）";
  $("add-question").after(importButton);
  const picker=document.createElement("input"); picker.type="file"; picker.accept=".json,application/json"; picker.hidden=true; importButton.after(picker);
  importButton.onclick=()=>picker.click();
  picker.onchange=async()=>{
    if(!["teacher","admin"].includes(cloudRole)||!cloudReady||!picker.files.length)return;
    importButton.disabled=true; let saved=0;
    try{
      const payload=JSON.parse(await picker.files[0].text());
      if (!staffInventoryLoaded) await loadStaffQuestions();
      const checked=window.MathPracticeImport.checkImport(payload,{questions:data.questions,materials:data.materials});
      const rows=checked.rows.map(q=>q.materialId==="qs035-probability"?{...q,subunit:reviewedUnit(q,q.subunit)}:q);
      const db=cloud(), register=window.MathPracticeImport.registerPrivateChunk;
      const materials=payload.schemaVersion===1
        ? [{id:"qs035-probability",title:"場合の数と確率（QS）",unit:"数学A"}] : checked.materials;
      if(!confirm(rows.length+"問を非公開で登録します。既存IDは上書きせずスキップします。\n"+materials.map(m=>"・"+materialLabel(m)).join("\n")+"\n続行しますか？"))return;
      for(let i=0;i<materials.length;i+=50) await register(db,"mathPracticeMaterials",materials.slice(i,i+50),({id,...fields})=>fields);
      for(let i=0;i<rows.length;i+=50){
        saved+=await register(db,"mathPracticeQuestions",rows.slice(i,i+50),firestoreSafe);
        importButton.textContent="登録中 "+Math.min(i+50,rows.length)+"/"+rows.length;
      }
      await loadStaffQuestions(); alert("登録完了: "+saved+"問／既存スキップ: "+(rows.length-saved)+"問");
    }catch(e){alert("登録中断: "+e.message+"（今回登録済み "+saved+"問）");await loadStaffQuestions();}
    finally{picker.value="";importButton.disabled=false;importButton.textContent="問題データ一括登録（JSON）";}
  };
  // Subjects, chapters and every order below them come from the static master (curriculum.js), never from IDs or names.
  const courses=window.MathPracticeCurriculum, curriculum=Object.fromEntries(courses.subjects.map(s=>[s,courses.chapters(s)]));
  // One spelling per subject (数学2 / 数学II / 数学Ⅱ / 数学２ → 数学Ⅱ), the same rule as the catalog reader.
  const normalizeSubject=s=>window.MathPracticeQuestionCatalog.normalizeSubject(s);
  // Catalog pages hold no question bodies and are cached on the device by content hash, so they are
  // prefetched once the student view is shown; the student does not need an extra 「単元目録を取得」 step.
  let prefetching = null;
  function prefetchCatalogs() {
    if (prefetching || cloudRole !== "student" || !bank?.hierarchical) return;
    const missing = missingCatalog(data.materials.filter(m => m.published));
    if (!missing.length) return;
    const reader = bank;
    prefetching = prepareCatalog(null, missing).then(ok => {
      // Never redraw the free-practice panel while the student is choosing units: that would reset the choice.
      const panel = $("student-free-settings"), choosing = panel && !panel.hidden;
      if (!ok || reader !== bank || $("student-view").classList.contains("hidden")) return;
      if (choosing) panel.dispatchEvent(new Event("catalog-ready"));
      else renderStudent();
    }).finally(() => { prefetching = null; maintainLearning(); });
  }
  async function prepareCatalog(target, materials) {
    const current = session, reader = bank;
    const button = target || {disabled: false, isConnected: true};
    button.disabled = true;
    if (target) setCloudStatus("教材目録を読み込み中…");
    try {
      const rows = await Promise.all(materials.map(async m=>{
        try {
          return await reader.load(normalizeSubject(m.subject||m.unit),m.id);
        } catch (error) {
          if (error.code === "missing-catalog-scope") return [];
          throw error;
        }
      }));
      if (current !== session || reader !== bank || !button.isConnected || $("student-view").classList.contains("hidden")) return false;
      const byId = new Map(data.questions.map(q=>[q.id,q]));
      for (const material of materials) appliedCatalogs.add(material.id);
      for (const q of rows.flat()) byId.set(q.id,{...q,subunit:reviewedUnit(q,q.subunit)});
      data.questions = [...byId.values()];
      if (target) setCloudStatus("教材目録を読み込みました");
      return true;
    } catch {
      if (target && current === session && reader === bank) setCloudStatus("教材目録を取得できませんでした。同じ操作で再試行できます。");
      return false;
    } finally {
      button.disabled = false;
    }
  }
  function missingCatalog(materials) {
    return bank?.hierarchical ? materials.filter(m=>!appliedCatalogs.has(m.id)) : [];
  }
  const appliedCatalogs = new Set();
  const scope={teacher:"数学A",student:"数学A"};
  // Catalog rows carry delivery metadata only. Keep them out of the editable Firestore inventory.
  const teacherDelivery = new Map();
  // Chapter-specific registration inventory, opt-in to avoid reading all private question bodies on login.
  // Only compact metadata is kept in memory. Never use these rows as input to publication or editing.
  const teacherInventory = new Map(), staffInventoryApi = window.MathPracticeStaffInventory;
  const chapterKey = (subject,chapter) => JSON.stringify([subject,chapter]);
  function materialsForChapter(subject,chapter) {
    return data.materials.filter(m=>normalizeSubject(m.subject||m.unit)===subject&&chapterOf(m)===chapter);
  }
  async function loadTeacherInventory(subject,chapter) {
    if (!cloudReady || !["teacher","admin"].includes(cloudRole)) return;
    const key=chapterKey(subject,chapter), previous=teacherInventory.get(key);
    if (previous?.state==="loading") return;
    const current=session, materialIds=materialsForChapter(subject,chapter).map(m=>m.id);
    const entry={state:"loading",rows:[]};
    teacherInventory.set(key,entry);
    const isCurrent=()=>current===session&&teacherInventory.get(key)===entry&&cloudReady;
    hierarchy("teacher");
    try {
      const result=await staffInventoryApi.load(materialIds,async (id,limit)=>{
        const snap=await netRetry(()=>cloud().collection("mathPracticeQuestions").where("materialId","==",id)
          .limit(limit).get({source:"server"}));
        return snap.docs.map(d=>{const q={...d.data(),id:d.id};return {...q,subunit:reviewedUnit(q,q.subunit)};});
      },isCurrent);
      if(isCurrent())Object.assign(entry,result);
    } catch {
      if(isCurrent())entry.state="error";
    } finally {
      if(isCurrent()&&scope.teacher===subject)hierarchy("teacher");
    }
  }

  async function loadTeacherDelivery(subject) {
    const reader = bank;
    if (!reader || !["teacher","admin"].includes(cloudRole) ||
        ["loading","ready"].includes(teacherDelivery.get(subject)?.state)) return;
    const entry = {state:"loading", rows:[]};
    teacherDelivery.set(subject,entry);
    hierarchy("teacher");
    try {
      const flat = await reader.open();
      const materials = data.materials.filter(m=>normalizeSubject(m.subject||m.unit)===subject);
      const rows = reader.hierarchical ? (await Promise.all(materials.map(async m=>{
        try { return await reader.load(subject,m.id); }
        catch(error) { if(error.code==="missing-catalog-scope") return []; throw error; }
      }))).flat() : flat;
      const matched = new Map(materials.map(m=>[m.id,m]));
      entry.rows = rows.filter(q=>matched.has(q.materialId)).map(q=>({...q,subunit:reviewedUnit(q,q.subunit)}));
      entry.state = "ready";
    } catch {
      entry.state = "error";
    }
    if (reader===bank && teacherDelivery.get(subject)===entry && scope.teacher===subject) hierarchy("teacher");
  }
  const chapterOf=m=>m.chapter||m.title.replace(/（QS）$/,"");
  // Every chapter of the master, then chapters that only materials have.
  const chaptersOf=(subject,mats)=>[...new Set([...curriculum[subject],...mats.map(chapterOf)])];
  function counts(qs){const practice=qs.filter(q=>q.kind==="演習").length;return qs.length+"問 · 原題 "+qs.filter(q=>q.kind==="原題").length+" · 類題 "+qs.filter(q=>q.kind==="類題").length+(practice?" · 演習 "+practice:"")+" · 公開 "+qs.filter(q=>q.published).length;}
  function hierarchy(role){
    const teacher=role==="teacher", subject=scope[role], target=$(teacher?"teacher-materials":"student-materials");
    const mats=data.materials.filter(m=>(teacher||m.published)&&normalizeSubject(m.subject||m.unit)===subject);
    const chapters=chaptersOf(subject,mats);
    const needsCatalog = m => !teacher && bank?.hierarchical && missingCatalog([m]).length > 0;
    const delivery=teacher ? teacherDelivery.get(subject) : null;
    const openChapters=new Set([...target.querySelectorAll("details[data-material-chapter][open]")].map(el=>el.dataset.materialChapter));
    const openBranches=new Set([...target.querySelectorAll("details[data-branch][open]")].map(el=>el.dataset.branch));
    const deliveryFor=ms=>{
      const materials=new Map(ms.map(m=>[m.id,m]));
      return (delivery?.rows||[]).filter(q=>q.published===true&&materials.get(q.materialId)?.published===true);
    };
    const deliveryLabel=ms=>!ms.length||delivery?.state==="ready" ? "配信 "+deliveryFor(ms).length.toLocaleString("ja-JP")+"問"
      : delivery?.state==="error"?"配信数 取得失敗":"配信数 未取得";
    const buttons=Object.keys(curriculum).map(k=>'<button type="button" data-subject="'+k+'" style="padding:18px 8px;border:1px solid #c9d6e8;border-radius:12px;font:inherit;font-weight:700;background:'+(k===subject?'#2358ac;color:white':'white;color:#2358ac')+'">'+k+'</button>').join("");
    const summary=(name,qs,label=counts(qs))=>'<summary style="cursor:pointer;padding:12px;font-weight:700">'+escapeHTML(name)+' <small style="font-weight:400;color:#65758b">'+escapeHTML(label)+'</small></summary>';
    // 節 → 小単元 → 出題形式 → 問題番号. Branches that were open stay open when the numbers are refreshed.
    const branch=(path,name,rows,label,body)=>{const id=JSON.stringify(path);return '<details data-branch="'+escapeHTML(id)+'"'+(openBranches.has(id)?' open':'')+' style="margin-left:16px">'+summary(name,rows,label(rows))+body+'</details>';};
    const numberRows=(rows,label)=>{const by=new Map();for(const q of rows){const n=q.problemNumber||q.id;if(by.has(n))by.get(n).push(q);else by.set(n,[q]);}return [...by].map(([n,own])=>'<div style="padding:8px 16px">問題 '+escapeHTML(n)+' · '+escapeHTML(label(own))+'</div>').join("");};
    const deliveryStatus=!teacher || delivery?.state==="ready" ? "" : delivery?.state==="error"
      ? '<p role="status">配信目録を取得できません。科目を選び直すと再試行できます。</p>'
      : '<p role="status">配信目録を確認中です。</p>';
    target.style.display="block";
    target.innerHTML='<div class="lesson-subjects">'+buttons+'</div><h3>'+subject+' — 単元一覧</h3>'+deliveryStatus+
      (teacher?'<p>登録数は章を開いて取得できます。公開設定（問題の公開フラグ）と生徒への配信数は別の集計です。</p>':'')+chapters.map(ch=>{
      const ms=mats.filter(m=>chapterOf(m)===ch), key=chapterKey(subject,ch);
      const entry=teacher?(ms.length?teacherInventory.get(key):{state:"ready",rows:[]}):null;
      const registered=teacher&&entry?.state==="ready";
      const qs=teacher?(registered?entry.rows:deliveryFor(ms)):data.questions.filter(q=>ms.some(m=>m.id===q.materialId)&&q.published);
      const detailLabel=rows=>teacher?(registered?staffInventoryApi.label({state:"ready",rows}):delivery?.state==="ready"?"配信目録 "+counts(rows):"配信数 未取得"):counts(rows);
      const chapterLabel=teacher?staffInventoryApi.label(entry)+" · "+deliveryLabel(ms):counts(qs);
      const inventoryButton=teacher&&ms.length?'<button class="secondary-button" type="button" data-load-inventory="'+escapeHTML(ch)+'"'+
        (entry?.state==="loading"?' disabled':'')+'>'+ (entry?.state==="ready"?'登録数を更新':entry?.state==="loading"?'登録数を確認中…':'登録数を取得')+'</button><p role="status">'+escapeHTML(staffInventoryApi.label(entry))+'</p>':'';

      const materialRows=ms.slice().sort((a,b)=>Object.keys(levelLabels).indexOf(materialLevel(a))-Object.keys(levelLabels).indexOf(materialLevel(b))).map(m=>'<div class="admin-row"><div>'+escapeHTML(materialLabel(m))+'</div>'+(teacher?'<label><input type="checkbox" data-publish-material="'+escapeHTML(m.id)+'" '+(m.published?'checked':'')+'> 公開</label>':'<button class="primary-button" data-start="'+escapeHTML(m.id)+'" '+(publishedQuestions(m.id).length||needsCatalog(m)?'':'disabled')+'>'+ (needsCatalog(m)?'教材の単元を読み込む':'演習を始める')+'</button>')+'</div>').join("");
      return '<details class="panel" data-material-chapter="'+escapeHTML(key)+'"'+(openChapters.has(key)?' open':'')+' style="margin:10px 0">'+summary(ch,qs,chapterLabel)+inventoryButton+materialRows+(!ms.length?'<p style="padding:12px">教材未登録</p>':'')+courses.tree(qs).map(sec=>branch([key,sec.name],sec.name,sec.children.flatMap(u=>u.children.flatMap(x=>x.rows)),detailLabel,
        sec.children.map(u=>branch([key,sec.name,u.name],u.name,u.children.flatMap(x=>x.rows),detailLabel,
          u.children.map(x=>branch([key,sec.name,u.name,x.name],x.name,x.rows,detailLabel,numberRows(x.rows,detailLabel))).join(""))).join(""))).join("")+'</details>';
    }).join("");
  }
  const oldTeacher=renderTeacher, oldStudent=renderStudent;
  renderTeacher=function(){oldTeacher();hierarchy("teacher");};
  renderStudent=function(){oldStudent();hierarchy("student");};
  for(const role of ["teacher","student"]){
    $(role==="teacher"?"teacher-materials":"student-materials").addEventListener("click",e=>{
      const load=e.target.closest("[data-load-inventory]");if(role==="teacher"&&load){loadTeacherInventory(scope.teacher,load.dataset.loadInventory);return;}
      const b=e.target.closest("[data-subject]");if(!b)return;scope[role]=b.dataset.subject;hierarchy(role);if(role==="teacher")loadTeacherDelivery(scope.teacher);
    });
  }
  const unitField=$("material-form").querySelector('[name="unit"]');
  if(unitField){const select=document.createElement("select");select.name="unit";select.required=true;select.className=unitField.className;for(const name of Object.keys(curriculum)){select.add(new Option(name,name));}unitField.replaceWith(select);$("add-material").addEventListener("click",()=>{select.value=scope.teacher;});}
  const bulk=document.createElement("div");bulk.className="panel";bulk.style.padding="16px";$("teacher-materials").before(bulk);
  const free=document.createElement("div");
  free.className="panel"; free.style.padding="16px"; free.id="student-free-settings"; free.hidden=true;
  $("student-materials").before(free);
  let rangeMode="normal",examCompletion=null;
  for(const [label,mode] of [["フリー演習","normal"]]) {
    const card=[...$("student-view").querySelectorAll(".student-mode")].find(x=>x.querySelector("h3")?.textContent===label);
    if(!card) continue;
    const button=card.querySelector("button");
    if(mode==="challenge10") {
      card.querySelector(".material-tag").textContent="最大10分";
      button.disabled=false;
      button.textContent="範囲を選ぶ";
    }
    button.onclick=()=>{
      const close=!free.hidden && rangeMode===mode;
      rangeMode=mode;
      free.hidden=close;
      if(!close) {setupRange(free,false); free.scrollIntoView({block:"start",behavior:"smooth"});}
    };
  }
  const opts=values=>values.map(v=>'<option value="'+escapeHTML(v)+'">'+escapeHTML(v)+'</option>').join("");
  function setupRange(root,teacher){
    root.innerHTML='<h3>'+(teacher?'単元の一括公開管理':rangeMode==='challenge10'?'10分チャレンジの設定':'フリー演習の設定')+'</h3><label>科目 <select data-f="subject">'+opts(Object.keys(curriculum))+'</select></label> <label>章 <select data-f="chapter"></select></label> <label>教材レベル <select data-f="level"><option value="beginner">初級編</option><option value="standard" selected>標準編</option><option value="advanced">上級編</option></select></label><div data-f="units" class="range-tree"></div>'+(teacher?'<button type="button" data-f="publish" class="primary-button">選択範囲を公開</button> <button type="button" data-f="unpublish" class="secondary-button">非公開にする</button>':'<div style="display:flex;flex-wrap:wrap;gap:12px;margin:12px 0"><label>出題数 <select data-f="count">'+opts(["5","10","20","30","50","100","全問"])+'</select></label></div><div class="range-answer"><label data-f="focus-box" hidden>出題の重点 <select data-f="focus"><option value="first">重要な問題（CORE）を優先</option><option value="">指定しない</option><option value="CORE">CORE だけ</option><option value="STANDARD">STANDARD だけ</option><option value="RESERVE">RESERVE だけ</option></select></label><label data-f="form-box" hidden>回答方式 <select data-f="form"><option value="choice">4択</option><option value="sheet">共通テスト型（数を入力）</option></select></label></div><button type="button" data-f="start" class="primary-button">演習開始</button>')+' <span data-f="status" aria-live="polite"></span>';
    const f=k=>root.querySelector('[data-f="'+k+'"]');
    // Students may choose across all chapters of a subject. Bulk publication stays one chapter at a time.
    const ALL="*", whole=()=>f("chapter").value===ALL;
    const mats=()=>data.materials.filter(m=>(teacher||m.published)&&normalizeSubject(m.subject||m.unit)===f("subject").value&&(whole()||chapterOf(m)===f("chapter").value)&&materialLevel(m)===f("level").value);
    // The chosen materials are resolved once, not once per question (30,000 questions froze the screen for seconds).
    const base=()=>{const ids=new Set(mats().map(m=>m.id));return data.questions.filter(q=>ids.has(q.materialId)&&(teacher||q.published));};
    // One checkbox per 出題形式 holds the choice; 小単元・節・章 boxes above it are derived from those.
    const forms=()=>[...f("units").querySelectorAll('input[data-level="form"]')];
    const key=(q,chapter)=>{const n=courses.classify(q);return JSON.stringify([chapter,n.section,n.unit,n.form]);};
    const chapterById=()=>new Map(mats().map(m=>[m.id,chapterOf(m)]));
    const usable=qs=>teacher?qs:qs.filter(q=>["類題","variant","演習"].includes(q.kind));
    function selected(){const keys=new Set(forms().filter(x=>x.checked).map(x=>x.value));const at=chapterById();return base().filter(q=>keys.has(key(q,at.get(q.materialId))));}
    const candidates=()=>usable(selected());
    // 3分類（question-select.js）を読み込めた時だけ、重点の選択を出す。問題は減らさず、順番と絞り込みに使う。
    let sorted=false;
    const classes=["CORE","STANDARD","RESERVE"], trait=q=>answerSheet.traitOf(data.questions,q).select;
    const focus=()=>sorted&&selectOn()?f("focus").value:"";
    const size=x=>classes.includes(focus())?Number(x.dataset.traits?.split(",")[classes.indexOf(focus())]||0):Number(x.dataset.count);
    function status(){
      const needs = !teacher && missingCatalog(mats()).length;
      paint();
      f("status").textContent=needs ? "科目・章を選んで単元目録を取得してください" : "対象 "+forms().reduce((n,x)=>n+(x.checked?size(x):0),0)+"問";
      if (!teacher) { const label = needs ? "単元目録を取得" : "演習開始"; if (f("start").textContent !== label) f("start").dataset.relabelled = String(Date.now()); f("start").textContent = label; }
    }
    // keep: an earlier choice. 初級・標準・上級 share the units but not every 出題形式, so a form that was not listed before follows its 小単元.
    function units(keep){
      const rows=base(), at=chapterById(), byChapter=new Map(), unitKey=k=>JSON.stringify(JSON.parse(k).slice(0,3));
      for(const q of rows){const c=at.get(q.materialId),own=byChapter.get(c);if(own)own.push(q);else byChapter.set(c,[q]);}
      const shown=[...f("chapter").options].filter(o=>byChapter.has(o.value)).map(o=>({name:o.value,sections:courses.tree(byChapter.get(o.value))}));
      const chosen=new Set(keep?.on||[]), refused=new Set(keep?.off||[]), wanted=new Set([...chosen].map(unitKey));
      // One chapter starts with everything chosen, a whole subject with nothing.
      const fresh=!chosen.size&&!refused.size;
      const on=k=>fresh?!whole():!refused.size||chosen.has(k)||!refused.has(k)&&wanted.has(unitKey(k));
      const box=(level,name,attrs,kids,what,path)=>'<li><div class="range-row"><label><input type="checkbox" data-level="'+level+'"'+attrs+'><span><strong>'+escapeHTML(name)+'</strong><small></small></span></label>'+
        (kids?'<button type="button" class="range-toggle" aria-expanded="false" data-path="'+escapeHTML(JSON.stringify(path))+'" aria-label="'+escapeHTML(name)+'の'+what+'を表示"></button>':'')+'</div>'+(kids?'<ul hidden>'+kids+'</ul>':'')+'</li>';
      const form=(...path)=>x=>{const k=JSON.stringify([...path,x.name]),open=usable(x.rows),by=sorted?open.reduce((n,q)=>{const i=classes.indexOf(trait(q));if(i>=0)n[i]++;return n;},[0,0,0]):null;return box("form",x.name,' value="'+escapeHTML(k)+'" data-count="'+open.length+'"'+(by?' data-traits="'+by+'"':"")+(on(k)?' checked':''),"");};
      const sections=c=>c.sections.map(sec=>box("section",sec.name,"",sec.children.map(u=>box("unit",u.name,' data-unit="'+escapeHTML(u.name)+'"',u.children.map(form(c.name,sec.name,u.name)).join(""),"出題形式",[c.name,sec.name,u.name])).join(""),"小単元",[c.name,sec.name])).join("");
      f("units").innerHTML=!shown.length?"登録済みの対象問題がありません":'<ul>'+(whole()?box("subject","科目全体（"+f("subject").value+"）","",""):box("chapter","章全体（"+f("chapter").value+"）","",""))+'</ul><ul class="range-sections">'+
        (whole()?shown.map(c=>box("chapter",c.name,"",sections(c),"節",[c.name])).join(""):sections(shown[0]))+'</ul>';
      f("units").dataset.total=rows.length;
      const opened=new Set(mem.open||[]), toggles=[...f("units").querySelectorAll(".range-toggle")];
      toggles.forEach(b=>{if(opened.has(b.dataset.path)||!whole()&&shown[0].sections.length===1&&b.closest(".range-sections")===b.closest("ul"))fold(b,true);});
      status();
    }
    function fold(b,open){b.setAttribute("aria-expanded",String(open));b.parentElement.nextElementSibling.hidden=!open;}
    // The forms a box stands for: itself, everything below it, or (科目全体・章全体, the first row) all of them.
    const under=x=>x===f("units").querySelector("input")?forms():x.dataset.level==="form"?[x]:[...x.closest("li").querySelectorAll('input[data-level="form"]')];
    function paint(){
      for(const x of f("units").querySelectorAll("input")){
        const own=under(x), picked=own.filter(b=>b.checked), sum=list=>list.reduce((n,b)=>n+size(b),0);
        x.checked=picked.length===own.length;x.indeterminate=picked.length>0&&!x.checked;
        x.closest("label").querySelector("small").textContent=(x.indeterminate?"一部選択 ":"選択 ")+sum(picked).toLocaleString("ja-JP")+" / "+sum(own).toLocaleString("ja-JP")+"問";
      }
    }
    function chapters(){const names=chaptersOf(f("subject").value,data.materials.filter(m=>normalizeSubject(m.subject||m.unit)===f("subject").value));f("chapter").innerHTML=(teacher?"":'<option value="'+ALL+'">すべての章</option>')+opts(names);f("chapter").value=names[0];units();}
    // Keep the subject, chapter and unit selection across re-renders (e.g. the reload after a bulk publish).
    const mem=(setupRange.memory||(setupRange.memory={}))[teacher?"teacher":"student"]||(setupRange.memory[teacher?"teacher":"student"]={});
    const has=(sel,v)=>[...sel.options].some(o=>o.value===v);
    function remember(){
      if(!teacher)mem.focus=f("focus").value;mem.subject=f("subject").value;mem.chapter=f("chapter").value;mem.level=f("level").value;
      const all=forms();if(!all.length)return;
      mem.on=all.filter(x=>x.checked).map(x=>x.value);mem.off=all.filter(x=>!x.checked).map(x=>x.value);
      mem.open=[...f("units").querySelectorAll('.range-toggle[aria-expanded="true"]')].map(b=>b.dataset.path);
    }
    if(mem.level&&has(f("level"),mem.level))f("level").value=mem.level;
    const preferred = data.materials.some(m=>m.published && normalizeSubject(m.subject||m.unit)==="数学Ⅱ" && chapterOf(m)==="式と証明") ? "数学Ⅱ" : "数学A";
    const kept={...mem};
    f("subject").value=mem.subject&&has(f("subject"),mem.subject)?mem.subject:teacher?"数学A":preferred;chapters();
    if(kept.chapter&&has(f("chapter"),kept.chapter))f("chapter").value=kept.chapter;
    if(kept.subject===f("subject").value&&kept.chapter===f("chapter").value)units(kept);
    remember();
    const reset=()=>{mem.on=mem.off=mem.open=[];};
    root.onchange=e=>{
      const x=e.target;
      if(!teacher&&x===f("form")){answerSheet.prefer(x.value);return;}
      if(!teacher&&x===f("focus"))status();
      else if(x===f("subject")){reset();chapters();}else if(x===f("chapter")){reset();units();}else if(x===f("level"))units(mem);
      else if(x.dataset.level){under(x).forEach(b=>{b.checked=x.checked;});status();}
      remember();
    };
    f("units").onclick=e=>{const b=e.target.closest(".range-toggle");if(!b)return;fold(b,b.getAttribute("aria-expanded")!=="true");remember();};
    // Background catalog load finished while the panel is open: list what arrived, keep any existing choice.
    if (root.refreshCatalogRange) root.removeEventListener("catalog-ready",root.refreshCatalogRange);
    root.refreshCatalogRange = ()=>{if(!forms().length||Number(f("units").dataset.total)!==base().length)units(mem);else status();remember();};
    root.addEventListener("catalog-ready",root.refreshCatalogRange);
    if(!teacher&&sheetOn()){f("form").value=answerSheet.preferred();f("form-box").hidden=false;}
    const focusBox=teacher?null:f("focus-box");
    if(focusBox&&selectOn())answerSheet.loadTraits().then(()=>{
      if(!root.contains(focusBox))return;
      sorted=true;if(mem.focus!==undefined)f("focus").value=mem.focus;focusBox.hidden=false;units(mem);remember();
    }).catch(()=>{});
    if(teacher){
      async function publish(value){if(!["teacher","admin"].includes(cloudRole)||!cloudReady)return;const qs=selected();if(!qs.length||!confirm(qs.length+"問を"+(value?"公開":"非公開")+"にしますか？"))return;let done=0;f("publish").disabled=f("unpublish").disabled=true;try{const db=cloud();for(let i=0;i<qs.length;i+=100){const batch=db.batch();for(const q of qs.slice(i,i+100))batch.update(db.collection("mathPracticeQuestions").doc(q.id),{published:value});await batch.commit();done+=qs.slice(i,i+100).length;f("status").textContent=done+"/"+qs.length;}for(const m of mats()){const ids=new Set(qs.map(q=>q.id));const any=data.questions.some(q=>q.materialId===m.id&&(ids.has(q.id)?value:q.published));await writeCloud("mathPracticeMaterials",m.id,{published:any});}alert("更新完了 "+done+"問");}catch(e){alert("中断: "+done+"問更新済み / "+e.message);}finally{await loadStaffQuestions();}}
      f("publish").onclick=()=>publish(true);f("unpublish").onclick=()=>publish(false);
    }else f("start").onclick=async()=>{if(!cloudReady||cloudRole!=="student")return;
      // A tap that lands just as 「単元目録を取得」 turns into 「演習開始」 must not start practice with every unit selected.
      if (Date.now() - Number(f("start").dataset.relabelled || 0) < 600) return;
      const missing = missingCatalog(mats());
      if (missing.length) {
        if (await prepareCatalog(f("start"),missing) && root.contains(f("start"))) {units(mem);remember();}
        return;
      }
      let qs=candidates();if(classes.includes(focus()))qs=qs.filter(q=>trait(q)===focus());if(!qs.length)return alert("対象問題がありません");for(let i=qs.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[qs[i],qs[j]]=[qs[j],qs[i]];}if(focus()==="first")qs=answerSheet.prioritize(qs,q=>answerSheet.traitOf(data.questions,q),new Set(data.history.filter(h=>h.uid===cloudUser?.uid&&h.correct).map(h=>h.questionId)));if(f("count").value!=="全問")qs=qs.slice(0,Number(f("count").value));const mode=rangeMode;
      if(mode==="challenge10") {
        stopDaily();
        if(await startReview(qs,mode)) {
          dailyDeadline=Date.now()+600000;
          clock.hidden=false;
          tickDaily();
          dailyTimer=setInterval(tickDaily,250);
        }
      } else startReview(qs,mode);
    };
  }
  const renderTeacher04=renderTeacher,renderStudent04=renderStudent;
  renderTeacher=function(){renderTeacher04();if(["teacher","admin"].includes(cloudRole))setupRange(bulk,true);};
  renderStudent=function(){renderStudent04();if(cloudRole==="student"&&!$("practice-view").classList.contains("hidden"))return;if(cloudRole==="student"){setupRange(free,false);prefetchCatalogs();}};
  const renderQuestion04=renderQuestion;renderQuestion=function(){activeMaterial=data.materials.find(m=>m.id===activeQuestions[activeIndex].materialId)||activeMaterial;renderQuestion04();};
  const reviewCards=[...document.querySelectorAll("#student-view .material-card")];
  const reviewCard=name=>reviewCards.find(c=>c.querySelector("h3")?.textContent===name);
  const reviewPanel=document.createElement("div");reviewPanel.className="panel";reviewPanel.style.padding="16px";bulk.after(reviewPanel);
  function reviewQueues(){
    const available=data.questions.filter(q=>q.published&&data.materials.some(m=>m.id===q.materialId&&m.published));
    const byId=new Map(available.map(q=>[q.id,q])),family=q=>q.materialId+"|"+(q.originalId||q.id);
    const groups=new Map();for(const q of available){const k=family(q);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(q);}
    const own=data.history.filter(h=>h.uid===cloudUser?.uid),first=new Map(),latest=new Map(),done=new Map();
    for(const h of own) if(byId.has(h.questionId)) latest.set(h.questionId,h);
    for(const [k,f] of LS.spaced(learning,own,byId)) {if(f.first)first.set(k,f.first);for(const [tag,ids] of Object.entries(f.done))done.set(tag,ids);}
    const spaced=[],tags=new Map(),used=new Set();let pending=0;
    for(const [k,date] of first){const pool=groups.get(k)||[],mat=data.materials.find(m=>m.id===pool[0]?.materialId);const days=Math.floor((Date.parse(today())-Date.parse(date))/86400000);for(const offset of [1,3,6]){if(days<offset)continue;const rk=k+"|"+date+"|"+offset,completed=done.get(rk)||new Set();const preferred=pool.filter(q=>q.kind==="類題"),target=Math.min(2,preferred.length||pool.length);if(completed.size>=target)continue;pending++;const candidates=(preferred.length?preferred:pool).filter(q=>!completed.has(q.id)&&!used.has(q.id));for(const q of candidates.slice(0,target-completed.size)){spaced.push(q);tags.set(q.id,rk);used.add(q.id);}break;}}
    const retry=[...latest.values()].filter(h=>h.date===today()&&!h.correct).map(h=>byId.get(h.questionId)).filter(Boolean);
    return {spaced,tags,retry,pending};
  }
  async function startReview(qs, mode, tags, adaptiveGuard) {
    if (!cloudReady || cloudRole !== "student" || !qs.length) return;
    if(adaptiveGuard && (!adaptiveGuard.stillCurrent() || !["normal","spaced"].includes(mode)))return;
    if(!adaptiveGuard){adaptiveDaily?.leave();adaptiveRun=false;}
    const current = session, version = ++practiceVersion;
    setCloudStatus("対象単元を読み込み中…");
    try {
      const [rows] = await Promise.all([bank.questions(qs.map(q => q.id)), prepareSheet(mode)]);
      if (current !== session || version !== practiceVersion) return;
      if(adaptiveGuard){
        if(!adaptiveGuard.stillCurrent() || rows.length!==qs.length ||
          rows.some((q,i)=>q.id!==qs[i].id||q.materialId!==qs[i].materialId||q.published!==true||
            !data.materials.some(m=>m.id===q.materialId&&m.published)))return;
        adaptiveGuard.onStarted();adaptiveRun=true;
      }
      reviewMode = mode;
      reviewTags = tags || new Map();
      activeQuestions = rows.map((q, i) => ({...q, subunit: qs[i].subunit}));
      activeIndex = 0;
      activeMaterial = data.materials.find(m => m.id === activeQuestions[0].materialId);
      renderQuestion();
      show("practice-view");
      setCloudStatus(preview ? PREVIEW_NOTE : "生徒としてログイン中");
      return true;
    } catch {
      if(adaptiveGuard){adaptiveDaily?.leave();adaptiveRun=false;}
      if (current === session && version === practiceVersion) setCloudStatus("単元を読み込めませんでした。再試行してください。");
    }
  }

  function renderReviews(){const q=reviewQueues();for(const [name,rows,mode] of [["間隔反復トレーニング",q.spaced,"spaced"],["今日の解き直し",q.retry,"retry"]]){const card=reviewCard(name);if(!card)continue;card.querySelector(".material-tag").textContent=rows.length?"未実施 "+rows.length+"問":"対象なし";const b=card.querySelector("button");b.disabled=!rows.length;b.textContent=rows.length?"取り組む":"対象なし";b.onclick=()=>startReview(rows,mode,mode==="spaced"?q.tags:null);}}
  const rt05=renderTeacher,rs05=renderStudent;renderTeacher=function(){rt05();};renderStudent=function(){rs05();if(cloudRole==="student")renderReviews();};
  let dailyDeadline=0,dailyTimer=null;
  const dailyPanel=document.createElement("div");dailyPanel.className="panel";dailyPanel.style.padding="16px";reviewPanel.after(dailyPanel);reviewPanel.remove();
  const clock=document.createElement("div");clock.style.cssText="font-weight:700;padding:12px;color:#2358ac";clock.hidden=true;$("practice-progress").after(clock);
  function dailySettings(){
    dailyPanel.innerHTML='<h3>授業前5分チャレンジ設定</h3><label>教材 <select data-d="material">'+data.materials.map(m=>'<option value="'+escapeHTML(m.id)+'">'+escapeHTML(materialLabel(m))+'</option>').join("")+'</select></label><div data-d="units" style="display:flex;flex-wrap:wrap;gap:12px;margin:12px 0"></div><label>問題数 <input data-d="count" type="number" min="1" max="30" value="5"></label> <label><input data-d="enabled" type="checkbox"> 配信する</label> <button data-d="save" class="primary-button">設定を保存</button><p>公開済み問題のみ出題。制限時間5分。</p><button type="button" data-d="manual" class="secondary-button">教員用・手入力の空欄プレビュー</button>';
    const f=k=>dailyPanel.querySelector('[data-d="'+k+'"]');
    f("manual").onclick=()=>{if (cloudReady && ["teacher","admin"].includes(cloudRole)) window.MathPracticeReviewPreview.open();};
    // Staff do not hold question data; the units come from the delivered catalog (IDs, unit names and the
    // publication flag only, no question bodies). Only questions delivered as published can be chosen.
    let syncing=0;
    async function sync(){const current=++syncing,m=data.materials.find(m=>m.id===f("material").value),cfg=m?.dailyChallenge||{};f("count").value=cfg.count||5;f("enabled").checked=!!cfg.enabled;f("save").disabled=true;if(!m){f("units").textContent="";return;}f("units").textContent="単元を読み込み中…";let rows=data.questions.filter(q=>q.materialId===m.id);if(!rows.length&&bank){try{rows=await bank.load(normalizeSubject(m.subject||m.unit),m.id);}catch(error){rows=[];if(error.code!=="missing-catalog-scope"&&current===syncing){f("units").textContent="単元を読み込めませんでした。通信状態を確認して教材を選び直してください。";return;}}}if(current!==syncing)return;const count=new Map();for(const q of courses.sorted(rows.filter(q=>q.published))){const u=reviewedUnit(q,q.subunit)||"未分類";count.set(u,(count.get(u)||0)+1);}const saved=(cfg.units||[]).filter(u=>!count.has(u));if(!count.size){f("units").textContent="この教材には配信済みの公開問題がまだありません（公開問題のみ出題されます）。";f("save").disabled=false;return;}f("units").innerHTML=[...count].map(([u,n])=>'<label><input type="checkbox" value="'+escapeHTML(u)+'" '+(!cfg.units||cfg.units.includes(u)?"checked":"")+'> '+escapeHTML(u)+'（'+n+'問）</label>').join("")+(saved.length?'<small>配信されていない単元（'+escapeHTML(saved.join("、"))+'）は保存時に外れます。</small>':"");f("save").disabled=false;}
    f("material").onchange=sync;sync();
    f("save").onclick=async()=>{if(!["teacher","admin"].includes(cloudRole)||!cloudReady)return;const m=data.materials.find(m=>m.id===f("material").value),units=[...f("units").querySelectorAll("input:checked")].map(x=>x.value),count=Number(f("count").value),enabled=f("enabled").checked;if(!m||!Number.isInteger(count)||count<1||count>30||(enabled&&!units.length))return alert("範囲と問題数を確認してください");const cfg={units,count,enabled};try{await writeCloud("mathPracticeMaterials",m.id,{dailyChallenge:cfg});m.dailyChallenge=cfg;alert("保存しました");}catch(e){alert(e.message);}};
  }
  function dailyOptions(){return data.materials.filter(m=>m.published&&m.dailyChallenge?.enabled).map(m=>({m,qs:publishedQuestions(m.id).filter(q=>m.dailyChallenge.units.includes(q.subunit||"未分類"))})).filter(x=>x.qs.length);}
  function stopDaily(){clearInterval(dailyTimer);dailyTimer=null;clock.hidden=true;dailyDeadline=0;}
  function tickDaily(){if(!["daily5","challenge10"].includes(reviewMode)||$("practice-view").classList.contains("hidden")){stopDaily();return;}const left=Math.max(0,Math.ceil((dailyDeadline-Date.now())/1000));clock.textContent="残り "+Math.floor(left/60)+":"+String(left%60).padStart(2,"0");if(!left){const title=reviewMode==="challenge10"?"10分経過":"5分経過！";stopDaily();show("student-view");renderStudent();showSetResult(title);reviewMode="normal";}}
  let launchDaily;
  function renderDaily(){const card=reviewCard("授業前5分チャレンジ");if(!card)return;const options=dailyOptions(),done=new Set(data.history.filter(h=>h.uid===cloudUser?.uid&&h.date===today()&&h.practiceMode==="daily5").map(h=>h.materialId));const available=options.filter(x=>!done.has(x.m.id));const b=card.querySelector("button");card.querySelector(".material-tag").textContent=available.length?"最大5分":options.length?"取り組み済み":"未配信";b.disabled=!available.length;b.textContent=available.length?"チャレンジ開始":options.length?"取り組み済み":"未配信";b.onclick=()=>launchDaily();launchDaily=async(materialId)=>{if(!cloudReady||cloudRole!=="student")return;const x=materialId?available.find(x=>x.m.id===materialId):available.length===1?available[0]:available[Number(prompt(available.map((x,i)=>(i+1)+": "+x.m.title).join("\\n")))-1];if(!x)return;/* Random order, then questions last answered wrong first, unseen next, last answered right last. */const qs=x.qs.slice();for(let i=qs.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[qs[i],qs[j]]=[qs[j],qs[i]];}const last=new Map();for(const h of data.history){if(h.uid!==cloudUser?.uid)continue;const t=Number.isFinite(h.answeredAt)?h.answeredAt:h.createdAt?.toMillis?.()||0;if(!last.has(h.questionId)||t>=last.get(h.questionId).t)last.set(h.questionId,{t,correct:h.correct});}const rank=q=>{const h=last.get(q.id);return !h?1:h.correct?2:0;};qs.sort((a,b)=>rank(a)-rank(b));stopDaily();if(!await startReview(qs.slice(0,x.m.dailyChallenge.count),"daily5"))return;dailyDeadline=Date.now()+300000;clock.hidden=false;tickDaily();dailyTimer=setInterval(tickDaily,250);};}
  const rt06=renderTeacher,rs06=renderStudent,show06=show;
  renderTeacher=function(){rt06();if(["teacher","admin"].includes(cloudRole))dailySettings();};
  renderStudent=function(){rs06();if(cloudRole==="student")renderDaily();};
  show=function(view){if(view!=="practice-view"&&dailyTimer)stopDaily();show06(view);};
  const testPanel=document.createElement("div");testPanel.className="panel";testPanel.style.padding="16px";dailyPanel.after(testPanel);
  const settingsGrid=document.createElement("div");settingsGrid.className="admin-settings-grid";bulk.before(settingsGrid);
  for(const [panel,title,desc] of [[bulk,"単元の一括公開・非公開","科目・章・単元を選んで公開範囲を変更"]]){
  // Lesson delivery (5min Review, unit test) belongs to the teacher home, not to the material list.
  dailyPanel.id="daily-panel";testPanel.id="unit-test-panel";
  for(const [panel,title] of [[dailyPanel,"5min Review（授業前の復習）"],[testPanel,"単元確認テスト"]]){const wrap=document.createElement("details");wrap.className="admin-setting-card delivery-card";wrap.open=panel===dailyPanel;const head=document.createElement("summary");head.innerHTML="<strong>"+title+"</strong>";wrap.append(head,panel);panel.classList.add("admin-setting-body");$("teacher-delivery-host")?.append(wrap);}
    const wrap=document.createElement("details");wrap.className="admin-setting-card";const head=document.createElement("summary");head.innerHTML="<strong>"+title+"</strong><small>"+desc+"</small>";wrap.append(head,panel);settingsGrid.append(wrap);panel.classList.add("admin-setting-body");
  }
  // Teacher home: the 5min Review card opens the range settings (material, units, number of questions).
  const dailyCard=document.querySelector('#teacher-home-view .action-card[data-action="delivery"]'),dailyOpen=dailyCard?.querySelector("button");
  if(dailyOpen){dailyOpen.disabled=false;dailyOpen.onclick=()=>{if(!["teacher","admin"].includes(cloudRole)||!cloudReady)return;window.MathPracticeDashboard?.open("delivery");};}

  const shuffle07=qs=>{const a=qs.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
  function testSettings(){
    testPanel.innerHTML='<h3>単元確認テスト設定</h3><label>教材 <select data-t="material">'+data.materials.map(m=>'<option value="'+escapeHTML(m.id)+'">'+escapeHTML(materialLabel(m))+'</option>').join("")+'</select></label><div data-t="units" style="display:flex;flex-wrap:wrap;gap:12px;margin:12px 0"></div><label>問題数 <input data-t="count" type="number" min="1" max="100" value="10"></label> <label><input data-t="enabled" type="checkbox"> 配信する</label> <button data-t="save" class="primary-button">設定を保存</button>';
    const f=k=>testPanel.querySelector('[data-t="'+k+'"]');
    // As in the 5min range settings: staff hold no question data, so the units come from the delivered catalog.
    let syncing=0;
    async function sync(){const current=++syncing,m=data.materials.find(m=>m.id===f("material").value),cfg=m?.unitTest||{};f("count").value=cfg.count||10;f("enabled").checked=!!cfg.enabled;f("save").disabled=true;if(!m){f("units").textContent="";return;}f("units").textContent="単元を読み込み中…";let rows=data.questions.filter(q=>q.materialId===m.id);if(!rows.length&&bank){try{rows=await bank.load(normalizeSubject(m.subject||m.unit),m.id);}catch(error){rows=[];if(error.code!=="missing-catalog-scope"){if(current===syncing)f("units").textContent="単元を読み込めませんでした。通信状態を確認して教材を選び直してください。";return;}}}if(current!==syncing)return;const count=new Map();for(const q of courses.sorted(rows.filter(q=>q.published))){const u=reviewedUnit(q,q.subunit)||"未分類";count.set(u,(count.get(u)||0)+1);}f("save").disabled=false;if(!count.size){f("units").textContent="この教材には配信済みの公開問題がまだありません（公開問題のみ出題されます）。";return;}const saved=(cfg.units||[]).filter(u=>!count.has(u));f("units").innerHTML=[...count].map(([u,n])=>'<label><input type="checkbox" value="'+escapeHTML(u)+'" '+(!cfg.units||cfg.units.includes(u)?"checked":"")+'> '+escapeHTML(u)+'（'+n+'問）</label>').join("")+(saved.length?'<small>配信されていない単元（'+escapeHTML(saved.join("、"))+'）は保存時に外れます。</small>':"");}
    f("material").onchange=sync;sync();
    f("save").onclick=async()=>{if(!["teacher","admin"].includes(cloudRole)||!cloudReady)return;const m=data.materials.find(m=>m.id===f("material").value),units=[...f("units").querySelectorAll("input:checked")].map(x=>x.value),count=Number(f("count").value),enabled=f("enabled").checked;if(!m||!Number.isInteger(count)||count<1||count>100||(enabled&&!units.length))return alert("範囲と問題数を確認してください");const cfg={units,count,enabled};try{await writeCloud("mathPracticeMaterials",m.id,{unitTest:cfg});m.unitTest=cfg;alert("保存しました");}catch(e){alert(e.message);}};
  }
  function weakOptions(){
 const open=new Set(data.materials.filter(m=>m.published).map(m=>m.id)),pool=data.questions.filter(q=>q.published&&open.has(q.materialId)),byId=new Map(pool.map(q=>[q.id,q]));
 const family=q=>JSON.stringify([q.materialId,q.originalId||q.problemNumber||q.id]);
 const families=new Map();for(const q of pool){const k=family(q),rows=families.get(k);if(rows)rows.push(q);else families.set(k,[q]);}
 // Wrong answers of the last month (30 days).
 const cutoff=new Date(today()+"T00:00:00Z");cutoff.setUTCDate(cutoff.getUTCDate()-29);const from=cutoff.toISOString().slice(0,10);
 const own=data.history.filter(h=>h.uid===cloudUser?.uid&&h.date<=today()&&(!learning||h.date>learning.through)),groups=new Map();
 for(const h of own){const q=byId.get(h.questionId);if(!q)continue;const k=family(q);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(h);}
 const todayRows=own.filter(h=>h.date===today()&&h.practiceMode==="weak"&&h.reviewKey?.startsWith("weak3:"));
 const ranked=[];
 for(const [k,w] of LS.weak(learning,own,byId)){
  const tag="weak3:"+k,hs=groups.get(k)||[],{active,progress,lastWrong,seed}=w;
  if(!families.has(k)||!active||lastWrong<from&&!hs.some(h=>h.practiceMode==="weak"&&h.reviewKey===tag&&h.date>=from))continue;
  const all=families.get(k),variants=all.filter(q=>["類題","variant"].includes(q.kind));
  if(all.length<2||!variants.length)continue;
  ranked.push({k,tag,progress,seed,all,variants,lastWrong,name:all[0].subunit||"未分類",wrong:hs.filter(h=>!h.correct&&h.date>=from).length,used:w.used});
 }
 ranked.sort((a,b)=>b.progress-a.progress||b.wrong-a.wrong||b.lastWrong.localeCompare(a.lastWrong));
 const chosen=todayRows.length?ranked.find(g=>g.tag===todayRows[0].reviewKey):ranked[0];
 if(todayRows.length>=2)return {rows:[],done:true,name:chosen?.name||"",progress:chosen?.progress||0,ranked};
 if(!chosen)return {rows:[],done:false,name:"",progress:0,ranked};
 const completed=new Set(todayRows.map(h=>h.questionId)),fresh=qs=>[...shuffle07(qs.filter(q=>!chosen.used.has(q.id))),...shuffle07(qs.filter(q=>chosen.used.has(q.id)))];
 const first=chosen.all.find(q=>q.id===chosen.seed),ordered=[...(first?[first]:[]),...fresh(chosen.variants),...fresh(chosen.all)];
 const rows=[...new Map(ordered.filter(q=>!completed.has(q.id)).map(q=>[q.id,q])).values()].slice(0,2-completed.size);
 return {rows,done:false,name:chosen.name,progress:chosen.progress,ranked,tags:new Map(rows.map(q=>[q.id,chosen.tag]))};
}
  function render07(){
    const weak=reviewCard("今日の苦手克服"),test=reviewCard("単元確認テスト"),w=weakOptions();
    if(weak){const b=weak.querySelector("button");weak.querySelector(".material-tag").textContent=w.done?"取り組み済み":w.rows.length?w.name+" · "+w.progress+"/3日 · "+w.rows.length+"問":"対象なし";b.disabled=!w.rows.length;b.textContent=w.rows.length?"取り組む":w.done?"取り組み済み":"対象なし";b.onclick=()=>startReview(w.rows,"weak",w.tags);}
    if(test){const options=data.materials.filter(m=>m.published&&m.unitTest?.enabled).map(m=>({m,qs:publishedQuestions(m.id).filter(q=>m.unitTest.units.includes(q.subunit||"未分類"))})).filter(x=>x.qs.length);const b=test.querySelector("button");test.querySelector(".material-tag").textContent=options.length?"配信中 "+options.length+"件":"未配信";b.disabled=!options.length;b.textContent=options.length?"確認テスト開始":"未配信";b.onclick=()=>{const x=options.length===1?options[0]:options[Number(prompt(options.map((x,i)=>(i+1)+": "+x.m.title).join("\\n")))-1];if(x)startReview(shuffle07(x.qs).slice(0,x.m.unitTest.count),"unitTest");};}
  }
  const rt07=renderTeacher,rs07=renderStudent;
  renderTeacher=function(){rt07();if(["teacher","admin"].includes(cloudRole))testSettings();};
  renderStudent=function(){rs07();if(cloudRole==="student")render07();};
  const karte=document.createElement("dialog");karte.style.cssText="width:min(760px,94vw);max-height:85vh;overflow:auto;border:1px solid #c9d6e8;border-radius:16px;padding:24px";document.body.append(karte);
  function stats08(rows){const n=rows.length,c=rows.filter(h=>h.correct).length;return {n,c,p:n?Math.round(c/n*100):null};}
  // past: counts of closed months ({subject,chapter,section,subunit,mode,n,c}); rows: the answers after them.
  function report08(rows,subject="全科目",past=[]){
    const within=h=>subject==="全科目"||normalizeSubject(h.subject||"数学A")===subject;
    const filtered=rows.filter(within),old=past.filter(within),groups=new Map(),plus=(a,cells)=>{let {n,c}=a;for(const x of cells){n+=x.n;c+=x.c;}return {n,c,p:n?Math.round(c/n*100):null};},total=plus(stats08(filtered),old);
    for(const h of filtered){const q=data.questions.find(q=>q.id===h.questionId),k=JSON.stringify([normalizeSubject(h.subject||q?.subject||"数学A"),h.chapter||q?.chapter||"未分類",h.section||q?.section||"未分類",h.subunit||q?.subunit||"未分類"]);if(!groups.has(k))groups.set(k,{hs:[],old:[]});groups.get(k).hs.push(h);}
    for(const x of old){const k=JSON.stringify([normalizeSubject(x.subject||"数学A"),x.chapter||"未分類",x.section||"未分類",x.subunit||"未分類"]);if(!groups.has(k))groups.set(k,{hs:[],old:[]});groups.get(k).old.push(x);}
    const units=[...groups].map(([k,g])=>[k,plus(stats08(g.hs),g.old)]);
    const bar=(p)=>'<div style="height:8px;background:#e3ebf5;border-radius:8px"><div style="height:8px;border-radius:8px;background:'+(p<50?"#d46b6b":"#3978bd")+';width:'+p+'%"></div></div>';
    const days=Array.from({length:7},(_,i)=>new Date(Date.parse(today())-(6-i)*86400000).toISOString().slice(0,10));
    return '<div class="stats-grid"><article class="stat-card">累計回答<strong>'+total.n+'</strong></article><article class="stat-card">正解<strong>'+total.c+'</strong></article><article class="stat-card">正答率<strong>'+(total.p===null?"—":total.p+"%")+'</strong></article></div><h3>直近7日間</h3>'+days.map(d=>{const a=stats08(filtered.filter(h=>h.date===d));return '<div style="margin:8px 0">'+d.slice(5)+' · '+a.n+'問 · '+(a.p===null?"未演習":a.p+"%")+(a.n?bar(a.p):"")+'</div>';}).join("")+'<h3>小単元別の正答率</h3>'+(units.sort((a,b)=>a[1].p-b[1].p).map(([k,a])=>{const [sub,ch,sec,u]=JSON.parse(k);return '<div style="padding:10px 0;border-bottom:1px solid #e3ebf5"><small>'+escapeHTML(sub+" / "+ch+" / "+sec)+'</small><div><strong>'+escapeHTML(u)+'</strong> · '+a.c+'/'+a.n+'問 · '+a.p+'%</div>'+bar(a.p)+(a.n<5?'<small>回答数が少ないため参考値</small>':"")+'</div>';}).join("")||'<p>まだ学習記録がありません。</p>')+'<h3>取り組み別</h3>'+[["normal","フリー演習"],["spaced","間隔反復"],["retry","解き直し"],["daily5","5分チャレンジ"],["review5","先生の5min Review"],["weak","苦手克服"],["unitTest","確認テスト"]].map(([k,n])=>{const a=plus(stats08(filtered.filter(h=>(h.practiceMode||"normal")===k)),old.filter(x=>x.mode===k));return '<p>'+n+' · '+a.n+'問 · '+(a.p===null?"—":a.p+"%")+'</p>';}).join("");
  }
  function openKarte(rows,name,closed=null){karte.innerHTML='<button type="button" class="back-link" data-k-close>閉じる ×</button><h2>学習カルテ</h2><p>'+escapeHTML(name)+'</p><label>科目 <select data-k-sub>'+opts(["全科目",...Object.keys(curriculum)])+'</select></label><div data-k-report></div>';const select=karte.querySelector("[data-k-sub]"),out=karte.querySelector("[data-k-report]");let past=closed?null:[],failed=false;const render=()=>{out.innerHTML=past?report08(rows,select.value,past):'<p role="status">'+(failed?"過去の記録を取得できませんでした。通信を確認して、もう一度カルテを開いてください。":"過去の記録を読み込み中…")+'</p>';};
    closed?.().then(x=>{past=x;render();},()=>{failed=true;render();});select.onchange=render;karte.querySelector("[data-k-close]").onclick=()=>karte.close();render();if(!karte.open)karte.showModal();}
  // Closed months are read when 学習カルテ is opened, once per sign-in.
  let pastOf=null;
  const pastCells=()=>pastOf?.key===session+":"+learning?.through?pastOf.cells:(pastOf={key:session+":"+learning?.through,cells:learningStore().months().then(m=>LS.cells(m,k=>window.MathPracticeClassMonths.follow(window.MathPracticeLearningLinks?.units,k)),error=>{pastOf=null;throw error;})}).cells;
  const rt08=renderTeacher,rs08=renderStudent;
  renderStudent=function(){rs08();if(cloudRole!=="student")return;const c=reviewCard("学習カルテ");if(c){c.querySelector(".material-tag").textContent="学習記録";const b=c.querySelector("button");b.disabled=false;b.textContent="カルテを見る";b.onclick=()=>{if(cloudReady)openKarte(data.history.filter(h=>h.uid===cloudUser?.uid),"自分の学習状況",learning?.sum.n?pastCells:null);};}};
  renderTeacher=function(){rt08();if(!["teacher","admin"].includes(cloudRole))return;const groups=new Map();for(const h of data.history){if(!h.uid)continue;if(!groups.has(h.uid))groups.set(h.uid,[]);groups.get(h.uid).push(h);}const target=$("teacher-insights"),panel=document.createElement("div");panel.className="panel";panel.style.padding="16px";panel.innerHTML='<h3>生徒別学習カルテ</h3><input type="search" placeholder="メールアドレスで検索" style="width:100%"><div data-k-list></div>';target.prepend(panel);const list=panel.querySelector("[data-k-list]"),search=panel.querySelector("input");function render(){list.replaceChildren();for(const [uid,rows] of groups){const name=rows[0].studentEmail||uid;if(!name.toLowerCase().includes(search.value.toLowerCase()))continue;const a=stats08(rows),b=document.createElement("button");b.className="secondary-button";b.style.cssText="display:block;width:100%;margin:8px 0;text-align:left";b.textContent=name+" · "+a.n+"問 · "+a.p+"%";b.onclick=()=>openKarte(rows,name);list.append(b);}if(!list.children.length)list.textContent="該当する学習記録がありません。";}search.oninput=render;render();};

  const reportReasons=["問題文がよくわからない","解説がよくわからない","正答・選択肢に誤りがある","数式や文字の表示がおかしい","この単元にふさわしくない問題"];
  const reportButton=document.createElement("button");reportButton.type="button";reportButton.className="secondary-button";reportButton.textContent="⚑ 問題を報告";reportButton.style.cssText="display:block;margin:8px 0 8px auto;font-size:13px";$("question-text").before(reportButton);
  reportButton.onclick=()=>{const q=activeQuestions[activeIndex];if(!q||!cloudReady||!cloudUser)return alert("ログインが必要です");const d=document.createElement("dialog");d.style.cssText="border:0;border-radius:18px;padding:24px;width:min(90vw,440px)";d.innerHTML='<h2>問題を報告する</h2><p>複数選択可</p>'+reportReasons.map((v,i)=>'<label style="display:block;margin:12px 0"><input type="checkbox" value="'+i+'"> '+v+'</label>').join("")+'<textarea maxlength="500" placeholder="補足コメント（任意）" style="width:100%"></textarea><p data-status></p><button class="primary-button" data-send>報告する</button> <button class="secondary-button" data-close>閉じる</button>';document.body.append(d);d.onclose=()=>d.remove();d.querySelector("[data-close]").onclick=()=>d.close();const reporter=cloudUser.uid,current=session;d.querySelector("[data-send]").onclick=async e=>{if(current!==session||cloudRole!=="student")return;const reasons=[...d.querySelectorAll("input:checked")].map(x=>Number(x.value));const status=d.querySelector("[data-status]");if(!reasons.length){status.textContent="理由を選択してください";return;}e.target.disabled=true;try{await cloud().collection("mathPracticeReports").doc(reporter+"_"+q.id).set({uid:reporter,questionId:q.id,subject:q.subject||"数学A",unit:q.subunit||"",reasons,comment:d.querySelector("textarea").value,status:"未対応",createdAt:firebase.firestore.FieldValue.serverTimestamp()});status.textContent="報告しました。ありがとう！";}catch(err){status.textContent="送信できませんでした。権限または報告済みか確認してください。";e.target.disabled=false;}};d.showModal();};
  const priorReportRender=renderTeacher;renderTeacher=function(){priorReportRender();document.querySelectorAll("[data-admin-only]").forEach(el=>{el.hidden=cloudRole!=="admin";el.style.display=cloudRole==="admin"?"":"none";});$("admin-reports").replaceChildren();if(cloudRole!=="admin")return;const panel=document.createElement("section");panel.className="panel";panel.innerHTML='<h2>問題報告</h2><button class="secondary-button">報告一覧を取得</button><div></div>'; $("admin-reports").append(panel);const out=panel.lastElementChild;panel.querySelector("button").onclick=async()=>{out.textContent="読み込み中…";try{const snap=await cloud().collection("mathPracticeReports").orderBy("createdAt","desc").limit(200).get();out.replaceChildren();const groups=new Map();for(const doc of snap.docs){const v=doc.data();groups.set(v.questionId,(groups.get(v.questionId)||0)+1);}for(const doc of snap.docs){const v=doc.data(),row=document.createElement("div");row.className="admin-row";const t=document.createElement("div");t.textContent=[v.questionId,v.subject,v.unit,(v.reasons||[]).map(i=>reportReasons[i]).join("・"),v.comment,"報告 "+groups.get(v.questionId)+"件"].join(" ／ ");const sel=document.createElement("select");for(const st of ["未対応","確認中","対応済み"])sel.add(new Option(st,st));sel.value=v.status;sel.onchange=async()=>{try{await doc.ref.update({status:sel.value});}catch(e){sel.value=v.status;alert("更新できませんでした");}};row.append(t,sel);const q=data.questions.find(x=>x.id===v.questionId);if(q){const detail=document.createElement("details");const summary=document.createElement("summary");summary.textContent="問題内容・対応";detail.append(summary);const preview=document.createElement("p");preview.textContent=q.text;detail.append(preview);const edit=document.createElement("button");edit.className="secondary-button";edit.textContent="問題文を修正";edit.onclick=async()=>{const value=prompt("問題文を修正（正答・条件が変わらない表現修正のみ）",q.text);if(value===null||!value.trim()||value===q.text)return;if(!confirm("正式版の問題文を更新します。正答・解説との整合性を確認しましたか？"))return;try{await cloud().collection("mathPracticeQuestions").doc(q.id).update({text:value.trim()});q.text=value.trim();preview.textContent=q.text;alert("修正しました。お試し版の教材は別途更新が必要です。");}catch(e){alert("修正できませんでした。権限を確認してください。");}};const stop=document.createElement("button");stop.className="secondary-button";stop.textContent=q.published?"公開停止":"公開停止済み";stop.disabled=!q.published;stop.onclick=async()=>{if(!confirm("正式版のこの問題を公開停止しますか？ 学習履歴は残ります。"))return;try{await cloud().collection("mathPracticeQuestions").doc(q.id).update({published:false});q.published=false;stop.disabled=true;stop.textContent="公開停止済み";}catch(e){alert("公開停止できませんでした。");}};detail.append(edit,stop);row.append(detail);}else{const note=document.createElement("p");note.textContent="正式版に同じIDの問題がありません。お試し版教材の確認が必要です。";row.append(note);}out.append(row);}if(snap.empty)out.textContent="報告はありません。";}catch(e){out.textContent="取得できません。Firestoreルールを確認してください。";}};};

  const weeklyDialog=document.createElement("dialog");
  weeklyDialog.className="weekly-setup";
  document.body.append(weeklyDialog);
  const weeklyClose=()=>weeklyDialog.close();
  const weekly=window.MathPracticeWeekly;
  let weeklyRun=null, weeklyTimer=null;
  // Several challenges per class live in mpClasses/{classId}/weeklyEvents/{eventId}. A delivery made before this
  // version (mpClasses/{classId}/weekly/event, one per class) keeps working until it ends: it is shown as one more
  // challenge and uses its original claim and ranking documents.
  const weeklyEvent=(classId)=>cloud().collection("mpClasses").doc(classId).collection("weekly").doc("event");
  const weeklyEvents=(classId)=>cloud().collection("mpClasses").doc(classId).collection("weeklyEvents");
  const weeklyBoard=(classId)=>cloud().collection("mpClasses").doc(classId).collection("weeklyScores");
  const weeklyStamp=()=>firebase.firestore.FieldValue.serverTimestamp();
  const weeklyTime=ms=>new Date(ms).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
  const weeklyClock=()=>new Date().toLocaleTimeString("ja-JP",{timeZone:"Asia/Tokyo",hour:"2-digit",minute:"2-digit",second:"2-digit"});
  const el=(tag,props={},...children)=>{const node=Object.assign(document.createElement(tag),props);node.append(...children.filter(c=>c!==null&&c!==undefined&&c!==false));return node;};

  function challengeOf(classId,id,d,legacy) {
    return {legacy,id,classId,aggregateRanking:!legacy&&d.aggregateRanking===true,title:legacy?"Weekly Challenge":d.title,comment:legacy?"":d.comment||"",scopes:d.scopes||[],n:d.n,min:d.min,lock:d.lock,
      attempts:legacy?"daily":d.attempts,wrongLimit:legacy?0:weekly.wrongLimit(d),from:weekly.millis(d.from),until:weekly.millis(d.until),endedAt:d.endedAt?weekly.millis(d.endedAt):null};
  }
  // Challenges of a class whose period has not passed (new ones: one bounded query; plus the legacy delivery).
  // Reads are saved twice: the list is reused for 60 s (home status → opening the list), and once the legacy
  // delivery is found absent it is not asked again on this device the same day (no new legacy deliveries are made).
  const challengeCache=new Map();
  const legacyNoneKey=classId=>"mp-weekly-legacy-none:"+classId;
  async function weeklyChallenges(classId,{all=false,fresh=false,maxAge=60000}={}) {
    const now=Date.now(), cacheKey=classId+":"+all+":"+(cloudUser?.uid||"");
    const hit=challengeCache.get(cacheKey);
    if(!fresh&&hit&&now-hit.at<maxAge) return hit.rows;
    const query=all?weeklyEvents(classId).orderBy("until","desc").limit(20)
      :weeklyEvents(classId).where("until",">",firebase.firestore.Timestamp.fromMillis(now)).limit(20);
    let skipLegacy=false;
    try {const seen=localStorage.getItem(legacyNoneKey(classId));skipLegacy=seen===String(weekly.day(now))||(window.MathPracticeFeatures?.classFeed===true&&seen!==null&&weekly.day(now)-Number(seen)<30);} catch {}
    const ask=()=>netRetry(()=>query.get({source:"server"})), feed=window.MathPracticeFeed;
    const [list,legacy]=await Promise.all([all||!feed?ask().then(s=>s.docs.map(d=>({id:d.id,data:d.data()}))):feed.rows(classId,"weekly",ask,{fresh}),
      skipLegacy?null:netRetry(()=>weeklyEvent(classId).get({source:"server"})).catch(()=>null)]);
    if(!skipLegacy&&legacy&&!legacy.exists) {try {localStorage.setItem(legacyNoneKey(classId),String(weekly.day(now)));} catch {}}
    const rows=list.map(d=>challengeOf(classId,d.id,d.data,false)).filter(c=>all||c.until>now);
    const old=legacy?.data();
    if(old&&(all||weekly.millis(old.until)>now)) rows.push(challengeOf(classId,old.id,old,true));
    rows.sort((a,b)=>a.from-b.from||a.title.localeCompare(b.title,"ja"));
    challengeCache.set(cacheKey,{at:now,rows});
    return rows;
  }
  const periodOf=(c,dayNumber=weekly.day())=>c.legacy?String(dayNumber):weekly.period(c,dayNumber);
  function claimRefOf(c,uid,dayNumber) {
    return c.legacy?cloud().collection("mpWeeklyDaily").doc(dayNumber+"_"+uid)
      :cloud().collection("mpWeeklyClaims").doc(weekly.claimId(c.id,periodOf(c,dayNumber),uid));
  }
  // The student's own attempt. A finished one never changes (Rules), so it is kept on this device and not read again;
  // an unfinished or missing one is reused for 60 s (home status → opening the list).
  const claimMemory=new Map(), claimKey=id=>"mp-weekly-claim:"+id;
  function keepClaim(id,uid,row) {
    weeklyStore(claimKey(id),{uid,rankId:row.rankId,score:row.score,answered:row.answered,n:row.n,elapsedMs:row.elapsedMs,finishedAt:weekly.millis(row.finishedAt)});
  }
  async function claimOf(c,uid,dayNumber,{fresh=false}={}) {
    const ref=claimRefOf(c,uid,dayNumber), kept=weeklySession(claimKey(ref.id));
    if(kept?.finishedAt&&kept.uid===uid) return kept;
    const hit=claimMemory.get(ref.id);
    if(!fresh&&hit&&Date.now()-hit.at<60000) return hit.row;
    const row=(await netRetry(()=>ref.get({source:"server"}))).data()||null;
    if(row?.finishedAt) keepClaim(ref.id,uid,row);
    claimMemory.set(ref.id,{at:Date.now(),row});
    return row;
  }
  const progressKey=(c,uid,dayNumber)=>c.legacy?"math-practice-weekly:"+uid+":"+dayNumber:"math-practice-weekly2:"+uid+":"+c.id+":"+periodOf(c,dayNumber);
  const scoresOf=(c,periodKey)=>weeklyEvents(c.classId).doc(c.id).collection("boards").doc(periodKey).collection("scores");

  const aggregateMembers=c=>weeklyEvents(c.classId).doc(c.id).collection("aggregateMembers");
  const aggregateScores=c=>weeklyEvents(c.classId).doc(c.id).collection("aggregateScores");
  // On demand only, bounded top-10 queries; no daily-history rescan or listener.
  function aggregateRankingPanel(c) {
    const box=el("section",{className:"weekly-ranking"},el("h3",{textContent:"期間ランキング"}));
    const pick=el("select");pick.add(new Option("最高正答数","sortKey"));pick.add(new Option("累積正答数","cumulative"));
    const button=el("button",{type:"button",className:"secondary-button compact",textContent:"ランキングを取得"});
    const area=el("div",{role:"status"});box.append(pick,button,area);
    let mine=null,busy=false;const current=session;
    const load=async()=>{
      if(busy||current!==session)return;busy=true;button.disabled=true;pick.disabled=true;area.textContent="読み込み中…";
      try {
        const field=pick.value;
        if(cloudRole==="student"&&!mine){const m=await aggregateMembers(c).doc(cloudUser.uid).get({source:"server"});if(m.exists)mine=m.data().rankId;}
        const scores=aggregateScores(c);
        const snap=await scores.orderBy(field,"desc").limit(10).get({source:"server"});
        if(!box.isConnected||current!==session)return;
        let rank=0,prev=null;
        const rows=snap.docs.map((d,i)=>{const r=d.data();if(i===0||r[field]!==prev)rank=i+1;prev=r[field];return {...r,id:d.id,rank};});
        const table=el("table",{className:"weekly-rank-table"});
        table.innerHTML="<thead><tr><th>順位</th><th>番号</th><th>最高正答数</th><th>累積正答数</th></tr></thead>";
        const body=el("tbody");
        for(const r of rows)body.append(el("tr",{className:r.id===mine?"weekly-rank-self":""},...([r.rank+"位",r.seat+"番",r.score+"問 / "+weekly.time(r.elapsedMs),r.cumulative+"問"].map(v=>el("td",{textContent:v})))));
        table.append(body);area.replaceChildren(table);
        if(!rows.length)area.textContent="まだ終了した人はいません。";
        if(mine&&!rows.some(r=>r.id===mine)){
          const own=await scores.doc(mine).get({source:"server"});
          if(own.exists&&box.isConnected&&current===session){const r=own.data();area.append(el("p",{textContent:"あなた：最高 "+r.score+"問・累積 "+r.cumulative+"問"}));}
        }
      }catch{if(box.isConnected)area.textContent="取得できませんでした。通信・権限を確認してください。";}
      finally{busy=false;button.disabled=false;pick.disabled=false;}
    };
    button.onclick=load;pick.onchange=load;
    return box;
  }

  async function weeklyPool(scopes) {
    return (await weekly.loadPool(bank,data.materials,{scopes,normalizeSubject})).rows;
  }


  const weeklySession=key=>{
    try {return JSON.parse(localStorage.getItem(key));} catch {return null;}
  };
  function weeklyStore(key,value) {
    try {localStorage.setItem(key,JSON.stringify(value));} catch {}
  }
  function saveWeeklyProgress(done) {
    if(!weeklyRun) return;
    const progress=weeklyRun.progress;
    Object.assign(progress,{index:activeIndex,results:setResults,answered:done,choice:done ? selectedChoice : null});
    weeklyStore(weeklyRun.key,progress);
  }

  async function weeklyLock(key) {
    if(!navigator.locks) return ()=>{};
    return new Promise((resolve,reject)=>{
      navigator.locks.request(key,{ifAvailable:true},lock=>{
        if(!lock) {reject(Error("同じ端末の別タブで受験中です。"));return;}
        return new Promise(release=>resolve(release));
      }).catch(reject);
    });
  }

  // ---- Ranking for students: top 10 and the student's own place ----
  // One live query of the class's entries of the period (at most 60): each entry is read once, then only new ones.
  const boardQuery=(c,periodKey)=>c.legacy?weeklyBoard(c.classId).where("day","==",Number(periodKey)).limit(100)
    :scoresOf(c,periodKey).orderBy("sortKey","desc").limit(60);
  function boardOf(c,docs,mine) {
    const rows=weekly.rank(docs.map(d=>({...d.data(),id:d.id}))), own=mine&&rows.find(r=>r.id===mine.rankId);
    const self=own?{rank:own.rank}:mine&&Number.isFinite(mine.sortKey)&&!c.legacy&&rows.length>=60?{rank:null,over:60}:null;
    return {top:rows.slice(0,10),self,participants:rows.length};
  }
  // Server results only: the first event may hold nothing but this device's own entry.
  function watchQuery(query,draw,fail) {
    let changed=true;
    return query.onSnapshot({includeMetadataChanges:true},snap=>{
      changed=changed||snap.docChanges().length>0;
      if(snap.metadata.fromCache||!changed) return;
      changed=false;draw(snap.docs);
    },fail);
  }
  function renderBoard(area,board,mine) {
    area.replaceChildren();
    const top=board.top;
    if(!top.length) {area.append(el("p",{className:"weekly-empty",textContent:"まだ終了した人はいません。"}));return;}
    const podium=el("ol",{className:"weekly-podium"});
    podium.setAttribute("aria-label","上位3人");
    for(const row of top.slice(0,3)) {
      const self=mine&&row.id===mine.rankId;
      podium.append(el("li",{className:"podium-"+row.rank+(self?" is-self":"")},
        el("span",{className:"podium-medal",textContent:row.rank+"位"}),
        el("strong",{},row.seat+"番"+(self?"（あなた）":""),self&&window.MathPracticeGrowthApp?.crown()||""),
        el("small",{textContent:row.score+"問正解 · "+weekly.time(row.elapsedMs)})));
    }
    const table=el("table",{className:"weekly-rank-table"});
    table.innerHTML="<caption>TOP 10</caption><thead><tr><th>順位</th><th>出席番号</th><th>正答数</th><th>タイム</th></tr></thead>";
    const body=el("tbody");
    for(const row of top) {
      const self=mine&&row.id===mine.rankId;
      const tr=el("tr",{className:self?"weekly-rank-self":""});
      for(const v of [row.rank+"位",row.seat+"番"+(self?"（あなた）":""),row.score+"問",weekly.time(row.elapsedMs)]) tr.append(el("td",{textContent:v}));
      body.append(tr);
    }
    table.append(body);
    area.append(podium,table);
  }

  // The ranking block with its update time. It follows new results for 5 minutes while it is on screen and the page is
  // visible; the button starts it again afterwards.
  function rankingBlock(c,periodKey,mine,onRank) {
    const box=el("section",{className:"weekly-ranking"});
    const head=el("div",{className:"weekly-ranking-head"},el("h3",{textContent:"当日のランキング"}));
    const stamp=el("small",{className:"weekly-updated",textContent:"未取得"});
    const button=el("button",{type:"button",className:"secondary-button compact",textContent:"更新"});
    head.append(stamp,button);
    const area=el("div");area.setAttribute("aria-live","polite");
    box.append(head,area);
    const saver=window.MathPracticeSaver;
    if(window.MathPracticeFeatures?.lightRanking===true&&!c.legacy) return sharedRanking(c,periodKey,mine,{box,area,stamp,button,saver,onRank});
    if(saver&&!saver.allows("live")&&!c.legacy) return savingRanking(c,periodKey,mine,{box,area,stamp,button,saver,onRank});
    const watch=weekly.live(()=>watchQuery(boardQuery(c,periodKey),docs=>{
      if(!box.isConnected) return;
      const board=boardOf(c,docs,mine);
      renderBoard(area,board,mine);
      onRank?.(board);
      stamp.textContent=weeklyClock()+" 更新";
    },()=>{watch.close();if(box.isConnected) stamp.textContent="取得できませんでした（更新で再試行）";}),
    {life:300000,visible:()=>document.visibilityState==="visible",shown:()=>box.isConnected});
    const load=()=>{
      if(!box.isConnected) return;
      if(watch.active) {if(stamp.textContent.endsWith("更新")) stamp.textContent=weeklyClock()+" 更新";return;}
      stamp.textContent="更新中…";watch.open();
    };
    button.onclick=load;
    return {box,load,stop:()=>watch.close()};
  }

  // Saving mode: the ten best are read once (10 documents instead of the whole class) and again when asked for.
  function savingRanking(c,periodKey,mine,{box,area,stamp,button,saver,onRank}) {
    let busy=false;
    const read=async()=>{
      if(busy) return;busy=true;button.disabled=true;stamp.textContent="更新中…";
      try {
        const docs=(await netRetry(()=>scoresOf(c,periodKey).orderBy("sortKey","desc").limit(10).get({source:"server"}))).docs;
        if(!box.isConnected) return;
        const board=boardOf(c,docs,mine);
        renderBoard(area,board,mine);onRank?.(board);
        if(mine&&!board.self) area.append(el("p",{className:"weekly-note",textContent:"節約モード中は上位10人だけを表示します。あなたの記録は保存されています。"}));
        stamp.textContent=weeklyClock()+" 更新（自動更新なし）";
      } catch {if(box.isConnected) stamp.textContent="取得できませんでした（更新で再試行）";}
      finally {busy=false;button.disabled=false;}
    };
    button.onclick=read;
    return {box,load:()=>{
      if(!box.isConnected) return;
      if(saver.allows("autoRanking")) return void read();
      stamp.textContent="節約モード中です。「更新」を押すと表示します。";
    },stop:()=>{}};
  }

  // One shared document per challenge period (growth/class-feed.js): the ten best and the student's own place, whatever it
  // is, for one document read. Read when the ranking is opened and when the button is pressed; no listener.
  // The rows and their time are kept while the page is open, so that opening it again or pressing often reads nothing more.
  // The wait is measured with performance.now(): a device clock that is set back or forward does not change it.
  const rankingKept=new Map();
  const rankingGap=n=>n<4?30000:n<10?60000:120000;
  // The manual update used by students and teachers: read() → value, show(value). The button counts down until the next read.
  function manualRanking({key,button,stamp,shown,read,show,usable=()=>true}) {
    let busy=false,timer=0;
    const kept=()=>rankingKept.get(key), left=()=>{const k=kept();return k?k.next-performance.now():0;};
    const tick=()=>{
      clearTimeout(timer);const wait=busy?0:left();
      button.disabled=busy||wait>0;button.textContent=wait>0?"順位を更新（あと"+Math.ceil(wait/1000)+"秒）":"順位を更新";
      if(wait>0&&shown()) timer=setTimeout(tick,1000);
    };
    const paint=k=>{show(k.value);stamp.textContent="最終更新 "+k.clock;};
    const update=async()=>{
      if(busy||left()>0) return tick();
      busy=true;tick();stamp.textContent="更新中…";
      const old=kept(), n=(old?.n||0)+1;
      try {
        const value=await read(), k={value,clock:weeklyClock(),n,next:performance.now()+rankingGap(n)};
        rankingKept.set(key,k);if(shown()) paint(k);
      } catch {
        rankingKept.set(key,{...old,n,next:performance.now()+rankingGap(n)/3});
        if(shown()) stamp.textContent="取得できませんでした。"+(old?.value?"最終更新 "+old.clock+" の順位です。":"少し待ってから、もう一度押してください。");
      }
      finally {busy=false;tick();}
    };
    button.onclick=update;tick();
    return {update,open:()=>{const k=kept();if(k?.value&&left()>0&&usable(k.value)) {paint(k);tick();return;}if(k&&!usable(k.value||[])) k.next=0;return update();},stop:()=>clearTimeout(timer)};
  }
  window.addEventListener("mathpractice-access-revoked",()=>rankingKept.clear());
  function sharedRanking(c,periodKey,mine,{box,area,stamp,button,saver,onRank}) {
    const own=mine&&Number.isFinite(mine.sortKey);
    const panel=manualRanking({key:[cloudUser?.uid,c.classId,c.id,periodKey].join(":"),button,stamp,shown:()=>box.isConnected,
      usable:rows=>!own||rows.some(r=>r.id===mine.rankId),
      read:async()=>{
        const rows=await netRetry(()=>window.MathPracticeFeed.ranks(c,periodKey,mine,window.mathPracticeProfile?.number)).catch(error=>{if(error.code==="permission-denied") return null;throw error;});
        if(rows) return rows;
        // Not there yet (a challenge that began before it was used): the entries themselves, and the first own entry.
        const docs=(await netRetry(()=>scoresOf(c,periodKey).orderBy("sortKey","desc").limit(60).get({source:"server"}))).docs.map(d=>({...d.data(),id:d.id}));
        const self=own&&docs.find(d=>d.id===mine.rankId);if(self) window.MathPracticeFeed.send(c,periodKey,mine.rankId,self);
        return docs;
      },
      show:rows=>{
        const board=boardOf(c,rows.map(row=>({id:row.id,data:()=>row})),mine);
        renderBoard(area,board,mine);onRank?.(board);
        if(board.self?.rank) area.append(el("p",{className:"weekly-note",textContent:"あなたは "+board.participants+"人中 "+board.self.rank+"位です。"}));
      }});
    return {box,load:()=>{
      if(!box.isConnected) return;
      if(!saver||saver.allows("autoRanking")) return void panel.open();
      stamp.textContent="節約モード中です。「順位を更新」を押すと表示します。";
    },stop:panel.stop};
  }

  // ---- Wrong answers, retry and the weak-point practice ----
  // The answers of one challenge period: this device's progress, or (another device) the learning records,
  // which carry reviewKey "weekly:<challenge ID>".
  function weeklyAnswers(c,periodKey,progress) {
    if(progress?.results?.length&&progress.results.every(r=>r.id)) return progress.results;
    const tag="weekly:"+c.id, uid=cloudUser?.uid;
    const day=periodKey==="all"?null:weekly.dateKey(Number(periodKey)*weekly.DAY);
    return data.history.filter(h=>h.uid===uid&&h.practiceMode==="weekly"&&h.reviewKey===tag&&(!day||h.date===day))
      .sort(byTime).map(h=>({id:h.questionId,correct:h.correct,selected:h.selected}));
  }
  function wrongSection(c,answers) {
    const section=el("section",{className:"weekly-wrong"});
    const wrong=answers.filter(a=>a.correct===false&&a.id);
    section.append(el("h3",{textContent:"間違えた問題 "+wrong.length+"問"}));
    if(!wrong.length) {section.append(el("p",{textContent:answers.length?"全問正解です。":"この端末に回答の記録がありません。"}));return {section,wrong:[]};}
    const list=el("ol",{className:"weekly-wrong-list"}), status=el("p",{role:"status"});
    section.append(list,status);
    let questions=null;
    const loadQuestions=async()=>questions??=(async()=>{
      await weeklyPool(c.scopes.map(k=>typeof k==="string"?JSON.parse(k):k)).catch(()=>[]);
      return bank.questions(wrong.map(w=>w.id));
    })();
    wrong.forEach((w,i)=>{
      const details=el("details",{},el("summary",{textContent:"問"+(answers.indexOf(w)+1)+"　解説を見る"}));
      const body=el("div",{className:"weekly-wrong-body",textContent:"開くと読み込みます。"});
      details.append(body);
      // The question, the student's answer, the correct answer, the figure and the explanation are drawn only when
      // opened, so the end screen stays light.
      details.addEventListener("toggle",async()=>{
        if(!details.open||body.dataset.ready) return;
        body.textContent="読み込み中…";
        try {
          const rows=await loadQuestions();
          const q=weekly.wrongItems(rows,[w])[0]?.question;
          if(!q) {body.textContent="この問題は現在配信されていません。";return;}
          const mine=Number.isInteger(w.selected)&&q.choices[w.selected]!==undefined?richHTML(q,q.choices[w.selected]):"（未回答）";
          body.innerHTML='<div class="weekly-wrong-text">'+richHTML(q,q.text)+'</div>'+figureHTML(q)+
            '<p class="weekly-answer-mine"><span>あなたの回答</span>'+mine+'</p><p class="weekly-answer-correct"><span>正解</span>'+richHTML(q,q.choices[q.answer])+'</p>'+
            '<div class="weekly-explanation"><strong>解説</strong>'+window.MathPracticeMath.explanation(q.explanation||"解説はまだ登録されていません。",q.mathFormat)+'</div>';
          body.dataset.ready="1";
        } catch {body.textContent="読み込めませんでした。閉じてもう一度開くと再試行します。";questions=null;}
      });
      list.append(el("li",{},details));
    });
    return {section,wrong,loadQuestions,status};
  }
  // Retry: only the wrong questions, recorded as ordinary learning ("weeklyRetry"); the challenge's claim and
  // ranking are never written again. Weak-point practice: the existing 今日の苦手克服, after loading the units.
  function retryButtons(c,w,close) {
    const box=el("div",{className:"weekly-actions"});
    if(!w.wrong.length) return box;
    const retry=el("button",{type:"button",className:"primary-button",textContent:"間違えた問題を解き直す（"+w.wrong.length+"問）"});
    const weak=el("button",{type:"button",className:"secondary-button",textContent:"苦手克服で練習する"});
    const note=el("p",{className:"auth-note",textContent:"解き直しは学習記録に残りますが、チャレンジの成績・ランキングは変わりません。"});
    retry.onclick=async()=>{
      retry.disabled=true;
      try {
        const rows=await w.loadQuestions();
        const qs=w.wrong.map(x=>rows.find(q=>q.id===x.id)).filter(Boolean);
        if(!qs.length) {w.status.textContent="解き直せる問題がありません。";return;}
        close();
        await startReview(qs,"weeklyRetry",new Map(qs.map(q=>[q.id,"weeklyRetry:"+c.id])));
      } catch {w.status.textContent="問題を読み込めませんでした。通信を確認してください。";}
      finally {retry.disabled=false;}
    };
    weak.onclick=async()=>{
      weak.disabled=true;
      try {
        const ids=new Set(c.scopes.map(k=>(typeof k==="string"?JSON.parse(k):k)[1]));
        const materials=data.materials.filter(m=>m.published&&ids.has(m.id));
        if(!await prepareCatalog(null,missingCatalog(materials))&&missingCatalog(materials).length) throw Error();
        const options=weakOptions();
        if(!options.rows.length) {w.status.textContent=options.done?"今日の苦手克服は取り組み済みです。":"苦手克服の対象がまだありません（類題のある問題が対象です）。";return;}
        close();
        await startReview(options.rows,"weak",options.tags);
      } catch {w.status.textContent="苦手克服を開始できませんでした。";}
      finally {weak.disabled=false;}
    };
    box.append(retry,weak,note);
    return box;
  }

  // ---- Student: list of the class's challenges ----
  async function openWeeklyStudent(body,live,focusId) {
    const user=cloudUser, classId=window.mathPracticeProfile?.classId;
    if(preview || !classId) {body.textContent="正式クラスの生徒が参加できます。";return;}
    const today=weekly.day();
    const challenges=(await weeklyChallenges(classId)).filter(c=>c.from<=Date.now()||c.endedAt);
    const claims=await Promise.all(challenges.map(c=>claimOf(c,user.uid,today)));
    if(!live()) return;
    body.replaceChildren();
    if(!challenges.length) {body.append(el("p",{textContent:"配信中のチャレンジはありません。"}));return;}
    const list=el("div",{className:"weekly-list"});
    challenges.forEach((c,i)=>{
      const card=challengeCard(c,claims[i],body,live,today);
      if (c.id===focusId) {card.classList.add("weekly-focused"); card.tabIndex=-1;}
      list.append(card);
    });
    body.append(list);
    list.querySelector(".weekly-focused")?.focus();
    weeklyStatusFrom(challenges,claims);
  }
  function challengeCard(c,claim,body,live,today) {
    const user=cloudUser, key=progressKey(c,user.uid,today), saved=weeklySession(key);
    const st=weekly.state(c);
    const card=el("article",{className:"weekly-card"});
    const title=el("h3",{textContent:c.title});
    const meta=el("p",{className:"weekly-meta",textContent:c.n+"問・"+c.min+"分・"+weekly.lifeLabel(c.wrongLimit)+"・"+(c.attempts==="once"?"期間中1回":"1日1回")+"・"+weeklyTime(c.from)+"〜"+weeklyTime(c.until-60000)});
    card.append(el("span",{className:"weekly-state state-"+st,textContent:st}),title,meta);
    if(c.comment) card.append(el("p",{className:"weekly-comment",textContent:c.comment}));
    const status=el("p",{role:"status"}), actions=el("div",{className:"weekly-actions"});
    card.append(actions,status);
    const periodKey=periodOf(c,today);
    const mine=claim?{rankId:claim.rankId,sortKey:claim.finishedAt?weekly.sortKey(claim.score,claim.elapsedMs):NaN}:null;
    const resultButton=label=>{const b=el("button",{type:"button",className:"secondary-button",textContent:label});b.onclick=()=>{weeklyClose();showWeeklyResult(c,periodKey,{claim,progress:saved});};return b;};
    if(claim?.finishedAt) {
      card.append(el("p",{className:"weekly-done",textContent:"受験済み："+claim.score+" / "+claim.answered+"問正解 · "+weekly.time(claim.elapsedMs)}));
      actions.append(resultButton("結果・ランキング・解き直し"));
      return card;
    }
    if(claim && saved?.result && saved.rankId===claim.rankId) {
      // Finished on this device but the result did not reach the server: send the same values again.
      const resend=el("button",{type:"button",className:"primary-button",textContent:"結果を送信する"});
      resend.onclick=async()=>{resend.disabled=true;status.textContent="送信中…";
        const ok=await saveWeeklyResult(c,claimRefOf(c,user.uid,today),saved,periodKey);
        if(ok) weeklyStore(key,saved);
        status.textContent=ok?"結果を保存しました。":"送信できませんでした。通信を確認してください。";resend.disabled=false;
        if(ok&&live()) openWeeklyStudent(body,live);};
      actions.append(resend);
      status.textContent="結果が未送信です。";
      return card;
    }
    if(claim && (!saved || saved.rankId!==claim.rankId)) {
      card.append(el("p",{textContent:"別の端末で受験を開始しています。開始した端末で再開してください。"}));
      return card;
    }
    if(st!=="配信中" && !claim) {actions.append(resultButton("ランキングを見る"));return card;}
    const start=el("button",{type:"button",className:"primary-button",textContent:claim?"受験を再開する":"受験を始める"});
    start.onclick=()=>startWeekly(c,claim,saved,key,today,start,status,live);
    actions.append(start);
    return card;
  }
  async function startWeekly(c,claim,saved,key,today,button,status,live) {
    const user=cloudUser, current=session, seat=window.mathPracticeProfile?.number;
    const ref=claimRefOf(c,user.uid,today), resume=Boolean(claim);
    button.disabled=true;
    status.textContent="指定範囲の問題を読み込み中…";
    let release;
    try {
      release=await weeklyLock(key);
      let progress=saved, rows;
      if(resume){
        await weeklyPool(progress.scopes);
        rows=await bank.questions(progress.ids);
      } else {
        const scopes=c.scopes.map(k=>JSON.parse(k));
        const selected=weekly.draw(await weeklyPool(scopes),c.n,user.uid,today,c.id);
        rows=await bank.questions(selected.map(q=>q.id));
        if(!live()) return;
        progress={classId:c.classId,eventId:c.id,legacy:c.legacy,title:c.title,period:periodOf(c,today),day:today,rankId:crypto.randomUUID(),scopes,ids:rows.map(q=>q.id),index:0,
          limit:c.min*60000,lock:c.lock*1000,wrongLimit:c.wrongLimit,started:Date.now(),results:[],answered:false};
        weeklyStore(key,progress);
        status.textContent="受験を登録中…";
        const claimBody=c.legacy?{uid:user.uid,classId:c.classId,day:today,eventId:c.id,n:c.n,seat,rankId:progress.rankId,startedAt:weeklyStamp()}
          :{uid:user.uid,classId:c.classId,eventId:c.id,period:progress.period,day:today,n:c.n,seat,rankId:progress.rankId,startedAt:weeklyStamp(),...(c.wrongLimit?{wrongLimit:c.wrongLimit}:{})};
        claimMemory.delete(ref.id);
        try {await netRetry(()=>ref.set(claimBody));}
        catch(error) {
          // A retry after a lost acknowledgement is refused (create only): check whether the first one arrived.
          const stored=(await ref.get({source:"server"}).catch(()=>null))?.data();
          if(!(stored&&stored.rankId===progress.rankId)) {
            if(error.code==="permission-denied") throw Error("受験済み、配信変更、または利用権限が変わりました。閉じてから確認してください。");
            throw error;
          }
        }
      }
      if(!live()) return;
      weeklyRun={ref,session:current,key,progress,release,day:today,classId:c.classId,seat,challenge:c};
      release=null;
      reviewMode="weekly";
      reviewTags=new Map(rows.map(q=>[q.id,"weekly:"+c.id]));
      // Choice order from the day the attempt started (a period-long attempt resumed after midnight keeps its order).
      activeQuestions=rows.map(q=>weekly.permute(q,user.uid,progress.day??today,progress.eventId));
      activeIndex=progress.index;
      activeMaterial=data.materials.find(m=>m.id===activeQuestions[0].materialId);
      weeklyClose();
      const unlock=progress.unlock;
      renderQuestion();
      if(resume && Number.isFinite(unlock)) progress.unlock=unlock;
      setResults=progress.results;
      if(progress.answered){
        selectedChoice=progress.choice;answered=true;
        showAnswerFeedback(activeQuestions[activeIndex],selectedChoice===activeQuestions[activeIndex].answer);
      }
      saveWeeklyProgress(progress.answered);
      if(weekly.livesExhausted(c.wrongLimit,setResults)) {finishWeekly();return;}
      show("practice-view");
      weeklyTimer=setInterval(updateWeeklyClock,250);
      updateWeeklyClock();
    } catch(error) {
      if(live()) {status.textContent=error.message||"開始できませんでした。";button.disabled=false;}
    } finally {release?.();}
  }

  function updateWeeklyClock() {
    if(!weeklyRun || weeklyRun.session!==session || reviewMode!=="weekly") return;
    const now=Date.now(), progress=weeklyRun.progress, left=progress.limit-(now-progress.started);
    if(left<=0) {finishWeekly();return;}
    const locked=Math.max(0,Math.ceil((progress.unlock-now)/1000));
    clock.hidden=false;
    clock.textContent="残り "+Math.ceil(left/1000)+"秒"+(locked ? " · 回答まで "+locked+"秒" : "");
    if(!answered) $("check-answer").disabled=locked>0 || selectedChoice===null;
  }

  // Saves the result once (claim update + ranking entry in one batch). The values are fixed when the challenge
  // ends and kept on the device, so a resend after a lost connection sends exactly the same result; the claim can
  // be finished only once (Rules), and an unknown outcome is checked by reading the claim back.
  async function saveWeeklyResult(c,ref,progress,periodKey) {
    const r=progress.result;
    try {
      if(c.aggregateRanking){
        const uid=cloudUser.uid, member=aggregateMembers(c).doc(uid), proposed=crypto.randomUUID();
        await window.MathPracticeNet.timeout(cloud().runTransaction(async tx=>{
          const claim=await tx.get(ref);
          if(claim.data()?.finishedAt){if(claim.data().score!==r.score||claim.data().answered!==r.n)throw Error("different result");return;}
          const mapped=await tx.get(member),rankId=mapped.exists?mapped.data().rankId:proposed;
          const projection=aggregateScores(c).doc(rankId),old=await tx.get(projection);
          const next=weekly.nextAggregate(old.exists?old.data():null,r,periodKey);
          if(!mapped.exists)tx.set(member,{rankId});
          tx.set(projection,{...next,updatedAt:weeklyStamp()});
          tx.update(ref,{score:r.score,answered:r.n,elapsedMs:r.elapsedMs,finishedAt:weeklyStamp()});
          tx.set(scoresOf(c,periodKey).doc(progress.rankId),{seat:r.seat,score:r.score,n:r.total,elapsedMs:r.elapsedMs,sortKey:weekly.sortKey(r.score,r.elapsedMs)});
        }),20000);
      }else{
      const batch=cloud().batch();
      batch.update(ref,{score:r.score,answered:r.n,elapsedMs:r.elapsedMs,finishedAt:weeklyStamp()});
      if(c.legacy) batch.set(weeklyBoard(c.classId).doc(progress.rankId),{day:Number(periodKey),seat:r.seat,score:r.score,elapsedMs:r.elapsedMs});
      else batch.set(scoresOf(c,periodKey).doc(progress.rankId),{seat:r.seat,score:r.score,n:r.total,elapsedMs:r.elapsedMs,sortKey:weekly.sortKey(r.score,r.elapsedMs)});
      await window.MathPracticeNet.timeout(batch.commit(),20000);
      }
    } catch {
      const stored=(await ref.get({source:"server"}).catch(()=>null))?.data();
      if(!(stored?.finishedAt && stored.score===r.score && stored.answered===r.n)) return false;
    }
    progress.saved=true;
    window.MathPracticeFeed?.send(c,periodKey,progress.rankId,r);
    claimMemory.delete(ref.id);
    keepClaim(ref.id,cloudUser.uid,{rankId:progress.rankId,score:r.score,answered:r.n,n:r.total,elapsedMs:r.elapsedMs,finishedAt:Date.now()});
    return true;
  }

  function finishWeekly() {
    const run=weeklyRun;
    if(!run) return;
    weeklyRun=null;
    clearInterval(weeklyTimer);
    clock.hidden=true;
    const n=setResults.length, score=setResults.filter(row=>row.correct).length;
    const elapsedMs=Math.max(0,Math.min(run.progress.limit,Date.now()-run.progress.started));
    // Fixed now and stored on the device first: a closed tab or a lost connection resends the same values.
    run.progress.result={score,n,elapsedMs,total:run.progress.ids.length,seat:run.seat};
    run.progress.results=setResults.slice();
    weeklyStore(run.key,run.progress);
    renderStudent();
    show("student-view");
    showWeeklyResult(run.challenge,run.progress.period||String(run.day),{progress:run.progress,run});
  }

  // End screen (also opened later from the list): score, time, rank, podium and top 10, wrong answers (drawn when
  // opened), retry and the weak-point practice.
  function showWeeklyResult(c,periodKey,{claim=null,progress=null,run=null}) {
    const r=progress?.result&&(!claim||progress.rankId===claim.rankId)?progress.result
      :claim?.finishedAt?{score:claim.score,n:claim.answered,elapsedMs:claim.elapsedMs,total:claim.n}:null;
    const dialog=el("dialog",{className:"editor-dialog set-result weekly-finish"});
    const head=el("header",{},el("p",{textContent:"WEEKLY CHALLENGE"}),el("h2",{textContent:c.title}));
    const rankValue=el("strong",{textContent:"—"});
    const stats=el("div",{className:"weekly-finish-stats"});
    if(r) stats.append(
      el("div",{},el("small",{textContent:"正答数"}),el("strong",{textContent:r.score+" / "+(r.total||r.n)})),
      el("div",{},el("small",{textContent:"正答率"}),el("strong",{textContent:(r.n?Math.round(r.score/r.n*100):0)+"%"})),
      el("div",{},el("small",{textContent:"タイム"}),el("strong",{textContent:weekly.time(r.elapsedMs)})),
      el("div",{},el("small",{textContent:"順位"}),rankValue));
    const feedback=el("p",{role:"status"});
    const retrySave=el("button",{type:"button",className:"primary-button",textContent:"結果を再送",hidden:true});
    const close=()=>dialog.close();
    const home=el("button",{type:"button",className:"secondary-button",textContent:"ホームに戻る",onclick:close});
    dialog.append(head,stats);
    const badge=r&&window.MathPracticeGrade?.stamp(r.score,r.total||r.n);if(badge)dialog.append(badge);
    if(r && c.wrongLimit>0 && r.n-r.score>=c.wrongLimit) dialog.append(el("p",{className:"weekly-notice",textContent:"ライフがなくなったため終了しました（誤答 "+(r.n-r.score)+"回）。"}));
    dialog.append(feedback,retrySave);
    if(c.comment) dialog.append(el("p",{className:"weekly-comment",textContent:c.comment}));
    const mine=progress?.rankId||claim?.rankId?{rankId:progress?.rankId||claim?.rankId,sortKey:r?weekly.sortKey(r.score,r.elapsedMs):NaN}:null;
    const ranking=rankingBlock(c,periodKey,mine,board=>{rankValue.textContent=board.self?.rank?board.self.rank+"位":board.self?.over?board.self.over+"位より下":"—";});
    dialog.append(ranking.box);
    if(c.aggregateRanking)dialog.append(aggregateRankingPanel(c));
    const answers=weeklyAnswers(c,periodKey,progress);
    const wrong=wrongSection(c,answers);
    dialog.append(wrong.section,retryButtons(c,wrong,close),home);
    dialog.addEventListener("close",()=>{ranking.stop();dialog.remove();});
    document.body.append(dialog);dialog.showModal();
    const save=async()=>{
      if(!run){ranking.load();return;}
      if(run.session!==session){run.release();return;}
      retrySave.hidden=true;feedback.textContent="結果を保存中…";
      const ok=await saveWeeklyResult(c,run.ref,run.progress,periodKey);
      if(ok) {weeklyStore(run.key,run.progress);feedback.textContent="結果を保存しました。";weeklyStatusFor("result");ranking.load();}
      else {feedback.textContent="結果を保存できませんでした。この端末に保存済みです。通信が戻ると自動で再送します。";retrySave.hidden=false;}
      run.release();
    };
    retrySave.onclick=save;
    if(run) {
      const onOnline=()=>{if(!dialog.open){window.removeEventListener("online",onOnline);return;}if(!run.progress.saved)save();};
      window.addEventListener("online",onOnline);
    }
    save();
  }

  async function weeklyOpen(eventOrId) {
    const focusId=typeof eventOrId==="string"?eventOrId:null;
    if(!cloudReady || weeklyDialog.open) return;
    const current=session, reader=bank;
    const teacher=["teacher","admin"].includes(cloudRole);
    weeklyDialog.innerHTML='<button type="button" class="back-link" data-close>閉じる</button><h2>Weekly Challenge</h2><div data-body></div>';
    weeklyDialog.querySelector("[data-close]").onclick=weeklyClose;
    const body=weeklyDialog.querySelector("[data-body]");
    const live=()=>current===session && reader===bank && body.isConnected && weeklyDialog.open;
    body.textContent="読み込み中…";
    weeklyDialog.showModal();
    try {
      if(!teacher) {await openWeeklyStudent(body,live,focusId);return;}
      const classes=await weeklyClasses();
      if(live()) teacherWeekly(body,classes,live);
    } catch(error) {
      if(live()) body.textContent=error?.code==="permission-denied"
        ? "Weekly Challenge は現在利用できません（管理者がシステム設定で有効にすると使えます）。"
        : "Weeklyを読み込めません。接続と利用権限を確認してください。";
    }
  }

  // ---- Teacher: delivered challenges (with their ranking) first, then a new delivery ----
  function teacherWeekly(body,classes,live) {
    body.replaceChildren();
    const tabs=el("div",{className:"weekly-tabs"});
    const listTab=el("button",{type:"button",className:"is-active",textContent:"配信中の課題・ランキング"});
    const newTab=el("button",{type:"button",textContent:"新しく配信する"});
    tabs.append(listTab,newTab);
    const pane=el("div"), notice=el("p",{role:"status",className:"weekly-notice"});
    body.append(tabs,notice,pane);
    let poolPromise=null;
    const select=(tab)=>{for(const b of [listTab,newTab]) b.classList.toggle("is-active",b===tab);};
    listTab.onclick=()=>{select(listTab);teacherList(pane,classes,live);};
    const delivered=message=>{notice.textContent=message;listTab.onclick();};
    newTab.onclick=async()=>{
      select(newTab);pane.textContent="教材を読み込み中…";
      try {
        const {rows:pool,failed}=await (poolPromise??=weekly.loadPool(bank,data.materials,{allowPartial:true,normalizeSubject}));
        if(failed.length) poolPromise=null; // Reopening the tab retries only the previously failed catalog reads.
        if(live()&&newTab.classList.contains("is-active")) {
          if(!pool.length) {
            pane.textContent=failed.length?"教材を取得できませんでした。「新しく配信する」を押すと再試行できます。":"公開中の出題可能な教材がありません。教材の公開状態を確認してください。";
            poolPromise=null;
            return;
          }
          notice.textContent=failed.length?failed.length+"件の教材を取得できませんでした。読み込めた教材から配信できます。再取得は「新しく配信する」を押してください。":"";
          configureWeekly(pane,pool,classes,live,delivered);
        }
      } catch(error) {
        poolPromise=null;
        if(live()&&newTab.classList.contains("is-active")) pane.textContent=(error.code==="permission-denied"?"教材の閲覧権限がありません。":error.code==="catalog-not-found"?"公開教材の目録が見つかりません。":"教材目録を取得できませんでした。")+"「新しく配信する」を押すと再試行できます。";
      }
    };
    listTab.onclick();
  }
  function teacherList(pane,classes,live) {
    pane.replaceChildren();
    if(!classes.length) {pane.append("配信可能な授業集団がありません。担当設定と利用状態を確認してください。");return;}
    const pick=el("select",{});
    for(const c of classes) pick.add(new Option(c.name,c.id));
    const preferred=window.MathPracticeStaff?.classId?.();
    if(classes.some(c=>c.id===preferred)) pick.value=preferred;
    const list=el("div",{className:"weekly-list"}), status=el("p",{role:"status"});
    pane.append(el("label",{className:"weekly-class-pick"},"授業集団 ",pick),status,list);
    let token=0;
    const load=async()=>{
      const mine=++token, classId=pick.value;
      list.replaceChildren();status.textContent="読み込み中…";
      try {
        const rows=await weeklyChallenges(classId,{all:true,fresh:true});
        if(!live()||mine!==token) return;
        status.textContent=rows.length?"":"この授業集団への配信はありません。「新しく配信する」から作成できます。";
        for(const c of rows) list.append(teacherCard(c,live,load));
      } catch {if(live()&&mine===token) status.textContent="配信を確認できません。";}
    };
    pick.onchange=load;load();
  }
  function teacherCard(c,live,reload) {
    const st=weekly.state(c);
    const card=el("article",{className:"weekly-card"});
    card.append(el("span",{className:"weekly-state state-"+st,textContent:st}),el("h3",{textContent:c.title}),
      el("p",{className:"weekly-meta",textContent:c.n+"問・"+c.min+"分・回答ロック"+c.lock+"秒・"+weekly.lifeLabel(c.wrongLimit)+"・"+(c.attempts==="once"?"期間中1回":"1日1回")+"・"+weeklyTime(c.from)+"〜"+weeklyTime(c.endedAt||c.until-60000)}));
    if(c.comment) card.append(el("p",{className:"weekly-comment",textContent:c.comment}));
    const actions=el("div",{className:"weekly-actions"}), status=el("p",{role:"status"}), panel=el("div");
    const rankingButton=el("button",{type:"button",className:"primary-button compact",textContent:"ランキング・参加状況"});
    rankingButton.onclick=()=>{if(panel.childElementCount){panel.replaceChildren();return;}teacherRanking(panel,c,live);};
    actions.append(rankingButton);
    if(st!=="終了") {
      if(!c.legacy) {
        const edit=el("button",{type:"button",className:"secondary-button compact",textContent:"タイトル・コメント・終了日"});
        edit.onclick=()=>editChallenge(card,c,status,reload);
        actions.append(edit);
      }
      const end=el("button",{type:"button",className:"secondary-button compact",textContent:"配信を終了する"});
      end.onclick=async()=>{
        if(!confirm("「"+c.title+"」の配信を終了します（受験済みの結果とランキングは残ります）。よろしいですか？")) return;
        end.disabled=true;
        try {
          if(c.legacy) await weeklyEvent(c.classId).delete();
          else await window.MathPracticeFeed.change(c.classId,"weekly",b=>b.update(weeklyEvents(c.classId).doc(c.id),{endedAt:weeklyStamp(),updatedAt:weeklyStamp(),updatedBy:cloudUser.uid}));
          if(live()) {status.textContent="配信を終了しました。";reload();}
        } catch {if(live()) {status.textContent="配信を終了できません（権限・Rules を確認してください）。";end.disabled=false;}}
      };
      actions.append(end);
    }
    card.append(actions,status,panel);
    return card;
  }
  function editChallenge(card,c,status,reload) {
    if(card.querySelector(".weekly-edit")) return;
    const form=el("form",{className:"weekly-edit"});
    const title=el("input",{maxLength:weekly.TITLE_MAX,value:c.title,required:true});
    const comment=el("textarea",{maxLength:weekly.COMMENT_MAX,value:c.comment,rows:3});
    const end=el("input",{type:"date",value:weekly.dateKey(c.until-1)});
    form.append(el("label",{},"タイトル",title),el("label",{},"先生からのコメント",comment),el("label",{},"終了日",end),
      el("button",{type:"submit",className:"primary-button compact",textContent:"保存"}));
    form.onsubmit=async e=>{
      e.preventDefault();
      const until=weekly.startOf(end.value)+weekly.DAY;
      const next={...c,title:weekly.clean(title.value,weekly.TITLE_MAX),comment:weekly.cleanComment(comment.value),until};
      const problems=weekly.validateEvent({...next,scopes:c.scopes});
      if(problems.length) {status.textContent="確認してください："+problems.join("、");return;}
      try {
        await window.MathPracticeFeed.change(c.classId,"weekly",b=>b.update(weeklyEvents(c.classId).doc(c.id),{title:next.title,comment:next.comment,until:firebase.firestore.Timestamp.fromMillis(until),updatedAt:weeklyStamp(),updatedBy:cloudUser.uid}));
        status.textContent="保存しました。";reload();
      } catch {status.textContent="保存できません（権限・期間を確認してください）。";}
    };
    card.append(form);
  }
  // Teacher ranking of one challenge: participants, finished, in progress, average accuracy, then every finished
  // student by rank (number, name, correct answers, accuracy, time). One bounded live query (the class's claims
  // of the period, at most 200) while the panel is open.
  function teacherRanking(panel,c,live) {
    panel.replaceChildren();
    const today=weekly.day();
    const head=el("div",{className:"weekly-ranking-head"});
    const day=el("input",{type:"date",value:weekly.dateKey(),hidden:c.attempts==="once"});
    const stamp=el("small",{className:"weekly-updated",textContent:"未取得"});
    const button=el("button",{type:"button",className:"secondary-button compact",textContent:"更新"});
    head.append(el("h3",{textContent:"ランキング・参加状況"}),day,stamp,button);
    const kpis=el("div",{className:"weekly-kpis"}), area=el("div",{className:"weekly-teacher-board"});
    panel.append(head,kpis,area);
    if(c.aggregateRanking)panel.append(aggregateRankingPanel(c));
    // A live query for 15 minutes while the panel is on screen: each attempt is read once, then only its changes.
    const query=()=>{
      const dayNumber=c.attempts==="once"?today:Math.floor((weekly.startOf(day.value)+32400000)/weekly.DAY);
      return c.legacy?cloud().collection("mpWeeklyDaily").where("classId","==",c.classId).where("day","==",dayNumber).limit(100)
        :cloud().collection("mpWeeklyClaims").where("classId","==",c.classId).where("eventId","==",c.id).where("period","==",periodOf(c,dayNumber)).limit(200);
    };
    const draw=docs=>{
      if(!panel.isConnected) return;
      const rows=docs.map(d=>d.data()).filter(r=>!c.legacy||r.eventId===c.id);
      const s=weekly.summary(rows);
      kpis.replaceChildren(...[["参加",s.participants+"人"],["終了",s.finished+"人"],["受験中",s.inProgress+"人"],
        ["平均正答率",s.averageRate===null?"—":s.averageRate+"%"],["平均正答数",s.averageScore===null?"—":s.averageScore+"問"]]
        .map(([k,v])=>el("div",{},el("small",{textContent:k}),el("strong",{textContent:v}))));
      area.replaceChildren();
      if(!s.ranking.length) area.append(el("p",{textContent:"まだ終了した生徒はいません。"}));
      else {
        const table=el("table",{className:"weekly-rank-table"});
        table.innerHTML="<thead><tr><th>順位</th><th>番号</th><th>氏名</th><th>正答数</th><th>正答率</th><th>タイム</th></tr></thead>";
        const tb=el("tbody");
        for(const row of s.ranking) {
          const tr=el("tr",{className:row.rank<=3?"rank-top":""});
          for(const v of [row.rank+"位",row.seat+"番",window.MathPracticeStaff?.nameOf?.(row.uid)||"",row.score+" / "+row.n,
            (row.n?Math.round(row.score/row.n*100):0)+"%",weekly.time(row.elapsedMs)]) tr.append(el("td",{textContent:v}));
          tb.append(tr);
        }
        table.append(tb);area.append(table);
      }
      stamp.textContent=weeklyClock()+" 更新";
    };
    if(window.MathPracticeFeatures?.lightRanking===true&&!c.legacy) {
      let manual=null;
      const start=()=>{
        manual?.stop();const dayKey=c.attempts==="once"?"all":day.value;
        manual=manualRanking({key:["staff",cloudUser?.uid,c.classId,c.id,dayKey].join(":"),button,stamp,
          shown:()=>panel.isConnected&&live()&&dayKey===(c.attempts==="once"?"all":day.value),
          read:async()=>(await netRetry(()=>query().get({source:"server"}))).docs.map(d=>d.data()),
          show:rows=>{const at=stamp.textContent;draw(rows.map(row=>({data:()=>row})));stamp.textContent=at;}});
        manual.open();
      };
      day.onchange=start;start();return;
    }
    const watch=weekly.live(()=>watchQuery(query(),draw,()=>{watch.close();if(panel.isConnected) stamp.textContent="取得できませんでした（更新で再試行）";}),
      {life:900000,visible:()=>document.visibilityState==="visible",shown:()=>panel.isConnected&&panel.childElementCount>0&&live()});
    const load=()=>{if(!panel.isConnected||!live()) return;stamp.textContent="更新中…";watch.open();};
    button.onclick=()=>{if(watch.active&&stamp.textContent.endsWith("更新")) stamp.textContent=weeklyClock()+" 更新";else load();};
    day.onchange=load;
    load();
  }

  function configureWeekly(body,pool,classes,live,done) {
    body.innerHTML='<div class="weekly-builder"><section class="weekly-section"><h3>01　タイトル・コメント</h3><div class="weekly-fields weekly-text-fields">'+
      '<label>タイトル <input data-title maxlength="'+weekly.TITLE_MAX+'" placeholder="例：第3週 確率チャレンジ"></label>'+
      '<label>先生からのコメント（任意） <textarea data-comment rows="3" maxlength="'+weekly.COMMENT_MAX+'" placeholder="例：条件付き確率を中心に出題します。終わったら間違えた問題を解き直そう！"></textarea></label></div></section>'+
      '<section class="weekly-section"><h3>02　配信先の授業集団</h3><div data-destinations class="weekly-options"></div></section><section class="weekly-section"><h3>03　出題範囲</h3><p class="weekly-hint">科目・章を切り替えても選択は保持されます。</p><div class="weekly-fields"><label>科目 <select data-subject></select></label><label>章 <select data-chapter></select></label></div><div data-units class="weekly-options"></div><ul data-ranges aria-label="選択した出題範囲"></ul></section><section class="weekly-section"><h3>04　出題設定</h3><div class="weekly-fields">'+
      '<label>出題数 <select data-count><option>10</option><option>30</option><option>50</option></select></label>'+
      '<label>制限時間（分） <input type="number" min="1" max="180" value="10" data-min></label>'+
      '<label>回答ロック（秒） <select data-lock><option>5</option><option>10</option></select></label>'+
      '<label>誤答ライフ <select data-wrong-limit></select></label>'+
      '<label>受験回数 <select data-attempts><option value="daily">1日1回</option><option value="once">期間中1回</option></select></label>'+
      '<label>開始日 <input type="date" data-start></label><label>終了日 <input type="date" data-end></label></div></section>'+
      '<p role="status" class="weekly-summary"></p><button type="button" class="primary-button weekly-preview-button" data-preview>出題を確認する</button><div data-preview-output></div></div>';
    const find=name=>body.querySelector("[data-"+name+"]");
    const status=body.querySelector("[role=status]"), ranges=new Set();
    const options=(select,items)=>select.replaceChildren(...items.map(([value,label])=>new Option(label,value)));
    // Textbook order; the saved range keys themselves (subject, material, chapter, section, subunit) stay as they are.
    const firsts=new Map();for(const q of courses.sorted(pool)){const k=weekly.scope(q);if(!firsts.has(k))firsts.set(k,q);}
    const keys=[...firsts].map(([value,q])=>({value,parts:JSON.parse(value),section:courses.classify(q).section}));
    const subject=find("subject"), chapter=find("chapter");
    const updateUnits=()=>{
      const box=find("units");box.replaceChildren();
      const rows=keys.filter(k=>k.parts[0]===subject.value&&k.parts[2]===chapter.value);
      // Materials of several levels share unit names: say which level each box is.
      const levels=new Set(rows.map(k=>k.parts[1])).size>1, level=k=>{const m=data.materials.find(m=>m.id===k.parts[1]);return levels&&m?"（"+levelLabels[materialLevel(m)]+"）":"";};
      for(const section of [...new Set(rows.map(k=>k.section))]){
        const group=rows.filter(k=>k.section===section), heading=document.createElement("div");
        heading.className="weekly-unit-heading";const title=document.createElement("strong");title.textContent=section||"単元";
        const all=document.createElement("button");all.type="button";all.className="weekly-select-all";all.textContent=group.every(k=>ranges.has(k.value))?"選択解除":"すべて選択";
        all.onclick=()=>{const clear=group.every(k=>ranges.has(k.value));for(const k of group){if(clear)ranges.delete(k.value);else ranges.add(k.value);}updateUnits();showRanges();};
        heading.append(title,all);box.append(heading);
        for(const k of group){const label=document.createElement("label"),cb=document.createElement("input");label.className="weekly-option";cb.type="checkbox";cb.value=k.value;cb.checked=ranges.has(k.value);cb.onchange=()=>{if(cb.checked)ranges.add(k.value);else ranges.delete(k.value);all.textContent=group.every(k=>ranges.has(k.value))?"選択解除":"すべて選択";showRanges();};label.append(cb,(k.parts[4]||section)+level(k));box.append(label);}
      }
    };
    const updateChapters=()=>{
      options(chapter,[...new Set(keys.filter(k=>k.parts[0]===subject.value).map(k=>k.parts[2]))].map(v=>[v,v]));
      updateUnits();
    };
    options(subject,[...new Set(keys.map(k=>k.parts[0]))].map(v=>[v,v]));
    if([...subject.options].some(o=>o.value==="数学Ⅱ")) subject.value="数学Ⅱ";
    const preferredClass=window.MathPracticeStaff?.classId?.();
    const destinations=find("destinations");
    for(const c of classes){const label=document.createElement("label"),cb=document.createElement("input");cb.type="checkbox";cb.value=c.id;cb.checked=c.id===preferredClass||classes.length===1;label.className="weekly-option";label.append(cb,c.name);destinations.append(label);}
    if(!classes.length)destinations.append("配信可能な授業集団がありません。担当設定と利用状態を確認してください。");
    const chosen=()=>classes.filter(c=>[...destinations.querySelectorAll("input:checked")].some(e=>e.value===c.id));
    find("start").value=find("end").value=weekly.dateKey();
    const updateLifeOptions=()=>{
      const select=find("wrong-limit"), n=Number(find("count").value);
      const previous=select.value===""?2:Number(select.value);
      options(select,Array.from({length:n+1},(_,i)=>[String(i),i===0?"無制限":i+"回"]));
      select.value=String(Math.min(previous,n));
    };
    updateLifeOptions();
    find("count").addEventListener("change",updateLifeOptions);
    subject.onchange=updateChapters;chapter.onchange=updateUnits;updateChapters();
    const selected=()=>pool.filter(q=>ranges.has(weekly.scope(q)));
    function showRanges(){
      find("preview-output").replaceChildren();
      find("ranges").replaceChildren(...[...ranges].map(key=>{
        const row=document.createElement("li"),remove=document.createElement("button");
        remove.type="button";remove.textContent="解除";
        remove.onclick=()=>{ranges.delete(key);updateUnits();showRanges();};
        const parts=JSON.parse(key);row.append(parts[0]+" / "+parts[4]+" ",remove);
        return row;
      }));
      status.textContent=chosen().length+"集団 ・ "+ranges.size+"単元 ・ 公開問題 "+selected().length+"問";
    }
    find("preview").onclick=async()=>{
      const n=Number(find("count").value), min=Number(find("min").value), lock=Number(find("lock").value), attempts=find("attempts").value;
      const wrongLimit=find("wrong-limit").value===""?NaN:Number(find("wrong-limit").value);
      const start=find("start").value,end=find("end").value;
      const targets=chosen();
      const rows=selected(), output=find("preview-output");
      output.replaceChildren();
      const title=weekly.clean(find("title").value,weekly.TITLE_MAX), comment=weekly.cleanComment(find("comment").value);
      const from=start?weekly.startOf(start):NaN, until=end?weekly.startOf(end)+weekly.DAY:NaN;
      const problems=weekly.validateEvent({title,comment,scopes:[...ranges],n,min,lock,attempts,wrongLimit,from,until});
      if(!targets.length) problems.unshift("配信先");
      if(problems.length) {status.textContent="確認してください："+problems.join("、");return;}
      if(rows.length<n) {status.textContent="範囲内は "+rows.length+"問です。範囲または出題数を変更してください。";return;}
      find("preview").disabled=true;
      try {
        const sample=weekly.draw(rows,n,"preview",weekly.day(),title);
        const questions=await bank.questions(sample.map(q=>q.id));
        if(!live()) return;
        const heading=document.createElement("h3"), list=document.createElement("ol"), publish=document.createElement("button");
        heading.textContent="「"+title+"」 "+targets.map(c=>c.name).join("、")+" · "+n+"問 · "+min+"分 · 回答ロック "+lock+"秒 · "+weekly.lifeLabel(wrongLimit)+" · "+(attempts==="once"?"期間中1回":"1日1回")+" · "+start+"〜"+end;
        for(const q of questions){
          const row=document.createElement("li");
          row.innerHTML=richHTML(q,q.text);
          list.append(row);
        }
        publish.type="button";publish.className="primary-button";publish.textContent="選択した授業集団へ配信";
        publish.onclick=async()=>{
          if(!live()) return;
          publish.disabled=true;
          try {
            // A new challenge per class (its own ID): other challenges of the class keep running.
            const flag=await cloud().collection("mpSettings").doc("weeklyRelease").get({source:"server"});
            const aggregateRanking=flag.data()?.aggregateRanking===true;
            const batch=cloud().batch();
            for(const cls of targets) batch.set(weeklyEvents(cls.id).doc(crypto.randomUUID()),{title,comment,scopes:[...ranges],n,min,lock,attempts,...(wrongLimit?{wrongLimit}:{}),...(aggregateRanking?{aggregateRanking:true}:{}),
              from:firebase.firestore.Timestamp.fromMillis(from),until:firebase.firestore.Timestamp.fromMillis(until),
              createdAt:weeklyStamp(),updatedAt:weeklyStamp(),updatedBy:cloudUser.uid});
            for(const cls of targets) window.MathPracticeFeed.touch(batch,cls.id,"weekly");
            await batch.commit();
            if(live()) {status.textContent=targets.length+"授業集団に配信しました。";done?.("「"+title+"」を"+targets.length+"授業集団に配信しました。");}
          }
          catch {if(live()) {status.textContent="配信できません。クラスと権限を確認してください。";publish.disabled=false;}}
        };
        output.append(heading,list,publish);
        status.textContent="出題例です。生徒ごと・受験日ごとに問題が変わります。";
      } catch {if(live()) status.textContent="指定範囲の問題を取得できません。";}
      finally {find("preview").disabled=false;}
    };
    destinations.addEventListener("change",showRanges);for(const name of ["count","min","lock","wrong-limit","start","end"])find(name).addEventListener("change",showRanges);showRanges();
  }
  // Weekly is offered everywhere; whether it may be used is decided by the Rules (mpSettings/weeklyRelease).
  const weeklyAvailable=true;
  let weeklyState=null, weeklyStateKey="";
  // Student home: one entry per running challenge (未受験 / 受験中 / 受験済み), read once a day per session:
  // the class's running challenges (one query) and the student's claim of each.
  function weeklyStatusFrom(challenges,claims) {
    const now=Date.now();
    const list=challenges.map((c,i)=>{
      const claim=claims[i];
      if(claim?.finishedAt) return {id:c.id,title:c.title,state:"受験済み",score:claim.score,n:claim.answered};
      if(claim) return {id:c.id,title:c.title,state:"受験中"};
      if(!c.endedAt&&now>=c.from&&now<c.until) return {id:c.id,title:c.title,state:"未受験",n:c.n,min:c.min,attempts:c.attempts};
      return null;
    }).filter(Boolean);
    const first=list.find(x=>x.state==="未受験")||list.find(x=>x.state==="受験中")||list[0];
    weeklyState=first?{...first,list}:{state:"配信なし",list:[]};
    window.dispatchEvent(new Event("mathpractice-weekly-status"));
    return weeklyState;
  }
  async function weeklyStatusFor(force){
    const classId=window.mathPracticeProfile?.classId, uid=cloudUser?.uid;
    if(preview) return weeklyState={state:"教員の試用",list:[]};
    if(cloudRole!=="student"||!classId||!uid) return null;
    const current=session, day=weekly.day(), key=uid+":"+classId+":"+day;
    if(!force&&weeklyStateKey===key&&weeklyState) return weeklyState;
    weeklyStateKey=key;weeklyState={state:"確認中",list:[]};
    try {
      const challenges=(await weeklyChallenges(classId,force==="result"?{maxAge:Infinity}:{fresh:Boolean(force)})).filter(c=>!c.endedAt&&c.from<=Date.now());
      const claims=await Promise.all(challenges.map(c=>claimOf(c,uid,day,{fresh:Boolean(force)})));
      if(current!==session)return null;
      return weeklyStatusFrom(challenges,claims);
    } catch(error) {if(current!==session)return null;weeklyState={state:error?.code==="permission-denied"?"準備中":"未確認",list:[]};}
    window.dispatchEvent(new Event("mathpractice-weekly-status"));
    return weeklyState;
  }
  window.MathPracticeWeeklyStatus={get:()=>weeklyState,refresh:weeklyStatusFor,open:weeklyOpen};
  document.querySelectorAll(".material-card").forEach(card=>{
    if(card.querySelector("h3")?.textContent!=="ウィークリーチャレンジ") return;
    if(!weeklyAvailable) return;
    const tag=card.querySelector(".material-tag");
    if(tag) tag.textContent="配信確認中";
    const button=card.querySelector("button");
    if(!button) return;
    button.disabled=false;
    button.textContent=card.closest("#student-view")?"チャレンジ一覧を見る":"配信・ランキング";
    button.onclick=weeklyOpen;
  });
  save();

// Recent weak-unit overview; no destructive history migration.
const weakOverview=document.createElement("section");weakOverview.className="panel learning-progress-card";weakOverview.style.cssText="padding:16px;margin:12px 0";$("student-history").closest("details").before(weakOverview);
function renderWeakOverview(){
 const cutoff=new Date(today()+"T00:00:00Z");cutoff.setUTCDate(cutoff.getUTCDate()-13);const from=cutoff.toISOString().slice(0,10);
 const own=data.history.filter(h=>h.uid===cloudUser?.uid),recent=own.filter(h=>h.date>=from&&h.date<=today()),groups=new Map();
 const free=own.filter(h=>!h.practiceMode||h.practiceMode==="normal");
 const aggregate=window.MathPracticeAggregate?.aggregate(own)[0];
 const week=new Date(today()+"T00:00:00Z");week.setUTCDate(week.getUTCDate()-((week.getUTCDay()+6)%7));const weekStart=week.toISOString().slice(0,10);
 for(const h of recent){const k=JSON.stringify([h.subject,h.chapter,h.section,h.subunit]);const g=groups.get(k)||{n:0,c:0};g.n++;g.c+=h.correct?1:0;groups.set(k,g);}
 weakOverview.replaceChildren();const title=document.createElement("h3");title.textContent="フリー演習・苦手演習の進捗";weakOverview.append(title);const counts=document.createElement("div");counts.className="learning-progress-metrics";for(const [label,n] of [["今日",aggregate?.days[today()]?.free??0],["今週",Object.entries(aggregate?.days||{}).filter(([d])=>d>=weekStart&&d<=today()).reduce((n,[,v])=>n+v.free,0)],["累計",(aggregate?.total.free??0)+(learning?.sum.free||0)]]) { const item=document.createElement("div");item.innerHTML='<small>'+label+'</small><strong>'+n+'<span> 問</span></strong>';counts.append(item); }weakOverview.append(counts);
 const w=weakOptions(),seen=new Set();for(const g of w.ranked){if(seen.has(g.name))continue;seen.add(g.name);const p=document.createElement("p");p.textContent=g.name+"：克服進捗 "+g.progress+"/3日";weakOverview.append(p);if(seen.size===3)break;}
 if(!seen.size){const p=document.createElement("p");p.textContent="現在、苦手演習の対象はありません。";weakOverview.append(p);}
}
const rsWeakOverview=renderStudent;
// Read-only view for the dashboards (dashboard.js): figures only, no writes.
window.MathPracticeApp={
  dailyCount:()=>cloudReady&&["teacher","admin"].includes(cloudRole)?data.materials.filter(m=>m.published&&m.dailyChallenge?.enabled).length:null,
  // Totals of closed months, which ownHistory no longer holds.
  pastTotals:()=>learning?.sum||{n:0,c:0,free:0},
  ownHistory:()=>data.history.filter(h=>h.uid===cloudUser?.uid),
  dailyOptions:()=>cloudRole==="student"?dailyOptions().map(x=>({id:x.m.id,title:x.m.title,count:Math.min(x.qs.length,x.m.dailyChallenge?.count||5),done:data.history.some(h=>h.uid===cloudUser?.uid&&h.date===today()&&h.practiceMode==="daily5"&&h.materialId===x.m.id)})):[],
  openDaily:id=>launchDaily?.(id),
  today,
  // Growth and missions (growth/): what is already loaded. No extra reads.
  questions:()=>data.questions.map(q=>({id:q.id,subject:q.subject,materialId:q.materialId,chapter:q.chapter,section:q.section,subunit:q.subunit,kind:q.kind,published:q.published})),
  levelOf:id=>materialLevel(data.materials.find(m=>m.id===id)),
  unitName:reviewedUnit,
  historySince:()=>learning?.through||historyThrough||"",
  startSet:qs=>preview||cloudRole!=="student"?false:startReview(qs,"normal"),
  currentQuestion:()=>activeQuestions?.[activeIndex]?.id||"",
  startExam:async(qs,tag,save)=>{if(preview||cloudRole!=="student")return false;const ok=await startReview(qs,"exam",new Map(qs.map(q=>[q.id,tag])));if(ok)examCompletion=save;return ok;},
  // 5min Review「教材から作成」(review-studio.js): the session's question catalog (content-addressed, cached on the
  // device) and the material list already loaded at sign-in. No extra reads.
  bank:()=>cloudReady?bank:null,
  materials:()=>cloudReady?data.materials.filter(m=>["teacher","admin"].includes(cloudRole)||m.published).map(m=>({id:m.id,title:m.title||m.id,subject:m.subject||"",published:Boolean(m.published)})):[]
};
renderStudent=function(){
  rsWeakOverview();
  if (cloudRole !== "student") return;
  renderWeakOverview();
  window.MathPracticeDashboard?.renderStudentHome();
  window.MathPracticeExamPlan?.renderCard();
  window.MathPracticeGrowthApp?.render();
  renderAdaptiveHome();
  const visible = data.materials.filter(m=>m.published);
  const historyMaterials = new Set(data.history.filter(h=>h.uid===cloudUser?.uid).map(h=>h.materialId || null).concat([...learning?.materials||[]]));
  const historyScope = visible.filter(m=>historyMaterials.has(m.id) || historyMaterials.has(null));
  const modeScopes = [
    ["間隔反復トレーニング",historyScope],["今日の解き直し",historyScope],["今日の苦手克服",historyScope],
    ["授業前5分チャレンジ",visible.filter(m=>m.dailyChallenge?.enabled)],
    ["単元確認テスト",visible.filter(m=>m.unitTest?.enabled)]
  ];
  for (const [name,scope] of modeScopes) {
    const button = reviewCard(name)?.querySelector("button"), missing = missingCatalog(scope);
    if (!button || !missing.length) continue;
    button.disabled = false;
    button.textContent = "対象教材を読み込む";
    button.onclick = async () => { if (await prepareCatalog(button,missing)) renderStudent(); };
  }
};
})();
