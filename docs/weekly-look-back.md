# The weekly look back

Each Monday the coordinating session reports to the product owner on the week before (product owner, 2026-11-26; the rule is in `CLAUDE.md`, under _Working the plan_). The report comes from GitHub and covers:

- estimates against `Actual days`, by type and size;
- bugs by `found-by/*` label, and those `Introduced by` a recent PR;
- for each PR, commits after its merge review (CI fixes pushed after a PR was sent count too), CI re-runs, failures on one system only, and the time from ready to merged;
- CI runs that a merge to `main` cancelled or left behind it, and which merges did so (#1529);
- PRs that waited: the pinned issue **Stuck pull requests**, which the Merge queue workflow rewrites each hour (#1523) with the PRs green with auto-merge off (labelled `awaiting merge review`), and any PR that stayed on it for more than a day;
- tests that passed on a re-run, and those still quarantined (`pnpm quarantines`, #2473: each with its issue and age, over a week marked overdue);
- the exported-site tests run again for `net::ERR_NO_BUFFER_SPACE` (#1892): the CI jobs' notices titled "Ran again on ERR_NO_BUFFER_SPACE (#1892)", by system and test, as the one retry allowed (standards §5);
- faults found a second time;
- the week ahead (product owner, 2026-11-28): each stream's next two or three items, with each one's `Implementation plan` read again against the week's merges, and any whose plan no longer holds, or that now needs a piece another open issue needs;
- the merge stages (product owner, 2026-12-07, in place of #1698's metrics): for the week's code PRs, the median and p75 from ready to the first green "CI passed", from green to auto-merge on, and from auto-merge on to merged, against the week before (the first week measured, 30 Nov–6 Dec: 40, 3 and 42 minutes), from `pnpm merge-stages --since <Monday> --until <Sunday>` (#2133);
- the E2E parts' balance (#2133): whether each system's `app-N` parts finished within a few minutes of each other in the week's runs. When they didn't, or app specs were added, removed or split, `pnpm e2e-durations` is run again and `e2e/app-durations.json` committed. And their headroom (#2224): `pnpm e2e-durations --check --runs 30 --max-calls 600` prints each part's slowest of the last 30 passing runs (macOS's from the last 30 nights, as pull requests don't run its E2E, #2910; it can mean reading about 390 logs) against Playwright's limit on its system and fails when one took over 75% of it, which is rebalanced, given another group or a longer limit. It also fails when a system's headroom is unknown, with no passing run of its current groups in the last 100 runs or, for macOS, the last 30 nights: macOS runs every night, so a week without one is itself worth looking into;
- faults the lighter runs let through (#2910): the nightly failures on macOS, and on Windows, that a week's merge caused, from the `found-by/ci` issues, whose comments list what was merged since the job last passed. If a macOS fault gets through often, its E2E goes back on pull requests that touch `macos_paths`; if a Windows one does, delete the repository variable `QUEUE_LINUX_ONLY`;
- the size of main's start-up (#2991): "Main's static graph" in the E2E log of `main`'s latest nightly run, against the week before. `BUDGET_BYTES` in `e2e/app/main-start.spec.ts` is set again, to about 100 KB over it, when less than half of that is left or a large saving has merged;
- the machine's load, from the coordinating session's load monitor while it runs (product owner, 2026-12-07): the minutes at 90% CPU or more, and heavy runs that overlapped, with when and for how long;
- the code's health (product owner, 2026-12-10), to show whether the refactoring does what the code structure review meant it to, which a count of lines can't (the 26 refactoring PRs of 5–10 Dec added 858 net lines of product code): from `pnpm code-health` on `main` against the week before (#2276), the duplicate blocks of 10 or more lines, the product files over 400 and over 1,000 lines, the product lines per package, and what each refactoring guard still reports. The first baseline was taken by hand on 10 Dec at f21be1ac1, before the tool: 189,303 product lines, 95 files over 400 lines and 4 over 1,000, with duplicates not yet counted.

It also brings `spec/04`'s queues up to date from the open issues' `Planned:` lines, in a docs PR with its own merge review: a new dated _Queues from …_ section in place of the last one, with every queue, the AI queue's included (product owner, 2026-12-21).

It proposes one or two changes from them. Those the product owner adopts go into `CLAUDE.md`, and a mistake found a second time goes into `docs/anti-patterns.md`.

## Figures behind adopted rules

Each of these led to a rule in `CLAUDE.md`, or to a change in the tools that keeps it without one, and is the figure to compare a later week against:

- **Estimates under half a day** took 1.56 times their estimate (the look back of 30 Nov), which brought _No estimate under half a day_.
- **PRs whose merge review sent them back** waited a median of 115 minutes, and made up 72% of the time spent waiting for review (29 Nov–3 Dec), which brought sending a PR for its merge review while CI runs.
- **Reviews in a queue:** of the 78 PRs merged on 3–7 Dec, 71% were marked ready while another was still waiting for auto-merge, and a third of them held 70% of the waiting, which brought the fresh reviewer.
- **The machine's load:** in the week of 30 Nov–6 Dec it was at 90% CPU or more for 27% of the time, with each PR running `check:quick` two or three times locally, which brought letting CI check a review's fixes.
- **Green with nothing to wake the coordinating session:** on 30 Nov, from 03:22 to 09:12 UTC, six PRs went green unseen, which brought the review watcher.
- **Heavy runs lost to static checks:** on 16–17 Dec, 5 heavy-run turns were lost to a lint, type or Knip failure found after `check:quick` or `try-scaffolds` had claimed the machine, the third time after 11 Dec (Knip, 7 stops) and 14 Dec (the React Compiler on PR 2466). That brought running the static checks before the claim (#2722; product owner, 21 Dec 2026).
- **The awaiting-review bot's comments:** in 14–20 Dec it left 125 comments on 89 of the 106 PRs merged, while the median PR carried the `awaiting merge review` label for 6 minutes, so nearly every comment came as the coordinating session was already arming it; and since Auto-fix starts at `gh pr ready`, a comment can wake the PR's session, which it did three times for nothing on 19 Dec. That brought stopping the comments, keeping the label and the pinned issue (#2723; product owner, 21 Dec 2026).
