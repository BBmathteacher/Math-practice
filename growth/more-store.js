/* 自主学習・教材づくり・LAB の保存先。開いた時だけ読む。常時受信はしない。学習記録（原本）には書かない。
     mpMine/{本人}                      1人1文書。MY BANK・カスタムチャレンジ・お気に入り・LABの手元の記録
     mpGrants/{本人}                    教材づくりの資格。生徒は「確認を申請」だけ。level は教員だけが書ける
     mpCreations/{番号}                 作品（下書き〜公開）。versions/{版} に、提出・公開した時の中身を残す（変えられない）
     mpLibrary/{クラス か all}          公開中の一覧（1文書）。items/{番号} に公開した中身と集計、items/{番号}/results/{本人} に1人1回の結果
     mpLab/{機能_本人}                  LABの感想。mpSettings/lab に、管理者が許可した機能 */
(function (root) {
  "use strict";
  const PREFIX = "mp-more-v1:", CONTENT = "mp-growth-content-v1", MAX = 60000, now = () => firebase.firestore.FieldValue.serverTimestamp(), inc = n => firebase.firestore.FieldValue.increment(n), S = {source: "server"};
  const empty = () => ({v: 1, bank: {}, sets: {}, custom: {}, fav: {}, lab: {}, cards: {}});
  /* ログアウトで控えを消した後は、動いている途中の処理が何も書き戻さない（次の人の端末に残さない）。ページは必ず読み込み直される */
  let shut = false;
  function open(db, uid, classId, store = root.localStorage) {
    const place = PREFIX + uid, ref = db.collection("mpMine").doc(uid), make = db.collection("mpCreations"), lib = scope => db.collection("mpLibrary").doc(scope); let mine = null, tail = Promise.resolve();
    const take = s => mine = {rev: s.exists ? s.data().rev : 0, body: {...empty(), ...(s.exists ? JSON.parse(s.data().body) : {})}}, keep = () => { if (!shut) try { store.setItem(place, JSON.stringify(mine)); } catch {} };
    const read = async () => { take(await ref.get(S)); keep(); return mine.body; };
    /** 端末に控えがあれば読まない。別の端末で変えた分は、保存の時に合わせる（変更の手順をもう一度当てる） */
    async function own() { if (mine) return mine.body; try { const k = JSON.parse(store.getItem(place)); if (k?.rev >= 0) return (mine = {rev: k.rev, body: {...empty(), ...k.body}}).body; } catch {} return read(); }
    async function put(change) {
      for (let turn = 0; turn < 2; turn++) {
        if (turn) await read(); else await own(); const body = structuredClone(mine.body); change(body); const text = JSON.stringify(body); if (text.length > MAX) throw Error("保存できる量をこえました。いらないものを消してください");
        try { await ref.set({uid, rev: mine.rev + 1, body: text, updatedAt: now()}); mine = {rev: mine.rev + 1, body}; keep(); return body; } catch (e) { if (e.code !== "permission-denied" || turn) throw e; }
      }
    }
    const change = f => { const next = tail.then(() => put(f), () => put(f)); tail = next.catch(() => {}); return next; };

    const grant = async () => { const s = await db.collection("mpGrants").doc(uid).get(S); return s.exists ? s.data() : {level: 0, ask: 0}; };
    const ask = level => db.collection("mpGrants").doc(uid).set({uid, classId, ask: level, askedAt: now()}, {merge: true});
    const works = async () => (await make.where("uid", "==", uid).orderBy("updatedAt", "desc").limit(30).get(S)).docs.map(d => ({id: d.id, ...d.data()}));
    /** status を変えない保存は、中身だけの上書き。提出する時は、同時に版を残す */
    function saveWork(w, status = w.status) {
      const b = db.batch(), id = w.id || root.crypto.randomUUID(), to = make.doc(id), rev = (w.rev || 0) + 1, body = JSON.stringify(w.body), first = !w.rev;
      const row = {body, title: w.body.title, status, rev, by: "student", updatedAt: now(), show: w.show || "none", nick: w.show === "nick" ? w.nick || "" : "", nameOk: false, name: ""}; first ? b.set(to, {...row, uid, classId, kind: w.kind, log: [], talk: []}) : b.update(to, row);
      if (status === "submitted") b.set(to.collection("versions").doc(String(rev)), {rev, status, body, by: "student", uid, classId, at: now()}); return b.commit().then(() => ({...w, id, rev, status}));
    }
    const say = (w, text) => make.doc(w.id).update({talk: firebase.firestore.FieldValue.arrayUnion({by: "student", text, at: Date.now()}), rev: w.rev + 1, by: "student", updatedAt: now()});

    const index = async () => { const rows = await Promise.all([classId, "all"].filter(Boolean).map(async scope => { const s = await lib(scope).get(S); return Object.entries(s.exists ? s.data().items || {} : {}).map(([id, x]) => ({id, scope, ...x})); })); return rows.flat(); };
    const item = async (scope, id) => { const s = await lib(scope).collection("items").doc(id).get(S); return s.exists ? {id, scope, ...s.data(), body: JSON.parse(s.data().body)} : null; };
    /** 初めての時だけ集計に入る（1人1回。Rules でも同じ）。2回目からは断られるので、手元の記録だけになる */
    function result(x, right, total, good) { const r = lib(x.scope).collection("items").doc(x.id), b = db.batch(); b.set(r.collection("results").doc(uid), {uid, right, total, good: !!good, at: now()}); b.update(r, {tries: inc(1), right: inc(right), total: inc(total), good: inc(good ? 1 : 0)}); return b.commit().then(() => true, e => { if (e.code === "permission-denied") return false; throw e; }); }
    const labs = async () => { const s = await db.doc("mpSettings/lab").get(S); return s.exists ? s.data().on || [] : []; };
    /** 解法カードと反例ハンターの中身。開いた時だけ読み、端末に7日置く。まだ登録がなければ null */
    async function content() {
      try { const k = JSON.parse(store.getItem(CONTENT)); if (k && Date.now() >= k.at && Date.now() - k.at < 7 * 86400000) return k.c; } catch {}
      const s = await db.doc("mpSettings/growthContent").get(S), c = s.exists ? JSON.parse(s.data().body) : null; if (c && !shut) try { store.setItem(CONTENT, JSON.stringify({at: Date.now(), c})); } catch {} return c;
    }
    /** 計算ドリルの形式。資格のある生徒だけが読める。端末には残さず、開いている間だけ持つ。まだ登録がなければ null */
    let forms = null; const getForms = async () => forms ||= await db.doc("mpSettings/drillForms").get(S).then(s => s.exists ? JSON.parse(s.data().body) : null);
    const feedback = (feature, row) => db.collection("mpLab").doc(feature + "_" + uid).set({uid, classId, feature, stars: row.stars, kind: row.kind, text: row.text, updatedAt: now()});
    return {own, read, change, grant, ask, works, saveWork, say, index, item, result, labs, content, forms: getForms, feedback};
  }

  /** 教員・管理者 */
  function staff(db, uid) {
    const make = db.collection("mpCreations"), lib = scope => db.collection("mpLibrary").doc(scope), F = () => firebase.firestore.FieldValue;
    const works = async classId => (await make.where("classId", "==", classId).orderBy("updatedAt", "desc").limit(60).get(S)).docs.map(d => ({id: d.id, ...d.data()})).filter(w => w.status !== "draft");
    const versions = async id => (await make.doc(id).collection("versions").orderBy("rev", "desc").limit(20).get(S)).docs.map(d => d.data());
    /** 状態を進める。公開・試用・停止は、一覧と公開する中身も同時に変える（途中で切れても、片方だけにはならない） */
    async function move(w, status, {body = w.body, note = "", nameOk = w.nameOk, name = "", scope = w.scope || w.classId} = {}) {
      const b = db.batch(), rev = w.rev + 1, text = JSON.stringify(body), live = ["trial", "published"].includes(status), was = ["trial", "published"].includes(w.status), to = make.doc(w.id);
      b.update(to, {status, rev, body: text, title: body.title, by: "staff", nameOk: !!nameOk, name: nameOk && w.show === "real" ? name : "", scope: live || was ? scope : w.scope || "", updatedAt: now(), log: F().arrayUnion({rev, from: w.status, to: status, by: uid, note: note.slice(0, 300), at: Date.now()}), ...(status === "published" && !w.publishedAt ? {publishedAt: now()} : {})});
      if (status !== w.status || text !== JSON.stringify(w.body)) b.set(to.collection("versions").doc(String(rev)), {rev, status, body: text, by: "staff", uid, classId: w.classId, at: now()});
      if (live) { const at = lib(scope).collection("items").doc(w.id), old = await at.get(S), entry = {t: body.title, k: w.kind, u: body.unit, l: body.level, n: (body.items || []).length, m: root.MathCreatorEngine.shown({...w, nameOk, name}), v: rev, trial: status === "trial", c: w.classId};
        const row = {kind: w.kind, body: text, maker: entry.m, v: rev, trial: status === "trial", stopped: false, classId: w.classId, updatedAt: now(), updatedBy: uid}; old.exists ? b.update(at, row) : b.set(at, {...row, tries: 0, right: 0, total: 0, good: 0}); b.set(lib(scope), {items: {[w.id]: entry}, updatedAt: now(), updatedBy: uid}, {merge: true}); }
      if (was && (!live || (w.scope && w.scope !== scope))) { const at = lib(w.scope || w.classId); b.set(at, {items: {[w.id]: F().delete()}, updatedAt: now(), updatedBy: uid}, {merge: true}); b.update(at.collection("items").doc(w.id), {trial: false, stopped: true, updatedAt: now(), updatedBy: uid}); }
      await b.commit(); return {...w, status, rev, body, scope, nameOk};
    }
    const say = (w, text) => make.doc(w.id).update({talk: F().arrayUnion({by: "staff", text, at: Date.now()}), rev: w.rev + 1, by: "staff", updatedAt: now()});
    const grants = async classId => (await db.collection("mpGrants").where("classId", "==", classId).limit(100).get(S)).docs.map(d => d.data());
    /** 資格を確かめる材料：成長の台帳と、学習記録そのもの、教員の端末が月ごとに確かめた値（端末の計算は信じない） */
    async function evidence(student, classId) {
      const DAY = 86400000, proof = await db.collection("mpGrowthProof").doc(student).get(S), months = proof.exists ? proof.data().months : {}, last = Object.keys(months).map(k => k.slice(-7)).sort().at(-1), end = last ? Date.UTC(Number(last.slice(0, 4)), Number(last.slice(5)), 1) - 32400000 : Infinity;
      // 閉じた月のすぐ後から読む（最大100日。閉じた月がなければ41日）
      const from = Math.min(Date.now() - 41 * DAY, Math.max(Date.now() - 100 * DAY, end)), since = firebase.firestore.Timestamp.fromMillis(from), [g, a, t] = await Promise.all([db.collection("mpGrowth").doc(student).get(S), db.collection("mathPracticeAttempts").where("classId", "==", classId).where("uid", "==", student).where("createdAt", ">=", since).orderBy("createdAt", "desc").limit(400).get(S), db.collection("mpTrainingAttempts").where("classId", "==", classId).where("uid", "==", student).where("createdAt", ">=", since).orderBy("createdAt", "desc").limit(200).get(S)]);
      return {growth: g.exists ? g.data() : null, rows: a.docs.flatMap(d => { const x = d.data(), sent = x.createdAt.toMillis(); return (x.answers || [x]).map(r => ({...r, date: x.date, createdAt: x.createdAt, sent})); }), training: t.docs.map(d => d.data()), full: a.docs.length === 400, months, from: Math.ceil((from + 32400000) / DAY) };
    }
    const allow = (student, classId, level, memo) => db.collection("mpGrants").doc(student).set({uid: student, classId, level, ask: 0, xp: memo.xp, note: memo.note.slice(0, 300), by: uid, at: now()}, {merge: true});
    const labs = async () => { const s = await db.doc("mpSettings/lab").get(S); return s.exists ? s.data().on || [] : []; }, setContent = c => db.doc("mpSettings/growthContent").set({body: JSON.stringify(c), updatedAt: now(), updatedBy: uid}), setForms = c => db.doc("mpSettings/drillForms").set({body: JSON.stringify(c), updatedAt: now(), updatedBy: uid}), forms = async () => { const s = await db.doc("mpSettings/drillForms").get(S); return s.exists ? JSON.parse(s.data().body) : null; }, setLabs = on => db.doc("mpSettings/lab").set({on, updatedAt: now(), updatedBy: uid});
    const feedback = async classId => (await db.collection("mpLab").where("classId", "==", classId).orderBy("updatedAt", "desc").limit(100).get(S)).docs.map(d => d.data());
    return {works, versions, move, say, grants, evidence, allow, labs, setLabs, setContent, forms, setForms, feedback};
  }
  const clear = (store = root.localStorage) => { shut = true; root.MathCreatorEngine?.loadForms(null); for (let i = store.length - 1; i >= 0; i--) { const k = store.key(i); if (k?.startsWith(PREFIX)) store.removeItem(k); } };
  root.MathMoreStore = {open, staff, clear, empty, PREFIX};
})(typeof window !== "undefined" ? window : globalThis);
