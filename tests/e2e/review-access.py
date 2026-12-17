"""5min Review studio access policy (items, class deliveries, answer keys, submissions) on the isolated emulator.

Run with the same emulator configuration as final-access.py (ports 8288 / 9298, project demo-mp-final).
Only synthetic identities (example.invalid) and synthetic content are used.
"""
import json
import hashlib
from datetime import datetime, timedelta, timezone
from urllib.request import Request, urlopen
from urllib.parse import urlencode
from urllib.error import HTTPError
from uuid import uuid4

project = "demo-mp-final"
path = f"projects/{project}/databases/(default)/documents"
db = f"http://127.0.0.1:8288/v1/{path}"
idt = "http://127.0.0.1:9298/identitytoolkit.googleapis.com/v1/accounts"
results = []


class TS(str):
    """A timestamp value (RFC 3339)."""


def at(delta):
    return TS((datetime.now(timezone.utc) + delta).strftime("%Y-%m-%dT%H:%M:%S.%fZ"))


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
    if isinstance(item, TS):
        return {"timestampValue": str(item)}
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
    return body["localId"], body["idToken"]


def put(document, fields, times=(), mask=None):
    item = {"update": {"name": path + "/" + document, "fields": encode(fields)}}
    if times:
        item["updateTransforms"] = [{"fieldPath": f, "setToServerValue": "REQUEST_TIME"} for f in times]
    if mask is not None:
        item["updateMask"] = {"fieldPaths": mask}
    return item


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


def query(token, parent, collection, filters=None, limit=25, order=None):
    terms = [{"fieldFilter": {"field": {"fieldPath": k}, "op": "EQUAL", "value": value(v)}} for k, v in (filters or {}).items()]
    q = {"from": [{"collectionId": collection}], "limit": limit}
    if terms:
        q["where"] = {"compositeFilter": {"op": "AND", "filters": terms}}
    if order:
        q["orderBy"] = [{"field": {"fieldPath": order}, "direction": "DESCENDING"}]
    status, rows = call(db + ("/" + parent if parent else "") + ":runQuery", token, "POST", {"structuredQuery": q})
    return status, [r["document"]["name"].rsplit("/", 1)[-1] for r in rows if "document" in r] if status == 200 else []


# --- Accounts and classes ---------------------------------------------------------------------------
A, B, OFF = "2026-rv-a", "2026-rv-b", "2026-rv-off"
for cid, active in ((A, True), (B, True), (OFF, False)):
    seed(f"mpClasses/{cid}", {"name": cid, "schoolYear": 2026, "active": active})
admin_uid, admin_token = google("admin")
seed(f"mpAccess/{admin_uid}", {"role": "admin", "status": "approved"})
t_uid, t_token = google("teacher")
seed(f"mpAccess/{t_uid}", {"role": "teacher", "status": "approved", "classIds": [A, OFF]})
t2_uid, t2_token = google("teacher-b")
seed(f"mpAccess/{t2_uid}", {"role": "teacher", "status": "approved", "classIds": [B]})
students = {}
for label, cid, number, status in (("s1", A, 1, "approved"), ("s2", A, 2, "approved"), ("s3", A, 3, "approved"),
                                    ("sb", B, 1, "approved"), ("sp", A, 9, "pending"), ("ss", A, 8, "suspended")):
    uid, token = google(label)
    seed(f"mpAccess/{uid}", {"role": "student", "status": status, "name": "合成", "classId": cid, "number": number})
    students[label] = (uid, token)
s1_uid, s1_token = students["s1"]


# --- Items ------------------------------------------------------------------------------------------
def content(stem="合成：$1+1$ = {{ア}}", answer="2"):
    return json.dumps({"format": "guided", "stem": stem, "blanks": [{"label": "ア", "kind": "number", "answer": answer}],
                       "solution": "合成解説"}, ensure_ascii=False)


def sha(text):
    return hashlib.sha256(text.encode()).hexdigest()


def item_row(actor, text=None, **over):
    text = text or content()
    row = {"title": "合成問題", "subject": "数学Ⅱ", "scope": "合成", "format": "guided", "origin": "own", "rightsConfirmed": False,
           "content": text, "hash": sha(text), "status": "draft", "approvedHash": "", "approvedBy": "", "createdBy": actor,
           "updatedBy": actor}
    row.update(over)
    return row


