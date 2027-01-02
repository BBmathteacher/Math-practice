/* ============================================================================
   Math Practice UI Renewal 2027 — MATHEMATICAL INTELLIGENCE (Edition II)
   File: ui/art.js
   Role: High-craft local SVG visual engine:
         1. 6-Stage 3D-shaded Mathematical Growth Objects (SEED -> CORE ->
            PRISM -> NEXUS -> QUANTUM -> INFINITY) x 4 Branches x 4 Colors
         2. 9 Independent Museum-Grade Learning Content Title Illustrations
            (including distinct visual worlds for Detective, Builder, Lens)
   Constraints: 100% local inline SVG, zero external libraries/images/fonts.
   ============================================================================ */
(function (root) {
  "use strict";

  const NS = "http://www.w3.org/2000/svg";
  let seq = 0;

  const PALETTES = {
    blue: {
      hi: "#e0f2fe", light: "#38bdf8", mid: "#2563eb", deep: "#1e3a8a",
      dark: "#0a1530", rim: "#bae6fd", glow: "#38bdf8", accent: "#818cf8"
    },
    green: {
      hi: "#d1fae5", light: "#34d399", mid: "#059669", deep: "#065f46",
      dark: "#05201a", rim: "#a7f3d0", glow: "#10b981", accent: "#22d3ee"
    },
    purple: {
      hi: "#ede9fe", light: "#c084fc", mid: "#7c3aed", deep: "#4c1d95",
      dark: "#170b33", rim: "#ddd6fe", glow: "#a855f7", accent: "#38bdf8"
    },
    gold: {
      hi: "#fef9c3", light: "#fde047", mid: "#d97706", deep: "#78350f",
      dark: "#261404", rim: "#fef08a", glow: "#f59e0b", accent: "#38bdf8"
    }
  };

  function el(tag, attrs, ...kids) {
    const node = document.createElementNS(NS, tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v !== undefined && v !== null) node.setAttribute(k, String(v));
      }
    }
    for (const kid of kids) {
      if (kid) node.appendChild(kid);
    }
    return node;
  }

  function txt(content, attrs) {
    const t = el("text", attrs);
    t.textContent = content;
    return t;
  }

  /** Architectural outer frame representing the 4 growth branches */
  function branchFrame(branch, p) {
    const g = el("g", { opacity: "0.9" });
    if (branch === "MASTER") {
      // Sovereign astrolabe calibration ring + cardinal diamond vertices
      g.appendChild(el("circle", { cx: 80, cy: 80, r: 68, fill: "none", stroke: p.rim, "stroke-width": 1.1, "stroke-dasharray": "8 4", opacity: "0.7" }));
      g.appendChild(el("circle", { cx: 80, cy: 80, r: 63, fill: "none", stroke: p.light, "stroke-width": 0.7, opacity: "0.45" }));
      for (const [x, y] of [[80, 9], [80, 151], [9, 80], [151, 80]]) {
        g.appendChild(el("polygon", {
          points: `${x},${y - 4.5} ${x + 4.5},${y} ${x},${y + 4.5} ${x - 4.5},${y}`,
          fill: p.hi, stroke: p.mid, "stroke-width": 1
        }));
      }
    } else if (branch === "DETECTIVE") {
      // Optical forensic viewfinder brackets + degree reticle
      g.appendChild(el("path", {
        d: "M18 42 V18 H42 M118 18 H142 V42 M142 118 V142 H118 M42 142 H18 V118",
        fill: "none", stroke: p.light, "stroke-width": 2.1, "stroke-linecap": "round"
      }));
      g.appendChild(el("line", { x1: 80, y1: 10, x2: 80, y2: 24, stroke: p.rim, "stroke-width": 1.3 }));
      g.appendChild(el("line", { x1: 80, y1: 136, x2: 80, y2: 150, stroke: p.rim, "stroke-width": 1.3 }));
      g.appendChild(el("line", { x1: 10, y1: 80, x2: 24, y2: 80, stroke: p.rim, "stroke-width": 1.3 }));
      g.appendChild(el("line", { x1: 136, y1: 80, x2: 150, y2: 80, stroke: p.rim, "stroke-width": 1.3 }));
    } else if (branch === "BUILDER") {
      // Isometric structural blueprint hexagon + locked structural joints
      const pts = [[80, 10], [140, 45], [140, 115], [80, 150], [20, 115], [20, 45]];
      g.appendChild(el("polygon", {
        points: pts.map(v => v.join(",")).join(" "),
        fill: "none", stroke: p.rim, "stroke-width": 1.5, opacity: "0.75"
      }));
      for (const [x, y] of pts) {
        g.appendChild(el("rect", { x: x - 3.2, y: y - 3.2, width: 6.4, height: 6.4, rx: 1.4, fill: p.light, stroke: "#ffffff", "stroke-width": 0.9 }));
      }
    } else if (branch === "EXPLORER") {
      // Celestial tilted orbital vector + compass heading
      g.appendChild(el("ellipse", {
        cx: 80, cy: 80, rx: 67, ry: 27, transform: "rotate(-28 80 80)",
        fill: "none", stroke: p.rim, "stroke-width": 1.4, "stroke-dasharray": "5 3"
      }));
      g.appendChild(el("path", { d: "M133 49 L144 45 L140 57", fill: "none", stroke: p.hi, "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round" }));
      g.appendChild(el("circle", { cx: 24, cy: 110, r: 4, fill: p.light, stroke: "#ffffff", "stroke-width": 1.2 }));
    }
    return g;
  }

  /**
   * 6 Radically Distinct 3D-Shaded Mathematical Growth Objects (160x160 viewport)
   */
  function renderGrowthObject(stageId, branchId, colorId, small) {
    const id = "mi-go-" + (++seq);
    const stage = String(stageId || "SEED").toUpperCase();
    const branch = String(branchId || "").toUpperCase();
    const p = PALETTES[colorId] || PALETTES.blue;

    const svg = el("svg", {
      viewBox: "0 0 160 160",
      class: "mi-orb-svg",
      "aria-hidden": "true",
      focusable: "false"
    });

    svg.appendChild(el("defs", {},
      el("radialGradient", { id: id + "-aura", cx: "50%", cy: "46%", r: "54%" },
        el("stop", { offset: "0%", "stop-color": p.hi, "stop-opacity": "0.52" }),
        el("stop", { offset: "42%", "stop-color": p.glow, "stop-opacity": "0.26" }),
        el("stop", { offset: "100%", "stop-color": p.dark, "stop-opacity": "0" })
      ),
      el("linearGradient", { id: id + "-lit", x1: "0%", y1: "0%", x2: "100%", y2: "100%" },
        el("stop", { offset: "0%", "stop-color": "#ffffff" }),
        el("stop", { offset: "26%", "stop-color": p.hi }),
        el("stop", { offset: "68%", "stop-color": p.light }),
        el("stop", { offset: "100%", "stop-color": p.mid })
      ),
      el("linearGradient", { id: id + "-mid", x1: "0%", y1: "0%", x2: "0%", y2: "100%" },
        el("stop", { offset: "0%", "stop-color": p.light }),
        el("stop", { offset: "100%", "stop-color": p.deep })
      ),
      el("linearGradient", { id: id + "-shd", x1: "100%", y1: "0%", x2: "0%", y2: "100%" },
        el("stop", { offset: "0%", "stop-color": p.mid }),
        el("stop", { offset: "100%", "stop-color": p.dark })
      ),
      el("linearGradient", { id: id + "-spec", x1: "0%", y1: "0%", x2: "100%", y2: "0%" },
        el("stop", { offset: "0%", "stop-color": "#38bdf8" }),
        el("stop", { offset: "50%", "stop-color": "#c084fc" }),
        el("stop", { offset: "100%", "stop-color": "#fde047" })
      )
    ));

    // Volumetric backlight + ground reflection shadow
    svg.appendChild(el("circle", { cx: 80, cy: 76, r: 70, fill: `url(#${id}-aura)` }));
    svg.appendChild(el("ellipse", { cx: 80, cy: 138, rx: small ? 28 : 38, ry: 7, fill: p.glow, opacity: "0.22" }));

    // Fine blueprint coordinates (hero size only)
    if (!small) {
      svg.appendChild(el("line", { x1: 14, y1: 80, x2: 146, y2: 80, stroke: "rgba(255,255,255,0.09)", "stroke-width": 0.9 }));
      svg.appendChild(el("line", { x1: 80, y1: 14, x2: 80, y2: 146, stroke: "rgba(255,255,255,0.09)", "stroke-width": 0.9 }));
    }

    if (branch) svg.appendChild(branchFrame(branch, p));

    // =========================================================================
    // STAGE 1: SEED — Minimal Floating Octahedral Crystal Seed
    // =========================================================================
    if (stage === "SEED") {
      svg.appendChild(el("circle", { cx: 80, cy: 80, r: 44, fill: "none", stroke: p.rim, "stroke-width": 1, "stroke-dasharray": "3 5", opacity: "0.4" }));
      const g = el("g", { class: small ? "" : "mi-orb-float" });
      // 4 sculpted 3D faces of octahedron
      g.appendChild(el("polygon", { points: "80,32 50,80 80,88", fill: `url(#${id}-lit)`, stroke: "#ffffff", "stroke-width": 1.1, "stroke-linejoin": "round" }));
      g.appendChild(el("polygon", { points: "80,32 110,80 80,88", fill: `url(#${id}-mid)`, stroke: p.rim, "stroke-width": 1.1, "stroke-linejoin": "round" }));
      g.appendChild(el("polygon", { points: "50,80 80,88 80,126", fill: `url(#${id}-mid)`, opacity: "0.85", stroke: p.rim, "stroke-width": 1 }));
      g.appendChild(el("polygon", { points: "110,80 80,88 80,126", fill: `url(#${id}-shd)`, stroke: p.light, "stroke-width": 1 }));
      // Inner origin spark
      g.appendChild(el("polygon", { points: "80,62 90,80 80,96 70,80", fill: "#ffffff", opacity: "0.35" }));
      g.appendChild(el("circle", { cx: 80, cy: 80, r: 5, fill: "#ffffff" }));
      svg.appendChild(g);
    }

    // =========================================================================
    // STAGE 2: CORE — Faceted Polyhedral Shell Enclosing Luminous Nucleus
    // =========================================================================
    else if (stage === "CORE") {
      svg.appendChild(el("circle", { cx: 80, cy: 80, r: 53, fill: "none", stroke: p.light, "stroke-width": 1.1, opacity: "0.35" }));
      const g = el("g", { class: small ? "" : "mi-orb-float" });
      // 3D Hexagonal Faceted Crystal Shell (6 distinct shaded planes)
      g.appendChild(el("polygon", { points: "80,24 126,50 80,66 34,50", fill: `url(#${id}-lit)`, stroke: "#ffffff", "stroke-width": 1.2 }));
      g.appendChild(el("polygon", { points: "34,50 80,66 80,104 34,110", fill: `url(#${id}-mid)`, stroke: p.rim, "stroke-width": 1.1 }));
      g.appendChild(el("polygon", { points: "126,50 80,66 80,104 126,110", fill: `url(#${id}-shd)`, stroke: p.light, "stroke-width": 1.1 }));
      g.appendChild(el("polygon", { points: "34,110 80,104 80,136", fill: p.deep, stroke: p.light, "stroke-width": 1 }));
      g.appendChild(el("polygon", { points: "126,110 80,104 80,136", fill: p.dark, stroke: p.mid, "stroke-width": 1 }));
      // Glowing Suspended Inner Core
      g.appendChild(el("polygon", { points: "80,48 103,64 103,94 80,110 57,94 57,64", fill: p.dark, stroke: p.hi, "stroke-width": 1.6, opacity: "0.85" }));
      g.appendChild(el("polygon", { points: "80,55 96,79 80,103 64,79", fill: `url(#${id}-lit)`, stroke: "#ffffff", "stroke-width": 1.4 }));
      g.appendChild(el("circle", { cx: 80, cy: 79, r: 6.5, fill: "#ffffff" }));
      svg.appendChild(g);
    }

    // =========================================================================
    // STAGE 3: PRISM — Sculpted 3D Optical Prism Refracting Spectral Rays
    // =========================================================================
    else if (stage === "PRISM") {
      // Incident coherent beam (left)
      svg.appendChild(el("path", { d: "M10 92 L58 76", stroke: "#ffffff", "stroke-width": 3.4, opacity: "0.25", "stroke-linecap": "round" }));
      svg.appendChild(el("path", { d: "M10 92 L58 76", stroke: "#ffffff", "stroke-width": 1.7, "stroke-linecap": "round" }));
      // Refracted spectral prism fan (right)
      svg.appendChild(el("polygon", { points: "96,65 152,44 152,108 102,88", fill: `url(#${id}-spec)`, opacity: "0.22" }));
      svg.appendChild(el("path", { d: "M96 66 L150 48", stroke: "#38bdf8", "stroke-width": 2.3, "stroke-linecap": "round" }));
      svg.appendChild(el("path", { d: "M99 74 L152 68", stroke: "#a78bfa", "stroke-width": 2.3, "stroke-linecap": "round" }));
      svg.appendChild(el("path", { d: "M101 82 L152 88", stroke: "#34d399", "stroke-width": 2.1, "stroke-linecap": "round" }));
      svg.appendChild(el("path", { d: "M102 89 L148 106", stroke: "#fde047", "stroke-width": 2.2, "stroke-linecap": "round" }));
      // 3D Extruded Triangular Glass Prism
      const g = el("g", { class: small ? "" : "mi-orb-float" });
      g.appendChild(el("polygon", { points: "80,22 30,118 82,118", fill: `url(#${id}-lit)`, opacity: "0.9", stroke: "#ffffff", "stroke-width": 1.6, "stroke-linejoin": "round" }));
      g.appendChild(el("polygon", { points: "80,22 128,118 82,118", fill: `url(#${id}-shd)`, opacity: "0.92", stroke: p.rim, "stroke-width": 1.5, "stroke-linejoin": "round" }));
      // Internal caustic beam & nested glass bevel
      g.appendChild(el("polygon", { points: "58,76 96,66 101,88", fill: "#ffffff", opacity: "0.42" }));
      g.appendChild(el("polygon", { points: "80,46 105,104 55,104", fill: "none", stroke: "#ffffff", "stroke-width": 1.3, opacity: "0.75" }));
      g.appendChild(el("circle", { cx: 80, cy: 78, r: 5.5, fill: "#ffffff" }));
      svg.appendChild(g);
    }

    // =========================================================================
    // STAGE 4: NEXUS — Interlocking Merkaba Polyhedra + Geodesic Node Network
    // =========================================================================
    else if (stage === "NEXUS") {
      const ring = el("g", { class: small ? "" : "mi-orb-spin" });
      ring.appendChild(el("circle", { cx: 80, cy: 80, r: 58, fill: "none", stroke: p.rim, "stroke-width": 1.2, "stroke-dasharray": "6 5", opacity: "0.65" }));
      svg.appendChild(ring);

      const verts = [[80, 22], [130, 51], [130, 109], [80, 138], [30, 109], [30, 51]];
      // Geodesic outer hexagonal truss
      svg.appendChild(el("polygon", { points: verts.map(v => v.join(",")).join(" "), fill: "none", stroke: p.light, "stroke-width": 1.4, opacity: "0.6" }));
      // Upward Tetrahedron (bright lit)
      svg.appendChild(el("polygon", { points: "80,22 130,109 30,109", fill: `url(#${id}-lit)`, opacity: "0.35", stroke: p.hi, "stroke-width": 1.6 }));
      // Downward Tetrahedron (deep shadowed)
      svg.appendChild(el("polygon", { points: "80,138 130,51 30,51", fill: `url(#${id}-shd)`, opacity: "0.62", stroke: p.light, "stroke-width": 1.6 }));
      // Inner Sculpted Hexagonal Core Crystal
      svg.appendChild(el("polygon", { points: "80,48 108,64 80,80 52,64", fill: `url(#${id}-lit)`, stroke: "#ffffff", "stroke-width": 1.4 }));
      svg.appendChild(el("polygon", { points: "52,64 80,80 80,112 52,96", fill: `url(#${id}-mid)`, stroke: p.rim, "stroke-width": 1.2 }));
      svg.appendChild(el("polygon", { points: "108,64 80,80 80,112 108,96", fill: `url(#${id}-shd)`, stroke: p.light, "stroke-width": 1.2 }));
      // 6 Luminous Orbital Nodes
      for (const [x, y] of verts) {
        svg.appendChild(el("circle", { cx: x, cy: y, r: 5.5, fill: p.dark, stroke: p.light, "stroke-width": 1.8 }));
        svg.appendChild(el("circle", { cx: x, cy: y, r: 2.3, fill: "#ffffff" }));
      }
      svg.appendChild(el("circle", { cx: 80, cy: 80, r: 6.5, fill: "#ffffff" }));
    }

    // =========================================================================
    // STAGE 5: QUANTUM — 3-Axis Gyroscopic Orbital Lattice + Diamond Core
    // =========================================================================
    else if (stage === "QUANTUM") {
      // 3 Tilted Precision Orbital Gyro Rings
      const orbits = [
        { rot: 0, stroke: "#ffffff", op: "0.85", dot: [142, 80] },
        { rot: 60, stroke: p.light, op: "0.95", dot: [49, 26] },
        { rot: 120, stroke: p.accent, op: "0.9", dot: [49, 134] }
      ];
      for (const o of orbits) {
        svg.appendChild(el("ellipse", {
          cx: 80, cy: 80, rx: 62, ry: 22, transform: `rotate(${o.rot} 80 80)`,
          fill: "none", stroke: o.stroke, "stroke-width": 2, opacity: o.op
        }));
      }
      // Subtle outer precision tick ring
      const ticks = el("g", { class: small ? "" : "mi-orb-spin" });
      ticks.appendChild(el("circle", { cx: 80, cy: 80, r: 52, fill: "none", stroke: p.rim, "stroke-width": 0.9, "stroke-dasharray": "2 6", opacity: "0.65" }));
      svg.appendChild(ticks);

      // Multi-Faceted Icosahedron Reactor Core
      svg.appendChild(el("polygon", { points: "80,38 112,58 80,78 48,58", fill: `url(#${id}-lit)`, stroke: "#ffffff", "stroke-width": 1.5 }));
      svg.appendChild(el("polygon", { points: "48,58 80,78 80,122 48,102", fill: `url(#${id}-mid)`, stroke: p.rim, "stroke-width": 1.3 }));
      svg.appendChild(el("polygon", { points: "112,58 80,78 80,122 112,102", fill: `url(#${id}-shd)`, stroke: p.light, "stroke-width": 1.3 }));
      svg.appendChild(el("polygon", { points: "80,58 95,80 80,102 65,80", fill: "#ffffff", opacity: "0.35" }));
      svg.appendChild(el("circle", { cx: 80, cy: 80, r: 7, fill: "#ffffff" }));

      // Orbiting Quantum Phase Particles
      for (const o of orbits) {
        svg.appendChild(el("circle", { cx: o.dot[0], cy: o.dot[1], r: 5.2, fill: p.light, opacity: "0.4" }));
        svg.appendChild(el("circle", { cx: o.dot[0], cy: o.dot[1], r: 3.1, fill: "#ffffff" }));
      }
    }

    // =========================================================================
    // STAGE 6: INFINITY — Monumental Lemniscate Crystal & 12-Fold Astrolabe
    // =========================================================================
    else {
      // Rotating 12-fold Royal Astrolabe Graduations
      const dial = el("g", { class: small ? "" : "mi-orb-spin" });
      dial.appendChild(el("circle", { cx: 80, cy: 80, r: 64, fill: "none", stroke: p.hi, "stroke-width": 1.5 }));
      dial.appendChild(el("circle", { cx: 80, cy: 80, r: 56, fill: "none", stroke: p.light, "stroke-width": 1, "stroke-dasharray": "3 4" }));
      for (let k = 0; k < 24; k++) {
        const a = (k * Math.PI) / 12;
        const r1 = k % 2 === 0 ? 55 : 59;
        const r2 = 64;
        dial.appendChild(el("line", {
          x1: (80 + Math.cos(a) * r1).toFixed(1),
          y1: (80 + Math.sin(a) * r1).toFixed(1),
          x2: (80 + Math.cos(a) * r2).toFixed(1),
          y2: (80 + Math.sin(a) * r2).toFixed(1),
          stroke: k % 6 === 0 ? "#fde047" : "#ffffff",
          "stroke-width": k % 6 === 0 ? 2.2 : 1.1
        }));
      }
      svg.appendChild(dial);

      // 8-Point Radiant Crystalline Starburst Backdrop
      svg.appendChild(el("polygon", {
        points: "80,18 93,56 130,42 104,80 130,118 93,104 80,142 67,104 30,118 56,80 30,42 67,56",
        fill: `url(#${id}-lit)`, opacity: "0.28", stroke: p.rim, "stroke-width": 1.3
      }));
      // Inner Sacred Diamond Halo
      svg.appendChild(el("polygon", {
        points: "80,34 126,80 80,126 34,80",
        fill: "none", stroke: "#fde047", "stroke-width": 1.2, opacity: "0.65"
      }));

      // Luminous Sculpted Möbius Lemniscate (Infinity Ribbon)
      const infPath = "M80 80 C64 52, 34 52, 34 80 C34 108, 64 108, 80 80 C96 52, 126 52, 126 80 C126 108, 96 108, 80 80 Z";
      svg.appendChild(el("path", { d: infPath, fill: "none", stroke: p.glow, "stroke-width": 12, opacity: "0.35" }));
      svg.appendChild(el("path", { d: infPath, fill: "none", stroke: `url(#${id}-spec)`, "stroke-width": 5.5, "stroke-linecap": "round" }));
      svg.appendChild(el("path", { d: infPath, fill: "none", stroke: "#ffffff", "stroke-width": 2.4, "stroke-linecap": "round" }));

      // Singular Crown-Core Origin Point
      svg.appendChild(el("circle", { cx: 80, cy: 80, r: 9, fill: p.dark, stroke: "#fde047", "stroke-width": 2 }));
      svg.appendChild(el("circle", { cx: 80, cy: 80, r: 4.5, fill: "#ffffff" }));
    }

    return svg;
  }

  /**
   * 9 Authentic, Museum-Grade Mathematical Title Illustrations
   * Every module has its own distinct atmosphere, color world, and mathematical subject.
   */
  const ART_META = {
    free:      { c1: "#0c1c3e", c2: "#173470", accent: "#38bdf8", glow: "#60a5fa", tag: "CALCULUS & ALGEBRA" },
    weak:      { c1: "#092536", c2: "#0f4259", accent: "#22d3ee", glow: "#34d399", tag: "ERROR CONVERGENCE" },
    daily:     { c1: "#0c1f44", c2: "#1d448f", accent: "#60a5fa", glow: "#38bdf8", tag: "5 MIN FOCUS" },
    weekly:    { c1: "#141845", c2: "#2c2e82", accent: "#facc15", glow: "#818cf8", tag: "WEEKLY ARENA" },
    detective: { c1: "#181036", c2: "#351e6e", accent: "#c084fc", glow: "#e879f9", tag: "FORENSIC PROOF" },
    builder:   { c1: "#092733", c2: "#0e4d64", accent: "#2dd4bf", glow: "#38bdf8", tag: "LOGIC ARCHITECTURE" },
    lens:      { c1: "#072920", c2: "#0e5440", accent: "#34d399", glow: "#fde047", tag: "MATHEMATICAL OPTICS" },
    creator:   { c1: "#111b30", c2: "#23365e", accent: "#fbbf24", glow: "#38bdf8", tag: "ATELIER STUDIO" },
    lab:       { c1: "#121238", c2: "#2a206b", accent: "#38bdf8", glow: "#a78bfa", tag: "EXPERIMENTAL LAB" }
  };

  function renderContentBanner(modeId, compact) {
    const key = ART_META[modeId] ? modeId : "free";
    const t = ART_META[key];
    const id = "mi-art-" + (++seq);

    // Rich widescreen artwork (360x124) — scales crisply to both card banners and home thumbnails
    const svg = el("svg", {
      viewBox: "0 0 360 124",
      preserveAspectRatio: "xMidYMid slice",
      class: compact ? "mi-art-svg is-compact" : "mi-art-svg",
      "aria-hidden": "true",
      focusable: "false"
    });

    svg.appendChild(el("defs", {},
      el("linearGradient", { id: id + "-bg", x1: "0%", y1: "0%", x2: "100%", y2: "100%" },
        el("stop", { offset: "0%", "stop-color": t.c1 }),
        el("stop", { offset: "100%", "stop-color": t.c2 })
      ),
      el("radialGradient", { id: id + "-spot", cx: "76%", cy: "36%", r: "56%" },
        el("stop", { offset: "0%", "stop-color": t.glow, "stop-opacity": "0.34" }),
        el("stop", { offset: "100%", "stop-color": t.c1, "stop-opacity": "0" })
      ),
      el("linearGradient", { id: id + "-area", x1: "0%", y1: "0%", x2: "0%", y2: "100%" },
        el("stop", { offset: "0%", "stop-color": t.accent, "stop-opacity": "0.35" }),
        el("stop", { offset: "100%", "stop-color": t.accent, "stop-opacity": "0.02" })
      )
    ));

    svg.appendChild(el("rect", { width: 360, height: 124, fill: `url(#${id}-bg)` }));
    svg.appendChild(el("rect", { width: 360, height: 124, fill: `url(#${id}-spot)` }));

    // Fine coordinate backdrop
    for (let x = 30; x < 360; x += 30) {
      svg.appendChild(el("line", { x1: x, y1: 0, x2: x, y2: 124, stroke: "#ffffff", "stroke-width": 0.6, opacity: "0.07" }));
    }
    for (let y = 31; y < 124; y += 31) {
      svg.appendChild(el("line", { x1: 0, y1: y, x2: 360, y2: y, stroke: "#ffffff", "stroke-width": 0.6, opacity: "0.07" }));
    }

    if (key === "free") {
      // Coordinate Observatory: Integral area + glowing parabola + tangent vector
      svg.appendChild(el("line", { x1: 24, y1: 96, x2: 336, y2: 96, stroke: "#93c5fd", "stroke-width": 1.2, opacity: "0.45" }));
      svg.appendChild(el("line", { x1: 170, y1: 12, x2: 170, y2: 112, stroke: "#93c5fd", "stroke-width": 1.2, opacity: "0.45" }));
      // Riemann integral slices under curve
      for (let i = 0; i < 6; i++) {
        const x = 182 + i * 16;
        const h = 14 + i * i * 2.1;
        svg.appendChild(el("rect", { x, y: 96 - h, width: 13, height: h, fill: t.accent, opacity: (0.14 + i * 0.05).toFixed(2) }));
      }
      svg.appendChild(el("path", { d: "M42 26 Q170 154 298 18", fill: "none", stroke: t.accent, "stroke-width": 3, "stroke-linecap": "round" }));
      svg.appendChild(el("path", { d: "M42 26 Q170 154 298 18 L298 96 L42 96 Z", fill: `url(#${id}-area)`, opacity: "0.45" }));
      // Tangent vector line & point
      svg.appendChild(el("line", { x1: 162, y1: 108, x2: 318, y2: 34, stroke: "#fde047", "stroke-width": 1.7, "stroke-dasharray": "6 4" }));
      svg.appendChild(el("circle", { cx: 246, cy: 68, r: 5.5, fill: "#ffffff", stroke: t.accent, "stroke-width": 2.4 }));
      svg.appendChild(txt("f(x) = ax² + bx + c", { x: 20, y: 114, fill: "#bae6fd", "font-size": 11, "font-family": "Georgia, serif", "font-style": "italic", opacity: "0.9" }));
    }

    else if (key === "weak") {
      // Precision Error-Convergence Optics: damped error wave passing through focus prism
      svg.appendChild(el("path", { d: "M16 42 Q46 10 76 62 T136 62 T196 62", fill: "none", stroke: "#f87171", "stroke-width": 2, "stroke-dasharray": "4 3", opacity: "0.8" }));
      svg.appendChild(el("path", { d: "M16 82 Q46 114 76 62 T136 62 T196 62", fill: "none", stroke: "#fbbf24", "stroke-width": 1.7, opacity: "0.65" }));
      // Focusing crystal lens
      svg.appendChild(el("polygon", { points: "198,26 218,62 198,98 178,62", fill: t.accent, opacity: "0.25", stroke: "#67e8f9", "stroke-width": 1.6 }));
      // Locked straight convergence beam into concentric bullseye
      svg.appendChild(el("line", { x1: 198, y1: 62, x2: 296, y2: 62, stroke: "#34d399", "stroke-width": 3 }));
      svg.appendChild(el("circle", { cx: 296, cy: 62, r: 36, fill: "none", stroke: "#22d3ee", "stroke-width": 1.2, "stroke-dasharray": "5 4", opacity: "0.55" }));
      svg.appendChild(el("circle", { cx: 296, cy: 62, r: 22, fill: "none", stroke: "#34d399", "stroke-width": 1.8 }));
      svg.appendChild(el("circle", { cx: 296, cy: 62, r: 7, fill: "#ffffff", stroke: "#10b981", "stroke-width": 2.4 }));
      svg.appendChild(txt("lim ε → 0", { x: 20, y: 114, fill: "#a5f3fc", "font-size": 11, "font-family": "Georgia, serif", "font-style": "italic" }));
    }

    else if (key === "daily") {
      // Precision Sapphire Chronometer: 5 radial 1-minute sectors + active beam
      svg.appendChild(el("circle", { cx: 266, cy: 62, r: 46, fill: "rgba(10,21,44,0.5)", stroke: "#60a5fa", "stroke-width": 1.4, opacity: "0.65" }));
      svg.appendChild(el("path", { d: "M266 16 A46 46 0 1 1 224 81", fill: "none", stroke: "#38bdf8", "stroke-width": 5, "stroke-linecap": "round" }));
      svg.appendChild(el("path", { d: "M266 62 L266 28 M266 62 L294 74", stroke: "#ffffff", "stroke-width": 2.6, "stroke-linecap": "round" }));
      svg.appendChild(el("circle", { cx: 266, cy: 62, r: 4.5, fill: "#fde047" }));
      // 5 precision review milestone steps on left
      for (let i = 0; i < 5; i++) {
        const y = 30 + i * 16;
        const w = 52 + i * 18;
        svg.appendChild(el("rect", { x: 24, y, width: w, height: 8, rx: 4, fill: i === 4 ? "#38bdf8" : "#60a5fa", opacity: (0.28 + i * 0.17).toFixed(2) }));
      }
      svg.appendChild(txt("05:00 REVIEW", { x: 24, y: 114, fill: "#bfdbfe", "font-size": 10.5, "font-weight": "700", "letter-spacing": "0.1em" }));
    }

    else if (key === "weekly") {
      // Dramatic Arena: Architectural crystal podium + spotlight beams + polyhedral trophy
      svg.appendChild(el("polygon", { points: "220,0 290,0 324,124 186,124", fill: "#facc15", opacity: "0.1" }));
      // Stepped architectural plinths
      svg.appendChild(el("rect", { x: 192, y: 76, width: 38, height: 48, rx: 4, fill: "#334155", stroke: "#94a3b8", "stroke-width": 1.2 }));
      svg.appendChild(el("rect", { x: 236, y: 54, width: 44, height: 70, rx: 4, fill: "#1d4ed8", stroke: "#facc15", "stroke-width": 1.6 }));
      svg.appendChild(el("rect", { x: 286, y: 86, width: 38, height: 38, rx: 4, fill: "#475569", stroke: "#cbd5e1", "stroke-width": 1.1 }));
      // Floating faceted golden diamond trophy over #1 plinth
      svg.appendChild(el("polygon", { points: "258,14 274,34 258,48 242,34", fill: "#fde047", stroke: "#ffffff", "stroke-width": 1.4 }));
      svg.appendChild(el("polygon", { points: "258,14 274,34 258,36", fill: "#ffffff", opacity: "0.45" }));
      // Ascending score curve
      svg.appendChild(el("polyline", { points: "22,98 70,84 114,88 156,56 202,44", fill: "none", stroke: "#38bdf8", "stroke-width": 2.4 }));
      for (const [x, y] of [[22, 98], [70, 84], [114, 88], [156, 56], [202, 44]]) {
        svg.appendChild(el("circle", { cx: x, cy: y, r: 3.4, fill: "#ffffff", stroke: "#38bdf8", "stroke-width": 1.6 }));
      }
      svg.appendChild(txt("TOP 10 ARENA", { x: 22, y: 114, fill: "#fef08a", "font-size": 10.5, "font-weight": "700", "letter-spacing": "0.1em" }));
    }

    else if (key === "detective") {
      // DISTINCT IDENTITY: Noir Forensic Proof Inspection with Refractive Loupe
      // Manuscript proof card in perspective
      svg.appendChild(el("rect", { x: 22, y: 20, width: 196, height: 84, rx: 8, fill: "rgba(15,10,36,0.72)", stroke: "#7c3aed", "stroke-width": 1.3 }));
      svg.appendChild(txt("(x − 3)² = x² + 6x + 9", { x: 36, y: 50, fill: "#e9d5ff", "font-size": 13, "font-family": "Georgia, serif" }));
      svg.appendChild(txt("∴ x = 3 ± √D", { x: 36, y: 74, fill: "#a78bfa", "font-size": 12, "font-family": "Georgia, serif", opacity: "0.8" }));
      svg.appendChild(el("line", { x1: 36, y1: 90, x2: 146, y2: 90, stroke: "#6d28d9", "stroke-width": 2, "stroke-linecap": "round" }));
      // Highlighted subtle sign flaw under loupe
      svg.appendChild(el("circle", { cx: 127, cy: 46, r: 10, fill: "#f43f5e", opacity: "0.28", stroke: "#fb7185", "stroke-width": 1.4 }));
      // Sculpted Optical Forensic Magnifying Loupe (right-center)
      svg.appendChild(el("circle", { cx: 256, cy: 56, r: 34, fill: "rgba(192,132,252,0.16)", stroke: "#e9d5ff", "stroke-width": 3 }));
      svg.appendChild(el("circle", { cx: 256, cy: 56, r: 27, fill: "none", stroke: "#c084fc", "stroke-width": 1.1, "stroke-dasharray": "4 3" }));
      svg.appendChild(el("path", { d: "M240 56 H272 M256 40 V72", stroke: "#f0abfc", "stroke-width": 1.3 }));
      svg.appendChild(el("path", { d: "M240 42 A20 20 0 0 1 258 34", fill: "none", stroke: "#ffffff", "stroke-width": 2, "stroke-linecap": "round", opacity: "0.7" }));
      svg.appendChild(el("line", { x1: 281, y1: 80, x2: 312, y2: 110, stroke: "#c084fc", "stroke-width": 7, "stroke-linecap": "round" }));
      svg.appendChild(el("line", { x1: 281, y1: 80, x2: 312, y2: 110, stroke: "#ffffff", "stroke-width": 1.5, "stroke-linecap": "round", opacity: "0.6" }));
      svg.appendChild(txt("SIGN CHECK", { x: 24, y: 116, fill: "#e9d5ff", "font-size": 10, "font-weight": "700", "letter-spacing": "0.1em" }));
    }

    else if (key === "builder") {
      // DISTINCT IDENTITY: Isometric Architectural Theorem Blocks & Snap Rails
      // Isometric grid vectors
      svg.appendChild(el("path", { d: "M36 96 L154 44 L318 92", fill: "none", stroke: "#2dd4bf", "stroke-width": 1.2, "stroke-dasharray": "5 4", opacity: "0.55" }));
      // Isometric Cube 1 (Premise)
      const cube = (cx, cy, s, cTop, cLeft, cRight) => {
        const g = el("g");
        g.appendChild(el("polygon", { points: `${cx},${cy - s} ${cx + s * 1.15},${cy - s * 0.4} ${cx},${cy + s * 0.2} ${cx - s * 1.15},${cy - s * 0.4}`, fill: cTop, stroke: "#ffffff", "stroke-width": 1.1 }));
        g.appendChild(el("polygon", { points: `${cx - s * 1.15},${cy - s * 0.4} ${cx},${cy + s * 0.2} ${cx},${cy + s * 1.2} ${cx - s * 1.15},${cy + s * 0.6}`, fill: cLeft, stroke: "#99f6e4", "stroke-width": 1 }));
        g.appendChild(el("polygon", { points: `${cx + s * 1.15},${cy - s * 0.4} ${cx},${cy + s * 0.2} ${cx},${cy + s * 1.2} ${cx + s * 1.15},${cy + s * 0.6}`, fill: cRight, stroke: "#5eead4", "stroke-width": 1 }));
        return g;
      };
      svg.appendChild(cube(112, 76, 22, "#99f6e4", "#14b8a6", "#0f766e"));
      svg.appendChild(cube(188, 62, 24, "#bae6fd", "#0284c7", "#075985"));
      svg.appendChild(cube(268, 76, 22, "#fde68a", "#0d9488", "#115e59"));
      // Floating keystone snapping downward
      svg.appendChild(cube(188, 22, 14, "#ffffff", "#2dd4bf", "#0e7490"));
      svg.appendChild(el("line", { x1: 188, y1: 39, x2: 188, y2: 49, stroke: "#fde047", "stroke-width": 2, "stroke-dasharray": "2 2" }));
      svg.appendChild(txt("A ⇒ B ⇒ Q.E.D.", { x: 20, y: 114, fill: "#99f6e4", "font-size": 11, "font-family": "Georgia, serif", "font-style": "italic" }));
    }

    else if (key === "lens") {
      // DISTINCT IDENTITY: Emerald-Cyan Real-World Optics + Golden Spiral & Catenary Bridge
      // Stylized suspension bridge silhouette (catenary math in the real world)
      svg.appendChild(el("line", { x1: 18, y1: 96, x2: 204, y2: 96, stroke: "#6ee7b7", "stroke-width": 1.6, opacity: "0.7" }));
      svg.appendChild(el("line", { x1: 60, y1: 30, x2: 60, y2: 96, stroke: "#a7f3d0", "stroke-width": 2.4 }));
      svg.appendChild(el("line", { x1: 162, y1: 30, x2: 162, y2: 96, stroke: "#a7f3d0", "stroke-width": 2.4 }));
      svg.appendChild(el("path", { d: "M20 76 Q40 84 60 32 Q111 104 162 32 Q182 84 202 76", fill: "none", stroke: "#fde047", "stroke-width": 2 }));
      // Golden Ratio Rectangle + Fibonacci Spiral inside Optical Aperture (right)
      svg.appendChild(el("rect", { x: 214, y: 20, width: 120, height: 74, rx: 3, fill: "rgba(5,46,35,0.55)", stroke: "#34d399", "stroke-width": 1.5 }));
      svg.appendChild(el("line", { x1: 288, y1: 20, x2: 288, y2: 94, stroke: "#34d399", "stroke-width": 1, opacity: "0.7" }));
      svg.appendChild(el("line", { x1: 288, y1: 64, x2: 334, y2: 64, stroke: "#34d399", "stroke-width": 1, opacity: "0.7" }));
      svg.appendChild(el("path", { d: "M214 94 A74 74 0 0 1 288 20 A46 46 0 0 1 334 66 A28 28 0 0 1 306 94", fill: "none", stroke: "#fde047", "stroke-width": 2.4 }));
      svg.appendChild(txt("φ = (1 + √5) / 2", { x: 20, y: 114, fill: "#a7f3d0", "font-size": 11, "font-family": "Georgia, serif", "font-style": "italic" }));
    }

    else if (key === "creator") {
      // Atelier Drafting Studio: Metallic Compass + Crystalline Set-Square + Blueprint
      svg.appendChild(el("rect", { x: 24, y: 22, width: 152, height: 76, rx: 6, fill: "rgba(15,23,42,0.7)", stroke: "#60a5fa", "stroke-width": 1.3 }));
      svg.appendChild(el("line", { x1: 40, y1: 42, x2: 156, y2: 42, stroke: "#fbbf24", "stroke-width": 2 }));
      svg.appendChild(el("line", { x1: 40, y1: 58, x2: 132, y2: 58, stroke: "#93c5fd", "stroke-width": 1.6 }));
      svg.appendChild(el("line", { x1: 40, y1: 74, x2: 114, y2: 74, stroke: "#60a5fa", "stroke-width": 1.4, opacity: "0.7" }));
      // Swept gold construction circle + drafting compass
      svg.appendChild(el("circle", { cx: 266, cy: 62, r: 42, fill: "none", stroke: "#fbbf24", "stroke-width": 1.5, "stroke-dasharray": "6 4" }));
      svg.appendChild(el("polygon", { points: "266,18 302,94 230,94", fill: "rgba(56,189,248,0.16)", stroke: "#e0f2fe", "stroke-width": 2, "stroke-linejoin": "round" }));
      svg.appendChild(el("circle", { cx: 266, cy: 18, r: 5.5, fill: "#fbbf24", stroke: "#ffffff", "stroke-width": 1.5 }));
      svg.appendChild(txt("DRILL BLUEPRINT", { x: 24, y: 114, fill: "#fde68a", "font-size": 10.5, "font-weight": "700", "letter-spacing": "0.1em" }));
    }

    else {
      // LAB: Lissajous Harmonic Field & Experimental Lattice
      svg.appendChild(el("path", { d: "M18 62 Q76 8 134 62 T250 62 T342 62", fill: "none", stroke: "#38bdf8", "stroke-width": 2.4 }));
      svg.appendChild(el("path", { d: "M18 62 Q76 116 134 62 T250 62 T342 62", fill: "none", stroke: "#c084fc", "stroke-width": 2, opacity: "0.8" }));
      // Luminous Lissajous Knot on right
      svg.appendChild(el("path", {
        d: "M270 22 C310 22, 310 102, 270 102 C230 102, 230 22, 270 22 Z",
        fill: "none", stroke: "#67e8f9", "stroke-width": 1.6, opacity: "0.7"
      }));
      svg.appendChild(el("path", {
        d: "M226 62 C226 30, 314 30, 314 62 C314 94, 226 94, 226 62 Z",
        fill: "none", stroke: "#e879f9", "stroke-width": 1.8, opacity: "0.85"
      }));
      for (const x of [76, 134, 192, 270]) {
        svg.appendChild(el("circle", { cx: x, cy: 62, r: 4, fill: "#ffffff", stroke: "#38bdf8", "stroke-width": 1.6 }));
      }
      svg.appendChild(txt("EXPERIMENTAL LAB", { x: 20, y: 114, fill: "#c4b5fd", "font-size": 10.5, "font-weight": "700", "letter-spacing": "0.1em" }));
    }

    // Crisp editorial kicker in top-left
    if (!compact) {
      svg.appendChild(txt(t.tag, {
        x: 20, y: 20, fill: "#ffffff", "font-size": 9.5,
        "font-weight": "700", "letter-spacing": "0.12em", opacity: "0.72"
      }));
    }

    return svg;
  }

  root.MathUIArt = {
    renderGrowthObject,
    renderContentBanner,
    STAGES: ["SEED", "CORE", "PRISM", "NEXUS", "QUANTUM", "INFINITY"],
    BRANCHES: ["", "MASTER", "DETECTIVE", "BUILDER", "EXPLORER"],
    COLORS: ["blue", "green", "purple", "gold"]
  };
})(typeof window !== "undefined" ? window : globalThis);
