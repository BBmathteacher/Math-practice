"""Firestore usage per school day for 1 teacher and 100 students, before and after reading-reduction plans A-D.

This is an ESTIMATE from the call sequence in the code and Firestore's billing and storage-size rules, not a
measurement. What was measured on the emulator (client side) is listed in docs/firestore-reads-2026-12-14.md:
0 reads while answering, 1 record write per 5 answers, teacher re-reads fetch only records created since the
previous read. Rules lookups are not counted by the emulator; they are added here by calculation.

Billing rules used: each document returned is one read; a query that returns nothing is one read; each document
that Security Rules read with get()/exists() is one read per request (the same document counts once per request).

Designs
  main    live version on the shared project: every published question and the student's whole history are read at
          every login; one record per answer, saved without confirmation reads; default indexes on every field.
  before  #19 before this change: server read-back of every answer, Rules lookups on save and on read-back, teacher
          class view reads the whole date range every time, question bodies delivered from Firestore (device cache).
  after   #19 with plans A-D (implemented): no read-back (A); answers queued on the device and sent five per request
          (B) as one record (C); teacher class view reads only records created since its previous read (D).

Loads (instruction of 2026-12-14): normal 10-30 questions per student per day, busy period 50, stress test 100.
"""
import json, math, sys

STUDENTS, CLASSES, MATERIALS, TEACHER_VIEWS, SCHOOL_DAYS = 100, 3, 10, 2, 20
PUBLISHED_QUESTIONS = 2154        # main reads every published question at login (count on the shared project)
QUESTION_BYTES = 900              # one question document as main downloads it
RULES = 2                         # mpAccess + mpSettings read by Rules for a student or teacher request
BATCH = 5
SESSIONS = 2                      # practice sessions per student per day; each may end with a partial batch
NEW_UNITS_PER_DAY = 2             # unit files a student opens for the first time on a day (device cache otherwise)
UNIT_FILE_BYTES = 8000            # typical unit file (largest 17 KB in the 100,000-question synthetic build)
MAIN_BYTES_PER_ANSWER = 6400      # shared project: default single-field indexes on every field
FREE = {"reads": 50000, "writes": 20000, "storageGiB": 1, "egressGiBPerMonth": 10}
PRICE = {"readsPer100k": 0.038, "writesPer100k": 0.115, "storageGiBMonth": 0.18}  # USD, to confirm in the Console


# ---- Storage sizes (Firestore storage-size rules) -----------------------------------------------------------
def size(v):
    if isinstance(v, bool): return 1
    if isinstance(v, (int, float)): return 8
    if isinstance(v, str): return len(v.encode()) + 1
    if isinstance(v, list): return sum(size(x) for x in v)
    if isinstance(v, dict): return sum(len(k.encode()) + 1 + size(x) for k, x in v.items())
    if v is None: return 1
    raise TypeError(v)
DOC_ID = "0" * 36
NAME = sum(len(s) + 1 for s in ("mathPracticeAttempts", DOC_ID)) + 16
ANSWER = {"id": DOC_ID, "materialId": "m2clrA-ch1", "materialTitle": "数学Ⅱ 式と証明", "questionId": "m2clrA-1-16(4)-v07",
          "subject": "数学Ⅱ", "chapter": "式と証明", "section": "等式・不等式の証明", "subunit": "恒等式",
          "problemNumber": "16(4)", "kind": "類題", "correct": True, "selected": 2, "practiceMode": "normal",
          "reviewKey": "", "answeredAt": 1781400000000}
HEAD = {"uid": "x" * 28, "classId": "2026-2-3", "studentEmail": "s00000@example.invalid", "date": "2026-12-14"}
LEGACY = {**HEAD, **{k: v for k, v in ANSWER.items() if k not in ("id", "answeredAt")}, "createdAt": 0}
def batch_doc(n):
    n = max(1, round(n))
    return {**HEAD, "v": 2, "n": n, "ids": [DOC_ID] * n, "answers": [ANSWER] * n, "createdAt": 0}
def doc_bytes(d): return NAME + size(d) + 32
# Index entries kept (firestore.indexes.json exempts every other field): single-field uid, classId, date, createdAt
# (ascending) and composites (uid, createdAt), (classId, date), (classId, createdAt). Each entry holds the document
# name, the indexed values and 32 bytes; single-field entries also the collection ID.
def index_bytes(d, composites=(("uid", "createdAt"), ("classId", "date"), ("classId", "createdAt"))):
    single = sum(NAME + size(d[f]) + len("mathPracticeAttempts") + 1 + 32 for f in ("uid", "classId", "date", "createdAt"))
    return single + sum(NAME + size(d[a]) + size(d[b]) + 32 for a, b in composites)
LEGACY_DOC = doc_bytes(LEGACY)
LEGACY_INDEX = index_bytes(LEGACY, (("uid", "createdAt"), ("classId", "date")))  # (classId, createdAt) is new
BATCH_DOC, BATCH_INDEX = doc_bytes(batch_doc(BATCH)), index_bytes(batch_doc(BATCH))


