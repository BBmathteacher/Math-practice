/* 成長と課題の保存先。学習記録そのもの（mathPracticeAttempts・mpTrainingAttempts）には書かない・変えない。
     mpGrowth/{本人}                       1人1文書。台帳（growth-engine.js）と、課題の進み具合のまとめ。rev が1つずつ増える時だけ書ける
     mpClasses/{クラス}/assignments/{番号}  教員の課題。クラス全員（to="*"）か、1人（to=本人）。ほかの人あての課題は読めない
   読み取り：成長の文書は端末に控えがあれば読まない（別の端末が進めていれば、書く時に断られて読み直す）。課題は1回の問い合わせで、控えを数時間使う。書き込み：変わった分をまとめて（課題の達成・レベルアップの時はすぐ）。 */
(function (root) {
  "use strict";
  const PREFIX = "mp-growth-v2:", DAY = 86400000, FIRST = 3000, E = root.MathGrowthEngine;
  /* ログアウトで控えを消した後は、動いている途中の処理が何も書き戻さない（次の人の端末に残さない）。ページは必ず読み込み直される */
  let shut = false;
  function open({db, uid, classId, stamp, store = root.localStorage, now = () => Date.now(), isCurrent = () => true, cap = 1000, days = 1}) {
    const ref = db.collection("mpGrowth").doc(uid), stats = {reads: 0, writes: 0}, place = PREFIX + uid; let known = null, busy = Promise.resolve();
    const keep = () => { if (shut || root.mathPracticeSigningOut) return; try { store.setItem(place, JSON.stringify(known)); } catch { try { store.removeItem(place); } catch {} } };
    const take = d => ({rev: d?.rev || 0, xp: d?.xp || 0, open: d?.open || 0, day: d?.day || 0, classId: d?.classId || "", raw: d?.body || "", level: d?.level || 1, state: E.read(d ? JSON.parse(d.body) : null), missions: d?.missions || {}, seen: E.dayNow(now())});
    async function fetch() { stats.reads++; const s = await ref.get({source: "server"}); known = take(s.exists ? s.data() : null); keep(); return known; }
    /** 今日すでにこの端末で読んだ（または書いた）なら、控えを使う。別の端末が先に進めていても、書く時に合わせるので失われない */
    async function load(fresh = false) {
      if (known && !fresh) return known;
      if (!fresh) try { const k = JSON.parse(store.getItem(place)); if (k?.rev >= 0 && E.dayNow(now()) - k.seen < days) { k.state = E.read(k.state); return known = k; } } catch {}
      return fetch();
    }
    /** 合計のうち、今日までに反映できる分。ふつうの学習は、その日のうちに全部入る。cap（1日の上限）は壊れた値をよけるためで、休んだ日の分も使える。こえた分は台帳に残り、次に開いた日に入る */
    function plan(k, total) {
      if (!k.rev) return {open: Math.min(total, FIRST), xp: Math.min(total, FIRST)};
      const day = E.dayNow(now()), open = day === k.day ? k.open : Math.min(Math.max(k.xp, total), k.xp + cap * Math.min(39, Math.max(0, day - k.day - 1))); return {open, xp: Math.max(k.xp, Math.min(total, open + cap))};
    }
    /** build(今の台帳, 今の課題のまとめ) → {state, xp, level, missions}。state がない時は、経験値に触れず課題のまとめだけを書く（成長機能の停止中）。サーバーが先に進んでいたら、読み直して合わせてから、もう一度だけ書く */
    async function write(build) {
      for (let turn = 0; turn < 2; turn++) {
        if (shut || root.mathPracticeSigningOut || !isCurrent()) return false;
        const k = turn ? await fetch() : await load();
        if (shut || root.mathPracticeSigningOut || !isCurrent()) return false;
        const made = build(structuredClone(k.state), k.missions, total => plan(k, total).xp), o = made.state ? made : {...made, state: k.state, xp: k.xp, level: k.level}, day = E.dayNow(now());
        const {open: start, xp} = plan(k, o.xp), body = made.state || !k.raw ? JSON.stringify(o.state) : k.raw;
        const row = {uid, classId, rev: k.rev + 1, day, open: start, xp, level: Math.max(o.level, k.level), body, missions: o.missions, updatedAt: stamp()};
        try { await ref.set(row); stats.writes++; known = {...take({...row, updatedAt: 0}), state: E.read(o.state)}; keep(); return true; }
        catch (e) { if (e.code !== "permission-denied" || turn) throw e; }
      }
      return false;
    }
    const save = build => { const run = () => root.navigator?.locks ? root.navigator.locks.request(place, () => write(build)) : write(build), next = busy.then(run, run); busy = next.catch(() => {}); return next; };
    return {load, save, stats, plan, known: () => known};
  }
  const missions = (db, classId) => db.collection("mpClasses").doc(classId).collection("assignments");
  /** 生徒：クラス全員あてと自分あてを、1回の問い合わせで。期限の後も7日間は結果を見られる。keepMs のあいだは端末の控えを使う（0なら必ず読む） */
  async function forStudent(db, classId, uid, Timestamp, {now = Date.now(), keepMs = 0, store = root.localStorage} = {}) {
    const place = PREFIX + "tasks:" + uid + ":" + classId, pack = x => x?.toMillis ? x.toMillis() : x, feed = root.MathPracticeFeatures?.classFeed === true && root.MathPracticeFeed;
    if (!feed) try { const k = JSON.parse(store.getItem(place)); if (k && now >= k.at && now - k.at < keepMs) return k.rows; } catch {}
    const ask = () => missions(db, classId).where("to", "in", ["*", uid]).where("published", "==", true).where("until", ">=", Timestamp.fromMillis(now - 7 * DAY)).orderBy("until").limit(40).get({source: "server"});
    const list = feed ? await feed.rows(classId, "task", ask, {fresh: !keepMs, who: uid}) : (await ask()).docs.map(d => ({id: d.id, data: d.data()}));
    const rows = list.map(d => ({id: d.id, ...Object.fromEntries(Object.entries(d.data).map(([k, v]) => [k, pack(v)]))})).filter(a => a.until >= now - 7 * DAY); if (!feed && !shut && !root.mathPracticeSigningOut) try { store.setItem(place, JSON.stringify({at: now, rows})); } catch {} return rows;
  }
  const clear = (store = root.localStorage) => { shut = true; for (let i = store.length - 1; i >= 0; i--) { const k = store.key(i); if (k?.startsWith(PREFIX)) store.removeItem(k); } };
  root.MathGrowthStore = {open, missions, forStudent, clear, PREFIX};
})(typeof window !== "undefined" ? window : globalThis);
