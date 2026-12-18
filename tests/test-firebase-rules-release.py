import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("rules", Path(__file__).resolve().parents[1] / "scripts/firebase-rules-release.py")
r = importlib.util.module_from_spec(spec)
spec.loader.exec_module(r)

OLD = r.PROJECT + "/rulesets/old"
NEW = r.PROJECT + "/rulesets/new"
TEXT = "candidate"
HASH = r.digest(TEXT)


class Fake:
    def __init__(self, live=OLD, existing="previous", bad_created=False, drift=False):
        self.live = live
        self.sources = {OLD: existing, NEW: ""}
        self.calls = []
        self.bad_created = bad_created
        self.drift = drift

    def call(self, method, path, body=None):
        self.calls.append((method, path))
        if method == "GET" and path == r.RELEASE:
            return {"name": path, "rulesetName": self.live}
        if method == "GET":
            return {"name": path, "source": {"files": [{"content": self.sources[path]}]}}
        if method == "POST":
            self.sources[NEW] = "unexpected" if self.bad_created else body["source"]["files"][0]["content"]
            if self.drift:
                self.live = NEW
            return {"name": NEW}
        if method == "PATCH":
            self.live = body["release"]["rulesetName"]
            return body["release"]
        raise AssertionError("unexpected method")


class Tests(unittest.TestCase):
    def invoke(self, api, expected=OLD, sha=HASH):
        return r.apply(api, TEXT, expected, sha, lambda msg: None)

    def test_inspect_get_only(self):
        api = Fake()
        self.assertEqual(r.inspect(api, TEXT)["candidateSha256"], HASH)
        self.assertTrue(all(m == "GET" for m, _ in api.calls))

    def test_apply(self):
        api = Fake()
        self.assertEqual(self.invoke(api)["previousRuleset"], OLD)
        self.assertEqual(api.live, NEW)
        self.assertEqual([m for m, _ in api.calls].count("PATCH"), 1)

    def test_wrong_hash(self):
        api = Fake()
        with self.assertRaises(ValueError):
            self.invoke(api, sha="0" * 64)
        self.assertEqual(api.calls, [])

    def test_wrong_project(self):
        api = Fake()
        with self.assertRaises(ValueError):
            self.invoke(api, expected="projects/other/rulesets/old")
        self.assertEqual(api.calls, [])

    def test_live_drift(self):
        api = Fake(live=NEW)
        with self.assertRaises(ValueError):
            self.invoke(api)
        self.assertTrue(all(m == "GET" for m, _ in api.calls))

    def test_noop(self):
        api = Fake(existing=TEXT)
        self.assertEqual(self.invoke(api)["state"], "unchanged")
        self.assertTrue(all(m == "GET" for m, _ in api.calls))

    def test_created_hash_mismatch(self):
        api = Fake(bad_created=True)
        with self.assertRaises(ValueError):
            self.invoke(api)
        self.assertNotIn("PATCH", [m for m, _ in api.calls])

    def test_drift_before_switch(self):
        api = Fake(drift=True)
        with self.assertRaises(ValueError):
            self.invoke(api)
        self.assertNotIn("PATCH", [m for m, _ in api.calls])


if __name__ == "__main__":
    unittest.main()
