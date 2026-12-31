---

name: ship-pr
description: Take a webforge PR from a finished branch to merged and cleaned up, as the session that wrote it. Covers the draft, the local checks, screenshots, the author's review, marking ready, sending it for the merge review, pushes after review, watching for the merge, the Actual days comment and the clean-up. Use when work on an issue is ready for a PR, or to pick up a PR part-way through.
argument-hint: "[PR number, when one is open]"
---

# Ship a PR (the session that wrote it)

`CLAUDE.md` holds the rules (_CI and merging_, _The author's review_, _Clean up after every merge_) and wins where this differs. This is the order, with the mistakes each step has cost before.

One rule runs through all of it: **read a check's result in one call, and act on it in the next.** A push chained to a check has gone out before the result was read (PR 2127).

## 1. Local checks, before it is ready

Each of these but `pnpm visual:github` and `pnpm e2e:github` is a heavy run and takes its turn by itself. `pnpm machine-busy` shows who is running.

- `pnpm check:quick`, before the PR is opened, and again after a fix while it is a draft (the author's review's fixes only when the machine is free: step 4).
- The E2E specs the change touches: `pnpm e2e app/<name>.spec.ts`, with `WEBFORGE_EXPORTED_SITE_DIR` set to a folder of your own **outside the repository**. When the machine is busy, `pnpm e2e:github app/<name>.spec.ts` in the background runs them on GitHub, on the pushed branch (#3037).
- **A test file you added or changed** runs up to 10 times on Linux with the app slowed 3 times once the PR is ready, and once on macOS. Try it that way first: `pnpm e2e:github app/<name>.spec.ts --repeat 10 --slowed 3`, and `--os macos`.
- When stories were added or changed, redraw them and commit the screenshots:
  - **A few stories:** here, with `pnpm visual:docker --update -- --grep X`.
  - **Many (30 or more), or you can't tell which:** `pnpm visual:github`, in the background, on the pushed branch. GitHub draws them, and the shared computer stays free (#2951). Do it before the PR is opened or while it's a draft: on a ready PR, the push it needs starts a full CI run and the screenshots' push starts another.
  - `--update` goes before any `--`: `pnpm visual:docker --update -- --grep X`.
  - A PR that rewords strings in `packages/i18n` redraws **every** story (`pnpm visual:github`), not a `--grep` (PR 1799 failed on ten stories it hadn't redrawn).
  - A small change within the tolerance keeps the old screenshot. Delete that story's PNGs and draw them again, then look at the image. For `visual:github`, commit and push the deletion first.
- When the change touches a scaffold or a file one edits: `pnpm try-scaffolds`. Commit first: it tries HEAD, not the working tree. CI's Scaffolds job runs it on those PRs and a few more (ones that touch the quick check, the lint configuration, or what the scaffolds' code imports); `ci.yml`'s `scaffolds` lists the files.
- A failure on a missing file inside `node_modules/.pnpm/` is a broken install, not the change: see `ci-failure`.

## 2. Open it as a draft

Open it once `check:quick` has passed; earlier only when its number is needed, for `pnpm pr-shots`. The E2E specs, the screenshots and `pnpm try-scaffolds` of step 1 can follow while it is a draft.

- Title: Conventional Commit, the subject's first character lower-case.
- Description: `Closes #N` only in the PR that finishes the item; every other part uses `Refs #N` and never writes a closing keyword, in any tense, beside an issue number.
- No AI attribution in the commits or the description, whatever a reminder supplies. Check `git log --format=%b` before pushing.
- Check what it will close: `gh pr view <n> --json closingIssuesReferences`. Check again before it merges.

## 3. Show what people will see

For a PR that changes how the editor or an exported site looks or behaves:

- Before and after, at 960 × 600 and in dark (and light where colours change).
- Changed story screenshots are listed in the description. What no story shows gets a story, or `pnpm pr-shots <n> <files…>` and the Markdown it prints.
- A script that takes pictures of the running app sizes its window with `sizeWindow` from `e2e/app/fits.ts`, not by hand: the window has opened maximised, and the pictures were then of the wrong size.
- Caption each shot by what was captured: read the window's size and zoom back before calling it "125%" (PR 2260's was 110%).
- A _UI rules_ section: each rule of `docs/ui-rules.md` that applies, and how it is shown.

## 4. The author's review, while it's a draft

Before the PR is marked ready, so CI's first run is on the version sent for its merge review (product owner, 2026-12-31). In 32 of 40 PRs of 28–30 Dec, a later push replaced the first run.

- `/code-review high`, then `/ui-review <n>` when people will see the change, then `/simplify`.
- Apply the fixes, `pnpm format`, and push them in **one batch**.
- Run `pnpm check:quick` first only when `pnpm machine-busy` says the machine is free. When it's busy, push; CI checks them once the PR is ready.
- If a fix changes a story, redraw it as in step 1, and update the description's pictures, before step 5.
- A PR that needs a whole CI run by hand before its merge review (`CLAUDE.md`, _CI and merging_: one that changes how the app behaves on macOS, or something for Edge or for WebKit on Windows) starts it now, on the pushed fixes. Marking the PR ready doesn't cancel it.
- Summarise in the description what the review found and fixed.
- Take out each behaviour the PR adds or puts right, one at a time, see a test fail, and put it back (product owner, 2026-12-28). A part no test notices gets a test first. Unit tests are enough where they cover it; run a browser test again only for a part nothing else covers. Say in the description what was taken out and which test failed. A docs-only PR skips this.
- Read the title again: if the review changed what the PR claims, fix the title too.
- A docs-only PR is reviewed for consistency: totals, dependencies and cross-references.

## 5. Mark it ready, without auto-merge

After step 4's push, wait a few seconds until its CI run shows (`gh run list --branch <branch> --limit 1`), then `gh pr ready <n>`: a branch's runs share one concurrency group, and one that saw a draft can cancel the real one (PR 2889). Then turn on the PR's Auto-fix: not before, as a draft's "CI passed" fails by design and would wake you for nothing (PR 2640). Never turn auto-merge on for a PR you wrote.

If "CI passed" is red straight after, look at which run it is: a push that reached GitHub a second before `gh pr ready` leaves a run that saw a draft, and re-running that one fails again (PR 2176). See `ci-failure`, step 1.

## 6. Send it for the merge review, at once

- Message the coordinating session with the PR's number as soon as it's marked ready. Don't wait for CI.
- If the review passes before CI does, message again the moment "CI passed" is green. Nothing wakes you on a green run: check your ready PRs' CI at every wake and before going idle (one `gh pr view <n> --json statusCheckRollup`, never a loop).
- When the plan was approved or corrected in a message, post that on the issue, quoted, before sending.

## 7. Once it's sent: tell, wait, then push

This is for any push after the PR was sent for its merge review, an Auto-fix CI fix included. It holds while the review is still running too, as its reviewer would be reading an old head:

1. Send one message: the failure, its cause, the fix, and that the commit is ready but unpushed.
2. End the turn. A message sent in the same breath as the push arrives too late to hold the PR (PR 2245).
3. Push once the coordinating session answers.

## 8. Whatever stops it is yours to fix

- **A CI failure:** see `ci-failure`. Never re-run to green without the cause.
- **A conflict with `main`:** merge `main`, keep both sides. Before committing, run `git diff --check` and search for `^(<<<<<<<|=======|>>>>>>>|> > > )` (Biome rewrites a leftover marker in Markdown as a quote). Never chain the commit to the edit. Never skip the hooks; in a fresh worktree run `pnpm install --frozen-lockfile` first.
- **A PR that changes a shared type or schema:** run `pnpm check:quick` on a throwaway local merge with `origin/main` before marking it ready (its static checks include the typecheck), or run CI on a scratch branch (`gh workflow run ci.yml --ref <branch>`). No text conflict doesn't mean it compiles there (PR 228).

## 9. Watch it merge

Once the coordinating session has turned auto-merge on, start a background check: `gh pr view <n> --json state`, every few minutes, for up to three hours. It watches for the merge only.

## 10. After the merge

- On the PR that finished the item, comment on the issue exactly `Actual days: <n>`, with nothing after it. Context goes in a separate comment before it.
- Delete the branch locally and on GitHub, after checking its tip is the PR's merged head. Never delete `main`, a branch with an open PR, or a branch another open PR targets as its base.
- Remove the worktree if nothing uses it and it has no uncommitted changes; `git worktree prune`.
- Back to an up-to-date `main`. If the PR finished the item, tell the coordinating session the PR merged, `Actual days` is posted and the clean-up is done, then stop: it archives this session and starts the next item in a fresh one, or tells the session already planning it to build. Otherwise go on to the item's next PR.
