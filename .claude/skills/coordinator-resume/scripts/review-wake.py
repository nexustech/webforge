"""Wakes the coordinating session when a ready PR has been green with auto-merge off for 20 minutes.

Run in the background; it exits (which wakes the session) with the PRs to look at, or after
--hours with nothing found. Each PR is reported once per head, then again every 2 hours while it
still waits (a PR held for the one in flight, say). State is kept beside this file so a restart of
the watcher doesn't report the same PRs again at once. Product owner, 2026-12-03.

It runs tools/src/awaiting-review.ts, which reads each PR's own CI, so start it in a checkout of the
repository. Until 31 Dec 2026 it went by a label a workflow put on, which GitHub had refused for
nine days with nobody told (#3036): so it also exits, with 1, after three looks in a row that fail.
"""

import argparse
import json
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

STATE = Path(__file__).with_name("review-wake-state.json")
# Looks that fail in a row before it says so.
MOST_FAILED = 3
# How long one look may take, in seconds: a call to GitHub that never returns is a failed look.
LOOK_SECONDS = 120


def now() -> datetime:
    return datetime.now(timezone.utc)


def waiting() -> dict[str, str] | None:
    try:
        out = subprocess.run(
            ["node", "tools/src/awaiting-review.ts", "--json"],
            capture_output=True, text=True, encoding="utf-8", timeout=LOOK_SECONDS,
        )
    except subprocess.TimeoutExpired:
        print(f"{now():%H:%M} couldn't look: no answer in {LOOK_SECONDS} s", flush=True)
        return None
    if out.returncode != 0:
        print(f"{now():%H:%M} couldn't look: {out.stderr.strip()[:400]}", flush=True)
        return None
    return {str(p["number"]): p["head"] for p in json.loads(out.stdout)}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--hours", type=float, default=24)
    ap.add_argument("--every", type=float, default=5, help="minutes between looks")
    ap.add_argument("--after", type=float, default=20, help="minutes green before waking")
    ap.add_argument("--remind", type=float, default=120, help="minutes between reminders")
    a = ap.parse_args()
    state: dict = json.loads(STATE.read_text()) if STATE.exists() else {}
    end = now() + timedelta(hours=a.hours)
    failed = 0
    while now() < end:
        seen = waiting()
        if seen is None:
            # A failed look says nothing: keep what's known, and look again next time.
            failed += 1
            if failed == MOST_FAILED:
                print(f"{failed} looks in a row failed, so nothing is watched: see why above")
                return 1
            time.sleep(a.every * 60)
            continue
        failed = 0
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