def create_item(token, actor, item_id, **over):
    return commit(token, put(f"mpReviewItems/{item_id}", item_row(actor, **over), ("createdAt", "updatedAt")))


def patch_item(token, item_id, fields):
    return commit(token, put(f"mpReviewItems/{item_id}", fields, ("updatedAt",), list(fields) + ["updatedAt"]))


I1, I2, I3, IX = "itemA0001", "itemA0002", "itemA0003", "itemB0001"
expect(create_item(t_token, t_uid, I1), True, "teacher creates a draft item")
expect(create_item(s1_token, s1_uid, "itemS0001"), False, "student cannot create items")
expect(create_item(t_token, t_uid, "itemA0009", status="approved", approvedHash=sha(content()), approvedBy=t_uid), False,
       "a new item cannot be created already approved")
expect(create_item(t_token, t2_uid, "itemA0010"), False, "createdBy is the real author")
expect(create_item(t_token, t_uid, "itemA0011", origin="original", rightsConfirmed=False), False,
       "original problems need confirmed rights")
expect(create_item(t_token, t_uid, "itemA0012", origin="original", rightsConfirmed=True), True,
       "original problems with confirmed rights are accepted")
expect(create_item(t_token, t_uid, "itemA0013", hash="not-a-hash"), False, "hash must be a SHA-256")
expect(create_item(t_token, t_uid, "itemA0014", extra="x"), False, "unknown fields are refused")
expect(create_item(t_token, t_uid, "bad id!"), False, "item IDs are restricted")
expect(get(f"mpReviewItems/{I1}", s1_token), False, "student cannot read items (answers inside)")
expect(query(s1_token, "", "mpReviewItems")[0], False, "student cannot list items")
expect(get(f"mpReviewItems/{I1}", t2_token), True, "another teacher reads items for reuse")
expect(query(t2_token, "", "mpReviewItems", limit=100)[0], True, "staff list items (limit 100)")
expect(query(t2_token, "", "mpReviewItems", limit=101)[0], False, "item list is capped at 100")

approve = lambda token, actor, item_id, text=None: patch_item(token, item_id, {
    "status": "approved", "approvedHash": sha(text or content()), "approvedBy": actor, "updatedBy": actor})
expect(approve(t2_token, t2_uid, I1), False, "another teacher cannot approve the item")
expect(patch_item(t_token, I1, {"status": "approved", "approvedHash": "0" * 64, "approvedBy": t_uid, "updatedBy": t_uid}), False,
       "approval must name the saved content hash")
changed = content(answer="3")
expect(patch_item(t_token, I1, {"status": "approved", "approvedHash": sha(changed), "approvedBy": t_uid, "updatedBy": t_uid,
                                "content": changed, "hash": sha(changed)}), False,
       "content cannot change in the approving write")
expect(approve(t_token, t_uid, I1), True, "author approves the saved content")
expect(patch_item(t_token, I1, {"content": changed, "hash": sha(changed), "updatedBy": t_uid}), False,
       "changing an approved item's content while keeping the approval is refused")
expect(patch_item(t_token, I1, {"title": "合成問題（改題）", "updatedBy": t_uid}), True,
       "title change keeps the approval")
expect(commit(t_token, delete(f"mpReviewItems/{I1}")), False, "an approved item cannot be deleted")
expect(create_item(t_token, t_uid, I2), True, "teacher creates a second item")
expect(approve(t_token, t_uid, I2), True, "teacher approves the second item")
expect(patch_item(t_token, I2, {"content": changed, "hash": sha(changed), "status": "draft", "approvedHash": "", "approvedBy": "",
                                "updatedBy": t_uid}), True, "editing content drops the approval (back to draft)")
expect(create_item(t_token, t_uid, I3), True, "teacher creates a third item (stays draft)")
expect(patch_item(t2_token, I3, {"title": "乗っ取り", "updatedBy": t2_uid}), False, "another teacher cannot edit the item")
expect(patch_item(admin_token, I3, {"title": "管理者修正", "updatedBy": admin_uid}), True, "administrator can edit any item")
expect(create_item(t2_token, t2_uid, IX), True, "teacher of class B creates an item")
expect(approve(t2_token, t2_uid, IX), True, "teacher of class B approves own item")


