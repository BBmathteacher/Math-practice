"""Dedicated Firestore Rules release planner. No Firestore document API is used."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import urllib.request
import urllib.error

PROJECT = "projects/pc-challenge-7245a"
RELEASE = PROJECT + "/releases/cloud.firestore"
RULES = Path(__file__).resolve().parents[1] / "firestore.math-practice.rules"
BASE = "https://firebaserules.googleapis.com/v1/"
RULESET = re.compile(re.escape(PROJECT) + r"/rulesets/[A-Za-z0-9_-]{1,128}")
SHA = re.compile(r"[a-f0-9]{64}")


def digest(content):
    return hashlib.sha256(content.encode("utf-8")).hexdigest()


def candidate():
    return RULES.read_bytes().decode("utf-8")


def checked_ruleset(name):
    if not isinstance(name, str) or not RULESET.fullmatch(name):
        raise ValueError("Unexpected ruleset reference")
    return name


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class Api:
    def __init__(self, token):
        if not token or any(c.isspace() for c in token):
            raise ValueError("Access token unavailable")
        self.token = token
        self.opener = urllib.request.build_opener(NoRedirect())

    def call(self, method, path, body=None):
        # Fixed API and project. No redirects; no retries for mutations.
        if path != RELEASE and path != PROJECT + "/rulesets" and not RULESET.fullmatch(path):
            raise ValueError("Unexpected API target")
        req = urllib.request.Request(BASE + path, method=method,
            headers={"Authorization": "Bearer " + self.token, "Content-Type": "application/json"},
            data=json.dumps(body).encode() if body is not None else None)
        with self.opener.open(req, timeout=30) as response:
            return json.load(response)


def current(api):
    r = api.call("GET", RELEASE)
    if r.get("name") != RELEASE:
        raise ValueError("Unexpected release")
    return checked_ruleset(r.get("rulesetName"))


def source_hash(api, name):
    r = api.call("GET", checked_ruleset(name))
    if r.get("name") != name:
        raise ValueError("Unexpected ruleset")
    files = r["source"]["files"]
    if len(files) != 1 or not isinstance(files[0].get("content"), str):
        raise ValueError("Unexpected source shape")
    return digest(files[0]["content"])


def inspect(api, text):
    prior = current(api)
    return {"currentRuleset": prior, "currentSha256": source_hash(api, prior),
            "candidateSha256": digest(text)}


def apply(api, text, expected_ruleset, expected_hash, emit=print):
    checked_ruleset(expected_ruleset)
    if not SHA.fullmatch(expected_hash) or digest(text) != expected_hash:
        raise ValueError("Candidate SHA-256 mismatch")
    prior = current(api)
    if prior != expected_ruleset:
        raise ValueError("Live release changed since inspection")
    prior_hash = source_hash(api, prior)
    emit(json.dumps({"priorRuleset": prior, "priorSha256": prior_hash, "candidateSha256": expected_hash}))
    if prior_hash == expected_hash:
        return {"state": "unchanged", "ruleset": prior}
    created = api.call("POST", PROJECT + "/rulesets", {"source": {"files": [
        {"name": "firestore.rules", "content": text}]}})
    new = checked_ruleset(created.get("name"))
    if source_hash(api, new) != expected_hash:
        raise ValueError("Created ruleset hash mismatch; release not changed")
    if current(api) != prior:
        raise ValueError("Live release changed before switch; release not changed")
    # The API provides no conditional update for rulesetName. Never run alongside Console edits.
    emit(json.dumps({"switchTo": new, "restoreTo": prior}))
    updated = api.call("PATCH", RELEASE, {"release": {"name": RELEASE, "rulesetName": new},
                                        "updateMask": "rulesetName"})
    if updated.get("rulesetName") != new or current(api) != new:
        raise ValueError("Release switch uncertain; inspect before retrying")
    return {"state": "applied", "ruleset": new, "previousRuleset": prior}


def main():
    p = argparse.ArgumentParser()
    p.add_argument("operation", choices=("offline", "inspect", "apply"))
    p.add_argument("--expected-ruleset", default="")
    p.add_argument("--expected-sha256", default="")
    args = p.parse_args()
    try:
        text = candidate()
        if args.operation == "offline":
            result = {"state": "offline", "candidateSha256": digest(text)}
        else:
            api = Api(os.environ.get("MP_RULES_TOKEN"))
            result = inspect(api, text) if args.operation == "inspect" else apply(
                api, text, args.expected_ruleset, args.expected_sha256)
        print(json.dumps(result))
        return 0
    except urllib.error.HTTPError as exc:
        print(f"Rules operation failed: HTTP {exc.code}; inspect before retry", file=sys.stderr)
    except Exception as exc:
        # Do not emit token, response, rules source, or arbitrary exception text.
        print(f"Rules operation failed: {type(exc).__name__}; inspect before retry", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
