"""Firestore usage model per day for 1 teacher and 100 students (an estimate, not a measurement).

Every count below comes from the call sequence in the code (see docs/firestore-reads-2026-12-14.md) and from
Firestore billing rules: a document returned to the client is one read; an empty query is one read; each document
that Security Rules access with get()/exists() is one read per request (counted once per request even if referenced
several times); a listener's first snapshot is a read. Emulator runs count only the documents returned to the client,
so Rules lookups are added here by calculation.

Designs:
  main       live version on the shared project (all published questions read at every login, no per-answer reads)
  pr19       the account/class build (#19): server read-back of every answer, Rules lookups on save and read-back
  pr21       this change: question bodies delivered from Firestore with a device cache (adds catalog reads)
  p1_noconf  proposal: no read-back (the acknowledged write is the confirmation), login de-duplication,
             teacher class view cached on the teacher's device (each record read once)
  p1_batch   proposal: as p1_noconf, answers queued on the device and committed 5 at a time (Rules lookups per commit)
  p1_chunk   proposal: as p1_batch, the 5 answers stored in one record document (fewer writes and less storage)
"""
import json, sys

STUDENTS, CLASSES, MATERIALS, TEACHER_VIEWS = 100, 3, 10, 2
PUBLISHED_QUESTIONS = 2154        # main reads every published question at login; actual count depends on the bank
RULES = 2                         # mpAccess + mpSettings read by Rules for an approved student or teacher
BATCH = 5
NEW_UNITS_PER_DAY = 2             # unit files a student opens for the first time on a day (device cache otherwise)


def per_day(design, q, history_days=60):
    answers = STUDENTS * q
    if design == "main":
        login = 1 + MATERIALS + PUBLISHED_QUESTIONS + q * history_days + 3   # users doc, all questions, all own history, Rules
        teacher = 1 + MATERIALS + PUBLISHED_QUESTIONS + answers * history_days + 3
        return {"reads": STUDENTS * login + teacher, "writes": answers, "recordsPerAnswer": 1}
    login = 2 + 2 + (MATERIALS + RULES) + (1 + RULES)                       # access+gate get, 2 listeners, materials, history delta
    per_answer = 1 + 2 * RULES                                              # read-back + Rules on write and read-back
    teacher = (4 + MATERIALS + RULES) + CLASSES * (STUDENTS / CLASSES + RULES) + TEACHER_VIEWS * (answers + CLASSES * RULES)
    delivery = 0
    if design != "pr19":
        delivery = 1 + NEW_UNITS_PER_DAY * (1 + RULES)                      # live root + first-time unit files
    if design == "pr19" or design == "pr21":
        return {"reads": round(STUDENTS * (login + delivery + q * per_answer) + teacher), "writes": answers, "recordsPerAnswer": 1}
    login = 2 + (MATERIALS + RULES) + (1 + RULES)                           # listeners only (their first snapshot), no duplicate gets
    teacher = (4 + MATERIALS + RULES) + CLASSES * (STUDENTS / CLASSES + RULES) + answers + TEACHER_VIEWS * CLASSES * (1 + RULES)
    if design == "p1_noconf":
        return {"reads": round(STUDENTS * (login + delivery + q * RULES) + teacher), "writes": answers, "recordsPerAnswer": 1}
    commits = -(-q // BATCH)
    if design == "p1_batch":
        return {"reads": round(STUDENTS * (login + delivery + commits * RULES) + teacher), "writes": answers, "recordsPerAnswer": 1}
    teacher = teacher - answers + STUDENTS * commits                        # one record document per 5 answers
    return {"reads": round(STUDENTS * (login + delivery + commits * RULES) + teacher), "writes": STUDENTS * commits,
            "recordsPerAnswer": 1 / BATCH}


# Storage per answer (bytes), including index entries: per-answer document with the index exemptions in
# firestore.indexes.json is ~1.6 KB; a 5-answer record is ~2.3 KB (one document, same indexes) = ~0.47 KB per answer.
STORAGE = {"main": 6400, "pr19": 1640, "pr21": 1640, "p1_noconf": 1640, "p1_batch": 1640, "p1_chunk": 470}
# Outbound bytes per answer: read-back (~0.7 KB) plus two teacher views of the record (~0.7 KB each).
EGRESS = {"main": 700, "pr19": 2100, "pr21": 2100, "p1_noconf": 700, "p1_batch": 700, "p1_chunk": 150}
FREE = {"reads": 50000, "writes": 20000, "storageGiB": 1, "egressGiBPerMonth": 10}
# Unit prices to confirm in the Console before any decision (USD, asia-northeast1, may change):
PRICE = {"readsPer100k": 0.038, "writesPer100k": 0.115, "storageGiBMonth": 0.18}

out = {"assumptions": {"students": STUDENTS, "classes": CLASSES, "materials": MATERIALS, "teacherClassViewsPerDay": TEACHER_VIEWS,
                       "batch": BATCH, "schoolDaysPerMonth": 20, "mainHistoryDays": 60, "unitPricesToConfirm": PRICE}}
for design in ("main", "pr19", "pr21", "p1_noconf", "p1_batch", "p1_chunk"):
    rows = {}
    for q in (30, 50, 100, 200):
        d = per_day(design, q)
        year_gib = STUDENTS * q * 200 * STORAGE[design] / 2**30
        month_egress = STUDENTS * q * 20 * EGRESS[design] / 2**30
        over_reads = max(0, d["reads"] - FREE["reads"]) * 20
        over_writes = max(0, d["writes"] - FREE["writes"]) * 20
        cost = over_reads / 1e5 * PRICE["readsPer100k"] + over_writes / 1e5 * PRICE["writesPer100k"] \
            + max(0, year_gib - FREE["storageGiB"]) * PRICE["storageGiBMonth"]
        rows[q] = {"readsPerDay": d["reads"], "readsPerAnswer": round(d["reads"] / (STUDENTS * q), 2), "writesPerDay": d["writes"],
                   "withinFreeReads": d["reads"] <= FREE["reads"], "withinFreeWrites": d["writes"] <= FREE["writes"],
                   "storageGiBAfter1Year": round(year_gib, 2), "egressGiBPerMonth": round(month_egress, 2),
                   "monthlyCostUSDIfBlaze": round(cost, 2)}
    out[design] = rows
json.dump(out, sys.stdout, ensure_ascii=False, indent=1)
