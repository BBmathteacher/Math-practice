// Local completion badge. A blank result receives no grade.
(function(root){
  const grade=(correct,total)=>!Number.isInteger(correct)||!Number.isInteger(total)||total<=0||correct<0||correct>total?null:correct===total?"S":correct*100>=80*total?"A":correct*100>=60*total?"B":"C";
  function stamp(correct,total){
    const label=grade(correct,total);
    if(!label)return null;
    const img=document.createElement("img");
    img.className="result-grade-stamp";img.src="assets/cs-grade-"+label.toLowerCase()+".webp";img.alt="評価 "+label;img.decoding="async";img.width=200;img.height=116;
    return img;
  }
  const api={grade,stamp};if(typeof module!=="undefined")module.exports=api;else root.MathPracticeGrade=api;
})(globalThis);
