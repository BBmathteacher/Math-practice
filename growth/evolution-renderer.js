/* ============================================================================
   Math Practice — MATHEMATICAL INTELLIGENCE
   Evolution Design Project 2027
   File: ui/evolution-renderer.js
   Role: Ultra-lightweight analytical 3D & 4D polyhedron/polytope engine
         (Canvas 2D + Pure SVG exporter) with:
           - 7 distinct stages (SEED, CORE, PRISM_I, PRISM_II, NEXUS,
             QUANTUM [Q1/Q2/Q3], INFINITY [I1/I2/I3])
           - True Dual-Color separation (Main body/shell × Sub core/ridges/orbits)
           - 6 physical material shaders (CRYSTAL, METALLIC, AURORA, HOLOGRAM,
             COSMIC, INFINITY)
           - Size-aware LOD (crisp simplified 32px/48px → ultra 340px)
           - Automatic IntersectionObserver + visibility pause (mobile battery safe)
           - Deconstruction / Reconstruction morph hooks for Evolution Cinematics
   ============================================================================ */
(function (root) {
  "use strict";

  const PHI = (1 + Math.sqrt(5)) / 2;
  const TAU = Math.PI * 2;

  /* ---------- Color Utility Math ---------- */
  function hexToRgb(hex) {
    const h = String(hex || "#3b82f6").replace("#", "");
    const n = parseInt(h.length === 3 ? h.split("").map(c => c + c).join("") : h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function mixRgb(a, b, t) {
    const k = Math.max(0, Math.min(1, t));
    return [
      Math.round(a[0] + (b[0] - a[0]) * k),
      Math.round(a[1] + (b[1] - a[1]) * k),
      Math.round(a[2] + (b[2] - a[2]) * k)
    ];
  }

  function rgba(rgb, alpha) {
    return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
  }

  function sampleSpectrum(hexList, t) {
    if (!hexList || !hexList.length) return [180, 220, 255];
    const u = ((t % 1) + 1) % 1;
    const scaled = u * hexList.length;
    const i = Math.floor(scaled) % hexList.length;
    const j = (i + 1) % hexList.length;
    return mixRgb(hexToRgb(hexList[i]), hexToRgb(hexList[j]), scaled - Math.floor(scaled));
  }

  /* ---------- Vector & 3D/4D Rotation Math ---------- */
  function norm3(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  }

  function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function add3(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function scale3(v, s) { return [v[0] * s, v[1] * s, v[2] * s]; }
  function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross3(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0]
    ];
  }

  function rot3(v, rx, ry, rz) {
    let x = v[0], y = v[1], z = v[2];
    if (ry) {
      const c = Math.cos(ry), s = Math.sin(ry);
      const nx = x * c + z * s;
      const nz = -x * s + z * c;
      x = nx; z = nz;
    }
    if (rx) {
      const c = Math.cos(rx), s = Math.sin(rx);
      const ny = y * c - z * s;
      const nz = y * s + z * c;
      y = ny; z = nz;
    }
    if (rz) {
      const c = Math.cos(rz), s = Math.sin(rz);
      const nx = x * c - y * s;
      const ny = x * s + y * c;
      x = nx; y = ny;
    }
    return [x, y, z];
  }

  function rot4(v, axw, ayz, axz, ayw) {
    let [x, y, z, w] = v;
    if (axw) {
      const c = Math.cos(axw), s = Math.sin(axw);
      [x, w] = [x * c - w * s, x * s + w * c];
    }
    if (ayz) {
      const c = Math.cos(ayz), s = Math.sin(ayz);
      [y, z] = [y * c - z * s, y * s + z * c];
    }
    if (axz) {
      const c = Math.cos(axz), s = Math.sin(axz);
      [x, z] = [x * c - z * s, x * s + z * c];
    }
    if (ayw) {
      const c = Math.cos(ayw), s = Math.sin(ayw);
      [y, w] = [y * c - w * s, y * s + w * c];
    }
    return [x, y, z, w];
  }

  function proj4to3(v4, d4 = 2.65) {
    const denom = Math.max(0.75, d4 - v4[3]);
    const k = (d4 - 0.9) / denom;
    return [v4[0] * k, v4[1] * k, v4[2] * k, v4[3]];
  }

  /* ---------- Exact Platonic, Archimedean & 4D Polytope Generators ---------- */

  function ensureOutwardWinding(verts, faces) {
    return faces.map(f => {
      const v0 = verts[f[0]], v1 = verts[f[1]], v2 = verts[f[2]];
      const n = cross3(sub3(v1, v0), sub3(v2, v0));
      const c = f.reduce((acc, idx) => add3(acc, verts[idx]), [0, 0, 0]);
      return dot3(n, c) < 0 ? f.slice().reverse() : f;
    });
  }

  function extractEdges(faces) {
    const set = new Set();
    const edges = [];
    for (const f of faces) {
      for (let i = 0; i < f.length; i++) {
        const a = f[i], b = f[(i + 1) % f.length];
        const key = a < b ? `${a}_${b}` : `${b}_${a}`;
        if (!set.has(key)) {
          set.add(key);
          edges.push([a, b]);
        }
      }
    }
    return edges;
  }

  function buildMesh(verts, faces) {
    const normed = verts.map(norm3);
    const oriented = ensureOutwardWinding(normed, faces);
    return { verts: normed, faces: oriented, edges: extractEdges(oriented) };
  }

  // 1. Tetrahedron {3,3}
  const MESH_TETRA = (() => {
    const v = [
      [0, -1.08, 0],
      [0.94, 0.56, 0.36],
      [-0.86, 0.56, 0.52],
      [-0.08, 0.56, -0.94]
    ];
    return buildMesh(v, [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]]);
  })();

  // 2. Cube {4,3}
  const MESH_CUBE = (() => {
    const v = [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) v.push([x, y, z]);
    const f = [
      [0, 1, 3, 2], [4, 6, 7, 5],
      [0, 4, 5, 1], [2, 3, 7, 6],
      [0, 2, 6, 4], [1, 5, 7, 3]
    ];
    return buildMesh(v, f);
  })();

  // 3. Octahedron {3,4} (slightly elongated bipyramid for crisp PRISM elegance)
  const MESH_OCTA = (() => {
    const v = [
      [0, -1.16, 0], [0, 1.16, 0],
      [1, 0, 0], [0, 0, 1], [-1, 0, 0], [0, 0, -1]
    ];
    const f = [
      [0, 2, 3], [0, 3, 4], [0, 4, 5], [0, 5, 2],
      [1, 3, 2], [1, 4, 3], [1, 5, 4], [1, 2, 5]
    ];
    return buildMesh(v, f);
  })();

  // 4. Cuboctahedron (12 vertices, 14 faces: 8 tri + 6 sq) — PRISM II outer shell
  const MESH_CUBOCTA = (() => {
    const v = [
      [1, 1, 0], [1, -1, 0], [-1, 1, 0], [-1, -1, 0],
      [1, 0, 1], [1, 0, -1], [-1, 0, 1], [-1, 0, -1],
      [0, 1, 1], [0, 1, -1], [0, -1, 1], [0, -1, -1]
    ];
    const f = [
      // 6 square faces
      [0, 4, 1, 5], [2, 7, 3, 6],
      [0, 8, 2, 9], [1, 11, 3, 10],
      [4, 8, 6, 10], [5, 11, 7, 9],
      // 8 triangular faces
      [0, 5, 9], [0, 8, 4], [1, 4, 10], [1, 11, 5],
      [2, 6, 8], [2, 9, 7], [3, 7, 11], [3, 10, 6]
    ];
    return buildMesh(v, f);
  })();

  // 5. Stella Octangula (Compound of two dual tetrahedra — PRISM II inner fused crystal!)
  const MESH_STELLA = (() => {
    const v = [
      [1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1],
      [-1, -1, -1], [-1, 1, 1], [1, -1, 1], [1, 1, -1]
    ];
    const f = [
      [0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2],
      [4, 5, 6], [4, 6, 7], [4, 7, 5], [5, 7, 6]
    ];
    return buildMesh(v, f);
  })();

  // 6. Rhombic Dodecahedron (14 vertices, 12 diamond faces — NEXUS architectural outer shell)
  const MESH_RHOMBIC_DODECA = (() => {
    const v = [
      // 8 cube vertices (0..7)
      [1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1],
      [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1],
      // 6 octahedron apexes (8..13)
      [2, 0, 0], [-2, 0, 0], [0, 2, 0], [0, -2, 0], [0, 0, 2], [0, 0, -2]
    ];
    const f = [
      [8, 0, 12, 2], [8, 2, 11, 3], [8, 3, 13, 1], [8, 1, 10, 0],
      [9, 4, 10, 5], [9, 5, 13, 7], [9, 7, 11, 6], [9, 6, 12, 4],
      [10, 0, 12, 4], [10, 1, 13, 5], [11, 2, 12, 6], [11, 3, 13, 7]
    ];
    return buildMesh(v, f);
  })();

  // 7. Icosahedron {3,5} (12 vertices, 20 equilateral faces — QUANTUM Q1 outer shell)
  const MESH_ICOSA = (() => {
    const v = [
      [-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0],
      [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI],
      [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]
    ];
    const f = [
      [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
      [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
      [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]
    ];
    return buildMesh(v, f);
  })();

  // 8. Dodecahedron {5,3} (Dual of Icosahedron: 20 vertices, 12 pentagonal faces — QUANTUM Q1 core)
  const MESH_DODECA = (() => {
    const verts = MESH_ICOSA.faces.map(f => {
      const c = f.reduce((a, i) => add3(a, MESH_ICOSA.verts[i]), [0, 0, 0]);
      return norm3(c);
    });
    const faces = [];
    for (let vi = 0; vi < MESH_ICOSA.verts.length; vi++) {
      const incident = [];
      MESH_ICOSA.faces.forEach((f, fi) => { if (f.includes(vi)) incident.push(fi); });
      const axis = MESH_ICOSA.verts[vi];
      const ref = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const u = norm3(cross3(axis, ref));
      const w = norm3(cross3(axis, u));
      incident.sort((a, b) => {
        const aa = Math.atan2(dot3(verts[a], w), dot3(verts[a], u));
        const bb = Math.atan2(dot3(verts[b], w), dot3(verts[b], u));
        return aa - bb;
      });
      faces.push(incident);
    }
    return buildMesh(verts, faces);
  })();

  // 9. Truncated Octahedron (24 vertices, 14 faces: 6 squares + 8 hexagons — QUANTUM Q3 core)
  const MESH_TRUNC_OCTA = (() => {
    const raw = [];
    const perms = [
      [0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]
    ];
    const seen = new Set();
    for (const p of perms) {
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
        const pt = [p[0] * sx, p[1] * sy, p[2] * sz];
        const k = pt.join(",");
        if (!seen.has(k)) { seen.add(k); raw.push(pt); }
      }
    }
    const faces = [];
    // 6 squares: one coord = ±2
    for (let axis = 0; axis < 3; axis++) {
      for (const sgn of [-2, 2]) {
        const idxs = [];
        raw.forEach((pt, i) => { if (pt[axis] === sgn) idxs.push(i); });
        const normal = [0, 0, 0]; normal[axis] = sgn > 0 ? 1 : -1;
        const ref = axis === 0 ? [0, 1, 0] : [1, 0, 0];
        const u = norm3(cross3(normal, ref));
        const w = norm3(cross3(normal, u));
        idxs.sort((a, b) => Math.atan2(dot3(raw[a], w), dot3(raw[a], u)) - Math.atan2(dot3(raw[b], w), dot3(raw[b], u)));
        faces.push(idxs);
      }
    }
    // 8 hexagons: sx*x + sy*y + sz*z = 3
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const idxs = [];
      raw.forEach((pt, i) => { if (pt[0] * sx + pt[1] * sy + pt[2] * sz === 3) idxs.push(i); });
      const normal = norm3([sx, sy, sz]);
      const u = norm3(cross3(normal, [0, 1, 0]));
      const w = norm3(cross3(normal, u));
      idxs.sort((a, b) => Math.atan2(dot3(raw[a], w), dot3(raw[a], u)) - Math.atan2(dot3(raw[b], w), dot3(raw[b], u)));
      faces.push(idxs);
    }
    return buildMesh(raw, faces);
  })();

  // 10. 4D Tesseract {4,3,3} (16 vertices, 32 edges, 24 square faces — QUANTUM Q2)
  const POLYTOPE_TESSERACT = (() => {
    const verts4 = [];
    for (let i = 0; i < 16; i++) {
      verts4.push([
        (i & 1) ? 0.84 : -0.84,
        (i & 2) ? 0.84 : -0.84,
        (i & 4) ? 0.84 : -0.84,
        (i & 8) ? 0.84 : -0.84
      ]);
    }
    const edges = [];
    for (let i = 0; i < 16; i++) {
      for (let b = 0; b < 4; b++) {
        const j = i ^ (1 << b);
        if (i < j) edges.push([i, j, b === 3]); // isHyperStrut when differing in w
      }
    }
    // 12 primary square faces (6 inner cube + 6 outer cube) + 6 bridge faces
    const cubeFaces = [
      [0, 1, 3, 2], [4, 6, 7, 5],
      [0, 4, 5, 1], [2, 3, 7, 6],
      [0, 2, 6, 4], [1, 5, 7, 3]
    ];
    const faces = [
      ...cubeFaces.map(f => ({ idxs: f, layer: "inner" })),
      ...cubeFaces.map(f => ({ idxs: f.map(x => x + 8), layer: "outer" }))
    ];
    return { verts4, edges, faces };
  })();

  // 11. 4D 24-Cell {3,4,3} (24 vertices, 96 edges, self-dual — INFINITY I1)
  const POLYTOPE_24CELL = (() => {
    const verts4 = [];
    for (let a = 0; a < 4; a++) {
      for (let b = a + 1; b < 4; b++) {
        for (const sa of [-1, 1]) {
          for (const sb of [-1, 1]) {
            const p = [0, 0, 0, 0];
            p[a] = sa * 0.86;
            p[b] = sb * 0.86;
            verts4.push(p);
          }
        }
      }
    }
    const edges = [];
    const targetDistSq = 2 * 0.86 * 0.86;
    for (let i = 0; i < verts4.length; i++) {
      for (let j = i + 1; j < verts4.length; j++) {
        let d2 = 0;
        for (let k = 0; k < 4; k++) d2 += (verts4[i][k] - verts4[j][k]) ** 2;
        if (Math.abs(d2 - targetDistSq) < 0.05) edges.push([i, j]);
      }
    }
    // Build a curated set of 24 triangular crystal facets from mutually adjacent triplets
    const adj = Array.from({ length: 24 }, () => new Set());
    for (const [i, j] of edges) { adj[i].add(j); adj[j].add(i); }
    const faces = [];
    for (let i = 0; i < 24; i++) {
      for (const j of adj[i]) {
        if (j <= i) continue;
        for (const k of adj[j]) {
          if (k <= j || !adj[i].has(k)) continue;
          // Select balanced subset (every 3rd face = 32 crisp facets covering whole 4D hull)
          if ((i + j + k) % 3 === 0) faces.push([i, j, k]);
        }
      }
    }
    // Inner 16-cell (8 vertices along ±x, ±y, ±z, ±w)
    const core16 = [
      [1, 0, 0, 0], [-1, 0, 0, 0], [0, 1, 0, 0], [0, -1, 0, 0],
      [0, 0, 1, 0], [0, 0, -1, 0], [0, 0, 0, 1], [0, 0, 0, -1]
    ].map(v => v.map(x => x * 0.62));
    const core16Edges = [];
    for (let i = 0; i < 8; i++) {
      for (let j = i + 1; j < 8; j++) {
        if (Math.floor(i / 2) !== Math.floor(j / 2)) core16Edges.push([i, j]);
      }
    }
    return { verts4, edges, faces, core16, core16Edges };
  })();

  /* Deterministic Starfield Points inside [-0.85, 0.85]^3 for COSMIC & INFINITY materials */
  const COSMIC_STARS = (() => {
    const out = [];
    let s = 1337;
    const rand = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
    for (let i = 0; i < 42; i++) {
      const th = rand() * TAU;
      const ph = Math.acos(2 * rand() - 1);
      const r = 0.22 + rand() * 0.66;
      out.push([
        r * Math.sin(ph) * Math.cos(th),
        r * Math.sin(ph) * Math.sin(th),
        r * Math.cos(ph),
        0.5 + rand() * 1.15
      ]);
    }
    return out;
  })();

  /* ---------- Shading Engine (Material × Dual-Color) ---------- */
  const LIGHT_PRIMARY = norm3([-0.52, -0.68, 0.72]);
  const LIGHT_RIM = norm3([0.65, 0.42, 0.62]);
  const VIEW_DIR = [0, 0, 1];

  function shadeFacet(normal, depthZ, opts) {
    const {
      mainColor, subColor, dualEnabled, materialId,
      isCore, glow, time, faceIndex
    } = opts;
    const colObj = isCore && dualEnabled ? subColor : mainColor;
    const pal = colObj.palette;
    const subPal = (dualEnabled ? subColor : mainColor).palette;
    const opt = colObj.optical || {};

    const cLight = hexToRgb(pal.light);
    const cMid = hexToRgb(pal.mid);
    const cDeep = hexToRgb(pal.deep);
    const cShadow = hexToRgb(pal.shadow);
    const cSpec = hexToRgb(pal.spec || "#ffffff");
    const cSub = hexToRgb(subPal.edge || subPal.light);

    const n = normal[2] < 0 ? scale3(normal, -1) : normal;
    const diff = Math.max(0, dot3(n, LIGHT_PRIMARY));
    const rim = Math.max(0, dot3(n, LIGHT_RIM));
    const fresnel = Math.pow(1 - Math.max(0, dot3(n, VIEW_DIR)), 2.2);

    // Halfway vector Blinn-Phong specular
    const halfV = norm3(add3(LIGHT_PRIMARY, VIEW_DIR));
    const specPow = materialId === "METALLIC" ? 24 : materialId === "CRYSTAL" ? 18 : 14;
    const spec = Math.pow(Math.max(0, dot3(n, halfV)), specPow) * (opt.sheen || 0.7);

    // Base tone ramp
    let base = diff > 0.55
      ? mixRgb(cMid, cLight, (diff - 0.55) / 0.45)
      : mixRgb(cShadow, cMid, diff / 0.55);

    let alpha = isCore ? 0.88 : 0.74;
    let strokeRgb = mixRgb(hexToRgb(pal.edge), cSub, dualEnabled ? (isCore ? 0.85 : 0.62) : 0.25);
    let strokeAlpha = 0.78;

    // Advanced color optical properties (distinct from Standard colors!)
    if (opt.iridescent && colObj.spectrum) {
      const irid = sampleSpectrum(colObj.spectrum, fresnel * 0.85 + diff * 0.35 + time * 0.08 + faceIndex * 0.07);
      base = mixRgb(base, irid, 0.36 + fresnel * 0.34);
    }
    if (opt.metallicBias) {
      const band = Math.pow(Math.abs(Math.sin((diff * 2.4 + rim * 1.1) * Math.PI)), 2.2);
      base = mixRgb(base, cLight, band * opt.metallicBias * 0.55);
    }
    if (opt.glassDark || opt.diamondCut) {
      base = mixRgb(cShadow, base, 0.55);
      base = mixRgb(base, cSpec, Math.pow(spec, 0.85) * 0.92);
    }
    if (opt.pearlLuster) {
      const pearlTint = sampleSpectrum(colObj.spectrum || ["#ffffff", "#e0f2fe", "#fae8ff"], fresnel + time * 0.05);
      base = mixRgb(base, pearlTint, 0.38);
    }

    // Material-specific shader overrides
    if (materialId === "CRYSTAL") {
      alpha = isCore ? 0.90 : (0.52 + fresnel * 0.32);
      base = mixRgb(base, cSpec, spec * 0.78);
      base = mixRgb(base, cSub, fresnel * (dualEnabled ? 0.35 : 0.16));
      strokeAlpha = 0.85;
    } else if (materialId === "METALLIC") {
      alpha = isCore ? 0.96 : 0.93;
      const metalBand = Math.sin((diff * 3.1 - rim * 1.2) * Math.PI) * 0.5 + 0.5;
      base = mixRgb(cDeep, cLight, Math.pow(metalBand, 1.35) * 0.88);
      base = mixRgb(base, cSpec, Math.min(1, spec * 1.15 + fresnel * 0.28));
      strokeRgb = mixRgb(cSpec, cSub, dualEnabled ? 0.72 : 0.25);
      strokeAlpha = 0.90;
    } else if (materialId === "AURORA") {
      const specArr = colObj.spectrum || ["#34d399", "#38bdf8", "#818cf8", "#f472b6", "#5eead4"];
      const shift = sampleSpectrum(specArr, fresnel * 0.95 + diff * 0.45 + time * 0.12 + faceIndex * 0.05);
      alpha = isCore ? 0.92 : (0.64 + fresnel * 0.26);
      base = mixRgb(base, shift, 0.56 + fresnel * 0.26);
      base = mixRgb(base, cSpec, spec * 0.75);
      strokeRgb = mixRgb(shift, cSub, dualEnabled ? 0.55 : 0.25);
      strokeAlpha = 0.88;
    } else if (materialId === "HOLOGRAM") {
      alpha = isCore ? 0.62 : (0.18 + fresnel * 0.34);
      base = mixRgb(cMid, cSub, 0.45 + fresnel * 0.35);
      base = mixRgb(base, cSpec, spec * 0.5);
      strokeRgb = mixRgb(cLight, cSub, dualEnabled ? 0.80 : 0.45);
      strokeAlpha = 0.95;
    } else if (materialId === "COSMIC") {
      alpha = isCore ? 0.94 : (0.78 + fresnel * 0.14);
      base = mixRgb(cShadow, cDeep, diff * 0.75);
      base = mixRgb(base, cSub, fresnel * 0.48 + rim * 0.18);
      base = mixRgb(base, cSpec, spec * 0.62);
      strokeRgb = mixRgb(cSub, cSpec, 0.35);
      strokeAlpha = 0.82;
    } else if (materialId === "INFINITY") {
      const infSpec = ["#fef08a", "#93c5fd", "#e0f2fe", "#c4b5fd", "#ffffff"];
      const sheen = sampleSpectrum(infSpec, fresnel * 0.9 + diff * 0.35 + time * 0.09);
      alpha = isCore ? 0.95 : (0.68 + fresnel * 0.25);
      base = mixRgb(mixRgb(cShadow, base, 0.62), sheen, fresnel * 0.52 + 0.14);
      base = mixRgb(base, cSpec, Math.min(1, spec * 1.1));
      strokeRgb = mixRgb([254, 240, 138], cSub, dualEnabled ? 0.65 : 0.25);
      strokeAlpha = 0.94;
    }

    // Subtle internal glow boost
    if (isCore) {
      base = mixRgb(base, cSpec, 0.16 + glow * 0.18);
    }

    return {
      fill: rgba(base, alpha),
      stroke: rgba(strokeRgb, strokeAlpha),
      specGlint: spec > 0.35 ? rgba(cSpec, Math.min(0.65, spec * 0.7)) : null,
      fresnel,
      diff
    };
  }

  /* ---------- Scene Assembly per Stage & Variant ---------- */
  function buildScenePrimitives(opts, t) {
    const {
      stageId, variantId, size, dualEnabled,
      mainColor, subColor, materialId, glow, explode = 0,
      orbitYaw = 0, orbitPitch = 0
    } = opts;

    const lod = size <= 52 ? "simple" : size <= 96 ? "medium" : "full";
    const scale = size * 0.355;
    const cx = size / 2;
    const cy = size / 2;
    const persp = 4.2;

    const project = (p3) => {
      const z = p3[2];
      const f = persp / (persp - z);
      return [cx + p3[0] * scale * f, cy + p3[1] * scale * f, z, f];
    };

    const drawList = []; // { z, type, ... }
    const counts = { faces: 0, edges: 0, orbits: 0 };

    const baseRx = 0.42 + orbitPitch;
    const baseRy = t * 0.58 + orbitYaw;
    const baseRz = Math.sin(t * 0.35) * 0.12;

    const pushMesh = (mesh, mScale, rx, ry, rz, isCore, customExplode = explode, opacityMul = 1, offset = [0, 0, 0]) => {
      const transformed = mesh.verts.map(v => {
        const r = rot3(scale3(v, mScale), rx, ry, rz);
        return add3(r, offset);
      });

      for (let fi = 0; fi < mesh.faces.length; fi++) {
        const f = mesh.faces[fi];
        let centroid = [0, 0, 0];
        for (const idx of f) centroid = add3(centroid, transformed[idx]);
        centroid = scale3(centroid, 1 / f.length);

        const v0 = transformed[f[0]], v1 = transformed[f[1]], v2 = transformed[f[2]];
        const normal = norm3(cross3(sub3(v1, v0), sub3(v2, v0)));

        // Cull backfaces for opaque metallic, keep partial translucency for crystal/hologram
        const isFront = normal[2] >= -0.08;
        if (!isFront && (materialId === "METALLIC" || lod === "simple")) continue;

        const exVec = customExplode > 0 ? scale3(norm3(centroid), customExplode * 0.65) : [0, 0, 0];
        const pts2 = f.map(idx => project(add3(transformed[idx], exVec)));
        const avgZ = centroid[2] + (isCore ? 0.01 : 0);

        const shaded = shadeFacet(normal, avgZ, {
          mainColor, subColor, dualEnabled, materialId,
          isCore, glow, time: t, faceIndex: fi
        });

        counts.faces++;
        drawList.push({
          z: avgZ - (isFront ? 0 : 0.35),
          type: "face",
          pts: pts2,
          fill: shaded.fill,
          stroke: shaded.stroke,
          lineWidth: lod === "simple" ? (isCore ? 0.85 : 1.15) : (isCore ? 0.9 : 1.1),
          opacityMul: (isFront ? 1 : 0.42) * opacityMul,
          isCore,
          specGlint: shaded.specGlint
        });
      }
    };

    const pushWireMesh = (mesh, mScale, rx, ry, rz, colorHex, alpha, lineWidth, nodeRadius = 0, offset = [0, 0, 0]) => {
      const transformed = mesh.verts.map(v => add3(rot3(scale3(v, mScale), rx, ry, rz), offset));
      const pts = transformed.map(project);
      for (const [a, b] of mesh.edges) {
        const pa = pts[a], pb = pts[b];
        const z = (pa[2] + pb[2]) * 0.5;
        counts.edges++;
        drawList.push({
          z,
          type: "line",
          x1: pa[0], y1: pa[1], x2: pb[0], y2: pb[1],
          color: colorHex,
          alpha: alpha * (0.55 + (z + 1.2) * 0.22),
          lineWidth
        });
      }
      if (nodeRadius > 0 && lod !== "simple") {
        for (const p of pts) {
          drawList.push({
            z: p[2] + 0.03,
            type: "node",
            x: p[0], y: p[1],
            r: nodeRadius * (0.75 + (p[2] + 1) * 0.18),
            color: colorHex,
            alpha: Math.min(1, alpha * 1.15)
          });
        }
      }
    };

    const pushOrbitRing = (radius, tiltX, tiltY, tiltZ, spinPhase, colorHex, optsRing = {}) => {
      counts.orbits++;
      const segs = lod === "simple" ? 28 : lod === "medium" ? 44 : 64;
      const pts = [];
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * TAU;
        const p = rot3([Math.cos(a) * radius, Math.sin(a) * radius, 0], tiltX, tiltY, tiltZ);
        pts.push(project(p));
      }
      for (let i = 0; i < segs; i++) {
        const p1 = pts[i], p2 = pts[i + 1];
        const z = (p1[2] + p2[2]) * 0.5;
        const frontBoost = z > 0 ? 1.0 : 0.36;
        drawList.push({
          z,
          type: "line",
          x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1],
          color: colorHex,
          alpha: (optsRing.alpha || 0.72) * frontBoost,
          lineWidth: (optsRing.width || 1.2) * (z > 0 ? 1.15 : 0.75),
          dash: optsRing.dash || null
        });
      }
      // Travelling harmonic nodes along the orbit
      const nodeCount = optsRing.nodes || 0;
      if (nodeCount > 0 && lod !== "simple") {
        for (let k = 0; k < nodeCount; k++) {
          const a = spinPhase + (k / nodeCount) * TAU;
          const p = project(rot3([Math.cos(a) * radius, Math.sin(a) * radius, 0], tiltX, tiltY, tiltZ));
          drawList.push({
            z: p[2] + 0.04,
            type: "node",
            x: p[0], y: p[1],
            r: (optsRing.nodeSize || 2.8) * (size / 220 + 0.38),
            color: optsRing.nodeColor || colorHex,
            alpha: p[2] > 0 ? 0.98 : 0.5,
            glow: true
          });
        }
      }
    };

    const pushDoubleSidedMesh = (mesh, mScale, rx, ry, rz, isCore, opacityMul = 0.8) => {
      const transformed = mesh.verts.map(v => rot3(scale3(v, mScale), rx, ry, rz));
      const step = lod === "simple" && mesh.faces.length > 96 ? 2 : 1;
      for (let fi = 0; fi < mesh.faces.length; fi += step) {
        const f = mesh.faces[fi];
        let centroid = [0, 0, 0];
        for (const idx of f) centroid = add3(centroid, transformed[idx]);
        centroid = scale3(centroid, 1 / f.length);

        const v0 = transformed[f[0]], v1 = transformed[f[1]], v2 = transformed[f[2]];
        const normal = norm3(cross3(sub3(v1, v0), sub3(v2, v0)));
        const exVec = explode > 0 ? scale3(norm3(centroid), explode * 0.55) : [0, 0, 0];
        const pts2 = f.map(idx => project(add3(transformed[idx], exVec)));

        const shaded = shadeFacet(normal, centroid[2], {
          mainColor, subColor, dualEnabled, materialId,
          isCore, glow, time: t, faceIndex: fi
        });
        counts.faces++;
        drawList.push({
          z: centroid[2],
          type: "face",
          pts: pts2,
          fill: shaded.fill,
          stroke: shaded.stroke,
          lineWidth: lod === "simple" ? 0.65 : 0.8,
          opacityMul,
          isCore,
          specGlint: shaded.specGlint
        });
      }
    };

    const push4DPolytope = (poly, axw, ayz, axz, ayw, d4, isCore) => {
      const p3List = poly.verts4.map(v4 => {
        const r4 = rot4(v4, axw, ayz, axz, ayw);
        const p3 = proj4to3(r4, d4);
        return rot3([p3[0], p3[1], p3[2]], 0.28 + orbitPitch, orbitYaw * 0.3, 0.12);
      });
      const pts2 = p3List.map(project);
      for (let fi = 0; fi < poly.faces.length; fi++) {
        const f = poly.faces[fi];
        const v0 = p3List[f[0]], v1 = p3List[f[1]], v2 = p3List[f[2]];
        const normal = norm3(cross3(sub3(v1, v0), sub3(v2, v0)));
        const avgZ = f.reduce((s, i) => s + p3List[i][2], 0) / f.length;
        const shaded = shadeFacet(normal, avgZ, {
          mainColor, subColor, dualEnabled, materialId,
          isCore, glow, time: t, faceIndex: fi
        });
        counts.faces++;
        drawList.push({
          z: avgZ,
          type: "face",
          pts: f.map(i => pts2[i]),
          fill: shaded.fill,
          stroke: shaded.stroke,
          lineWidth: lod === "simple" ? 0.85 : 1.0,
          opacityMul: isCore ? 0.62 : 0.48,
          isCore,
          specGlint: shaded.specGlint
        });
      }
      for (const [a, b] of poly.edges) {
        const pa = pts2[a], pb = pts2[b];
        counts.edges++;
        drawList.push({
          z: (pa[2] + pb[2]) * 0.5 + 0.02,
          type: "line",
          x1: pa[0], y1: pa[1], x2: pb[0], y2: pb[1],
          color: isCore ? subEdgeHex : mainEdgeHex,
          alpha: 0.84,
          lineWidth: isCore ? 1.25 : 1.0
        });
      }
      if (lod !== "simple") {
        for (const p of pts2) {
          drawList.push({ z: p[2] + 0.05, type: "node", x: p[0], y: p[1], r: 2.3, color: subSpecHex, alpha: 0.9, glow: true });
        }
      }
    };

    const subEdgeHex = (dualEnabled ? subColor : mainColor).palette.edge;
    const subGlowHex = (dualEnabled ? subColor : mainColor).palette.glow;
    const subSpecHex = (dualEnabled ? subColor : mainColor).palette.spec || "#ffffff";
    const mainEdgeHex = mainColor.palette.edge;

    /* Resolve canonical form ID (supports both Edition I stageIds and Edition II 39 formIds) */
    const legacyDefault = {
      SEED: "S1", SEED_I: "S1", SEED_II: "S2",
      CORE: "C1", CORE_I: "C1", CORE_II: "C2",
      PRISM_I: "P1", PRISM_II: "P2", PRISM_III: "P3", PRISM_IV: "P4",
      NEXUS: "N1", NEXUS_I: "N1", NEXUS_II: "N2", NEXUS_III: "N3", NEXUS_IV: "N4",
      QUANTUM: "Q1", QUANTUM_I: "Q1", QUANTUM_II: "Q2", QUANTUM_III: "Q3", QUANTUM_IV: "Q4",
      COSMOS_I: "K1", COSMOS_II: "K2", COSMOS_III: "K3", COSMOS_IV: "K4",
      INFINITY: "I1"
    };
    const formId = variantId || legacyDefault[stageId] || "S1";

    /* ========== DISPATCH EXTENDED EDITION II FORMS (28 NEW FORMS) ========== */
    const handledExt = root.MathEvolutionMeshesExt?.appendExtendedForm?.(formId, {
      baseRx, baseRy, baseRz, t, lod, orbitYaw, orbitPitch, explode,
      subEdgeHex, subGlowHex, subSpecHex, mainEdgeHex,
      pushMesh, pushWireMesh, pushOrbitRing, push4DPolytope, pushDoubleSidedMesh,
      drawList, project, counts,
      MESH_TETRA, MESH_CUBE, MESH_OCTA, MESH_STELLA, MESH_ICOSA, MESH_DODECA, MESH_TRUNC_OCTA
    });

    /* ========== PRESERVED EDITION I CORE & SIGNATURE FORMS (11 FORMS) ========== */
    if (handledExt) {
      // Rendered by MathEvolutionMeshesExt
    } else if (formId === "S1") {
      // SEED I: 正四面体 + 精密原点核 + 微細結晶面取り（下位レベル品質強化）
      pushMesh(MESH_TETRA, 0.96, baseRx + 0.1, baseRy, baseRz, false);
      pushMesh(MESH_OCTA, 0.32, -baseRx, -baseRy * 1.4, 0, true);
      if (lod !== "simple") {
        pushWireMesh(MESH_TETRA, 1.03, baseRx + 0.1, baseRy, baseRz, subEdgeHex, 0.62, 1.0, 2.3);
        pushOrbitRing(1.06, 1.28 + orbitPitch * 0.3, baseRy * 0.35, 0.18, t * 0.9, subEdgeHex, { alpha: 0.34, width: 0.85, nodes: 1, nodeSize: 2.0 });
      }
    } else if (formId === "C1") {
      // CORE I: 立方体 + 内接双対正八面体核 + 面取り輪郭
      pushMesh(MESH_CUBE, 0.94, baseRx + 0.2, baseRy, baseRz, false);
      pushMesh(MESH_OCTA, 0.52, -baseRx * 0.8, -baseRy * 1.35, 0.2, true);
      if (lod !== "simple") {
        pushWireMesh(MESH_CUBE, 1.02, baseRx + 0.2, baseRy, baseRz, subEdgeHex, 0.62, 1.05, 2.1);
        pushOrbitRing(1.12, 1.22 + orbitPitch * 0.3, -baseRy * 0.3, 0.24, t * 1.0, subEdgeHex, { alpha: 0.38, width: 0.9, nodes: 2, nodeSize: 2.0 });
      }
    } else if (formId === "P1") {
      // PRISM I: 単結晶・正八面体
      pushMesh(MESH_OCTA, 1.02, baseRx * 0.72, baseRy, baseRz, false);
      pushMesh(MESH_OCTA, 0.42, baseRx * 0.72, -baseRy * 1.5, 0, true);
      if (lod !== "simple") {
        pushOrbitRing(1.06, 1.24 + orbitPitch * 0.4, baseRy * 0.4, 0.25, t * 1.1, subEdgeHex, { alpha: 0.48, width: 1.0, nodes: 2, nodeSize: 2.2 });
      }
    } else if (formId === "P2") {
      // PRISM II: 複合多面体・結晶融合（立方八面体外殻 + 星型八面体融合コア）
      pushMesh(MESH_CUBOCTA, 0.96, baseRx, baseRy, baseRz, false);
      pushMesh(MESH_STELLA, 0.76, baseRx, baseRy + 0.35, -baseRz, true);
      if (lod !== "simple") {
        pushWireMesh(MESH_CUBOCTA, 1.03, baseRx, baseRy, baseRz, subEdgeHex, 0.66, 1.05, 2.2);
        pushOrbitRing(1.16, 1.18 + orbitPitch * 0.3, baseRy * 0.55, -0.32, t * 1.25, subEdgeHex, { alpha: 0.58, width: 1.1, nodes: 3, nodeSize: 2.4 });
      }
    } else if (formId === "N1") {
      // NEXUS I: 多層幾何構造（菱形十二面体外殻 + 独立逆回転内部コア + 測地結合環）
      pushMesh(MESH_RHOMBIC_DODECA, 0.98, baseRx, baseRy * 0.85, baseRz, false);
      pushMesh(MESH_OCTA, 0.54, -baseRx * 1.15, -baseRy * 1.45, 0.3, true);
      if (lod !== "simple") {
        pushWireMesh(MESH_CUBE, 0.76, baseRx * 0.7, baseRy * 1.1, -0.25, subEdgeHex, 0.58, 0.95, 1.8);
      }
      pushOrbitRing(1.18, 1.15 + orbitPitch * 0.5, baseRy * 0.6, 0.45, t * 1.3, subEdgeHex, { alpha: 0.68, width: 1.2, nodes: 2, nodeSize: 2.6 });
      if (lod !== "simple") {
        pushOrbitRing(1.18, -0.95 + orbitPitch * 0.3, -baseRy * 0.45, -0.52, -t * 1.05, mainEdgeHex, { alpha: 0.48, width: 1.0, nodes: 2, nodeSize: 2.1 });
      }
    } else if (formId === "Q1" || formId === "Q2" || formId === "Q3") {
      const v = formId;
      if (v === "Q1") {
        // 既存候補A：正二十面体（外殻）× 正十二面体（独立内部コア）× 3重ケプラー軌道
        pushMesh(MESH_ICOSA, 0.96, baseRx, baseRy * 0.75, baseRz, false);
        pushMesh(MESH_DODECA, 0.62, -baseRx * 0.95, -baseRy * 1.3, 0.35, true);
        if (lod !== "simple") {
          pushWireMesh(MESH_ICOSA, 1.04, baseRx, baseRy * 0.75, baseRz, subEdgeHex, 0.52, 0.9, 2.2);
        }
        pushOrbitRing(1.22, 1.18 + orbitPitch * 0.4, t * 0.42, 0.3, t * 1.45, subEdgeHex, { alpha: 0.78, width: 1.25, nodes: 3, nodeSize: 2.8, nodeColor: subSpecHex });
        if (lod !== "simple") {
          pushOrbitRing(1.22, 1.18 - 0.6, -t * 0.34, 1.35, -t * 1.15, subGlowHex, { alpha: 0.58, width: 1.0, nodes: 2, nodeSize: 2.3 });
          pushOrbitRing(1.12, 0.55 + orbitPitch * 0.4, t * 0.25, -0.85, t * 0.9, mainEdgeHex, { alpha: 0.42, width: 0.9, nodes: 2, nodeSize: 2.0 });
        }
      } else if (v === "Q2") {
        // 候補B：四次元超立方体（テッセラクト）実時間4D回転投影
        const axw = t * 0.72 + orbitYaw * 0.45;
        const ayz = t * 0.38 + orbitPitch * 0.4;
        const axz = 0.42 + orbitYaw * 0.55;
        const ayw = t * 0.28;
        const p3List = POLYTOPE_TESSERACT.verts4.map(v4 => {
          const r4 = rot4(v4, axw, ayz, axz, ayw);
          const p3 = proj4to3(r4, 2.48);
          return rot3([p3[0], p3[1], p3[2]], 0.32 + orbitPitch, orbitYaw * 0.3, 0.14);
        });
        const pts2 = p3List.map(project);

        // Render translucent 4D projected inner & outer cube faces
        for (let fi = 0; fi < POLYTOPE_TESSERACT.faces.length; fi++) {
          const faceObj = POLYTOPE_TESSERACT.faces[fi];
          const idxs = faceObj.idxs;
          const isInner = faceObj.layer === "inner";
          const v0 = p3List[idxs[0]], v1 = p3List[idxs[1]], v2 = p3List[idxs[2]];
          const normal = norm3(cross3(sub3(v1, v0), sub3(v2, v0)));
          const avgZ = idxs.reduce((s, i) => s + p3List[i][2], 0) / idxs.length;
          const shaded = shadeFacet(normal, avgZ, {
            mainColor, subColor, dualEnabled, materialId,
            isCore: isInner, glow, time: t, faceIndex: fi
          });
          counts.faces++;
          drawList.push({
            z: avgZ,
            type: "face",
            pts: idxs.map(i => pts2[i]),
            fill: shaded.fill,
            stroke: shaded.stroke,
            lineWidth: isInner ? 1.05 : 1.15,
            opacityMul: isInner ? 0.78 : 0.48,
            isCore: isInner,
            specGlint: shaded.specGlint
          });
        }
        // Render all 32 4D edges (hyper-struts glow in sub-color!)
        for (const [a, b, isHyper] of POLYTOPE_TESSERACT.edges) {
          const pa = pts2[a], pb = pts2[b];
          const z = (pa[2] + pb[2]) * 0.5;
          counts.edges++;
          drawList.push({
            z: z + 0.02,
            type: "line",
            x1: pa[0], y1: pa[1], x2: pb[0], y2: pb[1],
            color: isHyper ? subEdgeHex : mainEdgeHex,
            alpha: isHyper ? 0.88 : 0.65,
            lineWidth: isHyper ? (lod === "simple" ? 1.15 : 1.45) : 1.0
          });
        }
        if (lod !== "simple") {
          for (const p of pts2) {
            drawList.push({
              z: p[2] + 0.05,
              type: "node",
              x: p[0], y: p[1],
              r: 2.3 * (0.75 + (p[2] + 1) * 0.2),
              color: subSpecHex,
              alpha: 0.92,
              glow: true
            });
          }
          pushOrbitRing(1.26, 1.16 + orbitPitch * 0.4, -t * 0.35, 0.35, t * 1.4, subEdgeHex, { alpha: 0.66, width: 1.1, nodes: 2, nodeSize: 2.6 });
          pushOrbitRing(1.26, -1.04 + orbitPitch * 0.3, t * 0.32, -0.45, -t * 1.1, mainEdgeHex, { alpha: 0.46, width: 0.95, nodes: 2, nodeSize: 2.2 });
        }
      } else {
        // 候補C：多重多面体・天球軌道アストロラーベ（切頂八面体コア + 3重測地軌道）
        pushMesh(MESH_TRUNC_OCTA, 0.84, baseRx, baseRy * 0.9, baseRz, false);
        pushMesh(MESH_STELLA, 0.54, -baseRx * 1.1, -baseRy * 1.5, 0.25, true);
        pushOrbitRing(1.06, 1.28 + orbitPitch * 0.4, t * 0.48, 0.2, t * 1.5, subEdgeHex, { alpha: 0.84, width: 1.35, nodes: 3, nodeSize: 2.8, nodeColor: subSpecHex });
        if (lod !== "simple") {
          pushOrbitRing(1.20, 0.72 + orbitPitch * 0.3, -t * 0.38, 1.15, -t * 1.25, mainEdgeHex, { alpha: 0.66, width: 1.15, nodes: 3, nodeSize: 2.4 });
          pushOrbitRing(1.30, -0.58 + orbitPitch * 0.3, t * 0.26, -0.78, t * 0.85, subGlowHex, { alpha: 0.56, width: 1.0, nodes: 4, nodeSize: 2.2, dash: [4, 4] });
        }
      }
    } else if (formId === "I1" || formId === "I2" || formId === "I3") {
      const v = formId;
      if (v === "I1") {
        // 候補A：高次元 正24胞体 {3,4,3}（自己双対・24頂点96辺）＋ 16胞体内殻
        const axw = t * 0.56 + orbitYaw * 0.4;
        const ayz = t * 0.32 + orbitPitch * 0.35;
        const axz = 0.45 + orbitYaw * 0.45;
        const ayw = t * 0.24;

        const p3List = POLYTOPE_24CELL.verts4.map(v4 => {
          const r4 = rot4(v4, axw, ayz, axz, ayw);
          const p3 = proj4to3(r4, 2.72);
          return rot3([p3[0], p3[1], p3[2]], 0.28 + orbitPitch, orbitYaw * 0.25, 0.1);
        });
        const pts2 = p3List.map(project);

        // Inner crystalline 16-cell heart
        const core3 = POLYTOPE_24CELL.core16.map(v4 => {
          const r4 = rot4(v4, -axw * 1.35, -ayz * 1.1, axz, -ayw);
          const p3 = proj4to3(r4, 2.55);
          return rot3([p3[0], p3[1], p3[2]], 0.28 + orbitPitch, orbitYaw * 0.25, 0.1);
        });
        const core2 = core3.map(project);
        pushMesh(MESH_OCTA, 0.46, -baseRx * 1.1, -baseRy * 1.4, 0.4, true);

        // 24-cell translucent faceted crystal hull
        for (let fi = 0; fi < POLYTOPE_24CELL.faces.length; fi++) {
          const [a, b, c] = POLYTOPE_24CELL.faces[fi];
          const normal = norm3(cross3(sub3(p3List[b], p3List[a]), sub3(p3List[c], p3List[a])));
          const avgZ = (p3List[a][2] + p3List[b][2] + p3List[c][2]) / 3;
          const shaded = shadeFacet(normal, avgZ, {
            mainColor, subColor, dualEnabled, materialId,
            isCore: false, glow, time: t, faceIndex: fi
          });
          counts.faces++;
          drawList.push({
            z: avgZ,
            type: "face",
            pts: [pts2[a], pts2[b], pts2[c]],
            fill: shaded.fill,
            stroke: shaded.stroke,
            lineWidth: lod === "simple" ? 0.75 : 0.92,
            opacityMul: 0.54,
            isCore: false,
            specGlint: shaded.specGlint
          });
        }
        // Precision 96-edge 4D wireframe (subsampled on simple LOD for crisp 32px legibility)
        const step = lod === "simple" ? 2 : 1;
        for (let ei = 0; ei < POLYTOPE_24CELL.edges.length; ei += step) {
          const [a, b] = POLYTOPE_24CELL.edges[ei];
          const pa = pts2[a], pb = pts2[b];
          const z = (pa[2] + pb[2]) * 0.5;
          counts.edges++;
          drawList.push({
            z: z + 0.015,
            type: "line",
            x1: pa[0], y1: pa[1], x2: pb[0], y2: pb[1],
            color: (ei % 3 === 0) ? subEdgeHex : mainEdgeHex,
            alpha: (z > 0 ? 0.72 : 0.28),
            lineWidth: (ei % 3 === 0) ? 1.05 : 0.75
          });
        }
        if (lod !== "simple") {
          for (const [a, b] of POLYTOPE_24CELL.core16Edges) {
            const pa = core2[a], pb = core2[b];
            drawList.push({
              z: (pa[2] + pb[2]) * 0.5 + 0.02,
              type: "line",
              x1: pa[0], y1: pa[1], x2: pb[0], y2: pb[1],
              color: subSpecHex,
              alpha: 0.75,
              lineWidth: 0.95
            });
          }
          for (let i = 0; i < pts2.length; i++) {
            const p = pts2[i];
            if (p[2] > -0.25) {
              drawList.push({
                z: p[2] + 0.05,
                type: "node",
                x: p[0], y: p[1],
                r: 2.2 * (0.7 + (p[2] + 1) * 0.2),
                color: i % 2 === 0 ? subSpecHex : subEdgeHex,
                alpha: 0.9,
                glow: true
              });
            }
          }
        }
        pushOrbitRing(1.26, 1.24 + orbitPitch * 0.4, t * 0.35, 0.22, t * 1.15, subEdgeHex, { alpha: 0.78, width: 1.25, nodes: 4, nodeSize: 2.6, nodeColor: subSpecHex });
        if (lod !== "simple") {
          pushOrbitRing(1.33, 0.92 + orbitPitch * 0.3, -t * 0.28, -0.75, -t * 0.95, mainEdgeHex, { alpha: 0.52, width: 0.95, nodes: 4, nodeSize: 2.1 });
        }
      } else if (v === "I2") {
        // 候補B：多重対称・黄金フラクタル無限展開構造（自己相似3層多面体＋12回対称光輪）
        // Tier 1: Sovereign central octa-dodeca heart
        pushMesh(MESH_OCTA, 0.54, baseRx, -baseRy * 1.2, 0, true);
        // Tier 2: 6 axial golden-ratio fractal satellite crystals
        const dirs6 = [
          [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]
        ];
        for (let i = 0; i < dirs6.length; i++) {
          const offset = rot3(scale3(dirs6[i], 0.64), baseRx, baseRy * 0.7, baseRz);
          pushMesh(MESH_OCTA, 0.36, baseRx + i * 0.4, baseRy * 1.1, baseRz, i % 2 === 1, explode * 1.2, 0.92, offset);
        }
        // Tier 3 (medium/full): 8 diagonal self-similar recursive tetra-facets forming infinite unfolding
        if (lod !== "simple") {
          const diag = 0.58;
          for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
            const offset = rot3([sx * diag, sy * diag, sz * diag], baseRx, baseRy * 0.7, baseRz);
            pushMesh(MESH_TETRA, 0.21, -baseRx, -baseRy * 1.3 + sx, sy * 0.4, false, explode * 1.4, 0.78, offset);
          }
          // Outer golden symmetry geodesic wireframe
          pushWireMesh(MESH_ICOSA, 1.08, baseRx, baseRy * 0.7, baseRz, subEdgeHex, 0.52, 0.85, 2.1);
        }
        // 12-fold Rose-Window Symmetry Halo + twin harmonic orbits
        pushOrbitRing(1.24, 1.22 + orbitPitch * 0.4, t * 0.3, 0.18, t * 1.2, subEdgeHex, { alpha: 0.76, width: 1.2, nodes: 6, nodeSize: 2.4, nodeColor: subSpecHex });
        if (lod !== "simple") {
          pushOrbitRing(1.32, 0.42 + orbitPitch * 0.3, -t * 0.22, -0.45, -t * 0.8, mainEdgeHex, { alpha: 0.54, width: 1.0, nodes: 6, nodeSize: 2.0 });
        }
      } else {
        // 候補C：正600胞体12回対称コア＆ホップ束（Hopf Fibration）無限曲面軌道エンジン
        pushMesh(MESH_ICOSA, 0.66, baseRx, baseRy * 0.85, baseRz, false);
        pushMesh(MESH_DODECA, 0.44, -baseRx * 1.05, -baseRy * 1.45, 0.2, true);
        if (lod !== "simple") {
          pushWireMesh(MESH_ICOSA, 0.94, baseRx, baseRy * 0.85, baseRz, subEdgeHex, 0.58, 0.9, 2.0);
        }

        // Authentic Hopf-Fibration Villarceau / Toroidal Infinity Fibers curving around S³ → R³
        const fiberCount = lod === "simple" ? 6 : lod === "medium" ? 10 : 14;
        const steps = lod === "simple" ? 24 : 38;
        const R = 0.86, rTube = 0.38;
        for (let f = 0; f < fiberCount; f++) {
          const phi0 = (f / fiberCount) * TAU + t * 0.42;
          const isAccent = f % 2 === 0;
          const fiberPts = [];
          for (let s = 0; s <= steps; s++) {
            const u = (s / steps) * TAU;
            // (1, 1) Villarceau / Hopf linked circle on a torus
            const vAng = u + phi0;
            const x = (R + rTube * Math.cos(vAng)) * Math.cos(u);
            const y = (R + rTube * Math.cos(vAng)) * Math.sin(u);
            const z = rTube * Math.sin(vAng);
            const p = rot3([x, y, z], baseRx + 0.55, baseRy * 0.55, 0.28);
            fiberPts.push(project(p));
          }
          for (let s = 0; s < steps; s++) {
            const p1 = fiberPts[s], p2 = fiberPts[s + 1];
            const z = (p1[2] + p2[2]) * 0.5;
            counts.edges++;
            drawList.push({
              z,
              type: "line",
              x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1],
              color: isAccent ? subEdgeHex : mainEdgeHex,
              alpha: (isAccent ? 0.64 : 0.38) * (z > 0 ? 1 : 0.35),
              lineWidth: isAccent ? (lod === "simple" ? 1.0 : 1.25) : 0.85
            });
          }
          // Travelling light quantum on select Hopf fibers
          if (lod !== "simple" && f % 3 === 0) {
            const u = (t * 1.15 + f * 0.9) % TAU;
            const vAng = u + phi0;
            const p = project(rot3([
              (R + rTube * Math.cos(vAng)) * Math.cos(u),
              (R + rTube * Math.cos(vAng)) * Math.sin(u),
              rTube * Math.sin(vAng)
            ], baseRx + 0.55, baseRy * 0.55, 0.28));
            drawList.push({
              z: p[2] + 0.05,
              type: "node",
              x: p[0], y: p[1],
              r: 2.6 * (size / 220 + 0.35),
              color: subSpecHex,
              alpha: p[2] > 0 ? 0.96 : 0.45,
              glow: true
            });
          }
        }
        // Sovereign outer meridian orbit
        pushOrbitRing(1.32, 1.32 + orbitPitch * 0.35, -t * 0.28, 0.15, t * 0.9, subSpecHex, { alpha: 0.62, width: 1.1, nodes: 4, nodeSize: 2.5 });
      }
    }

    // Painter's algorithm sort (back to front)
    drawList.sort((a, b) => a.z - b.z);
    return { drawList, counts, cx, cy, scale, lod };
  }

  /* ---------- Canvas 2D Frame Renderer ---------- */
  function drawFrameToCanvas(ctx, opts, t) {
    const {
      size, mainColor, subColor, dualEnabled, materialId,
      glow = 0.55, bgMode = "dark", crownLevel = 0,
      sweepProgress = -1, explode = 0
    } = opts;

    const { drawList, counts, cx, cy, scale, lod } = buildScenePrimitives(opts, t);
    const subPal = (dualEnabled ? subColor : mainColor).palette;
    const mainPal = mainColor.palette;

    ctx.clearRect(0, 0, size, size);

    // Subtle atmospheric radial aura (restraint: classy, never cheap neon)
    const auraR = size * (0.42 + glow * 0.08);
    const auraGrad = ctx.createRadialGradient(cx, cy, size * 0.04, cx, cy, auraR);
    const glowRgb = hexToRgb(subPal.glow);
    const mainGlowRgb = hexToRgb(mainPal.glow);
    const bgBoost = bgMode === "light" ? 0.55 : 1.0;
    auraGrad.addColorStop(0, rgba(glowRgb, (0.14 + glow * 0.24) * bgBoost));
    auraGrad.addColorStop(0.52, rgba(mainGlowRgb, (0.06 + glow * 0.12) * bgBoost));
    auraGrad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = auraGrad;
    ctx.fillRect(0, 0, size, size);

    // Subtle architectural coordinate hairlines on larger displays (>= 160px)
    if (size >= 160 && opts.showGrid !== false) {
      ctx.save();
      ctx.strokeStyle = bgMode === "light" ? "rgba(15, 23, 42, 0.07)" : "rgba(148, 163, 184, 0.11)";
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      ctx.arc(cx, cy, scale * 1.24, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([2, 5]);
      ctx.beginPath();
      ctx.arc(cx, cy, scale * 1.40, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    // Cosmic / Infinity internal parallax starfield behind front faces
    if ((materialId === "COSMIC" || materialId === "INFINITY" || mainColor.optical?.starfieldBias) && lod !== "simple") {
      ctx.save();
      for (let i = 0; i < COSMIC_STARS.length; i++) {
        const st = COSMIC_STARS[i];
        const r = rot3([st[0], st[1], st[2]], 0.35 + (opts.orbitPitch || 0), t * 0.38 + (opts.orbitYaw || 0), 0);
        const f = 4.2 / (4.2 - r[2]);
        const sx = cx + r[0] * scale * 0.82 * f;
        const sy = cy + r[1] * scale * 0.82 * f;
        const twinkle = 0.45 + 0.55 * Math.sin(t * 2.4 + i * 1.7);
        ctx.fillStyle = i % 4 === 0 ? rgba(hexToRgb(subPal.spec || "#ffffff"), 0.85 * twinkle) : `rgba(226,232,240,${(0.65 * twinkle).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, st[3] * (size / 260 + 0.35), 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }

    // Render depth-sorted geometry primitives
    for (let i = 0; i < drawList.length; i++) {
      const item = drawList[i];
      if (item.type === "face") {
        ctx.save();
        ctx.globalAlpha = item.opacityMul;
        ctx.beginPath();
        ctx.moveTo(item.pts[0][0], item.pts[0][1]);
        for (let k = 1; k < item.pts.length; k++) ctx.lineTo(item.pts[k][0], item.pts[k][1]);
        ctx.closePath();

        // Facet gradient for crystalline depth
        const p0 = item.pts[0];
        const pMid = item.pts[Math.floor(item.pts.length / 2)];
        const fg = ctx.createLinearGradient(p0[0], p0[1], pMid[0], pMid[1]);
        fg.addColorStop(0, item.fill);
        fg.addColorStop(1, item.specGlint || item.fill);
        ctx.fillStyle = fg;
        ctx.fill();

        // Hologram scanlines clipped cleanly inside facets
        if (materialId === "HOLOGRAM" && lod !== "simple") {
          ctx.save();
          ctx.clip();
          ctx.strokeStyle = rgba(hexToRgb(subPal.edge), 0.24);
          ctx.lineWidth = 0.7;
          const step = Math.max(3, Math.round(size / 54));
          const offset = (t * 14) % step;
          for (let y = offset; y < size; y += step) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(size, y);
            ctx.stroke();
          }
          ctx.restore();
        }

        // Crisp bevel ridge stroke
        ctx.strokeStyle = item.stroke;
        ctx.lineWidth = item.lineWidth;
        ctx.lineJoin = "round";
        ctx.stroke();
        ctx.restore();
      } else if (item.type === "line") {
        ctx.save();
        ctx.globalAlpha = Math.max(0.08, Math.min(1, item.alpha));
        ctx.strokeStyle = item.color;
        ctx.lineWidth = item.lineWidth;
        ctx.lineCap = "round";
        if (item.dash) ctx.setLineDash(item.dash);
        ctx.beginPath();
        ctx.moveTo(item.x1, item.y1);
        ctx.lineTo(item.x2, item.y2);
        ctx.stroke();
        ctx.restore();
      } else if (item.type === "node") {
        ctx.save();
        ctx.globalAlpha = Math.max(0.1, Math.min(1, item.alpha));
        if (item.glow && glow > 0.15) {
          const ng = ctx.createRadialGradient(item.x, item.y, 0, item.x, item.y, item.r * 3.1);
          ng.addColorStop(0, item.color);
          ng.addColorStop(1, "rgba(0,0,0,0)");
          ctx.fillStyle = ng;
          ctx.beginPath();
          ctx.arc(item.x, item.y, item.r * 3.1, 0, TAU);
          ctx.fill();
        }
        ctx.fillStyle = item.color;
        ctx.beginPath();
        ctx.arc(item.x, item.y, item.r, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }

    // Optional optical sweep highlight (for Color/Material Unlock cinematics)
    if (sweepProgress >= 0 && sweepProgress <= 1) {
      ctx.save();
      const sx = -size * 0.3 + sweepProgress * size * 1.6;
      const sg = ctx.createLinearGradient(sx - size * 0.16, 0, sx + size * 0.16, size);
      sg.addColorStop(0, "rgba(255,255,255,0)");
      sg.addColorStop(0.5, rgba(hexToRgb(subPal.spec || "#ffffff"), 0.55));
      sg.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = sg;
      ctx.globalCompositeOperation = "lighter";
      ctx.fillRect(0, 0, size, size);
      ctx.restore();
    }

    // Optional deconstruction wave ring during evolution transition
    if (explode > 0.02) {
      ctx.save();
      ctx.strokeStyle = rgba(hexToRgb(subPal.edge), (1 - explode) * 0.75);
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, scale * (0.8 + explode * 0.9), 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    // Crown level indicator is rendered cleanly via SVG overlay in host container
    // so the luxury vector crown from MathCrown remains razor sharp at all DPIs.
    return counts;
  }

  /* ---------- Pure Local SVG Vector Export (Zero Canvas Dependency) ---------- */
  function renderToSVG(opts, t = 0.55) {
    const data = root.MathEvolutionData;
    const size = opts.size || 240;
    const mainColor = typeof opts.mainColor === "string" ? data.getColor(opts.mainColor) : (opts.mainColor || data.COLORS[0]);
    const subColor = typeof opts.subColor === "string" ? data.getColor(opts.subColor) : (opts.subColor || data.COLORS[5]);
    const normOpts = {
      stageId: opts.stageId || "QUANTUM",
      variantId: opts.variantId || "Q1",
      size,
      mainColor,
      subColor,
      dualEnabled: opts.dualEnabled !== false,
      materialId: opts.materialId || "CRYSTAL",
      glow: opts.glow ?? 0.55,
      orbitYaw: opts.orbitYaw || 0,
      orbitPitch: opts.orbitPitch || 0
    };

    const { drawList, cx, cy, scale } = buildScenePrimitives(normOpts, t);
    const subPal = (normOpts.dualEnabled ? subColor : mainColor).palette;
    const parts = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="${normOpts.stageId} ${normOpts.variantId}">`,
      `<defs><radialGradient id="ev-aura" cx="50%" cy="50%" r="48%"><stop offset="0%" stop-color="${subPal.glow}" stop-opacity="0.28"/><stop offset="100%" stop-color="${subPal.glow}" stop-opacity="0"/></radialGradient></defs>`,
      `<circle cx="${cx}" cy="${cy}" r="${(scale * 1.35).toFixed(1)}" fill="url(#ev-aura)"/>`
    ];

    for (const item of drawList) {
      if (item.type === "face") {
        const pStr = item.pts.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
        parts.push(`<polygon points="${pStr}" fill="${item.fill}" stroke="${item.stroke}" stroke-width="${item.lineWidth.toFixed(2)}" stroke-linejoin="round" opacity="${item.opacityMul.toFixed(2)}"/>`);
      } else if (item.type === "line") {
        const dashAttr = item.dash ? ` stroke-dasharray="${item.dash.join(" ")}"` : "";
        parts.push(`<line x1="${item.x1.toFixed(1)}" y1="${item.y1.toFixed(1)}" x2="${item.x2.toFixed(1)}" y2="${item.y2.toFixed(1)}" stroke="${item.color}" stroke-width="${item.lineWidth.toFixed(2)}" stroke-linecap="round" opacity="${Math.max(0.08, Math.min(1, item.alpha)).toFixed(2)}"${dashAttr}/>`);
      } else if (item.type === "node") {
        parts.push(`<circle cx="${item.x.toFixed(1)}" cy="${item.y.toFixed(1)}" r="${item.r.toFixed(2)}" fill="${item.color}" opacity="${Math.max(0.1, Math.min(1, item.alpha)).toFixed(2)}"/>`);
      }
    }
    parts.push(`</svg>`);
    return parts.join("");
  }

  /* ---------- Managed Viewport-Aware Renderer Instances (Mobile Battery Safe) ---------- */
  const activeInstances = new Set();
  let globalReducedMotion = typeof window !== "undefined" && window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let globalPageVisible = true;
  let rafId = 0;
  let lastPerfSample = { avgFrameMs: 0, activeCount: 0, totalFaces: 0, fps: 60 };
  const frameSamples = [];

  const io = typeof IntersectionObserver !== "undefined"
    ? new IntersectionObserver((entries) => {
        for (const e of entries) {
          const inst = e.target.__evInst;
          if (inst) {
            inst.inView = e.isIntersecting;
            if (inst.inView) {
              inst.renderStaticNow();
              ensureLoop();
            }
          }
        }
      }, { rootMargin: "60px" })
    : null;

  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      globalPageVisible = !document.hidden;
      if (globalPageVisible) ensureLoop();
    });
  }

  function tick(now) {
    rafId = 0;
    if (!globalPageVisible) return;

    const tStart = performance.now();
    let animatedCount = 0;
    let totalFaces = 0;

    for (const inst of activeInstances) {
      if (!inst.canvas.isConnected) {
        inst.destroy();
        continue;
      }
      if (!inst.inView) continue;

      const speed = inst.getEffectiveSpeed();
      if (speed > 0 || inst.dirty) {
        if (speed > 0) {
          const dt = Math.min(0.05, (now - (inst.lastNow || now)) / 1000);
          inst.time += dt * speed;
          animatedCount++;
        }
        inst.lastNow = now;
        inst.dirty = false;
        const c = inst.draw();
        totalFaces += c.faces;
      } else {
        inst.lastNow = now;
      }
    }

    const elapsed = performance.now() - tStart;
    if (animatedCount > 0) {
      frameSamples.push(elapsed);
      if (frameSamples.length > 30) frameSamples.shift();
      const avg = frameSamples.reduce((a, b) => a + b, 0) / frameSamples.length;
      lastPerfSample = {
        avgFrameMs: Number(avg.toFixed(2)),
        activeCount: animatedCount,
        totalFaces,
        fps: avg > 0 ? Math.min(60, Math.round(1000 / Math.max(16.6, avg))) : 60
      };
      rafId = requestAnimationFrame(tick);
    }
  }

  function ensureLoop() {
    if (!rafId && globalPageVisible && activeInstances.size > 0) {
      rafId = requestAnimationFrame(tick);
    }
  }

  function createInstance(container, initialConfig) {
    const data = root.MathEvolutionData;
    const size = initialConfig.size || 240;
    const dpr = Math.min(2, (typeof window !== "undefined" && window.devicePixelRatio) || 1);

    const wrap = document.createElement("div");
    wrap.className = "ev-canvas-wrap";
    wrap.style.width = size + "px";
    wrap.style.height = size + "px";

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    canvas.style.width = size + "px";
    canvas.style.height = size + "px";
    canvas.setAttribute("role", "img");

    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const crownHolder = document.createElement("div");
    crownHolder.className = "ev-crown-overlay";
    wrap.append(canvas, crownHolder);
    container.replaceChildren(wrap);

    const state = {
      stageId: initialConfig.stageId || "QUANTUM",
      variantId: initialConfig.variantId || "Q1",
      mainColorId: initialConfig.mainColorId || "sapphire",
      subColorId: initialConfig.subColorId || "aqua",
      dualEnabled: initialConfig.dualEnabled !== false,
      materialId: initialConfig.materialId || "CRYSTAL",
      glow: initialConfig.glow ?? 0.55,
      rotationMode: initialConfig.rotationMode || "gentle", // static | gentle | standard | orbital
      bgMode: initialConfig.bgMode || "dark",
      crownLevel: initialConfig.crownLevel || 0,
      size,
      showGrid: initialConfig.showGrid !== false,
      explode: 0,
      sweepProgress: -1,
      orbitYaw: initialConfig.orbitYaw || 0,
      orbitPitch: initialConfig.orbitPitch || 0
    };

    const inst = {
      canvas,
      wrap,
      state,
      time: initialConfig.initialPhase ?? 0.62,
      lastNow: 0,
      inView: !io,
      hovered: false,
      hoverAnimate: Boolean(initialConfig.hoverAnimate),
      dirty: true,
      getEffectiveSpeed() {
        if (globalReducedMotion) return 0;
        if (inst.hoverAnimate && !inst.hovered) return 0;
        if (state.rotationMode === "static") return 0;
        if (state.rotationMode === "gentle") return 0.42;
        if (state.rotationMode === "orbital") return 1.18;
        return 0.75;
      },
      syncCrown() {
        crownHolder.replaceChildren();
        const lv = Number(state.crownLevel) || 0;
        if (lv >= 30 && root.MathCrown?.badge) {
          const badge = root.MathCrown.badge(lv);
          if (badge) {
            const cSize = Math.max(14, Math.round(state.size * 0.175));
            badge.setAttribute("width", String(cSize));
            badge.setAttribute("height", String(cSize));
            crownHolder.appendChild(badge);
          }
        }
      },
      draw() {
        const mainColor = data.getColor(state.mainColorId);
        const subColor = data.getColor(state.subColorId);
        canvas.setAttribute("aria-label", `${state.stageId} (${state.variantId}) · ${mainColor.name} × ${subColor.name} · ${state.materialId}`);
        return drawFrameToCanvas(ctx, {
          stageId: state.stageId,
          variantId: state.variantId,
          size: state.size,
          mainColor,
          subColor,
          dualEnabled: state.dualEnabled,
          materialId: state.materialId,
          glow: state.glow,
          bgMode: state.bgMode,
          crownLevel: state.crownLevel,
          showGrid: state.showGrid,
          explode: state.explode,
          sweepProgress: state.sweepProgress,
          orbitYaw: state.orbitYaw,
          orbitPitch: state.orbitPitch
        }, inst.time);
      },
      renderStaticNow() {
        inst.dirty = true;
        inst.draw();
      },
      update(patch) {
        Object.assign(state, patch);
        inst.syncCrown();
        inst.dirty = true;
        inst.draw();
        ensureLoop();
      },
      destroy() {
        activeInstances.delete(inst);
        if (io) io.unobserve(canvas);
      }
    };

    // Optional interactive pointer drag to inspect 3D/4D geometry from any angle
    if (initialConfig.interactiveDrag) {
      let dragging = false, lx = 0, ly = 0;
      canvas.style.cursor = "grab";
      canvas.addEventListener("pointerdown", (e) => {
        dragging = true; lx = e.clientX; ly = e.clientY;
        canvas.setPointerCapture?.(e.pointerId);
        canvas.style.cursor = "grabbing";
      });
      canvas.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        const dx = e.clientX - lx, dy = e.clientY - ly;
        lx = e.clientX; ly = e.clientY;
        state.orbitYaw += dx * 0.012;
        state.orbitPitch = Math.max(-1.2, Math.min(1.2, state.orbitPitch + dy * 0.01));
        inst.dirty = true;
        inst.draw();
      });
      const endDrag = () => { dragging = false; canvas.style.cursor = "grab"; };
      canvas.addEventListener("pointerup", endDrag);
      canvas.addEventListener("pointercancel", endDrag);
    }

    if (initialConfig.hoverAnimate) {
      const hostCard = container.closest?.(".ev-card") || wrap;
      hostCard.addEventListener("pointerenter", () => {
        inst.hovered = true;
        inst.lastNow = performance.now();
        ensureLoop();
      });
      hostCard.addEventListener("pointerleave", () => {
        inst.hovered = false;
      });
    }

    canvas.__evInst = inst;
    inst.syncCrown();
    inst.draw();
    activeInstances.add(inst);
    if (io) io.observe(canvas);
    ensureLoop();

    return inst;
  }

  function setReducedMotion(flag) {
    globalReducedMotion = Boolean(flag);
    for (const inst of activeInstances) {
      inst.dirty = true;
      inst.draw();
    }
    if (!globalReducedMotion) ensureLoop();
  }

  function getPerfMetrics() {
    return { ...lastPerfSample, totalInstances: activeInstances.size, reducedMotion: globalReducedMotion };
  }

  root.MathEvolutionRenderer = {
    createInstance,
    renderToSVG,
    drawFrameToCanvas,
    setReducedMotion,
    getPerfMetrics,
    isReducedMotion: () => globalReducedMotion
  };
})(typeof window !== "undefined" ? window : globalThis);
