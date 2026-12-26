#!/usr/bin/env python3
"""Opens and closes the publisher account of the material registration (docs/material-approval.md). Standard library only.

  describe REQUEST   checks the request and writes what the administrator is asked to approve (no credentials)
  open REQUEST       after the review: lets exactly the approved commit use the account, for two hours at most
  close [--wait]     disables the account and confirms it; --wait first gives the registration the time to finish

The identities may only touch this one account: the opener may enable it and set who may use it, the closer may only
disable it. Neither can read or write Firestore, change the project's permissions or create a key.
"""
import datetime, json, os, re, sys, time, urllib.error, urllib.parse, urllib.request

PROJECT, NUMBER, ADMIN = "pc-challenge-7245a", "934399403639", "358603785"
REPO, WORKFLOW = "BBmathteacher/Math-practice", ".github/workflows/material-approval.yml"
POOL = f"projects/{NUMBER}/locations/global/workloadIdentityPools/bbq-publish"
ACCOUNT = f"mp-material-release@{PROJECT}.iam.gserviceaccount.com"
RESOURCE = f"https://iam.googleapis.com/v1/projects/{PROJECT}/serviceAccounts/{ACCOUNT}"
USER, TITLE, HOURS = "roles/iam.workloadIdentityUser", "mp-material-window", 2
KINDS = {"gate-test": "経路の確認だけ（本番への書き込みなし）", "bulk-stage": "教材の登録（生徒には非公開）", "bulk-publish": "確認済み教材の公開（問題は追加しない）",
         "training-stage": "練習・探究教材の登録（生徒には非公開）", "training-publish": "正式に採用した練習・探究教材の公開", "training-rollback": "練習・探究教材を1つ前の公開の状態に戻す",
         "bulk-revise": "非公開教材の問題の差し替え（生徒に見える教材は変わらない）",
         "bulk-correct": "公開中の問題の誤記の訂正（問題文だけ。正答・選択肢・問題数は変わらない）"}
MAX_WITHDRAWN = 50  # a replacement may take a few questions out; more than this is not a replacement


class Stop(Exception):
    pass


def parse(request):
    m = re.fullmatch(r"mp1\.([a-z][a-z0-9-]{1,30})\.([a-f0-9]{40})\.([a-f0-9]{64})\.(0|[1-9][0-9]{0,6})\.(0|[1-9][0-9]{0,6})\.([1-9][0-9]{0,19})", request or "")
    if not m or m[1] not in KINDS:
        raise Stop("依頼の形式が違います")
    kind, commit, digest, before, after, plan = m.groups()
    before, after = int(before), int(after)
    if kind == "bulk-revise":
        fits = 0 <= before - after <= MAX_WITHDRAWN and after > 0
    elif kind.startswith("training-"):
        fits = after > 0 or kind == "training-rollback"  # the first publication is undone by showing nothing
    else:
        fits = after > before if kind == "bulk-stage" else after == before
    if not fits:
        raise Stop("依頼の件数が違います")
    return {"kind": kind, "commit": commit, "digest": digest, "before": before, "after": after, "plan": plan}


def summary(r):
    return "\n".join(["## 承認する内容", "", f"**{KINDS[r['kind']]}**", "", "| 項目 | 内容 |", "|---|---|",
        f"| 問題数 | {r['before']:,} → {r['after']:,}（{r['after'] - r['before']:+,}） |",
        f"| 登録プログラム | `{r['commit']}` |", f"| 登録内容のハッシュ | `{r['digest']}` |",
        f"| 予行 | https://github.com/BBmathteacher/bb-quantum/actions/runs/{r['plan']} |", "",
        f"承認すると、上のプログラムだけが最長{HOURS}時間書き込めます。終わると自動で閉じます。",
        "身に覚えがない時は Reject を押してください。何も書き込まれません。", ""])


