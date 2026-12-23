// Is this phone picture good enough to be read? Decided on the device in about 0.1 s, so that it is taken again at once and
// not after a failed search. Pure functions on grey values; the picture is neither stored nor sent.
(function (root) {
  const MAX = 1400;
  // gray: Uint8 values row by row. Measures light, contrast, sharpness and the usual height of the characters.
  function measure(gray, w, h) {
    const hist = new Uint32Array(256); for (const v of gray) hist[v]++;
    const at = p => { let n = 0; for (let v = 0; v < 256; v++) { n += hist[v]; if (n >= p * gray.length) return v; } return 255; };
    const paper = at(0.8), black = at(0.005), span = paper - black, steps = [];
    for (let y = 1; y < h; y += 2) for (let x = 1, i = y * w + 1; x < w; x++, i++) { const d = Math.abs(gray[i] - gray[i - 1]); if (d > 0.08 * span) steps.push(d); }
    steps.sort((a, b) => a - b);
    const sharp = span > 0 && steps.length > 50 ? steps[Math.floor(steps.length * 0.95)] / span : 0;
    // Lines of print: runs of rows that hold some ink but are not a dark surface.
    const limit = paper - 0.45 * span, runs = []; let run = 0;
    for (let y = 0; y < h; y++) {
      let n = 0; for (let x = Math.floor(w * 0.1), e = Math.floor(w * 0.9); x < e; x++) if (gray[y * w + x] < limit) n++;
      const ink = n > 0.004 * w && n < 0.5 * w; if (ink) run++; else { if (run > 4) runs.push(run); run = 0; }
    }
    if (run > 4) runs.push(run);
    runs.sort((a, b) => a - b);
    return {paper, span, sharp:Math.round(sharp * 100) / 100, line:runs.length ? runs[Math.floor(runs.length / 2)] : 0};
  }
  function advice(m, scale = 1) {
    const out = [];
    if (m.paper < 90) out.push("暗すぎます。明るい場所で撮り直してください。");
    if (m.span >= 30 && m.sharp < 0.12) out.push("ピントが合っていないようです。撮り直してください。");
    else if (m.span < 60 && m.paper >= 90) out.push("文字がうすく写っています。影や反射を避けて撮り直してください。");
    if (m.line && m.line / scale < 16) out.push("文字が小さく写っています。問題に近づいて撮ってください。");
    return out;
  }
  async function check(file) {
    const bitmap = await createImageBitmap(file), scale = Math.min(1, MAX / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale)), h = Math.max(1, Math.round(bitmap.height * scale)), canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const g = canvas.getContext("2d", {willReadFrequently:true}); g.drawImage(bitmap, 0, 0, w, h); bitmap.close?.();
    const d = g.getImageData(0, 0, w, h).data, gray = new Uint8Array(w * h);
    for (let i = 0, k = 0; k < gray.length; i += 4, k++) gray[k] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
    canvas.width = 0;
    return w < 40 || h < 40 ? [] : advice(measure(gray, w, h), scale);
  }
  const digest = async file => [...new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()))].map(b => b.toString(16).padStart(2, "0")).join("");
  const api = {measure, advice, check, digest};
  if (typeof module !== "undefined") module.exports = api; else root.MathPracticePhotoCheck = api;
})(typeof window === "undefined" ? globalThis : window);
