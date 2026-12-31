---

name: weekly-look-back
description: Write the coordinating session's Monday report to the product owner on the week before, from GitHub, the load monitor and the code-health tool, ending in one or two proposed changes. Use each Monday, when asked for the weekly look back or its figures, or to record an item during the week for the next one.
argument-hint: "[the Monday the week began, e.g. 2026-12-07; empty = last week]"
---

# The weekly look back

`docs/weekly-look-back.md` lists what the report covers and is the authority: read it first, every time, as the list grows. This skill is how to gather it without the mistakes made before.

## 1. Collect what was carried

- The memory note of items carried from last week (named `look-back-<date>-items`): its baselines, its open questions and the things noted during the week.
- Last week's report, for the figures to compare against.

## 2. Gather the figures

Run from the repository's root. The week runs Monday to Sunday, UTC.

- **Merge stages:** `pnpm merge-stages --since <Monday> --until <Sunday>`.
- **Every job's headroom, and the long tests:** `pnpm e2e-durations --check`. It fails when a job took over 75% of its limit, was stopped at it, or has no run to measure.
- **Faults the lighter runs let through:** the week's nightly comments on `found-by/ci` issues. For each failure on Linux a merge caused, `CI passed` on that merge's last run says whether it was code-only, and links the full run it rests on, which shows the jobs that pull request needed (#3168). Two that a queue run with every Linux job would have caught, and `QUEUE_CODE_ONLY` is turned off: say so first in the report.
- **Code health:** `pnpm code-health` on `main`, against the week before.
- **PR screenshots:** `git ls-remote origin 'refs/pr-screenshots/*'` (they left `main` on 8 Dec).
- **The machine's load:** from the load monitor's CSV, `$HOME\.webforge-coordinator\machine-load-week.csv` (see `coordinator-resume`): minutes at 90% CPU or more, and heavy runs that overlapped.
- **Everything else** on the doc's list comes from `gh`: estimates against `Actual days`, bugs by `found-by/*`, commits after a merge review, re-runs, one-system failures, cancelled runs, **Stuck pull requests**, quarantined tests.

Things that gave wrong figures before:

- **GraphQL's quota is shared by every session on the account.** A report that spent it stopped all arming for half an hour (7 Dec). Read GraphQL's own `{ rateLimit { remaining } }` before a large query (`gh api rate_limit` shows a different number), ask for few fields per PR, and go serially.
- **The jobs API returns a run's latest attempt only.** To count tests that passed on a re-run, ask for each `attempt_number`.
- **Windows job logs hold NUL bytes:** `grep -a`.
- **"Still quarantined"** is `pnpm quarantines` (#2473): Playwright's `test.fixme`, Vitest's `it.skip`/`it.skipIf` under a "Quarantined … (#N)" comment, and `QUARANTINED_SCREENSHOTS`' entries, each with its issue and age, over 7 days marked overdue, and what to look at (a stale "Quarantined" comment, a closed issue).
- **A step that timed out before any test ran** is a runner fault. Count those apart from flaky tests.
- **`Actual days` comments** are read in exactly that form; count issues without one as unknown and say how many.
- These are heavy on the machine only where they build or test: gathering from GitHub isn't a heavy run, `pnpm code-health` takes about two minutes.

## 3. Write the report

- One section per item on the doc's list, each with this week's figure beside last week's.
- Say what a figure can't show (a week with a release, a system that didn't run).
- **Faults found a second time**, each with where: these go to `docs/anti-patterns.md`.
- **The week ahead:** each stream's next two or three items, each one's `Implementation plan` read again against the week's merges.
- **One or two proposed changes**, each tied to a figure in the report. Not a list of everything noticed.

## 4. After the product owner answers

- What they adopt goes into `CLAUDE.md` (a docs PR, through the merge review like any other), with "product owner, <date>".
- A mistake found a second time is added to `docs/anti-patterns.md`.
- A new standing item is added to `docs/weekly-look-back.md`.
- Rewrite the carried-items memory note for next Monday: the new baselines, what's still open, and delete what was dealt with.

## During the week

When something happens that the report should count (a PR that merged on a re-run, a plan approval that missed something, a runner fault), add a dated line to the carried-items note then, not from memory on Monday.
