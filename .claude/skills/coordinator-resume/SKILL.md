---

name: coordinator-resume
description: Bring webforge's coordinating session back to a working state after Claude Desktop restarts, a compaction, or a long idle spell, and stop it cleanly before a restart. Restarts the review watcher and the load monitor, finds PRs waiting for review or arming, and reads where each stream stands. Use when the coordinating session starts or wakes with nothing running, when a watcher exits, or when the owner says a restart is coming.
---

# The coordinating session: resume and stop

The coordinating session places work, critiques plans, runs every PR's merge review through a fresh reviewer (`merge-review`), and watches the merges. Nothing wakes it when a PR goes green or merges, so it depends on two background watchers and on looking whenever it wakes.

## On resume, in this order

### 1. One coordinator only

If another session is reviewing or arming the streams' PRs, tell it what you're doing, act on nothing it is holding, and ask the owner which one coordinates. Two sessions nearly acted on one PR on 24 Oct.

### 2. Start the review watcher

It reads each PR's own CI every 5 minutes, and wakes you when a ready PR has been green with auto-merge off for 20 minutes on one head, then every 2 hours while it still is.

- Copy `scripts/review-wake.py` from this skill's folder to this session's scratchpad (it keeps its state in a file beside itself, which doesn't belong in the repository).
- Run it in the background, from the repository's folder: `python -u <scratchpad>/review-wake.py --hours 24`. It runs `tools/src/awaiting-review.ts` there, and exits with 1 when three looks in a row fail.
- **Whenever it exits:** deal with the PRs it names, then start it again. It also exits after 24 hours with nothing found.

### 3. Start the load monitor

The weekly look back reports the machine's load from it.

- Copy `scripts/monitor.ps1` to the scratchpad the same way.
- Run it in the background, writing its CSV to a folder that outlives the scratchpad and sits outside the repository: `pwsh -NoProfile -File <scratchpad>/monitor.ps1 -Hours 24 -Out "$HOME\.webforge-coordinator\machine-load-week.csv"`. Create the folder first: `New-Item -ItemType Directory -Force "$HOME\.webforge-coordinator" | Out-Null`. Start it again each day; it adds to the same file, so a reboot or a new coordinating session doesn't lose or split the week.

### 4. Find what is waiting

```
gh pr list --base main --json number,title,isDraft,headRefOid,autoMergeRequest,statusCheckRollup
```

- **Ready, green, auto-merge off:** each needs a review, a re-check, or arming. Run `merge-review` on it. The pinned issue **Stuck pull requests** lists the same, hourly; a red Merge queue run whose report job failed means the list has a gap, and its log says why (#3036).
- **Armed:** check each has someone watching for its merge, and that none is CLEAN and green but unmerged (re-arm it: `--disable-auto`, then `--auto --squash`).
- **Merged while you were away:** check none skipped its review, that each finishing PR's issue has its `Actual days` comment, archive each item's session whose clean-up is done, and start the session of any item a merge unblocks, or tell the session already planning it to build (_While running_). A merge doesn't wake an idle session.

### 5. Read where each item's session stands

- List the sessions you started or coordinate, and read each one's latest events rather than waiting for a notice.
- Read the state note in memory, if a stop left one, and the dated items it holds (a quarantine due, a skip to lift). Delete it once everything in it is picked up.
- Answer plan critiques that are waiting, and post each approval on its issue.

### 6. Tell the owner what you found

Merges since the last report, what is waiting on them, and nothing else. If the scratchpad was cleared and a script here had been changed since it was copied, say so rather than rewrite it silently.

## While running

- **Arm before asking.** A blocking question stops every other duty until it's answered. Before any AskUserQuestion, arm each reviewed green PR and start its watcher. A decision not needed within the hour goes in the closing message instead.
- **The owner on a phone** can't open the other sessions and sees no buttons: message the streams for them, read their transcripts to report, and write any question and its choices in plain text.
- **A session outside the streams that opens PRs** is told the routine: its PR number to you once ready, and no auto-merge turned on by itself.
- **Report merges together** in the next status, not one by one.
- **Each item gets a fresh session** (`CLAUDE.md`, _Working the plan_). Start it with a short brief: the issue, "run `/item-plan`, then `/ship-pr`", and any PR in flight on the same files. Never hand an item to a session that has had one. When the item's session reports its PR merged, `Actual days` posted and its clean-up done, check those three, archive the session (never delete it), and start the stream's next item, or tell the session already planning it to build once its own dependencies have merged.
- **Plan two items ahead, in owner turns** (product owner, 2026-12-22; two since 2026-12-25): the app lets you start a session only in a turn the owner's own message begins. In each such turn, whatever the message asks, count each stream's sessions planning ahead or waiting to build (an older plan with no session doesn't count, and a batch counts as one), and start the next items of every stream with fewer than two, passing over any that waits on anything but the items ahead of it in its own queue. A brief: the issue, "run `/item-plan` and have it critiqued, then write no code until I tell you to build", and every item ahead of it in the stream, with the files each changes or a link to its plan. After a queue move, stop and archive only a session whose item is no longer one of the next two, and tell the others which item they now follow.
- **Check for batches each time** (product owner, 2026-12-25): before starting an item's session, look through the open issues in every stream for ones that change the same files or have the same cause, and fit in one PR. Propose what you find to the owner, who decides; then change the `Planned:` lines. If two items of an agreed batch already have sessions, the one earlier in its queue keeps the batch: it widens its plan and has it critiqued again. Stop and archive the other.

## Before a restart

1. Arm what is reviewed and green.
2. Ask each item's session to commit, stop its watchers, and write where it is on its issue.
3. Stop your own background tasks, then **check nothing is left**: stopping a background script leaves its wait loops and `pnpm` runs going on Windows. Look at the processes and run `pnpm machine-busy` before saying you're clear.
4. Write one state note in memory: what to re-arm, each item's session and its open work, and any date something falls due.