# --- Deliveries -------------------------------------------------------------------------------------
def delivery(actor, items, hashes=None, n=None, until=None, minutes=5, **over):
    row = {"title": "合成配信", "minutes": minutes, "n": len(items) if n is None else n,
           "questions": [{"id": i, "title": "合成", "format": "guided", "stem": "合成 {{ア}}",
                          "blanks": [{"label": "ア", "kind": "number"}]} for i in items],
           "itemIds": items, "hashes": hashes or [sha(content()) for _ in items], "until": until or at(timedelta(hours=1)),
           "createdBy": actor}
    row.update(over)
    return row


def deliver(token, actor, cid, did, items, key=True, **over):
    writes = [put(f"mpClasses/{cid}/reviews/{did}", delivery(actor, items, **over), ("from", "createdAt"))]
    if key:
        writes.append(put(f"mpClasses/{cid}/reviewKeys/{did}", {"key": json.dumps([{"answers": ["2"]}]), "createdBy": actor}))
    return commit(token, *writes)


D1 = str(uuid4())
expect(deliver(t_token, t_uid, A, str(uuid4()), [I1], key=False), False, "a delivery needs its answer key in the same batch")
expect(deliver(t_token, t_uid, A, str(uuid4()), [I3]), False, "draft items cannot be delivered")
expect(deliver(t_token, t_uid, A, str(uuid4()), [I2], hashes=[sha(changed)]), False,
       "an item whose approval was dropped cannot be delivered")
expect(deliver(t_token, t_uid, A, str(uuid4()), [I1], hashes=["0" * 64]), False, "the delivered hash must be the approved one")
expect(deliver(t_token, t_uid, A, str(uuid4()), [I1, I1]), False, "the same item cannot be delivered twice")
expect(deliver(t_token, t_uid, A, str(uuid4()), [I1], n=2), False, "the question count must match")
expect(deliver(t_token, t_uid, A, str(uuid4()), [I1], minutes=0), False, "minutes must be 1-60")
expect(deliver(t_token, t_uid, A, str(uuid4()), [I1], until=at(timedelta(days=15))), False, "deliveries last at most 14 days")
expect(deliver(t_token, t_uid, A, str(uuid4()), [I1], until=at(timedelta(minutes=-1))), False, "end time must be in the future")
expect(deliver(t2_token, t2_uid, A, str(uuid4()), [I1]), False, "teacher of another class cannot deliver to class A")
expect(deliver(s1_token, s1_uid, A, str(uuid4()), [I1]), False, "student cannot deliver")
expect(deliver(t_token, t_uid, OFF, str(uuid4()), [I1]), False, "no delivery to an inactive class")
expect(deliver(t_token, t_uid, A, "not-a-uuid", [I1]), False, "delivery IDs are UUIDs")
expect(deliver(t_token, t_uid, A, D1, [I1, IX]), True, "teacher delivers approved items (own and another teacher's) to class A")
expect(deliver(t_token, t_uid, A, D1, [I1]), False, "a delivery cannot be overwritten")

expect(get(f"mpClasses/{A}/reviews/{D1}", s1_token), True, "class member reads the delivered questions")
expect(query(s1_token, f"mpClasses/{A}", "reviews", limit=1, order="until")[0], True, "class member finds the latest delivery")
expect(get(f"mpClasses/{A}/reviews/{D1}", students["sb"][1]), False, "student of another class cannot read the delivery")
expect(get(f"mpClasses/{A}/reviews/{D1}", students["sp"][1]), False, "pending student cannot read the delivery")
expect(get(f"mpClasses/{A}/reviews/{D1}", students["ss"][1]), False, "suspended student cannot read the delivery")
expect(get(f"mpClasses/{A}/reviewKeys/{D1}", s1_token), False, "student cannot read the answers before submitting")
expect(get(f"mpClasses/{A}/reviewKeys/{D1}", t_token), True, "teacher reads the answer key")
expect(get(f"mpClasses/{A}/reviewKeys/{D1}", t2_token), False, "teacher of another class cannot read the answer key")


# --- Submissions ------------------------------------------------------------------------------------
def submission(uid, did, cid=A, seat=1, **over):
    row = {"uid": uid, "classId": cid, "deliveryId": did, "title": "合成配信", "seat": seat, "answers": json.dumps([["2"]]),
           "elapsedMs": 120000}
    row.update(over)
    return row


