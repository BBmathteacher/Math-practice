// Regression tests for the five defects found while the manual was written (docs/manual-defects-2027.md).
//   NODE_PATH=<playwright> [CHROMIUM_PATH=..] [APP_ROOT=<another checkout>] [SHOTS=<folder>] node tests/manual-defects-browser.cjs
// Synthetic data only, no Firebase, no emulator. Security Rules are not checked here.
const fs=require("node:fs"),L=require("./fixtures/memory-app.cjs"),{build,hierarchy}=require("../question-bank-build.cjs"),A=require("../answer-sheet.js"),CE=require("../growth/creator-engine.js");
const {DB,state}=L,results=[],put=(k,d)=>DB.set(k,d),ts=m=>({__ts:m}),now=Date.now(),CLASS="2026-t1";
const check=(id,label,ok,detail)=>{results.push([id,Boolean(ok)]);console.log(ok?"ok  ":"FAIL",id,label,ok||detail===undefined?"":JSON.stringify(detail).slice(0,400));};
const rows=[];for(const [m,chapter,units] of [["syn-a","場合の数",["順列","組合せ"]],["syn-b","確率",["確率の基本性質"]],["syn-c","図形の性質",["円"]]]){
  put("mathPracticeMaterials/"+m,{title:"合成 "+chapter,subject:"数学A",unit:"数学A",chapter,level:"standard",published:m!=="syn-c"});
  units.forEach((subunit,u)=>{for(let i=1;i<=8;i++)rows.push({id:`${m}-${u}-${i}`,materialId:m,subject:"数学A",chapter,section:chapter,subunit,kind:"類題",originalId:`${m}-o${i%3}`,problemNumber:String(i%3+1),
    text:`合成問題 $${i}+11$ を計算せよ。`,choices:[`$${i+11}$`,`$${i+12}$`,`$${i+13}$`,`$${i+14}$`],answer:0,explanation:"方針：足す。\n答え：$"+(i+11)+"$",mathFormat:"texlite1",published:!(m==="syn-b"&&i>6)});});}
for(const [name,body] of Object.entries(hierarchy(build(rows,rows.filter(q=>q.published).map(q=>q.id)),"syn").files))put(name==="manifest.json"?"mpCatalog/current":(name.startsWith("index/")?"mpCatalogPages/":"mpUnits/")+name.replace("index/","").replace(".json",""),{body,release:"syn"});
state.traits={};for(const m of ["syn-a","syn-b","syn-c"]){const ids=rows.filter(q=>q.materialId===m&&q.published).map(q=>q.id).sort();state.traits[m]={h:A.mark(ids),k:"C".repeat(ids.length)};}
put("mpClasses/"+CLASS,{name:"合成 1組",schoolYear:2026,active:true});put("mpSettings/access",{paused:false});put("mpSettings/learningState",{enabled:false,all:false,classes:[]});
for(const n of [1,2]){put("mpAccess/s"+n,{role:"student",status:"approved",classId:CLASS,number:n,name:"合成 "+n,createdAt:ts(now)});put(`mpRoster/${CLASS}_${n}`,{uid:"s"+n,classId:CLASS,number:n});}
put("mpAccess/t1",{role:"teacher",status:"approved",name:"合成 先生",classIds:[CLASS]});
const LEVEL=60,N=["practice","accuracy","review","assign","steady","breadth","analysis","logic","inquiry","answered","correct","overcome","units","days","detective","builder","lens","assignments","missions","created"],today=Math.floor((now+324e5)/864e5);
for(const n of [1,2])put("mpGrowth/s"+n,{uid:"s"+n,classId:CLASS,rev:1,day:today-1,open:13900,xp:13900,level:LEVEL,missions:{},body:JSON.stringify({v:1,upTo:today-18,base:N.map((k,i)=>i<9?1500:0),days:{},done:{},tr:{},past:0,lv:LEVEL,evo:[["SEED",today-100]],got:{},pick:{},look:{},snap:{},sk:{},cert:{}})});
const drill=(title,items)=>({uid:"s1",classId:CLASS,kind:"drill",title,status:"submitted",rev:1,by:"student",show:"none",nick:"",nameOk:false,name:"",scope:"",log:[],talk:[],updatedAt:ts(now),
  body:JSON.stringify({title,note:"",unit:"MA_COUNT",level:"standard",items,text:{},own:true,clear:CE.mark({items})})});
