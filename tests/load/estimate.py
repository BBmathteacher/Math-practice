"""Daily Firestore usage estimate for Math Practice (1 teacher, 100 students). Not a measurement.
Inputs come from the call sequence measured by tests/load/load-100.cjs and the Firestore billing/storage rules:
- every document access in Security Rules (get/exists) is billed as a read, once per document per request;
- an empty query is billed as one read;
- stored size = document + index entries (automatic single-field ASC+DESC per field unless exempted)."""
import json, sys

M = 10            # published material documents
STUDENTS, CLASSES = 100, 3
RULE = 2          # mpAccess + mpSettings looked up by the Rules for a student/teacher request

def daily(q, cached=True, history=0, teacher_views=2):
    login_client = 4 + M + (1 if cached else max(1, history))  # access, gate, 2 listeners, materials, own history
    login = login_client + 2 * RULE                              # materials and history queries run student() in Rules
    answer = 1 + 2 * RULE                                        # read-back confirm + Rules on write and on read
    per_class = STUDENTS * q / CLASSES
    teacher = (4 + M + RULE) + CLASSES * (STUDENTS / CLASSES + RULE) + teacher_views * CLASSES * (per_class + RULE)
    return {"reads": round(STUDENTS * (login + q * answer) + teacher), "writes": STUDENTS * q}

DOC = 660                                   # bytes, attempt document (18 fields, Japanese titles)
ENTRY = 150                                 # bytes, one index entry (document name + value + overhead)
COMPOSITE = 2 * 170
def per_record(exempt):
    singles = 4 * 1 if exempt else 18 * 2   # ASC only on uid/classId/date/createdAt vs ASC+DESC on every field
    return DOC + singles * ENTRY + COMPOSITE

out = {"assumptions": {"materials": M, "students": STUDENTS, "classes": CLASSES, "teacherClassViewsPerDay": 2,
                       "schoolDaysPerMonth": 20, "schoolDaysPerYear": 200}}
out["dailyCached"] = {q: daily(q) for q in (10, 30, 50)}
out["dailyTwoSessions50"] = {k: v * 1 for k, v in daily(100).items()}
for label, days in (("1month", 20), ("3months", 60), ("1year", 200)):
    out["dailyNoCache30_" + label] = daily(30, cached=False, history=30 * days)
storage = {}
for exempt in (False, True):
    b = per_record(exempt)
    storage["exempt" if exempt else "default"] = {"bytesPerRecord": b, **{label: round(STUDENTS * 30 * days * b / 2**30, 3)
        for label, days in (("GiB_1month", 20), ("GiB_3months", 60), ("GiB_1year", 200))}}
out["storageAt30PerDay"] = storage
json.dump(out, sys.stdout, ensure_ascii=False, indent=1)
