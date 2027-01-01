// The real app against a synthetic catalog of about 40,000 questions (no Firebase, no real questions or people).
//   NODE_PATH=<playwright> BROWSERS=chromium,webkit node tests/large-catalog-browser.cjs
// Checks on a phone screen: the page never freezes after sign-in, every subject × chapter × level lists exactly its own
// questions, and every student mode that needs no class delivery starts, shows four choices, formulas and a solution.
const https=require("node:https"),{execFileSync}=require("node:child_process"),os=require("node:os"),fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const playwright=require("playwright");
const {build,hierarchy}=require("../question-bank-build.cjs");
const root=path.resolve(__dirname,".."),PORT=8127,ORIGIN="https://127.0.0.1:"+PORT;
// WebKit keeps device copies (Cache Storage) only on https pages, as in production: a throwaway certificate for this run.
const tls=fs.mkdtempSync(path.join(os.tmpdir(),"mp-tls-"));
execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes","-days","2","-subj","/CN=127.0.0.1","-keyout",tls+"/key.pem","-out",tls+"/cert.pem"],{stdio:"ignore"});
const UNITS=Number(process.env.UNITS||12); // per material: 12 → 38,880 questions, 16 → 51,840, 31 → 100,440
const MAX_FREEZE=Number(process.env.MAX_FREEZE_MS||1500);

// ---- synthetic catalog: 6 subjects × 3 chapters × 3 levels × 12 units × 60 questions = 38,880
const LEVELS=["beginner","standard","advanced"];
const CHAPTERS={"数学Ⅰ":["数と式","二次関数","データの分析"],"数学Ⅱ":["式と証明","三角関数","微分法と積分法"],"数学Ⅲ":["関数と極限","微分法","積分法"],
  "数学A":["場合の数","確率","図形の性質"],"数学B":["数列","統計的な推測","数学と社会生活"],"数学C":["ベクトル","平面上の曲線と複素数平面","数学的な表現の工夫"]};
const FORMULAS=["\\frac{n+1}{\\sqrt{n^{2}+3}}","\\left(\\frac{1}{2}\\right)^{n}","\\sqrt{2+\\sqrt{3}}","lim_{x→ -∞}\\frac{\\sin x}{x}","∫_{0}^{π}x\\cos x\\, dx",
  "\\overrightarrow{AB}\\cdot\\vec{b}","\\left|x-2\\right|\\le 3","n(A∩ B)","∠ BIC=120°","x^{\\frac{2}{3}}+\\alpha"];
const rows=[],docs={},cells=[];
let serial=0;
for(const [subject,chapters] of Object.entries(CHAPTERS))for(const chapter of chapters)for(const level of LEVELS){
  const materialId=["syn",Object.keys(CHAPTERS).indexOf(subject),chapters.indexOf(chapter),level].join("-");
  docs["mathPracticeMaterials/"+materialId]={title:chapter+"（"+subject+"・"+level+"）",subject,unit:subject,chapter,level,published:true};
  for(let u=0;u<UNITS;u++)for(let i=0;i<60;i++){
    const f=FORMULAS[serial%FORMULAS.length],id="syn-"+String(++serial).padStart(6,"0");
    rows.push({id,materialId,subject,chapter,section:chapter,subunit:"単元"+(u+1),kind:"類題",originalId:materialId+"-o"+(u*3+i%3),problemNumber:String(u*3+i%3+1),
      text:"合成問題 "+serial+"：$"+f+"$ について、正しいものを選べ。",choices:["$"+f+"$","$-"+(serial%97+1)+"$","$\\frac{"+(serial%89+1)+"}{7}$","$\\sqrt{"+(serial%83+2)+"}$"],
      answer:0,explanation:"方針：$"+f+"$ を整理する。\n答え：$"+f+"$",mathFormat:"texlite1",published:true});
  }
  cells.push([subject,chapter,level,UNITS*60]);
}
const files=hierarchy(build(rows,rows.map(q=>q.id)),"synthetic").files;
for(const [name,body] of Object.entries(files))
  docs[name==="manifest.json"?"mpCatalog/current":(name.startsWith("index/")?"mpCatalogPages/":"mpUnits/")+name.replace("index/","").replace(".json","")]={body};