const item=q=>({q,s:"数学A",m:q.replace(/-\d+-\d+$/,"")}),ids=m=>rows.filter(q=>q.materialId===m&&q.published).slice(0,5).map(q=>q.id);
(async()=>{
  const b=await L.launch(),shot=async(p,n,sel)=>{if(process.env.SHOTS){fs.mkdirSync(process.env.SHOTS,{recursive:true});await (sel?p.locator(sel).first():p).screenshot({path:process.env.SHOTS+"/"+n+".png"});}};
  const enter=async(as,view,role)=>{const p=await L.open(b,{as,view});await p.click(`[data-role=${role}]`);await p.waitForSelector(role==="teacher"?"#teacher-home-view:not(.hidden) nav.shell-nav":"#student-view:not(.hidden) nav.shell-nav",{timeout:20000});await p.waitForTimeout(1500);return p;};
  const tab=async(p,role,name)=>{await p.locator((role==="t"?"#teacher-home-view":"#student-view")+" nav.shell-nav button").filter({hasText:name}).first().click();await p.waitForTimeout(400);};
  const close=p=>p.context().close(),noise=p=>p.errors.filter(e=>!/ERR_FAILED|Failed to load resource/.test(e));
  const part=async(id,f)=>{try{await f();}catch(e){check(id,"ran to the end",false,String(e.message).split("\n").slice(0,3));}};
  try{
    // 1. The digits typed on the answer sheet show inside the boxes of the formula.
    await part("SHEET",async()=>{const p=await enter("s1","phone","student");await tab(p,"s","学ぶ");await p.locator('.student-mode[data-mode="free"] button').click();await p.locator('[data-f="start"]').waitFor();
      await p.locator('[data-f="subject"]').selectOption("数学A").catch(()=>{});for(let i=0;i<40&&(await p.locator('[data-f="start"]').innerText())!=="演習開始";i++){if(i%8===5)await p.click('[data-f="start"]');await p.waitForTimeout(250);}
      await p.selectOption('[data-f="form"]',"sheet");await p.click('[data-f="start"]');await p.waitForSelector(".as-pad button");
      // Pixels inside the box: text and frame are both dark, so only the middle of the box is measured.
      const ink=async()=>{const r=await p.evaluate(()=>{const f=document.querySelector(".as-lay .fbox, .as-lay .as-box").getBoundingClientRect();return{x:f.x+3,y:f.y+3,width:f.width-6,height:f.height-6}});
        const png=(await p.screenshot({clip:r})).toString("base64");return p.evaluate(async s=>{const i=new Image();i.src="data:image/png;base64,"+s;await i.decode();const c=document.createElement("canvas");c.width=i.width;c.height=i.height;const g=c.getContext("2d");g.drawImage(i,0,0);const d=g.getImageData(0,0,c.width,c.height).data;let n=0;for(let k=0;k<d.length;k+=4)if(d[k]+d[k+1]+d[k+2]<330)n++;return n},png);};
      const empty=await ink();check("SHEET","the name of an empty box shows",empty>3,empty);
      for(const k of ["1","8"])await p.click(`.as-pad [data-key="${k}"]`);await p.waitForTimeout(150);const typed=await ink(),text=await p.locator(".as-lay").innerText();await shot(p,"sheet",".as-lay");
      check("SHEET","typed digits show in the formula",typed>3&&/1\s*8/.test(text.replace(/\n/g,"")),{typed,text});
      await p.click("#check-answer");await p.waitForTimeout(400);check("SHEET","they still show after marking",await ink()>3);await shot(p,"sheet-marked",".as-lay");
      check("SHEET","no page errors",!noise(p).length,noise(p));await close(p);});
    // 2. 単元確認テスト: a teacher sets it, a student takes it.
    await part("UNIT",async()=>{let p=await enter("t1","pc","teacher");await tab(p,"t","配信");await p.evaluate(()=>{const e=document.querySelector("#unit-test-panel");e.closest("details").open=true;});
      await p.locator("[data-action=review] button").first().click();await p.waitForTimeout(900);await p.getByText("クラス配信",{exact:true}).first().click();await p.waitForTimeout(700);await p.getByRole("button",{name:"範囲指定の配信設定"}).click();await p.waitForTimeout(700);await p.evaluate(()=>{document.querySelector("#unit-test-panel").closest("details").open=true;});
      const panel=p.locator("#unit-test-panel");const set=await p.evaluate(()=>{const s=document.querySelector('#unit-test-panel [data-t=material]');s.value="syn-a";s.onchange();return s.value});await p.waitForTimeout(900);
      const units=await panel.locator("[data-t=units] input").evaluateAll(x=>x.map(i=>i.value));check("UNIT","the published units are offered",set==="syn-a"&&units.join()==="順列,組合せ",units);
      await shot(p,"unit-test","#unit-test-panel");
      await p.evaluate(()=>{const q=s=>document.querySelector("#unit-test-panel "+s);for(const i of document.querySelectorAll("#unit-test-panel [data-t=units] input"))i.checked=i.value==="組合せ";q("[data-t=count]").value="3";q("[data-t=enabled]").checked=true;q("[data-t=save]").click();});
      await p.waitForTimeout(700);const saved=DB.get("mathPracticeMaterials/syn-a").unitTest;check("UNIT","the setting is saved",saved?.enabled===true&&saved.count===3&&saved.units.join()==="組合せ",{saved,d:p.dialogs});
      const other=await p.evaluate(async()=>{const s=document.querySelector('#unit-test-panel [data-t=material]'),out=[];for(const id of ["syn-c","syn-b","syn-a"]){s.value=id;s.onchange();}await new Promise(r=>setTimeout(r,900));return [...document.querySelectorAll("#unit-test-panel [data-t=units] input")].map(i=>[i.value,i.checked]);});
      check("UNIT","fast changes of the material end on the last one",JSON.stringify(other)===JSON.stringify([["順列",false],["組合せ",true]]),other);
      const daily=await p.locator("#daily-panel [data-d=units] input").count();check("UNIT","the 5min range setting still offers units",daily>0,daily);check("UNIT","no page errors",!noise(p).length,noise(p));await close(p);
      p=await enter("s1","phone","student");const go=()=>p.evaluate(()=>{const c=[...document.querySelectorAll("#student-view .student-mode")].find(c=>c.textContent.includes("単元確認テスト"));const b=c?.querySelector("button");const t=b?.textContent;if(b&&!b.disabled)b.click();return t;});
      const said=[];for(let i=0;i<8&&await p.locator("#practice-view.hidden").count();i++){said.push(await go());await p.waitForTimeout(700);}
      const text=await p.locator("#practice-progress").innerText().catch(()=>"");check("UNIT","a student takes the test with the number of questions set",/\/\s*3/.test(text),{said,text});await close(p);});
    // 3. Only Google is offered where passwords are not used.
    await part("LOGIN",async()=>{for(const view of ["phone","pc"])for(const role of ["student","teacher"]){const p=await L.open(b,{view});await p.click(`[data-role=${role}]`);await p.waitForTimeout(300);
      const seen=await p.evaluate(()=>[...document.querySelectorAll("#auth-form input,#auth-form label,#auth-submit,#auth-signup,#auth-mode-label")].filter(e=>e.getClientRects().length).map(e=>e.id||e.name||e.tagName));
      check("LOGIN",`${view} ${role}: no e-mail or password fields`,!seen.length,seen);check("LOGIN",`${view} ${role}: the Google button shows`,await p.getByRole("button",{name:"Googleでログイン"}).isVisible());if(view==="phone"&&role==="student")await shot(p,"login","#auth-dialog");await close(p);}});
    // 4. A drill made of questions of the bank: checked, published by the teacher, solved by a classmate.
    await part("DRILL",async()=>{put("mpCreations/w1",drill("合成ドリル",[...ids("syn-a").slice(0,4),ids("syn-b")[0]].map(item)));put("mpCreations/w2",drill("公開前の問題入り",[...ids("syn-a").slice(0,4),"syn-c-0-1"].map(item)));put("mpCreations/w3",drill("取り下げた問題入り",[...ids("syn-a").slice(0,4),"syn-b-0-8"].map(item)));
      let p=await enter("t1","pc","teacher");const list=async()=>{if(await p.locator("dialog[open] .mg-tabs").count()){await p.locator("dialog[open] .mg-tabs button",{hasText:/^作品$/}).click();}else{await tab(p,"t","配信");await p.locator("#teacher-home-view .teacher-dispatch-actions").getByRole("button",{name:"生徒の作品・資格"}).click();}await p.waitForTimeout(1200);};
      const openWork=async t=>{await list();await p.locator("dialog[open] section",{hasText:t}).getByRole("button",{name:"確認する"}).click();await p.waitForTimeout(1200);return p.locator("dialog[open] .mg-page").innerText();};
      let text=await openWork("公開前の問題入り");check("DRILL","a question of an unpublished material is stopped",/5問目：いま公開していない教材の問題です/.test(text)&&!/1問目：いま公開/.test(text),text.slice(0,260));
      text=await openWork("取り下げた問題入り");check("DRILL","a withdrawn question is stopped",/5問目：いま公開していない教材の問題です/.test(text)&&!/1問目：いま公開/.test(text),text.slice(0,260));
      text=await openWork("合成ドリル");check("DRILL","published questions pass the check and their text shows",/自動検査：問題なし/.test(text)&&/合成問題/.test(text)&&!/表示できない問題/.test(text),text.slice(0,260));await shot(p,"drill","dialog[open]");
      await p.getByRole("button",{name:"承認して公開する"}).click();await p.waitForTimeout(1200);check("DRILL","the teacher publishes it",DB.get("mpCreations/w1").status==="published",[DB.get("mpCreations/w1").status,await p.locator("dialog[open] .mg-note").first().innerText().catch(()=>"")]);
      check("DRILL","no page errors",!noise(p).length,noise(p));await close(p);
      if(DB.get("mpCreations/w1").status!=="published")return check("DRILL","a classmate solves it",false,"not published");
      p=await enter("s2","phone","student");await tab(p,"s","成長");await p.getByRole("button",{name:/できること/}).first().click();await p.waitForTimeout(700);await p.locator(".mg-unlocks li",{hasText:"みんなの作品"}).first().getByRole("button").first().click().catch(async()=>{await p.getByRole("button",{name:/みんなの作品/}).first().click()});await p.waitForTimeout(1200);
      await p.getByRole("button",{name:"開く",exact:true}).first().click();await p.waitForTimeout(900);await p.getByRole("button",{name:"挑戦する"}).click();await p.waitForTimeout(1200);const q=await p.locator(".mg-question").innerText().catch(()=>"");
      check("DRILL","a classmate solves it",/合成問題/.test(q),{q,e:p.errors.slice(-2)});await shot(p,"drill-play");await close(p);});
    // 5. Nobody has finished the year: the roster shows numbers only.
    await part("NULL",async()=>{const p=await enter("t1","pc","teacher");await tab(p,"t","生徒");await p.click("#teacher-accounts");await p.waitForTimeout(1000);const t=await p.locator(".roster-chips").innerText();await shot(p,"roster",".roster-chips");
      check("NULL","no null among the counts",!/null/.test(t)&&/登録\s*2/.test(t),t);await close(p);
      put("mpAccess/g1",{role:"student",status:"graduated",classId:CLASS,number:9,name:"合成 9"});const r=await enter("t1","pc","teacher");await tab(r,"t","生徒");await r.click("#teacher-accounts");await r.waitForTimeout(1000);const u=await r.locator(".roster-chips").innerText();check("NULL","one person who finished still shows",/年度終了\s*1/.test(u),u);await close(r);});
  }finally{await b.close();}
  const bad=results.filter(x=>!x[1]);console.log(`\n${results.length-bad.length}/${results.length} passed`+(bad.length?"　FAIL: "+[...new Set(bad.map(x=>x[0]))].join(" "):""));process.exitCode=bad.length?1:0;
})().catch(e=>{console.error(e);process.exitCode=1;});
