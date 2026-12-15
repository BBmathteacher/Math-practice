#!/usr/bin/env node
// Read-only check of what students can see: material documents against the live release. Trusted environment
// only (Cloud Shell), the same connection rules as publish-bank.cjs. Reads mathPracticeMaterials, mpCatalog/current
// and the catalog pages (IDs, unit names, counts). Never reads question bodies, accounts or learning records,
// and writes nothing.
//
//   node scripts/diagnose-delivery.cjs --project pc-challenge-7245a
//
// For every material it prints what the app would do: the release subject it resolves to, whether students see
// it, the questions free practice can offer, and the chapters. Problems are listed at the end.
const {args, connect} = require("./admin-target.cjs");
const {normalizeSubject} = require("../question-catalog.js");

const PRACTICE_KINDS = new Set(["類題", "variant", "演習"]);
const chapterOf = m => m.chapter || String(m.title || "").replace(/（QS）$/, "");

async function main() {
  const opt = args();
  const {db, emulator} = connect(opt.project);
  const current = (await db.collection("mpCatalog").doc("current").get()).data();
  const page = async hash => {
    const snap = await db.collection("mpCatalogPages").doc(hash).get();
    return snap.exists ? JSON.parse(snap.get("body")) : null;
  };
  const problems = [];
  const release = {release: current?.release || null, count: current?.count ?? null, subjects: []};
  const catalog = new Map(); // materialId -> {subject, count, kinds, units}
  if (!current) problems.push("mpCatalog/current がありません（問題が公開されていません）");
  else {
    const root = JSON.parse(current.body);
    if (root.schemaVersion !== 3) problems.push("公開中の版の形式が " + root.schemaVersion + " です（3 が必要）");
    for (const s of root.subjects || []) {
      const subjectPage = await page(s.sha256);
      if (!subjectPage) { problems.push("科目ページがありません：" + s.id); continue; }
      const row = {subject: s.id, normalized: normalizeSubject(s.id), materials: []};
      for (const m of subjectPage.materials || []) {
        const materialPage = await page(m.sha256);
        if (!materialPage) { problems.push("教材ページがありません：" + m.id); continue; }
        const kinds = {}, units = [];
        for (const unit of materialPage.units || []) {
          for (const item of unit.items || []) kinds[item[3]] = (kinds[item[3]] || 0) + 1;
          units.push({chapter: unit.key[2], section: unit.key[3], subunit: unit.key[4], count: unit.count,
            keySubject: unit.key[0], keyMaterial: unit.key[1]});
          if (unit.key[0] !== s.id || unit.key[1] !== m.id) problems.push("単元の科目・教材が目次と一致しません：" + m.id + " " + JSON.stringify(unit.key.slice(0, 2)));
        }
        if (catalog.has(m.id)) problems.push("同じ教材IDが複数の科目にあります：" + m.id);
        catalog.set(m.id, {subject: s.id, count: m.count, kinds, units});
        row.materials.push({id: m.id, count: m.count, kinds, chapters: [...new Set(units.map(u => u.chapter))]});
      }
      release.subjects.push(row);
    }
  }

  const docs = (await db.collection("mathPracticeMaterials").get()).docs.map(d => ({id: d.id, ...d.data()}));
  const materials = docs.map(m => {
    const asked = normalizeSubject(m.subject || m.unit);
    const entry = catalog.get(m.id);
    const practice = entry ? Object.entries(entry.kinds).filter(([k]) => PRACTICE_KINDS.has(k)).reduce((n, [, c]) => n + c, 0) : 0;
    const row = {id: m.id, title: m.title || "", subject: m.subject ?? null, unit: m.unit ?? null, chapter: m.chapter ?? null,
      chapterShown: chapterOf(m), published: m.published ?? null, studentsSee: m.published === true,
      inRelease: Boolean(entry), releaseSubject: entry?.subject || null, questions: entry?.count || 0, freePractice: practice,
      unitChapters: entry ? [...new Set(entry.units.map(u => u.chapter))] : [],
      dailyChallenge: m.dailyChallenge ? {enabled: m.dailyChallenge.enabled === true, units: m.dailyChallenge.units || [], count: m.dailyChallenge.count ?? null} : null};
    if (!entry) problems.push("教材文書はあるが公開中の版に問題がない：" + m.id + "（" + row.title + "）");
    else {
      if (entry.subject !== (m.subject || m.unit)) {
        problems.push("科目の書き方が違う：" + m.id + " 文書 " + JSON.stringify(m.subject || m.unit) + " / 版 " + JSON.stringify(entry.subject)
          + (normalizeSubject(entry.subject) === asked ? "（表記違い。修正版のアプリで読める）" : "（別の科目。修正版のアプリは版の科目で読む）"));
      }
      if (m.published !== true) problems.push("非公開のため生徒に表示されない：" + m.id + "（published=" + JSON.stringify(m.published) + "、問題 " + entry.count + "）");
      if (!practice) problems.push("フリー演習で出せる種別（類題・variant・演習）がない：" + m.id + " " + JSON.stringify(entry.kinds));
    }
    return row;
  });
  for (const [id, entry] of catalog) {
    if (!docs.some(m => m.id === id)) problems.push("公開中の版にあるが教材文書がない（生徒に表示されない）：" + id + "（" + entry.subject + "、" + entry.count + "問）");
  }
  const summary = {emulator, project: opt.project, release, materials, problems};
  console.log(JSON.stringify(summary, null, 2));
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
