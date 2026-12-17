# Local KaTeX 0.19.1 browser distribution

Source: npm `katex@0.19.1` (exact version, package integrity in manifest.json).
The upstream MIT notice is included in LICENSE.

- `katex.min.js`: unmodified distribution.
- `katex.min.css`: upstream `katex-swap.min.css` with only the 40 legacy
  WOFF/TTF fallback URL declarations removed; WOFF2 fonts are unchanged.
  Modern browsers use WOFF2; the application keeps its original renderer if
  it cannot load these assets. Font swap prevents prolonged hidden text.
- `math-display.css`: application-specific, bounded formula layout.
- `manifest.json`: integrity hashes of shipped assets, checked by CI.

Do not replace files in this versioned folder when updating KaTeX. Use a
new versioned folder and change the loader version after regression testing.
The asset files are entirely static; no network API, question content or keys.
