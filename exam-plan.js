// Teacher-distributed exam preparation. No question bodies, no permanent listeners. Draft/plan metadata separated
// from locked question selectors. Existing public bank is reused; progress updates are one document per mission.
(function(){
 const core=window.MathPracticeExamCore, app=()=>window.MathPracticeApp;
 const el=(t,p={},...c)=>{const n=document.createElement(t);Object.assign(n,p);n.append(...c.filter(x=>x!=null));return n;};
 const btn=(text,fn)=>el("button",{type:"button",className:"secondary-button compact",textContent:text,onclick:fn});
 const db=()=>window.mathPracticeFirebase?.db,stamp=()=>firebase.firestore.FieldValue.serverTimestamp(), ts=x=>firebase.firestore.Timestamp.fromMillis(x);
 const plans=c=>db().collection("mpClasses").doc(c).collection("examPlans");
 const card=document.querySelector("[data-mode=exam]"),teacher=document.querySelector("[data-action=exam]");
 let context=null,token=0,activePlans=[];
 const valid=t=>context&&t===token;
 const date=x=>new Date(core.ms(x)+32400000).toISOString().slice(0,16);
 const time=v=>Date.parse(v+":00+09:00");
 const select=(rows,value)=>{const n=el("select");for(const [v,label] of rows)n.add(new Option(label,v));if(value!=null)n.value=value;return n;};
 const field=(name,input)=>el("label",{},el("span",{textContent:name}),input);
 const dialog=title=>{const d=el("dialog",{className:"editor-dialog exam-dialog"},el("h2",{textContent:title}));d.append(btn("閉じる",()=>d.close()));d.addEventListener("close",()=>d.remove(),{once:true});document.body.append(d);d.showModal();return d;};
 function renderCard(){
   const rows=activePlans.filter(p=>core.active(p));
   card.hidden=!rows.length;card.querySelector("button").disabled=!rows.length;
   card.querySelector(".material-tag").textContent=rows.length+"件配信中";
   card.querySelector("button").textContent=rows.length?"学習プランを見る":"準備中";
 }
 async function refresh(fresh=false){
   if(context?.viewRole!=="student"||context.preview)return;
   const t=token;
   try{
     const rows=await window.MathPracticeFeed.rows(context.profile.classId,"exam",()=>plans(context.profile.classId).where("published","==",true).where("until",">",ts(Date.now())).orderBy("until","desc").limit(20).get({source:"server"}),{fresh});
     if(valid(t)){activePlans=rows.map(x=>({id:x.id,...x.data}));renderCard();}
   }catch{if(valid(t)){activePlans=[];renderCard();}}
 }
 async function studentOpen(){
   const t=token,c=context.profile.classId,uid=context.user.uid,d=dialog("定期テスト対策"),out=el("div");d.append(out);
   const draw=async()=>{
     out.textContent="配信を確認中…";await refresh(true);if(!valid(t)||!d.open)return;out.replaceChildren();
     for(const p of activePlans.filter(x=>core.active(x))){
       const ref=plans(c).doc(p.id),section=el("section",{className:"exam-plan"},el("h3",{textContent:p.title}),el("p",{textContent:p.subject+"・試験まで "+Math.max(0,Math.round((Date.parse(p.examDate)-Date.parse(app().today()))/86400000))+"日"}));
       out.append(section);
       const open=btn("ミッションを見る",async()=>{
         open.disabled=true;
         try{
           const snap=await ref.collection("progress").where("uid","==",uid).limit(core.LIMIT).get({source:"server"});
           if(!valid(t)||!d.open)return;
           const progress=new Map(snap.docs.map(x=>[x.data().missionId,x.data()]));
           const total=p.missions.length,done=p.missions.filter(m=>progress.get(m.id)?.passed).length;
           const list=el("div",{className:"exam-missions"},el("p",{textContent:"達成 "+done+" / "+total+"日"}));
           p.missions.forEach((m,i)=>{
             const achieved=progress.get(m.id),opened=core.available(m,progress);
             const line=el("article",{className:"exam-mission"},el("strong",{textContent:"DAY "+String(i+1).padStart(2,"0")+"　"+m.title}),el("span",{textContent:achieved?.passed?"達成済み":opened?"挑戦可能":"未開放"}));
             if(achieved){const badge=window.MathPracticeGrade?.stamp(achieved.best,achieved.n);if(badge)line.append(badge);}
             if(opened)line.append(btn(achieved?.passed?"もう一度復習":"挑戦する",async()=>{
               const action=line.querySelector("button");action.disabled=true;
               try{
                 const doc=await ref.collection("missions").doc(m.id).get({source:"server"});if(!doc.exists||!valid(t)||!d.open)throw Error("未開放");
                 const cfg=doc.data(),rows=await app().bank().load(p.subject,cfg.materialId);
                 const pool=rows.filter(q=>q.published&&q.kind!=="原題"&&window.MathPracticeWeekly.scope(q)===cfg.scope);
                 if(pool.length<cfg.count)throw Error("公開問題が不足しています。");
                 const chosen=window.MathPracticeReviewCore.pickRandom(pool,cfg.count);
                 const attemptId=crypto.randomUUID(),tag="exam:"+p.id+":"+m.id;
                 const save=async (correct,n)=>{
                   if(!valid(t))throw Error("利用権限が変わりました。");
                   const pr=ref.collection("progress").doc(uid+"_"+m.id);
                   await db().runTransaction(async tx=>{const old=await tx.get(pr);const next=core.progress(old.data(),correct,n,cfg.target,attemptId);if(next)tx.set(pr,{...next,uid,missionId:m.id,updatedAt:stamp()});});
                 };
                 if(await app().startExam(chosen,tag,save))d.close();else throw Error("問題を取得できませんでした。");
               }catch(e){alert(e.message||"開始できませんでした。");action.disabled=false;}
             }));
             list.append(line);
           });
           open.replaceWith(list);
         }catch{open.disabled=false;alert("進捗を取得できませんでした。");}
       });section.append(open);
     }if(!out.childElementCount)out.textContent="現在の配信はありません。";
   };draw();
 }
 async function teacherOpen(){
   const t=token,d=dialog("定期テスト対策の配信"),classes=window.MathPracticeStaff?.classes?.().filter(x=>x.active)||[];
   const csel=select(classes.map(x=>[x.id,x.name]),window.MathPracticeStaff?.classId?.()),out=el("div");d.append(field("配信クラス",csel),out);
   let edit=null, drafts=[];
   const start=()=>{edit=null;drawEditor(null,[]);};
   async function list(){
     const c=csel.value;out.textContent="読み込み中…";
     try{
       const snap=await plans(c).orderBy("until","desc").limit(20).get({source:"server"});
       if(!d.open||!valid(t)||csel.value!==c)return;out.replaceChildren(btn("新しい学習プラン",start));
       for(const doc of snap.docs){
         const p=doc.data(), ref=doc.ref;
         const line=el("section",{className:"exam-plan"},el("h3",{textContent:p.title}),el("p",{textContent:(p.published?"配信中":"下書き")+"・"+p.examDate}));
         const load=async(copy)=>{try{const m=await ref.collection("missions").limit(core.LIMIT).get({source:"server"});if(!valid(t)||!d.open)return;edit=copy?null:doc.id;const all=new Map(m.docs.map(x=>[x.id,{id:x.id,...x.data()}]));drawEditor(copy?{...p,published:false}:p,p.missions.map(x=>({...all.get(x.id),...x,...(copy?{open:false}:{})})));}catch{alert("取得できませんでした。");}};
         if(!p.published)line.append(btn("編集",()=>load(false)),btn("配信する",async()=>{if(confirm("この学習プランを配信しますか？")){try{await window.MathPracticeFeed.change(csel.value,"exam",b=>b.update(ref,{published:true,updatedAt:stamp()}));list();}catch{alert("配信できませんでした。");}}}));
         line.append(btn("複製",()=>load(true)));
         if(p.published){
           for(const m of p.missions){
             const row=el("div",{className:"exam-mission"},el("strong",{textContent:m.title}));
             if(m.unlock==="manual"&&!m.open)row.append(btn("開放する",async()=>{try{const batch=db().batch();batch.update(ref,{missions:p.missions.map(x=>x.id===m.id?{...x,open:true}:x),updatedAt:stamp()});batch.update(ref.collection("missions").doc(m.id),{open:true});await window.MathPracticeFeed.touch(batch,csel.value,"exam").commit();list();}catch{alert("開放できませんでした。");}}));
             row.append(btn("達成状況",async()=>{try{const s=await ref.collection("progress").where("missionId","==",m.id).limit(200).get({source:"server"});if(!valid(t)||!d.open)return;row.append(el("p",{textContent:"達成 "+s.docs.filter(x=>x.data().passed).length+"人 / 取組 "+s.size+"人"}),...s.docs.map(x=>el("p",{textContent:(window.MathPracticeStaff?.nameOf(x.data().uid)||"氏名未取得")+"　"+x.data().best+"/"+x.data().n+"問"})));}catch{alert("取得できませんでした。");}}));line.append(row);
           }
         }
         out.append(line);
       }
     }catch{out.textContent="取得できません。最新のRulesと担当クラスを確認してください。";}
   }
   function drawEditor(p,rows){
     drafts=rows.map(x=>({...x}));const cls=csel.value;
     const title=el("input",{value:p?.title||"",maxLength:80}),subject=select([...new Set(app().materials().filter(x=>x.published).map(x=>x.subject))].map(x=>[x,x]),p?.subject);
     const exam=el("input",{type:"date",value:p?.examDate||app().today()}),from=el("input",{type:"datetime-local",value:p?date(p.from):date(Date.now())}),until=el("input",{type:"datetime-local",value:p?date(p.until):date(Date.now()+14*86400000)});
     const host=el("div"),status=el("p",{role:"status"}),save=btn("下書きを保存",async()=>{
       const plan={title:title.value.trim(),subject:subject.value,examDate:exam.value,from:time(from.value),until:time(until.value)};
       const errors=core.validate(plan,drafts);if(!cls||errors.length){status.textContent=errors.join(" ")||"クラスを選択してください。";return;}
       save.disabled=true;
       try{
         const ref=plans(csel.value).doc(edit||crypto.randomUUID()),batch=db().batch(),ids=drafts.map(()=>crypto.randomUUID());
         if(edit&&p?.missionIds)for(const id of p.missionIds)batch.delete(ref.collection("missions").doc(id));
         batch.set(ref,{...plan,from:ts(plan.from),until:ts(plan.until),published:false,missionIds:ids,missions:drafts.map((m,i)=>({id:ids[i],title:m.title,unlock:m.unlock,open:!!m.open,opensAt:ts(m.unlock==="scheduled"?core.ms(m.opensAt):plan.from),previous:i?ids[i-1]:""})),updatedAt:stamp()});
         drafts.forEach((m,i)=>batch.set(ref.collection("missions").doc(ids[i]),{materialId:m.materialId,scope:m.scope,count:m.count,target:m.target,unlock:m.unlock,open:!!m.open,opensAt:ts(m.unlock==="scheduled"?core.ms(m.opensAt):plan.from),previous:i?ids[i-1]:""}));
         await batch.commit();list();
       }catch{status.textContent="保存できません。接続・Rulesを確認してください。";save.disabled=false;}
     });
     const redraw=()=>{
       host.replaceChildren();
       drafts.forEach((m,i)=>{
         const row=el("section",{className:"exam-mission"},el("h3",{textContent:"DAY "+String(i+1).padStart(2,"0")}));
         const name=el("input",{value:m.title||"",placeholder:"ミッション名"}),mat=select(app().materials().filter(x=>x.published&&x.subject===subject.value).map(x=>[x.id,x.title]),m.materialId),scope=select([]),count=el("input",{type:"number",min:1,max:50,value:m.count||10}),target=el("input",{type:"number",min:1,max:100,value:m.target||80}),unlock=select([["manual","教員が開放"],["scheduled","指定日時（JST）"],...(i?[["previous","前の達成後"]]:[])],m.unlock),when=el("input",{type:"datetime-local",value:date(m.opensAt||Date.now())});
         const load=async()=>{const id=mat.value;const previous=m.scope;try{const qs=await app().bank().load(subject.value,id);if(!row.isConnected||mat.value!==id)return;const keys=[...new Set(window.MathPracticeCurriculum.sorted(qs.filter(q=>q.published&&q.kind!=="原題")).map(window.MathPracticeWeekly.scope))];scope.replaceChildren(...keys.map(k=>new Option(JSON.parse(k).slice(2).join(" / "),k)));if(keys.includes(previous))scope.value=previous;m.materialId=id;m.scope=scope.value;}catch{scope.replaceChildren();m.scope="";}};
         name.oninput=()=>m.title=name.value;mat.onchange=()=>{m.scope="";load();};scope.onchange=()=>m.scope=scope.value;count.oninput=()=>m.count=Number(count.value);target.oninput=()=>m.target=Number(target.value);unlock.onchange=()=>{m.unlock=unlock.value;when.hidden=m.unlock!=="scheduled";};when.onchange=()=>m.opensAt=time(when.value);m.unlock=unlock.value;when.hidden=m.unlock!=="scheduled";
         row.append(field("名称",name),field("教材",mat),field("出題範囲",scope),field("問題数",count),field("達成正答率％",target),field("開放条件",unlock),when,
           btn("上へ",()=>{if(i){[drafts[i-1],drafts[i]]=[drafts[i],drafts[i-1]];redraw();}}),btn("削除",()=>{drafts.splice(i,1);redraw();}));
         host.append(row);if(mat.value)load();else m.scope="";
       });
     };
     subject.onchange=()=>{drafts.forEach(x=>{x.materialId="";x.scope="";});redraw();};
     out.replaceChildren(btn("一覧へ",list),field("対策名",title),field("科目",subject),field("試験日",exam),field("配信開始（JST）",from),field("配信終了（JST）",until),host,btn("DAYを追加",()=>{if(drafts.length<core.LIMIT){drafts.push({title:"",count:10,target:80,unlock:"manual",open:false,opensAt:Date.now()});redraw();}}),save,status);redraw();
   }
   csel.onchange=list;list();
 }
 card.querySelector("button").onclick=studentOpen;teacher.querySelector("button").onclick=teacherOpen;
 window.addEventListener("mathpractice-authenticated",e=>{context=e.detail;token++;activePlans=[];renderCard();refresh();});
 window.addEventListener("mathpractice-access-revoked",()=>{context=null;token++;activePlans=[];renderCard();});
 window.MathPracticeExamPlan={renderCard};
})();
