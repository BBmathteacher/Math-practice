/* 教材の目録のまとめ（スイッチ catalogPack）。新しい端末は、目録のページ（いま72件）を1件ずつ読む。1件ごとに Rules も2件開くので、約216件になる。
   教員の端末が、ページをそのまま数件にまとめて置き（mpCatalogPacks）、控えのない端末はまとめを読む。
   ページの番号は中身の SHA-256 なので、読む側で必ず照合する。まとめが古い・壊れている・ない時は、今までどおり1件ずつ読む。問題の本文は入っていない。 */
(function (root) {
  "use strict";
  const LIMIT = 700000, FEW = 5, NAME = "mpCatalogPacks", SEEN = "mp-catalog-pack", SERVER = {source: "server"}, on = () => root.MathPracticeFeatures?.catalogPack === true;
  /** {hash: 本文} → 1件が LIMIT バイト以下になるように分けた文字列の配列 */
  function split(pages, limit = LIMIT) {
    const size = s => new TextEncoder().encode(s).length, out = []; let part = {}, used = 2;
    for (const [hash, body] of Object.entries(pages)) { const n = size(JSON.stringify(hash) + ":" + JSON.stringify(body) + ","); if (n > limit) continue; if (used + n > limit) { out.push(part); part = {}; used = 2; } part[hash] = body; used += n; }
    if (Object.keys(part).length) out.push(part); return out.map(p => JSON.stringify(p));
  }
  /** 生徒・教員の端末：まとめを全部読む → Map(hash → 本文)。照合は呼ぶ側（question-source.js） */
  async function load(db) {
    const get = async n => { const s = await db.collection(NAME).doc("p" + n).get(SERVER); return s.exists ? s.data() : null; }, first = await get(0), all = new Map(); if (!first || !(first.count >= 1 && first.count <= 20)) return all;
    for (const d of [first, ...await Promise.all(Array.from({length: first.count - 1}, (_, i) => get(i + 1)))]) if (d) try { for (const [h, b] of Object.entries(JSON.parse(d.body))) if (typeof b === "string") all.set(h, b); } catch {}
    return all;
  }
  /** question-source.js が、端末に控えのないページを読む前に呼ぶ。控えがほとんどない端末か、続けて足りない時だけ、まとめを1回読む */
  function reader(db, count) {
    let missed = 0, pack = null, empty = null;
    return async hash => { if (!on()) return null; missed++; empty ??= count().catch(() => 0); if (!pack && missed <= FEW && await empty >= FEW) return null; pack ??= load(db).catch(() => new Map()); return (await pack).get(hash) ?? null; };
  }
  /** 教員の端末：公開中の目録のまとめがなければ作る。1つの版につき、最初の1台だけがページを読む。catalog＝mpCatalog/current の中身、page＝1ページを読む関数（控えも使う） */
  async function prepare(db, catalog, page, by) {
    if (!on() || !catalog?.release || root.MathPracticeSaver?.allows("prepare") === false) return false; try { if (root.localStorage.getItem(SEEN) === catalog.release) return false; } catch {}
    const done = () => { try { root.localStorage.setItem(SEEN, catalog.release); } catch {} }, first = await db.collection(NAME).doc("p0").get(SERVER); if (first.exists && first.data().release === catalog.release) { done(); return false; }
    const pages = {}, top = JSON.parse(catalog.body).subjects || [], read = async list => { for (let i = 0; i < list.length; i += 6) await Promise.all(list.slice(i, i + 6).map(async x => { pages[x.sha256] = await page(x.sha256); })); };
    await read(top); await read(top.flatMap(x => JSON.parse(pages[x.sha256]).materials || [])); const parts = split(pages); if (!parts.length || parts.length > 20) return false;
    for (let i = parts.length - 1; i >= 0; i--) await db.collection(NAME).doc("p" + i).set({release: catalog.release, n: i, count: parts.length, body: parts[i], updatedAt: firebase.firestore.FieldValue.serverTimestamp(), updatedBy: by}); done(); return true;
  }
  root.MathPracticeCatalogPack = {split, load, reader, prepare}; if (typeof module !== "undefined") module.exports = root.MathPracticeCatalogPack;
})(typeof window !== "undefined" ? window : globalThis);