def commits(q):  # record writes per student per day (each session may end with a partial batch)
    return math.ceil(q / BATCH) + (SESSIONS - 1 if q > BATCH else 0)


def per_day(design, q):
    answers = STUDENTS * q
    if design == "main":
        login = 1 + MATERIALS + PUBLISHED_QUESTIONS + q * 60 + 3      # users doc, all questions, own history (60 days)
        teacher = 1 + MATERIALS + PUBLISHED_QUESTIONS + answers * 60 + 3
        egress = (STUDENTS + 1) * PUBLISHED_QUESTIONS * QUESTION_BYTES + (STUDENTS * q + answers) * 60 * LEGACY_DOC
        return dict(reads=STUDENTS * login + teacher, writes=answers, docs=answers, storage=answers * LEGACY_DOC,
                    index=answers * (MAIN_BYTES_PER_ANSWER - LEGACY_DOC), egress=egress)
    delivery = 1 + NEW_UNITS_PER_DAY * (1 + RULES)                     # live root + first-time unit files
    delivery_bytes = STUDENTS * NEW_UNITS_PER_DAY * UNIT_FILE_BYTES
    roster = (4 + MATERIALS + RULES) + CLASSES * (STUDENTS / CLASSES + RULES)
    if design == "before":
        login = 2 + 2 + (MATERIALS + RULES) + (1 + RULES)              # access + gate gets, 2 listeners, materials, history delta
        per_answer = 1 + 2 * RULES                                     # read-back; Rules on save and on read-back
        teacher = roster + TEACHER_VIEWS * (answers + CLASSES * RULES)  # the whole day is read at each view
        return dict(reads=STUDENTS * (login + delivery + q * per_answer) + teacher, writes=answers, docs=answers,
                    storage=answers * LEGACY_DOC, index=answers * LEGACY_INDEX,
                    egress=answers * LEGACY_DOC * (1 + TEACHER_VIEWS) + delivery_bytes)
    c = commits(q)
    docs = STUDENTS * c
    login = 2 + 2 + (MATERIALS + RULES) + (max(1, c) + RULES)          # history delta returns the previous day's batches
    teacher = roster + docs + TEACHER_VIEWS * CLASSES * (1 + RULES)     # each record once, plus one query per view
    avg_doc = doc_bytes(batch_doc(q / c))
    return dict(reads=STUDENTS * (login + delivery + c * RULES) + teacher, writes=docs, docs=docs,
                storage=docs * avg_doc, index=docs * index_bytes(batch_doc(q / c)),
                egress=docs * avg_doc * 2 + delivery_bytes)             # read once by the teacher, once at next login


out = {"kind": "estimate (calculation, not a measurement)",
       "assumptions": {"students": STUDENTS, "teachers": 1, "classes": CLASSES, "teacherClassViewsPerDay": TEACHER_VIEWS,
                       "practiceSessionsPerStudentPerDay": SESSIONS, "batch": BATCH, "schoolDaysPerMonth": SCHOOL_DAYS,
                       "schoolDaysPerYear": 200, "unitPricesToConfirm": PRICE},
       "recordSizeBytes": {"legacyDocument": LEGACY_DOC, "legacyIndexEntries": LEGACY_INDEX,
                           "batchDocument5": BATCH_DOC, "batchIndexEntries": BATCH_INDEX,
                           "perAnswerBefore": LEGACY_DOC + LEGACY_INDEX,
                           "perAnswerAfter": round((BATCH_DOC + BATCH_INDEX) / BATCH)}}
for design in ("main", "before", "after"):
    rows = {}
    for q in (10, 30, 50, 100):
        d = per_day(design, q)
        reads, writes = round(d["reads"]), round(d["writes"])
        year = lambda b: b * 200 / 2**30
        three_years = year(d["storage"] + d["index"]) * 3
        over = (max(0, reads - FREE["reads"]) / 1e5 * PRICE["readsPer100k"]
                + max(0, writes - FREE["writes"]) / 1e5 * PRICE["writesPer100k"]) * SCHOOL_DAYS
        rows[q] = {"readsPerDay": reads, "readsPerAnswer": round(reads / (STUDENTS * q), 2),
                   "writesPerDay": writes, "recordDocumentsPerDay": round(d["docs"]),
                   "withinFreeReads": reads <= FREE["reads"], "withinFreeWrites": writes <= FREE["writes"],
                   "freeReadsUsedPercent": round(reads / FREE["reads"] * 100),
                   "freeWritesUsedPercent": round(writes / FREE["writes"] * 100),
                   "storageGiBPerYear": round(year(d["storage"]), 3), "indexGiBPerYear": round(year(d["index"]), 3),
                   "storageAndIndexGiBAfter3Years": round(three_years, 2),
                   "egressMiBPerMonth": round(d["egress"] * SCHOOL_DAYS / 2**20, 1),
                   "monthlyUSDOverFreeTierIfBlaze": round(over + max(0, three_years - FREE["storageGiB"]) * PRICE["storageGiBMonth"], 2)}
    out[design] = rows
json.dump(out, sys.stdout, ensure_ascii=False, indent=1)
