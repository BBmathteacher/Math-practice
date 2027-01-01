#!/usr/bin/env python3
"""scripts/material-gate.py against a fake of the IAM API. No network, no credentials."""
import contextlib, copy, datetime, importlib.util, io, pathlib, re, unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("gate", ROOT / "scripts/material-gate.py"); g = importlib.util.module_from_spec(spec); spec.loader.exec_module(g)
NOW = datetime.datetime(2026, 12, 24, 1, 0, tzinfo=datetime.timezone.utc)
CODE = "mp1.bulk-stage.%s.%s.8810.45617.123" % ("a" * 40, "b" * 64)
KEEP = {"role": "projects/x/roles/mpMaterialClose", "members": ["serviceAccount:closer"]}


class IAM:
    def __init__(self, disabled=True, bindings=(), fail=()):
        self.disabled, self.policy, self.fail, self.log = disabled, {"version": 1, "etag": "e1", "bindings": [KEEP, *bindings]}, list(fail), []

    def __call__(self, method, suffix="", body=None):
        self.log.append(suffix or method)
        if self.fail and self.fail[0] == (suffix or method):
            self.fail.pop(0); raise g.Stop("HTTP 503")
        if suffix == ":getIamPolicy":
            assert body["options"]["requestedPolicyVersion"] == 3; return copy.deepcopy(self.policy)
        if suffix == ":setIamPolicy":
            assert body["policy"]["etag"] == self.policy["etag"]; self.policy = {**copy.deepcopy(body["policy"]), "etag": "e2"}; return self.policy
        if suffix in (":enable", ":disable"):
            self.disabled = suffix == ":disable"; return {}
        assert method == "GET"; return {"disabled": True} if self.disabled else {}