def submit(token, uid, did, doc_uid=None, **over):
    return commit(token, put(f"mpReviewSubmissions/{did}_{doc_uid or uid}", submission(uid, did, **over), ("submittedAt",)))


expect(200 if get(f"mpReviewSubmissions/{D1}_{s1_uid}", s1_token) == 404 else 403, True,
       "student checks own (missing) submission: allowed, not found")
expect(get(f"mpReviewSubmissions/{D1}_{students['s2'][0]}", s1_token), False, "student cannot probe another student's submission")
expect(submit(s1_token, s1_uid, D1, seat=2), False, "seat must be the student's own number")
expect(submit(s1_token, students["s2"][0], D1, doc_uid=students["s2"][0], seat=2), False, "cannot submit for another student")
expect(submit(s1_token, s1_uid, D1, answers="x" * 4001), False, "answers are size-limited")
expect(submit(s1_token, s1_uid, D1, score=5), False, "no self-reported score field")
expect(submit(students["sb"][1], students["sb"][0], D1, cid=A), False, "student of another class cannot submit")
expect(submit(students["sp"][1], students["sp"][0], D1, seat=9), False, "pending student cannot submit")
expect(submit(s1_token, s1_uid, D1), True, "student submits once")
expect(submit(s1_token, s1_uid, D1), False, "a second submission is refused")
expect(get(f"mpClasses/{A}/reviewKeys/{D1}", s1_token), True, "after submitting, the student reads answers and solutions")
expect(get(f"mpClasses/{A}/reviewKeys/{D1}", students["s2"][1]), False, "a classmate who has not submitted still cannot")
expect(query(s1_token, "", "mpReviewSubmissions", {"uid": s1_uid})[0], True, "student lists own submissions")
expect(query(s1_token, "", "mpReviewSubmissions", {"classId": A, "deliveryId": D1})[0], False,
       "student cannot list the class's submissions")
expect(query(t_token, "", "mpReviewSubmissions", {"classId": A, "deliveryId": D1}, limit=100)[0], True,
       "teacher lists the class's submissions")
expect(query(t2_token, "", "mpReviewSubmissions", {"classId": A, "deliveryId": D1})[0], False,
       "teacher of another class cannot list them")
expect(commit(s1_token, delete(f"mpReviewSubmissions/{D1}_{s1_uid}")), False, "submissions cannot be deleted by the student")

# Ending early opens the answers to the whole class and closes submissions (after a 2-minute grace).
end = lambda token, cid, did, **f: commit(token, put(f"mpClasses/{cid}/reviews/{did}", f, ("until",) if not f else (), ["until"]))
expect(commit(t_token, put(f"mpClasses/{A}/reviews/{D1}", {"title": "改変"}, (), ["title"])), False, "a delivery's content cannot change")
expect(end(t2_token, A, D1), False, "teacher of another class cannot end the delivery")
expect(end(s1_token, A, D1), False, "student cannot end the delivery")
expect(end(t_token, A, D1, until=at(timedelta(days=3))), False, "the end can only move to now")
expect(end(t_token, A, D1), True, "teacher ends the delivery early")
expect(get(f"mpClasses/{A}/reviewKeys/{D1}", students["s2"][1]), False,
       "during the 2-minute submission grace, classmates still cannot read the answers")

PAST = str(uuid4())
seed(f"mpClasses/{A}/reviews/{PAST}", {"title": "合成", "n": 1, "from": at(timedelta(hours=-2)), "until": at(timedelta(hours=-1))})
seed(f"mpClasses/{A}/reviewKeys/{PAST}", {"key": "[]", "createdBy": t_uid})
expect(get(f"mpClasses/{A}/reviewKeys/{PAST}", students["s2"][1]), True, "after the delivery closed, classmates read answers")
expect(get(f"mpClasses/{A}/reviewKeys/{PAST}", students["sb"][1]), False, "students of other classes still cannot")
expect(submit(students["s3"][1], students["s3"][0], PAST, seat=3), False, "no submission after the delivery closed")
expect(submit(students["s3"][1], students["s3"][0], str(uuid4()), seat=3), False, "no submission to a missing delivery")
expect(commit(t_token, delete(f"mpClasses/{A}/reviews/{PAST}"), delete(f"mpClasses/{A}/reviewKeys/{PAST}")), True,
       "teacher removes a delivery of own class")

