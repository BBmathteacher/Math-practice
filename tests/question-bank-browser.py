"""Headless UI integration with a Firebase test double; run with Python Playwright."""
import functools
import http.server
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
FILES = (
    "index.html", "styles.css", "app.js", "import-check.js",
    "math-render.js", "learning-aggregate.js", "question-bank.js",
)
MOCK = r"""
window.calls = [];
window.writes = [];
const uid = "test-user";
const date = days => new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
const material = {
  title: "Fixture", unit: "数学A", subject: "数学A", chapter: "場合の数と確率",
  published: true, dailyChallenge: { enabled: true, units: ["順列"], count: 1 }
};
const attempt = (date, id) => ({
  uid, date, questionId: id, materialId: "fixture", materialTitle: "Fixture",
  kind: "類題", subject: "数学A", chapter: "場合の数と確率", section: "場合の数",
  subunit: "順列", correct: false, practiceMode: "normal"
});
const db = { collection(name) {
  const query = {
    filters: [],
    where(key, op, value) { query.filters.push([key, op, value]); return query; },
    async get() {
      window.calls.push(name);
      window.readQueries ||= [];
      window.readQueries.push({ name, filters: query.filters });
      const items = {
        mathPracticeMaterials: [["fixture", material]],
        mathPracticeAttempts: [["old", attempt(date(2), "p1")], ["recent", attempt(date(0), "p1")]]
      }[name] || [];
      return { docs: items.map(([id, payload]) => ({ id, data: () => payload })) };
    },
    doc(id) { return { async set(payload) { window.writes.push({ name, id, payload }); } }; }
  };
  return query;
}};
window.mathPracticeFirebase = { db };
window.firebase = { firestore: { FieldValue: { serverTimestamp: () => null } } };
window.authenticate = (role = "student") => window.dispatchEvent(new CustomEvent("mathpractice-authenticated", {
  detail: { user: { uid }, viewRole: role, profile: { role } }
}));
"""

