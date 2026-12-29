---

name: merge-review
description: Run a webforge PR's merge review as the coordinating session. Briefs a fresh reviewer subagent, relays its findings to the PR's author, has the fixes re-checked, and turns auto-merge on once the review passes on a green head. Use when a session sends a PR number for review, says a reviewed PR has gone green, or pushes after its review; and when the review watcher names a PR.
argument-hint: "<PR number>"
---

# Merge review (coordinating session)

Only the coordinating session runs this. `CLAUDE.md`, _CI and merging_, holds the rules and wins where this differs; this is the order to do them in, with what went wrong before.

You brief, relay and arm. You never read the PR as its reviewer: you critiqued its plan, so your reading isn't independent. Your own PRs go the same way.

## 1. Look at the PR before briefing

```
gh pr view <n> --json number,title,isDraft,baseRefName,headRefOid,files,closingIssuesReferences
```

- **Draft:** not reviewed yet. Tell its author.
- **Base isn't `main` (a stacked PR):** the review can run, but it gets no auto-merge until the lower PR has merged and GitHub has retargeted it. Armed now, it merges into the other branch and its `Closes` never fires (PR 541). After the retarget, have its body saved again, then check `closingIssuesReferences`.
- **Closing keywords:** only the PR that finishes an item may close it. A `Closes #N` in "what's next" closes #N too.
- **Does `/ui-review` apply?** Yes when it touches `packages/editor-ui`, `apps/desktop/src/renderer`, `packages/i18n`, `docs/help/`, a string main shows, or `packages/engine` when it changes what the editor draws on the canvas.

## 2. Brief a fresh reviewer

One subagent per PR, started with the Agent tool in the background, on Opus (`model: "opus"`). Reviews of different PRs run at once.

The brief carries:

- the PR's number;
- "Run `/code-review high` on it" and, where it applies, "then `/ui-review <n>`". The first is a skill and the second a command: say to run them, or paste their text if the reviewer can't run one;
- what you know that the PR doesn't say: a test already known to be flaky (with its issue), a PR in flight that touches the same files, a ruling the change depends on;
- **report only:** push nothing, comment nowhere, run no heavy command (`check:quick`, `check`, `e2e`, `e2e:packaged`, `visual`, `visual:docker`, `e2e:perf`, `bench`, `template-thumbnails`, `try-scaffolds`, or anything else CLAUDE.md or `docs/commands.md` counts as a heavy run); if a finding needs one, say so;
- **no checkout in the shared tree:** read the PR with `gh pr diff`, `git show <sha>:<path>`, a fetch to `FETCH_HEAD`, or a throwaway worktree of its own, removed afterwards. Two reviews collided in the main checkout on 11 Dec;
- what to return: the findings, a verdict of **pass** or **send back**, and the head it read. Until v1.0, a finding `/ui-review` marks **Deferred (PH6-16)** (one only a screen-reader or keyboard-only user would notice) is listed, not a reason to send back.

The brief never carries the plan you critiqued or the author's reasoning.

## 3. Send the findings to the author

- Send them to the PR's session as they came, with the head they were made on.
- **A deferred finding (PH6-16)** isn't a fix for the PR: you file it as an issue (milestone _Phase 5b: Beta and v1.0_, labels `accessibility` and `found-by/review`, planned after the beta has started and before v1.0), and the review can still pass.
- **A claim about something outside the PR** ("this is already broken on `main`") is checked with one render or test before it's filed as a bug (#2289 was filed unchecked and was unreachable).
- When a finding changes what the PR claims, ask for the title to be fixed as well as the description: the squash commit takes the title (PR 2248).
- An approval or correction you gave the plan in a message is posted on the issue, quoted, so the next reviewer can find it.

## 4. Have the fixes re-checked

- **Measure the author's own commits** since the reviewed head: `git log --first-parent --no-merges --numstat <old>..<new>`, added plus deleted lines. A `main` merge in the same push is left out of the count and checked as the `main`-merge bullet below says. If `<old>` can't be fetched (a force-push or rebase), the fix is not small.
- **A small fix** (100 or fewer such lines, with nothing no finding asked for: no new behaviour, refactoring or file beyond what the findings need) is checked by a fresh reviewer on Sonnet (`model: "sonnet"`), not by continuing the first one, whose history each call re-reads (product owner, 2026-12-18). Its brief carries each finding word for word with its failure scenario, both heads, and "read `git log --first-parent --no-merges -p <old>..<new>` and the functions it touches", with step 2's limits. It returns a pass or send back for each finding, any new defect in those lines or functions (which sends it back), and the head it read.
- **Any other fix** goes back to the first reviewer (continue it with SendMessage). If a restart or compaction ended it, a fresh one on Opus gets the findings and the head they were made on.
- **A push that only merges `main`** you check yourself: its combined diff settles conflicts and adds nothing neither side had. Scan `git diff --stat origin/main...origin/<branch>` for files that recently landed on `main` and are now deleted (PR 161 reverted another PR's file this way).
- **The Merge queue's update of a reviewed PR onto `main`** is a `main` merge too, and needs no new review.
- **A description-only edit** leaves the head unchanged, so it needs no new review. Have the author confirm the head didn't move.
- Any other push after the review goes back to a reviewer. If the PR is armed, turn auto-merge off first (`gh pr merge <n> --disable-auto`).

## 5. Arm, in two separate calls

Everything here must hold on the same head:

- the reviewer's verdict is a pass on head X;
- "CI passed" is green on X, and X is still the PR's head;
- the base is `main`, and `closingIssuesReferences` is what it should be;
- the title and description carry no AI attribution.

**Call one: the in-flight check.** Read its output before doing anything else.

```
gh pr list --base main --json number,headRefOid,autoMergeRequest
gh api repos/{owner}/{repo}/compare/main...<head> --jq .behind_by
gh run list --workflow ci.yml --commit <head> --event pull_request
```

A code PR is in flight when it has auto-merge on, is up to date with `main`, and its CI is running or held. If one is, and this PR is up to date too (CLEAN; a docs PR usually is), hold it until that PR merges, fails or conflicts. A PR that is behind `main` can be armed while another is in flight: the queue brings it up to date afterwards.

**Call two: arm.**

```
gh pr merge <n> --auto --squash --match-head-commit <reviewed sha>
```

`--match-head-commit` refuses the arm if the head has moved since the review. It doesn't hold a later push back: that's why any push after the review turns auto-merge off first (step 4).

Never chain the two. Chained on 1 Dec, PR 1836 merged over PR 1837's run.

If auto mode refuses the arm, leave that PR, arm the others, and ask the owner in chat. A refused permission is theirs to settle, in the session.

**A PR that was starved** (it went behind `main` while green): turn the others' auto-merge off, `gh pr update-branch <n>`, arm it, and restore the others once it merges. That needs no new review.

## 6. After arming

- The PR's author watches for the merge. Check that it started its watcher.
- **A re-run on an armed PR:** the flaky-test issue is filed first, or auto-merge is turned off first. A passing re-run merges at once (PR 2152). See `ci-failure`.
- **A failure on the head the queue updated** follows `ci-failure` the same way: the issue first, then a re-run of that head (PR 2328).
- **The review passed before CI did:** say so; the author messages again when "CI passed" is green.

## Never

- Arm a PR on your own reading of it.
- Ask a blocking question (AskUserQuestion) while a reviewed, green PR is unarmed. Arm first; on 6 Dec a question stalled every merge for five hours.
