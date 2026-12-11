"""Run against a demo Auth/Firestore emulator and locally installed Firebase compat SDK."""
from datetime import date, timedelta
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import urllib.parse
import urllib.request
import uuid

from playwright.sync_api import sync_playwright
from runpy import run_path

_support = run_path(str(Path(__file__).with_name("question-bank-browser.py")))
FILES, Handler, ROOT, fixture_rows = (_support[k] for k in ("FILES", "Handler", "ROOT", "fixture_rows"))

PROJECT = "demo-mathpractice"
AUTH_PORT = 9199
STORE_PORT = 8180
STORE = f"http://127.0.0.1:{STORE_PORT}/v1/projects/{PROJECT}/databases/(default)/documents"
SDK = Path(os.environ["FIREBASE_SDK_DIR"])


def request(url, method, data, owner=False):
    headers = {"Content-Type": "application/json"}
    if owner:
        headers["Authorization"] = "Bearer owner"
    body = json.dumps(data).encode()
    with urllib.request.urlopen(urllib.request.Request(url, body, headers, method=method), timeout=15) as response:
        return json.load(response)


def field(value):
    if isinstance(value, bool):
        return {"booleanValue": value}
    if isinstance(value, int):
        return {"integerValue": str(value)}
    if isinstance(value, list):
        return {"arrayValue": {"values": [field(x) for x in value]}}
    if isinstance(value, dict):
        return {"mapValue": {"fields": {key: field(x) for key, x in value.items()}}}
    return {"stringValue": value}


def put(collection, key, row):
    return request(f"{STORE}/{collection}/{urllib.parse.quote(key)}", "PATCH",
                   {"fields": {k: field(v) for k, v in row.items()}}, owner=True)


def create_account(role):
    email = f"{role}-{uuid.uuid4().hex}@example.test"
    password = "FixturePassword123!"
    endpoint = f"http://127.0.0.1:{AUTH_PORT}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake"
    account = request(endpoint, "POST", {"email": email, "password": password, "returnSecureToken": True})
    put("users", account["localId"], {"role": role})
    return [email, password, account["localId"]]


