"""REST load check for a dedicated local demo emulator; run after question-bank-emulator.py."""
from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
from runpy import run_path
import time
import urllib.request
import uuid

# Load local demo URLs and fixture helpers, without running their browser test.
support = run_path(str(Path(__file__).with_name("question-bank-emulator.py")))
AUTH_PORT = support["AUTH_PORT"]
STORE = support["STORE"]
request = support["request"]
put = support["put"]


def account(role):
    endpoint = f"http://127.0.0.1:{AUTH_PORT}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake"
    result = request(endpoint, "POST", {
        "email": f"{role}-{uuid.uuid4().hex}@example.test",
        "password": "FixturePassword123!",
        "returnSecureToken": True,
    })
    uid = result["localId"]
    put("users", uid, {"role": role})
    return uid, result["idToken"]


def field_filter(key, value):
    return {"fieldFilter": {"field": {"fieldPath": key}, "op": "EQUAL", "value": value}}


def query(token, collection, filters=()):
    where = None
    if len(filters) == 1:
        where = filters[0]
    elif filters:
        where = {"compositeFilter": {"op": "AND", "filters": filters}}
    structured = {"from": [{"collectionId": collection}]}
    if where:
        structured["where"] = where
    headers = {"Content-Type": "application/json", "Authorization": f"Bearer {token}"}
    body = json.dumps({"structuredQuery": structured}).encode()
    req = urllib.request.Request(f"{STORE}:runQuery", body, headers)
    with urllib.request.urlopen(req, timeout=30) as response:
        payload = response.read()
    rows = json.loads(payload)
    return sum("document" in row for row in rows), len(payload)


def student_session(identity):
    uid, token = identity
    material = query(token, "mathPracticeMaterials", [field_filter("published", {"booleanValue": True})])
    attempts = query(token, "mathPracticeAttempts", [field_filter("uid", {"stringValue": uid})])
    assert material[0] >= 1 and attempts[0] == 0
    return [material, attempts]


def teacher_session(identity):
    _, token = identity
    materials = query(token, "mathPracticeMaterials")
    attempts = query(token, "mathPracticeAttempts")
    unit = query(token, "mathPracticeQuestions", [
        field_filter("materialId", {"stringValue": "fixture"}),
        field_filter("subunit", {"stringValue": "順列"}),
    ])
    assert unit[0] == 6
    return [materials, attempts, unit]


def timed_session(job):
    fn, identity = job
    start = time.monotonic()
    values = fn(identity)
    return values, (time.monotonic() - start) * 1000


def scenario(pool, students, teachers):
    jobs = [(teacher_session, identity) for identity in teachers]
    jobs += [(student_session, identity) for identity in students]
    start = time.monotonic()
    results = list(pool.map(timed_session, jobs))
    times = sorted(delay for _, delay in results)
    values = [item for session, _ in results for item in session]
    elapsed_ms = round((time.monotonic() - start) * 1000)
    return dict(students=len(students), teachers=len(teachers), workers=20, requests=len(values),
                returned_documents=sum(count for count, _ in values),
                firestore_response_bytes=sum(size for _, size in values), elapsed_ms=elapsed_ms,
                p95_session_ms=round(times[(len(times) * 95 + 99) // 100 - 1], 1))


if __name__ == "__main__":
    with ThreadPoolExecutor(max_workers=20) as pool:
        students = list(pool.map(account, ["student"] * 300))
        teachers = list(pool.map(account, ["teacher"] * 5))
        print(json.dumps(scenario(pool, students[:100], teachers[:1])))
        print(json.dumps(scenario(pool, students, teachers)))
