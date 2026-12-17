// Optional display-only adapter for the existing texlite1 format.
// No dependencies on Firebase or question storage. Inject a pinned KaTeX build
// and the existing MathPracticeMath renderer; do not replace the original data.
(function (root) {
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[c]);
  const commands = new Set("frac sqrt vec overrightarrow alpha beta omega theta pm cdot times div le ge ne quad sin cos tan left right".split(" "));
  const japanese = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+/gu;
  function normalize(source) {
    if (typeof source !== "string" || !source.trim() || source.length > 4096 || /[\r\n$]/.test(source)) {
      throw new Error("Invalid math fragment");
    }
    // Preserve texlite1's limited command set instead of accepting arbitrary TeX.
    for (let i = 0; i < source.length; i++) {
      if (source[i] !== "\\") continue;
      const match = /^[A-Za-z]+|^[,! ]/.exec(source.slice(i + 1));
      if (!match || (!commands.has(match[0]) && ![",", "!", " "].includes(match[0]))) {
        throw new Error("Unsupported texlite1 command");
      }
      i += match[0].length;
    }
    // Existing generated questions occasionally contain Japanese words in math
    // mode (e.g. Aの座標). Keep the words in upright text, rather than ignoring
    // KaTeX's strict-mode warnings or modifying the original question.
    return source.replace(japanese, text => "\\text{" + text + "}");
  }
  function create(katex, legacy, onError = () => {}) {
    if (!katex || typeof katex.renderToString !== "function" ||
        !legacy || typeof legacy.render !== "function") throw new TypeError("Renderer dependency missing");
    const renderFragment = source => katex.renderToString("\\displaystyle " + normalize(source), {
      displayMode: false, output: "htmlAndMathml", strict: "error",
      trust: false, throwOnError: true, maxExpand: 100, maxSize: 10
    });
    const render = (text, format) => {
      if (format !== "texlite1") return legacy.render(text, format);
      const parts = String(text ?? "").split("$");
      if (parts.length % 2 === 0) {
        onError("unbalanced math delimiters");
        return legacy.render(text, format);
      }
      return parts.map((p, i) => {
        if (!(i % 2)) return esc(p).replace(/\n/g, "<br>");
        try { return '<span class="mp-katex-preview">' + renderFragment(p) + "</span>"; }
        catch (_) {
          onError("unsupported math fragment");
          // Fail safely to the established, escaped renderer. Audit must report
          // this separately: a fallback is not a successful KaTeX conversion.
          return legacy.render("$" + p + "$", format);
        }
      }).join("");
    };
    const explanation = (text, format) => {
      const label = /^(方針|解法|途中式|計算|ポイント|注意|別解|答え|正解)[：:]\s*(.*)$/;
      return String(text ?? "").split(/\r?\n/).map(line => {
        if (!line.trim()) return '<div class="explanation-break" aria-hidden="true"></div>';
        const m = label.exec(line);
        return m ? '<p class="explanation-line"><b>' + m[1] + '：</b>' + render(m[2], format) + '</p>'
          : '<p class="explanation-line">' + render(line, format) + '</p>';
      }).join("");
    };
    return { render, explanation, plain: legacy.plain, renderFragment };
  }
  const api = { create, normalize };
  root.MathPracticeKatex = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