# --- 教材から作成: references to catalog questions only -------------------------------------------------
def bank_row(actor, ids, n=None, **over):
    row = {"title": "合成単元", "minutes": 5, "n": len(ids) if n is None else n, "source": "bank",
           "refs": [{"s": "数学Ⅱ", "m": "synthetic-m", "q": r} for r in ids], "until": at(timedelta(hours=1)), "createdBy": actor}
    row.update(over)
    return row


def bank_deliver(token, actor, cid, did, ids, **over):
    return commit(token, put(f"mpClasses/{cid}/reviews/{did}", bank_row(actor, ids, **over), ("from", "createdAt")))


DB = str(uuid4())
expect(bank_deliver(t_token, t_uid, A, DB, ["q1", "q2"]), True, "teacher delivers 2 catalog questions by reference (no key document)")
expect(get(f"mpClasses/{A}/reviews/{DB}", s1_token), True, "class member reads the reference delivery")
expect(get(f"mpClasses/{A}/reviews/{DB}", students["sb"][1]), False, "student of another class cannot read it")
expect(bank_deliver(t_token, t_uid, A, str(uuid4()), ["q1"], questions=[{"stem": "本文"}]), False,
       "a reference delivery cannot carry question bodies")
expect(bank_deliver(t_token, t_uid, A, str(uuid4()), ["q1"], answers=["0"]), False, "a reference delivery cannot carry answers")
expect(bank_deliver(t_token, t_uid, A, str(uuid4()), ["q1"], source="items"), False, "the source must be the catalog")
expect(bank_deliver(t_token, t_uid, A, str(uuid4()), ["q1"], n=2), False, "the question count must match the references")
expect(bank_deliver(t_token, t_uid, A, str(uuid4()), [f"q{i}" for i in range(11)]), False, "at most 10 questions")
expect(bank_deliver(t_token, t_uid, A, str(uuid4()), [""]), False, "an empty question ID is refused")
expect(bank_deliver(t_token, t_uid, A, str(uuid4()), ["q1"], refs=[{"s": "数学Ⅱ", "m": "m", "q": "q1", "text": "本文"}]), False,
       "a reference has only subject, material and question ID")
expect(bank_deliver(t_token, t_uid, A, str(uuid4()), ["q1"], refs=["q1"]), False, "a reference is a map")
expect(bank_deliver(t_token, t_uid, A, str(uuid4()), ["q1"], minutes=61), False, "reference delivery: minutes must be 1-60")
expect(bank_deliver(t_token, t_uid, A, str(uuid4()), ["q1"], until=at(timedelta(days=15))), False, "reference delivery: at most 14 days")
expect(bank_deliver(t2_token, t2_uid, A, str(uuid4()), ["q1"]), False, "teacher of another class cannot deliver references to class A")
expect(bank_deliver(s1_token, s1_uid, A, str(uuid4()), ["q1"]), False, "student cannot deliver references")
expect(bank_deliver(t_token, t_uid, OFF, str(uuid4()), ["q1"]), False, "no reference delivery to an inactive class")
expect(bank_deliver(t_token, t_uid, A, DB, ["q3"]), False, "a reference delivery cannot be overwritten")
expect(submit(students["s2"][1], students["s2"][0], DB, seat=2), True, "a class member submits once to a reference delivery")
expect(submit(students["s2"][1], students["s2"][0], DB, seat=2), False, "a second submission is refused")
expect(end(t_token, A, DB), True, "teacher ends a reference delivery early")
expect(commit(t_token, delete(f"mpClasses/{A}/reviews/{DB}")), True, "teacher removes the reference delivery")

# Emergency stop closes the studio for teachers and students alike (administrators keep access).
seed("mpSettings/access", {"paused": True})
expect(get(f"mpReviewItems/{I1}", t_token), False, "emergency stop: teacher cannot read items")
expect(submit(students["s2"][1], students["s2"][0], str(uuid4()), seat=2), False, "emergency stop: no submissions")
expect(get(f"mpReviewItems/{I1}", admin_token), True, "emergency stop: administrator still reads items")
seed("mpSettings/access", {"paused": False})

print(json.dumps({"reviewChecks": len(results), "passed": sum(ok for _, ok in results)}))
