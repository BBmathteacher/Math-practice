/* 図の定義（データ）から SVG を作る。draw(定義, 変数の値) -> {svg, read:[{label, value, text}]}。画面には触れない。
   定義 = {kind:"plot", title, x:[左,右], y:[下,上], xl, yl, same(縦横の目盛りを同じにする), params:[{name,label,min,max,step,value,unit}], items:[…], read:[{label,f,digits,unit}]}
   items：fn 関数 y=f(x)／curve 媒介変数 x(t),y(t)／dots 点の列 n／pt 点／seg 線分／arrow 矢印／circle 円／area 長方形。座標はすべて式。 */
(function (root) {
  "use strict";
  const E = root.LensExpr || require("./expr.js"), W = 340, COLORS = ["#1f5fbf", "#c2410c", "#15803d", "#7c3aed", "#64748b"], esc = s => String(s).replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c])), r1 = v => Math.round(v * 10) / 10;
  const step = span => { const p = 10 ** Math.floor(Math.log10(span / 5)), m = span / 5 / p; return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p; };
  const num = v => { const a = Math.abs(v); return a >= 10000 ? (v / 10000).toLocaleString("ja-JP", {maximumFractionDigits: 1}) + "万" : String(Number(v.toPrecision(4))); };
  function draw(d, vars) {
    const L = 46, R = 10, T = 14, B = 34, [x0, x1] = d.x, [y0, y1] = d.y, w = W - L - R, h = d.same ? w * (y1 - y0) / (x1 - x0) : 200, H = r1(h + T + B), X = x => L + (x - x0) / (x1 - x0) * w, Y = y => T + (y1 - y) / (y1 - y0) * h;
    const out = [], legend = [], ev = (f, more) => E.value(String(f), {...vars, ...more}), inside = (x, y) => x >= x0 - 1e-9 && x <= x1 + 1e-9 && y >= y0 - 1e-9 && y <= y1 + 1e-9;
    for (let s = step(x1 - x0), v = Math.ceil(x0 / s - 1e-9) * s; v <= x1 + s / 1e6; v += s) out.push(`<path d="M${r1(X(v))} ${T}V${r1(T + h)}" stroke="${Math.abs(v) < s / 1e6 ? "#64748b" : "#e5e9ef"}"/><text x="${r1(X(v))}" y="${r1(T + h + 13)}" text-anchor="middle">${num(Math.abs(v) < s / 1e6 ? 0 : v)}</text>`);
    for (let s = step(y1 - y0), v = Math.ceil(y0 / s - 1e-9) * s; v <= y1 + s / 1e6; v += s) out.push(`<path d="M${L} ${r1(Y(v))}H${W - R}" stroke="${Math.abs(v) < s / 1e6 ? "#64748b" : "#e5e9ef"}"/><text x="${L - 4}" y="${r1(Y(v) + 3.5)}" text-anchor="end">${num(Math.abs(v) < s / 1e6 ? 0 : v)}</text>`);
    const line = points => { let p = "", on = false; for (const [x, y] of points) { if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(y) > 1e9) { on = false; continue; } p += (on ? "L" : "M") + r1(X(x)) + " " + r1(Math.max(-999, Math.min(1999, Y(y)))); on = true; } return p; };
    for (const it of d.items) {
      const c = COLORS[it.c || 0], st = `fill="none" stroke="${c}" stroke-width="2"${it.dash ? ' stroke-dasharray="5 4"' : ""}`;
      if (it.name) legend.push([c, it.name]);
      if (it.k === "fn") { const [a, b] = it.on ? it.on.map(f => ev(f)) : d.x, n = it.fine || 160; out.push(`<path d="${line(Array.from({length: n + 1}, (_, i) => { const x = a + (b - a) * i / n; return [x, ev(it.f, {x})]; }))}" ${st}/>`); }
      else if (it.k === "curve") { const n = 120, [a, b] = it.t.map(f => ev(f)); out.push(`<path d="${line(Array.from({length: n + 1}, (_, i) => { const t = a + (b - a) * i / n; return [ev(it.x, {t}), ev(it.y, {t})]; }))}" ${st}/>`); }
      else if (it.k === "circle") { const n = 90, cx = ev(it.x), cy = ev(it.y), r = ev(it.r); out.push(`<path d="${line(Array.from({length: n + 1}, (_, i) => [cx + r * Math.cos(2 * Math.PI * i / n), cy + r * Math.sin(2 * Math.PI * i / n)]))}" ${st}/>`); }
      else if (it.k === "dots") { const [a, b] = it.n.map(f => ev(f)); for (let n = a; n <= b; n++) { const x = ev(it.x, {n}), y = ev(it.y, {n}); if (inside(x, y)) out.push(`<circle cx="${r1(X(x))}" cy="${r1(Y(y))}" r="${it.r || 3}" fill="${c}"/>`); } }
      else if (it.k === "area") { const [a, b, x, y] = it.p.map(f => ev(f)), l = Math.max(x0, Math.min(a, x)), r = Math.min(x1, Math.max(a, x)), t = Math.min(y1, Math.max(b, y)), u = Math.max(y0, Math.min(b, y)); if (r > l && t > u) out.push(`<rect x="${r1(X(l))}" y="${r1(Y(t))}" width="${r1(X(r) - X(l))}" height="${r1(Y(u) - Y(t))}" fill="${c}" fill-opacity=".15" stroke="${c}"/>`); }
      else if (it.k === "pt") { const x = ev(it.x), y = ev(it.y); if (inside(x, y)) { const right = X(x) < W - 90; out.push(`<circle cx="${r1(X(x))}" cy="${r1(Y(y))}" r="4.5" fill="${c}"/>` + (it.label ? `<text x="${r1(X(x) + (right ? 8 : -8))}" y="${r1(Math.max(T + 10, Y(y) - 7))}" text-anchor="${right ? "start" : "end"}" fill="${c}" class="lab">${esc(it.label)}</text>` : "")); } }
      else if (it.k === "seg" || it.k === "arrow") {
        const [a, b, x, y] = it.p.map(f => ev(f)), p = [X(a), Y(b), X(x), Y(y)]; out.push(`<path d="M${p.slice(0, 2).map(r1).join(" ")}L${p.slice(2).map(r1).join(" ")}" ${st}/>`);
        if (it.k === "arrow" && Math.hypot(p[2] - p[0], p[3] - p[1]) > 4) { const g = Math.atan2(p[3] - p[1], p[2] - p[0]), q = s => r1(p[2] - 9 * Math.cos(g + s)) + " " + r1(p[3] - 9 * Math.sin(g + s)); out.push(`<path d="M${r1(p[2])} ${r1(p[3])}L${q(.4)}L${q(-.4)}Z" fill="${c}"/>`); }
      } else throw Error("図の部品: " + it.k);
    }
    const read = (d.read || []).map(x => { const value = ev(x.f); return {label: x.label, value, text: (Number.isFinite(value) ? value.toLocaleString("ja-JP", {minimumFractionDigits: x.digits || 0, maximumFractionDigits: x.digits || 0}) : "−") + (x.unit || "")}; });
    const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(d.title)}" font-size="10" fill="#475569"><clipPath id="c-${esc(d.id)}"><rect x="${L}" y="${T}" width="${w}" height="${r1(h)}"/></clipPath>${out.map(s => /<text/.test(s) && !/class="lab"/.test(s) ? s : `<g clip-path="url(#c-${esc(d.id)})">${s}</g>`).join("")}<text x="${W - R}" y="${r1(H - 6)}" text-anchor="end">${esc(d.xl || "")}</text><text x="4" y="9">${esc(d.yl || "")}</text></svg>`;
    return {svg, legend, read};
  }
  function bars(rows, title) {
    const top = Math.max(1, ...rows.map(r => r[1])), H = rows.length * 24 + 6; return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}" font-size="11" fill="#17202c">${rows.map(([n, v], i) => `<text x="86" y="${i * 24 + 17}" text-anchor="end">${esc(n)}</text><rect x="92" y="${i * 24 + 5}" width="${r1(v / top * 190)}" height="17" fill="${COLORS[0]}"/><text x="${r1(96 + v / top * 190)}" y="${i * 24 + 17}">${v.toLocaleString("ja-JP")}</text>`).join("")}</svg>`;
  }
  const api = {draw, bars, start: d => Object.fromEntries((d.params || []).map(p => [p.name, p.value]))};
  root.LensFigure = api; if (typeof module !== "undefined") module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
