/* ============================================================================
   Math Practice — MATHEMATICAL INTELLIGENCE
   Evolution Design Project — Edition II (2027)
   File: ui/evolution-data.js
   Role: Authoritative specification data for 21 progression levels (every 5 Lv)
         and 39 distinct mathematical forms (base 21 + 18 variants, preserving
         ALL Edition I forms including QUANTUM Q1-Q3 and INFINITY I1-I3),
         plus 17 colors, 6 materials, 7 dual-color presets, and 7 cinematics.
         All thresholds are provisional; runtime/growth-config.js is untouched.
   ============================================================================ */
(function (root) {
  "use strict";

  const MATH_CATEGORIES = [
    { id: "all", label: "すべての構造" },
    { id: "platonic", label: "正多面体" },
    { id: "archimedean", label: "半正・切頂多面体" },
    { id: "dual_compound", label: "双対・複合多面体" },
    { id: "stellated", label: "星型多面体" },
    { id: "fractal", label: "フラクタル" },
    { id: "golden", label: "黄金比" },
    { id: "topology", label: "トーラス・メビウス・クライン" },
    { id: "higher_dim", label: "高次元・正多胞体・ホップ束" }
  ];

  const LEVEL_BANDS = [
    { id: "all", label: "すべて", min: 1, max: 100 },
    { id: "seed_core", label: "Lv.1–19 (SEED·CORE)", min: 1, max: 19 },
    { id: "prism", label: "Lv.20–39 (PRISM)", min: 20, max: 39 },
    { id: "nexus", label: "Lv.40–59 (NEXUS)", min: 40, max: 59 },
    { id: "quantum", label: "Lv.60–79 (QUANTUM)", min: 60, max: 79 },
    { id: "cosmos", label: "Lv.80–99 (COSMOS)", min: 80, max: 99 },
    { id: "infinity", label: "Lv.100 (INFINITY)", min: 100, max: 100 },
    { id: "favorites", label: "お気に入り", min: 1, max: 100 }
  ];

  /* 21 Progression Stages (5-level cadence from Lv.1 to Lv.100)
     Each stage has 1 base form + optional derived forms -> 39 forms total.
     ALL Edition I variants (S1, C1, P1, P2, N1, Q1, Q2, Q3, I1, I2, I3) preserved! */
  const STAGES = [
    {
      id: "SEED_I",
      legacyId: "SEED",
      index: 1,
      tierGroup: "SEED",
      name: "SEED I",
      jp: "原点・正四面体結晶",
      levelRange: "Lv.1–4",
      minLevel: 1,
      maxLevel: 4,
      defaultVariant: "S1",
      variants: [
        {
          id: "S1",
          kind: "base",
          name: "正四面体・原点結晶",
          code: "Regular Tetrahedron {3,3}",
          mathCategory: "platonic",
          mathTags: ["正多面体"],
          summary: "最小の3次元正多面体。透明な4枚の正三角形結晶の中に精密な原点核と面取り稜線が輝く始まりの造形。",
          mathNote: "正三角形4面・6辺・4頂点から成る最小の自己双対正多面体。オイラー標数 V−E+F=2 の出発点。"
        },
        {
          id: "S1_B",
          kind: "variant",
          name: "派生：切頂四面体・始点切子",
          code: "Truncated Tetrahedron t{3,3}",
          mathCategory: "archimedean",
          mathTags: ["切頂多面体", "半正多面体"],
          summary: "正四面体の4頂点を黄金比バランスで切り落とした8面切子結晶。初期レベルでも宝石的な精密感を持つ。",
          mathNote: "正四面体の頂点を1/3位置で切頂した半正多面体。正六角形4面と正三角形4面で構成。"
        }
      ]
    },
    {
      id: "SEED_II",
      index: 2,
      tierGroup: "SEED",
      name: "SEED II",
      jp: "対称双晶・双対四面体",
      levelRange: "Lv.5–9",
      minLevel: 5,
      maxLevel: 9,
      defaultVariant: "S2",
      variants: [
        {
          id: "S2",
          kind: "base",
          name: "双対四面体・対称双晶",
          code: "Dual Tetrahedron Twin",
          mathCategory: "dual_compound",
          mathTags: ["双対多面体", "正多面体"],
          summary: "2つの正四面体が点対称に重なり合い、中心に澄んだ正八面体の交差核を結ぶ双晶構造。",
          mathNote: "正四面体とその双対反転体を重ねると、共通交差領域に正八面体が自然発生する対称性。"
        }
      ]
    },
    {
      id: "CORE_I",
      legacyId: "CORE",
      index: 3,
      tierGroup: "CORE",
      name: "CORE I",
      jp: "立体形成・立方体双対核",
      levelRange: "Lv.10–14",
      minLevel: 10,
      maxLevel: 14,
      defaultVariant: "C1",
      variants: [
        {
          id: "C1",
          kind: "base",
          name: "立方体・内接双対核",
          code: "Hexahedron {4,3} + Dual Core",
          mathCategory: "platonic",
          mathTags: ["正多面体", "双対多面体"],
          summary: "端正な立方体結晶の中に、逆位相で回転する双対正八面体コアが浮かぶ安定構造。",
          mathNote: "立方体の6面の中心を結ぶと正八面体が生まれる双対関係（{4,3} ↔ {3,4}）を視覚化。"
        },
        {
          id: "C1_B",
          kind: "variant",
          name: "派生：切頂立方体・精密切子",
          code: "Truncated Cube t{4,3}",
          mathCategory: "archimedean",
          mathTags: ["切頂多面体", "半正多面体"],
          summary: "立方体の8頂点を鋭く面取りし、正八角形と正三角形が光を多方向へ反射する精密カット。",
          mathNote: "正八角形6面・正三角形8面の計14面を持つアルキメデス立体。面取り光学反射が際立つ。"
        }
      ]
    },
    {
      id: "CORE_II",
      index: 4,
      tierGroup: "CORE",
      name: "CORE II",
      jp: "多面形成・菱形立方八面体",
      levelRange: "Lv.15–19",
      minLevel: 15,
      maxLevel: 19,
      defaultVariant: "C2",
      variants: [
        {
          id: "C2",
          kind: "base",
          name: "菱形立方八面体・構造核",
          code: "Rhombicuboctahedron (26-Facet)",
          mathCategory: "archimedean",
          mathTags: ["半正多面体"],
          summary: "18枚の正方形と8枚の正三角形が球面状に調和する26面半正多面体。知的な機械美を備えた中核構造。",
          mathNote: "24頂点・48辺・26面を持つアルキメデス立体。立方体・正八面体双方の対称軸を併せ持つ。"
        }
      ]
    },
    {
      id: "PRISM_I",
      index: 5,
      tierGroup: "PRISM",
      name: "PRISM I",
      jp: "結晶化・単結晶正八面体",
      levelRange: "Lv.20–24",
      minLevel: 20,
      maxLevel: 24,
      defaultVariant: "P1",
      variants: [
        {
          id: "P1",
          kind: "base",
          name: "単結晶・正八面体",
          code: "Regular Octahedron {3,4}",
          mathCategory: "platonic",
          mathTags: ["正多面体"],
          summary: "8枚の鋭利な結晶面と赤道分光軌道が澄んだ光を生む、純粋な単結晶プリズム。",
          mathNote: "正三角形8面・12辺・6頂点の正多面体。直交3軸に沿った完全な対称性を備える。"
        },
        {
          id: "P1_B",
          kind: "variant",
          name: "派生：六方両錐・分光結晶",
          code: "Hexagonal Bipyramid Crystal",
          mathCategory: "dual_compound",
          mathTags: ["双対多面体"],
          summary: "六角柱の双対である12面六方両錐。縦に伸びる端正なシルエットが水晶柱を思わせる。",
          mathNote: "正六角柱の双対多面体。12枚の二等辺三角形が6回回転対称で光を分光する。"
        }
      ]
    },
    {
      id: "PRISM_II",
      index: 6,
      tierGroup: "PRISM",
      name: "PRISM II",
      jp: "結晶融合・複合多面体",
      levelRange: "Lv.25–29",
      minLevel: 25,
      maxLevel: 29,
      defaultVariant: "P2",
      variants: [
        {
          id: "P2",
          kind: "base",
          name: "複合多面体・星型融合核",
          code: "Cuboctahedron + Stella Core",
          mathCategory: "dual_compound",
          mathTags: ["複合多面体", "半正多面体"],
          summary: "立方八面体の外殻に星型八面体の内部核が噛み合う複合結晶。面構造と稜線数が飛躍的に増加。",
          mathNote: "立方体と正八面体の中間体（14面立方八面体）と星型二重四面体の複合構造。"
        }
      ]
    },
    {
      id: "PRISM_III",
      index: 7,
      tierGroup: "PRISM",
      name: "PRISM III",
      jp: "空間充填・切頂八面体",
      levelRange: "Lv.30–34",
      minLevel: 30,
      maxLevel: 34,
      defaultVariant: "P3",
      variants: [
        {
          id: "P3",
          kind: "base",
          name: "切頂八面体・空間充填晶",
          code: "Truncated Octahedron (Kelvin Cell)",
          mathCategory: "archimedean",
          mathTags: ["切頂多面体", "半正多面体"],
          summary: "2色カスタマイズ解放（Lv.30）を象徴する14面ケルビン立体。外殻の六角面から2色目の内部核が鮮やかに透ける。",
          mathNote: "正方形6面・正六角形8面から成り、3次元空間を隙間なく単独充填できる唯一のアルキメデス立体。"
        },
        {
          id: "P3_B",
          kind: "variant",
          name: "派生：大菱形立方八面体・極切子",
          code: "Truncated Cuboctahedron",
          mathCategory: "archimedean",
          mathTags: ["切頂多面体", "半正多面体"],
          summary: "正方・六角・八角の3種多角形が織りなす緻密な多面体カットと二重分光軌道。",
          mathNote: "12正方形・8正六角形・6正八角形の計26面で構成される高対称の切頂半正多面体。"
        }
      ]
    },
    {
      id: "PRISM_IV",
      index: 8,
      tierGroup: "PRISM",
      name: "PRISM IV",
      jp: "星型結晶・ケプラーの星",
      levelRange: "Lv.35–39",
      minLevel: 35,
      maxLevel: 39,
      defaultVariant: "P4",
      variants: [
        {
          id: "P4",
          kind: "base",
          name: "星型八面体・ケプラー結晶",
          code: "Stella Octangula (Kepler Star)",
          mathCategory: "stellated",
          mathTags: ["星型多面体", "複合多面体"],
          summary: "8方向に鋭利な結晶峰が突き出す星型八面体。直交する二重軌道リングが星峰を貫く劇的シルエット。",
          mathNote: "正八面体の各面を延長して生まれる唯一の星型化（2つの正四面体の複合多面体）。"
        }
      ]
    },
    {
      id: "NEXUS_I",
      legacyId: "NEXUS",
      index: 9,
      tierGroup: "NEXUS",
      name: "NEXUS I",
      jp: "多層結合・菱形十二面体",
      levelRange: "Lv.40–44",
      minLevel: 40,
      maxLevel: 44,
      defaultVariant: "N1",
      variants: [
        {
          id: "N1",
          kind: "base",
          name: "菱形十二面体・多層結合",
          code: "Rhombic Dodecahedron Dual Cage",
          mathCategory: "dual_compound",
          mathTags: ["双対多面体", "複合多面体"],
          summary: "12枚の菱形外殻と逆回転する内接コア・直交測地環が深い奥行きを生む多層結合構造。",
          mathNote: "立方八面体の双対であるカタラン立体。12枚の合同菱形面が空間充填対称を描く。"
        },
        {
          id: "N1_B",
          kind: "variant",
          name: "派生：捩れ立方体・キラル核",
          code: "Snub Cube (Chiral 38-Facet)",
          mathCategory: "archimedean",
          mathTags: ["半正多面体"],
          summary: "わずかに捩れた螺旋配置を持つキラル半正多面体。回転対称のみで鏡像対称を持たない知的な異形。",
          mathNote: "正方形6面と正三角形32面の計38面から成るキラリティ（鏡像異性）を持つ半正多面体。"
        }
      ]
    },
    {
      id: "NEXUS_II",
      index: 10,
      tierGroup: "NEXUS",
      name: "NEXUS II",
      jp: "黄金星峰・小星型十二面体",
      levelRange: "Lv.45–49",
      minLevel: 45,
      maxLevel: 49,
      defaultVariant: "N2",
      variants: [
        {
          id: "N2",
          kind: "base",
          name: "小星型十二面体・黄金星",
          code: "Small Stellated Dodecahedron {5/2,5}",
          mathCategory: "stellated",
          mathTags: ["星型多面体", "黄金比"],
          summary: "正十二面体の12面すべてに黄金比の五角錐星峰が結晶化した、ケプラー・ポアンソ正多面体。",
          mathNote: "シュレーフリ記号 {5/2,5}。非凸正多面体（ケプラー・ポアンソ立体）の代表格で黄金比 φ が支配。"
        }
      ]
    },
    {
      id: "NEXUS_III",
      index: 11,
      tierGroup: "NEXUS",
      name: "NEXUS III",
      jp: "環状位相・黄金トーラス",
      levelRange: "Lv.50–54",
      minLevel: 50,
      maxLevel: 54,
      defaultVariant: "N3",
      variants: [
        {
          id: "N3",
          kind: "base",
          name: "解析トーラス・螺旋測地環",
          code: "Parametric Torus T² + Octa Core",
          mathCategory: "topology",
          mathTags: ["トーラス", "黄金比"],
          summary: "滑らかな位相曲面トーラスが多面体ファセットで彫刻され、中央の空洞に結晶核が浮遊する環状造形。",
          mathNote: "種数 g=1 の閉曲面 S¹×S¹。球面とは異なる位相不変量（オイラー標数 χ=0）を体現。"
        },
        {
          id: "N3_B",
          kind: "variant",
          name: "派生：メビウスの帯・単面無限環",
          code: "Möbius Strip Non-Orientable Band",
          mathCategory: "topology",
          mathTags: ["メビウスの帯"],
          summary: "表と裏の区別がない180度半捻りのメビウス曲面が中央結晶核を優美に包み込むトポロジー造形。",
          mathNote: "境界1本・面1つの非向き付け可能曲面。1周すると法線ベクトルが反転する位相幾何の象徴。"
        }
      ]
    },
    {
      id: "NEXUS_IV",
      index: 12,
      tierGroup: "NEXUS",
      name: "NEXUS IV",
      jp: "五重複合・五立方体結合",
      levelRange: "Lv.55–59",
      minLevel: 55,
      maxLevel: 59,
      defaultVariant: "N4",
      variants: [
        {
          id: "N4",
          kind: "base",
          name: "五重立方体・正十二面体複合",
          code: "Compound of Five Cubes (Ih Symmetry)",
          mathCategory: "dual_compound",
          mathTags: ["複合多面体", "黄金比"],
          summary: "5つの立方体が正十二面体の20頂点を共有しながら貫入する、圧巻の黄金比複合多面体。",
          mathNote: "正十二面体に内接する5つの立方体の複合体。正二十面体群 Ih の完全対称性を表現。"
        }
      ]
    },
    {
      id: "QUANTUM_I",
      legacyId: "QUANTUM",
      index: 13,
      tierGroup: "QUANTUM",
      name: "QUANTUM I",
      jp: "黄金双対・二十十二面体",
      levelRange: "Lv.60–64",
      minLevel: 60,
      maxLevel: 64,
      defaultVariant: "Q1",
      variants: [
        {
          id: "Q1",
          kind: "base",
          name: "既存候補A：正二十面体・正十二面体 双対複合",
          code: "Icosa-Dodeca Compound (φ-Symmetry)",
          mathCategory: "golden",
          mathTags: ["黄金比", "双対多面体", "正多面体"],
          summary: "黄金比 φ が支配する正二十面体の結晶外殻と、内部で逆位相回転する正十二面体コア・3重ケプラー軌道。",
          mathNote: "正二十面体 {3,5} と双対の正十二面体 {5,3} の複合構造。頂点座標すべてに黄金比 φ が現れる。"
        },
        {
          id: "Q1_B",
          kind: "variant",
          name: "派生：切頂二十面体・フラーレン量子殻",
          code: "Truncated Icosahedron t{3,5}",
          mathCategory: "archimedean",
          mathTags: ["切頂多面体", "黄金比"],
          summary: "60頂点・32面（12五角＋20六角）の精密フラーレン量子殻と内部星型核、二重共鳴軌道。",
          mathNote: "炭素C60分子と同型の切頂二十面体。五角形と六角形の調和が球面に極限まで近づく。"
        }
      ]
    },
    {
      id: "QUANTUM_II",
      index: 14,
      tierGroup: "QUANTUM",
      name: "QUANTUM II",
      jp: "四次元超立方体・テッセラクト",
      levelRange: "Lv.65–69",
      minLevel: 65,
      maxLevel: 69,
      defaultVariant: "Q2",
      variants: [
        {
          id: "Q2",
          kind: "base",
          name: "既存候補B：四次元超立方体（テッセラクト）投影",
          code: "4D Tesseract {4,3,3} → R³ Projection",
          mathCategory: "higher_dim",
          mathTags: ["高次元超立方体", "正多胞体"],
          summary: "16頂点・32辺・24面を持つ四次元超立方体をXW/YZ平面で実時間回転し三次元透視投影。内外立方体が呼吸するように反転連関。",
          mathNote: "4次元ユークリッド空間の正8胞体 {4,3,3}。4次元回転行列で W 軸深度を実時間投影。"
        },
        {
          id: "Q2_B",
          kind: "variant",
          name: "派生：四次元正16胞体・超八面体投影",
          code: "4D 16-Cell Orthoplex {3,3,4}",
          mathCategory: "higher_dim",
          mathTags: ["正多胞体", "双対多面体"],
          summary: "テッセラクトの4次元双対である正16胞体（8頂点・24辺・16正四面体胞）を鋭利な多面体結晶として投影。",
          mathNote: "正八面体の4次元一般化 {3,3,4}。テッセラクトと互いに双対関係を成す高次元正多胞体。"
        }
      ]
    },
    {
      id: "QUANTUM_III",
      index: 15,
      tierGroup: "QUANTUM",
      name: "QUANTUM III",
      jp: "天球軌道・位相曲面構造",
      levelRange: "Lv.70–74",
      minLevel: 70,
      maxLevel: 74,
      defaultVariant: "Q3",
      variants: [
        {
          id: "Q3",
          kind: "base",
          name: "既存候補C：多重多面体・天球軌道構造",
          code: "Poly-Astrolabe Geodesic Shell",
          mathCategory: "dual_compound",
          mathTags: ["複合多面体", "切頂多面体"],
          summary: "切頂八面体の精密切子コアと星型内殻を、3軸独立傾斜の測地線軌道と位相ノードが取り囲む数学観測器構造。",
          mathNote: "切頂八面体＋星型核に3軸独立の球面測地線軌道を組み合わせた多自由度幾何構造。"
        },
        {
          id: "Q3_B",
          kind: "variant",
          name: "派生：クラインの壺・四次元非向き付け曲面",
          code: "Klein Bottle Figure-8 Immersion",
          mathCategory: "topology",
          mathTags: ["クラインの壺", "高次元幾何構造"],
          summary: "4次元空間でのみ自己交差なく存在するクラインの壺を、流麗な8の字浸漬曲面として彫刻した幾何芸術。",
          mathNote: "境界も表裏もない閉じた非向き付け曲面（χ=0）。2つのメビウスの帯の境界を貼り合わせた構造。"
        }
      ]
    },
    {
      id: "QUANTUM_IV",
      index: 16,
      tierGroup: "QUANTUM",
      name: "QUANTUM IV",
      jp: "大星型十二面体・再帰格子",
      levelRange: "Lv.75–79",
      minLevel: 75,
      maxLevel: 79,
      defaultVariant: "Q4",
      variants: [
        {
          id: "Q4",
          kind: "base",
          name: "大星型十二面体・高次双対星",
          code: "Great Stellated Dodecahedron {5/2,3}",
          mathCategory: "stellated",
          mathTags: ["星型多面体", "黄金比"],
          summary: "20本の鋭利な黄金比三角錐が宇宙へ放射状に伸びる、ケプラー・ポアンソ立体最高峰の造形。",
          mathNote: "正二十面体の各面に三角錐を延長した {5/2,3}。20頂点が正十二面体の頂点と一致する黄金対称。"
        },
        {
          id: "Q4_B",
          kind: "variant",
          name: "派生：メンガーのスポンジ・再帰立方格子",
          code: "Menger Sponge Fractal (Level 1)",
          mathCategory: "fractal",
          mathTags: ["フラクタル"],
          summary: "20個の精密立方体が中央空洞を貫通しながら構成する自己相似フラクタル構造。空洞中心に光核が宿る。",
          mathNote: "ハウスドルフ次元 log(20)/log(3) ≈ 2.7268。体積が0へ収束し表面積が無限大へ発散する空間フラクタル。"
        }
      ]
    },
    {
      id: "COSMOS_I",
      index: 17,
      tierGroup: "COSMOS",
      name: "COSMOS I",
      jp: "黄金天球・二十十二面体",
      levelRange: "Lv.80–84",
      minLevel: 80,
      maxLevel: 84,
      defaultVariant: "K1",
      variants: [
        {
          id: "K1",
          kind: "base",
          name: "二十・十二面体・大円天球",
          code: "Icosidodecahedron + 6 Great Circles",
          mathCategory: "golden",
          mathTags: ["黄金比", "半正多面体"],
          summary: "6本の黄金大円が交差する32面二十・十二面体の天球外殻と、内部で逆回転する黄金星核の壮麗な宇宙構造。",
          mathNote: "30頂点・60辺が6つの正十角形大円を描く準正多面体。各辺と外接球半径が正確に黄金比 φ を成す。"
        },
        {
          id: "K1_B",
          kind: "variant",
          name: "派生：菱形三十面体・黄金結晶球",
          code: "Rhombic Triacontahedron (30 φ-Rhombi)",
          mathCategory: "golden",
          mathTags: ["双対多面体", "黄金比"],
          summary: "対角線比が完全に黄金比 1:φ となる30枚の菱形結晶が球面を覆う、気品ある黄金天球結晶。",
          mathNote: "二十・十二面体の双対カタラン立体。30面すべてが黄金菱形で構成され、準結晶の対称基盤でもある。"
        }
      ]
    },
    {
      id: "COSMOS_II",
      index: 18,
      tierGroup: "COSMOS",
      name: "COSMOS II",
      jp: "五次元超立方体・ペンテラクト",
      levelRange: "Lv.85–89",
      minLevel: 85,
      maxLevel: 89,
      defaultVariant: "K2",
      variants: [
        {
          id: "K2",
          kind: "base",
          name: "五次元超立方体（ペンテラクト）投影",
          code: "5D Penteract {4,3,3,3} → R³",
          mathCategory: "higher_dim",
          mathTags: ["高次元超立方体", "高次元幾何構造"],
          summary: "32頂点・80辺を持つ5次元超立方体をXW・YV二重回転で三次元空間へ透視投影。テッセラクトを超越する高次元深度。",
          mathNote: "5次元空間の超立方体（5-cube）。10個の4次元超立方体を胞として内包し、対称群の位数は3840。"
        },
        {
          id: "K2_B",
          kind: "variant",
          name: "派生：正120胞体・10回対称断面投影",
          code: "4D 120-Cell {5,3,3} Coxeter Projection",
          mathCategory: "higher_dim",
          mathTags: ["正多胞体", "黄金比"],
          summary: "120個の正十二面体から成る4次元正120胞体の10回回転対称コセター断面を多層結晶殻として投影。",
          mathNote: "4次元空間における正十二面体の拡張 {5,3,3}。600頂点・1200辺の荘厳な10回対称射影。"
        }
      ]
    },
    {
      id: "COSMOS_III",
      index: 19,
      tierGroup: "COSMOS",
      name: "COSMOS III",
      jp: "位相宇宙・トーラス結び目",
      levelRange: "Lv.90–94",
      minLevel: 90,
      maxLevel: 94,
      defaultVariant: "K3",
      variants: [
        {
          id: "K3",
          kind: "base",
          name: "トーラス結び目 (3,5)・黄金位相環",
          code: "Torus Knot (3,5) Tube + Icosa Core",
          mathCategory: "topology",
          mathTags: ["トーラス", "黄金比", "高次元幾何構造"],
          summary: "トーラス面を経度3回・緯度5回巻きつく連続結び目管状結晶が、内包された黄金二十面体核を護る位相宇宙。",
          mathNote: "互いに素な整数 (p,q)=(3,5) が生む素結び目。5回回転対称と連続トポロジーが融合した造形。"
        },
        {
          id: "K3_B",
          kind: "variant",
          name: "派生：シェルピンスキー四面体・再帰星雲",
          code: "Sierpiński Tetrix Fractal (Gen 2)",
          mathCategory: "fractal",
          mathTags: ["フラクタル", "正多面体"],
          summary: "16個の自己相似正四面体結晶が空間に精密浮遊しながら大四面体を構成する、次元2.0の空間フラクタル。",
          mathNote: "4^n 個の小四面体へ再帰分割される3次元シェルピンスキー四面体。ハウスドルフ次元 log(4)/log(2)=2。"
        }
      ]
    },
    {
      id: "COSMOS_IV",
      index: 20,
      tierGroup: "COSMOS",
      name: "COSMOS IV",
      jp: "高次元多様体・カラビ＝ヤウ",
      levelRange: "Lv.95–99",
      minLevel: 95,
      maxLevel: 99,
      defaultVariant: "K4",
      variants: [
        {
          id: "K4",
          kind: "base",
          name: "カラビ・ヤウ多様体・高次元断面",
          code: "Calabi-Yau Quintic Manifold (n=5)",
          mathCategory: "higher_dim",
          mathTags: ["高次元幾何構造", "黄金比"],
          summary: "複素多様体 z₁⁵+z₂⁵=1 の6次元構造を三次元へ射影した5葉折り畳み曲面と、逆位相の十二面体コア・4重軌道。",
          mathNote: "リッチ平坦ケーラー多様体の3次元断面射影。余剰次元の幾何学を象徴する現代数学の到達点。"
        },
        {
          id: "K4_B",
          kind: "variant",
          name: "派生：双対正5胞体・超単体共鳴",
          code: "4D 5-Cell Pentachoron {3,3,3} Dual",
          mathCategory: "higher_dim",
          mathTags: ["正多胞体", "双対多面体"],
          summary: "正四面体の4次元版である自己双対の正5胞体2基が4次元回転で共鳴し合う、原点SEED I の高次元昇華形。",
          mathNote: "4次元空間の最小正多胞体 {3,3,3}（5頂点・10辺・5正四面体胞）。Lv.1の原点とLv.95を繋ぐ円環構造。"
        }
      ]
    },
    {
      id: "INFINITY",
      index: 21,
      tierGroup: "INFINITY",
      name: "INFINITY",
      jp: "究極の数学的構造（Lv.100）",
      levelRange: "Lv.100",
      minLevel: 100,
      maxLevel: 100,
      defaultVariant: "I1",
      variants: [
        {
          id: "I1",
          kind: "base",
          name: "既存候補A：高次元 正24胞体 投影（自己双対）",
          code: "4D 24-Cell {3,4,3} Self-Dual Polytope",
          mathCategory: "higher_dim",
          mathTags: ["正多胞体", "高次元幾何構造"],
          summary: "四次元空間にのみ存在する自己双対の正24胞体（24頂点・96辺）を精緻に投影。16胞体内殻と二連子午線軌道が荘厳に調和。",
          mathNote: "全次元の中で4次元にのみ存在する例外的な自己双対正多胞体 {3,4,3}。"
        },
        {
          id: "I2",
          kind: "variant",
          name: "既存候補B：多重対称 フラクタル無限展開構造",
          code: "Golden Recursive Polyhedral Lattice",
          mathCategory: "fractal",
          mathTags: ["フラクタル", "黄金比"],
          summary: "中心核から黄金比スケールで自己相似多面体が三層へ無限展開する建築的フラクタル構造。12回対称光輪を備える。",
          mathNote: "黄金比縮小写像による多層自己相似結晶。多面体とフラクタルの無限秩序を統合。"
        },
        {
          id: "I3",
          kind: "variant",
          name: "既存候補C：正600胞体コア＆ホップ束 無限軌道",
          code: "600-Cell {3,3,5} + Hopf Torus Manifold",
          mathCategory: "higher_dim",
          mathTags: ["ホップ束", "正多胞体", "トーラス"],
          summary: "高次元正600胞体の12回対称投影を核に、四次元球面のホップ・ファイブレーションが描く無限曲面軌道が交差する究極造形。",
          mathNote: "3次元球面 S³ を円 S¹ の束として S² へ射影するホップ束（ビヤルソー円）と正600胞体の統合。"
        },
        {
          id: "I4",
          kind: "variant",
          name: "新規候補D：8次元 E8 ルート系・30回対称結晶",
          code: "8D E8 Lie Group Coxeter Plane + Core",
          mathCategory: "higher_dim",
          mathTags: ["高次元幾何構造", "黄金比"],
          summary: "8次元空間の最高対称構造 E8 ルート系をコセター平面へ30回回転対称投影し、中央に正二十面体結晶核を据えた荘厳な最高位造形。",
          mathNote: "8次元リー群 E8（240ルートベクトル）の30回対称コセター投影。黄金比の同心円環が完全調和を描く。"
        },
        {
          id: "I5",
          kind: "variant",
          name: "新規候補E：ハイパー・メビウス＆多重クライン無限結晶",
          code: "Hyper-Möbius Klein Infinity Manifold",
          mathCategory: "topology",
          mathTags: ["メビウスの帯", "クラインの壺", "高次元幾何構造"],
          summary: "直交する二重メビウス帯とクライン位相曲面が中心の双対黄金核を無限軌道で包摂する、トポロジー究極形。",
          mathNote: "非向き付け曲面（メビウス帯・クラインの壺）と黄金双対多面体を統合した無限連続位相構造。"
        }
      ]
    }
  ];

  /* Flatten all 39 forms with parent stage metadata for instant catalog filtering & lookup */
  const FORMS = [];
  for (const st of STAGES) {
    for (const v of st.variants) {
      FORMS.push({
        formId: v.id,
        stageId: st.id,
        stageIndex: st.index,
        stageName: st.name,
        tierGroup: st.tierGroup,
        levelRange: st.levelRange,
        minLevel: st.minLevel,
        maxLevel: st.maxLevel,
        kind: v.kind,
        name: v.name,
        code: v.code,
        mathCategory: v.mathCategory,
        mathTags: v.mathTags,
        summary: v.summary,
        mathNote: v.mathNote
      });
    }
  }

  /* 17 Curated Colors — preserved 100% intact from Edition I */
  const COLORS = [
    {
      id: "sapphire", tier: "STANDARD", tierJp: "通常カラー", name: "サファイア", en: "Sapphire",
      unlockLevel: 1, unlockLabel: "初期解放（Lv.1）",
      swatch: "linear-gradient(135deg, #93c5fd 0%, #2563eb 52%, #0f2557 100%)",
      palette: { highlight: "#dbeafe", light: "#60a5fa", mid: "#2563eb", deep: "#172554", shadow: "#08122e", edge: "#93c5fd", glow: "#3b82f6", spec: "#ffffff" },
      optical: { sheen: 0.62, depth: 0.72, dispersion: 0.08 }
    },
    {
      id: "emerald", tier: "STANDARD", tierJp: "通常カラー", name: "エメラルド", en: "Emerald",
      unlockLevel: 1, unlockLabel: "初期解放（Lv.1）",
      swatch: "linear-gradient(135deg, #a7f3d0 0%, #059669 52%, #064e3b 100%)",
      palette: { highlight: "#d1fae5", light: "#34d399", mid: "#059669", deep: "#064e3b", shadow: "#022c22", edge: "#6ee7b7", glow: "#10b981", spec: "#ecfdf5" },
      optical: { sheen: 0.60, depth: 0.74, dispersion: 0.08 }
    },
    {
      id: "ruby", tier: "STANDARD", tierJp: "通常カラー", name: "ルビー", en: "Ruby",
      unlockLevel: 5, unlockLabel: "Lv.5 で解放",
      swatch: "linear-gradient(135deg, #fecdd3 0%, #e11d48 52%, #4c0519 100%)",
      palette: { highlight: "#ffe4e6", light: "#fb7185", mid: "#e11d48", deep: "#881337", shadow: "#3b0618", edge: "#fda4af", glow: "#f43f5e", spec: "#fff1f2" },
      optical: { sheen: 0.65, depth: 0.76, dispersion: 0.10 }
    },
    {
      id: "amethyst", tier: "STANDARD", tierJp: "通常カラー", name: "アメジスト", en: "Amethyst",
      unlockLevel: 10, unlockLabel: "Lv.10 で解放",
      swatch: "linear-gradient(135deg, #e9d5ff 0%, #7c3aed 52%, #2e1065 100%)",
      palette: { highlight: "#f3e8ff", light: "#a78bfa", mid: "#7c3aed", deep: "#4c1d95", shadow: "#1e0b42", edge: "#c4b5fd", glow: "#8b5cf6", spec: "#faf5ff" },
      optical: { sheen: 0.64, depth: 0.78, dispersion: 0.12 }
    },
    {
      id: "amber", tier: "STANDARD", tierJp: "通常カラー", name: "アンバー", en: "Amber",
      unlockLevel: 15, unlockLabel: "Lv.15 で解放",
      swatch: "linear-gradient(135deg, #fef3c7 0%, #d97706 52%, #451a03 100%)",
      palette: { highlight: "#fef9c3", light: "#fbbf24", mid: "#d97706", deep: "#78350f", shadow: "#351404", edge: "#fcd34d", glow: "#f59e0b", spec: "#fffbeb" },
      optical: { sheen: 0.66, depth: 0.74, dispersion: 0.09 }
    },
    {
      id: "aqua", tier: "STANDARD", tierJp: "通常カラー", name: "アクア", en: "Aqua",
      unlockLevel: 20, unlockLabel: "Lv.20 で解放",
      swatch: "linear-gradient(135deg, #cffafe 0%, #0284c7 52%, #083344 100%)",
      palette: { highlight: "#e0f2fe", light: "#38bdf8", mid: "#0284c7", deep: "#0c4a6e", shadow: "#062538", edge: "#7dd3fc", glow: "#0ea5e9", spec: "#f0f9ff" },
      optical: { sheen: 0.68, depth: 0.70, dispersion: 0.12 }
    },
    {
      id: "aurora", tier: "ADVANCED", tierJp: "上級カラー", name: "オーロラ", en: "Aurora",
      unlockLevel: 35, unlockLabel: "Lv.35 で解放",
      swatch: "linear-gradient(135deg, #a7f3d0 0%, #38bdf8 45%, #818cf8 78%, #1e1b4b 100%)",
      palette: { highlight: "#ecfeff", light: "#5eead4", mid: "#0ea5e9", deep: "#312e81", shadow: "#0f172a", edge: "#99f6e4", glow: "#2dd4bf", spec: "#ffffff" },
      spectrum: ["#34d399", "#38bdf8", "#818cf8", "#2dd4bf"],
      optical: { sheen: 0.88, depth: 0.82, dispersion: 0.55, iridescent: true }
    },
    {
      id: "crimson", tier: "ADVANCED", tierJp: "上級カラー", name: "クリムゾン", en: "Crimson Sovereign",
      unlockLevel: 40, unlockLabel: "Lv.40 で解放",
      swatch: "linear-gradient(135deg, #fecaca 0%, #dc2626 42%, #7f1d1d 78%, #1c0508 100%)",
      palette: { highlight: "#fee2e2", light: "#ef4444", mid: "#b91c1c", deep: "#450a0a", shadow: "#190305", edge: "#fca5a5", glow: "#dc2626", spec: "#fff5f5" },
      spectrum: ["#fb7185", "#dc2626", "#991b1b", "#f97316"],
      optical: { sheen: 0.85, depth: 0.90, dispersion: 0.28, velvetCore: true }
    },
    {
      id: "platinum", tier: "ADVANCED", tierJp: "上級カラー", name: "プラチナ", en: "Platinum",
      unlockLevel: 45, unlockLabel: "Lv.45 で解放",
      swatch: "linear-gradient(135deg, #ffffff 0%, #e2e8f0 38%, #94a3b8 72%, #334155 100%)",
      palette: { highlight: "#ffffff", light: "#f1f5f9", mid: "#cbd5e1", deep: "#475569", shadow: "#1e293b", edge: "#ffffff", glow: "#e2e8f0", spec: "#ffffff" },
      spectrum: ["#ffffff", "#dbeafe", "#cbd5e1", "#e2e8f0"],
      optical: { sheen: 0.96, depth: 0.65, dispersion: 0.22, metallicBias: 0.45 }
    },
    {
      id: "cosmos", tier: "ADVANCED", tierJp: "上級カラー", name: "コスモス", en: "Cosmos",
      unlockLevel: 55, unlockLabel: "Lv.55 で解放",
      swatch: "linear-gradient(135deg, #c4b5fd 0%, #3730a3 42%, #0f172a 78%, #020617 100%)",
      palette: { highlight: "#e0e7ff", light: "#818cf8", mid: "#312e81", deep: "#0f172a", shadow: "#020617", edge: "#a5b4fc", glow: "#6366f1", spec: "#eef2ff" },
      spectrum: ["#60a5fa", "#818cf8", "#c084fc", "#38bdf8"],
      optical: { sheen: 0.86, depth: 0.94, dispersion: 0.42, starfieldBias: 0.6 }
    },
    {
      id: "royal_gold", tier: "ADVANCED", tierJp: "上級カラー", name: "ロイヤルゴールド", en: "Royal Gold",
      unlockLevel: 65, unlockLabel: "Lv.65 で解放",
      swatch: "linear-gradient(135deg, #fef9c3 0%, #facc15 36%, #b45309 74%, #422006 100%)",
      palette: { highlight: "#fefce8", light: "#fde047", mid: "#ca8a04", deep: "#713f12", shadow: "#2c1404", edge: "#fef08a", glow: "#eab308", spec: "#ffffff" },
      spectrum: ["#fef08a", "#facc15", "#d97706", "#fde68a"],
      optical: { sheen: 0.96, depth: 0.84, dispersion: 0.26, metallicBias: 0.55 }
    },
    {
      id: "prismatic", tier: "ADVANCED", tierJp: "上級カラー", name: "プリズマティック", en: "Prismatic",
      unlockLevel: 75, unlockLabel: "Lv.75 で解放",
      swatch: "linear-gradient(135deg, #bae6fd 0%, #c4b5fd 30%, #fbcfe8 58%, #fde68a 82%, #a7f3d0 100%)",
      palette: { highlight: "#ffffff", light: "#e0f2fe", mid: "#93c5fd", deep: "#3b4275", shadow: "#171c3a", edge: "#f0f9ff", glow: "#7dd3fc", spec: "#ffffff" },
      spectrum: ["#38bdf8", "#a78bfa", "#f472b6", "#fbbf24", "#34d399", "#60a5fa"],
      optical: { sheen: 0.98, depth: 0.72, dispersion: 0.92, iridescent: true }
    },
    {
      id: "obsidian", tier: "SPECIAL", tierJp: "特別追加候補", name: "オブシディアン（黒曜石）", en: "Obsidian",
      unlockLevel: 50, unlockLabel: "Lv.50 特別候補",
      swatch: "linear-gradient(135deg, #64748b 0%, #1e293b 38%, #090e1a 78%, #02040a 100%)",
      palette: { highlight: "#94a3b8", light: "#334155", mid: "#111827", deep: "#060911", shadow: "#010206", edge: "#64748b", glow: "#475569", spec: "#e2e8f0" },
      spectrum: ["#475569", "#1e293b", "#0f172a", "#334155"],
      optical: { sheen: 0.95, depth: 0.98, dispersion: 0.16, glassDark: true }
    },
    {
      id: "pearl_white", tier: "SPECIAL", tierJp: "特別追加候補", name: "パールホワイト", en: "Pearl White",
      unlockLevel: 60, unlockLabel: "Lv.60 特別候補",
      swatch: "linear-gradient(135deg, #ffffff 0%, #f8fafc 45%, #e2e8f0 78%, #cbd5e1 100%)",
      palette: { highlight: "#ffffff", light: "#f8fafc", mid: "#e2e8f0", deep: "#94a3b8", shadow: "#475569", edge: "#ffffff", glow: "#f1f5f9", spec: "#ffffff" },
      spectrum: ["#ffffff", "#e0f2fe", "#fae8ff", "#fef3c7"],
      optical: { sheen: 0.92, depth: 0.56, dispersion: 0.34, pearlLuster: true }
    },
    {
      id: "rose_gold", tier: "SPECIAL", tierJp: "特別追加候補", name: "ローズゴールド", en: "Rose Gold",
      unlockLevel: 70, unlockLabel: "Lv.70 特別候補",
      swatch: "linear-gradient(135deg, #ffe4e6 0%, #f4a29e 42%, #be6b6c 76%, #5c2529 100%)",
      palette: { highlight: "#fff1f2", light: "#fecdd3", mid: "#d68482", deep: "#7c3a3e", shadow: "#3b171b", edge: "#ffe4e6", glow: "#f4a29e", spec: "#ffffff" },
      spectrum: ["#ffe4e6", "#f4a29e", "#e5a373", "#d68482"],
      optical: { sheen: 0.94, depth: 0.78, dispersion: 0.24, metallicBias: 0.48 }
    },
    {
      id: "black_diamond", tier: "SPECIAL", tierJp: "特別追加候補", name: "ブラックダイヤモンド", en: "Black Diamond",
      unlockLevel: 85, unlockLabel: "Lv.85 特別候補",
      swatch: "linear-gradient(135deg, #e2e8f0 0%, #334155 24%, #0f172a 58%, #020617 100%)",
      palette: { highlight: "#f8fafc", light: "#475569", mid: "#172033", deep: "#080d1a", shadow: "#02040a", edge: "#cbd5e1", glow: "#94a3b8", spec: "#ffffff" },
      spectrum: ["#e2e8f0", "#38bdf8", "#a78bfa", "#f8fafc"],
      optical: { sheen: 1.0, depth: 0.96, dispersion: 0.48, diamondCut: true }
    },
    {
      id: "infinity_sovereign", tier: "SPECIAL", tierJp: "INFINITY限定カラー", name: "インフィニティ・ソブリン", en: "Infinity Sovereign",
      unlockLevel: 100, unlockLabel: "Lv.100 INFINITY限定",
      swatch: "linear-gradient(135deg, #fef08a 0%, #e0f2fe 30%, #1e3a8a 62%, #050b1f 100%)",
      palette: { highlight: "#fefce8", light: "#93c5fd", mid: "#1e3a8a", deep: "#0b1433", shadow: "#030714", edge: "#fde047", glow: "#60a5fa", spec: "#fef9c3" },
      spectrum: ["#fef08a", "#7dd3fc", "#c4b5fd", "#ffffff", "#38bdf8"],
      optical: { sheen: 1.0, depth: 0.94, dispersion: 0.68, iridescent: true, starfieldBias: 0.45, sovereignGoldRim: true }
    }
  ];

  /* 6 Independent Materials — preserved 100% intact */
  const MATERIALS = [
    { id: "CRYSTAL", name: "CRYSTAL", jp: "透明結晶", unlockLevel: 1, unlockLabel: "初期解放（Lv.1）", summary: "高屈折率の透明結晶。内部コアが透けて見え、稜線に鋭い光学ハイライトが走る標準素材。" },
    { id: "METALLIC", name: "METALLIC", jp: "金属光沢", unlockLevel: 20, unlockLabel: "Lv.20 で解放", summary: "異方性ヘアラインと硬質な鏡面反射を持つ精密金属。彫刻的な陰影コントラストが際立つ。" },
    { id: "AURORA", name: "AURORA", jp: "偏光", unlockLevel: 40, unlockLabel: "Lv.40 で解放", summary: "面の法線角度に応じて色が穏やかに遷移する薄膜干渉（偏光）コーティング。" },
    { id: "HOLOGRAM", name: "HOLOGRAM", jp: "ホログラム", unlockLevel: 55, unlockLabel: "Lv.55 で解放", summary: "半透明の幾何位相面と精密走査線・発光フレームで構成される光学投影マテリアル。" },
    { id: "COSMIC", name: "COSMIC", jp: "宇宙的な内部構造", unlockLevel: 75, unlockLabel: "Lv.75 で解放", summary: "深淵な結晶内部に微細な星屑と星雲層を閉じ込めた、奥行きのある天体幾何素材。" },
    { id: "INFINITY", name: "INFINITY", jp: "最高級限定素材", unlockLevel: 100, unlockLabel: "Lv.100 INFINITY限定", summary: "黒曜結晶の深み・白金の鏡面・繊細なプリズム偏光を統合した最高到達点専用マテリアル。" }
  ];

  /* 7 Priority 2-Color Presets — preserved 100% intact */
  const DUAL_PRESETS = [
    { id: "black_gold", name: "黒 × 金", subtitle: "オブシディアン × ロイヤルゴールド", main: "obsidian", sub: "royal_gold", material: "METALLIC", note: "最も高級感が際立つ王道配色。暗色外殻に金の稜線と内部核がシャープに浮き上がる。" },
    { id: "black_red", name: "黒 × 赤", subtitle: "オブシディアン × クリムゾン", main: "obsidian", sub: "crimson", material: "CRYSTAL", note: "緊張感と知的な迫力を備えた高コントラスト配色。深紅のコアと軌道が静かに脈打つ。" },
    { id: "silver_purple", name: "白銀 × 紫", subtitle: "プラチナ × アメジスト", main: "platinum", sub: "amethyst", material: "CRYSTAL", note: "清廉な白銀の外殻に紫水晶の内部構造を宿す、高校生支持の高い洗練された配色。" },
    { id: "navy_aqua", name: "深紺 × 水色", subtitle: "サファイア × アクア", main: "sapphire", sub: "aqua", material: "CRYSTAL", note: "Math Practice ブランドの王道同系色。公共性・信頼感と先進的な透明感を両立。" },
    { id: "blue_gold", name: "青 × 金", subtitle: "サファイア × ロイヤルゴールド", main: "sapphire", sub: "royal_gold", material: "METALLIC", note: "学術的威厳を象徴する補色系ロイヤル配色。金の王冠・マスター証との親和性が極めて高い。" },
    { id: "purple_aqua", name: "紫 × 水色", subtitle: "アメジスト × アクア", main: "amethyst", sub: "aqua", material: "AURORA", note: "高次元・量子力学を想起させる透明感ある寒色系。偏光素材との相乗効果が美しい。" },
    { id: "silver_rainbow", name: "白銀 × 虹色", subtitle: "パールホワイト × プリズマティック", main: "pearl_white", sub: "prismatic", material: "AURORA", note: "純白の結晶構造に繊細な分光スペクトルを通す、過剰にならず上品なプリズム配色。" }
  ];

  /* 7 Level-up / Evolution Cinematics — preserved 100% intact */
  const CINEMATICS = [
    { id: "levelup", name: "通常レベルアップ", durationMs: 1600, kicker: "LEVEL UP", title: "Lv.61 に到達しました", detail: "結晶構造が共鳴し、精密な光輪が展開します（学習を妨げない 1.6 秒演出）。" },
    { id: "color", name: "新カラー解放", durationMs: 2000, kicker: "COLOR UNLOCKED", title: "上級カラー「オーロラ」が解放されました", detail: "薄膜偏光スペクトルが外殻全面を走査し、新しい光学特性が定着します。" },
    { id: "dualcolor", name: "2色カスタマイズ解放", durationMs: 2200, kicker: "DUAL COLOR UNLOCKED · Lv.30", title: "2色カスタマイズが解放されました", detail: "外殻（メインカラー）と内部コア・稜線（サブカラー）が独立制御可能になります。" },
    { id: "material", name: "上級素材解放", durationMs: 2200, kicker: "MATERIAL UNLOCKED", title: "素材「COSMIC（宇宙的な内部構造）」解放", detail: "表面シェーダーが深宇宙の結晶構造へ変化し、内部に星屑と軌道が宿ります。" },
    { id: "evolve", name: "進化段階の変化", durationMs: 2800, kicker: "OBJECT EVOLUTION", title: "新形態へ構造進化", detail: "旧形態の多面体面が数学的に分解・再整列し、新たな幾何構造へと再構成されます。" },
    { id: "crown", name: "王冠獲得", durationMs: 2200, kicker: "CROWN AWARDED · Lv.70", title: "金の王冠（月桂樹付き）を獲得しました", detail: "到達者の証である王冠が降臨し、成長オブジェクトと調和します。" },
    { id: "lv100", name: "Lv.100 到達", durationMs: 3200, kicker: "INFINITY ASCENSION · Lv.100", title: "Lv.100 到達 · INFINITY ＆ マスター証", detail: "高次元正多胞体が展開し、最高位マスター証とともに究極構造が完成します。" }
  ];

  const DISPLAY_SIZES = [
    { px: 32, label: "32px", usage: "ランキング・プロフィール", lod: "simplified" },
    { px: 48, label: "48px", usage: "小型アイコン・一覧", lod: "simplified" },
    { px: 80, label: "80px", usage: "学習画面・ヘッダー", lod: "medium" },
    { px: 120, label: "120px", usage: "ホーム画面", lod: "full" },
    { px: 240, label: "240px", usage: "成長画面（主役表示）", lod: "full" },
    { px: 340, label: "大型（340px）", usage: "進化演出・詳細観察", lod: "ultra" }
  ];

  function stageForLevel(level) {
    const lv = Math.max(1, Math.min(100, Math.round(Number(level) || 1)));
    for (const s of STAGES) {
      if (lv >= s.minLevel && lv <= s.maxLevel) return s;
    }
    return STAGES[0];
  }

  function crownLevelFor(level) {
    const lv = Number(level) || 1;
    if (lv >= 100) return { id: "master", lv: 100, name: "マスター証（Lv.100）" };
    if (lv >= 70) return { id: "gold", lv: 70, name: "金の王冠（Lv.70〜）" };
    if (lv >= 50) return { id: "silver", lv: 50, name: "銀の王冠（Lv.50〜）" };
    if (lv >= 30) return { id: "bronze", lv: 30, name: "銅の王冠（Lv.30〜）" };
    return { id: "none", lv: 0, name: "なし（Lv.30で銅の王冠）" };
  }

  function getColor(id) { return COLORS.find(c => c.id === id) || COLORS[0]; }
  function getMaterial(id) { return MATERIALS.find(m => m.id === id) || MATERIALS[0]; }
  function getStage(id) {
    return STAGES.find(s => s.id === id || s.legacyId === id) || STAGES[0];
  }
  function getForm(formId) {
    return FORMS.find(f => f.formId === formId) || FORMS[0];
  }

  root.MathEvolutionData = {
    EDITION: 2,
    PROVISIONAL_DUAL_COLOR_LEVEL: 30,
    MATH_CATEGORIES,
    LEVEL_BANDS,
    STAGES,
    FORMS,
    COLORS,
    MATERIALS,
    DUAL_PRESETS,
    CINEMATICS,
    DISPLAY_SIZES,
    stageForLevel,
    crownLevelFor,
    getColor,
    getMaterial,
    getStage,
    getForm
  };
})(typeof window !== "undefined" ? window : globalThis);
