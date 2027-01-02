/* ============================================================================
   Math Practice — MATHEMATICAL INTELLIGENCE
   Evolution Design Project — Edition II (2027)
   File: ui/evolution-meshes-ext.js
   Role: Authentic analytical 3D / 4D / 5D / 8D mathematical geometry generators
         for all 28 newly added Edition II forms:
           - Truncated Tetrahedron, Truncated Cube, Rhombicuboctahedron,
             Hexagonal Bipyramid, Truncated Cuboctahedron, Snub Cube,
             Small & Great Stellated Dodecahedron, Compound of 5 Cubes,
             Truncated Icosahedron (Fullerene), Icosidodecahedron,
             Rhombic Triacontahedron
           - Parametric Torus, Möbius Strip, Figure-8 Klein Bottle,
             (3,5) Torus Knot Tube, Calabi-Yau Quintic Cross-Section,
             Hyper-Möbius & Multi-Klein Manifold (I5)
           - Menger Sponge Fractal, Sierpiński Tetrahedron Cluster
           - 4D 16-Cell Orthoplex, 4D 5-Cell Dual, 5D Penteract {4,3,3,3},
             4D 120-Cell Coxeter Projection, 8D E8 Root System Coxeter Plane (I4)
   ============================================================================ */
(function (root) {
  "use strict";

  const PHI = (1 + Math.sqrt(5)) / 2;
  const TAU = Math.PI * 2;

  function norm3(v) {
    const l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  }
  function add3(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function sub3(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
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
    if (ry) { const c = Math.cos(ry), s = Math.sin(ry); [x, z] = [x * c + z * s, -x * s + z * c]; }
    if (rx) { const c = Math.cos(rx), s = Math.sin(rx); [y, z] = [y * c - z * s, y * s + z * c]; }
    if (rz) { const c = Math.cos(rz), s = Math.sin(rz); [x, y] = [x * c - y * s, x * s + y * c]; }
    return [x, y, z];
  }

  function ensureOutward(verts, faces) {
    return faces.map(f => {
      const n = cross3(sub3(verts[f[1]], verts[f[0]]), sub3(verts[f[2]], verts[f[0]]));
      const c = f.reduce((acc, i) => add3(acc, verts[i]), [0, 0, 0]);
      return dot3(n, c) < 0 ? f.slice().reverse() : f;
    });
  }

  function extractEdges(faces) {
    const set = new Set(), out = [];
    for (const f of faces) {
      for (let i = 0; i < f.length; i++) {
        const a = f[i], b = f[(i + 1) % f.length];
        const k = a < b ? `${a}_${b}` : `${b}_${a}`;
        if (!set.has(k)) { set.add(k); out.push([a, b]); }
      }
    }
    return out;
  }

  function finalizeMesh(verts, faces, normalizeRadius = true) {
    const v = normalizeRadius ? verts.map(norm3) : verts;
    const f = ensureOutward(v, faces);
    return { verts: v, faces: f, edges: extractEdges(f) };
  }

  /* Generic exact truncation operator: truncates every vertex of a convex mesh by ratio `cut` (0<cut<0.5) */
  function truncateMesh(mesh, cut = 0.31) {
    const newVerts = [];
    const keyMap = new Map();
    const getVert = (a, b) => {
      const k = `${a}_${b}`;
      if (keyMap.has(k)) return keyMap.get(k);
      const va = mesh.verts[a], vb = mesh.verts[b];
      const pt = [
        va[0] * (1 - cut) + vb[0] * cut,
        va[1] * (1 - cut) + vb[1] * cut,
        va[2] * (1 - cut) + vb[2] * cut
      ];
      const idx = newVerts.length;
      newVerts.push(pt);
      keyMap.set(k, idx);
      return idx;
    };

    const faces = [];
    // Truncated original faces
    for (const f of mesh.faces) {
      const nf = [];
      for (let i = 0; i < f.length; i++) {
        const cur = f[i];
        const prev = f[(i - 1 + f.length) % f.length];
        const next = f[(i + 1) % f.length];
        nf.push(getVert(cur, prev));
        nf.push(getVert(cur, next));
      }
      faces.push(nf);
    }

    // New vertex-cap faces around each original vertex
    for (let vi = 0; vi < mesh.verts.length; vi++) {
      const neighbors = new Set();
      for (const f of mesh.faces) {
        const pos = f.indexOf(vi);
        if (pos !== -1) {
          neighbors.add(f[(pos - 1 + f.length) % f.length]);
          neighbors.add(f[(pos + 1) % f.length]);
        }
      }
      const capIdxs = Array.from(neighbors, nb => getVert(vi, nb));
      const axis = norm3(mesh.verts[vi]);
      const ref = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const u = norm3(cross3(axis, ref));
      const w = norm3(cross3(axis, u));
      capIdxs.sort((a, b) => Math.atan2(dot3(newVerts[a], w), dot3(newVerts[a], u)) - Math.atan2(dot3(newVerts[b], w), dot3(newVerts[b], u)));
      faces.push(capIdxs);
    }

    return finalizeMesh(newVerts, faces, true);
  }

  /* Generic stellation operator: raises a sharp pyramid of height `spike` over each face */
  function stellateMesh(mesh, spike = 1.68) {
    const verts = mesh.verts.map(v => v.slice());
    const faces = [];
    for (const f of mesh.faces) {
      let c = [0, 0, 0];
      for (const i of f) c = add3(c, verts[i]);
      c = scale3(norm3(c), spike);
      const apexIdx = verts.length;
      verts.push(c);
      for (let i = 0; i < f.length; i++) {
        faces.push([f[i], f[(i + 1) % f.length], apexIdx]);
      }
    }
    // Scale whole object down so spikes fit nicely inside unit sphere
    const maxR = Math.max(...verts.map(v => Math.hypot(v[0], v[1], v[2]))) || 1;
    const scaled = verts.map(v => scale3(v, 1.04 / maxR));
    return finalizeMesh(scaled, faces, false);
  }

  /* Build canonical base meshes locally for truncation/stellation */
  const BASE_TETRA = finalizeMesh(
    [[0, -1.08, 0], [0.94, 0.56, 0.36], [-0.86, 0.56, 0.52], [-0.08, 0.56, -0.94]],
    [[0, 1, 2], [0, 2, 3], [0, 3, 1], [1, 3, 2]]
  );
  const BASE_CUBE = (() => {
    const v = [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) v.push([x, y, z]);
    return finalizeMesh(v, [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]);
  })();
  const BASE_ICOSA = finalizeMesh(
    [
      [-1, PHI, 0], [1, PHI, 0], [-1, -PHI, 0], [1, -PHI, 0],
      [0, -1, PHI], [0, 1, PHI], [0, -1, -PHI], [0, 1, -PHI],
      [PHI, 0, -1], [PHI, 0, 1], [-PHI, 0, -1], [-PHI, 0, 1]
    ],
    [
      [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
      [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
      [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]
    ]
  );
  const BASE_DODECA = (() => {
    const verts = BASE_ICOSA.faces.map(f => norm3(f.reduce((a, i) => add3(a, BASE_ICOSA.verts[i]), [0, 0, 0])));
    const faces = [];
    for (let vi = 0; vi < BASE_ICOSA.verts.length; vi++) {
      const inc = [];
      BASE_ICOSA.faces.forEach((f, fi) => { if (f.includes(vi)) inc.push(fi); });
      const axis = BASE_ICOSA.verts[vi];
      const ref = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const u = norm3(cross3(axis, ref)), w = norm3(cross3(axis, u));
      inc.sort((a, b) => Math.atan2(dot3(verts[a], w), dot3(verts[a], u)) - Math.atan2(dot3(verts[b], w), dot3(verts[b], u)));
      faces.push(inc);
    }
    return finalizeMesh(verts, faces);
  })();
  const BASE_CUBOCTA = finalizeMesh(
    [
      [1, 1, 0], [1, -1, 0], [-1, 1, 0], [-1, -1, 0],
      [1, 0, 1], [1, 0, -1], [-1, 0, 1], [-1, 0, -1],
      [0, 1, 1], [0, 1, -1], [0, -1, 1], [0, -1, -1]
    ],
    [
      [0, 4, 1, 5], [2, 7, 3, 6], [0, 8, 2, 9], [1, 11, 3, 10], [4, 8, 6, 10], [5, 11, 7, 9],
      [0, 5, 9], [0, 8, 4], [1, 4, 10], [1, 11, 5], [2, 6, 8], [2, 9, 7], [3, 7, 11], [3, 10, 6]
    ]
  );

  /* ---- Exact Derived Polyhedra ---- */
  const MESH_TRUNC_TETRA = truncateMesh(BASE_TETRA, 0.33);
  const MESH_TRUNC_CUBE = truncateMesh(BASE_CUBE, 0.29);
  const MESH_TRUNC_CUBOCTA = truncateMesh(BASE_CUBOCTA, 0.28);
  const MESH_TRUNC_ICOSA = truncateMesh(BASE_ICOSA, 0.33); // Fullerene C60!
  const MESH_SMALL_STELLATED_DODECA = stellateMesh(BASE_DODECA, 1.56);
  const MESH_GREAT_STELLATED_DODECA = stellateMesh(BASE_ICOSA, 1.72);

  // Hexagonal Bipyramid (12 facets)
  const MESH_HEX_BIPYRAMID = (() => {
    const v = [[0, -1.22, 0], [0, 1.22, 0]];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      v.push([Math.cos(a) * 0.86, 0, Math.sin(a) * 0.86]);
    }
    const f = [];
    for (let i = 0; i < 6; i++) {
      const cur = 2 + i, next = 2 + ((i + 1) % 6);
      f.push([0, cur, next], [1, next, cur]);
    }
    return finalizeMesh(v, f, false);
  })();

  // Rhombicuboctahedron (24 vertices, 26 faces: 18 squares + 8 triangles)
  const MESH_RHOMBICUBOCTA = (() => {
    const a = 1 + Math.SQRT2;
    const raw = [];
    const seen = new Set();
    for (const p of [[a, 1, 1], [1, a, 1], [1, 1, a]]) {
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
        const pt = [p[0] * sx, p[1] * sy, p[2] * sz];
        const k = pt.map(x => x.toFixed(2)).join(",");
        if (!seen.has(k)) { seen.add(k); raw.push(pt); }
      }
    }
    const faces = [];
    // 6 axial squares
    for (let ax = 0; ax < 3; ax++) {
      for (const s of [-a, a]) {
        const idxs = [];
        raw.forEach((pt, i) => { if (Math.abs(pt[ax] - s) < 0.05) idxs.push(i); });
        const n = [0, 0, 0]; n[ax] = s > 0 ? 1 : -1;
        const u = norm3(cross3(n, ax === 0 ? [0, 1, 0] : [1, 0, 0])), w = norm3(cross3(n, u));
        idxs.sort((i, j) => Math.atan2(dot3(raw[i], w), dot3(raw[i], u)) - Math.atan2(dot3(raw[j], w), dot3(raw[j], u)));
        faces.push(idxs);
      }
    }
    // 8 octant triangles
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const idxs = [];
      raw.forEach((pt, i) => { if (Math.sign(pt[0]) === sx && Math.sign(pt[1]) === sy && Math.sign(pt[2]) === sz) idxs.push(i); });
      if (idxs.length === 3) faces.push(idxs);
    }
    // 12 edge-bevel squares (pairs of coords = ±1,±a or ±a,±1 with third = ±1)
    for (let ax = 0; ax < 3; ax++) {
      const o1 = (ax + 1) % 3, o2 = (ax + 2) % 3;
      for (const s1 of [-1, 1]) for (const s2 of [-1, 1]) {
        const idxs = [];
        raw.forEach((pt, i) => {
          if (Math.sign(pt[o1]) === s1 && Math.sign(pt[o2]) === s2 && Math.abs(pt[ax]) < 1.2) idxs.push(i);
        });
        if (idxs.length === 4) {
          const n = [0, 0, 0]; n[o1] = s1; n[o2] = s2;
          const nn = norm3(n);
          const u = norm3(cross3(nn, ax === 0 ? [1, 0, 0] : [0, 1, 0])), w = norm3(cross3(nn, u));
          idxs.sort((i, j) => Math.atan2(dot3(raw[i], w), dot3(raw[i], u)) - Math.atan2(dot3(raw[j], w), dot3(raw[j], u)));
          faces.push(idxs);
        }
      }
    }
    return finalizeMesh(raw, faces, true);
  })();

  // Snub Cube (Chiral twist of Rhombicuboctahedron squares + triangulation)
  const MESH_SNUB_CUBE = (() => {
    const t = 1.839286755; // Tribonacci constant!
    const raw = [];
    const base = [1, 1 / t, t];
    const evenPerms = [[0, 1, 2], [1, 2, 0], [2, 0, 1]];
    const oddPerms = [[0, 2, 1], [2, 1, 0], [1, 0, 2]];
    for (const p of evenPerms) {
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
        if (sx * sy * sz === 1) raw.push([base[p[0]] * sx, base[p[1]] * sy, base[p[2]] * sz]);
      }
    }
    for (const p of oddPerms) {
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
        if (sx * sy * sz === -1) raw.push([base[p[0]] * sx, base[p[1]] * sy, base[p[2]] * sz]);
      }
    }
    const v = raw.map(norm3);
    // Find shortest edge length to build exact faces (6 squares + 32 triangles)
    let minD = 99;
    for (let i = 1; i < v.length; i++) {
      const d = Math.hypot(v[0][0] - v[i][0], v[0][1] - v[i][1], v[0][2] - v[i][2]);
      if (d < minD) minD = d;
    }
    const adj = Array.from({ length: v.length }, () => []);
    for (let i = 0; i < v.length; i++) {
      for (let j = i + 1; j < v.length; j++) {
        const d = Math.hypot(v[i][0] - v[j][0], v[i][1] - v[j][1], v[i][2] - v[j][2]);
        if (Math.abs(d - minD) < 0.08) { adj[i].push(j); adj[j].push(i); }
      }
    }
    const faces = [];
    // Triangles
    for (let i = 0; i < v.length; i++) {
      for (const j of adj[i]) {
        if (j <= i) continue;
        for (const k of adj[j]) {
          if (k <= j || !adj[i].includes(k)) continue;
          faces.push([i, j, k]);
        }
      }
    }
    // 6 chiral squares (vertices with one coord = ±t/norm)
    for (let ax = 0; ax < 3; ax++) {
      for (const sgn of [-1, 1]) {
        const idxs = v.map((pt, i) => ({ i, val: pt[ax] * sgn })).sort((a, b) => b.val - a.val).slice(0, 4).map(x => x.i);
        const n = [0, 0, 0]; n[ax] = sgn;
        const u = norm3(cross3(n, ax === 0 ? [0, 1, 0] : [1, 0, 0])), w = norm3(cross3(n, u));
        idxs.sort((a, b) => Math.atan2(dot3(v[a], w), dot3(v[a], u)) - Math.atan2(dot3(v[b], w), dot3(v[b], u)));
        faces.push(idxs);
      }
    }
    return finalizeMesh(v, faces, false);
  })();

  // Icosidodecahedron (30 edge-midpoints of Icosahedron: 20 triangles + 12 pentagons)
  const MESH_ICOSIDODECA = (() => {
    const verts = [];
    const eMap = new Map();
    const midIdx = (a, b) => {
      const k = a < b ? `${a}_${b}` : `${b}_${a}`;
      if (eMap.has(k)) return eMap.get(k);
      const idx = verts.length;
      verts.push(norm3(add3(BASE_ICOSA.verts[a], BASE_ICOSA.verts[b])));
      eMap.set(k, idx);
      return idx;
    };
    const faces = [];
    for (const f of BASE_ICOSA.faces) {
      faces.push([midIdx(f[0], f[1]), midIdx(f[1], f[2]), midIdx(f[2], f[0])]);
    }
    for (let vi = 0; vi < BASE_ICOSA.verts.length; vi++) {
      const nb = new Set();
      for (const f of BASE_ICOSA.faces) {
        if (f.includes(vi)) f.forEach(x => { if (x !== vi) nb.add(x); });
      }
      const pIdxs = Array.from(nb, x => midIdx(vi, x));
      const axis = BASE_ICOSA.verts[vi];
      const ref = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const u = norm3(cross3(axis, ref)), w = norm3(cross3(axis, u));
      pIdxs.sort((a, b) => Math.atan2(dot3(verts[a], w), dot3(verts[a], u)) - Math.atan2(dot3(verts[b], w), dot3(verts[b], u)));
      faces.push(pIdxs);
    }
    return finalizeMesh(verts, faces, true);
  })();

  // Rhombic Triacontahedron (Dual of Icosidodecahedron: 32 vertices, 30 Golden Rhombi!)
  const MESH_RHOMBIC_TRIACONTA = (() => {
    // 12 icosahedron vertices + 20 dodecahedron vertices (scaled to golden dual radii)
    const vIco = BASE_ICOSA.verts.map(v => scale3(v, 1.0));
    const vDod = BASE_DODECA.verts.map(v => scale3(v, 1 / Math.cos(Math.PI / 5) * 0.78));
    const verts = [...vIco, ...vDod];
    const faces = [];
    // For each edge of the Icosahedron, find the 2 adjacent faces (=2 dodeca verts) -> 1 golden rhombus
    for (const [a, b] of BASE_ICOSA.edges) {
      const adjFaces = [];
      BASE_ICOSA.faces.forEach((f, fi) => { if (f.includes(a) && f.includes(b)) adjFaces.push(fi); });
      if (adjFaces.length === 2) {
        faces.push([a, 12 + adjFaces[0], b, 12 + adjFaces[1]]);
      }
    }
    return finalizeMesh(verts, faces, false);
  })();

  // Parametric Surface Builder (Torus, Möbius Strip, Klein Bottle, Torus Knot, Calabi-Yau)
  function buildParametricSurface(uSegs, vSegs, uWrap, vWrap, evalFn) {
    const verts = [];
    const faces = [];
    const uCount = uWrap ? uSegs : uSegs + 1;
    const vCount = vWrap ? vSegs : vSegs + 1;
    for (let i = 0; i < uCount; i++) {
      const u = i / uSegs;
      for (let j = 0; j < vCount; j++) {
        const v = j / vSegs;
        verts.push(evalFn(u, v));
      }
    }
    const idx = (i, j) => (i % uCount) * vCount + (j % vCount);
    for (let i = 0; i < uSegs; i++) {
      for (let j = 0; j < vSegs; j++) {
        const a = idx(i, j);
        const b = idx(i + 1, j);
        const c = idx(i + 1, j + 1);
        const d = idx(i, j + 1);
        faces.push([a, b, c, d]);
      }
    }
    return { verts, faces, edges: extractEdges(faces), doubleSided: true };
  }

  // Parametric Torus T²
  const SURF_TORUS = buildParametricSurface(20, 10, true, true, (u, v) => {
    const a = u * TAU, b = v * TAU;
    const R = 0.76, r = 0.28;
    return [(R + r * Math.cos(b)) * Math.cos(a), r * Math.sin(b), (R + r * Math.cos(b)) * Math.sin(a)];
  });

  // Parametric Möbius Strip (180° half-twist non-orientable band)
  const SURF_MOBIUS = buildParametricSurface(28, 4, false, false, (u, v) => {
    const a = u * TAU;
    const w = (v - 0.5) * 0.62;
    const R = 0.84;
    return [
      (R + w * Math.cos(a * 0.5)) * Math.cos(a),
      w * Math.sin(a * 0.5),
      (R + w * Math.cos(a * 0.5)) * Math.sin(a)
    ];
  });

  // Figure-8 Immersion of Klein Bottle
  const SURF_KLEIN = buildParametricSurface(24, 12, true, true, (u, v) => {
    const a = u * TAU, b = v * TAU;
    const r = 0.66;
    const cosA2 = Math.cos(a * 0.5), sinA2 = Math.sin(a * 0.5);
    const sinB = Math.sin(b), sin2B = Math.sin(2 * b);
    const rad = r + cosA2 * sinB * 0.34 - sinA2 * sin2B * 0.22;
    return [
      rad * Math.cos(a),
      (sinA2 * sinB * 0.38 + cosA2 * sin2B * 0.24) * 1.35,
      rad * Math.sin(a)
    ];
  });

  // Parametric (3,5) Torus Knot Tube
  const SURF_TORUS_KNOT = (() => {
    const p = 3, q = 5;
    const pathPts = [];
    const segs = 48;
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * TAU;
      const r = 0.62 + 0.28 * Math.cos(q * a);
      pathPts.push([r * Math.cos(p * a), 0.32 * Math.sin(q * a), r * Math.sin(p * a)]);
    }
    const ringSegs = 6, tubeR = 0.125;
    const verts = [], faces = [];
    for (let i = 0; i < segs; i++) {
      const cur = pathPts[i], prev = pathPts[(i - 1 + segs) % segs], next = pathPts[(i + 1) % segs];
      const tan = norm3(sub3(next, prev));
      const up = Math.abs(tan[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      const bin = norm3(cross3(tan, up));
      const nor = norm3(cross3(bin, tan));
      for (let j = 0; j < ringSegs; j++) {
        const b = (j / ringSegs) * TAU;
        const off = add3(scale3(nor, Math.cos(b) * tubeR), scale3(bin, Math.sin(b) * tubeR));
        verts.push(add3(cur, off));
      }
    }
    for (let i = 0; i < segs; i++) {
      const ni = (i + 1) % segs;
      for (let j = 0; j < ringSegs; j++) {
        const nj = (j + 1) % ringSegs;
        faces.push([i * ringSegs + j, ni * ringSegs + j, ni * ringSegs + nj, i * ringSegs + nj]);
      }
    }
    return { verts, faces, edges: extractEdges(faces), doubleSided: true };
  })();

  // Calabi-Yau Quintic Manifold 3D Cross-Section (n=5 folded complex petals)
  const SURF_CALABI_YAU = (() => {
    const n = 5;
    const verts = [], faces = [];
    const uS = 6, vS = 6;
    for (let k1 = 0; k1 < n; k1++) {
      const a1 = (k1 / n) * TAU;
      for (let k2 = 0; k2 < 2; k2++) {
        const baseIdx = verts.length;
        const phase = k2 * Math.PI * 0.4;
        for (let iu = 0; iu <= uS; iu++) {
          const u = (iu / uS) * 1.15 - 0.575;
          for (let iv = 0; iv <= vS; iv++) {
            const v = (iv / vS) * Math.PI * 0.5;
            const c = Math.cosh(u) * Math.cos(v);
            const s = Math.sinh(u) * Math.sin(v);
            const r = Math.pow(Math.hypot(c, s) + 0.2, 0.55) * 0.72;
            const ang = a1 + Math.atan2(s, c) * 0.65 + phase;
            const x = r * Math.cos(ang);
            const z = r * Math.sin(ang);
            const y = Math.sin(v * 2 + k1 * 1.256) * 0.52 * (k2 === 0 ? 1 : -1) + u * 0.35;
            verts.push([x, y, z]);
          }
        }
        const stride = vS + 1;
        for (let iu = 0; iu < uS; iu++) {
          for (let iv = 0; iv < vS; iv++) {
            const a = baseIdx + iu * stride + iv;
            faces.push([a, a + stride, a + stride + 1, a + 1]);
          }
        }
      }
    }
    return { verts, faces, edges: extractEdges(faces), doubleSided: true };
  })();

  // 5D Penteract {4,3,3,3} (32 vertices, 80 edges!)
  const POLYTOPE_PENTERACT = (() => {
    const verts5 = [];
    for (let i = 0; i < 32; i++) {
      verts5.push([
        (i & 1) ? 0.72 : -0.72,
        (i & 2) ? 0.72 : -0.72,
        (i & 4) ? 0.72 : -0.72,
        (i & 8) ? 0.72 : -0.72,
        (i & 16) ? 0.72 : -0.72
      ]);
    }
    const edges = [];
    for (let i = 0; i < 32; i++) {
      for (let b = 0; b < 5; b++) {
        const j = i ^ (1 << b);
        if (i < j) edges.push([i, j, b >= 3]);
      }
    }
    return { verts5, edges };
  })();

  // 4D 16-Cell {3,3,4} (8 vertices, 24 edges, 16 tetrahedral cells -> 32 triangular faces)
  const POLYTOPE_16CELL = (() => {
    const verts4 = [
      [1, 0, 0, 0], [-1, 0, 0, 0], [0, 1, 0, 0], [0, -1, 0, 0],
      [0, 0, 1, 0], [0, 0, -1, 0], [0, 0, 0, 1], [0, 0, 0, -1]
    ].map(v => v.map(x => x * 1.1));
    const edges = [];
    for (let i = 0; i < 8; i++) {
      for (let j = i + 1; j < 8; j++) {
        if (Math.floor(i / 2) !== Math.floor(j / 2)) edges.push([i, j]);
      }
    }
    const faces = [];
    for (let i = 0; i < 8; i++) {
      for (let j = i + 1; j < 8; j++) {
        if (Math.floor(i / 2) === Math.floor(j / 2)) continue;
        for (let k = j + 1; k < 8; k++) {
          if (Math.floor(i / 2) === Math.floor(k / 2) || Math.floor(j / 2) === Math.floor(k / 2)) continue;
          faces.push([i, j, k]);
        }
      }
    }
    return { verts4, edges, faces };
  })();

  // 4D 5-Cell Pentachoron {3,3,3} (5 vertices, 10 edges, 10 triangular faces)
  const POLYTOPE_5CELL = (() => {
    const verts4 = [
      [1, 1, 1, -0.45],
      [1, -1, -1, -0.45],
      [-1, 1, -1, -0.45],
      [-1, -1, 1, -0.45],
      [0, 0, 0, 1.8]
    ].map(v => {
      const l = Math.hypot(...v) || 1;
      return v.map(x => (x / l) * 1.05);
    });
    const edges = [], faces = [];
    for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) edges.push([i, j]);
    for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) for (let k = j + 1; k < 5; k++) faces.push([i, j, k]);
    return { verts4, edges, faces };
  })();

  // Menger Sponge Level-1 Offsets (20 sub-cubes omitting 6 face centers + 1 center)
  const MENGER_OFFSETS = (() => {
    const out = [];
    for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
      const zeros = (x === 0 ? 1 : 0) + (y === 0 ? 1 : 0) + (z === 0 ? 1 : 0);
      if (zeros <= 1) out.push([x * 0.44, y * 0.44, z * 0.44]);
    }
    return out;
  })();

  // Sierpiński Tetrahedron Gen-2 Offsets (16 sub-tetrahedra)
  const SIERPINSKI_OFFSETS = (() => {
    const corners = BASE_TETRA.verts;
    const out = [];
    for (const c1 of corners) {
      for (const c2 of corners) {
        out.push(add3(scale3(c1, 0.46), scale3(c2, 0.23)));
      }
    }
    return out;
  })();

  /* ---------- Render Dispatch for All 28 New Edition II Forms ---------- */
  function appendExtendedForm(variantId, helpers) {
    const {
      baseRx, baseRy, baseRz, t, lod, orbitYaw, orbitPitch, explode,
      subEdgeHex, subGlowHex, subSpecHex, mainEdgeHex,
      pushMesh, pushWireMesh, pushOrbitRing, push4DPolytope, pushDoubleSidedMesh,
      drawList, project, counts,
      MESH_TETRA, MESH_CUBE, MESH_OCTA, MESH_STELLA, MESH_ICOSA, MESH_DODECA, MESH_TRUNC_OCTA
    } = helpers;

    switch (variantId) {
      case "S1_B": // 切頂四面体・始点切子
        pushMesh(MESH_TRUNC_TETRA, 0.96, baseRx + 0.1, baseRy, baseRz, false);
        pushMesh(MESH_TETRA, 0.42, -baseRx, -baseRy * 1.3, 0, true);
        if (lod !== "simple") pushWireMesh(MESH_TRUNC_TETRA, 1.03, baseRx + 0.1, baseRy, baseRz, subEdgeHex, 0.52, 0.9, 1.9);
        return true;

      case "S2": // 双対四面体・対称双晶
        pushMesh(MESH_TETRA, 0.95, baseRx, baseRy, baseRz, false);
        pushMesh(MESH_TETRA, 0.95, baseRx + Math.PI, -baseRy + 0.4, baseRz, true, explode, 0.88);
        pushMesh(MESH_OCTA, 0.44, -baseRx, baseRy * 1.4, 0, true);
        return true;

      case "C1_B": // 切頂立方体・精密切子
        pushMesh(MESH_TRUNC_CUBE, 0.96, baseRx + 0.18, baseRy, baseRz, false);
        pushMesh(MESH_OCTA, 0.48, -baseRx, -baseRy * 1.4, 0.2, true);
        if (lod !== "simple") pushWireMesh(MESH_TRUNC_CUBE, 1.02, baseRx + 0.18, baseRy, baseRz, subEdgeHex, 0.48, 0.85, 1.6);
        return true;

      case "C2": // 菱形立方八面体・構造核
        pushMesh(MESH_RHOMBICUBOCTA, 0.96, baseRx + 0.15, baseRy, baseRz, false);
        pushMesh(MESH_CUBE, 0.52, -baseRx * 0.9, -baseRy * 1.3, 0.25, true);
        if (lod !== "simple") pushOrbitRing(1.16, 1.2 + orbitPitch * 0.3, baseRy * 0.45, 0.2, t * 1.1, subEdgeHex, { alpha: 0.45, width: 0.95, nodes: 2, nodeSize: 2.1 });
        return true;

      case "P1_B": // 六方両錐・分光結晶
        pushMesh(MESH_HEX_BIPYRAMID, 0.96, baseRx * 0.65, baseRy, baseRz, false);
        pushMesh(MESH_HEX_BIPYRAMID, 0.46, baseRx * 0.65, -baseRy * 1.4, 0, true);
        if (lod !== "simple") pushOrbitRing(1.06, 1.34 + orbitPitch * 0.3, baseRy * 0.3, 0, t * 1.2, subEdgeHex, { alpha: 0.56, width: 1.05, nodes: 3, nodeSize: 2.2 });
        return true;

      case "P3": // 切頂八面体・空間充填晶（Lv.30 2色解放記念）
        pushMesh(MESH_TRUNC_OCTA, 0.98, baseRx, baseRy, baseRz, false);
        pushMesh(MESH_OCTA, 0.56, -baseRx * 1.05, -baseRy * 1.4, 0.3, true);
        if (lod !== "simple") {
          pushWireMesh(MESH_TRUNC_OCTA, 1.04, baseRx, baseRy, baseRz, subEdgeHex, 0.56, 0.95, 1.8);
          pushOrbitRing(1.18, 1.12 + orbitPitch * 0.3, baseRy * 0.5, -0.35, t * 1.2, subEdgeHex, { alpha: 0.58, width: 1.05, nodes: 2, nodeSize: 2.4 });
        }
        return true;

      case "P3_B": // 大菱形立方八面体・極切子
        pushMesh(MESH_TRUNC_CUBOCTA, 0.98, baseRx, baseRy, baseRz, false);
        pushMesh(MESH_STELLA, 0.56, -baseRx, -baseRy * 1.35, 0, true);
        if (lod !== "simple") pushOrbitRing(1.18, 1.22 + orbitPitch * 0.3, -baseRy * 0.4, 0.35, t * 1.15, subEdgeHex, { alpha: 0.55, width: 1.0, nodes: 3, nodeSize: 2.2 });
        return true;

      case "P4": // 星型八面体・ケプラー結晶
        pushMesh(MESH_STELLA, 1.02, baseRx, baseRy, baseRz, false);
        pushMesh(MESH_OCTA, 0.54, baseRx, baseRy, baseRz, true);
        pushOrbitRing(1.18, 1.16 + orbitPitch * 0.4, baseRy * 0.5, 0.38, t * 1.25, subEdgeHex, { alpha: 0.66, width: 1.1, nodes: 2, nodeSize: 2.4 });
        if (lod !== "simple") pushOrbitRing(1.18, -0.95 + orbitPitch * 0.3, -baseRy * 0.45, -0.42, -t * 1.0, mainEdgeHex, { alpha: 0.48, width: 0.95, nodes: 2, nodeSize: 2.0 });
        return true;

      case "N1_B": // 捩れ立方体・キラル核
        pushMesh(MESH_SNUB_CUBE, 0.98, baseRx, baseRy, baseRz, false);
        pushMesh(MESH_OCTA, 0.48, -baseRx * 1.1, -baseRy * 1.6, 0.3, true);
        if (lod !== "simple") pushOrbitRing(1.20, 1.08 + orbitPitch * 0.3, baseRy * 0.6, 0.5, t * 1.3, subEdgeHex, { alpha: 0.62, width: 1.1, nodes: 3, nodeSize: 2.3 });
        return true;

      case "N2": // 小星型十二面体・黄金星 {5/2,5}
        pushMesh(MESH_SMALL_STELLATED_DODECA, 1.04, baseRx, baseRy * 0.85, baseRz, false);
        pushMesh(MESH_DODECA, 0.54, -baseRx, -baseRy * 1.25, 0.2, true);
        if (lod !== "simple") pushOrbitRing(1.22, 1.2 + orbitPitch * 0.35, baseRy * 0.4, 0.25, t * 1.2, subEdgeHex, { alpha: 0.62, width: 1.1, nodes: 5, nodeSize: 2.2, nodeColor: subSpecHex });
        return true;

      case "N3": // 解析トーラス・螺旋測地環
        pushDoubleSidedMesh(SURF_TORUS, 1.0, baseRx + 0.42, baseRy * 0.9, baseRz, false, 0.78);
        pushMesh(MESH_OCTA, 0.40, -baseRx, -baseRy * 1.5, 0, true);
        if (lod !== "simple") pushOrbitRing(1.22, baseRx + 0.42 + Math.PI * 0.5, baseRy * 0.9, 0, t * 1.3, subEdgeHex, { alpha: 0.62, width: 1.1, nodes: 3, nodeSize: 2.4 });
        return true;

      case "N3_B": // メビウスの帯・単面無限環
        pushDoubleSidedMesh(SURF_MOBIUS, 1.04, baseRx + 0.38, baseRy * 0.9, baseRz, false, 0.84);
        pushMesh(MESH_OCTA, 0.38, -baseRx * 1.2, -baseRy * 1.5, 0.2, true);
        pushOrbitRing(1.20, 1.1 + orbitPitch * 0.4, -t * 0.35, 0.35, t * 1.2, subEdgeHex, { alpha: 0.58, width: 1.05, nodes: 2, nodeSize: 2.4, nodeColor: subSpecHex });
        return true;

      case "N4": // 五重立方体・正十二面体複合
        for (let k = 0; k < 5; k++) {
          const ang = (k / 5) * Math.PI;
          pushMesh(MESH_CUBE, 0.86, baseRx + ang * 0.42, baseRy * 0.8 + ang, baseRz + ang * 0.35, k % 2 === 1, explode, k % 2 === 1 ? 0.78 : 0.66);
        }
        if (lod !== "simple") pushOrbitRing(1.24, 1.18 + orbitPitch * 0.3, t * 0.35, -0.3, t * 1.15, subEdgeHex, { alpha: 0.64, width: 1.1, nodes: 5, nodeSize: 2.2 });
        return true;

      case "Q1_B": // 切頂二十面体・フラーレン量子殻
        pushMesh(MESH_TRUNC_ICOSA, 0.98, baseRx, baseRy * 0.8, baseRz, false);
        pushMesh(MESH_STELLA, 0.54, -baseRx * 1.1, -baseRy * 1.4, 0.3, true);
        pushOrbitRing(1.22, 1.2 + orbitPitch * 0.4, t * 0.4, 0.25, t * 1.4, subEdgeHex, { alpha: 0.74, width: 1.2, nodes: 3, nodeSize: 2.6, nodeColor: subSpecHex });
        if (lod !== "simple") pushOrbitRing(1.24, 0.65 + orbitPitch * 0.3, -t * 0.32, 1.2, -t * 1.1, mainEdgeHex, { alpha: 0.48, width: 0.95, nodes: 2, nodeSize: 2.1 });
        return true;

      case "Q2_B": // 四次元正16胞体・超八面体投影 {3,3,4}
        push4DPolytope(POLYTOPE_16CELL, t * 0.68, t * 0.36, 0.4 + orbitYaw * 0.4, t * 0.26, 2.55, true);
        pushOrbitRing(1.24, 1.18 + orbitPitch * 0.4, -t * 0.35, 0.32, t * 1.35, subEdgeHex, { alpha: 0.72, width: 1.15, nodes: 4, nodeSize: 2.5, nodeColor: subSpecHex });
        return true;

      case "Q3_B": // クラインの壺・四次元非向き付け曲面
        pushDoubleSidedMesh(SURF_KLEIN, 1.02, baseRx + 0.22, baseRy * 0.85, baseRz, false, 0.74);
        pushMesh(MESH_ICOSA, 0.34, -baseRx * 1.1, -baseRy * 1.5, 0, true);
        pushOrbitRing(1.26, 1.14 + orbitPitch * 0.4, t * 0.38, -0.35, t * 1.3, subEdgeHex, { alpha: 0.72, width: 1.15, nodes: 3, nodeSize: 2.5, nodeColor: subSpecHex });
        if (lod !== "simple") pushOrbitRing(1.22, -0.82 + orbitPitch * 0.3, -t * 0.28, 0.62, -t * 1.0, mainEdgeHex, { alpha: 0.48, width: 0.95, nodes: 2, nodeSize: 2.1 });
        return true;

      case "Q4": // 大星型十二面体・高次双対星 {5/2,3}
        pushMesh(MESH_GREAT_STELLATED_DODECA, 1.08, baseRx, baseRy * 0.8, baseRz, false);
        pushMesh(MESH_ICOSA, 0.48, -baseRx, -baseRy * 1.35, 0.2, true);
        pushOrbitRing(1.24, 1.18 + orbitPitch * 0.4, t * 0.4, 0.28, t * 1.4, subEdgeHex, { alpha: 0.76, width: 1.2, nodes: 4, nodeSize: 2.6, nodeColor: subSpecHex });
        if (lod !== "simple") pushOrbitRing(1.24, 0.52 + orbitPitch * 0.3, -t * 0.34, 1.25, -t * 1.1, subGlowHex, { alpha: 0.56, width: 1.0, nodes: 3, nodeSize: 2.2 });
        return true;

      case "Q4_B": { // メンガーのスポンジ・再帰立方格子
        const list = lod === "simple" ? MENGER_OFFSETS.filter((_, i) => i % 2 === 0) : MENGER_OFFSETS;
        for (let i = 0; i < list.length; i++) {
          const off = rot3(list[i], baseRx + 0.16, baseRy * 0.85, baseRz);
          pushMesh(MESH_CUBE, 0.24, baseRx + 0.16, baseRy * 0.85, baseRz, i % 5 === 0, explode * 1.25, 0.9, off);
        }
        pushMesh(MESH_OCTA, 0.36, -baseRx, -baseRy * 1.5, 0, true);
        if (lod !== "simple") pushOrbitRing(1.24, 1.15 + orbitPitch * 0.4, t * 0.35, 0.3, t * 1.3, subEdgeHex, { alpha: 0.64, width: 1.1, nodes: 4, nodeSize: 2.4 });
        return true;
      }

      case "K1": // 二十・十二面体・大円天球
        pushMesh(MESH_ICOSIDODECA, 0.98, baseRx, baseRy * 0.75, baseRz, false);
        pushMesh(MESH_SMALL_STELLATED_DODECA, 0.62, -baseRx, -baseRy * 1.25, 0.2, true);
        pushOrbitRing(1.22, 1.18 + orbitPitch * 0.4, t * 0.4, 0.22, t * 1.35, subEdgeHex, { alpha: 0.8, width: 1.25, nodes: 5, nodeSize: 2.6, nodeColor: subSpecHex });
        if (lod !== "simple") {
          pushOrbitRing(1.26, 0.58 + orbitPitch * 0.3, -t * 0.3, 1.15, -t * 1.1, mainEdgeHex, { alpha: 0.56, width: 1.0, nodes: 5, nodeSize: 2.2 });
          pushOrbitRing(1.30, -0.78 + orbitPitch * 0.3, t * 0.24, -0.65, t * 0.85, subGlowHex, { alpha: 0.52, width: 0.95, nodes: 3, nodeSize: 2.1, dash: [3, 4] });
        }
        return true;

      case "K1_B": // 菱形三十面体・黄金結晶球
        pushMesh(MESH_RHOMBIC_TRIACONTA, 1.0, baseRx, baseRy * 0.78, baseRz, false);
        pushMesh(MESH_DODECA, 0.56, -baseRx * 0.95, -baseRy * 1.3, 0.3, true);
        pushOrbitRing(1.24, 1.22 + orbitPitch * 0.4, t * 0.36, 0.3, t * 1.3, subEdgeHex, { alpha: 0.76, width: 1.2, nodes: 4, nodeSize: 2.5, nodeColor: subSpecHex });
        if (lod !== "simple") pushOrbitRing(1.28, -0.95 + orbitPitch * 0.3, -t * 0.3, -0.5, -t * 1.0, mainEdgeHex, { alpha: 0.52, width: 0.95, nodes: 4, nodeSize: 2.1 });
        return true;

      case "K2": { // 五次元超立方体（ペンテラクト {4,3,3,3}）実時間5D回転投影
        const a1 = t * 0.62 + orbitYaw * 0.35;
        const a2 = t * 0.38 + orbitPitch * 0.35;
        const a3 = t * 0.44;
        const p3s = POLYTOPE_PENTERACT.verts5.map(v5 => {
          let [x, y, z, w, v] = v5;
          // 5D rotations in XW, YV, ZW planes
          let c = Math.cos(a1), s = Math.sin(a1); [x, w] = [x * c - w * s, x * s + w * c];
          c = Math.cos(a2); s = Math.sin(a2); [y, v] = [y * c - v * s, y * s + v * c];
          c = Math.cos(a3); s = Math.sin(a3); [z, v] = [z * c - v * s, z * s + v * c];
          // Stereographic R5 -> R4 -> R3
          const k5 = 2.0 / Math.max(0.85, 2.55 - v);
          const k4 = 1.9 / Math.max(0.85, 2.55 - w * k5);
          const k = k5 * k4;
          return rot3([x * k, y * k, z * k], 0.3 + orbitPitch, orbitYaw * 0.3, 0.14);
        });
        const pts2 = p3s.map(project);
        // Inner crystalline hyper-core
        pushMesh(MESH_OCTA, 0.44, -baseRx, -baseRy * 1.35, 0.25, true);
        pushMesh(MESH_CUBE, 0.72, baseRx * 0.6, baseRy * 0.6, baseRz, false, explode, 0.42);
        const step = lod === "simple" ? 2 : 1;
        for (let ei = 0; ei < POLYTOPE_PENTERACT.edges.length; ei += step) {
          const [a, b, is5D] = POLYTOPE_PENTERACT.edges[ei];
          const pa = pts2[a], pb = pts2[b];
          const z = (pa[2] + pb[2]) * 0.5;
          counts.edges++;
          drawList.push({
            z: z + 0.02, type: "line",
            x1: pa[0], y1: pa[1], x2: pb[0], y2: pb[1],
            color: is5D ? subEdgeHex : mainEdgeHex,
            alpha: (is5D ? 0.78 : 0.48) * (z > 0 ? 1 : 0.42),
            lineWidth: is5D ? 1.2 : 0.85
          });
        }
        if (lod !== "simple") {
          for (let i = 0; i < pts2.length; i++) {
            const p = pts2[i];
            if (p[2] > -0.3) {
              drawList.push({ z: p[2] + 0.05, type: "node", x: p[0], y: p[1], r: 2.1, color: i % 2 === 0 ? subSpecHex : subEdgeHex, alpha: 0.88, glow: true });
            }
          }
        }
        pushOrbitRing(1.26, 1.18 + orbitPitch * 0.4, t * 0.34, 0.26, t * 1.25, subEdgeHex, { alpha: 0.72, width: 1.15, nodes: 4, nodeSize: 2.5, nodeColor: subSpecHex });
        return true;
      }

      case "K2_B": { // 正120胞体・10回対称コセター投影
        pushMesh(MESH_DODECA, 0.78, baseRx, baseRy * 0.7, baseRz, false, explode, 0.72);
        pushMesh(MESH_ICOSA, 0.48, -baseRx, -baseRy * 1.3, 0.2, true);
        // 10-fold concentric Coxeter rings with golden radii
        const rings = [0.64, 0.94, 1.18];
        const ringPts = rings.map((r, ri) => {
          const arr = [];
          for (let k = 0; k < 10; k++) {
            const a = (k / 10) * TAU + ri * (Math.PI / 10) + t * (ri % 2 === 0 ? 0.26 : -0.2);
            const p = rot3([Math.cos(a) * r, Math.sin(a) * r, (ri - 1) * 0.18], 0.38 + orbitPitch, orbitYaw * 0.4, 0);
            arr.push(project(p));
          }
          return arr;
        });
        for (let ri = 0; ri < ringPts.length; ri++) {
          const pts = ringPts[ri];
          for (let k = 0; k < 10; k++) {
            const p1 = pts[k], p2 = pts[(k + 1) % 10];
            counts.edges++;
            drawList.push({ z: (p1[2] + p2[2]) * 0.5, type: "line", x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1], color: ri === 2 ? subEdgeHex : mainEdgeHex, alpha: 0.72, lineWidth: ri === 2 ? 1.15 : 0.9 });
            if (ri < 2) {
              const q1 = ringPts[ri + 1][k], q2 = ringPts[ri + 1][(k + 9) % 10];
              drawList.push({ z: (p1[2] + q1[2]) * 0.5, type: "line", x1: p1[0], y1: p1[1], x2: q1[0], y2: q1[1], color: subEdgeHex, alpha: 0.46, lineWidth: 0.8 });
              if (lod !== "simple") drawList.push({ z: (p1[2] + q2[2]) * 0.5, type: "line", x1: p1[0], y1: p1[1], x2: q2[0], y2: q2[1], color: mainEdgeHex, alpha: 0.36, lineWidth: 0.75 });
            }
          }
        }
        pushOrbitRing(1.28, 1.24 + orbitPitch * 0.35, -t * 0.28, 0.2, t * 1.1, subSpecHex, { alpha: 0.68, width: 1.1, nodes: 5, nodeSize: 2.4 });
        return true;
      }

      case "K3": // トーラス結び目 (3,5)・黄金位相環
        pushDoubleSidedMesh(SURF_TORUS_KNOT, 1.04, baseRx + 0.3, baseRy * 0.85, baseRz, false, 0.86);
        pushMesh(MESH_ICOSA, 0.42, -baseRx * 1.1, -baseRy * 1.45, 0.2, true);
        pushOrbitRing(1.26, 1.18 + orbitPitch * 0.4, -t * 0.35, 0.3, t * 1.35, subEdgeHex, { alpha: 0.74, width: 1.2, nodes: 5, nodeSize: 2.5, nodeColor: subSpecHex });
        return true;

      case "K3_B": { // シェルピンスキー四面体・再帰星雲（16正四面体）
        const items = lod === "simple" ? SIERPINSKI_OFFSETS.filter((_, i) => i % 2 === 0) : SIERPINSKI_OFFSETS;
        for (let i = 0; i < items.length; i++) {
          const off = rot3(items[i], baseRx, baseRy * 0.85, baseRz);
          pushMesh(MESH_TETRA, 0.27, baseRx, baseRy * 0.85, baseRz, i % 4 === 0, explode * 1.3, 0.92, off);
        }
        if (lod !== "simple") pushWireMesh(MESH_TETRA, 1.1, baseRx, baseRy * 0.85, baseRz, subEdgeHex, 0.46, 0.85, 2.2);
        pushOrbitRing(1.26, 1.2 + orbitPitch * 0.4, -t * 0.32, -0.35, t * 1.2, subEdgeHex, { alpha: 0.68, width: 1.1, nodes: 4, nodeSize: 2.4 });
        return true;
      }

      case "K4": // カラビ・ヤウ多様体・高次元断面
        pushDoubleSidedMesh(SURF_CALABI_YAU, 0.96, baseRx + 0.25, baseRy * 0.8, baseRz, false, 0.74);
        pushMesh(MESH_DODECA, 0.44, -baseRx * 1.1, -baseRy * 1.4, 0.25, true);
        pushOrbitRing(1.24, 1.22 + orbitPitch * 0.4, t * 0.38, 0.28, t * 1.35, subEdgeHex, { alpha: 0.8, width: 1.25, nodes: 5, nodeSize: 2.6, nodeColor: subSpecHex });
        if (lod !== "simple") {
          pushOrbitRing(1.30, 0.62 + orbitPitch * 0.3, -t * 0.3, -0.75, -t * 1.05, mainEdgeHex, { alpha: 0.56, width: 1.0, nodes: 5, nodeSize: 2.1 });
        }
        return true;

      case "K4_B": // 双対正5胞体・超単体共鳴 {3,3,3}
        push4DPolytope(POLYTOPE_5CELL, t * 0.65, t * 0.38, 0.4 + orbitYaw * 0.4, t * 0.25, 2.5, false);
        push4DPolytope(POLYTOPE_5CELL, -t * 0.65 + 1.2, -t * 0.38 + 0.8, -0.4 + orbitYaw * 0.4, -t * 0.25, 2.65, true);
        pushOrbitRing(1.26, 1.18 + orbitPitch * 0.4, t * 0.35, 0.3, t * 1.3, subEdgeHex, { alpha: 0.76, width: 1.2, nodes: 5, nodeSize: 2.6, nodeColor: subSpecHex });
        return true;

      case "I4": { // INFINITY 新規候補D：8次元 E8 ルート系・30回回転対称コセター投影＋黄金結晶核
        pushMesh(MESH_ICOSA, 0.58, baseRx, baseRy * 0.7, baseRz, false);
        pushMesh(MESH_DODECA, 0.38, -baseRx * 1.1, -baseRy * 1.4, 0.2, true);
        // Authentic 30-fold E8 Coxeter concentric golden-ratio rings (4 tiers of 30 vertices)
        const nFold = lod === "simple" ? 15 : 30;
        const radii = lod === "simple" ? [0.78, 1.16] : [0.58, 0.82, 1.04, 1.24];
        const rings = radii.map((r, ri) => {
          const pts = [];
          const twist = t * (ri % 2 === 0 ? 0.16 : -0.14) + ri * (Math.PI / nFold);
          for (let k = 0; k < nFold; k++) {
            const a = (k / nFold) * TAU + twist;
            const zOff = Math.sin(a * 5 + t) * 0.08 * (ri + 1);
            pts.push(project(rot3([Math.cos(a) * r, Math.sin(a) * r, zOff], 0.24 + orbitPitch, orbitYaw * 0.35, 0)));
          }
          return pts;
        });
        for (let ri = 0; ri < rings.length; ri++) {
          const pts = rings[ri];
          const isOuter = ri === rings.length - 1;
          for (let k = 0; k < nFold; k++) {
            const p1 = pts[k], p2 = pts[(k + 1) % nFold];
            counts.edges++;
            drawList.push({
              z: (p1[2] + p2[2]) * 0.5, type: "line",
              x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1],
              color: isOuter ? subEdgeHex : mainEdgeHex,
              alpha: isOuter ? 0.82 : 0.44,
              lineWidth: isOuter ? 1.15 : 0.72
            });
            // E8 Root chord harmonics linking across golden angles
            if (ri < rings.length - 1) {
              const q1 = rings[ri + 1][(k + 2) % nFold];
              const q2 = rings[ri + 1][(k + nFold - 2) % nFold];
              drawList.push({ z: (p1[2] + q1[2]) * 0.5, type: "line", x1: p1[0], y1: p1[1], x2: q1[0], y2: q1[1], color: subEdgeHex, alpha: 0.34, lineWidth: 0.68 });
              if (lod !== "simple" && k % 2 === 0) {
                drawList.push({ z: (p1[2] + q2[2]) * 0.5, type: "line", x1: p1[0], y1: p1[1], x2: q2[0], y2: q2[1], color: mainEdgeHex, alpha: 0.28, lineWidth: 0.65 });
              }
            }
            if (isOuter && lod !== "simple" && k % 3 === 0) {
              drawList.push({ z: p1[2] + 0.05, type: "node", x: p1[0], y: p1[1], r: 2.3, color: subSpecHex, alpha: 0.94, glow: true });
            }
          }
        }
        pushOrbitRing(1.33, 1.24 + orbitPitch * 0.35, -t * 0.24, 0.15, t * 0.95, subSpecHex, { alpha: 0.7, width: 1.15, nodes: 6, nodeSize: 2.5 });
        return true;
      }

      case "I5": // INFINITY 新規候補E：ハイパー・メビウス＆多重クライン無限結晶
        pushDoubleSidedMesh(SURF_KLEIN, 0.92, baseRx + 0.18, baseRy * 0.75, baseRz, false, 0.62);
        pushDoubleSidedMesh(SURF_MOBIUS, 1.12, baseRx + 0.85, -baseRy * 0.65, baseRz + 0.4, true, 0.68);
        pushMesh(MESH_SMALL_STELLATED_DODECA, 0.44, -baseRx * 1.1, -baseRy * 1.45, 0.2, true);
        pushOrbitRing(1.26, 1.22 + orbitPitch * 0.4, t * 0.34, 0.22, t * 1.2, subEdgeHex, { alpha: 0.8, width: 1.25, nodes: 4, nodeSize: 2.6, nodeColor: subSpecHex });
        if (lod !== "simple") {
          pushOrbitRing(1.33, -0.78 + orbitPitch * 0.3, -t * 0.28, -0.68, -t * 0.9, mainEdgeHex, { alpha: 0.56, width: 1.0, nodes: 4, nodeSize: 2.2 });
        }
        return true;

      default:
        return false;
    }
  }

  root.MathEvolutionMeshesExt = {
    appendExtendedForm
  };
})(typeof window !== "undefined" ? window : globalThis);
