(() => {
  const STORE = "bb-math-practice-v01";
  const today = () => new Date().toISOString().slice(0, 10);
  const initial = {
    materials: [{ id: "math-a-prob", title: "場合の数と確率", unit: "数学A", published: true }],
    questions: [
      { id: "demo-q1", materialId: "math-a-prob", text: "赤玉3個、白玉2個が入った袋から玉を1個取り出すとき、白玉を取り出す確率を求めなさい。", choices: ["1/5", "2/5", "3/5", "1/2"], answer: 1, explanation: "玉は全部で3+2=5個。そのうち白玉は2個なので、確率は 2/5 です。", published: true, kind: "デモ問題" }
    ],
    history: []
  };
  let data = load();
  let activeMaterial = null, activeQuestions = [], activeIndex = 0, selectedChoice = null, answered = false;\n  let cloudUser = null, cloudRole = "student", cloudReady = false;\n  const cloud = () => window.mathPracticeFirebase?.db;\n  async function loadCloudData() {\n    const db = cloud(); if (!db || !cloudUser) return;\n    try {\n      const materialQuery = cloudRole === "teacher" ? db.collection("mathPracticeMaterials") : db.collection("mathPracticeMaterials").where("published", "==", true);\n      const questionQuery = cloudRole === "teacher" ? db.collection("mathPracticeQuestions") : db.collection("mathPracticeQuestions").where("published", "==", true);\n      const [materialsSnap, questionsSnap, attemptsSnap] = await Promise.all([materialQuery.get(), questionQuery.get(), (cloudRole === "teacher" ? db.collection("mathPracticeAttempts") : db.collection("mathPracticeAttempts").where("uid", "==", cloudUser.uid)).get()]);\n      if (!materialsSnap.empty || !questionsSnap.empty) {\n        data.materials = materialsSnap.docs.map(d => ({ id: d.id, ...d.data() }));\n        data.questions = questionsSnap.docs.map(d => ({ id: d.id, ...d.data() }));\n      }\n      data.history = attemptsSnap.docs.map(d => { const a=d.data(); return { id:d.id, date:a.date, materialTitle:a.materialTitle, questionText:a.questionText, correct:a.correct, selected:a.selected }; });\n      cloudReady = true; save(); renderStudent(); renderTeacher();\n      if (cloudRole === "teacher") setCloudStatus("Firebase同期済み · 教員");\n      else setCloudStatus("Firebase同期済み · 生徒");\n    } catch (e) { console.error("Firestore load failed",e); setCloudStatus("Firebase接続済み・データ権限を確認"); }\n  }\n  function setCloudStatus(message) { const el=$("save-status"); if(el){el.textContent=message;el.dataset.state="connected";} }\n  async function writeCloud(collection,id,payload) { const db=cloud(); if(!db||!cloudUser||!cloudReady)return; try{await db.collection(collection).doc(id).set(payload,{merge:true});}catch(e){console.error("Firestore write failed",e);setCloudStatus("同期エラー · 権限を確認");} }

  function load() {
    try { const raw = localStorage.getItem(STORE); return raw ? { ...initial, ...JSON.parse(raw) } : structuredClone(initial); }
    catch { return structuredClone(initial); }
  }
  function save() {
    localStorage.setItem(STORE, JSON.stringify(data));
    const status = document.getElementById("save-status");
    if (status) status.textContent = "このブラウザに保存済み";
  }
  const $ = id => document.getElementById(id);
  const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
  function show(view) {
    ["welcome-view","student-view","teacher-view","practice-view"].forEach(id => $(id).classList.toggle("hidden", id !== view));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function publishedQuestions(materialId) { return data.questions.filter(q => q.materialId === materialId && q.published); }

  function renderStudent() {
    const published = data.materials.filter(m => m.published);
    const answeredToday = data.history.filter(h => h.date === today());
    const correct = data.history.filter(h => h.correct).length;
    $("today-count").innerHTML = answeredToday.length + "<span>問</span>";
    $("total-correct").innerHTML = correct + "<span>問</span>";
    $("accuracy").innerHTML = (data.history.length ? Math.round(correct / data.history.length * 100) : "—") + "<span>%</span>";
    $("material-count").textContent = "公開教材 " + published.length + "件";
    $("student-materials").innerHTML = published.length ? published.map(m => {
      const count = publishedQuestions(m.id).length;
      return '<article class="material-card"><span class="material-tag">' + escapeHTML(m.unit) + '</span><h3>' + escapeHTML(m.title) + '</h3><p>公開問題 ' + count + '問</p><button class="primary-button" data-start="' + escapeHTML(m.id) + '" ' + (count ? "" : "disabled") + '>演習を始める →</button></article>';
    }).join("") : '<div class="panel empty-state">現在公開されている教材はありません。</div>';
    $("student-history").innerHTML = data.history.length ? [...data.history].reverse().slice(0, 8).map(h => '<div class="history-row"><div><strong>' + escapeHTML(h.materialTitle) + '</strong><small>' + escapeHTML(h.date) + ' · ' + escapeHTML(h.questionText.slice(0, 42)) + '</small></div><span class="' + (h.correct ? "good" : "bad") + '">' + (h.correct ? "正解" : "不正解") + '</span></div>').join("") : "まだ学習記録がありません。教材を選んで演習を始めましょう。";
  }
  function renderTeacher() {
    $("teacher-materials").innerHTML = data.materials.length ? data.materials.map(m => '<div class="admin-row"><div><strong>' + escapeHTML(m.title) + '</strong><small>' + escapeHTML(m.unit) + ' · 問題 ' + data.questions.filter(q => q.materialId === m.id).length + '問</small></div><label class="check-label"><input type="checkbox" data-publish-material="' + escapeHTML(m.id) + '" ' + (m.published ? "checked" : "") + '> 公開</label></div>').join("") : '<div class="empty-state">教材がありません。「教材を追加」から登録してください。</div>';
    $("teacher-questions").innerHTML = data.questions.length ? data.questions.map(q => '<div class="admin-row"><div><strong>' + escapeHTML(q.text.slice(0, 55)) + (q.text.length > 55 ? "…" : "") + '</strong><small>' + escapeHTML(data.materials.find(m => m.id === q.materialId)?.title || "教材なし") + ' · 正解 ' + "ABCD"[q.answer] + '</small></div><label class="check-label"><input type="checkbox" data-publish-question="' + escapeHTML(q.id) + '" ' + (q.published ? "checked" : "") + '> 公開</label></div>').join("") : '<div class="empty-state">問題がありません。「問題を追加」から登録してください。</div>';
    $("teacher-insights").innerHTML = '<div class="stats-grid"><article class="stat-card"><span>登録教材</span><strong>' + data.materials.length + '</strong></article><article class="stat-card"><span>登録問題</span><strong>' + data.questions.length + '</strong></article><article class="stat-card"><span>演習回答</span><strong>' + data.history.length + '</strong></article></div><p class="muted">現在はこのブラウザ内のデモ記録を表示しています。Firebase連携後にクラス・生徒別の集計へ拡張します。</p>';
    $("question-material").innerHTML = data.materials.map(m => '<option value="' + escapeHTML(m.id) + '">' + escapeHTML(m.title) + '</option>').join("");
  }
  function startPractice(materialId) {
    activeMaterial = data.materials.find(m => m.id === materialId);
    activeQuestions = publishedQuestions(materialId);
    activeIndex = 0; selectedChoice = null; answered = false;
    if (!activeQuestions.length) return;
    renderQuestion(); show("practice-view");
  }
  function renderQuestion() {
    const q = activeQuestions[activeIndex];
    selectedChoice = null; answered = false;
    $("practice-progress").textContent = "QUESTION " + (activeIndex + 1) + " / " + activeQuestions.length;
    $("progress-fill").style.width = (activeIndex / activeQuestions.length * 100) + "%";
    $("practice-unit").textContent = activeMaterial.unit;
    $("practice-kind").textContent = q.kind || "演習問題";
    $("question-number").textContent = "QUESTION " + String(activeIndex + 1).padStart(2, "0");
    $("question-text").textContent = q.text;
    $("question-choices").innerHTML = q.choices.map((choice, i) => '<button class="choice-button" data-choice="' + i + '"><span class="choice-key">' + "ABCD"[i] + '</span><span>' + escapeHTML(choice) + '</span></button>').join("");
    $("answer-feedback").className = "feedback hidden";
    $("check-answer").classList.remove("hidden"); $("check-answer").disabled = true;
    $("next-question").classList.add("hidden");
  }
  function checkAnswer() {
    if (selectedChoice === null || answered) return;
    answered = true;
    const q = activeQuestions[activeIndex], correct = selectedChoice === Number(q.answer);
    const feedback = $("answer-feedback");
    feedback.className = "feedback " + (correct ? "correct" : "incorrect");
    feedback.innerHTML = '<strong>' + (correct ? "正解！" : "もう一歩！ 正解は " + "ABCD"[q.answer] + " です") + '</strong>' + escapeHTML(q.explanation || "解説はまだ登録されていません。");
    $("question-choices").querySelectorAll("button").forEach((button, i) => {
      button.disabled = true;
      if (i === Number(q.answer)) button.classList.add("selected");
    });
    data.history.push({ date: today(), materialTitle: activeMaterial.title, questionText: q.text, correct, selected: selectedChoice });
    save(); renderStudent();
    $("check-answer").classList.add("hidden");
    $("next-question").textContent = activeIndex + 1 < activeQuestions.length ? "次の問題へ →" : "演習を終了する";
    $("next-question").classList.remove("hidden");
  }

  document.querySelectorAll("[data-role]").forEach(button => button.addEventListener("click", () => {
    if (button.dataset.role === "student") { renderStudent(); show("student-view"); }
    else { renderTeacher(); show("teacher-view"); }
  }));
  document.querySelectorAll("[data-back]").forEach(button => button.addEventListener("click", () => show("welcome-view")));
  $("back-to-student").addEventListener("click", () => { renderStudent(); show("student-view"); });
  $("student-materials").addEventListener("click", e => { const button = e.target.closest("[data-start]"); if (button) startPractice(button.dataset.start); });
  $("question-choices").addEventListener("click", e => {
    const button = e.target.closest("[data-choice]");
    if (!button || answered) return;
    selectedChoice = Number(button.dataset.choice);
    $("question-choices").querySelectorAll(".choice-button").forEach(b => b.classList.toggle("selected", b === button));
    $("check-answer").disabled = false;
  });
  $("check-answer").addEventListener("click", checkAnswer);
  $("next-question").addEventListener("click", () => {
    if (activeIndex + 1 < activeQuestions.length) { activeIndex++; renderQuestion(); }
    else { renderStudent(); show("student-view"); }
  });
  document.querySelectorAll("[data-tab]").forEach(button => button.addEventListener("click", () => {
    document.querySelectorAll("[data-tab]").forEach(b => b.classList.toggle("active", b === button));
    document.querySelectorAll(".teacher-tab").forEach(tab => tab.classList.add("hidden"));
    $("teacher-" + button.dataset.tab + "-tab").classList.remove("hidden");
  }));
  $("add-material").addEventListener("click", () => $("material-dialog").showModal());
  $("add-question").addEventListener("click", () => { renderTeacher(); if (!data.materials.length) return alert("先に教材を追加してください。"); $("question-dialog").showModal(); });
  document.querySelectorAll("[data-close]").forEach(button => button.addEventListener("click", () => $(button.dataset.close).close()));
  $("material-form").addEventListener("submit", e => {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    data.materials.push({ id: "mat-" + Date.now(), title: f.get("title").trim(), unit: f.get("unit").trim(), published: f.get("published") === "on" });
    save(); e.currentTarget.reset(); $("material-dialog").close(); renderTeacher();
  });
  $("question-form").addEventListener("submit", e => {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    data.questions.push({ id: "q-" + Date.now(), materialId: f.get("materialId"), text: f.get("text").trim(), choices: [0,1,2,3].map(i => f.get("choice" + i).trim()), answer: Number(f.get("answer")), explanation: f.get("explanation").trim(), published: f.get("published") === "on", kind: "教員登録" });
    save(); e.currentTarget.reset(); $("question-dialog").close(); renderTeacher();
  });
  $("teacher-materials").addEventListener("change", e => {
    const id = e.target.dataset.publishMaterial; if (!id) return;
    const material = data.materials.find(m => m.id === id); if (material) material.published = e.target.checked;
    save(); renderTeacher();
  });
  $("teacher-questions").addEventListener("change", e => {
    const id = e.target.dataset.publishQuestion; if (!id) return;
    const question = data.questions.find(q => q.id === id); if (question) question.published = e.target.checked;
    save(); renderTeacher();
  });
  save();
})();