const PAGES=Object.keys(files).filter(f=>f.startsWith("index/")).length;
const first=docs["mathPracticeMaterials/syn-3-0-standard"];
first.dailyChallenge={enabled:true,units:["単元1"],count:2};
first.unitTest={enabled:true,units:["単元2"],count:2};
const jst=n=>new Date(Date.now()+324e5-n*864e5).toISOString().slice(0,10);
const history=Array.from({length:400},(_,i)=>{const q=rows[Math.floor(i*rows.length/400)],d=i%8;
  return {uid:"u1",classId:"c1",questionId:q.id,materialId:q.materialId,subject:q.subject,chapter:q.chapter,section:q.section,subunit:q.subunit,originalId:q.originalId,
    problemNumber:q.problemNumber,correct:i%3>0,date:jst(d),at:Date.now()-d*864e5,practiceMode:"normal"};});

// ---- read-only stand-in for the Firebase compat SDK; documents come from this server and every read is counted
const sdk=`(()=>{class TS{constructor(m){this.m=m}static fromMillis(m){return new TS(m)}static now(){return new TS(Date.now())}toMillis(){return this.m}toDate(){return new Date(this.m)}}
const S=window.__reads={docs:0,busy:0},meta={fromCache:false},snap=(id,d)=>({id,exists:d!=null,data:()=>d??undefined,get:k=>d?.[k],metadata:meta});
const own={"mpAccess/u1":{status:"approved",role:"student",classId:"c1",number:1,name:"合成"},"mpSettings/access":{paused:false}};
async function get(p){S.docs++;S.busy++;try{const id=p.split("/").at(-1);if(own[p])return snap(id,own[p]);const r=await fetch("/__db/"+p);return snap(id,r.ok?await r.json():null)}finally{S.busy--}}
function query(p){const q={get:async()=>{let ds=[];if(p==="mathPracticeMaterials"||p==="mathPracticeAttempts"){const r=await(await fetch("/__db/"+p)).json();ds=Object.entries(r).map(([k,v])=>snap(k,v.at?{...v,createdAt:new TS(v.at)}:v))}S.docs+=ds.length;return{docs:ds,size:ds.length,empty:!ds.length,forEach:f=>ds.forEach(f),metadata:meta}},
onSnapshot:(a,b)=>{const f=typeof a==="function"?a:b;setTimeout(()=>f({docs:[],size:0,empty:true,forEach(){},docChanges:()=>[],metadata:meta}));return()=>{}},doc:i=>ref(p+"/"+(i||"auto"))};for(const k of["where","orderBy","limit","startAfter","limitToLast"])q[k]=()=>q;return q}
function ref(p){return{id:p.split("/").at(-1),path:p,get:()=>get(p),set:async()=>{},update:async()=>{},delete:async()=>{},collection:c=>query(p+"/"+c),onSnapshot:(a,b)=>{const f=typeof a==="function"?a:b;get(p).then(f);return()=>{}}}}
const db={collection:query,doc:ref,collectionGroup:query,batch:()=>({set(){},update(){},delete(){},commit:async()=>{}}),runTransaction:async f=>f({get:r=>r.get(),set(){},update(){}})};
const auth={currentUser:{uid:"u1",getIdTokenResult:async()=>({signInProvider:"google.com"})},onAuthStateChanged:f=>setTimeout(()=>f(auth.currentUser)),signOut:async()=>{}};
const F={apps:[],initializeApp:c=>{const a={options:c,name:"math-practice"};F.apps.push(a);return a},auth:()=>auth,firestore:()=>db};
F.firestore.Timestamp=TS;F.firestore.FieldValue={serverTimestamp:()=>new TS(Date.now()),increment:v=>v,arrayUnion:(...x)=>x,delete:()=>null};F.firestore.FieldPath={documentId:()=>"__name__"};F.auth.GoogleAuthProvider=function(){};window.firebase=F})();`;
const lists={mathPracticeMaterials:Object.fromEntries(Object.entries(docs).filter(([k])=>k.startsWith("mathPracticeMaterials/")).map(([k,v])=>[k.split("/")[1],v])),
  mathPracticeAttempts:Object.fromEntries(history.map((h,i)=>["h"+i,h]))};