def http(method, url, body=None, headers=None):
    data = body if body is None or isinstance(body, bytes) else json.dumps(body).encode()
    req = urllib.request.Request(url, data, {"Content-Type": "application/json", **(headers or {})}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as res:
            return json.loads(res.read() or b"{}")
    except urllib.error.HTTPError as e:  # never the body of an identity service
        raise Stop(f"{method} {urllib.parse.urlsplit(url).hostname}{urllib.parse.urlsplit(url).path.rsplit('/', 1)[-1][-40:]}: HTTP {e.code}") from None


def google(role, call=http, env=os.environ):
    """A ten-minute token of the opener or the closer. Nothing is stored."""
    provider = f"//iam.googleapis.com/{POOL}/providers/material-gate"
    claim = call("GET", env["ACTIONS_ID_TOKEN_REQUEST_URL"] + "&audience=" + urllib.parse.quote("https:" + provider, safe=""), None, {"Authorization": "Bearer " + env["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]})["value"]
    sts = call("POST", "https://sts.googleapis.com/v1/token", {"grantType": "urn:ietf:params:oauth:grant-type:token-exchange", "audience": provider, "scope": "https://www.googleapis.com/auth/cloud-platform",
        "requestedTokenType": "urn:ietf:params:oauth:token-type:access_token", "subjectTokenType": "urn:ietf:params:oauth:token-type:jwt", "subjectToken": claim})["access_token"]
    token = call("POST", f"https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/mp-material-{role}@{PROJECT}.iam.gserviceaccount.com:generateAccessToken",
        {"scope": ["https://www.googleapis.com/auth/cloud-platform"], "lifetime": "600s"}, {"Authorization": "Bearer " + sts})["accessToken"]
    return lambda method, suffix="", body=None: call(method, RESOURCE + suffix, body, {"Authorization": "Bearer " + token})


def window(r, now):
    until = (now + datetime.timedelta(hours=HOURS)).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {"role": USER, "members": [f"principalSet://iam.googleapis.com/{POOL}/attribute.release_sha/{r['commit']}"],
            "condition": {"title": TITLE, "description": f"{r['kind']} plan {r['plan']}", "expression": f"request.time < timestamp('{until}')"}}


def fresh(run, now):
    """The approval must be recent and belong to a first manual run of this workflow on main."""
    if not (run["path"] == WORKFLOW and run["event"] == "workflow_dispatch" and run["head_branch"] == "main" and run["run_attempt"] == 1 and str(run["actor"]["id"]) == ADMIN):
        raise Stop("この実行からは開けません")
    age = now - datetime.datetime.fromisoformat(run["created_at"].replace("Z", "+00:00"))
    if not datetime.timedelta(minutes=-1) <= age <= datetime.timedelta(hours=1):
        raise Stop("依頼から1時間を過ぎています。もう一度依頼してください")


def disabled(iam):
    return iam("GET").get("disabled") is True


def open_(r, iam, now):
    if not disabled(iam):
        raise Stop("登録用アカウントがすでに有効です。別の登録が進行中か、閉じ忘れです")
    policy = iam("POST", ":getIamPolicy", {"options": {"requestedPolicyVersion": 3}})
    old = [b for b in policy.get("bindings", []) if b["role"] == USER]
    if any(b.get("condition", {}).get("title") != TITLE for b in old):
        raise Stop("登録用アカウントに、想定外の利用許可があります")
    want = window(r, now)
    policy.update(version=3, bindings=[b for b in policy.get("bindings", []) if b["role"] != USER] + [want])
    iam("POST", ":setIamPolicy", {"policy": policy})
    seen = [b for b in iam("POST", ":getIamPolicy", {"options": {"requestedPolicyVersion": 3}}).get("bindings", []) if b["role"] == USER]
    if seen != [want]:
        raise Stop("利用許可を確認できません")
    iam("POST", ":enable", {})  # last: until here nobody can use the account
    return want["condition"]["expression"]


def close(connect, wait=False, sleep=time.sleep, clock=time.monotonic, log=print):
    end = clock() + HOURS * 3600 - 600
    while wait and clock() < end:
        try:
            if disabled(connect()):
                log("登録処理が、自分で閉じました")
                break
        except Stop as e:
            log(f"確認をやり直します: {e}")
        sleep(60)
    for attempt in range(5):
        try:
            iam = connect()
            iam("POST", ":disable", {})
            if disabled(iam):
                log("書き込み権限の停止を確認しました")
                return
        except Stop as e:
            log(f"停止をやり直します: {e}")
        sleep(15)
    raise Stop("停止を確認できません。作業完了にしないでください")


def main(argv):
    try:
        if argv[:1] == ["describe"]:
            text = summary(parse(argv[1]))
            with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as f:
                f.write(text)
            print(text)
        elif argv[:1] == ["open"]:
            r, now = parse(argv[1]), datetime.datetime.now(datetime.timezone.utc)
            fresh(http("GET", f"https://api.github.com/repos/{REPO}/actions/runs/{os.environ['GITHUB_RUN_ID']}", None, {"Authorization": "Bearer " + os.environ["GH_TOKEN"]}), now)
            print("開きました:", r["commit"], open_(r, google("open"), now))
        elif argv in (["close"], ["close", "--wait"]):
            close(lambda: google("close"), wait=len(argv) == 2)
        else:
            raise Stop("使い方: describe REQUEST | open REQUEST | close [--wait]")
        return 0
    except Stop as e:
        print("停止:", e)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
