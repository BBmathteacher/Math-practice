/* 教材の読み取り（3種類共通）。問題バンク（question-source.js）と同じ考え方：中身の SHA-256 を番号にして保存し、端末に控えた単元は二度と読まない。
   読み取り回数：種類を開いた時に1回（公開の停止をすぐ効かせるため、控えは使わない）＋初めて開く単元（Lens は1題）ごとに1回。書き込みは0回。
   控えの置き場所は問題バンクと同じなので、ログアウト・利用停止の時に一緒に消える。教員用の資料は控えない。 */
(function (root) {
  "use strict";
  const digest = async s => [...new Uint8Array(await root.crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, "0")).join("");
  function create(db, {cache = root.MathPracticeQuestionSource?.localCache(), net = root.MathPracticeNet, view = root.MathBuilderView, stats = {reads: 0, cacheHits: 0}} = {}) {
    const units = new Map(), waiting = new Map(), top = kind => db.collection("mpTraining").doc(kind);
    const read = async ref => { stats.reads++; const run = () => ref.get({source: "server"}); return net ? net.retry(run) : run(); };
    async function rows(kind) {
      let snap;
      // 公開していない・権限がない時は「使える問題がない」と同じに見せる（緊急停止の時は、アプリ側が画面を閉じる）
      try { snap = await read(top(kind)); } catch (e) { if (e?.code === "permission-denied") return []; throw e; }
      return snap.exists ? JSON.parse(snap.data().body) : [];
    }
    async function content(kind, file, folder = "units") {
      if (!/^[a-f0-9]{64}$/.test(file)) throw Error("教材の番号");
      const keep = folder === "units", kept = keep && cache ? await cache.get(file) : null;
      if (kept !== null && kept !== undefined && await digest(kept) === file) { stats.cacheHits++; return JSON.parse(kept); }
      const snap = await read(top(kind).collection(folder).doc(file)), body = snap.exists ? snap.data().body : "";
      if (await digest(body) !== file) throw Error("教材が壊れています");
      if (keep) await cache?.put(file, body);
      return JSON.parse(body);
    }
    async function load(kind, file) {
      const u = await content(kind, file);
      if (kind === "lens") return u;
      const pairs = kind === "builder" ? u.masters.flatMap(m => m.levels.map(level => (view || root.MathBuilderView).view(m, level, u.words))) : u.faces.map((face, i) => ({face, key: u.keys[i]}));
      return {faces: pairs.map(p => p.face), keys: new Map(pairs.map(p => [p.key.id, p.key]))};
    }
    const unit = (kind, file) => {                              // 続けて押しても、同じ単元を2回読まない
      if (units.has(file)) return Promise.resolve(units.get(file));
      if (!waiting.has(file)) waiting.set(file, load(kind, file).then(u => { units.set(file, u); return u; }).finally(() => waiting.delete(file)));
      return waiting.get(file);
    };
    const index = async kind => (await rows(kind)).map(p => ({...p, items: p.items.map(([id, title, levels]) => ({id, title, screens: levels ? levels.map(level => ({id: id + "-L" + level, level})) : [{id}]}))}));
    let lensRows = [];
    const lensRow = id => lensRows.find(r => r.id === id);
    const lens = {index: async () => (lensRows = await rows("lens")), item: async id => unit("lens", lensRow(id).file), teacher: async id => content("lens", lensRow(id).guide, "guides")};
    return {index, faces: async (kind, file) => (await unit(kind, file)).faces, key: async (kind, file, id) => (await unit(kind, file)).keys.get(id), lens, stats};
  }
  root.MathTrainingBank = {create};
})(typeof window !== "undefined" ? window : globalThis);
