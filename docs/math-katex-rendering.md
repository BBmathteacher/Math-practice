# KaTeX progressive math rendering

## Scope

The application keeps the existing texlite1 question data, the established
plain-text renderer, answer choices, figure validation, hashes, and storage
unchanged. This change is presentation only. No Rules, Firebase connection,
question data, or account access is changed.

A plain page makes **zero additional KaTeX asset requests**. A formula first
appears immediately through the existing renderer. An IntersectionObserver
loads the pinned local KaTeX distribution only when a formula is in or within
120px of the viewport. The rendered fragment is replaced in its own span;
the choice button, form input, grading, selection, and figure are not replaced.
Offscreen formulas are not upgraded until near the viewport. Removed nodes
are unobserved. The distribution is shared once per page; fonts are fetched
only as needed by the browser.

All distribution assets are same-origin under `vendor/katex-0.19.1/`.
No CDN, external math API, AI service or additional Firestore call is required.
The modern WOFF2 fonts and MIT license are included. The browser uses font
swap to avoid prolonged invisible text on slow font downloads. See the vendor
README and integrity manifest for reproducible files.

KaTeX is restricted to the existing texlite1 command allowlist, strict errors,
trust:false, maximum expansion and input length. Japanese text within an
existing formula is normalized only during display. Malformed or unsupported
formulas keep the escaped legacy display. If an asset fails or does not
arrive within 8 seconds, the legacy renderer remains available for the page.
Browsers without the observer APIs use the legacy renderer. A manual fallback
is `?mathRenderer=legacy` on the application URL. If reverting the feature,
revert this frontend change; data migration/republication is not required.

## Local verification

| Check | Result |
|---|---|
| Existing local unit tests (including figure validation) | 95 passed |
| New adapter / vendor integrity unit checks | 4 passed |
| Browser test (synthetic formula and figure) | 320, 390, 820, 1366px; no page/card overflow or script error |
| Hidden content / plain page | 0 new math asset requests |
| First visible synthetic formula set | 4 core assets, 2 font files (42,712 bytes) |
| Subsequent new visible formula in same page | 0 additional core asset requests |
| Slow / failed asset, manual fallback | Original formula and answer control remain usable |
| Form state / selection / click handler | Preserved across upgrade |

The browser check uses a local HTTP server at a project-style subpath, the
application stylesheet and synthetic content only. Tests:

```sh
node --test tests/math-katex.test.cjs tests/math-figure.test.cjs
# With Playwright installed (same as the existing E2E environment):
node tests/math-katex-browser.cjs
```

A separate isolated check used 159 representative existing exercise cards at four widths (636 screens). No page/card overflow, raw TeX, script errors or external asset requests occurred; one long formula required its own horizontal scrolling at 320px. A tall test viewport exposed the entire card. This is a layout check, not an authenticated end-to-end test; no source question or screenshot is included in the repository.

### Safari compatibility recheck (2026-12-17)

The initial pull request passed all three CI jobs (run 49927923779).
The later Weekly catalog recovery and Safari fixes have been incorporated
without changing their code or script versions. On the combined source,
103 local unit tests and the migration fixture passed. Nine synthetic
browser scenarios passed, including four widths, asset failure, manual
fallback, missing IntersectionObserver, missing MutationObserver, and
missing static Response.json. Missing observers preserve the original
rendering with zero additional math requests; missing Response.json
does not prevent KaTeX rendering. These are Chromium simulations, not
an actual iPhone/iPad Safari test. The updated PR requires its own full CI.

## Resource cost (file sizes, not production measurements)

- The existing startup renderer grows from 4,743 to 9,677 B
  (gzip estimate 2,046 → 3,730 B); zero extra math asset requests on the home
  until a visible formula requires them.
- Deferred KaTeX JS, CSS, adapter and formula styling total 299,696 B raw
  (gzip estimate 81,321 B). The synthetic test used only 42,712 B of WOFF2
  fonts, for an estimated first use of 124,033 B with gzip and those fonts.
- All WOFF2 fonts total 259,792 B on the site; actual font requests depend on
  the content. Same-page repeat core requests were zero in the local test.
  Cross-page cache reuse, HTTP compression and actual network speed depend
  on hosting/browser settings and are not measured here.

Existing access-policy and application emulator tests run in the pull request
CI. Do not assume that a successful local renderer check establishes iOS
Safari or actual class-network performance. Production access and publication
are not part of this frontend test.
