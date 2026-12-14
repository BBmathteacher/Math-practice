"""Authorization matrix against the isolated demo emulator on ports 8288 and 9298."""
import json
from urllib.request import Request, urlopen
from urllib.parse import urlencode
from urllib.error import HTTPError
from uuid import uuid4

project = "demo-mp-final"
path = f"projects/{project}/databases/(default)/documents"
db = f"http://127.0.0.1:8288/v1/{path}"
auth = "http://127.0.0.1:9298/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo"


def call(url, token=None, method="GET", body=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    try:
        data = json.dumps(body).encode() if body is not None else None
        with urlopen(Request(url, data, headers, method=method), timeout=15) as response:
            return response.status, json.loads(response.read())
    except HTTPError as error:
        return error.code, {}


def value(item):
    if isinstance(item, str):
        return {"stringValue": item}
    if isinstance(item, bool):
        return {"booleanValue": item}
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
    assert call(db + "/" + document, "owner", "PATCH", {"fields": fields})[0] == 200


def identity(role, state):
    email = f"{uuid4()}@example.invalid"
    status, identity = call(auth, method="POST", body={
        "email": email, "password": str(uuid4()), "returnSecureToken": True
    })
    assert status == 200
    uid = identity["localId"]
    if state:
        seed("mpAccess/" + uid, encode({"role": role, "status": state}))
    return uid, identity["idToken"], email


def write(document, token, fields, timestamp=False, mask=None):
    item = {"update": {"name": path + "/" + document, "fields": encode(fields)}}
    if timestamp:
        item["updateTransforms"] = [{"fieldPath": "createdAt", "setToServerValue": "REQUEST_TIME"}]
    if mask:
        item["updateMask"] = {"fieldPaths": mask}
    return call(db + ":commit", token, "POST", {"writes": [item]})[0]


def expect(status, allowed, label):
    assert status == (200 if allowed else 403), (label, status, allowed)


actors = {
    "unauthenticated": ("guest", None, ""),
    "pending_student": identity("student", "pending"),
    "approved_student": identity("student", "approved"),
    "suspended_student": identity("student", "suspended"),
    "pending_teacher": identity("teacher", "pending"),
    "approved_teacher": identity("teacher", "approved"),
    "admin": identity("admin", "approved"),
}
teacher = actors["approved_teacher"][0]
seed("mpAccess/"+teacher, encode({"role":"teacher","status":"approved","classIds":["fixture-a"]}))
tag = uuid4().hex[:10]
seed("mathPracticeMaterials/" + tag, encode({"published": True}))
seed("mathPracticeQuestions/" + tag, encode({"published": True}))
seed("mpTrialClasses/999993", {"owner": value(teacher), "expiresAt": {"timestampValue": "2099-01-01T00:00:00Z"}})
seed("mpTrialClasses/999992", {"owner": value(teacher), "expiresAt": {"timestampValue": "2000-01-01T00:00:00Z"}})
seed("mpTrialClasses/999991", {"owner": value(actors["admin"][0]), "expiresAt": {"timestampValue": "2099-01-01T00:00:00Z"}})
seed("mathPracticeAttempts/" + tag, encode({"uid": "someone-else"}))
expected = {}
for name, (uid, token, email) in actors.items():
    student = name == "approved_student"
    staff = name in ("approved_teacher", "admin")
    administrator = name == "admin"
    doc = "mathPracticeAttempts/" + str(uuid4())
    answer = {"uid": uid, "studentEmail": email, "materialId": tag, "questionId": tag,
              "correct": False, "selected": 1}
    own_doc = "mathPracticeAttempts/" + uuid4().hex
    seed(own_doc, encode({"uid": uid}))
    report = {"uid": uid, "questionId": tag, "subject": "数学A", "unit": "",
              "comment": "", "reasons": [0], "status": "未対応"}
    schedule = {"id": tag, "n": 1, "families": [{"ids": [tag]}], "min": 1,
                "lock": 5, "start": "2026-12-13", "end": "2026-12-14"}
    cases = [
        ("material", call(db + "/mathPracticeMaterials/" + tag, token)[0], student or staff),
        ("question_admin", call(db + "/mathPracticeQuestions/" + tag, token)[0], staff),
        ("own_history", call(db + "/" + own_doc, token)[0], student or administrator),
        ("other_history", call(db + "/mathPracticeAttempts/" + tag, token)[0], administrator),
        ("save", write(doc, token, answer, True), student),
        ("forged_save", write("mathPracticeAttempts/" + str(uuid4()), token, {**answer, "uid": "someone-else"}, True), False),
        ("report", write(f"mathPracticeReports/{uid}_{tag}", token, report, True), student),
        ("weekly", write("mpTrialClasses/999993/weekly/current", token, schedule), name == "approved_teacher"),
        ("weekly_expired", write("mpTrialClasses/999992/weekly/current", token, schedule), False),
        ("weekly_admin_owned", write("mpTrialClasses/999991/weekly/current", token, schedule), administrator),
    ]
    if student:
        cases += [
            ("save_again", write(doc, token, answer, True), False),
            ("report_again", write(f"mathPracticeReports/{uid}_{tag}", token, report, True), False),
        ]
    for case, status, allow in cases:
        expect(status, allow, (name, case))
    expected[name] = {case: allow for case, _, allow in cases}
student_report = f"mathPracticeReports/{actors['approved_student'][0]}_{tag}"
expect(call(db + "/" + student_report, actors["admin"][1])[0], True, "admin reads report")
expect(call(db + "/" + student_report, actors["approved_teacher"][1])[0], False, "teacher report denied")
expect(write(student_report, actors["admin"][1], {"status": "確認中"}, mask=["status"]), True, "admin report status")
expect(write(student_report, actors["admin"][1], {"uid": "forged"}, mask=["uid"]), False, "report ownership invariant")

uid, token, _ = identity("student", None)
expect(write(f"mpAccess/{uid}", token, {"role": "student", "status": "approved"}, True), False, "self-approval on create")
expect(write(f"mpAccess/{uid}", token, {"role": "admin", "status": "pending"}, True), False, "self-promotion")
expect(write(f"mpAccess/{uid}", token, {"role": "student", "status": "pending"}, True), True, "registration")
expect(write(f"mpAccess/{uid}", token, {"status": "approved"}, mask=["status"]), False, "self-approval on update")
expect(write(f"mpAccess/{uid}", actors["admin"][1], {"status": "approved"}, mask=["status"]), True, "approve student")
expect(call(db + "/mathPracticeMaterials/" + tag, token)[0], True, "new approval applies with same token")
expect(write(f"mpAccess/{uid}", actors["admin"][1], {"status": "suspended"}, mask=["status"]), True, "suspend student")
expect(call(db + "/mathPracticeMaterials/" + tag, token)[0], False, "suspension applies with same token")
# Auth Emulator produces a Google provider session from this synthetic identity.
google_email = f"{uuid4()}@example.invalid"
status, google = call(auth.replace("signUp","signInWithIdp"), method="POST", body={
    "requestUri":"http://localhost",
    "postBody":urlencode({"providerId":"google.com","id_token":json.dumps({
        "sub":str(uuid4()),"email":google_email,"email_verified":True
    })})
})
assert status == 200, status
google_uid, google_token = google["localId"], google["idToken"]
expect(write(f"mpAccess/{google_uid}", google_token, {"role":"student","status":"pending"}, True), True, "Google registration")
expect(write(f"mpAccess/{google_uid}", google_token, {"status":"approved"}, mask=["status"]), False, "Google cannot self-approve")
expect(write(f"mpAccess/{google_uid}", actors["approved_teacher"][1], {"status":"approved"}, mask=["status"]), False, "unassigned teacher denied")
seed("mpAccess/"+google_uid, encode({"role":"student","status":"pending","reviewerUid":teacher,"classId":"fixture-a"}))
expect(write(f"mpAccess/{google_uid}", actors["approved_teacher"][1], {"role":"admin"}, mask=["role"]), False, "assigned teacher cannot change role")
expect(write(f"mpAccess/{google_uid}", actors["approved_teacher"][1], {"reviewerUid":"other"}, mask=["reviewerUid"]), False, "assigned teacher cannot change delegation")
for state, allowed in (("approved",True), ("suspended",False), ("approved",True)):
    expect(write(f"mpAccess/{google_uid}", actors["approved_teacher"][1], {"status":state}, mask=["status"]), True, "assigned teacher "+state)
    expect(call(db + "/mathPracticeMaterials/" + tag, google_token)[0], allowed, "Google student "+state)
expect(call(db + "/rankings/fixture", google_token)[0], False, "legacy rankings closed by default")
status, anonymous = call(auth, method="POST", body={"returnSecureToken":True})
assert status == 200, status
anon_uid, anon_token = anonymous["localId"], anonymous["idToken"]
expect(write(f"mpAccess/{anon_uid}", anon_token, {"role":"student","status":"pending"}, True), False, "anonymous registration denied")
seed("mpAccess/"+anon_uid, encode({"role":"admin","status":"approved"}))
expect(call(db + "/mpAccess/" + anon_uid, anon_token)[0], False, "anonymous policy read denied")
expect(call(db + "/mathPracticeQuestions/" + tag, anon_token)[0], False, "anonymous admin denied")
# The same teacher cannot see or approve a student whose class is outside the assignment.
other_uid, other_token, _ = identity("student", "pending")
seed("mpAccess/"+other_uid, encode({"role":"student","status":"pending","reviewerUid":teacher,"classId":"fixture-b"}))
expect(call(db + "/mpAccess/" + other_uid, actors["approved_teacher"][1])[0], False, "cross-class get")
expect(write(f"mpAccess/{other_uid}", actors["approved_teacher"][1], {"status":"approved"}, mask=["status"]), False, "cross-class approve")
seed("mpAccess/"+google_uid, encode({"role":"student","status":"pending","reviewerUid":teacher,"classId":"fixture-a"}))

def pending_query(token, filters, limit=25):
    terms=[{"fieldFilter":{"field":{"fieldPath":k},"op":"EQUAL","value":value(v)}} for k,v in filters.items()]
    query={"from":[{"collectionId":"mpAccess"}],"where":{"compositeFilter":{"op":"AND","filters":terms}},"limit":limit}
    return call(db+":runQuery",token,"POST",{"structuredQuery":query})

scope={"role":"student","status":"pending","reviewerUid":teacher,"classId":"fixture-a"}
status, rows = pending_query(actors["approved_teacher"][1],scope)
expect(status,True,"assigned pending list")
assert [item["document"]["name"].rsplit("/",1)[-1] for item in rows if "document" in item] == [google_uid]
expect(pending_query(actors["approved_teacher"][1],{**scope,"classId":"fixture-b"})[0],False,"wrong class list")
expect(pending_query(actors["approved_teacher"][1],{k:v for k,v in scope.items() if k!="classId"})[0],False,"unscoped list")
expect(pending_query(actors["approved_teacher"][1],scope,26)[0],False,"oversized list")
expect(pending_query(google_token,scope)[0],False,"student list denied")
expect(pending_query(actors["admin"][1],{"role":"student","status":"pending"})[0],True,"administrator list")

seed("mpSettings/access",encode({"paused":True}))
approved_uid, approved_token, approved_email = actors["approved_student"]
expect(call(db+"/mathPracticeMaterials/"+tag,approved_token)[0],False,"existing token after emergency pause")
expect(write("mathPracticeAttempts/"+str(uuid4()),approved_token,{"uid":approved_uid,"studentEmail":approved_email,
  "questionId":tag,"materialId":tag,"correct":False,"selected":0},True),False,"existing save after emergency pause")
expect(pending_query(actors["approved_teacher"][1],scope)[0],False,"teacher list during emergency pause")
expect(call(db+"/mathPracticeMaterials/"+tag,actors["admin"][1])[0],True,"admin recovery remains available")
expect(write("mpSettings/access",approved_token,{"paused":False}),False,"student cannot reset emergency")
seed("mpSettings/access",encode({"paused":False}))
expect(call(db+"/mathPracticeMaterials/"+tag,approved_token)[0],True,"existing token after resumption")
seed("rankings/"+tag,encode({"score":1}))
seed("users/"+other_uid,encode({"role":"admin"}))
expect(call(db+"/rankings/"+tag,actors["admin"][1])[0],False,"legacy rankings isolated")
expect(call(db+"/mathPracticeQuestions/"+tag,other_token)[0],False,"legacy administrator ignored")
print(json.dumps({"matrix": expected, "extraChecks": 42}))
