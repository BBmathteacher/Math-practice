// Display of questions written in "texlite1" (a small TeX subset inside $...$) without any
// external library.  Questions without mathFormat keep the original plain-text display.
// Supported: \frac{}{} \sqrt{} ^{} _{} \pm \cdot \times \div \le \ge \ne \alpha \beta \omega \left \right,
// \vec{} \overrightarrow{} (数学C ベクトル) and the upright function names \sin \cos \tan.
(function (root) {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const SYMBOLS = { alpha: "α", beta: "β", omega: "ω", theta: "θ", pm: "±", cdot: "·", times: "×", div: "÷", le: "≦", ge: "≧", ne: "≠", quad: " " };
  const FUNCTIONS = new Set(["sin", "cos", "tan"]);
  function group(s, i) {
    if (s[i] !== "{") throw Error("{ が必要です");
    for (let j = i, depth = 0; j < s.length; j++) {
      if (s[j] === "{") depth++;
      else if (s[j] === "}" && !--depth) return [s.slice(i + 1, j), j + 1];
    }
    throw Error("} が足りません");
  }
  function tex(s) {
    let out = "", i = 0;
    while (i < s.length) {
      const ch = s[i];
      if (ch === "\\") {
        const m = /^[A-Za-z]+|^[,! ]/.exec(s.slice(i + 1));
        if (!m) throw Error("命令がありません");
        const name = m[0]; i += 1 + name.length;
        if (name === "frac") { const [n, a] = group(s, i); const [d, b] = group(s, a); i = b; out += '<span class="mp-frac"><span class="mp-num">' + tex(n) + '</span><span class="mp-den">' + tex(d) + "</span></span>"; }
        else if (name === "sqrt") { const [r, a] = group(s, i); i = a; out += '<span class="mp-sqrt">√<span class="mp-rad">' + tex(r) + "</span></span>"; }
        else if (name === "vec" || name === "overrightarrow") { const [v, a] = group(s, i); i = a; out += '<span class="mp-vec">' + tex(v) + "</span>"; }
        else if (FUNCTIONS.has(name)) out += '<span class="mp-fn">' + name + "</span>";
        else if (name === "left" || name === "right" || name === "!") { }
        else if (name === "," || name === " ") out += " ";
        else if (SYMBOLS[name]) out += SYMBOLS[name];
        else throw Error("未対応の命令: " + name);
      } else if (ch === "^" || ch === "_") {
        i++;
        let body;
        if (s[i] === "{") { const [g, a] = group(s, i); body = g; i = a; } else { body = s[i] || ""; i++; }
        out += (ch === "^" ? "<sup>" : "<sub>") + tex(body) + (ch === "^" ? "</sup>" : "</sub>");
      } else if (ch === "{" || ch === "}") i++;
      else if (ch === "-") { out += "−"; i++; }
      else if (/[A-Za-z]/.test(ch)) { out += "<i>" + ch + "</i>"; i++; }
      else { out += esc(ch); i++; }
    }
    return out;
  }
  function render(text, format) {
    const lines = s => esc(s).replace(/\n/g, "<br>");
    if (format !== "texlite1") return lines(text);
    const parts = String(text ?? "").split("$");
    if (parts.length % 2 === 0) return lines(text);
    return parts.map((p, i) => {
      if (i % 2 === 0) return lines(p);
      try { return '<span class="mp-math">' + tex(p) + "</span>"; } catch (e) { return lines("$" + p + "$"); }
    }).join("");
  }
  // Preserve supplied reasoning and only emphasize explicitly labeled parts.
  function explanation(text, format, renderText = render) {
    const label = /^(方針|解法|途中式|計算|ポイント|注意|別解|答え|正解)[：:]\s*(.*)$/;
    return String(text ?? "").split(/\r?\n/).map(line => {
      if (!line.trim()) return '<div class="explanation-break" aria-hidden="true"></div>';
      const match = label.exec(line);
      return match
        ? '<p class="explanation-line"><b>' + match[1] + '：</b>' + renderText(match[2], format) + '</p>'
        : '<p class="explanation-line">' + renderText(line, format) + '</p>';
    }).join("");
  }
  // One-line text for lists and history (no markup).
  function plain(text, format) {
    if (format !== "texlite1") return String(text ?? "");
    let s = String(text ?? "").replace(/\$/g, "");
    for (let n = 0; n < 5; n++) s = s.replace(/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, "($1)/($2)").replace(/\\sqrt\{([^{}]*)\}/g, "√($1)")
      .replace(/\\(?:vec|overrightarrow)\{([^{}]*)\}/g, "$1\u20d7").replace(/([\^_])\{([^{}]*)\}/g, (_, op, x) => op + (/[^A-Za-z0-9]/.test(x) ? "(" + x + ")" : x));
    return s.replace(/\\(alpha|beta|omega|theta|pm|cdot|times|div|le|ge|ne)/g, (_, k) => SYMBOLS[k]).replace(/\\(left|right)/g, "").replace(/\\(sin|cos|tan)\b/g, "$1").replace(/\\[,! ]/g, " ").replace(/[{}]/g, "").replace(/\s+/g, " ").trim();
  }
  const legacy = { render, plain, explanation };
  root.MathPracticeMath = legacy;
  if (typeof module !== "undefined") module.exports = legacy;

  // Node/import checks always use the established renderer. Browsers progressively
  // upgrade *visible* math only. No extra script/style/font downloads on a plain page,
  // and no re-render of a question, answer button, form or student response.
  if (!root.document || !root.IntersectionObserver || !root.MutationObserver ||
      new URLSearchParams(root.location.search).get("mathRenderer") === "legacy") return;
  const doc = root.document;
  const scriptURL = doc.currentScript?.src;
  if (!scriptURL) return; // compatibility with inline/embedded consumers
  const base = new URL(".", scriptURL);
  if (base.origin !== root.location.origin) return;
  const marker = "data-mp-math-pending";
  const selector = "span[" + marker + "]";
  let state = "idle", observer, mutations, engine, loading;
  const tracked = new Set(), near = new Set();
  function untrack(node) {
    near.delete(node);
    if (tracked.delete(node)) observer?.unobserve(node);
  }
  function eachMarker(node, fn) {
    if (node.nodeType !== 1 && node.nodeType !== 11) return;
    if (node.matches?.(selector)) fn(node);
    node.querySelectorAll?.(selector).forEach(fn);
  }
  function upgrade(node) {
    if (!node.isConnected || !node.hasAttribute(marker)) { untrack(node); return; }
    const source = node.getAttribute(marker);
    node.removeAttribute(marker);
    untrack(node);
    try { node.innerHTML = engine.render("$" + source + "$", "texlite1"); }
    catch (_) { /* Retain the escaped legacy content on failure. */ }
  }
  function fail() {
    state = "failed";
    observer?.disconnect();
    mutations?.disconnect();
    for (const node of tracked) node.removeAttribute(marker);
    near.clear(); tracked.clear();
  }
  function asset(path, kind) {
    return new Promise((resolve, reject) => {
      const node = doc.createElement(kind === "css" ? "link" : "script");
      const url = new URL(path, base).href;
      if (kind === "css") { node.rel = "stylesheet"; node.href = url; }
      else { node.async = true; node.src = url; }
      let timeout;
      const settle = (ok) => {
        root.clearTimeout(timeout);
        node.onload = node.onerror = null;
        if (ok) resolve();
        else { node.remove(); reject(new Error("math asset unavailable")); }
      };
      node.onload = () => settle(true);
      node.onerror = () => settle(false);
      timeout = root.setTimeout(() => settle(false), 8000);
      doc.head.append(node);
    });
  }
  function load() {
    if (state !== "idle") return loading;
    state = "loading";
    const vend = "vendor/katex-0.19.1/";
    return loading = Promise.all([
      asset(vend + "katex.min.js", "js"),
      asset(vend + "katex.min.css", "css"),
      asset(vend + "math-display.css", "css"),
      asset("math-katex-renderer.js?v=1", "js")
    ]).then(() => {
      if (root.katex?.version !== "0.19.1") throw Error("math asset version");
      engine = root.MathPracticeKatex.create(root.katex, legacy);
      state = "ready";
      [...near].forEach(upgrade);
    }).catch(fail);
  }
  function track(node) {
    if (!node.isConnected || tracked.has(node)) return;
    if (state === "failed") { node.removeAttribute(marker); return; }
    tracked.add(node);
    observer.observe(node);
  }
  function monitor() {
    if (observer || state === "failed") return;
    observer = new root.IntersectionObserver(entries => {
      for (const entry of entries) {
        const node = entry.target;
        if (!tracked.has(node) || !node.isConnected) { untrack(node); continue; }
        if (!entry.isIntersecting) { near.delete(node); continue; }
        near.add(node);
        if (state === "ready") upgrade(node);
        else load();
      }
    }, { rootMargin: "120px" });
    mutations = new root.MutationObserver(records => {
      // Unobserve detached nodes to avoid retaining discarded question DOM.
      for (const record of records) for (const node of record.removedNodes) eachMarker(node, untrack);
      for (const record of records) for (const node of record.addedNodes) eachMarker(node, track);
    });
    mutations.observe(doc.documentElement, { childList: true, subtree: true });
    doc.querySelectorAll(selector).forEach(track);
  }
  function deferred(text, format) {
    if (state === "failed" || format !== "texlite1") return render(text, format);
    const parts = String(text ?? "").split("$");
    if (parts.length < 3 || parts.length % 2 === 0) return render(text, format);
    monitor();
    return parts.map((part, i) => {
      if (!(i % 2)) return render(part, format);
      const fallback = render("$" + part + "$", format);
      if (!part.trim() || part.length > 4096 || /[\r\n]/.test(part)) return fallback;
      return '<span ' + marker + '="' + esc(part) + '">' + fallback + '</span>';
    }).join("");
  }
  root.MathPracticeMath = {
    render: deferred, plain,
    explanation: (text, format) => explanation(text, format, deferred),
    // 回答欄（answer-sheet.js）用：同じ KaTeX を1度だけ読み込む
    engine: async () => { await load(); if (state !== "ready") throw new Error("math asset unavailable"); return root.katex; }
  };
})(typeof window !== "undefined" ? window : globalThis);
