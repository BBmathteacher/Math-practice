// Retry for reads on a slow or unstable classroom Wi-Fi. Only transient failures are retried (offline,
// timeout, server busy); a refusal by the Rules (permission-denied) or a missing index is returned at once,
// so access control is never worked around. Each retry waits longer (0.6 s, 1.8 s, ...), with jitter so that
// 40 devices that lost the network together do not come back in the same instant.
(function (root) {
  const TRANSIENT = new Set(["unavailable", "deadline-exceeded", "resource-exhausted", "aborted", "internal", "cancelled"]);

  function transient(error) {
    if (!error) return false;
    if (TRANSIENT.has(error.code)) return true;
    // fetch() and the SDK's offline message when no code is set.
    return error.name === "TypeError" || /offline|network|timed? ?out|failed to fetch/i.test(String(error.message || ""));
  }

  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

  // run: () => Promise. tries: total attempts (default 3). onRetry(attempt, error): progress for the screen.
  async function retry(run, {tries = 3, base = 600, factor = 3, random = Math.random, onRetry = null, sleep = wait} = {}) {
    let last;
    for (let attempt = 1; attempt <= tries; attempt++) {
      try { return await run(attempt); }
      catch (error) {
        last = error;
        if (attempt === tries || !transient(error)) throw error;
        if (onRetry) { try { onRetry(attempt, error); } catch { /* display only */ } }
        await sleep(Math.round(base * factor ** (attempt - 1) * (0.75 + random() * 0.5)));
      }
    }
    throw last;
  }

  // Rejects with code "deadline-exceeded" when the promise takes longer than ms, so the screen never waits
  // forever on a request that the network silently dropped. The request itself is not cancelled.
  function timeout(promise, ms) {
    let timer;
    return Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Object.assign(new Error("timed out"), {code: "deadline-exceeded"})), ms);
    })]).finally(() => clearTimeout(timer));
  }

  const api = {retry, transient, timeout};
  root.MathPracticeNet = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
