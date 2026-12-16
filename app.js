(() => {
  const textbookMap={"和の法則・積の法則":"場合の数","円順列・重複順列":"順列","同じものを含む順列":"組合せ","和事象・排反事象":"確率の基本性質","余事象の確率":"確率の基本性質","独立な試行":"独立な試行と確率","反復試行の確率":"独立な試行と確率"};const textbookUnit=u=>Object.prototype.hasOwnProperty.call(textbookMap,u)?textbookMap[u]:u;
  const reviewedIds=new Set(["28(1)","28(2)","29(1)","29(2)","30(1)","30(2)","31"]);const reviewedUnit=(q,u)=>reviewedIds.has(q.originalId||String(q.questionId||q.id||"").match(/^qs035-(.+)-\d+$/)?.[1])&&(!q.materialId||q.materialId==="qs035-probability")?"事象と確率":textbookUnit(u);
  const STORE = "bb-math-practice-v01";
  const today = () => new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Tokyo"});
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

  // Overlap when resuming from the on-device cache, so records committed around the boundary are not missed.
  const HISTORY_OVERLAP_MS = 5 * 60 * 1000;
  function hydrateHistory() {
    const cache = window.MathPracticeHistoryCache;
    if (historyInitialized || !cache || !cloudUser) return;
    const {rows, cursor} = cache.load(cloudUser.uid);
    if (!rows.length || cursor === null) return;
    for (const row of rows) studentHistory.set(row.id, {...row, subunit:reviewedUnit(row,row.subunit),
      questionText: row.problemNumber || row.questionId || ""});
    historyCursor = firebase.firestore.Timestamp.fromMillis(Math.max(0, cursor - HISTORY_OVERLAP_MS));
    historyInitialized = true;
  }
  function persistHistory() {
    if (cloudRole === "student" && cloudUser && !preview) window.MathPracticeHistoryCache?.save(cloudUser.uid,
      [...studentHistory.values()].filter(row => !row.pending && !row.localTime));
  }
  async function historySnapshot(db, staff) {
    const attempts = db.collection("mathPracticeAttempts");
    if (staff || preview) return [];
    hydrateHistory();
    const owned = attempts.where("uid", "==", cloudUser.uid);
    if (historyInitialized && historyCursor && historyIndexAvailable) {
      // Inclusive boundary avoids losing records sharing the last server timestamp.
      try {
        return (await owned.where("createdAt", ">=", historyCursor).get({source:"server"})).docs;
      } catch (error) {
        if (error.code !== "failed-precondition") throw error;
        // Some projects have not yet configured the composite index.
        historyIndexAvailable = false;
      }
    }
    return (await owned.get({source:"server"})).docs;
  }
  let cloudUser = null, cloudRole = "student", cloudReady = false;
  const cloud = () => window.mathPracticeFirebase?.db;
  async function loadCloudData() {
    const db = cloud(); if (!db || !cloudUser) return;
    const current = ++loadVersion;
    try {
      const staff = ["teacher","admin"].includes(cloudRole);
      const materialQuery = staff ? db.collection("mathPracticeMaterials") : db.collection("mathPracticeMaterials").where("published", "==", true);
      const questions = staff ? Promise.resolve([]) : bank.open().catch(() => null);
      const [materialsSnap, catalog, historyDocs] = await Promise.all([
        materialQuery.get({source:"server"}), questions, historySnapshot(db, staff)
      ]);
      if (current !== loadVersion) return;
      data.materials = materialsSnap.docs.map(d => {const m={id:d.id,...d.data()};for(const k of ["dailyChallenge","unitTest"]){if(Array.isArray(m[k]?.units))m[k]={...m[k],units:[...new Set(m[k].units.map(textbookUnit))]};}return m;});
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
      if (cloudRole === "student") renderStudent();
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
  async function writeCloud(collection,id,payload) { const db=cloud(); if(!db||!cloudUser||!cloudReady)throw new Error("未接続"); await db.collection(collection).doc(id).set(payload,{merge:true}); setCloudStatus("Firebase保存済み"); }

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
  function show(view) {
    if(view!=="practice-view" && weeklyRun) {weeklyRun.release();weeklyRun=null;clearInterval(weeklyTimer);clock.hidden=true;}
    if (view !== "practice-view") { pendingAnswer = null; practiceVersion++; if (outbox?.count()) syncAnswers({all:true}); }
    ["welcome-view","student-view","teacher-view","teacher-home-view","practice-view"].forEach(id => $(id).classList.toggle("hidden", id !== view));
    window.scrollTo({ top: 0, behavior: view === "practice-view" || matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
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
      return '<article class="material-card"><span class="material-tag">' + escapeHTML(m.unit) + '</span><h3>' + escapeHTML(m.title) + '</h3><p>公開問題 ' + count + '問</p><button class="primary-button" data-start="' + escapeHTML(m.id) + '" ' + (count ? "" : "disabled") + '>演習を始める →</button></article>';
    }).join("") : '<div class="panel empty-state">現在公開されている教材はありません。</div>';
    $("student-history-count").textContent = ownHistory.length + "件";
    $("student-history").innerHTML = ownHistory.length ? [...ownHistory].reverse().slice(0, 10).map(h => '<div class="history-row"><div><strong>' + escapeHTML(h.materialTitle) + '</strong><small>' + escapeHTML(h.date) + ' · ' + richHTML({mathFormat:"texlite1"},h.questionText || h.questionId) + (h.pending ? ' · 未送信' : '') + '</small></div><span class="' + (h.correct ? "good" : "bad") + '">' + (h.correct ? "正解" : "不正解") + '</span></div>').join("") : "まだ学習記録がありません。教材を選んで演習を始めましょう。";
  }
  function renderTeacher() {
    for(const [id,count] of [["overview-materials",data.materials.length],["overview-questions",data.questions.length],["overview-published",data.questions.filter(q=>q.published===true).length]]){
      const el=document.getElementById(id);
      if(el)el.textContent=id!=="overview-materials"&&!staffInventoryLoaded?"未取得":count.toLocaleString("ja-JP");
    }
    refreshBulkMaterials();
    $("teacher-materials").innerHTML = data.materials.length ? data.materials.map(m => '<div class="admin-row"><div><strong>' + escapeHTML(m.title) + '</strong><small>' + escapeHTML(m.unit) + ' · 問題 ' + data.questions.filter(q => q.materialId === m.id).length + '問</small></div><label class="check-label"><input type="checkbox" data-publish-material="' + escapeHTML(m.id) + '" ' + (m.published ? "checked" : "") + '> 公開</label></div>').join("") : '<div class="empty-state">教材がありません。「教材を追加」から登録してください。</div>';
    const families=new Map();for(const q of data.questions){const key=JSON.stringify([q.materialId,q.subject,q.chapter,q.section,q.subunit,q.originalId||q.problemNumber||q.id]);if(!families.has(key))families.set(key,[]);families.get(key).push(q);}
    $("teacher-questions").innerHTML = families.size ? [...families.values()].map(rows=>{const q=rows[0],published=rows.filter(x=>x.published).length;return '<details class="panel" style="margin:0 0 8px;padding:12px"><summary style="cursor:pointer"><strong>'+escapeHTML([q.subject,q.subunit,q.problemNumber||q.originalId||q.id].filter(Boolean).join(" ／ "))+'</strong> <small> · '+rows.filter(x=>x.kind==="類題").length+'類題 · 公開 '+published+'/'+rows.length+'問</small></summary><div>'+rows.map(x=>'<div class="admin-row"><div>'+escapeHTML(plainText(x,x.text))+'</div><label class="check-label"><input type="checkbox" data-publish-question="'+escapeHTML(x.id)+'" '+(x.published?"checked":"")+'> 公開</label></div>').join("")+'</div></details>';}).join("") : '<div class="empty-state">' + (staffInventoryLoaded ? "問題がありません。" : "全件一覧は未取得です。") + '</div>';
    const groups=new Map(); for(const h of data.history){if(!groups.has(h.uid))groups.set(h.uid,[]);groups.get(h.uid).push(h);}
    $("teacher-insights").innerHTML = !staffHistoryLoaded ? (cloudRole==="admin" ? "全体集計は未取得です。" : "担当クラスの学習記録は上の「クラスの学習状況」で確認できます。") : '<p>学習人数 '+groups.size+'人 · 総演習 '+data.history.length+'問</p>'+[...groups.values()].map(rows=>'<details class="panel"><summary>'+escapeHTML(rows[0].studentEmail||rows[0].uid)+' · '+rows.length+'問 · 正答率 '+Math.round(rows.filter(h=>h.correct).length/rows.length*100)+'% · 最終 '+escapeHTML(rows.at(-1).date)+'</summary>'+rows.map(h=>'<div class="history-row">'+escapeHTML(h.materialTitle)+' · '+escapeHTML(h.questionText)+' · '+(h.correct?'正解':'不正解')+'</div>').join('')+'</details>').join('');
    const staffMaterial = $("staff-question-page").elements.scope, selectedMaterial = staffMaterial.value;
    staffMaterial.replaceChildren(new Option("教材を選択",""),...data.materials.map(m=>new Option(
      [m.subject||m.unit,m.title].filter(Boolean).join(" · "),m.id)));
    staffMaterial.value = data.materials.some(m=>m.id===selectedMaterial) ? selectedMaterial : "";
    $("question-material").innerHTML = data.materials.map(m => '<option value="' + escapeHTML(m.id) + '">' + escapeHTML(m.title) + '</option>').join("");
  }
  function startPractice(materialId) {
    return startReview(publishedQuestions(materialId), "normal");
  }
  async function loadStaffQuestions() {
    if (!cloudReady || !["teacher","admin"].includes(cloudRole)) return;
    if (staffQuestionRequest) return staffQuestionRequest;
    const current = session;
    const request = cloud().collection("mathPracticeQuestions").get({source:"server"}).then(snap => {
      if (current !== session) return;
      staffInventoryLoaded = true;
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
    if (isMath(q)) $("question-text").innerHTML = richHTML(q, q.text); else $("question-text").textContent = q.text;
    showFigure(q);
    $("question-choices").innerHTML = q.choices.map((choice, i) => '<button class="choice-button" data-choice="' + i + '" aria-pressed="false"><span class="choice-key">' + "ABCD"[i] + '</span><span>' + richHTML(q, choice) + '</span></button>').join("");
    $("answer-feedback").className = "feedback hidden";
    $("answer-feedback").replaceChildren();
    $("check-answer").classList.remove("hidden"); $("check-answer").disabled = true;
    $("next-question").classList.add("hidden");
    if (reviewMode==="weekly" && weeklyRun) weeklyRun.progress.unlock=Date.now()+weeklyRun.progress.lock;
  }
  async function checkAnswer() {
    if (reviewMode==="weekly" && (!weeklyRun || Date.now()<weeklyRun.progress.unlock || Date.now()-weeklyRun.progress.started>=weeklyRun.progress.limit)) return;
    if (selectedChoice === null || answered || (["daily5","challenge10"].includes(reviewMode) && Date.now()>=dailyDeadline)) return;
    answered = true;
    const q = activeQuestions[activeIndex];
    if (!cloudReady || !q || !activeMaterial) { answered = false; return; }
    const correct = selectedChoice === Number(q.answer);
    const message = $("answer-status");
    const answerButton = $("check-answer");
    const choices = $("question-choices").querySelectorAll("button");
    answerButton.disabled = true;
    choices.forEach(button => { button.disabled = true; });
    const current = session;
    const retry = Boolean(pendingAnswer);
    const attempt = pendingAnswer ??= {
      id: crypto.randomUUID(), record: {
        id: "", date: today(),
        materialId: activeMaterial.id, materialTitle: activeMaterial.title || "", questionId: q.id,
        subject: q.subject || "数学A", chapter: q.chapter || "場合の数と確率",
        section: q.section || "未分類", subunit: q.subunit || "未分類",
        problemNumber: q.problemNumber || "", kind: q.kind || "未分類",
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
      studentHistory.set(id, {...record, uid: cloudUser.uid, pending: true, localTime: true,
        createdAt: stampOf(record.answeredAt), questionText: plainText(q, q.text)});
      refreshHistory();
      setResults.push({unit: record.subunit, correct});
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
    showAnswerFeedback(q,correct);
  }

  function showAnswerFeedback(q,correct) {
    const feedback=$("answer-feedback"), choices=$("question-choices").querySelectorAll("button");
    feedback.className = "feedback " + (correct ? "correct" : "incorrect");
    feedback.innerHTML = '<strong>解説</strong>' + window.MathPracticeMath.explanation(
      q.explanation || "解説はまだ登録されていません。", q.mathFormat);
    choices.forEach((button,i)=>{
      button.disabled=true;
      if(i===Number(q.answer)) button.dataset.result="correct";
      else if(i===selectedChoice) button.dataset.result="incorrect";
    });
    $("answer-status").textContent=correct ? "正解！" : "もう一歩。正解は "+"ABCD"[q.answer]+" です。";
    $("check-answer").classList.add("hidden");
    $("next-question").textContent=activeIndex+1<activeQuestions.length ? "次の問題へ →" : "演習を終了する";
    $("next-question").classList.remove("hidden");
  }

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
    session++;
    loadVersion++;
    cloudReady = false;
    cloudUser = null;
    bank = null;
    activeQuestions = [];
    activeMaterial = pendingAnswer = null;
    outbox = null; // unsent answers stay on this device and are sent once access is restored
    window.MathPracticeQuestionSource?.clear(); // no question bodies stay on a suspended device
    studentHistory.clear();
    data = {materials:[],questions:[],history:[]};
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
    const current = ++session;
    pendingAnswer = null;
    staffInventoryLoaded = false;
    staffHistoryLoaded = false;
    resetStaffPages();
    staffQuestionRequest = null;
    const role = e.detail.viewRole === "student" ? "student" : e.detail.viewRole === "teacher" ? "teacher" : e.detail.profile.role;
    if (cloudUser?.uid !== e.detail.user.uid || cloudRole !== role) {
      studentHistory.clear();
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
    data = {materials:[],questions:[],history:[]};
    await loadCloudData();
    if (current === session && cloudReady) show(cloudRole === "admin" ? "teacher-view" : cloudRole === "teacher" ? "teacher-home-view" : "student-view");
  });
  $("retry-catalog").onclick = () => loadCloudData();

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
  $("load-staff-history").onclick = async event => {
    if (!cloudReady || cloudRole !== "admin") return;
    const current = session, button = event.currentTarget;
    button.disabled = true;
    try {
      const snapshot = await cloud().collection("mathPracticeAttempts").get({source:"server"});
      if (current !== session) return;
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
  $("check-answer").addEventListener("click", checkAnswer);
  $("next-question").addEventListener("click", () => {
    if ($("next-question").classList.contains("hidden")) return;
    if (activeIndex + 1 < activeQuestions.length) { activeIndex++; renderQuestion(); if(reviewMode==="weekly") saveWeeklyProgress(false); $("question-text").focus(); }
    else if(reviewMode==="weekly") finishWeekly();
    else { const mode=reviewMode; renderStudent(); show("student-view"); if (mode==="daily5") showSetResult("5分チャレンジ終了"); if(mode==="challenge10") showSetResult("10分チャレンジ終了"); }
  });
  function showSetResult(title) {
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
    document.body.append(dialog);
    dialog.querySelector("button").onclick = () => dialog.close();
    dialog.addEventListener("close", () => dialog.remove());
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
    for(const m of data.materials)bulkMaterial.add(new Option(m.title,m.id));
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
      if(!confirm(rows.length+"問を非公開で登録します。既存IDは上書きせずスキップします。続行しますか？"))return;
      const db=cloud(), register=window.MathPracticeImport.registerPrivateChunk;
      const materials=payload.schemaVersion===1
        ? [{id:"qs035-probability",title:"場合の数と確率（QS）",unit:"数学A"}] : checked.materials;
      for(let i=0;i<materials.length;i+=50) await register(db,"mathPracticeMaterials",materials.slice(i,i+50),({id,...fields})=>fields);
      for(let i=0;i<rows.length;i+=50){
        saved+=await register(db,"mathPracticeQuestions",rows.slice(i,i+50),firestoreSafe);
        importButton.textContent="登録中 "+Math.min(i+50,rows.length)+"/"+rows.length;
      }
      await loadStaffQuestions(); alert("登録完了: "+saved+"問／既存スキップ: "+(rows.length-saved)+"問");
    }catch(e){alert("登録中断: "+e.message+"（今回登録済み "+saved+"問）");await loadStaffQuestions();}
    finally{picker.value="";importButton.disabled=false;importButton.textContent="問題データ一括登録（JSON）";}
  };
  const curriculum={"数学Ⅰ":["数と式","集合と命題","二次関数","図形と計量","データの分析"],"数学Ⅱ":["式と証明","複素数と方程式","図形と方程式","三角関数","指数関数・対数関数","微分法と積分法"],"数学Ⅲ":["極限","微分法","積分法"],"数学A":["場合の数","確率","図形の性質","数学と人間の活動"],"数学B":["数列","統計的な推測","数学と社会生活"],"数学C":["ベクトル","平面上の曲線と複素数平面","数学的な表現の工夫"]};
  // Units are listed in lesson (textbook) order, not in the catalog's character order. Unknown units follow.
  const lessonOrder=["集合の要素の個数","場合の数","順列","組合せ","事象と確率","確率の基本性質","独立な試行と確率","条件付き確率","期待値",
    "3次式の展開と因数分解","二項定理","整式の除法","分数式","恒等式","等式の証明","不等式の証明","相加平均と相乗平均",
    "複素数","二次方程式の解と判別式","解と係数の関係","剰余の定理と因数定理","高次方程式"];
  const lessonRank=u=>{const i=lessonOrder.indexOf(u);return i<0?lessonOrder.length:i;};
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
    }).finally(() => { prefetching = null; });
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
  const sections={"場合の数":["集合の要素の個数","場合の数","順列","組合せ"],"確率":["事象と確率","確率の基本性質","独立な試行と確率","条件付き確率","期待値"]};
  function counts(qs){const practice=qs.filter(q=>q.kind==="演習").length;return qs.length+"問 · 原題 "+qs.filter(q=>q.kind==="原題").length+" · 類題 "+qs.filter(q=>q.kind==="類題").length+(practice?" · 演習 "+practice:"")+" · 公開 "+qs.filter(q=>q.published).length;}
  function hierarchy(role){
    const teacher=role==="teacher", subject=scope[role], target=$(teacher?"teacher-materials":"student-materials");
    const mats=data.materials.filter(m=>(teacher||m.published)&&normalizeSubject(m.subject||m.unit)===subject);
    const chapters=[...new Set([...curriculum[subject],...mats.map(chapterOf)])];
    const needsCatalog = m => !teacher && bank?.hierarchical && missingCatalog([m]).length > 0;
    const delivery=teacher ? teacherDelivery.get(subject) : null;
    const qsFor=ms=>{
      const materials=new Map(ms.map(m=>[m.id,m]));
      const rows=data.questions.filter(q=>materials.has(q.materialId)&&(teacher||q.published));
      if (!teacher) return rows;
      const merged=new Map(rows.map(q=>[q.id,q]));
      for (const q of delivery?.rows || []) {
        const material=materials.get(q.materialId);
        if(material) merged.set(q.id,{...q,published:q.published && material.published===true});
      }
      return [...merged.values()];
    };
    const buttons=Object.keys(curriculum).map(k=>'<button type="button" data-subject="'+k+'" style="padding:18px 8px;border:1px solid #c9d6e8;border-radius:12px;font:inherit;font-weight:700;background:'+(k===subject?'#2358ac;color:white':'white;color:#2358ac')+'">'+k+'</button>').join("");
    const summary=(name,qs)=>'<summary style="cursor:pointer;padding:12px;font-weight:700">'+escapeHTML(name)+' <small style="font-weight:400;color:#65758b">'+escapeHTML(counts(qs))+'</small></summary>';
    const deliveryStatus=!teacher || delivery?.state==="ready" ? "" : delivery?.state==="error"
      ? '<p role="status">配信目録を取得できません。科目を選び直すと再試行できます。</p>'
      : '<p role="status">配信目録を確認中です。</p>';
    target.style.display="block";
    target.innerHTML='<div class="lesson-subjects">'+buttons+'</div><h3>'+subject+' — 単元一覧</h3>'+deliveryStatus+chapters.map(ch=>{
      const ms=mats.filter(m=>chapterOf(m)===ch), qs=qsFor(ms);
      const secNames=[...new Set([...(subject==="数学A"&&ch==="場合の数と確率"?Object.keys(sections):[]),...qs.map(q=>q.section||"未分類")])];
      const materialRows=ms.map(m=>'<div class="admin-row"><div>'+escapeHTML(m.title)+'</div>'+(teacher?'<label><input type="checkbox" data-publish-material="'+escapeHTML(m.id)+'" '+(m.published?'checked':'')+'> 公開</label>':'<button class="primary-button" data-start="'+escapeHTML(m.id)+'" '+(publishedQuestions(m.id).length||needsCatalog(m)?'':'disabled')+'>'+ (needsCatalog(m)?'教材の単元を読み込む':'演習を始める')+'</button>')+'</div>').join("");
      return '<details class="panel" style="margin:10px 0">'+summary(ch,qs)+materialRows+(!ms.length?'<p style="padding:12px">教材未登録</p>':'')+secNames.map(sec=>{
        const sq=qs.filter(q=>(q.section||"未分類")===sec);
        const units=[...new Set([...(subject==="数学A"&&ch==="場合の数と確率"?sections[sec]||[]:[]),...sq.map(q=>q.subunit||"未分類")])].sort((a,b)=>lessonRank(a)-lessonRank(b));
        return '<details style="margin-left:16px">'+summary(sec,sq)+units.map(u=>{
          const uq=sq.filter(q=>(q.subunit||"未分類")===u);
          const numbers=[...new Set(uq.map(q=>q.problemNumber||q.id))];
          return '<details style="margin-left:16px">'+summary(u,uq)+numbers.map(n=>'<div style="padding:8px 16px">問題 '+escapeHTML(n)+' · '+escapeHTML(counts(uq.filter(q=>(q.problemNumber||q.id)===n)))+'</div>').join("")+'</details>';
        }).join("")+'</details>';
      }).join("")+'</details>';
    }).join("");
  }
  const oldTeacher=renderTeacher, oldStudent=renderStudent;
  renderTeacher=function(){oldTeacher();hierarchy("teacher");};
  renderStudent=function(){oldStudent();hierarchy("student");};
  for(const role of ["teacher","student"]){
    $(role==="teacher"?"teacher-materials":"student-materials").addEventListener("click",e=>{
      const b=e.target.closest("[data-subject]");if(!b)return;scope[role]=b.dataset.subject;hierarchy(role);if(role==="teacher")loadTeacherDelivery(scope.teacher);
    });
  }
  const unitField=$("material-form").querySelector('[name="unit"]');
  if(unitField){const select=document.createElement("select");select.name="unit";select.required=true;select.className=unitField.className;for(const name of Object.keys(curriculum)){select.add(new Option(name,name));}unitField.replaceWith(select);$("add-material").addEventListener("click",()=>{select.value=scope.teacher;});}
  const bulk=document.createElement("div");bulk.className="panel";bulk.style.padding="16px";$("teacher-materials").before(bulk);
  const free=document.createElement("div");
  free.className="panel"; free.style.padding="16px"; free.id="student-free-settings"; free.hidden=true;
  $("student-materials").before(free);
  let rangeMode="normal";
  for(const [label,mode] of [["フリー演習","normal"],["10分チャレンジ","challenge10"]]) {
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
    root.innerHTML='<h3>'+(teacher?'単元の一括公開管理':rangeMode==='challenge10'?'10分チャレンジの設定':'フリー演習の設定')+'</h3><label>科目 <select data-f="subject">'+opts(Object.keys(curriculum))+'</select></label> <label>章 <select data-f="chapter"></select></label><div data-f="units" class="lesson-unit-options"></div><button type="button" data-f="all" class="secondary-button">全選択／解除</button> '+(teacher?'<button type="button" data-f="publish" class="primary-button">選択範囲を公開</button> <button type="button" data-f="unpublish" class="secondary-button">非公開にする</button>':'<div style="display:flex;flex-wrap:wrap;gap:12px;margin:12px 0"><label>出題数 <select data-f="count">'+opts(["5","10","20","30","50","100","全問"])+'</select></label></div><button type="button" data-f="start" class="primary-button">演習開始</button>')+' <span data-f="status" aria-live="polite"></span>';
    const f=k=>root.querySelector('[data-f="'+k+'"]');
    const mats=()=>data.materials.filter(m=>(teacher||m.published)&&normalizeSubject(m.subject||m.unit)===f("subject").value&&chapterOf(m)===f("chapter").value);
    const base=()=>data.questions.filter(q=>mats().some(m=>m.id===q.materialId)&&(teacher||q.published));
    const key=q=>JSON.stringify([q.section||"未分類",q.subunit||"未分類"]);
    function selected(){const keys=new Set([...f("units").querySelectorAll("input:checked")].map(x=>x.value));return base().filter(q=>keys.has(key(q)));}
    function candidates(){const qs=selected();return teacher?qs:qs.filter(q=>["類題","variant","演習"].includes(q.kind));}
    function status(){
      const needs = !teacher && missingCatalog(mats()).length;
      f("status").textContent=needs ? "科目・章を選んで単元目録を取得してください" : "対象 "+candidates().length+"問";
      if (!teacher) { const label = needs ? "単元目録を取得" : "演習開始"; if (f("start").textContent !== label) f("start").dataset.relabelled = String(Date.now()); f("start").textContent = label; }
    }
    function units(){const keys=[...new Set(base().map(key))].sort((a,b)=>lessonRank(JSON.parse(a)[1])-lessonRank(JSON.parse(b)[1]));f("units").innerHTML=keys.map(k=>{const [sec,u]=JSON.parse(k);return '<label><input type="checkbox" checked value="'+escapeHTML(k)+'"><span><strong>'+escapeHTML(u)+'</strong><small>'+escapeHTML(sec)+'</small></span></label>';}).join("")||"登録済みの対象問題がありません";status();}
    function chapters(){f("chapter").innerHTML=opts([...new Set([...curriculum[f("subject").value],...data.materials.filter(m=>normalizeSubject(m.subject||m.unit)===f("subject").value).map(chapterOf)])]);units();}
    // Keep the subject, chapter and unit selection across re-renders (e.g. the reload after a bulk publish).
    const mem=(setupRange.memory||(setupRange.memory={}))[teacher?"teacher":"student"]||(setupRange.memory[teacher?"teacher":"student"]={});
    const has=(sel,v)=>[...sel.options].some(o=>o.value===v);
    function remember(){mem.subject=f("subject").value;mem.chapter=f("chapter").value;mem.off=[...f("units").querySelectorAll("input:not(:checked)")].map(x=>x.value);}
    const preferred = data.materials.some(m=>m.published && normalizeSubject(m.subject||m.unit)==="数学Ⅱ" && chapterOf(m)==="式と証明") ? "数学Ⅱ" : "数学A";
    f("subject").value=mem.subject&&has(f("subject"),mem.subject)?mem.subject:teacher?"数学A":preferred;chapters();
    if(mem.chapter&&has(f("chapter"),mem.chapter)&&f("chapter").value!==mem.chapter){f("chapter").value=mem.chapter;units();}
    if(mem.off&&mem.subject===f("subject").value&&mem.chapter===f("chapter").value){const off=new Set(mem.off);f("units").querySelectorAll("input").forEach(b=>{if(off.has(b.value))b.checked=false;});status();}
    remember();
    root.onchange=e=>{if(e.target===f("subject"))chapters();else if(e.target===f("chapter"))units();else status();remember();};
    root.oninput=status;
    // Background catalog load finished while the panel is open: fill an empty unit list, keep any existing choice.
    if (root.refreshCatalogRange) root.removeEventListener("catalog-ready",root.refreshCatalogRange);
    root.refreshCatalogRange = ()=>{if(!f("units").querySelector("input"))units();else status();};
    root.addEventListener("catalog-ready",root.refreshCatalogRange);
    f("all").onclick=()=>{const boxes=[...f("units").querySelectorAll("input")],check=!boxes.every(b=>b.checked);boxes.forEach(b=>b.checked=check);status();remember();};
    if(teacher){
      async function publish(value){if(!["teacher","admin"].includes(cloudRole)||!cloudReady)return;const qs=selected();if(!qs.length||!confirm(qs.length+"問を"+(value?"公開":"非公開")+"にしますか？"))return;let done=0;f("publish").disabled=f("unpublish").disabled=true;try{const db=cloud();for(let i=0;i<qs.length;i+=100){const batch=db.batch();for(const q of qs.slice(i,i+100))batch.update(db.collection("mathPracticeQuestions").doc(q.id),{published:value});await batch.commit();done+=qs.slice(i,i+100).length;f("status").textContent=done+"/"+qs.length;}for(const m of mats()){const ids=new Set(qs.map(q=>q.id));const any=data.questions.some(q=>q.materialId===m.id&&(ids.has(q.id)?value:q.published));await writeCloud("mathPracticeMaterials",m.id,{published:any});}alert("更新完了 "+done+"問");}catch(e){alert("中断: "+done+"問更新済み / "+e.message);}finally{await loadStaffQuestions();}}
      f("publish").onclick=()=>publish(true);f("unpublish").onclick=()=>publish(false);
    }else f("start").onclick=async()=>{if(!cloudReady||cloudRole!=="student")return;
      // A tap that lands just as 「単元目録を取得」 turns into 「演習開始」 must not start practice with every unit selected.
      if (Date.now() - Number(f("start").dataset.relabelled || 0) < 600) return;
      const missing = missingCatalog(mats());
      if (missing.length) {
        if (await prepareCatalog(f("start"),missing) && root.contains(f("start"))) units();
        return;
      }
      let qs=candidates();if(!qs.length)return alert("対象問題がありません");for(let i=qs.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[qs[i],qs[j]]=[qs[j],qs[i]];}if(f("count").value!=="全問")qs=qs.slice(0,Number(f("count").value));const mode=rangeMode;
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
    const first=new Map(),latest=new Map(),done=new Map();
    for(const h of data.history){if(h.uid!==cloudUser?.uid)continue;const q=byId.get(h.questionId);if(!q)continue;const k=family(q);if(!h.practiceMode||h.practiceMode==="normal"){if(!first.has(k)||h.date<first.get(k))first.set(k,h.date);}latest.set(h.questionId,h);if(h.reviewKey&&h.practiceMode==="spaced"){if(!done.has(h.reviewKey))done.set(h.reviewKey,new Set());done.get(h.reviewKey).add(h.questionId);}}
    const spaced=[],tags=new Map(),used=new Set();let pending=0;
    for(const [k,date] of first){const pool=groups.get(k)||[],mat=data.materials.find(m=>m.id===pool[0]?.materialId);const days=Math.floor((Date.parse(today())-Date.parse(date))/86400000);for(const offset of [1,3,6]){if(days<offset)continue;const rk=k+"|"+date+"|"+offset,completed=done.get(rk)||new Set();const preferred=pool.filter(q=>q.kind==="類題"),target=Math.min(2,preferred.length||pool.length);if(completed.size>=target)continue;pending++;const candidates=(preferred.length?preferred:pool).filter(q=>!completed.has(q.id)&&!used.has(q.id));for(const q of candidates.slice(0,target-completed.size)){spaced.push(q);tags.set(q.id,rk);used.add(q.id);}break;}}
    const retry=[...latest.values()].filter(h=>h.date===today()&&!h.correct).map(h=>byId.get(h.questionId)).filter(Boolean);
    return {spaced,tags,retry,pending};
  }
  async function startReview(qs, mode, tags) {
    if (!cloudReady || cloudRole !== "student" || !qs.length) return;
    const current = session, version = ++practiceVersion;
    setCloudStatus("対象単元を読み込み中…");
    try {
      const rows = await bank.questions(qs.map(q => q.id));
      if (current !== session || version !== practiceVersion) return;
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
      if (current === session && version === practiceVersion) setCloudStatus("単元を読み込めませんでした。再試行してください。");
    }
  }

  function renderReviews(){const q=reviewQueues();for(const [name,rows,mode] of [["間隔反復トレーニング",q.spaced,"spaced"],["今日の解き直し",q.retry,"retry"]]){const card=reviewCard(name);if(!card)continue;card.querySelector(".material-tag").textContent=rows.length?"未実施 "+rows.length+"問":"対象なし";const b=card.querySelector("button");b.disabled=!rows.length;b.textContent=rows.length?"取り組む":"対象なし";b.onclick=()=>startReview(rows,mode,mode==="spaced"?q.tags:null);}}
  const rt05=renderTeacher,rs05=renderStudent;renderTeacher=function(){rt05();};renderStudent=function(){rs05();if(cloudRole==="student")renderReviews();};
  let dailyDeadline=0,dailyTimer=null;
  const dailyPanel=document.createElement("div");dailyPanel.className="panel";dailyPanel.style.padding="16px";reviewPanel.after(dailyPanel);reviewPanel.remove();
  const clock=document.createElement("div");clock.style.cssText="font-weight:700;padding:12px;color:#2358ac";clock.hidden=true;$("practice-progress").after(clock);
  function dailySettings(){
    dailyPanel.innerHTML='<h3>授業前5分チャレンジ設定</h3><label>教材 <select data-d="material">'+data.materials.map(m=>'<option value="'+escapeHTML(m.id)+'">'+escapeHTML(m.title)+'</option>').join("")+'</select></label><div data-d="units" style="display:flex;flex-wrap:wrap;gap:12px;margin:12px 0"></div><label>問題数 <input data-d="count" type="number" min="1" max="30" value="5"></label> <label><input data-d="enabled" type="checkbox"> 配信する</label> <button data-d="save" class="primary-button">設定を保存</button><p>公開済み問題のみ出題。制限時間5分。</p><button type="button" data-d="manual" class="secondary-button">教員用・手入力の空欄プレビュー</button>';
    const f=k=>dailyPanel.querySelector('[data-d="'+k+'"]');
    f("manual").onclick=()=>{if (cloudReady && ["teacher","admin"].includes(cloudRole)) window.MathPracticeReviewPreview.open();};
    // Staff do not hold question data; the units come from the delivered catalog (IDs, unit names and the
    // publication flag only, no question bodies). Only questions delivered as published can be chosen.
    let syncing=0;
    async function sync(){const current=++syncing,m=data.materials.find(m=>m.id===f("material").value),cfg=m?.dailyChallenge||{};f("count").value=cfg.count||5;f("enabled").checked=!!cfg.enabled;f("save").disabled=true;if(!m){f("units").textContent="";return;}f("units").textContent="単元を読み込み中…";let rows=data.questions.filter(q=>q.materialId===m.id);if(!rows.length&&bank){try{rows=await bank.load(normalizeSubject(m.subject||m.unit),m.id);}catch(error){rows=[];if(error.code!=="missing-catalog-scope"&&current===syncing){f("units").textContent="単元を読み込めませんでした。通信状態を確認して教材を選び直してください。";return;}}}if(current!==syncing)return;const count=new Map();for(const q of rows.filter(q=>q.published)){const u=reviewedUnit(q,q.subunit)||"未分類";count.set(u,(count.get(u)||0)+1);}const saved=(cfg.units||[]).filter(u=>!count.has(u));if(!count.size){f("units").textContent="この教材には配信済みの公開問題がまだありません（公開問題のみ出題されます）。";f("save").disabled=false;return;}f("units").innerHTML=[...count].sort((a,b)=>lessonRank(a[0])-lessonRank(b[0])).map(([u,n])=>'<label><input type="checkbox" value="'+escapeHTML(u)+'" '+(!cfg.units||cfg.units.includes(u)?"checked":"")+'> '+escapeHTML(u)+'（'+n+'問）</label>').join("")+(saved.length?'<small>配信されていない単元（'+escapeHTML(saved.join("、"))+'）は保存時に外れます。</small>':"");f("save").disabled=false;}
    f("material").onchange=sync;sync();
    f("save").onclick=async()=>{if(!["teacher","admin"].includes(cloudRole)||!cloudReady)return;const m=data.materials.find(m=>m.id===f("material").value),units=[...f("units").querySelectorAll("input:checked")].map(x=>x.value),count=Number(f("count").value),enabled=f("enabled").checked;if(!m||!Number.isInteger(count)||count<1||count>30||(enabled&&!units.length))return alert("範囲と問題数を確認してください");const cfg={units,count,enabled};try{await writeCloud("mathPracticeMaterials",m.id,{dailyChallenge:cfg});m.dailyChallenge=cfg;alert("保存しました");}catch(e){alert(e.message);}};
  }
  function dailyOptions(){return data.materials.filter(m=>m.published&&m.dailyChallenge?.enabled).map(m=>({m,qs:publishedQuestions(m.id).filter(q=>m.dailyChallenge.units.includes(q.subunit||"未分類"))})).filter(x=>x.qs.length);}
  function stopDaily(){clearInterval(dailyTimer);dailyTimer=null;clock.hidden=true;dailyDeadline=0;}
  function tickDaily(){if(!["daily5","challenge10"].includes(reviewMode)||$("practice-view").classList.contains("hidden")){stopDaily();return;}const left=Math.max(0,Math.ceil((dailyDeadline-Date.now())/1000));clock.textContent="残り "+Math.floor(left/60)+":"+String(left%60).padStart(2,"0");if(!left){const title=reviewMode==="challenge10"?"10分経過":"5分経過！";stopDaily();show("student-view");renderStudent();showSetResult(title);reviewMode="normal";}}
  function renderDaily(){const card=reviewCard("授業前5分チャレンジ");if(!card)return;const options=dailyOptions(),done=new Set(data.history.filter(h=>h.uid===cloudUser?.uid&&h.date===today()&&h.practiceMode==="daily5").map(h=>h.materialId));const available=options.filter(x=>!done.has(x.m.id));const b=card.querySelector("button");card.querySelector(".material-tag").textContent=available.length?"最大5分":options.length?"取り組み済み":"未配信";b.disabled=!available.length;b.textContent=available.length?"チャレンジ開始":options.length?"取り組み済み":"未配信";b.onclick=async()=>{if(!cloudReady||cloudRole!=="student")return;const x=available.length===1?available[0]:available[Number(prompt(available.map((x,i)=>(i+1)+": "+x.m.title).join("\\n")))-1];if(!x)return;/* Random order, then questions last answered wrong first, unseen next, last answered right last. */const qs=x.qs.slice();for(let i=qs.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[qs[i],qs[j]]=[qs[j],qs[i]];}const last=new Map();for(const h of data.history){if(h.uid!==cloudUser?.uid)continue;const t=Number.isFinite(h.answeredAt)?h.answeredAt:h.createdAt?.toMillis?.()||0;if(!last.has(h.questionId)||t>=last.get(h.questionId).t)last.set(h.questionId,{t,correct:h.correct});}const rank=q=>{const h=last.get(q.id);return !h?1:h.correct?2:0;};qs.sort((a,b)=>rank(a)-rank(b));stopDaily();if(!await startReview(qs.slice(0,x.m.dailyChallenge.count),"daily5"))return;dailyDeadline=Date.now()+300000;clock.hidden=false;tickDaily();dailyTimer=setInterval(tickDaily,250);};}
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
  const dailyCard=[...document.querySelectorAll("#teacher-home-view .material-card")].find(c=>c.querySelector("h3")?.textContent==="5min Review"),dailyOpen=dailyCard?.querySelector("button");
  if(dailyOpen){dailyOpen.disabled=false;dailyOpen.onclick=()=>{if(!["teacher","admin"].includes(cloudRole)||!cloudReady)return;window.MathPracticeDashboard?.open("delivery");};}

  const shuffle07=qs=>{const a=qs.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
  function testSettings(){
    testPanel.innerHTML='<h3>単元確認テスト設定</h3><label>教材 <select data-t="material">'+data.materials.map(m=>'<option value="'+escapeHTML(m.id)+'">'+escapeHTML(m.title)+'</option>').join("")+'</select></label><div data-t="units" style="display:flex;flex-wrap:wrap;gap:12px;margin:12px 0"></div><label>問題数 <input data-t="count" type="number" min="1" max="100" value="10"></label> <label><input data-t="enabled" type="checkbox"> 配信する</label> <button data-t="save" class="primary-button">設定を保存</button>';
    const f=k=>testPanel.querySelector('[data-t="'+k+'"]');
    function sync(){const m=data.materials.find(m=>m.id===f("material").value),cfg=m?.unitTest||{};const units=[...new Set(data.questions.filter(q=>q.materialId===m?.id&&q.published).map(q=>q.subunit||"未分類"))];f("units").innerHTML=units.map(u=>'<label><input type="checkbox" value="'+escapeHTML(u)+'" '+(!cfg.units||cfg.units.includes(u)?"checked":"")+'> '+escapeHTML(u)+'</label>').join("");f("count").value=cfg.count||10;f("enabled").checked=!!cfg.enabled;f("save").disabled=!m;}
    f("material").onchange=sync;sync();
    f("save").onclick=async()=>{if(!["teacher","admin"].includes(cloudRole)||!cloudReady)return;const m=data.materials.find(m=>m.id===f("material").value),units=[...f("units").querySelectorAll("input:checked")].map(x=>x.value),count=Number(f("count").value),enabled=f("enabled").checked;if(!m||!Number.isInteger(count)||count<1||count>100||(enabled&&!units.length))return alert("範囲と問題数を確認してください");const cfg={units,count,enabled};try{await writeCloud("mathPracticeMaterials",m.id,{unitTest:cfg});m.unitTest=cfg;alert("保存しました");}catch(e){alert(e.message);}};
  }
  function weakOptions(){
 const pool=data.questions.filter(q=>q.published&&data.materials.some(m=>m.id===q.materialId&&m.published)),byId=new Map(pool.map(q=>[q.id,q]));
 const family=q=>JSON.stringify([q.materialId,q.originalId||q.problemNumber||q.id]);
 const cutoff=new Date(today()+"T00:00:00Z");cutoff.setUTCDate(cutoff.getUTCDate()-13);const from=cutoff.toISOString().slice(0,10);
 const own=data.history.filter(h=>h.uid===cloudUser?.uid&&h.date<=today()),groups=new Map();
 for(const h of own){const q=byId.get(h.questionId);if(!q)continue;const k=family(q);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(h);}
 const todayRows=own.filter(h=>h.date===today()&&h.practiceMode==="weak"&&h.reviewKey?.startsWith("weak3:"));
 const ranked=[];
 for(const [k,hs] of groups){
  const tag="weak3:"+k,days=new Map();for(const h of hs){if(!days.has(h.date))days.set(h.date,[]);days.get(h.date).push(h);}
  let progress=0,active=false,lastWrong="",seed=null;
  for(const [day,rows] of [...days].sort((a,b)=>a[0].localeCompare(b[0]))){
   const wrong=rows.filter(h=>!h.correct),practice=rows.filter(h=>h.practiceMode==="weak"&&h.reviewKey===tag);
   if(wrong.length){active=true;progress=0;lastWrong=day;seed=wrong[wrong.length-1].questionId;}
   else if(active&&new Set(practice.map(h=>h.questionId)).size>=2){progress++;if(progress>=3)active=false;}
  }
  if(!active||lastWrong<from&&!hs.some(h=>h.practiceMode==="weak"&&h.reviewKey===tag&&h.date>=from))continue;
  const all=pool.filter(q=>family(q)===k),variants=all.filter(q=>["類題","variant"].includes(q.kind));
  if(all.length<2||!variants.length)continue;
  ranked.push({k,tag,progress,seed,all,variants,lastWrong,name:all[0].subunit||"未分類",wrong:hs.filter(h=>!h.correct&&h.date>=from).length,used:new Set(hs.filter(h=>h.practiceMode==="weak"&&h.reviewKey===tag).map(h=>h.questionId))});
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
  function report08(rows,subject="全科目"){
    const filtered=rows.filter(h=>subject==="全科目"||normalizeSubject(h.subject||"数学A")===subject),total=stats08(filtered),groups=new Map();
    for(const h of filtered){const q=data.questions.find(q=>q.id===h.questionId),k=JSON.stringify([normalizeSubject(h.subject||q?.subject||"数学A"),h.chapter||q?.chapter||"未分類",h.section||q?.section||"未分類",h.subunit||q?.subunit||"未分類"]);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(h);}
    const bar=(p)=>'<div style="height:8px;background:#e3ebf5;border-radius:8px"><div style="height:8px;border-radius:8px;background:'+(p<50?"#d46b6b":"#3978bd")+';width:'+p+'%"></div></div>';
    const days=Array.from({length:7},(_,i)=>new Date(Date.parse(today())-(6-i)*86400000).toISOString().slice(0,10));
    return '<div class="stats-grid"><article class="stat-card">累計回答<strong>'+total.n+'</strong></article><article class="stat-card">正解<strong>'+total.c+'</strong></article><article class="stat-card">正答率<strong>'+(total.p===null?"—":total.p+"%")+'</strong></article></div><h3>直近7日間</h3>'+days.map(d=>{const a=stats08(filtered.filter(h=>h.date===d));return '<div style="margin:8px 0">'+d.slice(5)+' · '+a.n+'問 · '+(a.p===null?"未演習":a.p+"%")+(a.n?bar(a.p):"")+'</div>';}).join("")+'<h3>小単元別の正答率</h3>'+([...groups].sort((a,b)=>stats08(a[1]).p-stats08(b[1]).p).map(([k,hs])=>{const [sub,ch,sec,u]=JSON.parse(k),a=stats08(hs);return '<div style="padding:10px 0;border-bottom:1px solid #e3ebf5"><small>'+escapeHTML(sub+" / "+ch+" / "+sec)+'</small><div><strong>'+escapeHTML(u)+'</strong> · '+a.c+'/'+a.n+'問 · '+a.p+'%</div>'+bar(a.p)+(a.n<5?'<small>回答数が少ないため参考値</small>':"")+'</div>';}).join("")||'<p>まだ学習記録がありません。</p>')+'<h3>取り組み別</h3>'+[["normal","フリー演習"],["spaced","間隔反復"],["retry","解き直し"],["daily5","5分チャレンジ"],["weak","苦手克服"],["unitTest","確認テスト"]].map(([k,n])=>{const a=stats08(filtered.filter(h=>(h.practiceMode||"normal")===k));return '<p>'+n+' · '+a.n+'問 · '+(a.p===null?"—":a.p+"%")+'</p>';}).join("");
  }
  function openKarte(rows,name){karte.innerHTML='<button type="button" class="back-link" data-k-close>閉じる ×</button><h2>学習カルテ</h2><p>'+escapeHTML(name)+'</p><label>科目 <select data-k-sub>'+opts(["全科目",...Object.keys(curriculum)])+'</select></label><div data-k-report></div>';const select=karte.querySelector("[data-k-sub]"),out=karte.querySelector("[data-k-report]");const render=()=>out.innerHTML=report08(rows,select.value);select.onchange=render;karte.querySelector("[data-k-close]").onclick=()=>karte.close();render();if(!karte.open)karte.showModal();}
  const rt08=renderTeacher,rs08=renderStudent;
  renderStudent=function(){rs08();if(cloudRole!=="student")return;const c=reviewCard("学習カルテ");if(c){c.querySelector(".material-tag").textContent="学習記録";const b=c.querySelector("button");b.disabled=false;b.textContent="カルテを見る";b.onclick=()=>{if(cloudReady)openKarte(data.history.filter(h=>h.uid===cloudUser?.uid),"自分の学習状況");};}};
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
  const weeklyEvent=(classId)=>cloud().collection("mpClasses").doc(classId).collection("weekly").doc("event");
  const weeklyStamp=()=>firebase.firestore.FieldValue.serverTimestamp();

  async function weeklyPool(scopes) {
    const materials=data.materials.filter(m=>m.published && (!scopes || scopes.some(k=>k[1]===m.id)));
    const reader=bank, flat=await reader.open();
    const rows=reader.hierarchical ? (await Promise.all(materials.map(async m=>{
      try {return await reader.load(normalizeSubject(m.subject||m.unit),m.id);}
      catch (error) {if(error.code==="missing-catalog-scope") return [];throw error;}
    }))).flat() : flat;
    const ids=new Set(materials.map(m=>m.id));
    const keys=scopes && new Set(scopes.map(k=>JSON.stringify(k)));
    return rows.filter(q=>q.published && ids.has(q.materialId) && (!keys || keys.has(weekly.scope(q))));
  }

  const weeklyKey=(uid,day)=>"math-practice-weekly:"+uid+":"+day;
  const weeklyBoard=(classId)=>cloud().collection("mpClasses").doc(classId).collection("weeklyScores");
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

  async function weeklyRank(body,classId,day,live) {
    const snap=await weeklyBoard(classId).where("day","==",day).limit(100).get({source:"server"});
    if(!live()) return;
    const list=document.createElement("ol");
    list.setAttribute("aria-label","クラス順位");
    const rows=snap.docs.map(doc=>doc.data()).sort((a,b)=>b.score-a.score || a.elapsedMs-b.elapsedMs || a.seat-b.seat);
    let rank=0;
    for(const [i,row] of rows.entries()){
      if(i===0 || rows[i-1].score!==row.score || rows[i-1].elapsedMs!==row.elapsedMs) rank=i+1;
      const item=document.createElement("li");
      item.textContent=rank+"位 · "+row.seat+"番 · "+row.score+"問正解 · "+Math.round(row.elapsedMs/1000)+"秒";
      list.append(item);
    }
    body.querySelector("ol[aria-label='クラス順位']")?.remove();
    body.append(list);
  }

  function weeklyRankingButton(body,classId,day,live) {
    const button=document.createElement("button"), status=document.createElement("p");
    status.setAttribute("role","status");
    button.type="button";button.className="secondary-button";button.textContent="クラス順位を見る";
    button.onclick=async()=>{
      button.disabled=true;
      try {await weeklyRank(body,classId,day,live);}
      catch {if(live()) status.textContent="順位を取得できません。";}
      finally {button.disabled=false;}
    };
    body.append(button,status);
  }

  async function openWeeklyStudent(body,live) {
    const user=cloudUser, classId=window.mathPracticeProfile?.classId, seat=window.mathPracticeProfile?.number;
    const current=session;
    if(preview || !classId) {body.textContent="正式クラスの生徒が参加できます。";return;}
    const now=Date.now(), day=weekly.day(now), key=weeklyKey(user.uid,day);
    const ref=cloud().collection("mpWeeklyDaily").doc(day+"_"+user.uid);
    const [scheduled,claimed]=await Promise.all([weeklyEvent(classId).get({source:"server"}),ref.get({source:"server"})]);
    if(!live()) return;
    const schedule=scheduled.data(), claim=claimed.data();
    const saved=weeklySession(key);
    if(claim && (claim.finishedAt || !saved || saved.eventId!==claim.eventId || saved.rankId!==claim.rankId || saved.classId!==classId)) {
      body.textContent="本日は受験済みです。";
      weeklyRankingButton(body,classId,day,live);
      return;
    }
    if(!claim && (!schedule || now<schedule.from.toMillis() || now>=schedule.until.toMillis())) {
      body.textContent="本日の配信はありません。";return;
    }
    const resume=Boolean(claim);
    body.innerHTML=(resume ? '<p>この端末の記録から、同じ問題順で続けられます。</p>' :
      '<p>公開教材から '+schedule.n+'問を出題します。参加は日本時間で1日1回です。</p>')+
      '<button type="button" class="primary-button">'+(resume?"受験を再開する":"受験を始める")+'</button><p role="status"></p>';
    const button=body.querySelector("button"), status=body.querySelector("[role=status]");
    button.onclick=async()=>{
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
          const scopes=schedule.scopes.map(k=>JSON.parse(k));
          const selected=weekly.draw(await weeklyPool(scopes),schedule.n,user.uid,day,schedule.id);
          rows=await bank.questions(selected.map(q=>q.id));
          if(!live()) return;
          progress={classId,eventId:schedule.id,rankId:crypto.randomUUID(),scopes,ids:rows.map(q=>q.id),index:0,limit:schedule.min*60000,
            lock:schedule.lock*1000,started:Date.now(),results:[],answered:false};
          weeklyStore(key,progress);
          try {
            await ref.set({uid:user.uid,classId,day,eventId:schedule.id,n:schedule.n,seat,rankId:progress.rankId,startedAt:weeklyStamp()});
          } catch(error) {
            if(error.code==="permission-denied") throw Error("受験済み、配信変更、または利用権限が変わりました。閉じてから確認してください。");
            throw error;
          }
        }
        if(!live()) return;
        weeklyRun={ref,session:current,key,progress,release,day,classId,seat};
        release=null;
        reviewMode="weekly";
        reviewTags=new Map();
        activeQuestions=rows.map(q=>weekly.permute(q,user.uid,day,progress.eventId));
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
        show("practice-view");
        weeklyTimer=setInterval(updateWeeklyClock,250);
        updateWeeklyClock();
      } catch(error) {
        if(live()) {status.textContent=error.message;button.disabled=false;}
      } finally {release?.();}
    };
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

  function finishWeekly() {
    const run=weeklyRun;
    if(!run) return;
    weeklyRun=null;
    clearInterval(weeklyTimer);
    clock.hidden=true;
    const n=setResults.length, score=setResults.filter(row=>row.correct).length;
    const elapsedMs=Math.max(0,Math.min(run.progress.limit,Date.now()-run.progress.started));
    renderStudent();
    show("student-view");
    const dialog=document.createElement("dialog");
    dialog.className="editor-dialog set-result weekly-finish";
    dialog.innerHTML='<header><p>WEEKLY CHALLENGE</p><h2>CHALLENGE COMPLETE!</h2></header><div class="weekly-finish-stats"><div><small>正答数</small><strong>'+score+' / '+run.progress.ids.length+'</strong></div><div><small>終了時点の順位</small><strong data-rank>—</strong><small data-participants></small></div></div><section data-ranking><h3>TOP 10 RANKING</h3><p>結果保存後に取得します。</p></section>';
    const home=document.createElement("button");home.type="button";home.className="primary-button";home.textContent="ホームに戻る";home.onclick=()=>dialog.close();
    dialog.addEventListener("close",()=>dialog.remove());
    document.body.append(dialog);dialog.showModal();
    const review=document.createElement("details"),reviewTitle=document.createElement("summary");reviewTitle.textContent="問題・解説を確認する";review.append(reviewTitle);
    for(const [i,q] of activeQuestions.entries()){
      const details=document.createElement("details"), summary=document.createElement("summary"), explanation=document.createElement("div");
      summary.textContent=(i+1)+"問目の模範解答";
      explanation.innerHTML=richHTML(q,q.text)+figureHTML(q)+"<p>正答　"+richHTML(q,q.choices[q.answer])+"</p>"+
        window.MathPracticeMath.explanation(q.explanation,q.mathFormat);
      details.append(summary,explanation);
      review.append(details);
    }
    const feedback=document.createElement("p");
    feedback.setAttribute("role","status");
    const retry=document.createElement("button");
    retry.type="button";retry.textContent="結果を再送";retry.hidden=true;
    dialog.append(feedback,retry,review,home);
    const loadRank=async()=>{
      if(run.session!==session||!dialog.open)return;
      const area=dialog.querySelector("[data-ranking]");
      try{
        const snap=await weeklyBoard(run.classId).where("day","==",run.day).limit(100).get({source:"server"});
        if(run.session!==session||!dialog.open)return;
        const rows=snap.docs.map(d=>({...d.data(),id:d.id})).sort((a,b)=>b.score-a.score||a.elapsedMs-b.elapsedMs||a.seat-b.seat);
        let rank=0;rows.forEach((row,i)=>{if(!i||rows[i-1].score!==row.score||rows[i-1].elapsedMs!==row.elapsedMs)rank=i+1;row.rank=rank;});
        const mine=rows.find(row=>row.id===run.progress.rankId);
        dialog.querySelector("[data-rank]").textContent=mine?mine.rank+"位":"—";
        dialog.querySelector("[data-participants]").textContent=rows.length+"人終了";
        area.replaceChildren();const title=document.createElement("h3");title.textContent="TOP 10 RANKING";area.append(title);
        const table=document.createElement("table");table.innerHTML="<thead><tr><th>順位</th><th>出席番号</th><th>正答数</th><th>タイム</th></tr></thead>";const tbody=document.createElement("tbody");
        for(const row of rows.slice(0,10)){const tr=document.createElement("tr");if(row.id===run.progress.rankId)tr.className="weekly-rank-self";const sec=Math.floor(row.elapsedMs/1000);for(const value of [row.rank+"位",row.seat+"番"+(row.id===run.progress.rankId?"（あなた）":""),row.score+"問",Math.floor(sec/60)+":"+String(sec%60).padStart(2,"0")]){const td=document.createElement("td");td.textContent=value;tr.append(td);}tbody.append(tr);}table.append(tbody);area.append(table);
      }catch{if(dialog.open){area.textContent="順位を取得できませんでした。";const again=document.createElement("button");again.type="button";again.textContent="順位を再取得";again.onclick=loadRank;area.append(again);}}
    };
    const save=async()=>{
      if(run.session!==session){run.release();return;}
      retry.hidden=true;feedback.textContent="結果を保存中…";
      try {
        const batch=cloud().batch();
        batch.update(run.ref,{score,answered:n,elapsedMs,finishedAt:weeklyStamp()});
        batch.set(weeklyBoard(run.classId).doc(run.progress.rankId),{day:run.day,seat:run.seat,score,elapsedMs});
        await batch.commit();
        feedback.textContent="結果を保存しました。";
        weeklyStatusFor(true);
        await loadRank();
      } catch {
        const stored=(await run.ref.get({source:"server"}).catch(()=>null))?.data();
        if(stored?.finishedAt && stored.score===score && stored.answered===n) {feedback.textContent="結果を保存しました。";await loadRank();}
        else {feedback.textContent="結果を保存できませんでした。通信を確認してください。";retry.hidden=false;}
      } finally {run.release();}
    };
    retry.onclick=save;
    save();
  }

  async function weeklyOpen() {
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
      if(!teacher) {await openWeeklyStudent(body,live);return;}
      const [pool,classes]=await Promise.all([weeklyPool(),weeklyClasses()]);
      if(live()) configureWeekly(body,pool,classes,live);
    } catch(error) {
      if(live()) body.textContent=error?.code==="permission-denied"
        ? "Weekly Challenge は現在利用できません（管理者がシステム設定で有効にすると使えます）。"
        : "Weeklyを読み込めません。接続と利用権限を確認してください。";
    }
  }

  function configureWeekly(body,pool,classes,live) {
    body.innerHTML='<div class="weekly-builder"><section class="weekly-section"><h3>01　配信先の授業集団</h3><div data-destinations class="weekly-options"></div></section><section class="weekly-section"><h3>02　出題範囲</h3><p class="weekly-hint">科目・章を切り替えても選択は保持されます。</p><div class="weekly-fields"><label>科目 <select data-subject></select></label><label>章 <select data-chapter></select></label></div><div data-units class="weekly-options"></div><ul data-ranges aria-label="選択した出題範囲"></ul></section><section class="weekly-section"><h3>03　出題設定</h3><div class="weekly-fields">'+
      '<label>出題数 <select data-count><option>10</option><option>30</option><option>50</option></select></label>'+
      '<label>制限時間（分） <input type="number" min="1" max="180" value="10" data-min></label>'+
      '<label>回答ロック（秒） <select data-lock><option>5</option><option>10</option></select></label>'+
      '<label>開始日 <input type="date" data-start></label><label>終了日 <input type="date" data-end></label></div></section>'+
      '<p role="status" class="weekly-summary"></p><button type="button" class="primary-button weekly-preview-button" data-preview>出題を確認する</button><div data-preview-output></div>'+
      '<details class="weekly-section weekly-monitor"><summary>配信・参加状況を確認</summary><label>授業集団 <select data-class></select></label><div data-current></div><button type="button" class="secondary-button" data-attendance>本日の参加状況</button><ol data-results aria-label="終了した生徒の結果"></ol></details></div>';
    const find=name=>body.querySelector("[data-"+name+"]");
    const status=body.querySelector("[role=status]"), ranges=new Set();
    const options=(select,items)=>select.replaceChildren(...items.map(([value,label])=>new Option(label,value)));
    const keys=[...new Set(pool.map(weekly.scope))].map(value=>({value,parts:JSON.parse(value)}));
    const subject=find("subject"), chapter=find("chapter");
    const updateUnits=()=>{
      const box=find("units");box.replaceChildren();
      const rows=keys.filter(k=>k.parts[0]===subject.value&&k.parts[2]===chapter.value).sort((a,b)=>lessonRank(a.parts[4])-lessonRank(b.parts[4]));
      for(const section of [...new Set(rows.map(k=>k.parts[3]))]){
        const group=rows.filter(k=>k.parts[3]===section), heading=document.createElement("div");
        heading.className="weekly-unit-heading";const title=document.createElement("strong");title.textContent=section||"単元";
        const all=document.createElement("button");all.type="button";all.className="weekly-select-all";all.textContent=group.every(k=>ranges.has(k.value))?"選択解除":"すべて選択";
        all.onclick=()=>{const clear=group.every(k=>ranges.has(k.value));for(const k of group){if(clear)ranges.delete(k.value);else ranges.add(k.value);}updateUnits();showRanges();};
        heading.append(title,all);box.append(heading);
        for(const k of group){const label=document.createElement("label"),cb=document.createElement("input");label.className="weekly-option";cb.type="checkbox";cb.value=k.value;cb.checked=ranges.has(k.value);cb.onchange=()=>{if(cb.checked)ranges.add(k.value);else ranges.delete(k.value);all.textContent=group.every(k=>ranges.has(k.value))?"選択解除":"すべて選択";showRanges();};label.append(cb,k.parts[4]||section);box.append(label);}
      }
    };
    const updateChapters=()=>{
      options(chapter,[...new Set(keys.filter(k=>k.parts[0]===subject.value).map(k=>k.parts[2]))].map(v=>[v,v]));
      updateUnits();
    };
    options(subject,[...new Set(keys.map(k=>k.parts[0]))].map(v=>[v,v]));
    if([...subject.options].some(o=>o.value==="数学Ⅱ")) subject.value="数学Ⅱ";
    options(find("class"),classes.map(c=>[c.id,c.name]));
    const preferredClass=window.MathPracticeStaff?.classId?.();
    if(classes.some(c=>c.id===preferredClass)) find("class").value=preferredClass; const destinations=find("destinations");for(const c of classes){const label=document.createElement("label"),cb=document.createElement("input");cb.type="checkbox";cb.value=c.id;cb.checked=c.id===find("class").value;label.className="weekly-option";label.append(cb,c.name);destinations.append(label);}if(!classes.length)destinations.append("配信可能な授業集団がありません。担当設定と利用状態を確認してください。");const chosen=()=>classes.filter(c=>[...destinations.querySelectorAll("input:checked")].some(e=>e.value===c.id));
    // The delivery now running for the selected group, with a button to end it (results are kept).
    const current=find("current");current.className="weekly-current";
    let currentToken=0;
    async function showCurrent(){
      const token=++currentToken, classId=find("class").value;
      current.textContent="";
      if(!classId) return;
      try {
        const snap=await weeklyEvent(classId).get({source:"server"});
        if(!live()||token!==currentToken) return;
        const ev=snap.data();
        if(!ev){current.textContent="この授業集団への配信：なし";return;}
        const fmt=t=>new Date(t.toMillis()).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo",month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
        const now=Date.now(), state=now<ev.from.toMillis()?"開始前":now<ev.until.toMillis()?"配信中":"終了";
        const info=document.createElement("p");
        info.innerHTML="<strong>現在の配信（"+state+"）</strong> "+ev.n+"問・"+ev.min+"分・回答ロック"+ev.lock+"秒・"+escapeHTML(fmt(ev.from))+"〜"+escapeHTML(fmt(ev.until));
        const end=document.createElement("button");end.type="button";end.className="secondary-button compact";end.textContent="配信を終了する";
        end.onclick=async()=>{
          if(!confirm("この授業集団への Weekly Challenge の配信を終了します（受験済みの結果は残ります）。よろしいですか？")) return;
          end.disabled=true;
          try {await weeklyEvent(classId).delete();if(live()) {status.textContent="配信を終了しました。";showCurrent();}}
          catch {if(live()) {status.textContent="配信を終了できません（Rules 更新前の可能性があります）。";end.disabled=false;}}
        };
        current.append(info,end);
      } catch {if(live()&&token===currentToken) current.textContent="現在の配信を確認できません。";}
    }
    find("class").addEventListener("change",showCurrent);showCurrent();
    find("start").value=find("end").value=weekly.dateKey();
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

    find("attendance").onclick=async()=>{
      const classId=find("class").value;
      if(!classId) return;
      try {
        const snap=await cloud().collection("mpWeeklyDaily").where("classId","==",classId).where("day","==",weekly.day()).limit(100).get();
        if(!live()) return;
        const rows=snap.docs.map(d=>d.data());
        const completed=rows.filter(r=>r.finishedAt).map(r=>({...r,elapsed:r.elapsedMs}))
          .sort((a,b)=>b.score-a.score || a.elapsed-b.elapsed || a.seat-b.seat);
        let rank=0;
        find("results").replaceChildren(...completed.map((entry,i)=>{
          if(i===0 || completed[i-1].score!==entry.score || completed[i-1].elapsed!==entry.elapsed) rank=i+1;
          const row=document.createElement("li");
          const who=window.MathPracticeStaff?.nameOf?.(entry.uid);
          row.textContent=rank+"位 · "+entry.seat+"番"+(who?" "+who:"")+" · "+entry.score+"/"+entry.n+"問正解 · "+Math.round((entry.elapsedMs||0)/1000)+"秒";
          return row;
        }));
        status.textContent=rows.length+"人が参加 · "+completed.length+"人が終了 · 受験中 "+(rows.length-completed.length)+"人";
      } catch {if(live()) status.textContent="参加状況を取得できません。";}
    };
    find("preview").onclick=async()=>{
      const n=Number(find("count").value), min=Number(find("min").value), lock=Number(find("lock").value);
      const start=find("start").value,end=find("end").value;
      const targets=chosen();
      const rows=selected(), output=find("preview-output");
      output.replaceChildren();
      if(!targets.length || !start || !end || start>end || end<weekly.dateKey() ||
        weekly.startOf(end)-weekly.startOf(start)>=32*weekly.DAY || ranges.size>100 ||
        ![10,30,50].includes(n) || !Number.isInteger(min) || min<1 || min>180 || ![5,10].includes(lock) || min*60<=n*lock) {
        status.textContent="対象クラス、期間、出題数、制限時間を確認してください。";return;
      }
      if(rows.length<n) {status.textContent="範囲内は "+rows.length+"問です。範囲または出題数を変更してください。";return;}
      const settings={id:crypto.randomUUID(),scopes:[...ranges],n,min,lock,
        from:new Date(weekly.startOf(start)),until:new Date(weekly.startOf(end)+weekly.DAY),updatedBy:cloudUser.uid};
      find("preview").disabled=true;
      try {
        const sample=weekly.draw(rows,n,"preview",weekly.day(),settings.id);
        const questions=await bank.questions(sample.map(q=>q.id));
        if(!live()) return;
        const heading=document.createElement("h3"), list=document.createElement("ol"), publish=document.createElement("button");
        heading.textContent=targets.map(c=>c.name).join("、")+" · "+n+"問 · "+min+"分 · 回答ロック "+lock+"秒 · "+start+"〜"+end;
        for(const q of questions){
          const row=document.createElement("li");
          row.innerHTML=richHTML(q,q.text);
          list.append(row);
        }
        publish.type="button";publish.className="primary-button";publish.textContent="選択した授業集団へ配信";
        publish.onclick=async()=>{
          if(!live()) return;
          publish.disabled=true;
          try {const batch=cloud().batch();for(const cls of targets)batch.set(weeklyEvent(cls.id),settings);await batch.commit();if(live()) {status.textContent=targets.length+"授業集団に配信しました。";showCurrent();}}
          catch {if(live()) {status.textContent="配信できません。クラスと権限を確認してください。";publish.disabled=false;}}
        };
        output.append(heading,list,publish);
        status.textContent="出題例です。生徒ごと・受験日ごとに問題が変わります。";
      } catch {if(live()) status.textContent="指定範囲の問題を取得できません。";}
      finally {find("preview").disabled=false;}
    };
    destinations.addEventListener("change",showRanges);for(const name of ["count","min","lock","start","end"])find(name).addEventListener("change",showRanges);showRanges();
  }
  // Weekly is offered everywhere; whether it may be used is decided by the Rules (mpSettings/weeklyRelease).
  const weeklyAvailable=true;
  let weeklyState=null, weeklyStateKey="";
  // Student home: 未受験 / 受験中 / 受験済み / 配信なし for today's Weekly (two reads, once a day per session).
  async function weeklyStatusFor(force){
    const classId=window.mathPracticeProfile?.classId, uid=cloudUser?.uid;
    if(preview||cloudRole!=="student"||!classId||!uid) return null;
    const day=weekly.day(), key=uid+":"+classId+":"+day;
    if(!force&&weeklyStateKey===key&&weeklyState) return weeklyState;
    weeklyStateKey=key;weeklyState={state:"確認中"};
    try {
      const [ev,claim]=await Promise.all([weeklyEvent(classId).get(),cloud().collection("mpWeeklyDaily").doc(day+"_"+uid).get()]);
      const e=ev.data(), c=claim.data(), now=Date.now();
      weeklyState=c?.finishedAt?{state:"受験済み",score:c.score,n:c.answered}:c?{state:"受験中"}
        :e&&now>=e.from.toMillis()&&now<e.until.toMillis()?{state:"未受験",n:e.n,min:e.min}:{state:"配信なし"};
    } catch(error) {weeklyState={state:error?.code==="permission-denied"?"準備中":"未確認"};}
    window.dispatchEvent(new Event("mathpractice-weekly-status"));
    return weeklyState;
  }
  window.MathPracticeWeeklyStatus={get:()=>weeklyState,refresh:weeklyStatusFor};
  document.querySelectorAll(".material-card").forEach(card=>{
    if(card.querySelector("h3")?.textContent!=="ウィークリーチャレンジ") return;
    if(!weeklyAvailable) return;
    const tag=card.querySelector(".material-tag");
    if(tag) tag.textContent="1日1回";
    const button=card.querySelector("button");
    if(!button) return;
    button.disabled=false;
    button.textContent=card.closest("#student-view")?"参加する":"配信・結果";
    button.onclick=weeklyOpen;
  });
  save();

// Recent weak-unit overview; no destructive history migration.
const weakOverview=document.createElement("section");weakOverview.className="panel";weakOverview.style.cssText="padding:16px;margin:12px 0";$("student-history").closest("details").before(weakOverview);
function renderWeakOverview(){
 const cutoff=new Date(today()+"T00:00:00Z");cutoff.setUTCDate(cutoff.getUTCDate()-13);const from=cutoff.toISOString().slice(0,10);
 const own=data.history.filter(h=>h.uid===cloudUser?.uid),recent=own.filter(h=>h.date>=from&&h.date<=today()),groups=new Map();
 const free=own.filter(h=>!h.practiceMode||h.practiceMode==="normal");
 const aggregate=window.MathPracticeAggregate?.aggregate(own)[0];
 const week=new Date(today()+"T00:00:00Z");week.setUTCDate(week.getUTCDate()-((week.getUTCDay()+6)%7));const weekStart=week.toISOString().slice(0,10);
 for(const h of recent){const k=JSON.stringify([h.subject,h.chapter,h.section,h.subunit]);const g=groups.get(k)||{n:0,c:0};g.n++;g.c+=h.correct?1:0;groups.set(k,g);}
 weakOverview.replaceChildren();const title=document.createElement("h3");title.textContent="フリー演習・苦手演習の進捗";weakOverview.append(title);const counts=document.createElement("p");counts.textContent="今日 "+(aggregate?.days[today()]?.free??0)+"問 ／ 今週 "+Object.entries(aggregate?.days||{}).filter(([d])=>d>=weekStart&&d<=today()).reduce((n,[,v])=>n+v.free,0)+"問 ／ 累計 "+(aggregate?.total.free??0)+"問";weakOverview.append(counts);
 const w=weakOptions(),seen=new Set();for(const g of w.ranked){if(seen.has(g.name))continue;seen.add(g.name);const p=document.createElement("p");p.textContent=g.name+"：克服進捗 "+g.progress+"/3日";weakOverview.append(p);if(seen.size===3)break;}
 if(!seen.size){const p=document.createElement("p");p.textContent="現在、苦手演習の対象はありません。";weakOverview.append(p);}
}
const rsWeakOverview=renderStudent;
// Read-only view for the dashboards (dashboard.js): figures only, no writes.
window.MathPracticeApp={
  dailyCount:()=>cloudReady&&["teacher","admin"].includes(cloudRole)?data.materials.filter(m=>m.published&&m.dailyChallenge?.enabled).length:null,
  ownHistory:()=>data.history.filter(h=>h.uid===cloudUser?.uid),
  dailyOptions:()=>cloudRole==="student"?dailyOptions().map(x=>({title:x.m.title,count:Math.min(x.qs.length,x.m.dailyChallenge?.count||5),done:data.history.some(h=>h.uid===cloudUser?.uid&&h.date===today()&&h.practiceMode==="daily5"&&h.materialId===x.m.id)})):[],
  today
};
renderStudent=function(){
  rsWeakOverview();
  if (cloudRole !== "student") return;
  renderWeakOverview();
  window.MathPracticeDashboard?.renderStudentHome();
  const visible = data.materials.filter(m=>m.published);
  const historyMaterials = new Set(data.history.filter(h=>h.uid===cloudUser?.uid).map(h=>h.materialId || null));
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
