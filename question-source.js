// Delivers the question catalog from Firestore with Rules-enforced access, behind the same fetch-style
// interface the catalog loader uses for static files. Pages and unit files are content-addressed (their
// document ID is the SHA-256 of their body), so a verified copy is kept on the device and never fetched again;
// only the small live root (mpCatalog/current) is read once per sign-in.
(function (root) {
  // Unit files hold question bodies and leave the device at sign-out. Catalog pages hold IDs, unit names and counts
  // only; they stay, so the next sign-in on a shared device does not read the whole catalog again. A refusal by the
  // Rules (suspension, emergency stop) removes both.
  const CACHE = "mp-bank-v1", PAGES = "mp-bank-pages-v1";
  // Above the whole catalog plus every unit (about 840 files at 45,617 questions). With a lower limit the oldest copies,
  // which are the catalog pages, went first, and every sign-in read the catalog again.
  const MAX_ENTRIES = 1500, MAX_PAGES = 400;
  const hashName = /(?:^|\/)(index\/)?([a-f0-9]{64})\.json$/;

  function localCache(storage = root.caches) {
    if (!storage || typeof storage.open !== "function") return null;
    const key = hash => new Request(new URL("/__mp-bank/" + hash, root.location?.href || "https://mp.invalid/").href);
    let timer = 0;
    async function trim() {
      for (const [name, max] of [[CACHE, MAX_ENTRIES], [PAGES, MAX_PAGES]]) try {
        const cache = await storage.open(name), keys = await cache.keys();
        for (const old of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(old);
      } catch { /* the next burst tries again */ }
    }
    const text = async (name, hash) => (await (await storage.open(name)).match(key(hash)))?.text() ?? null;
    const write = async (name, hash, body) => (await storage.open(name)).put(key(hash), new Response(body, {headers: {"content-type": "application/json"}}));
    return {
      async get(hash, page = false) {
        try {
          if (!page) return await text(CACHE, hash);
          const kept = await text(PAGES, hash);
          if (kept !== null) return kept;
          // Pages saved by the previous version lie among the units: move them instead of reading them again.
          const old = await text(CACHE, hash);
          if (old !== null) { await write(PAGES, hash, old); await (await storage.open(CACHE)).delete(key(hash)); }
          return old;
        } catch { return null; }
      },
      async put(hash, body, page = false) {
        try {
          await write(page ? PAGES : CACHE, hash, body);
          // Listing every copy is slow in Safari (350 files took 30 s when each write listed them): once after a burst.
          clearTimeout(timer);
          timer = setTimeout(trim, 3000);
          timer.unref?.();
        } catch { /* quota or private mode: work without the device cache */ }
      },
      trim,
      async pages() { return (await (await storage.open(PAGES)).keys()).length; },
      async remove(hash) { for (const name of [CACHE, PAGES]) try { await (await storage.open(name)).delete(key(hash)); } catch { /* ignore */ } },
    };
  }

  async function digest(body, subtle) {
    const bytes = new TextEncoder().encode(body);
    return [...new Uint8Array(await subtle.digest("SHA-256", bytes))].map(b => b.toString(16).padStart(2, "0")).join("");
  }

  function create(db, {cache = localCache(), subtle = root.crypto.subtle, stats = {reads: 0, cacheHits: 0},
    purge = () => clear(), net = root.MathPracticeNet, onRetry = null} = {}) {
    // Transient network failures are retried (slow classroom Wi-Fi); refusals by the Rules are not.
    const read = ref => net ? net.retry(() => ref.get({source: "server"}), {onRetry: (attempt, error) => {
      stats.retries = (stats.retries || 0) + 1;
      if (onRetry) onRetry(attempt, error);
    }}) : ref.get({source: "server"});
    const packed = root.MathPracticeCatalogPack?.reader(db, () => cache ? cache.pages() : Promise.resolve(0));
    async function fetcher(url, options = {}) {
      const path = url.pathname || String(url);
      try {
        if (/manifest\.json$/.test(path)) {
          stats.reads++;
          stats.mpCatalog = (stats.mpCatalog || 0) + 1;
          const snap = await read(db.collection("mpCatalog").doc("current"));
          stats.lastStatus = snap.exists ? 200 : 404;
          if (!snap.exists) return new Response("no release", {status: 404});
          stats.release = snap.data().release || null;
          return new Response(snap.data().body);
        }
        const match = path.match(hashName);
        if (!match) return new Response("not found", {status: 404});
        const hash = match[2], page = Boolean(match[1]), collection = page ? "mpCatalogPages" : "mpUnits";
        // After a failed decode the loader asks for "reload": skip the device copy and replace it.
        if (cache && options.cache !== "reload") {
          const body = await cache.get(hash, page);
          if (body !== null && await digest(body, subtle) === hash) { stats.cacheHits++; return new Response(body); }
          if (body !== null) await cache.remove(hash);
        }
        if (page && packed && options.cache !== "reload") {
          const body = await packed(hash);
          if (body !== null && await digest(body, subtle) === hash) { stats.packHits = (stats.packHits || 0) + 1; if (cache) await cache.put(hash, body, true); return new Response(body); }
        }
        stats.reads++;
        stats[collection] = (stats[collection] || 0) + 1;
        const snap = await read(db.collection(collection).doc(hash));
        stats.lastStatus = snap.exists ? 200 : 404;
        if (!snap.exists) return new Response("missing", {status: 404});
        const body = snap.data().body;
        if (cache && await digest(body, subtle) === hash) await cache.put(hash, body, page);
        return new Response(body);
      } catch (error) {
        // permission-denied (not approved, suspended, emergency stop) and network errors surface as unavailable.
        const denied = error?.code === "permission-denied";
        stats.lastStatus = denied ? 403 : 503;
        // Refused by the Rules: no question bodies stay on this device (also when the suspension or the
        // emergency stop happened while the app was closed and the revoke event never fired).
        if (denied) { stats.purged = (stats.purged || 0) + 1; await purge(); }
        return new Response(error?.code || "error", {status: denied ? 403 : 503});
      }
    }
    return {fetcher, stats, base: new URL("https://mp-bank.invalid/")};
  }

  async function clear(storage = root.caches, {keepPages = false} = {}) {
    for (const name of keepPages ? [CACHE] : [CACHE, PAGES]) try { if (storage?.delete) await storage.delete(name); } catch { /* ignore */ }
  }

  root.MathPracticeQuestionSource = {create, clear, localCache};
  if (typeof module !== "undefined") module.exports = {create, clear, localCache};
})(typeof window !== "undefined" ? window : globalThis);
