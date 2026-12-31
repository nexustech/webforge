"""Wakes the coordinating session when a ready PR has been green with auto-merge off for 20 minutes.

Run in the background; it exits (which wakes the session) with the PRs to look at, or after
--hours with nothing found. Each PR is reported once per head, then again every 2 hours while it
still waits (a PR held for the one in flight, say). State is kept beside this file so a restart of
the watcher doesn't report the same PRs again at once. Product owner, 2026-12-03.

It reads each PR's own CI. Until 31 Dec 2026 it went by a label a workflow put on, which GitHub had
refused for nine days with nobody told (#3036).
"""

import argparse
import json
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

STATE = Path(__file__).with_name("review-wake-state.json")
# The release PR waits for a release on purpose (docs/releasing.md).
RELEASE_BRANCH = "release-please--"


def now() -> datetime:
    return datetime.now(timezone.utc)


def gh(*args: str) -> list | None:
    """What `gh` lists, or None when it couldn't, saying why."""
    out = subprocess.run(
        ["gh", *args, "-R", "nexustech/webforge"], capture_output=True, text=True, encoding="utf-8"
    )
    if out.returncode != 0:
        print(f"{now():%H:%M} gh failed: {out.stderr.strip()[:200]}", flush=True)
        return None
    return json.loads(out.stdout)


def waiting() -> dict[str, str] | None:
    prs = gh("pr", "list", "--base", "main", "--limit", "50",
             "--json", "number,headRefName,headRefOid,isDraft,autoMergeRequest")
    if prs is None:
        return None
    waits = {}
    for p in prs:
        if p["isDraft"] or p.get("autoMergeRequest") is not None:
            continue
        if p["headRefName"].startswith(RELEASE_BRANCH):
            continue
        # The PR's own runs, as tools/src/awaiting-review.ts reads them: one started by hand on the
        # same commit has a "CI passed" too, and a red one would hide the PR.
        runs = gh("run", "list", "--workflow", "ci.yml", "--commit", p["headRefOid"],
                  "--event", "pull_request", "--json", "conclusion,createdAt")
        if runs is None:
            return None
        if runs and max(runs, key=lambda r: r["createdAt"])["conclusion"] == "success":
            waits[str(p["number"])] = p["headRefOid"]
    return waits


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--hours", type=float, default=24)
    ap.add_argument("--every", type=float, default=5, help="minutes between looks")
    ap.add_argument("--after", type=float, default=20, help="minutes green before waking")
    ap.add_argument("--remind", type=float, default=120, help="minutes between reminders")
    a = ap.parse_args()
    state: dict = json.loads(STATE.read_text()) if STATE.exists() else {}
    end = now() + timedelta(hours=a.hours)
    while now() < end:
        seen = waiting()
        if seen is None:
            # A failed look says nothing: keep what's known, and look again next time.
            time.sleep(a.every * 60)
            continue
        t = now()
        state = {n: s for n, s in state.items() if n in seen}
        due = []
        for n, sha in seen.items():
            s = state.get(n)
            if s is None or s["sha"] != sha:
                s = state[n] = {"sha": sha, "since": t.isoformat(), "reported": None}
            waited = t - datetime.fromisoformat(s["since"])
            last = s["reported"] and datetime.fromisoformat(s["reported"])
            if waited >= timedelta(minutes=a.after) and (
                not last or t - last >= timedelta(minutes=a.remind)
            ):
                due.append((n, sha, int(waited.total_seconds() // 60)))
                s["reported"] = t.isoformat()
        STATE.write_text(json.dumps(state, indent=1))
        if due:
            print(f"{t:%d %b %H:%M} UTC: green with auto-merge off for 20 minutes or more:")
            for n, sha, m in due:
                print(f"  PR {n} at {sha[:9]}, at least {m} min")
            return 0
        time.sleep(a.every * 60)
    print(f"{now():%d %b %H:%M} UTC: watched {a.hours} h, nothing waited; start it again")
    return 0


if __name__ == "__main__":
    sys.exit(main())
