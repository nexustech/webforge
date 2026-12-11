"""Wakes the coordinating session when a PR has carried `awaiting merge review` for 20 minutes.

Run in the background; it exits (which wakes the session) with the PRs to look at, or after
--hours with nothing found. Each PR is reported once per head, then again every 2 hours while it
still carries the label (a PR held for the one in flight, say). State is kept beside this file so a
restart of the watcher doesn't report the same PRs again at once. Product owner, 2026-12-03.
"""

import argparse
import json
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

STATE = Path(__file__).with_name("review-wake-state.json")
LABEL = "awaiting merge review"


def now() -> datetime:
    return datetime.now(timezone.utc)


def labelled() -> dict[str, str] | None:
    out = subprocess.run(
        ["gh", "pr", "list", "-R", "nexustech/webforge", "--base", "main", "--label", LABEL,
         "--json", "number,headRefOid,isDraft,autoMergeRequest"],
        capture_output=True, text=True,
    )
    if out.returncode != 0:
        print(f"{now():%H:%M} gh failed: {out.stderr.strip()[:200]}", flush=True)
        return None
    # A PR with auto-merge on isn't waiting on anyone, whatever its label says: the label can lag
    # (awaiting-review.yml's pull_request_target runs have failed at startup since 2 Dec).
    return {
        str(p["number"]): p["headRefOid"]
        for p in json.loads(out.stdout)
        if not p["isDraft"] and p.get("autoMergeRequest") is None
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--hours", type=float, default=24)
    ap.add_argument("--every", type=float, default=5, help="minutes between looks")
    ap.add_argument("--after", type=float, default=20, help="minutes labelled before waking")
    ap.add_argument("--remind", type=float, default=120, help="minutes between reminders")
    a = ap.parse_args()
    state: dict = json.loads(STATE.read_text()) if STATE.exists() else {}
    end = now() + timedelta(hours=a.hours)
    while now() < end:
        seen = labelled()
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
