import importlib.util
import io
import json
import pathlib
import unittest

path = pathlib.Path(__file__).resolve().parents[1] / "scripts/firebase-connection-check.py"
spec = importlib.util.spec_from_file_location("probe", path)
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)


class ConnectionTest(unittest.TestCase):
    def test_fixed_target_and_method(self):
        def open_fake(req, timeout):
            self.assertEqual(req.full_url, probe.URL)
            self.assertEqual(req.get_method(), "GET")
            self.assertEqual(req.get_header("Authorization"), "Bearer test-token")
            self.assertEqual(timeout, 20)
            return io.BytesIO(json.dumps({"name": probe.DATABASE}).encode())
        self.assertTrue(probe.probe("test-token", open_fake))

    def test_reject_wrong_database(self):
        with self.assertRaises(ValueError):
            probe.probe("x", lambda *a, **kw: io.BytesIO(b'{"name":"other"}'))

    def test_no_token_fails_before_network(self):
        for token in (None, "", "bad token", "a\nb"):
            with self.assertRaises(ValueError):
                probe.probe(token, lambda *a, **kw: self.fail("network called"))

    def test_no_redirect(self):
        self.assertIsNone(probe.NoRedirect().redirect_request(None, None, 302, "", {}, "https://other.example"))


if __name__ == "__main__":
    unittest.main()