class Gate(unittest.TestCase):
    def test_request(self):
        r = g.parse(CODE); self.assertEqual((r["before"], r["after"], r["plan"]), (8810, 45617, "123"))
        self.assertIn("8,810 → 45,617（+36,807）", g.summary(r))
        for bad in ["", None, CODE + "\n", CODE + ".1", CODE.replace("bulk-stage", "other"), CODE.replace("mp1", "mp2"), CODE.replace("a" * 40, "main"), CODE.replace("45617", "8810"), CODE.replace("45617", "8000"),
                    CODE.replace("bulk-stage", "bulk-publish"), CODE.replace("bulk-stage", "gate-test"), "$(id)", CODE.replace("8810", "08810")]:
            with self.assertRaises(g.Stop, msg=bad): g.parse(bad)

    def test_replacement_may_only_keep_or_slightly_lower_the_count(self):
        code = lambda before, after, kind="bulk-revise": CODE.replace("bulk-stage", kind).replace("8810.45617", f"{before}.{after}")
        self.assertIn("45,617 → 45,616（-1）", g.summary(g.parse(code(45617, 45616)))); self.assertIn("生徒に見える教材は変わらない", g.summary(g.parse(code(45617, 45616))))
        g.parse(code(45617, 45617)); g.parse(code(45617, 45567))
        for before, after in ((45617, 45618), (45617, 45566), (30, 0)):
            with self.assertRaises(g.Stop, msg=(before, after)): g.parse(code(before, after))
        self.assertIn("公開中の問題の誤記の訂正", g.summary(g.parse(code(45616, 45616, "bulk-correct"))))
        for after in (45615, 45617):
            with self.assertRaises(g.Stop, msg=after): g.parse(code(45616, after, "bulk-correct"))
        for kind, before, after, ok in (("training-stage", 0, 948, True), ("training-publish", 0, 154, True), ("training-publish", 154, 0, False), ("training-rollback", 154, 0, True)):
            if ok: self.assertIn("教材", g.summary(g.parse(code(before, after, kind))))
            else:
                with self.assertRaises(g.Stop): g.parse(code(before, after, kind))
        for kind in ("bulk-publish", "gate-test", "bulk-stage"):
            with self.assertRaises(g.Stop, msg=kind): g.parse(code(45617, 45616, kind))

    def test_open_lets_in_only_the_approved_commit_for_two_hours(self):
        iam = IAM(); g.open_(g.parse(CODE), iam, NOW)
        self.assertFalse(iam.disabled); self.assertEqual(iam.log[-1], ":enable")
        users = [b for b in iam.policy["bindings"] if b["role"] == g.USER]
        self.assertEqual(len(users), 1); self.assertTrue(users[0]["members"][0].endswith("attribute.release_sha/" + "a" * 40)); self.assertEqual(len(users[0]["members"]), 1)
        self.assertEqual(users[0]["condition"]["expression"], "request.time < timestamp('2026-12-24T03:00:00Z')")
        self.assertIn(KEEP, iam.policy["bindings"])
        # The next approval replaces the old window.
        iam.disabled = True; g.open_(g.parse(CODE.replace("a" * 40, "c" * 40)), iam, NOW)
        self.assertNotIn("a" * 40, str(iam.policy))

    def test_open_refuses_anything_unexpected(self):
        already = IAM(disabled=False)
        with self.assertRaises(g.Stop): g.open_(g.parse(CODE), already, NOW)
        self.assertEqual(already.log, ["GET"])
        other = IAM(bindings=[{"role": g.USER, "members": ["principalSet://x"]}])
        with self.assertRaises(g.Stop): g.open_(g.parse(CODE), other, NOW)
        self.assertTrue(other.disabled); self.assertNotIn(":setIamPolicy", other.log)
        broken = IAM(fail=[":setIamPolicy"])
        with self.assertRaises(g.Stop): g.open_(g.parse(CODE), broken, NOW)
        self.assertTrue(broken.disabled)

    def test_only_a_recent_first_manual_run(self):
        run = {"path": g.WORKFLOW, "event": "workflow_dispatch", "head_branch": "main", "run_attempt": 1, "actor": {"id": 358603785}, "created_at": "2026-12-24T00:30:00Z"}
        g.fresh(run, NOW)
        for k, v in {"path": "x", "event": "push", "head_branch": "x", "run_attempt": 2, "actor": {"id": 1}, "created_at": "2026-12-23T23:59:00Z"}.items():
            with self.assertRaises(g.Stop, msg=k): g.fresh({**run, k: v}, NOW)

    def shut(self, iam, wait, after=None):
        t = [0]
        def sleep(s):
            t[0] += s
            if after and t[0] >= after: iam.disabled = True
        with contextlib.redirect_stdout(io.StringIO()): g.close(lambda: iam, wait, sleep, lambda: t[0])
        return t[0]

    def test_close(self):
        iam = IAM(disabled=False); self.assertEqual(self.shut(iam, False), 0); self.assertTrue(iam.disabled)
        iam = IAM(disabled=False, fail=["GET"]); self.assertEqual(self.shut(iam, True, 1800), 1800); self.assertTrue(iam.disabled)
        iam = IAM(disabled=False); self.assertLessEqual(self.shut(iam, True), 2 * 3600); self.assertTrue(iam.disabled)  # the registration died
        iam = IAM(disabled=False, fail=[":disable"] * 2); self.shut(iam, False); self.assertTrue(iam.disabled)
        with self.assertRaises(g.Stop): self.shut(IAM(disabled=False, fail=[":disable"] * 9), False)

    def test_workflow(self):
        w = (ROOT / ".github/workflows/material-approval.yml").read_text()
        job = lambda n: re.search(rf"\n  {n}:\n(.*?)(?=\n  [a-z]+:\n|\Z)", w, re.S)[1]
        self.assertIn("environment: mp-rules-production", job("open")); self.assertIn("needs: describe", job("open"))
        for n in ("close", "stop"): self.assertIn("environment: mp-rules-inspect", job(n)); self.assertNotIn("gate.py open", job(n))
        self.assertNotIn("id-token", job("describe")); self.assertIn("always()", job("close"))
        self.assertFalse([x for x in re.findall(r"run: (.*)", w) if "${{" in x], "inputs only through env")


if __name__ == "__main__":
    unittest.main()
