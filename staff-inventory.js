// Read-only staff chapter inventory; never merge delivery rows into editable documents.
(function (root) {
  const LIMIT = 3000;
  async function load(materialIds, fetchRows, isCurrent = () => true, limit = LIMIT) {
    const rows = [], ids = [...new Set(materialIds)];
    for (const materialId of ids) {
      if (!isCurrent()) return {state:"cancelled", rows:[]};
      const remaining = limit - rows.length;
      if (!remaining) return {state:"limited", rows:[], minimum:limit};
      const docs = await fetchRows(materialId, remaining);
      if (!isCurrent()) return {state:"cancelled", rows:[]};
      if (!Array.isArray(docs) || docs.some(q => q.materialId !== materialId)) throw new Error("Inventory scope mismatch");
      // A full query page does not prove that the material ends there.
      if (docs.length >= remaining) return {state:"limited", rows:[], minimum:limit};
      for (const q of docs) rows.push({
        id:q.id, materialId:q.materialId, section:q.section, subunit:q.subunit,
        problemNumber:q.problemNumber, kind:q.kind, published:q.published === true
      });
    }
    return {state:"ready", rows};
  }
  function counts(rows) {
    const original = rows.filter(q=>q.kind==="原題").length;
    const similar = rows.filter(q=>["類題","variant"].includes(q.kind)).length;
    const practice = rows.filter(q=>["演習","exercise"].includes(q.kind)).length;
    return {total:rows.length, original, similar, practice, other:rows.length-original-similar-practice,
      published:rows.filter(q=>q.published===true).length};
  }
  function label(entry) {
    if (entry?.state==="ready") {
      const c=counts(entry.rows);
      return "登録 "+c.total.toLocaleString("ja-JP")+"問 · 原題 "+c.original+" · 類題 "+c.similar+
        (c.practice?" · 演習 "+c.practice:"")+(c.other?" · その他 "+c.other:"")+" · 公開設定 "+c.published;
    }
    if (entry?.state==="loading") return "登録数 確認中…";
    if (entry?.state==="error") return "登録数 取得失敗";
    if (entry?.state==="limited") return "登録 "+entry.minimum.toLocaleString("ja-JP")+"問以上（上限・全件未確定）";
    return "登録数 未取得";
  }
  const api={LIMIT,load,counts,label};
  if(typeof module!=="undefined"&&module.exports)module.exports=api;else root.MathPracticeStaffInventory=api;
})(typeof globalThis!=="undefined"?globalThis:this);
