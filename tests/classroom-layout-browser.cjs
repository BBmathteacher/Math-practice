// Offline regression: use the real production stylesheet and student markup, plus synthetic roster rows.
const {chromium}=require("playwright"),fs=require("node:fs"),assert=require("node:assert/strict"),path=require("node:path");
const root=path.resolve(__dirname,"..");
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:["--no-sandbox"]});
 try{
  const html=fs.readFileSync(path.join(root,"index.html"),"utf8").replace(/<script\b[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"");
  for(const width of [1366,800,390]){
   const page=await browser.newPage({viewport:{width,height:900}});
   await page.setContent(html);
   await page.addStyleTag({path:path.join(root,"styles.css")});
   await page.evaluate(()=>{
    document.querySelector("#welcome-view").classList.add("hidden");
    document.querySelector("#student-view").classList.remove("hidden");
    const exam=document.querySelector("#student-view [data-mode=exam]");
    exam.hidden=false;exam.querySelector("button").disabled=false;exam.querySelector("button").textContent="学習プランを見る";
    document.querySelector("#student-view [data-mode=weekly] button").disabled=false;
    const grid=document.querySelector("#student-view > .student-modes");
    const teacher=document.createElement("article");teacher.id="student-review-card";teacher.className="material-card student-mode rv-student-card";
    teacher.innerHTML='<span class="material-tag">受付中</span><h3>先生の5min Review</h3><p>合成課題（3問・5分）</p><button class="primary-button">挑戦する</button><button class="rv-history-link">これまでの結果</button>';
    grid.prepend(teacher);
    document.querySelector("#student-tasks").replaceChildren();
   });
   await page.evaluate(()=>{window.MathPracticeApp={today:()=>"2026-12-18",ownHistory:()=>[],dailyOptions:()=>[{id:"legacy",title:"合成5分演習",count:3,done:false}],openDaily:id=>window.clicked=id};
    window.MathPracticeWeeklyStatus={get:()=>({state:"未受験",list:[{id:"w1",title:"合成Weekly",state:"未受験",n:10,min:3}]}),open:id=>window.clicked=id};});
   await page.addScriptTag({path:path.join(root,"dashboard.js")});
   await page.evaluate(()=>window.MathPracticeDashboard.renderStudentHome());
   await page.locator("#student-tasks button").filter({hasText:"合成Weekly"}).click();
   assert.equal(await page.evaluate(()=>window.clicked),"w1");
   await page.locator("#student-tasks button").filter({hasText:"合成5分演習"}).click();
   assert.equal(await page.evaluate(()=>window.clicked),"legacy");
   const detective=page.locator("#student-view [data-mode=detective]");
   assert.ok(await detective.isVisible());
   assert.ok(await detective.locator("button").isDisabled());
   const card=page.locator("#student-view [data-mode=weekly] button");
   assert.ok(await card.evaluate(b=>getComputedStyle(b).backgroundImage.includes("gradient")&&b.getBoundingClientRect().height>=44));
   assert.ok(await page.locator("#student-review-card").evaluate(el=>Math.abs(el.getBoundingClientRect().width-el.parentElement.getBoundingClientRect().width)<2));
   if(width===390)assert.equal(await page.locator("#student-view > .student-modes").evaluate(el=>getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length),1);
   assert.ok(await page.evaluate(()=>document.querySelector("#student-view").scrollWidth<=document.querySelector("#student-view").clientWidth+1));
   if(process.env.SHOT_DIR)await page.screenshot({path:path.join(process.env.SHOT_DIR,"student-"+width+".png"),fullPage:true});
   await page.evaluate(()=>{
    document.querySelector("#student-view").classList.add("hidden");
    const host=document.querySelector("#teacher-home-view");host.classList.remove("hidden");
   });
   const dispatch=page.locator(".teacher-dispatch-actions");
   assert.equal(await dispatch.locator(".action-card").count(),3);
   assert.equal(await page.locator(".teacher-management-actions .action-card").count(),2);
   assert.ok(await page.locator("[data-review-tab=bank]").isVisible());
   assert.ok(await page.locator("[data-review-tab=photo]").isVisible());
   assert.ok(await page.locator("#teacher-home-view .action-card button").evaluateAll(bs=>bs.every(b=>b.getBoundingClientRect().height>=44&&b.getBoundingClientRect().width>0)));
   assert.ok(await page.locator("#teacher-home-view").evaluate(x=>x.scrollWidth<=x.clientWidth+1));
   if(width===390)assert.equal(await dispatch.evaluate(x=>getComputedStyle(x).gridTemplateColumns.trim().split(/\s+/).length),1);
   if(process.env.SHOT_DIR)await page.screenshot({path:path.join(process.env.SHOT_DIR,"teacher-actions-"+width+".png")});
   await page.evaluate(()=>{
    const host=document.querySelector("#teacher-home-view");
    host.innerHTML='<div id="account-panel" class="account-workspace"><div class="account-list"><div class="table-scroll"><table class="roster-table"><thead><tr><th></th><th>番号</th><th>氏名</th><th>状態</th><th>今週の延べ演習</th><th class="col-rate">全体正答率</th><th class="col-last">最終学習</th><th>操作</th></tr></thead><tbody>'+Array.from({length:39},(_,i)=>'<tr class="account-row"><td></td><td class="col-number">'+(i+1)+'</td><td class="col-name">合成 生徒 '+(i+1)+'</td><td>利用可</td><td>50</td><td class="col-rate">36%</td><td class="col-last">12/17</td><td class="col-actions"><details class="account-row-menu"><summary>操作</summary><button>編集</button></details></td></tr>').join("")+'</tbody></table></div></div></div>';
   });
   const row=page.locator(".roster-table tr.account-row").first();
   assert.ok(await row.evaluate(r=>{const c=[...r.cells].map(x=>x.getBoundingClientRect());return getComputedStyle(r).display==="table-row"&&c[2].x>c[1].x&&c[5].width>0&&c[7].y===c[2].y&&r.getBoundingClientRect().height<80}));
   assert.ok(await page.locator(".table-scroll").evaluate(x=>x.clientWidth<=document.querySelector("#account-panel").clientWidth));
   if(process.env.SHOT_DIR)await page.screenshot({path:path.join(process.env.SHOT_DIR,"roster-"+width+".png")});
   await page.close();
   console.log("PASS "+width+"px: task navigation, button contrast and roster table cells");
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
