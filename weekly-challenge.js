// Browser UI for the authenticated grading service. The base URL comes from deployment config.
(() => {
  const endpoint = document.querySelector('meta[name="math-practice-weekly-api"]')?.content ||
    (["localhost","127.0.0.1"].includes(location.hostname) &&
      new URLSearchParams(location.search).get("weekly") === "emulator" ? "http://127.0.0.1:8138" : "");
  if (!endpoint) return;
  let api;
  try {api = new URL(endpoint);} catch {return;}
  if (api.protocol !== "https:" && api.hostname !== "127.0.0.1") return;

  function student(body, request, math, isOpen) {
    let timer, state, day, selection;
    const el = (tag,text) => Object.assign(document.createElement(tag),{textContent:text});
    function button(text, fn) {
      const b=el("button",text);
      b.type="button";
      b.className="primary-button";
      b.onclick=async()=>{
        b.disabled=true;
        try {await fn();}
        catch (err) {if (isOpen()) body.querySelector("[role=status]").textContent=err.message;}
        finally {b.disabled=false;}
      };
      return b;
    }
    async function refresh(action, fields={}) {
      const next=await request(action,{...(day ? {day} : {}),...fields});
      if (!isOpen()) return;
      day=next.day || day;
      state=next;
      draw();
    }
    function draw() {
      clearInterval(timer);
      body.replaceChildren();
      const status=el("p","");
      status.setAttribute("role","status");
      const dayField=el("input","");
      dayField.type="date";
      dayField.value=day || "";
      dayField.setAttribute("aria-label","結果を確認する受験日（日本時間）");
      if (state.state !== "running") {
        body.append(dayField,button("受験日の結果を確認",()=>{
          day=dayField.value;
          return refresh("status");
        }),status);
      } else body.append(status);
      if (state.state === "unavailable") {
        status.textContent="この日の配信・受験記録はありません。";
        return;
      }
      if (state.state === "ready") {
        body.append(button("本日の受験を始める",()=>refresh("start")));
        return;
      }
      if (state.state === "done") {
        body.append(el("h3",state.score+" / "+state.count+"問 正解"));
        if (!state.review) body.append(el("p","模範解答は "+new Date(state.revealsAt).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo"})+"（日本時間）に確認できます。"));
        for (const [i,q] of (state.review || []).entries()) {
          const item=el("details","");
          item.append(el("summary",(i+1)+"問目 · "+(q.chosen===null?"未回答":q.chosen===q.answer?"○":"×")));
          const detail=el("div","");
          detail.innerHTML=math.render(q.text,q.mathFormat)+"<p>正答　"+math.render(q.choices[q.answer],q.mathFormat)+"</p>"+
            math.explanation(q.explanation,q.mathFormat);
          item.append(detail);body.append(item);
        }
        body.append(button("クラスランキング",async()=>{
          const rows=await request("ranking",day ? {day} : {});
          if (!isOpen()) return;
          let rank=0;
          board.replaceChildren(...rows.map((row,i)=>{
            const previous=rows[i-1];
            if (!previous || previous.score!==row.score || previous.elapsed!==row.elapsed) rank=i+1;
            return el("li",rank+"位 · "+row.seat+"番 · "+row.score+"問 · "+(row.elapsed/1000).toFixed(1)+"秒");
          }));
        }));
        const board=el("ol","");
        body.append(board);
        return;
      }
      selection=null;
      const start=performance.now(), clock=el("p","");
      const question=el("div","");
      question.innerHTML=math.render(state.question.text,state.question.mathFormat);
      const list=el("div","");
      list.className="weekly-fields";
      for (const [i,choice] of state.question.choices.entries()) {
        const label=el("label",""), radio=el("input","");
        radio.type="radio";radio.name="weekly-choice";radio.value=i;
        radio.onchange=()=>{selection=i;update();};
        const content=el("span","");
        content.innerHTML=math.render(choice,state.question.mathFormat);
        label.append(radio,content);
        list.append(label);
      }
      const answer=button("回答を送信",()=>refresh("answer",{index:state.index,choice:selection}));
      let expired=false, submitting=false;
      const submit=answer.onclick;
      answer.onclick=async()=>{submitting=true;try {await submit();} finally {submitting=false;update();}};
      function update() {
        if (!isOpen()) {clearInterval(timer);return;}
        const elapsed=performance.now()-start;
        const left=Math.max(0,Math.ceil((state.remaining-elapsed)/1000));
        const lock=Math.max(0,Math.ceil((state.locked-elapsed)/1000));
        clock.textContent="残り "+left+"秒"+(lock ? " · 回答まで "+lock+"秒" : "");
        answer.disabled=expired || submitting || selection===null || lock>0;
        if (!left && !expired) {
          expired=true;
          clearInterval(timer);
          refresh("status").catch(err=>{if(isOpen()) status.textContent=err.message;});
        }
      }
      body.append(el("h3",(state.index+1)+" / "+state.count+"問"),clock,question,list,answer,
        button("受験状況を更新",()=>refresh("status")));
      timer=setInterval(update,250);
      update();
    }
    return refresh("status");
  }

  window.MathPracticeWeekly={student, async request(user,action,input) {
    const response=await fetch(new URL("/weekly/"+action,api),{
      method:"POST", headers:{Authorization:"Bearer "+await user.getIdToken(),"Content-Type":"application/json"},
      body:JSON.stringify(input),cache:"no-store",credentials:"omit"
    });
    const value=await response.json();
    if (!response.ok) throw new Error(value.error || "処理できませんでした。");
    return value;
  }};
})();
