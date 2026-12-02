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
  let data = structuredClone(initial);
  let activeMaterial = null, activeQuestions = [], activeIndex = 0, selectedChoice = null, answered = false;
  let cloudUser = null, cloudRole = "student", cloudReady = false;
  const cloud = () => window.mathPracticeFirebase?.db;
  async function loadCloudData() {
    const db = cloud(); if (!db || !cloudUser) return;
    try {
      const materialQuery = cloudRole === "teacher" ? db.collection("mathPracticeMaterials") : db.collection("mathPracticeMaterials").where("published", "==", true);
      const questionQuery = cloudRole === "teacher" ? db.collection("mathPracticeQuestions") : db.collection("mathPracticeQuestions").where("published", "==", true);
      const [materialsSnap, questionsSnap, attemptsSnap] = await Promise.all([materialQuery.get(), questionQuery.get(), (cloudRole === "teacher" ? db.collection("mathPracticeAttempts") : db.collection("mathPracticeAttempts").where("uid", "==", cloudUser.uid)).get()]);
      {
        data.materials = materialsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        data.questions = questionsSnap.docs.map(d => ({ id: d.id, ...d.data() }));
        if (!data.materials.length && !data.questions.length && cloudRole === "student") { data.materials=structuredClone(initial.materials); data.questions=structuredClone(initial.questions); }
      }
      data.history = attemptsSnap.docs.map(d => { const a=d.data(); return { ...a, id:d.id, questionText:a.questionText || data.questions.find(q=>q.id===a.questionId)?.text || a.questionId || "" }; });
      data.history.sort((a,b)=>(a.createdAt?.toMillis?.()||0)-(b.createdAt?.toMillis?.()||0)); cloudReady = true; renderStudent(); renderTeacher();
      if (cloudRole === "teacher") setCloudStatus("Firebase同期済み · 教員");
      else setCloudStatus("Firebase同期済み · 生徒");
    } catch (e) { console.error("Firestore load failed",e); setCloudStatus("Firebase接続済み・データ権限を確認"); }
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
    $("teacher-questions").innerHTML = data.questions.length ? data.questions.map(q => '<div class="admin-row"><div><strong>' + escapeHTML(q.text.slice(0, 55)) + (q.text.length > 55 ? "…" : "") + '</strong><small>' + escapeHTML([q.section,q.subunit,q.problemNumber,q.kind].filter(Boolean).join(' ／ ') || '未分類') + ' · ' + escapeHTML(data.materials.find(m => m.id === q.materialId)?.title || "教材なし") + ' · 正解 ' + "ABCD"[q.answer] + '</small></div><label class="check-label"><input type="checkbox" data-publish-question="' + escapeHTML(q.id) + '" ' + (q.published ? "checked" : "") + '> 公開</label></div>').join("") : '<div class="empty-state">問題がありません。「問題を追加」から登録してください。</div>';
    const groups=new Map(); for(const h of data.history){if(!groups.has(h.uid))groups.set(h.uid,[]);groups.get(h.uid).push(h);}
    $("teacher-insights").innerHTML = '<p>学習人数 '+groups.size+'人 · 総演習 '+data.history.length+'問</p>'+[...groups.values()].map(rows=>'<details class="panel"><summary>'+escapeHTML(rows[0].studentEmail||rows[0].uid)+' · '+rows.length+'問 · 正答率 '+Math.round(rows.filter(h=>h.correct).length/rows.length*100)+'% · 最終 '+escapeHTML(rows.at(-1).date)+'</summary>'+rows.map(h=>'<div class="history-row">'+escapeHTML(h.materialTitle)+' · '+escapeHTML(h.questionText)+' · '+(h.correct?'正解':'不正解')+'</div>').join('')+'</details>').join('');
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
  async function checkAnswer() {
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
    const id=crypto.randomUUID(); const record={uid:cloudUser?.uid || "", studentEmail:cloudUser?.email || "", date:today(), materialId:activeMaterial.id, materialTitle:activeMaterial.title, questionId:q.id, subject:q.subject||"数学A", chapter:q.chapter||"場合の数と確率", section:q.section||"未分類", subunit:q.subunit||"未分類", problemNumber:q.problemNumber||"", kind:q.kind||"未分類", correct, selected:selectedChoice, createdAt:firebase.firestore.FieldValue.serverTimestamp()};
    try { await writeCloud("mathPracticeAttempts",id,record); data.history.push({...record,id,questionText:q.text}); } catch(e) { answered=false; feedback.textContent="保存できませんでした。接続を確認して再度答え合わせしてください。"; $("question-choices").querySelectorAll("button").forEach(b=>b.disabled=false); setCloudStatus("同期エラー"); return; } renderStudent();
    $("check-answer").classList.add("hidden");
    $("next-question").textContent = activeIndex + 1 < activeQuestions.length ? "次の問題へ →" : "演習を終了する";
    $("next-question").classList.remove("hidden");
  }

  window.addEventListener("mathpractice-authenticated", async e=>{ cloudUser=e.detail.user; cloudRole=e.detail.viewRole==="student"?"student":e.detail.profile.role; cloudReady=false; data={materials:[],questions:[],history:[]}; await loadCloudData(); if(cloudReady) show(cloudRole==="teacher"?"teacher-view":"student-view"); });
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
  $("material-form").addEventListener("submit", async e => {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    const item = { id: "mat-" + Date.now(), title: f.get("title").trim(), unit: f.get("unit").trim(), published: f.get("published") === "on" }; try { await writeCloud("mathPracticeMaterials",item.id,item); data.materials.push(item); } catch(err){alert("保存できませんでした");return;}
    save(); $("material-form").reset(); $("material-dialog").close(); renderTeacher();
  });
  $("question-form").addEventListener("submit", async e => {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    const item = { id: "q-" + Date.now(), materialId: f.get("materialId"), text: f.get("text").trim(), choices: [0,1,2,3].map(i => f.get("choice" + i).trim()), answer: Number(f.get("answer")), explanation: f.get("explanation").trim(), published: f.get("published") === "on", subject:"数学A", chapter:"場合の数と確率", section:["集合の要素の個数","和の法則・積の法則","順列","円順列・重複順列","組合せ","同じものを含む順列"].includes(f.get("subunit"))?"場合の数":"確率", subunit:f.get("subunit"), problemNumber:f.get("problemNumber").trim(), kind:f.get("kind") }; try { await writeCloud("mathPracticeQuestions",item.id,item); data.questions.push(item); } catch(err){alert("保存できませんでした");return;}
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
  const importButton=document.createElement("button");
  importButton.className="secondary-button"; importButton.textContent="QS問題データ一括登録（JSON）";
  $("add-question").after(importButton);
  const picker=document.createElement("input"); picker.type="file"; picker.accept=".json,application/json"; picker.hidden=true; importButton.after(picker);
  importButton.onclick=()=>picker.click();
  picker.onchange=async()=>{
    if(cloudRole!=="teacher"||!cloudReady||!picker.files.length)return;
    importButton.disabled=true; let saved=0;
    try{
      const payload=JSON.parse(await picker.files[0].text());
      if(payload.schemaVersion!==1||!Array.isArray(payload.questions)||!payload.questions.length)throw Error("形式が違います");
      const ids=new Set(), originals=new Set(payload.questions.filter(q=>q.kind==="原題").map(q=>q.originalId));
      const rows=payload.questions.map(q=>{
        const c=q.classification;
        if(typeof q.id!=="string"||!q.id||q.id.includes("/")||ids.has(q.id)||!originals.has(q.originalId)||typeof q.text!=="string"||!q.text.trim()||!Array.isArray(q.choices)||q.choices.length!==4||q.choices.some(x=>typeof x!=="string"||!x.trim())||new Set(q.choices.map(x=>x.trim())).size!==4||!Number.isInteger(q.answer)||q.answer<0||q.answer>3||!c?.subunit)throw Error("不正な問題: "+q.id);
        ids.add(q.id); const {source,...fields}=q; return {...fields,sourceJson:JSON.stringify(source??null),subject:c.subject,chapter:c.chapter,section:c.section,subunit:c.subunit,materialId:"qs035-probability",published:false};
      });
      if(!confirm(rows.length+"問を非公開で登録します。既存IDは上書きせずスキップします。続行しますか？"))return;
      const db=cloud(), existing=new Set(data.questions.map(q=>q.id)), pending=rows.filter(q=>!existing.has(q.id));
      if(!data.materials.some(m=>m.id==="qs035-probability"))await writeCloud("mathPracticeMaterials","qs035-probability",{title:"場合の数と確率（QS）",unit:"数学A",published:false});
      for(let i=0;i<pending.length;i+=100){
        const batch=db.batch(); for(const q of pending.slice(i,i+100))batch.set(db.collection("mathPracticeQuestions").doc(q.id),firestoreSafe(q));
        await batch.commit(); saved+=pending.slice(i,i+100).length; importButton.textContent="登録中 "+saved+"/"+pending.length;
      }
      await loadCloudData(); alert("登録完了: "+saved+"問／既存スキップ: "+(rows.length-pending.length)+"問");
    }catch(e){alert("登録中断: "+e.message+"（今回登録済み "+saved+"問）");await loadCloudData();}
    finally{picker.value="";importButton.disabled=false;importButton.textContent="QS問題データ一括登録（JSON）";}
  };
  const curriculum={"数学Ⅰ":["数と式","集合と命題","二次関数","図形と計量","データの分析"],"数学Ⅱ":["式と証明","複素数と方程式","図形と方程式","三角関数","指数関数・対数関数","微分法と積分法"],"数学Ⅲ":["極限","微分法","積分法"],"数学A":["場合の数と確率","図形の性質","数学と人間の活動"],"数学B":["数列","統計的な推測","数学と社会生活"],"数学C":["ベクトル","平面上の曲線と複素数平面","数学的な表現の工夫"]};
  const normalizeSubject=s=>String(s||"").replace(/数学[1１I]/g,"数学Ⅰ").replace(/数学[2２]/g,"数学Ⅱ").replace(/数学[3３]/g,"数学Ⅲ").replace(/数学Ａ/g,"数学A").replace(/数学Ｂ/g,"数学B").replace(/数学Ｃ/g,"数学C");
  const scope={teacher:"数学A",student:"数学A"};
  const chapterOf=m=>m.chapter||m.title.replace(/（QS）$/,"");
  const sections={"場合の数":["集合の要素の個数","和の法則・積の法則","順列","円順列・重複順列","組合せ","同じものを含む順列"],"確率":["事象と確率","確率の基本性質","和事象・排反事象","余事象の確率","独立な試行","反復試行の確率","条件付き確率","期待値"]};
  function counts(qs){return qs.length+"問 · 原題 "+qs.filter(q=>q.kind==="原題").length+" · 類題 "+qs.filter(q=>q.kind==="類題").length+" · 公開 "+qs.filter(q=>q.published).length;}
  function hierarchy(role){
    const teacher=role==="teacher", subject=scope[role], target=$(teacher?"teacher-materials":"student-materials");
    const mats=data.materials.filter(m=>(teacher||m.published)&&normalizeSubject(m.subject||m.unit)===subject);
    const chapters=[...new Set([...curriculum[subject],...mats.map(chapterOf)])];
    const qsFor=ms=>data.questions.filter(q=>ms.some(m=>m.id===q.materialId)&&(teacher||q.published));
    const buttons=Object.keys(curriculum).map(k=>'<button type="button" data-subject="'+k+'" style="padding:18px 8px;border:1px solid #c9d6e8;border-radius:12px;font:inherit;font-weight:700;background:'+(k===subject?'#2358ac;color:white':'white;color:#2358ac')+'">'+k+'</button>').join("");
    const summary=(name,qs)=>'<summary style="cursor:pointer;padding:12px;font-weight:700">'+escapeHTML(name)+' <small style="font-weight:400;color:#65758b">'+escapeHTML(counts(qs))+'</small></summary>';
    target.style.display="block";
    target.innerHTML='<div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:20px">'+buttons+'</div><h3>'+subject+' — 単元一覧</h3>'+chapters.map(ch=>{
      const ms=mats.filter(m=>chapterOf(m)===ch), qs=qsFor(ms);
      const secNames=[...new Set([...(subject==="数学A"&&ch==="場合の数と確率"?Object.keys(sections):[]),...qs.map(q=>q.section||"未分類")])];
      const materialRows=ms.map(m=>'<div class="admin-row"><div>'+escapeHTML(m.title)+'</div>'+(teacher?'<label><input type="checkbox" data-publish-material="'+escapeHTML(m.id)+'" '+(m.published?'checked':'')+'> 公開</label>':'<button class="primary-button" data-start="'+escapeHTML(m.id)+'" '+(publishedQuestions(m.id).length?'':'disabled')+'>演習を始める</button>')+'</div>').join("");
      return '<details class="panel" style="margin:10px 0">'+summary(ch,qs)+materialRows+(!ms.length?'<p style="padding:12px">教材未登録</p>':'')+secNames.map(sec=>{
        const sq=qs.filter(q=>(q.section||"未分類")===sec);
        const units=[...new Set([...(subject==="数学A"&&ch==="場合の数と確率"?sections[sec]||[]:[]),...sq.map(q=>q.subunit||"未分類")])];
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
      const b=e.target.closest("[data-subject]");if(!b)return;scope[role]=b.dataset.subject;hierarchy(role);
    });
  }
  const unitField=$("material-form").querySelector('[name="unit"]');
  if(unitField){const select=document.createElement("select");select.name="unit";select.required=true;select.className=unitField.className;for(const name of Object.keys(curriculum)){select.add(new Option(name,name));}unitField.replaceWith(select);$("add-material").addEventListener("click",()=>{select.value=scope.teacher;});}
  save();
})();