def verify(directory, student, teacher, material_id, question_ids):
    import functools
    import http.server
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=directory))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=shutil.which("chromium"), args=["--no-sandbox"])
            page = browser.new_page()
            page.set_default_timeout(10000)
            page.route("https://**/*", lambda route: route.abort())
            page.route("https://www.gstatic.com/firebasejs/10.14.1/*", lambda route: route.fulfill(
                path=SDK / route.request.url.rsplit("/", 1)[-1], content_type="application/javascript"))
            payloads = []
            page.on("response", lambda response: payloads.append(response) if "/question-bank/" in response.url else None)
            page.goto(f"http://127.0.0.1:{server.server_port}/?emulator=1")
            page.wait_for_function("Boolean(window.mathPracticeFirebase?.auth)")
            page.evaluate("""() => {
              const db = mathPracticeFirebase.db, collection = db.collection.bind(db);
              const instrument = (query, name) => new Proxy(query, {
                get(target, field) {
                  if (field === "where") return (...args) => instrument(target.where(...args), name);
                  if (field === "get") return async (...args) => {
                    const snapshot = await target.get(...args);
                    window.firestoreReads.push([name, snapshot.size]);
                    return snapshot;
                  };
                  const value = Reflect.get(target, field);
                  return typeof value === "function" ? value.bind(target) : value;
                }
              });
              window.firestoreReads = [];
              db.collection = name => instrument(collection(name), name);
              window.testLogin = async ([email, password, role]) => {
                const {user} = await mathPracticeFirebase.auth.signInWithEmailAndPassword(email, password);
                window.dispatchEvent(new CustomEvent("mathpractice-authenticated", {
                  detail: {user, profile: {role}, viewRole: role}
                }));
              };
            }""")
            page.evaluate("testLogin", [*student[:2], "student"])
            page.locator("#student-view").wait_for()
            student_reads = page.evaluate("firestoreReads")
            assert not any(name == "mathPracticeQuestions" for name, _ in student_reads), student_reads
            login_bytes = len(payloads[0].body())
            card = page.locator("#student-view .material-card").filter(
                has=page.get_by_role("heading", name="フリー演習", exact=True))
            card.get_by_role("button").click()
            free = page.locator("#student-free-settings")
            units = free.locator('[data-f="units"] label')
            units.filter(has_text="組合せ").locator("input").uncheck()
            start = free.locator('[data-f="start"]')
            start.click()
            page.locator("#question-text").wait_for()
            assert page.locator("#question-text").inner_text().startswith("p")
            cold_bytes = len(payloads[1].body())
            page.locator('[data-choice="0"]').click()
            page.locator("#check-answer").click()
            page.locator("#next-question").wait_for()
            page.locator("#back-to-student").click()
            start.click()
            page.locator("#question-text").wait_for()
            assert len(payloads) == 2
            page.locator("#back-to-student").click()

            units.filter(has_text="順列").locator("input").uncheck()
            units.filter(has_text="組合せ").locator("input").check()
            start.click()
            page.locator("#question-text").wait_for()
            assert page.locator("#question-text").inner_text().startswith("c")
            other_bytes = len(payloads[2].body())
            page.locator("#back-to-student").click()
            for title in ("今日の苦手克服", "間隔反復トレーニング", "授業前5分チャレンジ"):
                tile = page.locator("#student-view .material-card").filter(
                    has=page.get_by_role("heading", name=title, exact=True))
                if title == "間隔反復トレーニング":
                    page.locator(".student-extra summary").click()
                tile.get_by_role("button").click()
                page.locator("#question-text").wait_for()
                assert page.locator("#question-text").inner_text().startswith("p")
                page.locator("#back-to-student").click()

            karte = page.locator("#student-view .material-card").filter(
                has=page.get_by_role("heading", name="学習カルテ", exact=True))
            karte.get_by_role("button").click()
            page.get_by_role("dialog").get_by_role("heading", name="学習カルテ").wait_for()
            page.get_by_role("button", name="閉じる ×").click()

            page.evaluate("""localStorage.setItem("bb-weekly-preview-v1", JSON.stringify({
              start: "2000-01-01", end: "2099-01-01", n: 1, min: 1, lock: 5,
              families: [["p1"]], hrs: ["12"], days: [], records: []
            }))""")
            weekly = page.locator("#student-view .material-card").filter(
                has=page.get_by_role("heading", name="ウィークリーチャレンジ", exact=True))
            weekly.get_by_role("button").click()
            dialog = page.get_by_role("dialog")
            dialog.locator("[data-no]").fill("1234")
            dialog.get_by_role("button", name="開始").click()
            assert dialog.locator("[data-question]").inner_text().startswith("p1")
            dialog.get_by_role("button", name="閉じる").click()

            start.click()
            page.locator("#question-text").wait_for()
            page.get_by_role("button", name="問題を報告", exact=False).click()
            report = page.get_by_role("dialog")
            report.locator("input[type=checkbox]").first.check()
            report.get_by_role("button", name="報告する").click()
            # The unchanged checked-in rules do not grant writes to mathPracticeReports.
            report.get_by_text("送信できませんでした。", exact=False).wait_for()
            report.get_by_role("button", name="閉じる").click()
            page.locator("#back-to-student").click()

            page.evaluate("testLogin", [*teacher[:2], "teacher"])
            page.locator("#teacher-home-view").wait_for()
            staff_reads = page.evaluate("firestoreReads")[len(student_reads):]
            assert not any(name == "mathPracticeQuestions" for name, _ in staff_reads), staff_reads
            page.locator("#teacher-management-legacy").click()
            page.locator('[data-tab="questions"]').click()
            form = page.locator("#staff-question-scope")
            form.locator("select").select_option(material_id)
            form.locator("input").fill("順列")
            form.get_by_role("button").click()
            form.get_by_role("status").get_by_text("順列 · 6問").wait_for()
            assert page.evaluate("firestoreReads.at(-1)") == ["mathPracticeQuestions", 6]
            assert len(question_ids) == 12
            print(json.dumps(dict(login_catalog_bytes=login_bytes, first_unit_bytes=cold_bytes,
                                  repeat_unit_bytes=0, other_unit_bytes=other_bytes, report_allowed=False,
                                  student_returned_documents=student_reads,
                                  staff_login_returned_documents=staff_reads, staff_unit_documents=6)))
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        target = Path(directory)
        for file in FILES:
            shutil.copyfile(ROOT / file, target / file)
        for file in ("firebase-auth.js", "firebase-config.js"):
            shutil.copyfile(ROOT / file, target / file)
        (target / "firebase-config.js").write_text(
            'window.MATH_PRACTICE_FIREBASE_CONFIG={apiKey:"fake",projectId:"demo-mathpractice"};',
            encoding="utf-8",
        )
        auth = target / "firebase-auth.js"
        auth.write_text(auth.read_text().replace(":9099", f":{AUTH_PORT}").replace(", 8080)", f", {STORE_PORT})"))
        rows = fixture_rows()
        material_id = "fixture"
        ids = []
        for row in rows:
            ids.append(row["id"])
            put("mathPracticeQuestions", row["id"], row)
        put("mathPracticeMaterials", material_id, {
            "title": "場合の数と確率", "chapter": "場合の数と確率", "subject": "数学A",
            "unit": "数学A", "published": True,
            "dailyChallenge": {"enabled": True, "units": ["順列"], "count": 1},
        })
        (target / "export.json").write_text(json.dumps(rows), encoding="utf-8")
        (target / "approvals.json").write_text(json.dumps(ids), encoding="utf-8")
        subprocess.run(["node", str(ROOT / "question-bank-build.cjs"),
                        str(target / "export.json"), str(target / "approvals.json"),
                        str(target / "question-bank")], check=True, capture_output=True)
        (target / "export.json").unlink()
        (target / "approvals.json").unlink()
        student, teacher = create_account("student"), create_account("teacher")
        for days in (0, 2):
            put("mathPracticeAttempts", uuid.uuid4().hex, {
                "uid": student[2], "questionId": "p1", "materialId": material_id,
                "materialTitle": "場合の数と確率", "subject": "数学A", "chapter": "場合の数と確率",
                "section": "場合の数", "subunit": "順列", "correct": False,
                "date": (date.today() - timedelta(days=days)).isoformat(), "practiceMode": "normal",
            })
        verify(directory, student, teacher, material_id, ids)
