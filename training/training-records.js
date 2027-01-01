/* 学習記録（スイッチ records が入っている時だけ使う）。普段の演習の記録（mathPracticeAttempts）とは別の場所に置く。
     mpTrainingAttempts/{番号}        5回分までを1文書。作るだけで、変更・削除はできない（元の記録）
     mpTrainingProgress/{本人}_{種類}  まとめ。元の記録と同時に書き、rev が1つずつ増える時だけ書ける
   書き込みは5回分で2回、読み取りは種類を開いた時に1回。答案の中身・自由記述・氏名・メールは保存しない。
   1回分 = {id, screenId, itemId, level(0はLevelなし), hash, result(0誤答 1正解 2採点なし。Lens では「1題を終えた」), point(0〜100), hints, mis(誤答の型を空白で区切る), at}
   送れなかった分は端末に残し、次に開いた時に送る。同じ番号では二度作れないので、送り直しても二重にならない。 */
(function (root) {
  "use strict";
  const PREFIX = "mp-training-v1:", SIZE = 5, MAX = 500, G = root.MathTrainingGrowth;
  function open({db, uid, classId, stamp, store = root.localStorage, today, isCurrent = () => true, now = () => Date.now()}) {
    const place = kind => PREFIX + uid + ":" + kind, known = {}, sent = {}, ref = kind => db.collection("mpTrainingProgress").doc(uid + "_" + kind);
    let chain = Promise.resolve();
    const load = kind => { try { const q = JSON.parse(store.getItem(place(kind))); return {rows: q?.rows || [], sent: q?.sent || []}; } catch { return {rows: [], sent: []}; } };
    const keep = (kind, q) => { if (q.rows.length || q.sent.length) store.setItem(place(kind), JSON.stringify(q)); else store.removeItem(place(kind)); };
    async function progress(kind, fresh = false) {
      if (!known[kind] || fresh) { const s = await ref(kind).get({source: "server"}), d = s.exists ? s.data() : null; known[kind] = {rev: d?.rev || 0, body: d ? JSON.parse(d.body) : G.empty()}; }
      return known[kind];
    }
    function add(e) {
      // Lens の1題を終えた印：採点しない1回分として残す（point＝その題の正答率）。ミッションなどは、これを「終えた」とみなす
      if (e.kind === "lens-done") e = {...e, kind: "lens", itemId: e.id, correct: null, score: {got: e.correct, of: e.of}, hints: 0, misconceptionIds: ["#done"]};
      else if (e.kind === "lens") e = {...e, itemId: e.id};      // Lens は問いごとに数える
      const q = load(e.kind), row = {id: root.crypto.randomUUID(), screenId: e.id, itemId: e.itemId, level: e.level || 0, hash: e.contentHash, result: e.correct === null ? 2 : e.correct ? 1 : 0,
        point: e.score?.of ? Math.round(100 * e.score.got / e.score.of) : 0, hints: Math.min(3, e.hints), mis: e.misconceptionIds.slice(0, 8).join(" "), at: now()};
      q.rows.push({date: today(), row}); if (q.rows.length > MAX) throw Error("未送信の記録が上限に達しました"); keep(e.kind, q);
      return q.rows.length >= SIZE ? flush(e.kind) : Promise.resolve(true);
    }
    const count = kind => { const q = load(kind); return q.rows.length + q.sent.reduce((n, b) => n + b.rows.length, 0); };
    async function send(kind) {
      const q = load(kind);
      while (q.rows.length) { const date = q.rows[0].date, n = q.rows.slice(0, SIZE).findIndex(r => r.date !== date); q.sent.push({id: root.crypto.randomUUID(), date, rows: q.rows.splice(0, n < 0 ? SIZE : n).map(r => r.row)}); }
      keep(kind, q);
      for (const b of [...q.sent]) {
        const doc = db.collection("mpTrainingAttempts").doc(b.id);
        for (let turn = 0; ; turn++) {
          if (!isCurrent()) return false;
          const p = await progress(kind, turn > 0), body = b.rows.reduce((s, r) => G.add(s, r, b.date), p.body), w = db.batch();
          w.set(doc, {uid, classId, kind, date: b.date, v: 1, n: b.rows.length, ids: b.rows.map(r => r.id), rows: b.rows, createdAt: stamp()});
          w.set(ref(kind), {uid, kind, rev: p.rev + 1, body: JSON.stringify(body), updatedAt: stamp()});
          try { await w.commit(); known[kind] = {rev: p.rev + 1, body}; (sent[kind] ||= []).push({id: b.id, rows: b.rows}); break; }
          catch (e) {
            if (e.code !== "permission-denied" || turn > 1) throw e;
            // 前の送信が届いていたか、別の端末が先に進めたか。届いていれば（まとめも同時に入っている）次へ
            if ((await doc.get({source: "server"}).catch(() => null))?.exists) { await progress(kind, true); break; }
          }
        }
        const left = load(kind); left.sent = left.sent.filter(x => x.id !== b.id); keep(kind, left);
      }
      return true;
    }
    function flush(kind) { const run = () => (root.navigator?.locks ? root.navigator.locks.request(place(kind), () => send(kind)) : send(kind)); const next = chain.then(run, run); chain = next.catch(() => {}); return next; }
    const state = kind => known[kind] ? {body: known[kind].body, sent: sent[kind] || []} : null;
    return {add, flush, count, progress, state};
  }
  root.MathTrainingRecords = {open, PREFIX};
})(typeof window !== "undefined" ? window : globalThis);
