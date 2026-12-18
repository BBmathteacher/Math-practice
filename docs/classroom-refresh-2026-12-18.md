# Classroom refresh and first-answer statistics

## Student / teacher workflow
- Student menu colors are keyed by mode rather than card position; the teacher-delivered review stays distinct.
- The task panel has interactive buttons for Weekly, legacy daily exercise and teacher 5min Review. A Weekly task opens the matching challenge and highlights it, but still requires the existing start/resume action. The manual update button refreshes newly delivered tasks without continuous background polling. No change to claims, grading, timers or access policy.
- Finishing a free practice set displays a result, each wrong question's model answer and a retry action. A wrong question is paired with a published same-material variant sharing originalId. Prefer questions not seen in the set, then other valid family members. If none exists, only the exact question is included and the shortfall is shown. Retry is recorded as freeRetry via the same queue; returning via the existing back link still leaves practice.
- Roster rows use true table rows, including a horizontal scroll on narrow devices. No name/seat or account writes were changed.

## First-accuracy definition
Within each class, use the earliest recorded answer for each (student, material ID, question ID); use answer time, or legacy creation time when absent, not upload order. Ties use ID. If its first observed answer is explicitly a retry/spaced/weak review, exclude the pair from the initial measurement. New and legacy records both supported. Repeated normal practice does not count twice; delayed earlier records can change counts. This is first *recorded* exposure, not proof of a previously unseen question. Students who did not answer are not in the denominator. Stable question IDs are needed across releases; materially changed questions need new IDs.

Teacher dashboard → 学習状況・分析 → 集団別・初回正答率. Explicit 500-document page fetches, then subsequent clicks continue or get differential records. Only display/export once the full range is covered. The browser working state is cleared on role/account changes or revocation. The aggregate JSON contains only class ID and counts by question, unit, and month of first answer. Small cohorts or single-response cells can be sensitive; keep outputs private, and prefer adequately sampled cells for Test Craft. No student IDs, names, emails, answers or text in the export. No additional writes on student answer submission.

## Long-term checkpoint (operator, not yet scheduled)
Raw source records already exist in Firebase. For long-term compact projections, use the operator-only incremental collector after approval of the read budget. No Firebase writes, no changes to Rules, no external AI calls. Use a persistent restricted private directory outside the public checkout. The optional gzip checkpoint holds one earliest event per pseudonymized student/question, not every attempt; the JSON output is aggregate counts only. Treat both files as confidential student-derived data, especially the checkpoint (which holds a local HMAC secret). Never commit or send them to GitHub; use protected school-approved storage. The CLI logs counts only.

Example (replace CLASS_ID with the actual group ID in a trusted approved environment):
```sh
mkdir -m 700 -p "$HOME/mp-private-stats"
node scripts/collect-first-accuracy.cjs --project pc-challenge-7245a \
  --class CLASS_ID --state "$HOME/mp-private-stats/class.state.json.gz" \
  --out "$HOME/mp-private-stats/class.first-accuracy.json" --max-docs 2000
```
Repeat until complete=true; future runs read from the overlapping server-created timestamp and are idempotent. A budget-limited scan resumes by exact timestamp plus document ID. A report with complete=false is incomplete and must not be used for test design. The default cap is 2,000 documents/run, up to 10,000 explicitly, plus an empty-query read at a page boundary. This is a document-read cap, not a billing estimate; index-entry reads and the actual overlap also matter. Five answers per v2 document remain unchanged. No retention/deletion policy changes. Before unattended operations, confirm indexes, actual reads, appropriate storage, backup, and approved service identity. Do not enable a production job automatically until these checks pass.

## Verification
- Offline unit tests cover pairing, no-variant and two-member cases, repeated attempts, late records, tie resolution, class separation and bounded pagination.
- Browser regressions added at PC/tablet/phone widths, and real emulator E2E checks for roster, matching Weekly task, 5min task, free result and retry, and first-accuracy teacher export. Local Chromium binary unavailable; browser/emulator execution is pending CI.
- No production Firebase data, Rules, billing or IAM changes. Roll back app changes via the PR revert if necessary.
