"""Account registration, review, class scoping and emergency stop against the isolated demo emulator.

Run with the same emulator configuration as final-access.py (ports 8288 / 9298, project demo-mp-final).
Only synthetic identities (example.invalid) are used.
"""
import json
from urllib.request import Request, urlopen
from urllib.parse import urlencode
from urllib.error import HTTPError
from uuid import uuid4

project = "demo-mp-final"
path = f"projects/{project}/databases/(default)/documents"
db = f"http://127.0.0.1:8288/v1/{path}"
idt = "http://127.0.0.1:9298/identitytoolkit.googleapis.com/v1/accounts"
results = []


def call(url, token=None, method="GET", body=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    try:
        data = json.dumps(body).encode() if body is not None else None
        with urlopen(Request(url, data, headers, method=method), timeout=15) as response:
            return response.status, json.loads(response.read() or b"{}")
    except HTTPError as error:
        return error.code, {}


def value(item):
    if isinstance(item, bool):
        return {"booleanValue": item}
    if isinstance(item, str):
        return {"stringValue": item}
    if isinstance(item, int):
        return {"integerValue": str(item)}
    if isinstance(item, list):
        return {"arrayValue": {"values": [value(x) for x in item]}}
    if isinstance(item, dict):
        return {"mapValue": {"fields": encode(item)}}
    raise TypeError(type(item))


def encode(row):
    return {key: value(item) for key, item in row.items()}


def seed(document, fields):
    assert call(db + "/" + document, "owner", "PATCH", {"fields": encode(fields)})[0] == 200


def google(label):
    status, body = call(idt + ":signInWithIdp?key=demo", method="POST", body={
        "requestUri": "http://localhost", "returnSecureToken": True,
        "postBody": urlencode({"providerId": "google.com", "id_token": json.dumps({
            "sub": str(uuid4()), "email": f"{label}-{uuid4().hex[:8]}@example.invalid", "email_verified": True})})})
    assert status == 200, status
    return body["localId"], body["idToken"], body["email"]


def anonymous():
    status, body = call(idt + ":signUp?key=demo", method="POST", body={"returnSecureToken": True})
    assert status == 200
    return body["localId"], body["idToken"]


def put(document, fields, times=(), mask=None):
    item = {"update": {"name": path + "/" + document, "fields": encode(fields)}}
    if times:
        item["updateTransforms"] = [{"fieldPath": f, "setToServerValue": "REQUEST_TIME"} for f in times]
    if mask is not None:
        item["updateMask"] = {"fieldPaths": mask}
    return item


def create(document, fields, times=()):
    # No precondition: the Rules alone must reject overwriting an existing seat or record.
    return put(document, fields, times)


def delete(document):
    return {"delete": path + "/" + document}


def commit(token, *writes):
    return call(db + ":commit", token, "POST", {"writes": list(writes)})[0]


def expect(status, allowed, label):
    ok = status == (200 if allowed else 403)
    results.append((label, ok))
    assert ok, (label, status, allowed)


def get(document, token):
    return call(db + "/" + document, token)[0]


def query(token, collection, filters, limit=25):
    terms = [{"fieldFilter": {"field": {"fieldPath": k}, "op": "EQUAL", "value": value(v)}} for k, v in filters.items()]
    q = {"from": [{"collectionId": collection}], "limit": limit}
    if terms:
        q["where"] = {"compositeFilter": {"op": "AND", "filters": terms}}
    status, rows = call(db + ":runQuery", token, "POST", {"structuredQuery": q})
    return status, [r["document"]["name"].rsplit("/", 1)[-1] for r in rows if "document" in r] if status == 200 else []


CODES = {}


def register(uid, token, class_id, number, name="テスト生徒", access=None, roster=None, code=None):
    access = access or {"role": "student", "status": "pending", "name": name, "classId": class_id, "number": number,
                        "code": code or CODES.get(class_id, "ZZZZZZ")}
    roster = roster if roster is not None else {"uid": uid, "classId": class_id, "number": number}
    writes = [create(f"mpAccess/{uid}", access, ("createdAt",))]
    if roster:
        writes.append(create(f"mpRoster/{class_id}_{roster['number']}", roster))
    return commit(token, *writes)


def review(uid, token, actor_uid, **fields):
    data = {**fields, "updatedBy": actor_uid}
    return commit(token, put(f"mpAccess/{uid}", data, ("updatedAt",), list(data) + ["updatedAt"]))


A, B, C, OLD = "2026-test-a", "2026-test-b", "2026-test-c", "2025-test-old"
for cid, active in ((A, True), (B, True), (C, True), (OLD, False)):
    seed(f"mpClasses/{cid}", {"name": cid, "schoolYear": int(cid[:4]), "active": active})
CODES.update({A: "AAAA22", B: "BBBB22", C: "CCCC22", OLD: "DDDD22"})
for cid, code in CODES.items():
    seed(f"mpClassCodes/{code}", {"classId": cid, "active": True, "createdBy": "seed"})
seed("mpClassCodes/EEEE22", {"classId": A, "active": False, "createdBy": "seed"})

seed("mathPracticeMaterials/published", {"published": True})
admin_uid, admin_token, _ = google("admin")
seed(f"mpAccess/{admin_uid}", {"role": "admin", "status": "approved"})
teacher_uid, teacher_token, _ = google("teacher")
seed(f"mpAccess/{teacher_uid}", {"role": "teacher", "status": "approved", "classIds": [A, B]})
other_teacher_uid, other_teacher_token, _ = google("teacher-c")
seed(f"mpAccess/{other_teacher_uid}", {"role": "teacher", "status": "approved", "classIds": [C]})

# --- Classes --------------------------------------------------------------------------------------
s1_uid, s1_token, s1_email = google("s1")
expect(query(s1_token, "mpClasses", {}, 100)[0], False, "unregistered Google user cannot list classes (class code instead)")
expect(get(f"mpClasses/{A}", s1_token), True, "signed-in user reads one class by ID (name shown after the code)")
expect(query(teacher_token, "mpClasses", {}, 100)[0], True, "teacher lists classes")
expect(query(teacher_token, "mpClasses", {}, 101)[0], False, "class list page limit")
anon_uid, anon_token = anonymous()
expect(query(anon_token, "mpClasses", {}, 10)[0], False, "anonymous cannot list classes")
new_class = {"name": "2年9組", "schoolYear": 2026, "active": True}
expect(commit(teacher_token, put("mpClasses/2026-2-9", new_class, ("updatedAt",))), False, "teacher cannot create class")
expect(commit(admin_token, put("mpClasses/2025-2-9", new_class, ("updatedAt",))), False, "class id must start with its year")
expect(commit(admin_token, put("mpClasses/2026-2-9", new_class, ("updatedAt",))), True, "admin creates class")

# --- Class codes ----------------------------------------------------------------------------------
expect(get(f"mpClassCodes/{CODES[A]}", s1_token), True, "signed-in user looks up an active code")
expect(get("mpClassCodes/EEEE22", s1_token), False, "retired code cannot be looked up")
expect(get("mpClassCodes/QQQQ22", s1_token), False, "unknown code is refused")
expect(get(f"mpClassCodes/{CODES[A]}", anon_token), False, "anonymous cannot look up codes")
expect(query(s1_token, "mpClassCodes", {"classId": A}, 20)[0], False, "student cannot list codes")
expect(query(teacher_token, "mpClassCodes", {"classId": A}, 20)[0], True, "teacher lists codes of own class")
expect(query(other_teacher_token, "mpClassCodes", {"classId": A}, 20)[0], False, "teacher cannot list codes of other class")
code_doc = {"classId": A, "active": True, "createdBy": teacher_uid}
expect(commit(teacher_token, put("mpClassCodes/HJKM23", code_doc, ("createdAt",))), True, "teacher issues a code for own class")
expect(commit(teacher_token, put("mpClassCodes/HJKM24", {**code_doc, "createdBy": admin_uid}, ("createdAt",))), False, "code issuer must be self")
expect(commit(teacher_token, put("mpClassCodes/HJKO23", code_doc, ("createdAt",))), False, "code alphabet excludes O")
expect(commit(teacher_token, put("mpClassCodes/HJK23", code_doc, ("createdAt",))), False, "code length")
expect(commit(other_teacher_token, put("mpClassCodes/HJKM25", code_doc, ("createdAt",))), False, "teacher cannot issue code for other class")
expect(commit(s1_token, put("mpClassCodes/HJKM26", {**code_doc, "createdBy": s1_uid}, ("createdAt",))), False, "student cannot issue code")
expect(commit(teacher_token, put("mpClassCodes/HJKM27", {**code_doc, "classId": OLD}, ("createdAt",))), False, "no code for inactive class")
expect(commit(teacher_token, put("mpClassCodes/HJKM23", {"classId": B, "active": True, "createdBy": teacher_uid}, ("createdAt",))),
       False, "an issued code cannot be moved to another class")
retire = {"active": False, "updatedBy": teacher_uid}
expect(commit(other_teacher_token, put("mpClassCodes/HJKM23", {**retire, "updatedBy": other_teacher_uid}, ("updatedAt",), ["active", "updatedAt", "updatedBy"])),
       False, "other teacher cannot retire code")
expect(commit(teacher_token, put("mpClassCodes/HJKM23", retire, ("updatedAt",), ["active", "updatedAt", "updatedBy"])), True, "teacher retires code")
expect(get("mpClassCodes/HJKM23", s1_token), False, "retired code no longer found")

# --- Registration ---------------------------------------------------------------------------------
expect(register(s1_uid, s1_token, A, 1, code=CODES[B]), False, "code of another class")
expect(register(s1_uid, s1_token, A, 1, code="EEEE22"), False, "retired code")
expect(register(s1_uid, s1_token, A, 1, access={"role": "student", "status": "pending", "name": "x", "classId": A, "number": 1}),
       False, "application without class code")
expect(register(s1_uid, s1_token, A, 1, roster={}), False, "application without seat claim")
expect(register(s1_uid, s1_token, A, 1, roster={"uid": s1_uid, "classId": A, "number": 2}), False, "seat mismatch")
expect(register(s1_uid, s1_token, OLD, 1), False, "inactive class")
expect(register(s1_uid, s1_token, "2026-missing", 1), False, "unknown class")
expect(register(s1_uid, s1_token, A, 0), False, "attendance number range")
expect(register(s1_uid, s1_token, A, 1, access={"role": "student", "status": "approved", "name": "x", "classId": A, "number": 1, "code": CODES[A]}),
       False, "self-approval on application (a code alone never grants use)")
expect(register(s1_uid, s1_token, A, 1, access={"role": "admin", "status": "pending", "name": "x", "classId": A, "number": 1, "code": CODES[A]}),
       False, "self-promotion on application")
expect(register(s1_uid, s1_token, A, 1, access={"role": "student", "status": "pending", "name": "x", "classId": A, "number": 1,
                                                 "code": CODES[A], "classIds": [A]}), False, "extra fields on application")
expect(register(s1_uid, s1_token, A, 1, name=""), False, "name required")
expect(register(anon_uid, anon_token, A, 9), False, "anonymous application")
expect(register(s1_uid, s1_token, A, 1), True, "Google application with class code, name and number")
expect(get(f"mpAccess/{s1_uid}", s1_token), True, "student reads own application")
expect(get("mathPracticeMaterials/published", s1_token), False, "pending student has no practice access")

s2_uid, s2_token, s2_email = google("s2")
expect(register(s2_uid, s2_token, A, 1), False, "duplicate class and number")
expect(register(s2_uid, s2_token, A, 2), True, "second student, different number")
expect(get(f"mpAccess/{s1_uid}", s2_token), False, "student cannot read another student")
expect(get(f"mpRoster/{A}_1", s2_token), False, "student cannot read another seat")
expect(commit(s1_token, create(f"mpRoster/{A}_3", {"uid": s1_uid, "classId": A, "number": 3})), False, "registered student cannot claim a second seat")
expect(review(s1_uid, s1_token, s1_uid, status="approved"), False, "student cannot approve self")
expect(commit(s1_token, put(f"mpAccess/{s1_uid}", {"role": "admin"}, (), ["role"])), False, "student cannot change role")
expect(query(s1_token, "mpAccess", {"classId": A}, 25)[0], False, "student cannot list class")

# --- Teacher scope --------------------------------------------------------------------------------
status, listed = query(teacher_token, "mpAccess", {"classId": A, "role": "student"}, 100)
expect(status, True, "teacher lists own class")
assert {s1_uid, s2_uid} <= set(listed), listed
expect(query(other_teacher_token, "mpAccess", {"classId": A, "role": "student"}, 100)[0], False, "teacher cannot list other class")
expect(query(teacher_token, "mpAccess", {"role": "student"}, 100)[0], False, "teacher cannot list unscoped")
expect(get(f"mpAccess/{s1_uid}", other_teacher_token), False, "teacher cannot read other class student")
expect(review(s1_uid, other_teacher_token, other_teacher_uid, status="approved"), False, "teacher cannot approve other class")
expect(get(f"mpAccess/{admin_uid}", teacher_token), False, "teacher cannot read administrator")
expect(review(s1_uid, teacher_token, admin_uid, status="approved"), False, "reviewer must be recorded truthfully")
expect(review(s1_uid, teacher_token, teacher_uid, status="approved"), True, "teacher approves own class")
expect(get("mathPracticeMaterials/published", s1_token), True, "approval applies to existing session")
expect(commit(teacher_token, put(f"mpAccess/{s1_uid}", {"role": "teacher", "updatedBy": teacher_uid}, ("updatedAt",),
                                 ["role", "updatedBy", "updatedAt"])), False, "teacher cannot promote student")
expect(commit(teacher_token, put(f"mpAccess/{teacher_uid}", {"classIds": [A, B, C]}, (), ["classIds"])), False, "teacher cannot widen own classes")
expect(review(s1_uid, teacher_token, teacher_uid, status="graduated"), False, "teacher cannot graduate")

# --- Learning records -----------------------------------------------------------------------------
def attempt(uid, email, class_id):
    return {"uid": uid, "classId": class_id, "studentEmail": email, "materialId": "m", "questionId": "q",
            "correct": True, "selected": 0}

rec = str(uuid4())
expect(commit(s1_token, create(f"mathPracticeAttempts/{rec}", attempt(s1_uid, s1_email, A), ("createdAt",))), True, "save with own class")
expect(commit(s1_token, create(f"mathPracticeAttempts/{uuid4()}", attempt(s1_uid, s1_email, C), ("createdAt",))), False, "save tagged with other class")
expect(commit(s1_token, put(f"mathPracticeAttempts/{rec}", {"correct": False}, (), ["correct"])), False, "record cannot be rewritten")
expect(commit(s1_token, delete(f"mathPracticeAttempts/{rec}")), False, "record cannot be deleted")

# Batched records (v: 2): up to five answers of one day in one document, each answer validated.
import time as _time
def answer(**over):
    row = {"id": str(uuid4()), "materialId": "m", "materialTitle": "教材", "questionId": "q", "subject": "数学A",
           "chapter": "c", "section": "s", "subunit": "u", "problemNumber": "1", "kind": "類題",
           "correct": True, "selected": 1, "practiceMode": "normal", "reviewKey": "",
           "answeredAt": int(_time.time() * 1000)}
    row.update(over)
    return {k: v for k, v in row.items() if v is not None}
def batch(uid, email, class_id, answers, **over):
    row = {"uid": uid, "classId": class_id, "studentEmail": email, "date": "2026-12-14", "v": 2,
           "n": len(answers), "ids": [a["id"] for a in answers], "answers": answers}
    row.update(over)
    return row
def save_batch(token, row, doc=None):
    return commit(token, create(f"mathPracticeAttempts/{doc or uuid4()}", row, ("createdAt",)))
five = [answer() for _ in range(5)]
bid = str(uuid4())
expect(save_batch(s1_token, batch(s1_uid, s1_email, A, five), bid), True, "batch of five answers saved as one record")
expect(save_batch(s1_token, batch(s1_uid, s1_email, A, five), bid), False, "same batch cannot be stored twice (retry is refused)")
expect(get(f"mathPracticeAttempts/{bid}", s1_token), True, "student reads own batch (retry confirmation)")
expect(get(f"mathPracticeAttempts/{bid}", teacher_token), True, "teacher reads batch of own class")
expect(get(f"mathPracticeAttempts/{bid}", other_teacher_token), False, "teacher cannot read batch of other class")
expect(save_batch(s1_token, batch(s1_uid, s1_email, A, [answer()])), True, "partial batch (1 answer) at practice end")
# 4: typed into the answer sheet and equal to none of the four choices (answer-sheet.js)
expect(save_batch(s1_token, batch(s1_uid, s1_email, A, [answer(selected=4)])), True, "typed answer that equals no choice")
expect(save_batch(s1_token, batch(s1_uid, s1_email, A, [answer() for _ in range(6)])), False, "more than five answers refused")
expect(save_batch(s1_token, batch(s1_uid, s1_email, A, [])), False, "empty batch refused")
expect(save_batch(s1_token, batch(s1_uid, s1_email, A, five[:2], n=3)), False, "count must match answers")
dup = answer()
expect(save_batch(s1_token, batch(s1_uid, s1_email, A, [dup, dup])), False, "same answer twice in one batch refused")
ids_bad = batch(s1_uid, s1_email, A, [answer(), answer()])
ids_bad["ids"] = list(reversed(ids_bad["ids"]))
expect(save_batch(s1_token, ids_bad), False, "answer IDs must match the ID list")
for i, (label, over) in enumerate([
        ("answer with invalid choice", {"selected": 5}),
        ("answer with non-boolean result", {"correct": "yes"}),
        ("answer without question", {"questionId": ""}),
        ("answer with unknown field", {"score": 100}),
        ("answer dated in the future", {"answeredAt": int(_time.time() * 1000) + 3600000}),
        ("answer queued for over 400 days", {"answeredAt": int(_time.time() * 1000) - 401 * 86400000}),
        ("answer with oversized text", {"materialTitle": "x" * 2001}),
        ("answer missing a field", {"reviewKey": None}),
        ("answer with non-text field", {"subunit": 3})]):
    # The faulty answer is the last of five, so every position of the batch is checked.
    rows = [answer() for _ in range(4)] + [answer(**over)]
    expect(save_batch(s1_token, batch(s1_uid, s1_email, A, rows)), False, label + " refused (5th position)")
expect(save_batch(s1_token, batch(s1_uid, s1_email, A, [answer(), answer(selected=-1)])), False, "invalid 2nd answer refused")
expect(save_batch(s1_token, batch(s2_uid, s2_email, A, [answer()])), False, "batch for another student refused")
expect(save_batch(s1_token, batch(s1_uid, s1_email, C, [answer()])), False, "batch tagged with other class refused")
expect(save_batch(s1_token, batch(s1_uid, s1_email, A, [answer()], date="12/14")), False, "batch with malformed date refused")
expect(save_batch(s1_token, batch(s1_uid, s1_email, A, [answer()], v=3)), False, "unknown record version refused")
expect(save_batch(s1_token, batch(s1_uid, s1_email, A, [answer()], extra=1)), False, "batch with unknown field refused")
expect(commit(s1_token, put(f"mathPracticeAttempts/{bid}", {"n": 1}, (), ["n"])), False, "batch cannot be rewritten")
expect(commit(s1_token, delete(f"mathPracticeAttempts/{bid}")), False, "batch cannot be deleted")
expect(save_batch(s2_token, batch(s2_uid, s2_email, A, [answer()])), False, "pending student cannot save batch")
expect(commit(s2_token, create(f"mathPracticeAttempts/{uuid4()}", attempt(s2_uid, s2_email, A), ("createdAt",))), False, "pending student cannot save")
expect(get(f"mathPracticeAttempts/{rec}", teacher_token), True, "teacher reads own class record")
expect(get(f"mathPracticeAttempts/{rec}", other_teacher_token), False, "teacher cannot read other class record")
expect(get(f"mathPracticeAttempts/{rec}", s2_token), False, "student cannot read another student's record")
expect(query(teacher_token, "mathPracticeAttempts", {"classId": A}, 100)[0], True, "teacher queries own class records")
expect(query(other_teacher_token, "mathPracticeAttempts", {"classId": A}, 100)[0], False, "teacher cannot query other class records")
expect(query(s2_token, "mathPracticeAttempts", {"classId": A}, 100)[0], False, "student cannot query class records")

# --- Suspension / resume --------------------------------------------------------------------------
expect(review(s1_uid, teacher_token, teacher_uid, status="suspended"), True, "teacher suspends")
expect(commit(s1_token, create(f"mathPracticeAttempts/{uuid4()}", attempt(s1_uid, s1_email, A), ("createdAt",))), False, "suspended session cannot save")
expect(save_batch(s1_token, batch(s1_uid, s1_email, A, [answer()])), False, "suspended session cannot send queued batch")
expect(get(f"mathPracticeAttempts/{rec}", s1_token), False, "suspended session cannot read history")
expect(review(s1_uid, teacher_token, teacher_uid, status="approved"), True, "teacher resumes")
expect(get(f"mathPracticeAttempts/{rec}", s1_token), True, "resumed session reads history")

# --- Class change (A -> B, both managed) ----------------------------------------------------------
move = lambda token, actor, writes: commit(token, *writes)
access_change = put(f"mpAccess/{s1_uid}", {"classId": B, "number": 5, "updatedBy": teacher_uid}, ("updatedAt",),
                    ["classId", "number", "updatedBy", "updatedAt"])
new_seat = create(f"mpRoster/{B}_5", {"uid": s1_uid, "classId": B, "number": 5})
expect(commit(teacher_token, access_change, new_seat), False, "class change must release old seat")
expect(commit(teacher_token, access_change, delete(f"mpRoster/{A}_1")), False, "class change must claim new seat")
expect(commit(teacher_token, delete(f"mpRoster/{A}_1")), False, "seat still held cannot be released")
other_change = put(f"mpAccess/{s1_uid}", {"classId": C, "number": 5, "updatedBy": teacher_uid}, ("updatedAt",),
                   ["classId", "number", "updatedBy", "updatedAt"])
expect(commit(teacher_token, other_change, create(f"mpRoster/{C}_5", {"uid": s1_uid, "classId": C, "number": 5}),
              delete(f"mpRoster/{A}_1")), False, "teacher cannot move a student into an unmanaged class")
expect(commit(teacher_token, access_change, new_seat, delete(f"mpRoster/{A}_1")), True, "class change within managed classes")
expect(register(s2_uid, s2_token, A, 1), False, "registered student cannot re-apply")
s3_uid, s3_token, _ = google("s3")
expect(register(s3_uid, s3_token, A, 1), True, "released seat can be claimed")
expect(commit(s1_token, create(f"mathPracticeAttempts/{uuid4()}", attempt(s1_uid, s1_email, B), ("createdAt",))), True, "record follows new class")

# --- Rejection ------------------------------------------------------------------------------------
expect(commit(teacher_token, delete(f"mpAccess/{s3_uid}")), False, "rejection must free the seat")
expect(commit(teacher_token, delete(f"mpRoster/{A}_1")), False, "seat of pending applicant stays held")
expect(commit(other_teacher_token, delete(f"mpAccess/{s3_uid}"), delete(f"mpRoster/{A}_1")), False, "other teacher cannot reject")
expect(commit(teacher_token, delete(f"mpAccess/{s3_uid}"), delete(f"mpRoster/{A}_1")), True, "teacher rejects application")
expect(commit(teacher_token, delete(f"mpAccess/{s1_uid}"), delete(f"mpRoster/{B}_5")), False, "approved student cannot be deleted")

# --- Year end -------------------------------------------------------------------------------------
expect(review(s2_uid, admin_token, admin_uid, status="graduated"), True, "administrator graduates")
expect(get("mathPracticeMaterials/published", s2_token), False, "graduated account has no access")

# --- Emergency stop -------------------------------------------------------------------------------
pause = lambda token, actor, flag: commit(token, put("mpSettings/access", {"paused": flag, "updatedBy": actor}, ("updatedAt",)))
expect(pause(teacher_token, teacher_uid, True), False, "teacher cannot set emergency stop")
expect(pause(s1_token, s1_uid, True), False, "student cannot set emergency stop")
expect(pause(admin_token, teacher_uid, True), False, "emergency stop records the real administrator")
expect(pause(admin_token, admin_uid, True), True, "administrator sets emergency stop")
expect(get(f"mathPracticeAttempts/{rec}", s1_token), False, "emergency stop blocks students")
expect(save_batch(s1_token, batch(s1_uid, s1_email, B, [answer()])), False, "emergency stop blocks queued batch")
expect(query(teacher_token, "mpAccess", {"classId": A, "role": "student"}, 100)[0], False, "emergency stop blocks teachers")
expect(get(f"mpAccess/{s1_uid}", admin_token), True, "administrator keeps access during stop")
expect(pause(admin_token, admin_uid, False), True, "administrator lifts emergency stop")
expect(get(f"mathPracticeAttempts/{rec}", s1_token), True, "access restored after stop")
expect(save_batch(s1_token, batch(s1_uid, s1_email, B, [answer() for _ in range(5)])), True, "five-answer batch within the Rules expression limit while the stop setting exists")

# --- Question delivery (content-addressed catalog and unit files) ---------------------------------
H = "a" * 64
seed("mpCatalog/current", {"release": "r1", "body": "{}", "count": 1})
seed(f"mpCatalogPages/{H}", {"body": "{}"})
seed(f"mpUnits/{H}", {"body": "[]"})
seed("mpReleases/r1", {"body": "{}", "count": 1})
outsider_uid, outsider_token, _ = google("outsider")
expect(get("mpCatalog/current", outsider_token), False, "unregistered user cannot read catalog root")
expect(get(f"mpCatalogPages/{H}", outsider_token), False, "unregistered user cannot read catalog page")
expect(get("mpCatalog/current", s1_token), True, "approved student reads catalog root")
expect(get(f"mpCatalogPages/{H}", s1_token), True, "approved student reads catalog page")
expect(get("mpCatalog/current", s3_token), False, "pending or rejected applicant cannot read catalog root")
expect(get(f"mpUnits/{H}", outsider_token), False, "unregistered user cannot read question bodies")
expect(get("mpCatalog/current", anon_token), False, "anonymous cannot read catalog")
expect(get(f"mpUnits/{H}", anon_token), False, "anonymous cannot read question bodies")
expect(get(f"mpUnits/{H}", s3_token), False, "pending or rejected applicant cannot read question bodies")
expect(get(f"mpUnits/{H}", s1_token), True, "approved student reads question bodies")
expect(get(f"mpUnits/{H}", teacher_token), True, "teacher reads question bodies")
expect(query(s1_token, "mpUnits", {}, 10)[0], False, "question bodies cannot be listed in bulk")
expect(query(s1_token, "mpCatalogPages", {}, 10)[0], False, "catalog pages cannot be listed")
expect(commit(admin_token, put(f"mpUnits/{'b' * 64}", {"body": "[]"})), False, "no client, not even an administrator, writes question bodies")
expect(commit(admin_token, put("mpCatalog/current", {"release": "x", "body": "{}", "count": 0})), False, "no client switches the live release")
expect(get("mpReleases/r1", admin_token), True, "administrator reads release history")
expect(get("mpReleases/r1", teacher_token), False, "teacher cannot read release history")
expect(review(s1_uid, teacher_token, teacher_uid, status="suspended"), True, "suspend for delivery check")
expect(get(f"mpUnits/{H}", s1_token), False, "suspended student cannot read question bodies")
expect(get("mpCatalog/current", s1_token), False, "suspended student cannot read catalog root (device cache unusable)")
expect(get(f"mpCatalogPages/{H}", s1_token), False, "suspended student cannot read catalog page")
expect(review(s1_uid, teacher_token, teacher_uid, status="approved"), True, "resume after delivery check")
expect(pause(admin_token, admin_uid, True), True, "stop for delivery check")
expect(get(f"mpUnits/{H}", s1_token), False, "emergency stop blocks question bodies")
expect(get("mpCatalog/current", s1_token), False, "emergency stop blocks catalog root (device cache unusable)")
expect(get("mpCatalog/current", teacher_token), False, "emergency stop blocks catalog root for teachers")
expect(get("mpCatalog/current", admin_token), True, "administrator reads catalog root during stop")
expect(get(f"mpUnits/{H}", admin_token), True, "administrator reads question bodies during stop")
expect(pause(admin_token, admin_uid, False), True, "lift stop after delivery check")

# --- Weekly challenge on formal classes -----------------------------------------------------------
week = {"id": "w1", "n": 1, "families": [{"ids": ["q"]}], "min": 1, "lock": 5, "start": "2026-12-14", "end": "2026-12-20"}
expect(commit(teacher_token, put(f"mpClasses/{B}/weekly/current", {**week, "updatedBy": teacher_uid})), True, "teacher sets weekly for own class")
expect(commit(other_teacher_token, put(f"mpClasses/{B}/weekly/current", {**week, "updatedBy": other_teacher_uid})), False, "teacher cannot set weekly for other class")
expect(commit(teacher_token, put(f"mpClasses/{OLD}/weekly/current", {**week, "updatedBy": teacher_uid})), False, "no weekly for inactive class")
expect(commit(s1_token, put(f"mpClasses/{B}/weekly/current", {**week, "updatedBy": s1_uid})), False, "student cannot set weekly")
expect(get(f"mpClasses/{B}/weekly/current", s1_token), True, "student of the class reads weekly settings")
expect(get(f"mpClasses/{B}/weekly/current", s2_token), False, "student of another class or graduate cannot read weekly")

# --- 4-digit attendance numbers, Weekly release switch and ending a Weekly delivery ---------------
n4_uid, n4_token, _ = google("four-digit")
expect(register(n4_uid, n4_token, A, 10000), False, "attendance number above 9999 refused")
expect(register(n4_uid, n4_token, A, 2301), True, "4-digit attendance number (grade, class, number) accepted")


def weekly_flag(token, actor, enabled):
    return commit(token, put("mpSettings/weeklyRelease", {"enabled": enabled, "updatedBy": actor}, ("updatedAt",)))


expect(weekly_flag(teacher_token, teacher_uid, True), False, "teacher cannot switch Weekly release")
expect(weekly_flag(s1_token, s1_uid, True), False, "student cannot switch Weekly release")
expect(weekly_flag(admin_token, teacher_uid, True), False, "Weekly release records the real administrator")
expect(weekly_flag(admin_token, admin_uid, True), True, "administrator switches Weekly release on")
expect(get("mpSettings/weeklyRelease", s1_token), True, "signed-in users read the Weekly release switch")
seed(f"mpClasses/{B}/weekly/event", {"id": "00000000-0000-0000-0000-000000000000", "n": 10})
expect(commit(other_teacher_token, delete(f"mpClasses/{B}/weekly/event")), False, "teacher of another class cannot end Weekly")
expect(commit(s1_token, delete(f"mpClasses/{B}/weekly/event")), False, "student cannot end Weekly")
expect(commit(teacher_token, delete(f"mpClasses/{B}/weekly/event")), True, "teacher ends Weekly for own class")
expect(weekly_flag(admin_token, admin_uid, False), True, "administrator switches Weekly release off")

# --- Legacy data ----------------------------------------------------------------------------------
seed("rankings/legacy", {"score": 1})
expect(get("rankings/legacy", admin_token), False, "legacy rankings unreachable even for administrator")
expect(get("rankings/legacy", anon_token), False, "legacy rankings unreachable for anonymous sessions")

print(json.dumps({"accountChecks": len(results), "passed": sum(ok for _, ok in results)}))
