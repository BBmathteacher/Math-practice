(function (root) {
  const labels = [..."アイウエオカキクケコ"];
  const placeholder = /\{\{([アイウエオカキクケコ])\}\}/g;

  function numeric(value) {
    const text = String(value).normalize("NFKC").trim().replace(/^[−‐]/u,"-");
    if (text.length > 32 || !/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(text)) return null;
    const unsigned = text.replace(/^[+-]/,"");
    const [whole, decimal=""] = unsigned.split(".");
    const integer = whole.replace(/^0+/,"") || "0";
    const fraction = decimal.replace(/0+$/,"");
    const negative = text.startsWith("-") && (integer !== "0" || fraction);
    return (negative ? "-" : "") + integer + (fraction ? "."+fraction : "");
  }

  function question(stem, solution, answerList) {
    const parts=[...stem.matchAll(placeholder)];
    const fields=parts.map(item=>item[1]);
    const answers=answerList.split(/[,、]/u).map(numeric);
    if (!stem.trim() || !solution.trim() || !fields.length || fields.length!==new Set(fields).size ||
        fields.some((label,i)=>label!==labels[i]) || answers.length!==fields.length || answers.includes(null)) {
      throw new Error("問題文に {{ア}}、{{イ}} の順で空欄を入れ、空欄ごとの数値と模範解答を入力してください。");
    }
    return {stem,solution,fields,answers};
  }

  function mark(question, values) {
    return question.fields.map((label,index)=>{
      const response=String(values[index]??"").trim();
      const correct=question.answers[index]===numeric(response);
      return {label,response,answer:question.answers[index],status:correct?"correct":response?"incorrect":"blank"};
    });
  }

  function open() {
    const dialog=document.createElement("dialog");
    dialog.className="weekly-setup";
    dialog.innerHTML='<button type="button" data-close class="back-link">閉じる</button><h2>空欄式レビューの確認</h2>'+
      '<p>教員向けの手入力プレビューです。生徒への配信や記録の保存はありません。</p>';
    const editor=document.createElement("form");
    editor.innerHTML='<label>制限時間 <select name="minutes"><option value="3">3分</option><option value="5">5分</option></select></label>'+
      '<div data-questions></div><button type="button" data-more class="secondary-button">2問目を追加</button> '+
      '<button type="submit" class="primary-button">プレビュー開始</button><p role="alert"></p>';
    dialog.append(editor);
    const group=editor.querySelector("[data-questions]");
    function addQuestion() {
      const field=document.createElement("fieldset");
      field.innerHTML='<legend>問題 '+(group.childElementCount+1)+'</legend>'+
        '<label>問題文 <textarea name="stem" required placeholder="{{ア}}、{{イ}}"></textarea></label>'+
        '<label>正答（空欄順・カンマ区切り）<input name="answers" required></label>'+
        '<label>模範解答 <textarea name="solution" required></textarea></label>';
      group.append(field);
      editor.querySelector("[data-more]").disabled=group.childElementCount>=2;
    }
    editor.querySelector("[data-more]").onclick=addQuestion;
    addQuestion();
    let timer;
    dialog.querySelector("[data-close]").onclick=()=>dialog.close();
    dialog.addEventListener("close",()=>{clearInterval(timer);dialog.remove();},{once:true});
    editor.onsubmit=event=>{
      event.preventDefault();
      const error=editor.querySelector("[role=alert]");
      let questions;
      try { questions=[...group.children].map(field=>question(...["stem","solution","answers"].map(name=>field.querySelector('[name="'+name+'"]').value))); }
      catch (e) { error.textContent=e.message; return; }
      const deadline=performance.now()+Number(editor.elements.minutes.value)*60000;
      const attempt=document.createElement("form"), clock=document.createElement("p");
      const inputs=[];
      const renderer=root.MathPracticeMath;
      clock.setAttribute("role","status");
      attempt.append(clock);
      for(const q of questions) {
        const section=document.createElement("fieldset");
        const parts=q.stem.split(placeholder);
        const fields=[];
        for(let i=0;i<parts.length;i++){
          if(i%2===0){
            const text=document.createElement("span");
            text.innerHTML=renderer.render(parts[i],"texlite1");
            section.append(text);
          } else {
            const input=document.createElement("input");
            input.type="text";
            input.inputMode="decimal";
            input.maxLength=32;
            input.autocomplete="off";
            input.setAttribute("aria-label","空欄 "+parts[i]);
            input.placeholder=parts[i];
            fields.push(input);
            section.append(input);
          }
        }
        inputs.push(fields);
        attempt.append(section);
      }
      const submit=document.createElement("button");
      submit.className="primary-button";
      submit.textContent="提出して答え合わせ";
      attempt.append(submit);
      editor.replaceWith(attempt);
      function finish() {
        if(!attempt.isConnected || !dialog.open)return;
        clearInterval(timer);
        const results=document.createElement("section");
        for(const [i,q] of questions.entries()){
          const title=document.createElement("h3"),list=document.createElement("ul"),solution=document.createElement("div");
          title.textContent="問題 "+(i+1);
          for(const item of mark(q,inputs[i].map(input=>input.value))){
            const row=document.createElement("li");
            const grade={correct:"〇",incorrect:"×",blank:"未回答"}[item.status];
            row.textContent=item.label+" "+grade+"（入力 "+(item.response||"—")+"、正答 "+item.answer+"）";
            list.append(row);
          }
          solution.innerHTML=renderer.explanation(q.solution,"texlite1");
          results.append(title,list,solution);
        }
        attempt.replaceWith(results);
      }
      function tick(){
        const remaining=Math.max(0,Math.ceil((deadline-performance.now())/1000));
        clock.textContent="残り "+Math.floor(remaining/60)+":"+String(remaining%60).padStart(2,"0");
        if (!remaining) finish();
      }
      attempt.onsubmit=e=>{e.preventDefault();finish();};
      timer=setInterval(tick,250);
      tick();
    };
    document.body.append(dialog);
    dialog.showModal();
  }
  const api={open,numeric,question,mark};
  if(typeof module!=="undefined")module.exports=api;else root.MathPracticeReviewPreview=api;
})(typeof window==="undefined"?globalThis:window);
