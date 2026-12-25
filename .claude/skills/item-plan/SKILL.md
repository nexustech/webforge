---

name: item-plan
description: Write the Implementation plan comment for one webforge issue and have it critiqued before any code is written. Works for plan items, bugs, feedback and chores. Use when picking up an issue, when an issue's existing plan is older than what has merged since, or when asked to plan a single issue. For planning a block of several items, use plan-next instead.
argument-hint: "<issue number>"
---

# One issue's Implementation plan

Every item gets a plan, and the plan gets a critique, before code (`CLAUDE.md`, _Working the plan_). A small item's plan is short.

## 1. Read the issue and what has changed

- `gh issue view <n> --comments`: its `Phase`, `Estimate`, `Planned`, `Refs` and `Depends on` lines, scope and acceptance criteria. A dependency is met when the PR it needs is merged to `main`.
- **It already has a plan:** read it against what has merged since it was posted. A piece it meant to build may be there now; a file it names may have changed. Post what changed as a comment, and ask for the critique again if the approach did.
- **A bug:** it needs a `Cause:` line, `known` (with where) or `unknown`. An unknown cause gets a time-boxed investigation first (a quarter of a day; half for one that only fails in CI), ending in the cause and a real estimate, or in what was ruled out. It also needs one `found-by/*` label and, when a PR brought it in, `Introduced by #N`.
- **The estimate:** half a day or more. Raise a smaller one when the plan is posted.

## 2. Look before planning to build

- Search for the helper, hook, schema or component first: `docs/extending.md`, then the code.
- Read `docs/anti-patterns.md`, and `docs/ui-rules.md` when the item changes a dialog, panel, menu, toolbar, title bar control or anything people read.
- Search the milestone's open issues for one that touches the same files or needs the same new piece. **Two issues that need the same new piece get a small foundation issue first**, its days taken out of theirs. Never "whichever lands first builds it".
- **Look for issues to batch** (`CLAUDE.md`, _Working the plan_): open issues in any stream that change the same files or have the same cause, small enough to share one PR. Name each, with why, when you ask for the critique, or say you found none. The product owner decides each batch, so plan yours to stand alone until then.

## 3. Post the plan

One comment on the issue, headed `Implementation plan`:

- **Approach:** what changes, and the files and packages.
- **What else uses what it changes:** every caller, component, dialog or template that uses a shared piece it touches, and how each will be checked.
- **What it reuses and what it adds:** the shared pieces it takes; any open issue touching the same files; anything it builds that another open issue could use, named on that issue too.
- **What will be checked:** window sizes, appearances, systems and states; what the help pages and screenshots need.
- **UI rules** (when people will see the change): each rule of `docs/ui-rules.md` it must meet, and how each will be shown (a test, a screenshot, by hand).
- **Risks and open questions.**

## 4. Check the plan against what critiques have missed

Each of these got past an approval and was caught at the merge review:

- **Would the tests fail if the fix were reverted?** A helper-level stand-in test stayed green with the real wiring removed (PR 2295).
- **Does it answer the original bug's causes**, not only its newest symptom? (PR 2253 let a second cause through.)
- **A plan that adds a guard** names every generator and lookalike the guard will meet: a scaffold that writes what it flags, a pattern that matches something else (PR 2259).
- **A count or a floor** counts the thing meant, not something that moves with it (anti-pattern 30).
- **What does an ordinary session look like?** A notice meant for a rare state showed in a normal sitting (PR 2254).

## 5. Ask for the critique, and record the answer

- Ask the coordinating session to critique the plan. Without one, ask a reviewer that hasn't seen your reasoning (a fresh subagent given the issue and the plan only).
- Start once its points are answered. A session planning ahead (`CLAUDE.md`, _Working the plan_) writes no code yet: it waits until the coordinating session says the finishing PR of the item before it in the stream, and this item's dependencies, have merged, then reads its plan again against what merged (`CLAUDE.md`, _Read an older plan again_) and starts.
- **Post each approval or correction on the issue**, quoted: `**Plan approved** (the coordinating session, <date>): > …`. A message alone isn't somewhere a reviewer can find it (PR 2253).

## 6. When the plan changes the item

Changing a plan item changes four places at once: its issue, its table row, its entry under _Scope and acceptance criteria_ and its Gantt line, plus a scope-change line in `spec/04` §3 when days change. A move in a queue changes only the `Planned:` lines; `spec/04`'s queues catch up at the next weekly look back. Check the issue is still open first. Edit issue bodies as the `gh-safe-edit` skill says.