def fixture_rows():
    return [
        dict(id=f"{prefix}{i}", originalId=f"original-{prefix}", subunit=unit,
             materialId="fixture", subject="数学A", chapter="場合の数と確率",
             section="場合の数", text=f"{prefix}{i} fixture", choices=["1", "2", "3", "4"],
             answer=0, explanation="Fixture explanation", published=True, kind="類題")
        for prefix, unit in [("p", "順列"), ("c", "組合せ")]
        for i in range(1, 7)
    ]


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def run(directory):
    server = http.server.ThreadingHTTPServer(
        ("127.0.0.1", 0), functools.partial(Handler, directory=directory)
    )
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with sync_playwright() as p:
            executable = os.environ.get("PLAYWRIGHT_CHROMIUM_EXECUTABLE") or shutil.which("chromium")
            browser = p.chromium.launch(executable_path=executable, args=["--no-sandbox"])
            page = browser.new_page()
            page.set_default_timeout(5000)
            page.route("https://**/*", lambda route: route.fulfill(body=""))
            for asset in ("firebase-config.js", "firebase-auth.js"):
                page.route(f"**/{asset}*", lambda route: route.fulfill(body=""))
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            dialogs = []
            def accept_dialog(dialog):
                dialogs.append(dialog.message)
                dialog.accept()
            page.on("dialog", accept_dialog)
            payloads = []
            page.on("response", lambda response: payloads.append(response) if "/question-bank/" in response.url else None)
            page.add_init_script(MOCK)
            page.goto(f"http://127.0.0.1:{server.server_port}/")
            page.evaluate("authenticate()")
            page.locator("#student-view").wait_for()
            card = lambda title: page.locator("#student-view .material-card").filter(
                has=page.get_by_role("heading", name=title, exact=True)
            ).get_by_role("button")
            progress = page.locator("#practice-progress")
            question = page.locator("#question-text")
            back = page.locator("#back-to-student")
            def measure(start):
                return sum(len(response.body()) for response in payloads[start:])
            page.wait_for_function("window.calls.length === 2")
            assert page.evaluate("window.calls") == ["mathPracticeMaterials", "mathPracticeAttempts"]
            assert len(payloads) == 1 and payloads[0].url.endswith("/manifest.json")
            login_bytes = measure(0)
            card("フリー演習").click()
            unit = page.locator('#student-free-settings [data-f="units"] label')
            start = page.locator('#student-free-settings [data-f="start"]')
            unit.filter(has_text="組合せ").locator("input").uncheck()
            start.click()
            progress.wait_for()
            assert progress.inner_text() == "QUESTION 1 / 5"
            assert question.inner_text().startswith("p")
            cold_bytes = measure(1)
            assert cold_bytes > 0 and len(payloads) == 2

            # Student reports and attempts preserve the question ID from the public catalog.
            chosen_id = question.inner_text().split()[0]
            page.get_by_role("button", name="問題を報告", exact=False).click()
            report = page.get_by_role("dialog")
            report.locator("input[type=checkbox]").first.check()
            report.get_by_role("button", name="報告する").click()
            report.get_by_text("報告しました。ありがとう！").wait_for()
            assert page.evaluate("window.writes.at(-1).payload.questionId") == chosen_id
            report.get_by_role("button", name="閉じる").click()
            page.locator('[data-choice="0"]').click()
            page.locator("#check-answer").click()
            page.locator("#next-question").wait_for()
            assert page.evaluate("window.writes.at(-1).payload.questionId") == chosen_id

            back.click()
            start.click()
            progress.wait_for()
            assert question.inner_text().startswith("p")
            warm_bytes = measure(2)
            assert warm_bytes == 0
            back.click()
            unit.filter(has_text="順列").locator("input").uncheck()
            unit.filter(has_text="組合せ").locator("input").check()
            start.click()
            progress.wait_for()
            assert question.inner_text().startswith("c")
            other_bytes = measure(2)
            assert other_bytes > 0 and len(payloads) == 3
            back.click()

            card("今日の苦手克服").click()
            progress.wait_for()
            assert question.inner_text().startswith("p")
            back.click()
            page.locator(".student-extra summary").click()
            card("間隔反復トレーニング").click()
            progress.wait_for()
            assert question.inner_text().startswith("p")
            back.click()
            card("授業前5分チャレンジ").click()
            progress.wait_for()
            assert progress.inner_text() == "QUESTION 1 / 1"
            assert question.inner_text().startswith("p")
            back.click()
            card("学習カルテ").click()
            page.get_by_role("dialog").get_by_role("heading", name="学習カルテ").wait_for()
            page.get_by_role("button", name="閉じる ×").click()

            page.evaluate("""localStorage.setItem("bb-weekly-preview-v1", JSON.stringify({
              start: "2000-01-01", end: "2099-01-01", n: 1, min: 1, lock: 5,
              families: [["p1"]], hrs: ["12"], days: [], records: []
            }))""")
            card("ウィークリーチャレンジ").click()
            weekly = page.get_by_role("dialog")
            weekly.locator("[data-no]").fill("1234")
            weekly.get_by_role("button", name="開始").click()
            weekly.locator("[data-question]").wait_for()
            assert weekly.locator("[data-question]").inner_text().startswith("p1")
            weekly.get_by_role("button", name="閉じる").click()
            assert len(payloads) == 3
            assert page.evaluate("window.calls") == ["mathPracticeMaterials", "mathPracticeAttempts"]
            assert not errors, errors
            assert not dialogs, dialogs

            # Re-authentication revalidates the catalog but reuses the persistent unit cache.
            page.reload()
            page.evaluate("authenticate()")
            page.locator("#student-view").wait_for()
            assert len(payloads) == 4 and payloads[-1].url.endswith("/manifest.json")
            card("今日の苦手克服").click()
            progress.wait_for()
            assert len(payloads) == 4
            back.click()

            # With a cold cache, a failed unit keeps the student on the dashboard.
            page.evaluate("caches.delete('math-practice-unit-v2')")
            page.reload()
            page.route("**/question-bank/*.json", lambda route: route.continue_()
                       if route.request.url.endswith("/manifest.json") else route.fulfill(status=503))
            page.evaluate("authenticate()")
            page.locator("#student-view").wait_for()
            with page.expect_event("dialog"):
                card("今日の苦手克服").click()
            assert len(dialogs) == 1 and "問題を取得できませんでした" in dialogs[0]
            assert page.locator("#student-view").is_visible()
            assert page.evaluate("window.calls") == ["mathPracticeMaterials", "mathPracticeAttempts"]

            page.evaluate("authenticate('admin')")
            page.locator("#teacher-view").wait_for()
            assert page.evaluate("window.calls.slice(2)") == ["mathPracticeMaterials", "mathPracticeAttempts"]
            page.locator('[data-tab="questions"]').click()
            page.locator("#teacher-questions-tab").wait_for()
            assert page.evaluate("window.calls.length") == 4
            staff = page.locator("#staff-question-scope")
            staff.locator("select").select_option("fixture")
            staff.locator("input").fill("順列")
            staff.get_by_role("button").click()
            staff.get_by_role("status").get_by_text("順列 · 0問").wait_for()
            assert page.evaluate("window.readQueries.at(-1)") == {
                "name": "mathPracticeQuestions",
                "filters": [["materialId", "==", "fixture"], ["subunit", "==", "順列"]],
            }
            assert not errors, errors
            print(json.dumps(dict(login_catalog_bytes=login_bytes, first_unit_bytes=cold_bytes,
                                  repeat_unit_bytes=warm_bytes, other_unit_bytes=other_bytes,
                                  firestore_question_queries=0, mocked_read_documents=3)))
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
        thread.join()


def build_fixture_bank(target, rows):
    fixture = target / "inventory.json"
    verification = target / "verification.json"
    units = target / "units.json"
    fixture.write_text(json.dumps(rows), encoding="utf-8")
    subprocess.run(["node", "-e", """
        const fs = require("node:fs");
        const { snapshotHash } = require("./question-bank-audit.cjs");
        const [inventory, decisions, units] = process.argv.slice(1);
        const rows = JSON.parse(fs.readFileSync(inventory));
        const checks = Object.fromEntries(["question", "answer", "transformations", "method", "pedagogy",
          "clarity", "rendering"].map(key => [key, "pass"]));
        fs.writeFileSync(decisions, JSON.stringify(rows.map(row => {
          const hash = snapshotHash(row);
          const version = {snapshotHash: hash, designVersion: 1, assessmentVersion: 1};
          return {id: row.id, snapshotHash: hash, verification: "pass", approved: true,
            quality: {...version, checks, approval: { ...version, decision: "approved" }}};
        })));
        fs.writeFileSync(units, "[" + [...new Set(rows.map(q =>
          JSON.stringify([q.subject,q.materialId,q.chapter,q.section,q.subunit])))].join(",") + "]");
    """, str(fixture), str(verification), str(units)], cwd=ROOT, check=True)
    subprocess.run(["node", str(ROOT / "question-bank-build.cjs"), "--migration",
                    str(fixture), str(verification), str(units), str(target / "question-bank")],
                   check=True, capture_output=True)
    for path in (fixture, verification, units):
        path.unlink()


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as directory:
        target = Path(directory)
        for file in FILES:
            shutil.copyfile(ROOT / file, target / file)
        build_fixture_bank(target, fixture_rows())
        run(directory)
