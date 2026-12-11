# CHANGELOG — Math Practice

## Unreleased
- 教員・管理者の問題取得を教材・小単元指定に変更し、同一内容版の検証・承認・重複・履歴参照を照合する移行処理を追加
- Auth・Firestoreエミュレータで合成演習と100人・300人規模の読み取りを検証。問題報告は現行Rulesで拒否を確認
- ログイン時は問題目録のみを取得し、演習開始時に必要な単元JSONを取得。内容ハッシュで端末キャッシュを再利用
- 合成データで既存演習・問題報告・学習カルテのブラウザE2Eを検証し、通信量を記録
- 既存教材の公開・検証・承認をID照合する集計器と、承認済み配信パッケージの単元別出力を追加
- 承認済み類題に限定した単元別JSON生成、数式形式の保持、問題ID・ハッシュの検証を追加
- 共通開発管理ファイル（devcore.json・AGENTS.md・CLAUDE.md・HANDOVER.md・ROADMAP.md・CHANGELOG.md）を追加

## 1.0.0（開発版） まで（コミット履歴から作成、2026-12-09）
コミットの件名をそのまま日付ごとに並べています（英語の件名は原文のまま）。

### 2026-12-09
- Add anonymous guest question reports with separate Firebase auth session
- Add authenticated question reports and administrator review panel
- Add six encouraging score-dependent evaluation stamps to trial results
- Unify full-width illustrated banner across all views
- Unify full-width illustrated banner across all views
- Expand illustrated landing page to available viewport width
- Apply approved illustrated banner and role cards while preserving login buttons
- Separate chapters from units and offer full chapter in unit selector
- Unify Math A and Math II chapter and unit selection
- Expose expansion factorization and binomial theorem directly in chapter selector
- Separate expansion and factorization in guest practice unit filters
- Render TeX math in guest questions choices and explanations
- Clarify entry card labels and refresh slim header
- Make title header full width and slim without distorting artwork
- Link polished trial page and simplify landing screen
- Polish responsive guest practice interface
- Add dynamic Math II chapter and subunit selection
- Refresh stylesheet for compact header
- Remove redundant signed-out status bar
- Load public Math II question bank when uploaded
- Refresh trial page link for Math II selection
- Refresh authentication scripts to enable administrator login
- Use clear Japanese mode titles
- Always show three entry cards and refresh cached assets
- Allow administrator login from landing page with role verification
- ほか 10 件

### 2026-12-08
- e2e: follow the new teacher dashboard and student home layout
- Keep subject/chapter/unit selection after bulk publish
- Style responsive management dashboard
- Organize management dashboard and preserve existing management tabs
- Style responsive teacher dashboard and priority review card
- Build teacher dashboard layout with honest pending states
- Refine five student practice menu cards and responsive hierarchy
- Show student practice totals and daily streak
- Show student practice totals and daily streak
- Show student practice totals and daily streak
- Expand title illustration edge to edge without cropping
- Remove redundant branding and welcome headline below title illustration
- Add shared clickable Math Practice title banner
- Add shared clickable Math Practice title banner
- Add shared clickable Math Practice title banner
- Support admin data loading and management routing during role migration
- Allow administrator profiles through existing staff authentication during migration
- Style compact responsive student learning cards
- Reorganize student home around five learning modes while preserving existing review hooks
- Route teacher login to new dashboard while preserving legacy management access
- Add separate teacher dashboard with clearly marked pending features
- Populate management overview from loaded material and question data
- Add management overview navigation and summary cards
- Refresh Math Practice shared visual foundation and teacher controls
- Add material-scoped bulk publish controls to question bank
- ほか 3 件

### 2026-12-07
- Multi-material import (schemaVersion 2), texlite1 math display, emulator E2E for 数学Ⅱ

### 2026-12-05
- Shuffle displayed Math Practice trial choices

### 2026-12-04
- Record repeated pre-exam assessment plan
- Record cross-app understanding analysis proposal
- Record approved live analysis requirements
- Record photo-based 5min Review authoring workflow
- Record teacher dashboard and BB Education SOS requirements
- Record learning motivation roadmap and deferred gamification tasks
- Document approved practice modes and weekly challenge requirements

### 2026-12-03
- Bump classification release cache version
- Apply reviewed original-ID classifications to guest practice
- Apply reviewed original-ID classifications to formal practice and history
- Upload existing 2029 QS variants for guest practice
- Use textbook ordered nine-unit trial ranges
- Align range classification with textbook nine units
- Use existing QS variant dataset instead of simplified trial questions
- Add selectable trial ranges with seven sample questions per supported subunit
- Link guest trial from welcome page
- Add isolated no-login trial with original sample questions
- Add teacher SOS placeholder button to practice screen

### 2026-12-02
- Load v0.8 learning portfolio
- Add student learning portfolio and teacher per-student analytics
- Load v0.7 weakness and unit test features
- Add daily weakness practice and teacher-configured unit tests
- Load v0.6 daily challenge
- Add configurable daily five-minute practice challenge
- Load v0.5 review features
- Add spaced repetition and daily mistake retry with persisted attempt metadata
- Load v0.4 free practice script
- Implement scoped bulk publication and configurable free practice
- Add explicit logout button and refresh persistent auth script
- Persist login and wait for Firebase session restoration before prompting
- Publish v0.37 account navigation scripts
- Separate student preview data scope from authenticated teacher permissions
