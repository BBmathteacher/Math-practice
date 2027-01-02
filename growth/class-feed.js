/* 読み取りを減らす部品（スイッチが切なら、今までと同じ動き）。
   1. お知らせ印（classFeed）：クラスの文書に、配信が最後に変わった時刻を種類ごとに置く。生徒は1文書を読み、変わった種類だけ問い合わせる。
      印は、教員が配信・変更する時に同じ書き込みで進む。印がない・控えが古い時は、必ず問い合わせる。
   2. 共通の順位表（lightRanking）：1回の出題につき1文書に、順位に要る値だけを集める。生徒は1文書を読めば、上位10人と自分の順位が分かる。
      結果そのもの（claim と scores）が原本で、この文書は写し。書けなくても結果は失われず、次に開いた時に自分の分を送り直す。 */
(function (root) {
  "use strict";
  const PREFIX = "mp-class-feed:", KEEP = 2 * 86400000, KINDS = ["exam", "review", "weekly", "task"], SERVER = {source: "server"};
  const F = () => root.MathPracticeFeatures || {}, db = () => root.mathPracticeFirebase.db, stamp = () => firebase.firestore.FieldValue.serverTimestamp(), cls = id => db().collection("mpClasses").doc(id);
  const pack = x => x?.toMillis ? {$t: x.toMillis()} : Array.isArray(x) ? x.map(pack) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, pack(v)])) : x;
  const open = x => Array.isArray(x) ? x.map(open) : x && typeof x === "object" ? ("$t" in x ? firebase.firestore.Timestamp.fromMillis(x.$t) : Object.fromEntries(Object.entries(x).map(([k, v]) => [k, open(v)]))) : x;

  // ---- お知らせ印 ----
  let mark = null;                                                                   // {classId, at, notice}：1分は読み直さない（ログイン直後の4種類で1回）
  // 同じ1回の読み取りで、クラスの文書のほかの欄（おすすめ演習の設定）も知らせる。別に読み直さない
  let seen = null; const tell = (classId, s) => { seen = {classId, data: s.data() || null}; root.dispatchEvent?.(new CustomEvent("mathpractice-class-doc", {detail: seen})); return s; };
  /** クラスの文書。1分以内に読んでいれば、それを使う */
  async function classDoc(classId) { await notice(classId); return seen?.classId === classId ? seen.data : null; }
  async function notice(classId, fresh) {
    if (!fresh && mark?.classId === classId && Date.now() - mark.at < 60000) return mark.notice;
    const mine = mark = {classId, at: Date.now(), notice: cls(classId).get(SERVER).then(s => tell(classId, s)).then(s => Object.fromEntries(Object.entries(s.data()?.notice || {}).map(([k, v]) => [k, v.toMillis()])))};
    try { return await mine.notice; } catch (e) { if (mark === mine) mark = null; throw e; }
  }
  /** 配信の一覧 [{id, data}]。印が控えと同じなら控えを、そうでなければ ask() の結果を使う。印を先に読むので、読んでいる間の配信を見落とさない */
  async function rows(classId, kind, ask, {fresh = false, who = ""} = {}) {
    const run = async () => (await ask()).docs.map(d => ({id: d.id, data: d.data()})); if (F().classFeed !== true) return run();
    let now; try { now = (await notice(classId, fresh))[kind]; } catch { return run(); }
    const place = PREFIX + classId + ":" + kind + (who && ":" + who); if (now) try { const k = JSON.parse(root.localStorage.getItem(place)); if (k?.mark === now && Date.now() >= k.at && Date.now() - k.at < KEEP) return open(k.rows); } catch {}
    const list = await run(); if (now && !(shut && place.split(":").length > 3)) try { root.localStorage.setItem(place, JSON.stringify({mark: now, at: Date.now(), rows: pack(list)})); } catch {}
    return list;
  }
  /** 教員：配信の書き込みに、印を足す。スイッチが切なら何もしない（Rules を反映する前でも、配信は止まらない） */
  function touch(batch, classId, kind) { if (F().classFeed === true) batch.update(cls(classId), {["notice." + kind]: stamp()}); return batch; }
  function change(classId, kind, fill) { const b = db().batch(); fill(b); return touch(b, classId, kind).commit(); }

  /** 担当の教員が開いた時に、まだない印をそろえる（使い始めの1回だけ書く）。端末ごとに1日1回、クラス数だけ読む */
  async function ready(ids) {
    const day = String(Math.floor((Date.now() + 32400000) / 86400000)); for (const id of ids) try {
      if (root.localStorage.getItem(PREFIX + id) === day) continue; const s = await cls(id).get(SERVER), miss = KINDS.filter(k => !s.data()?.notice?.[k]);
      if (s.exists && miss.length) await cls(id).update(Object.fromEntries(miss.map(k => ["notice." + k, stamp()]))); root.localStorage.setItem(PREFIX + id, day);
    } catch (e) { console.warn("class feed", e?.code || e?.message); }
  }
  root.addEventListener?.("mathpractice-authenticated", e => { const p = e.detail?.profile; if (F().classFeed === true && p?.status === "approved" && p.role === "teacher" && e.detail.viewRole !== "student") setTimeout(() => ready((p.classIds || []).slice(0, 20)), 2000); });

  // ---- 共通の順位表 ----
  const board = (c, period) => cls(c.classId).collection("weeklyEvents").doc(c.id).collection("boards").doc(period), wait = ms => new Promise(ok => setTimeout(ok, ms));
  const sent = new Set();
  /** 自分の結果を、共通の表に写す。同時に終わる人が多くても、間をずらしてやり直す */
  async function send(c, period, rankId, r) {
    const key = c.id + "_" + period + "_" + rankId; if (F().lightRanking !== true || c.legacy || !rankId || !Number.isInteger(r?.seat) || sent.has(key)) return false; sent.add(key);
    for (let turn = 0; turn < 4; turn++) {
      if (turn) await wait(500 * 2 ** turn * (0.5 + Math.random()));
      try { await board(c, period).set({r: {[rankId]: [r.seat, r.score, r.elapsedMs]}, updatedAt: stamp()}, {merge: true}); return true; } catch (e) { if (e.code === "permission-denied" || e.code === "invalid-argument") break; }
    }
    sent.delete(key); return false;
  }
  /** → [{id, seat, score, elapsedMs}]（自分を必ず含む）。共通の表がまだなければ null */
  async function ranks(c, period, mine, seat) {
    const s = await board(c, period).get(SERVER); if (!s.exists) return null;
    const list = Object.entries(s.data().r || {}).map(([id, [n, score, elapsedMs]]) => ({id, seat: n, score, elapsedMs}));
    if (mine && Number.isFinite(mine.sortKey) && !list.some(x => x.id === mine.rankId)) { const own = {seat, score: Math.floor(mine.sortKey / 1e8), elapsedMs: 99999999 - mine.sortKey % 1e8}; list.push({id: mine.rankId, ...own}); send(c, period, mine.rankId, own); }
    return list;
  }
  /** personal＝その生徒あての控えだけ（ログアウトの時）。クラス全員に同じ配信の控えは残し、共用の端末でも次の人の読み取りを減らす */
  let shut = false;                                                                   // ログアウトの後は、個人あての控えを書き戻さない
  const clear = ({personal = false, store = root.localStorage} = {}) => { mark = seen = null; if (personal) shut = true; for (let i = store.length - 1; i >= 0; i--) { const k = store.key(i); if (k?.startsWith(PREFIX) && (!personal || k.split(":").length > 3)) store.removeItem(k); } };
  root.addEventListener?.("mathpractice-access-revoked", () => { try { clear(); } catch {} });
  root.MathPracticeFeed = {rows, touch, change, send, ranks, notice, classDoc, clear, KINDS, PREFIX};
})(typeof window !== "undefined" ? window : globalThis);
