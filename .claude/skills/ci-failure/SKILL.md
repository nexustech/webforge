---

name: ci-failure
description: Work out why a webforge CI check or local check failed, and what may be done about it, before anything is re-run. Covers stale heads, broken installs, runner faults, failures on one system only, flaky tests and their issue and quarantine, and how to push the fix. Use when a PR's CI is red, a nightly job fails, check:quick fails for no clear reason, or someone is about to re-run a failed job.
argument-hint: "[PR number or run ID]"
---

# A failed check

A test that passes on a re-run is a bug (`CLAUDE.md`, _Tests_; standards §5). So the order matters: **cause first, issue second, re-run last.**

## 1. Is the failed run on the PR's current head?

```
gh pr view <n> --json headRefOid,autoMergeRequest
gh run view <run> --json headSha,conclusion,jobs
```

- If `headSha` isn't `headRefOid`, leave that run alone. Re-running an old head cancels the current head's run (PR 1352). The Merge queue can move the branch while you wait.
- A run that saw the PR as a draft ("Draft pull requests don't run CI") fails again when re-run: it reuses the old event. Re-run the run that marking it ready started.

## 2. Read the failure

- `gh run view <run> --log-failed`. Windows logs hold NUL bytes: search them with `grep -a`.
- The jobs API returns a run's latest attempt only. Ask for each `attempt_number` to see a first attempt that failed.
- Report artifacts (Playwright and Storybook reports, diff images) of the runs of **your own** PR or branch may be downloaded to a scratch folder outside the repository: `gh run download <run> -n <artifact> -D <scratch folder>`. The product owner allows this for every session (31 Dec 2026), so there's no need to ask. Anything else still needs asking.

## 3. Say which kind it is

| What you see                                                                                    | What it is                                                          | What to do                                                                                                                                                                                                                        |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ERR_MODULE_NOT_FOUND` or "failed to install" on a path inside `node_modules/.pnpm/`            | A broken install in the worktree                                    | Delete that package's folder and run `pnpm install --frozen-lockfile`. For Electron: delete its `dist` and `path.txt`, run `node install.js` in its package. Run again, and say in the PR the first failure was the install       |
| A step timed out or lost the network before any test ran (apt mirror, "Could not resolve host") | A runner fault, not a flaky test                                    | Re-run that job alone. Note it for the weekly look back                                                                                                                                                                           |
| "Chosen E2E (ubuntu-latest)" failed: a test failed some of its rounds, the app slowed (#3037)   | An unreliable test, or a race in the app that a slow computer shows | Never re-run it to get past it. Find the cause and fix it in this PR when the PR added or changed the test's behaviour; a test that was unreliable before it: step 5. `pnpm e2e:github <file> --repeat 10 --slowed 3` tries a fix |
| A benchmark's hot loop got slower                                                               | Maybe vite's module runner, not the code                            | Check against a bundled run before it counts (#2218)                                                                                                                                                                              |
| Fails on some systems only                                                                      | **A real bug until shown otherwise**                                | Step 4. PR 1315 merged on a re-run over a real crash                                                                                                                                                                              |
| Fails, and you can see why in the diff                                                          | The change                                                          | Fix it, with a regression test                                                                                                                                                                                                    |
| Fails, passes when run again, cause unknown                                                     | A flaky test                                                        | Step 5                                                                                                                                                                                                                            |

## 4. Reproduce a failure that only CI shows

- Repeat it on that system, on GitHub, slowed: `pnpm e2e:github <file> --os windows --repeat 10 --slowed 3` (#3037). It names each test that failed and how often, and gives the command for the report.
- Slow the renderer on purpose: a busy loop in a debug build makes timing races show.
- A blank `#root` after an action is an uncaught render error. The app sends those to its crash log, not the console: record `onUncaughtError` in a debug build.
- Timings come from CI, never from the shared machine. `gh workflow run ci.yml --ref <branch>` runs everything on a scratch branch.
- While the cause is unknown, push nothing that would start a passing re-run.

## 5. A flaky test: the issue comes before the re-run

1. **File the issue first**: `type/bug` and `found-by/ci`, naming the test, the system and the run, with `Cause: unknown`, a time-boxed investigation (a quarter of a day, or half for one that only fails in CI) and the quarantine deadline. Add `Introduced by #N` when a PR brought it in.
   - Search the open `found-by/ci` issues first, and say on the PR that you're filing: one timeout was filed twice, seconds apart (#2224 and #2225). The nightly report comments on an open issue rather than opening another.
2. **If the PR has auto-merge on**, file the issue first, or ask the coordinating session to turn auto-merge off, before the re-run starts. Don't turn it off yourself: nothing would tell the coordinating session to turn it back on. A passing re-run merges at once (PR 2152).
3. **Re-run**, then put the result on the issue.
4. **Quarantine within 24 hours**, in a form `pnpm quarantines` counts:
   - a Playwright test: `test.fixme` with the issue's number;
   - a Vitest test: `it.skip(` or `it.skipIf(…)(` under a comment that starts "Quarantined" and names the issue, as `// Quarantined on Windows (#2324): …` (Vitest has no `fixme`);
   - a dialog-fit case left out on one system: `// Quarantined on <system> (#N): …` directly above its `when:` line in `e2e/app/dialog-fit/cases.ts` (a fault the spec expects goes in `KNOWN_FAULTS` instead, which isn't a quarantine);
   - a story's screenshot: its entry in `QUARANTINED_SCREENSHOTS` in `e2e/visual/stories.spec.ts`.

   When the fix removes the skip, remove its comment too.
5. **The fix waits its turn** at the end of its stream's queue (product owner, 2026-12-23; was: fixed or deleted within a week).

## 6. Push the fix

- Before the PR is sent for its merge review (a draft runs no CI, so this is a local check or a run started by hand): batch it with the author's review's fixes.
- Once it has been sent, whether or not the review has finished: tell the coordinating session and **wait for its answer** before pushing, an Auto-fix push included.
- Run `pnpm check:quick` first only when `pnpm machine-busy` says the machine is free; otherwise push and let CI check. Read its exit code in one call and push in the next.
