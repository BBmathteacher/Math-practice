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
  function explanation(text, format) {
    const label = /^(方針|解法|途中式|計算|ポイント|注意|別解|答え|正解)[：:]\s*(.*)$/;
    return String(text ?? "").split(/\r?\n/).map(line => {
      if (!line.trim()) return '<div class="explanation-break" aria-hidden="true"></div>';
      const match = label.exec(line);
      return match
        ? '<p class="explanation-line"><b>' + match[1] + '：</b>' + render(match[2], format) + '</p>'
        : '<p class="explanation-line">' + render(line, format) + '</p>';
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
  root.MathPracticeMath = { render, plain, explanation };
  if (typeof module !== "undefined") module.exports = { render, plain, explanation };
})(typeof window !== "undefined" ? window : globalThis);