const types={".js":"text/javascript",".css":"text/css",".html":"text/html",".woff2":"font/woff2",".png":"image/png",".webp":"image/webp"};
const server=https.createServer({key:fs.readFileSync(tls+"/key.pem"),cert:fs.readFileSync(tls+"/cert.pem")},(req,res)=>{
  const p=decodeURIComponent(new URL(req.url,ORIGIN).pathname),send=(s,t,b)=>{res.writeHead(s,{"Content-Type":t});res.end(b);};
  if(p.startsWith("/__db/")){const k=p.slice(6),v=k.includes("/")?docs[k]:lists[k]||{};return v?send(200,"application/json",JSON.stringify(v)):send(404,"text/plain","");}
  const file=path.join(root,p==="/"?"index.html":p);
  if(!file.startsWith(root)||!fs.existsSync(file)||fs.statSync(file).isDirectory())return send(404,"text/plain","");
  send(200,types[path.extname(file)]||"application/octet-stream",fs.readFileSync(file));
});

async function run(name){
  let browser;
  try{
  const executablePath=name==="chromium"?process.env.CHROMIUM_PATH:undefined;
  // A profile on disk, as on a real device: WebKit drops Cache Storage at a reload in a private (ephemeral) context.
  const context=browser=await playwright[name].launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(),"mp-profile-")),{...(executablePath?{executablePath,args:["--no-sandbox"]}:{}),
    ignoreHTTPSErrors:true,viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:name!=="firefox",hasTouch:true});
  await context.route(/gstatic\.com\/firebasejs/,r=>r.fulfill({contentType:"text/javascript",body:r.request().url().includes("app-compat")?sdk:""}));
  await context.route(/fonts\.(googleapis|gstatic)\.com/,r=>r.fulfill({contentType:"text/css",body:""}));
  if(process.env.CSS_OFF)await context.addInitScript(css=>addEventListener("DOMContentLoaded",()=>{const e=document.createElement("style");e.textContent=css;document.head.append(e);}),{motion:"*,*::before,*::after{transition:none!important;animation:none!important}",
    filter:"*,*::before,*::after,::backdrop{filter:none!important;backdrop-filter:none!important}",transform:"button,button:hover,button:active{transform:none!important}",
    all:"*,*::before,*::after,::backdrop{transition:none!important;animation:none!important;filter:none!important;backdrop-filter:none!important}button,button:hover,button:active{transform:none!important}"}[process.env.CSS_OFF]);
  const page=await context.newPage(),errors=[],shot=async n=>{if(process.env.E2E_OUT){fs.mkdirSync(process.env.E2E_OUT,{recursive:true});await page.screenshot({path:path.join(process.env.E2E_OUT,name+"-"+n+".png"),fullPage:true});}};
  // Where a run stopped, and whether the page died or only stopped answering.
  const t0=Date.now(),step=x=>console.log("STEP "+((Date.now()-t0)/1000).toFixed(1)+"s "+x);
  page.on("crash",()=>step("PAGE CRASHED"));
  // WebKit writes this line itself when a page was left while a device copy was being written (DOMCache.cpp, only for a
  // stopped page); the test tool calls it a page error. It is counted. The app's own exceptions are caught inside the page.
  let left=0;
  { // Real exceptions of the app, seen from inside each document (independent of what the test tool calls an error).
    await context.addInitScript(()=>{const id=Math.random().toString(36).slice(2,6),say=x=>console.log("DOC "+id+" "+Math.round(performance.now())+"ms "+x);say("start");
      addEventListener("unhandledrejection",e=>say("UNHANDLED "+e.reason));addEventListener("error",e=>say("ERROR "+e.message));addEventListener("pagehide",()=>say("pagehide"));});
    page.on("console",m=>{if(m.text().startsWith("DOC ")){step(m.text());if(/UNHANDLED|ERROR/.test(m.text()))errors.push(m.text());}});
  }
  page.on("pageerror",e=>{if(name==="webkit"&&(e.name+": "+e.message).includes("Cache API operation failed: Context is stopped")){left++;return;}errors.push(e.message);console.log("STEP PAGE ERROR "+(e.name+": "+e.message+" "+(e.stack||"")).replace(/\s+/g," ").slice(0,500));});
  page.on("dialog",d=>d.accept());
  const signIn=async()=>{
    step("sign in");
    await page.goto(ORIGIN+"/index.html");
    await page.waitForFunction(()=>window.mathPracticeUser);
    // The longest time during which the page could not react (works in every engine).
    await page.evaluate(()=>{let t=performance.now();setInterval(()=>{const n=performance.now();window.__gap=Math.max(window.__gap||0,n-t-20);t=n;},20);});
    await page.evaluate(()=>{window.__gap=0;window.dispatchEvent(new CustomEvent("mathpractice-authenticated",{detail:{user:mathPracticeUser,
      profile:{status:"approved",role:"student",classId:"c1",number:1,name:"合成"},viewRole:"student"}}));});
    await page.waitForFunction(n=>{const s=window.mathPracticeBankStats;return s&&(s.mpCatalogPages||0)+s.cacheHits>=n&&!__reads.busy;},PAGES,{timeout:120000});
    await page.waitForTimeout(4000);
    return page.evaluate(()=>Math.round(window.__gap));
  };
  // The released shell starts on ホーム. Use its visible 学ぶ navigation before checking legacy exercise panels.
  const openLearn = async () => {
    if (await page.evaluate(() => window.MathPracticeFeatures?.shell === true)) await page.getByRole("navigation", {name:"生徒の画面"}).getByRole("button", {name:"学ぶ",exact:true}).click();
  };
  const freeze=await signIn();
  assert(freeze<MAX_FREEZE,name+": the page froze for "+freeze+" ms after sign-in");
  step("home "+freeze+" ms");await shot("home");await openLearn();
  // Free practice: level, chapter and subject select exactly their own questions.
  await page.evaluate(()=>document.querySelector("[data-mode=free] button").click());
  const wrong=await page.evaluate(list=>{
    const f=k=>document.querySelector('#student-free-settings [data-f="'+k+'"]'),bad=[];
    const set=(k,v)=>{f(k).value=v;f(k).dispatchEvent(new Event("change",{bubbles:true}));};
    for(const [s,c,l,n] of list){set("subject",s);set("chapter",c);set("level",l);if(f("status").textContent!=="対象 "+n+"問")bad.push([s,c,l,f("status").textContent]);}
    return bad;},cells);
  assert.deepEqual(wrong,[]);
  // 節 → 小単元 → 出題形式: folding, 章・節 in one tap, partly chosen, and the choice kept when the level changes.
  const free=page.locator("#student-free-settings"),status=()=>free.locator('[data-f="status"]').textContent(),box=(level,i=0)=>free.locator('input[data-level="'+level+'"]').nth(i);
  const all=await status(),mixed=level=>box(level).evaluate(x=>x.indeterminate);
  assert.equal(await box("unit").isVisible(),await free.locator(".range-toggle").first().getAttribute("aria-expanded")==="true");
  await box("chapter").uncheck();assert.equal(await status(),"対象 0問");
  const toggle=free.locator(".range-toggle").first();if(await toggle.getAttribute("aria-expanded")==="false")await toggle.click();
  await box("unit",1).check();assert.equal(await status(),"対象 60問");
  assert(await mixed("chapter")&&await mixed("section"),"partly chosen is shown");
  assert.match(await free.locator('label:has([data-level="chapter"])').innerText(),/一部選択 60 \/ /);
  const level=await free.locator('[data-f="level"]').inputValue();
  await free.locator('[data-f="level"]').selectOption(level==="beginner"?"advanced":"beginner");assert.equal(await status(),"対象 60問");
  await free.locator('[data-f="level"]').selectOption(level);assert.equal(await status(),"対象 60問");
  assert(await page.evaluate(()=>[...document.querySelectorAll(".range-row")].filter(x=>x.offsetParent).every(x=>x.getBoundingClientRect().height>=44)&&document.documentElement.scrollWidth<=innerWidth+1),"rows fit a finger and the screen");
  await box("section").check();assert.equal(await status(),all);
  // 「すべての章」: starts empty, 章 in textbook order, chosen in one tap across chapters, folded, kept when the level changes.
  const back=await free.locator('[data-f="chapter"]').inputValue(),subjectBox=box("subject");
  await free.locator('[data-f="chapter"]').selectOption("*");
  const chapters=await free.locator('.range-sections > li > .range-row strong').allTextContents();
  assert.deepEqual(chapters,CHAPTERS[await free.locator('[data-f="subject"]').inputValue()]);
  assert.equal(await status(),"対象 0問");assert.equal(await box("section").isVisible(),false);
  await box("chapter",0).check();await box("chapter",2).check();assert.equal(await status(),"対象 "+UNITS*120+"問");
  assert(await subjectBox.evaluate(x=>x.indeterminate));
  await free.locator(".range-toggle").first().click();assert(await box("section").isVisible()&&!await box("unit").isVisible());
  await free.locator('[data-f="level"]').selectOption(level==="beginner"?"advanced":"beginner");assert.equal(await status(),"対象 "+UNITS*120+"問");
  assert(await box("section").isVisible(),"an opened 章 stays open");
  await free.locator('[data-f="level"]').selectOption(level);
  await subjectBox.check();assert.equal(await status(),"対象 "+UNITS*180+"問");
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await shot("all-chapters");
  await free.locator('[data-f="chapter"]').selectOption(back);assert.equal(await status(),all);
  const inPractice=()=>page.waitForFunction(()=>!document.querySelector("#practice-view").classList.contains("hidden"),null,{timeout:20000});
  let asked=0;
  async function answer(n){
    for(let i=0;i<n;i++){
      step("question "+(asked+1));
      await page.waitForTimeout(150);
      const look=()=>page.evaluate(()=>{const v=document.querySelector("#practice-view"),b=[...v.querySelectorAll("#question-choices .choice-button")];
        return {n:b.length,raw:/\$|\\[a-z]/.test(v.innerText),wide:document.documentElement.scrollWidth>innerWidth+1||b.some(x=>x.scrollWidth>x.clientWidth+2),
          math:v.querySelectorAll(".katex,.mp-math").length,solution:/答え/.test(v.innerText)};});
      const q=await look();
      assert(q.n===4&&!q.raw&&!q.wide&&q.math>0,name+" question "+JSON.stringify(q)+(await page.locator("#question-text").innerText()));
      await page.locator("#question-choices .choice-button").first().click();
      await page.locator("#check-answer").click();
      const s=await look();
      assert(s.solution&&!s.raw&&!s.wide,name+" solution "+JSON.stringify(s));
      asked++;
      if(i===0&&asked<30)await shot("question-"+asked);
      if(i<n-1)await page.locator("#next-question").click();
    }
    await page.evaluate(()=>{document.querySelector("#back-to-student").click();document.querySelectorAll("dialog[open]").forEach(d=>d.close());});
  }
  await page.evaluate(()=>{const f=k=>document.querySelector('#student-free-settings [data-f="'+k+'"]');f("count").value="10";f("start").dataset.relabelled=0;f("start").click();});
  await inPractice();
  await answer(10); // every notation of FORMULAS has a good chance; the loop below covers the rest
  // Second sign-in on the same device: the catalog comes from the device.
  const again=await page.evaluate(()=>window.mathPracticeBankStats.mpCatalogPages||0);
  const second=await signIn();await openLearn();
  assert(second<MAX_FREEZE,name+": froze for "+second+" ms at the second sign-in");
  const stats=await page.evaluate(()=>window.mathPracticeBankStats);
  assert.equal(stats.mpCatalogPages||0,0,"the catalog was read again");
  for(const mode of ["weak","daily","spaced","retry"]){
    const button='#student-view [data-mode='+mode+'] button';
    const state=await page.evaluate(b=>{const x=document.querySelector(b);return x?{off:x.disabled,text:x.textContent}:null;},button);
    assert(state&&!state.off,name+": "+mode+" cannot start "+JSON.stringify(state));
    await page.evaluate(b=>document.querySelector(b).click(),button);
    step("mode "+mode);await inPractice();
    await answer(1);
  }
  assert.deepEqual(errors,[]);
  console.log("PASS "+name+": "+rows.length+" questions, freeze "+freeze+" / "+second+" ms, "+cells.length+" ranges, "+asked+" questions answered, catalog pages "+again+" → "+(stats.mpCatalogPages||0)+" at the second sign-in, stopped while leaving "+left);
  }finally{await browser?.close();}
}
server.listen(PORT,"127.0.0.1",async()=>{
  try{for(const b of (process.env.BROWSERS||"chromium").split(","))await run(b);}
  catch(e){console.error(e);process.exitCode=1;}
  finally{server.close();server.closeAllConnections?.();}
});
