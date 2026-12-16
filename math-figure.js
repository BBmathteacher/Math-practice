// Figures attached to a question: {svg, alt}. The SVG is produced offline by BB QUANTUM's generator from the
// same data as the question text and answer. It is accepted only when it is small and consists of plain
// drawing elements (svg, g, path, text) with numeric / colour attributes, and it is shown through <img>
// with a data: URL, so it can never run script or load anything even if a check were missed.
// Pure functions, also run under Node by the import check, the release builder and tests.
(function (root) {
  const MAX_BYTES = 4096, MAX_ALT = 200;
  const TAGS = new Set(["svg", "g", "path", "text"]);
  const ATTRS = new Set(["xmlns", "viewBox", "width", "height", "d", "x", "y", "fill", "stroke", "stroke-width",
    "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "font-family", "font-size", "font-style",
    "font-weight", "text-anchor", "dominant-baseline"]);
  const SVG_NS = "http://www.w3.org/2000/svg";
  const VALUE = /^[#0-9A-Za-z .,-]*$/;
  const bytes = s => (typeof TextEncoder !== "undefined" ? new TextEncoder().encode(s).length : Buffer.byteLength(s));
  // Returns an error message, or "" when the figure is acceptable.
  function problem(figure) {
    if (!figure || typeof figure !== "object" || Array.isArray(figure)) return "図の形式が違います";
    if (Object.keys(figure).some(k => k !== "svg" && k !== "alt")) return "図に不明な項目があります";
    const { svg, alt } = figure;
    if (typeof alt !== "string" || !alt.trim() || alt.length > MAX_ALT) return "図の説明（alt）が不正です";
    if (typeof svg !== "string" || !svg.startsWith("<svg") || bytes(svg) > MAX_BYTES) return "図のSVGが不正です";
    const stack = [];
    const token = /<(\/?)([A-Za-z]+)((?:\s+[A-Za-z-]+="[^"]*")*)\s*(\/?)>|([^<]+)/gy;
    let match, end = 0, roots = 0;
    while ((match = token.exec(svg))) {
      end = token.lastIndex;
      const [, close, name, attrs, selfClose, text] = match;
      if (text !== undefined) {
        if (!stack.length || /&(?!(amp|lt|gt|quot|#39);)/.test(text)) return "図の文字が不正です";
        continue;
      }
      if (!TAGS.has(name)) return "図に使えない要素: " + name;
      if (close) { if (attrs || selfClose || stack.pop() !== name) return "図の要素が対応していません"; continue; }
      if ((name === "svg") !== (stack.length === 0)) return "図の構造が不正です";
      if (name === "svg") roots++;
      for (const [, key, value] of attrs.matchAll(/([A-Za-z-]+)="([^"]*)"/g)) {
        if (!ATTRS.has(key)) return "図に使えない属性: " + key;
        if (key === "xmlns" ? value !== SVG_NS : !VALUE.test(value)) return "図の属性値が不正です";
      }
      if (!selfClose) stack.push(name);
    }
    if (end !== svg.length || stack.length || roots !== 1) return "図のSVGが不正です";
    if (!/^<svg\b[^>]*\sxmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(svg)) return "図のSVGが不正です";
    return "";
  }
  const valid = figure => problem(figure) === "";
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // HTML for a question's figure ("" when there is none or it fails the check).
  function html(q) {
    const figure = q && q.figure;
    if (!figure || !valid(figure)) return "";
    return '<figure class="mp-figure"><img src="data:image/svg+xml;charset=utf-8,' + encodeURIComponent(figure.svg) +
      '" alt="' + esc(figure.alt) + '" decoding="async"></figure>';
  }
  const api = { problem, valid, html, MAX_BYTES };
  root.MathPracticeFigure = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
