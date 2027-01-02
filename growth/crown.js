/* ============================================================================
   Math Practice UI Renewal 2027 — MATHEMATICAL INTELLIGENCE (Edition II)
   File: ui/crown.js
   Public API preserved: window.MathCrown = { rank, badge, maker }
   Design: Luxury jewelry-grade multi-gradient SVGs distinct in BOTH color
           AND silhouette, razor-sharp at 16px inline and 64px showcase scale.
     - Lv.30  Bronze Crown (3-spire brushed copper-bronze architectural diadem)
     - Lv.50  Silver Crown (5-spire faceted platinum crown + royal sapphire)
     - Lv.70  Gold Crown (5-spire 24K sovereign crown + emerald laurel + cyan gem)
     - Lv.100 Master Certificate (8-point obsidian & gold octagram seal + M crest)
     - Maker  Creator Mark (sapphire-platinum drafting diamond nib, NOT a crown)
   ============================================================================ */
(function (root) {
  "use strict";

  const NS = "http://www.w3.org/2000/svg";
  let gid = 0;

  const RANK = [
    [100, "master", "マスター証（Lv.100）"],
    [70, "gold", "金の王冠（Lv.70以上）"],
    [50, "silver", "銀の王冠（Lv.50以上）"],
    [30, "bronze", "銅の王冠（Lv.30以上）"]
  ];

  function el(tag, attrs, ...kids) {
    const n = document.createElementNS(NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) n.setAttribute(k, String(v));
      }
    }
    for (const k of kids) if (k) n.appendChild(k);
    return n;
  }

  function grad(id, stops, x1 = "0%", y1 = "0%", x2 = "100%", y2 = "100%") {
    return el("linearGradient", { id, x1, y1, x2, y2 },
      ...stops.map(([offset, color]) => el("stop", { offset, "stop-color": color }))
    );
  }

  function draw(kind, label) {
    const u = "mc-" + (++gid);
    const svg = el("svg", {
      viewBox: "0 0 36 36",
      width: "1.4em",
      height: "1.4em",
      role: "img",
      "aria-label": label,
      class: "mg-crown is-" + kind
    });
    const title = el("title");
    title.textContent = label;
    svg.appendChild(title);

    if (kind === "bronze") {
      // Lv.30: 3-spire brushed bronze architectural crown
      svg.appendChild(el("defs", {},
        grad(u + "a", [["0%", "#f3ba83"], ["45%", "#c97a3e"], ["100%", "#7c3f14"]]),
        grad(u + "b", [["0%", "#9b5420"], ["100%", "#5b2c0c"]])
      ));
      svg.appendChild(el("path", { d: "M5 25 L3 11 L12 17 L18 5 L24 17 L33 11 L31 25 Z", fill: `url(#${u}a)`, stroke: "#5c2e0e", "stroke-width": 1.5, "stroke-linejoin": "round" }));
      svg.appendChild(el("path", { d: "M18 5 L24 17 L33 11 L31 25 L18 25 Z", fill: "#6b330c", opacity: "0.3" }));
      svg.appendChild(el("rect", { x: 5, y: 25, width: 26, height: 4.5, rx: 1.8, fill: `url(#${u}b)`, stroke: "#472208", "stroke-width": 1.3 }));
      svg.appendChild(el("circle", { cx: 18, cy: 5, r: 1.7, fill: "#fde2bf" }));
      svg.appendChild(el("polygon", { points: "18,15.5 20.8,19 18,22.5 15.2,19", fill: "#fef3c7", stroke: "#7c3f14", "stroke-width": 0.9 }));
    } else if (kind === "silver") {
      // Lv.50: 5-spire platinum-silver faceted crown + sapphire diamond
      svg.appendChild(el("defs", {},
        grad(u + "a", [["0%", "#ffffff"], ["42%", "#cbd5e1"], ["100%", "#64748b"]]),
        grad(u + "b", [["0%", "#e2e8f0"], ["100%", "#475569"]]),
        grad(u + "g", [["0%", "#60a5fa"], ["100%", "#1e3a8a"]])
      ));
      svg.appendChild(el("path", { d: "M4.5 25 L3 11 L9.5 17 L13.5 7.5 L18 14.5 L22.5 7.5 L26.5 17 L33 11 L31.5 25 Z", fill: `url(#${u}a)`, stroke: "#334155", "stroke-width": 1.45, "stroke-linejoin": "round" }));
      svg.appendChild(el("path", { d: "M18 14.5 L22.5 7.5 L26.5 17 L33 11 L31.5 25 L18 25 Z", fill: "#475569", opacity: "0.26" }));
      svg.appendChild(el("rect", { x: 4.5, y: 25, width: 27, height: 4.8, rx: 1.8, fill: `url(#${u}b)`, stroke: "#334155", "stroke-width": 1.3 }));
      svg.appendChild(el("polygon", { points: "18,15.5 21.5,19.8 18,24 14.5,19.8", fill: `url(#${u}g)`, stroke: "#0f172a", "stroke-width": 0.95 }));
      svg.appendChild(el("circle", { cx: 13.5, cy: 7.5, r: 1.5, fill: "#ffffff" }));
      svg.appendChild(el("circle", { cx: 22.5, cy: 7.5, r: 1.5, fill: "#ffffff" }));
    } else if (kind === "gold") {
      // Lv.70: 5-spire 24K sovereign gold crown + emerald laurel + cyan prism gem
      svg.appendChild(el("defs", {},
        grad(u + "a", [["0%", "#fef9c3"], ["35%", "#facc15"], ["75%", "#ca8a04"], ["100%", "#854d0e"]]),
        grad(u + "b", [["0%", "#fde047"], ["100%", "#92400e"]]),
        grad(u + "g", [["0%", "#67e8f9"], ["100%", "#0369a1"]])
      ));
      svg.appendChild(el("path", { d: "M5 23.5 L3.5 9.5 L10 15.5 L14 6.5 L18 13 L22 6.5 L26 15.5 L32.5 9.5 L31 23.5 Z", fill: `url(#${u}a)`, stroke: "#713f12", "stroke-width": 1.45, "stroke-linejoin": "round" }));
      svg.appendChild(el("path", { d: "M18 13 L22 6.5 L26 15.5 L32.5 9.5 L31 23.5 L18 23.5 Z", fill: "#92400e", opacity: "0.26" }));
      svg.appendChild(el("rect", { x: 5, y: 23.5, width: 26, height: 4, rx: 1.4, fill: `url(#${u}b)`, stroke: "#713f12", "stroke-width": 1.2 }));
      svg.appendChild(el("polygon", { points: "18,14.5 21.4,18.5 18,22.5 14.6,18.5", fill: `url(#${u}g)`, stroke: "#ffffff", "stroke-width": 0.9 }));
      // Sculpted Emerald Laurel Arc
      svg.appendChild(el("path", { d: "M3.5 29 Q18 35.5 32.5 29", fill: "none", stroke: "#059669", "stroke-width": 2.1, "stroke-linecap": "round" }));
      svg.appendChild(el("path", { d: "M8 30.8 L5 33.6 M13 32 L11.2 34.8 M28 30.8 L31 33.6 M23 32 L24.8 34.8", fill: "none", stroke: "#10b981", "stroke-width": 1.5, "stroke-linecap": "round" }));
    } else if (kind === "master") {
      // Lv.100: Imperial 8-point Obsidian-Navy & Gold Filigree Master Certificate Seal
      svg.appendChild(el("defs", {},
        grad(u + "g", [["0%", "#fef08a"], ["45%", "#eab308"], ["100%", "#a16207"]]),
        grad(u + "n", [["0%", "#1e3a8a"], ["55%", "#0d1b36"], ["100%", "#060d1f"]])
      ));
      svg.appendChild(el("polygon", {
        points: "18,1.5 22.5,7.6 29.8,6.2 28.4,13.5 34.5,18 28.4,22.5 29.8,29.8 22.5,28.4 18,34.5 13.5,28.4 6.2,29.8 7.6,22.5 1.5,18 7.6,13.5 6.2,6.2 13.5,7.6",
        fill: `url(#${u}g)`, stroke: "#78350f", "stroke-width": 1.2, "stroke-linejoin": "round"
      }));
      svg.appendChild(el("circle", { cx: 18, cy: 18, r: 11.4, fill: `url(#${u}n)`, stroke: "#fef08a", "stroke-width": 1.4 }));
      svg.appendChild(el("circle", { cx: 18, cy: 18, r: 9.2, fill: "none", stroke: "#38bdf8", "stroke-width": 0.7, "stroke-dasharray": "2 2", opacity: "0.7" }));
      svg.appendChild(el("path", { d: "M12 22.8 V13.2 L18 18.6 L24 13.2 V22.8", fill: "none", stroke: "#ffffff", "stroke-width": 2.3, "stroke-linecap": "round", "stroke-linejoin": "round" }));
      svg.appendChild(el("polygon", { points: "18,5 19.6,7.4 18,9.4 16.4,7.4", fill: "#38bdf8" }));
    } else {
      // Maker Mark: Distinct Sapphire-Platinum Geometric Drafting Nib (NOT a crown)
      svg.appendChild(el("defs", {},
        grad(u + "m", [["0%", "#e0f2fe"], ["100%", "#93c5fd"]]),
        grad(u + "n", [["0%", "#2563eb"], ["100%", "#0d1b36"]])
      ));
      svg.appendChild(el("polygon", { points: "18,2 34,18 18,34 2,18", fill: `url(#${u}m)`, stroke: "#1d4ed8", "stroke-width": 1.6, "stroke-linejoin": "round" }));
      svg.appendChild(el("path", { d: "M18 7.5 L25 20.5 L18 27.5 L11 20.5 Z", fill: `url(#${u}n)`, stroke: "#0d1b36", "stroke-width": 1 }));
      svg.appendChild(el("line", { x1: 18, y1: 7.5, x2: 18, y2: 19, stroke: "#ffffff", "stroke-width": 1.4 }));
      svg.appendChild(el("circle", { cx: 18, cy: 19.5, r: 2, fill: "#38bdf8" }));
    }

    return svg;
  }

  root.MathCrown = {
    rank: lv => RANK.find(r => lv >= r[0])?.[1] || "",
    badge: lv => {
      const r = RANK.find(x => lv >= x[0]);
      return r ? draw(r[1], r[2]) : null;
    },
    maker: () => draw("maker", "教材の制作者")
  };
})(typeof window !== "undefined" ? window : globalThis);
