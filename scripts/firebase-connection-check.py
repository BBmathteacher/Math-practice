"""Read database metadata only; never access document contents or print credentials."""
import json
import os
import sys
import urllib.error
import urllib.request

DATABASE = "projects/pc-challenge-7245a/databases/(default)"
URL = "https://firestore.googleapis.com/v1/" + DATABASE


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def probe(token, opener=None):
    if not token or any(c.isspace() for c in token):
        raise ValueError("Missing or invalid short-lived access token")
    opener = opener or urllib.request.build_opener(NoRedirect()).open
    req = urllib.request.Request(URL, headers={"Authorization": "Bearer " + token,
                                               "Accept": "application/json"}, method="GET")
    with opener(req, timeout=20) as response:
        body = json.load(response)
    if body.get("name") != DATABASE:
        raise ValueError("Unexpected database identity")
    return True


def main():
    try:
        probe(os.environ.get("MP_ACCESS_TOKEN"))
    except urllib.error.HTTPError as exc:
        print(f"Firestore metadata check failed: HTTP {exc.code}", file=sys.stderr)
        return 1
    except Exception as exc:
        # Do not print response bodies, request headers, or exception details.
        print("Firestore metadata check failed: " + type(exc).__name__, file=sys.stderr)
        return 1
    print("Firestore metadata check passed (no documents read or written).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
