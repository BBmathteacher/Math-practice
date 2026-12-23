// Saving mode: when the month's Firestore use nears the free quota, work that no lesson needs waits. The level is one
// small static file written by the usage monitor (no Firestore read, no person, no figures in it):
//   {"schema":1,"level":0|1|2,"until":"2026-12-25T15:00:00Z"}
// 0 normal / 1 no live ranking and no background preparation / 2 also: rankings and staff overviews only when asked for.
// Sign-in, practice, answers, Weekly results and 5min Review never depend on it. No file, an old one or an error = 0.
(function (root) {
  const URL_ = "https://dev-core-13982.web.app/mp-usage-level.json", KEY = "mp-usage-level", KEEP = 3 * 3600000, WAIT = 3000;
  function parse(body, now = Date.now()) {
    const until = Date.parse(body?.until);
    if (body?.schema !== 1 || ![0, 1, 2].includes(body.level) || !(until > now) || until - now > 8 * 86400000) return {level: 0, until: 0};
    return {level: body.level, until};
  }
  function create({fetcher = root.fetch?.bind(root), store = root.localStorage, url = URL_, now = () => Date.now(), forced = null} = {}) {
    let state = {level: 0, until: 0, at: 0}, pending = null;
    try { const kept = JSON.parse(store.getItem(KEY)); if (Number.isFinite(kept?.at) && [0, 1, 2].includes(kept.level)) state = kept; } catch { /* first visit */ }
    async function refresh() {
      if (forced !== null || !fetcher || now() - state.at < KEEP) return level();
      pending ??= (async () => {
        const stop = new AbortController(), timer = setTimeout(() => stop.abort(), WAIT);
        try {
          const r = await fetcher(url, {signal: stop.signal, cache: "no-cache", credentials: "omit", referrerPolicy: "no-referrer"});
          if (r.ok) state = {...parse(await r.json(), now()), at: now()};
        } catch { /* the last known level stays until its own end */ }
        finally { clearTimeout(timer); pending = null; }
        try { store.setItem(KEY, JSON.stringify(state)); } catch { /* private mode */ }
        return level();
      })();
      return pending;
    }
    function level() { return forced !== null ? forced : state.until > now() ? state.level : 0; }
    // live: follow a ranking; prepare: background work; overview: figures nobody asked for yet
    const LIMIT = {live: 1, prepare: 1, overview: 2, autoRanking: 2};
    return {refresh, level, allows: work => level() < (LIMIT[work] ?? 3)};
  }
  const host = root.location?.hostname, local = ["127.0.0.1", "localhost"].includes(host);
  const wanted = local ? new URLSearchParams(root.location.search).get("saver") : null;
  const api = {parse, create};
  if (typeof module !== "undefined") module.exports = api;
  else {
    root.MathPracticeSaver = Object.assign(create({forced: local ? Number(wanted) || 0 : null}), api);
    root.MathPracticeSaver.refresh();
  }
})(typeof window !== "undefined" ? window : globalThis);
