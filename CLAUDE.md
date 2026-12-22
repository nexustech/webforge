# CLAUDE.md: guidance for coding assistants

Read the specs before making changes:

- **Architecture:** `spec/01-architecture.md`
- **MVP spec:** `spec/02-mvp-spec.md`
- **Engineering standards:** `spec/03-engineering-standards.md` (authoritative)
- **Implementation plan:** `spec/04-implementation-plan.md` (each work item is a GitHub issue, e.g. "1.12 Canvas: …")
- **Reasoning behind decisions:** `research/`, with decision IDs such as C5 or X1
- **Reviews of `main` and of the plan:** `docs/reviews/` (each review lists its findings, such as the architecture review's R1–R17, and the issues they filed)
- **Mistakes reviews keep finding that no check catches:** `docs/anti-patterns.md`. Read it before writing code and when reviewing a PR; a review that finds one for the second time adds it there
- **What the editor's interface must do, and what checks each rule:** `docs/ui-rules.md`. Read it before building or changing a dialog, panel, menu, toolbar or title bar control
- **Adding to the editor:** `docs/extending.md` (areas, panels, commands, toolbars, kinds of field, IPC domains, strings, the test kit); a site component: `docs/components.md`
- **Releases, a site's ZIP and the E2E suites:** `docs/releasing.md`, `docs/site-zip.md`, `e2e/README.md`

## Product in one line

A desktop builder for non-technical small-business owners that produces self-contained static sites (flat `about.html` files, relative links, work from disk, no external requests).

## Hard rules

- **TypeScript 7 strict.** No `any`, no `!` outside tests, named exports only, zod at every boundary (IPC, files, network).
- **Biome** for lint + format (`biome check --write`). **dependency-cruiser** enforces package boundaries:
  - Only `packages/engine` imports Puck.
  - The renderer never imports Node/Electron.
  - Core packages contain no React.
- **Every document change goes through `HistoryManager.run/begin`.** It must be undoable, with a meaningful label ("Edited Header text").
- **Shared code is written once** (product owner, 2026-11-28). Look for the helper, hook, schema or component before writing one (`docs/anti-patterns.md`, 5, 6, 18 and 23). The PR that brings a second use of a local one moves it to the lowest package both can import and uses it from both; it never copies it.
- **No hard-coded UI strings.** Use `t('key')`, with wording from the glossary in `research/product/01-terminology.md`. Hierarchy: Site → Page → Section → Element.
- **Help pages stay current.** A change people can see updates its page in `docs/help/` in the same PR, and the page's `updated` date (HP-4). Rules in `docs/help/README.md`; `pnpm help-check` checks the pages (HP-5).
- **The app's name is `{appName}` in every message,** filled in from `app.name`; a rename changes that and `productName` only (`docs/branding.md`).
- **Exported sites:**
  - no CDNs or external requests (except allowed GA4: behind consent, or cookieless when the banner is off)
  - classic `<script defer>`, no ES modules or `fetch` of local files
  - WebP + JPEG/PNG fallback images
  - readable (non-minified) HTML/CSS
- **Licences:** permissive dependencies only (MIT, BSD, Apache-2.0, ISC; MPL-2.0 unmodified). No GPL/AGPL; no paid add-ons (Tiptap Pro, Puck Cloud, GrapesJS Studio). Enforced by `pnpm licence-check`; exceptions need a reviewed entry with a reason in `tools/src/check-licences.ts`.
- **Electron security:** `contextIsolation`, `sandbox`, no `nodeIntegration`, no `@electron/remote`, typed preload API only.
- **Never log or store** site content, credentials or personal data. Secrets live in the OS keychain only. Crash reports stay local.

## Tests

- **Vitest:** unit/integration. **fast-check:** undo invariants. **Playwright:** Electron E2E + exported-site checks. **Storybook stories:** visual regression and axe.
- **Coverage ≥ 80%** for every package (core packages ≥ 90%, and ≥ 85% of branches; `vitest.config.ts` lists them). Every bug fix adds a regression test.
- **A test that passes on a re-run is a bug** (standards §5; product owner, 2026-11-26). Before the re-run merges, file an issue with `type/bug` and `found-by/ci`, naming the test, the system and the run. The test is quarantined within 24 hours (`test.fixme` with the issue's number) and fixed or deleted within a week. The weekly look back counts them.
- **Every dialog and panel fits the window** (product owner, 2026-11-26): at 960 × 600 and 1366 × 768, in dark and light and at 125% interface text, it sits inside the window and below the title bar, doesn't scroll sideways, doesn't scroll itself when something inside it scrolls, and keeps its top edge still as its content changes. The title bar's controls stay clear of the window controls, with every optional one showing. `e2e/app/dialog-fit.spec.ts` checks them (#1433): a new dialog, panel or title bar control is added to `CASES` in `e2e/app/dialog-fit/cases.ts` (`docs/extending.md`), and a known fault goes in its `KNOWN_FAULTS` with its issue until it's fixed.

## Commands (pnpm 12, run from the repo root)

What each one builds, checks and writes, and how CI runs it, is in `docs/commands.md`. Below is when to run each, which generated files to refresh, and how to import a workspace package:

- `pnpm dev`: start the desktop app with hot reload. `pnpm build`: build all workspaces. `pnpm format`: apply Biome fixes.
- `pnpm check:quick`: run it before opening a PR, and after a fix while the PR is a draft; it's a heavy run (see _CI and merging_). Once the PR is ready, CI checks a review's or CI's fixes (see _The author's review_). `pnpm check` runs every test with coverage, as CI does (a heavy run too, about 25 minutes here): run it to chase a unit-test or coverage failure CI found (#1472).
- `pnpm e2e`: CI runs it on Linux and Windows for every ready PR, and on macOS for one that touches what can behave differently there (see _CI and merging_), so on this machine run only the specs a change touches (`pnpm e2e app/<name>.spec.ts`, with no `--`), when touching main, preload, the renderer bootstrap, security settings, site components or the pipeline; all of it only to chase a failure CI found.
- `pnpm e2e:packaged`: run it when touching packaging, Fuses or native modules.
- `pnpm visual`: run it when touching `packages/editor-ui`, `packages/site-components` or `packages/templates`.
- `pnpm visual:docker` (`pnpm visual` with CI's screenshots, in CI's container; Docker Desktop must be running; `--update` also rewrites changed screenshots): run it before marking a PR ready whenever stories were added or changed, and commit the screenshots with the PR.
- `pnpm template-thumbnails`: run it after adding a template or changing one, or anything its home page is drawn with, and commit the result.
- `pnpm bench`: run it when touching the hot paths of the history, autosave's commit, the export, the preview's builds or Site Check.
- `pnpm e2e:perf`: run it before and after performance work and when upgrading Puck.
- `pnpm pr-shots <PR number> <files…>`: run it for a PR's screenshots that no story shows (see _Show what people will see_).
- `pnpm scaffold area|panel|commands|field-kind|ipc-domain <Name>` and `pnpm new-component <Name> --place section|element|child --help-page <page> [--category <group>]`: run one to add a part of the editor, or a site component (`docs/extending.md`, `docs/components.md`).
- `pnpm try-scaffolds`: run it after changing a scaffold or a file one edits, before the PR; it's a heavy run. CI runs it on such PRs and nightly.
- Generated files: run the command after the change it names and commit the result.
  - `pnpm behaviours`: after adding or renaming a behaviour file.
  - `pnpm font-catalogue`: after editing the bundled family list in `tools/src/build-font-catalogue.ts`.
  - `pnpm catalogue-data`: after changing a component's fields or defaults.
  - `pnpm main-strings`: after adding or changing a string main shows.
  - `pnpm app-icons`: after changing one of the logo's masters in `apps/desktop/branding`.
  - `pnpm templates-upgrade`: after a change to the site format (a new migration), so the templates are stored at it.
- Workspace packages are consumed from source (`exports` → `src/index.ts`). Import them as `@webforge/<name>`, never by path. Relative imports use `.js` extensions (`./foo.js` for `foo.ts`).

## Workflow

The rules are here. The steps for each, in order, with the mistakes each has cost before, are in a skill (`.claude/skills/`) or a command (`.claude/commands/`). Run the one that fits before starting; this file wins where one differs.

| When                                                                                           | Run                                                                             |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Picking up an issue: its `Implementation plan` and the critique                                | `/item-plan <issue>`; for a block, `/plan-next [phase or item IDs]` (a command) |
| A finished branch, through to merged and cleaned up                                            | `/ship-pr`                                                                      |
| A check has failed, before anything is re-run                                                  | `/ci-failure`                                                                   |
| A PR has been sent for its merge review (the coordinating session only)                        | `/merge-review <n>`                                                             |
| A PR against `docs/ui-rules.md`, as the UI part of the author's review and of the merge review | `/ui-review <n>` (a command)                                                    |
| The coordinating session starts, wakes with nothing running, or is to stop                     | `/coordinator-resume`                                                           |
| The Monday report                                                                              | `/weekly-look-back`                                                             |
| A UX and UI review of the running app                                                          | `/ux-review`                                                                    |

- **No secrets in a push:** lefthook's `pre-push` hook runs Gitleaks over the commits being pushed (`tools/src/gitleaks.ts`). A made-up value a test needs goes in `.gitleaks.toml` with a reason; a real secret comes out of every commit that holds it. `pnpm secrets-check` scans the whole history.
- Conventional Commits (`feat(history): …`), enforced by commitlint in a lefthook `commit-msg` hook. The subject's first character is lower-case: `docs(research): screenshot pass of Bootstrap Studio` passes, `docs(research): Bootstrap Studio screenshot pass` fails.
- Short-lived branches, PRs into `main`, squash merge.
- **A worktree that holds a session's work lives outside the system's temporary folder** (`%TEMP%`, `/tmp`): beside the repository (`../webforge-wt/<name>`) or under `.claude/worktrees/` (ignored by `.gitignore`). A tool's scratch tree that it makes and removes itself, as `pnpm try-scaffolds` does, is exempt. On 2026-12-18 a clean-up of Temp deleted every file in two worktrees of held work; only their commits survived.
- **Closing keywords close issues on merge.** GitHub reads `Closes`, `Fixes` or `Resolves` (and their other forms, past tenses included) followed by `#N` anywhere in a PR description, even inside quotation marks or code formatting.
  - Only the PR that finishes a plan item may contain one, and it must: `Closes #N`. Every other PR for the item uses `Refs #N` and describes later parts in other words ("part 3 will finish #N").
  - After opening or editing a PR, and again before it merges, check what it will close: `gh pr view <n> --json closingIssuesReferences`.
- **CI and merging** (public repository since 2026-10-23, so GitHub's standard runners are free; the mechanics are in the headers of `.github/workflows/ci.yml` and `merge-queue.yml`). A PR goes through these in order; `/ship-pr` has the steps for its author, `/merge-review` for the coordinating session:
  - **Keep a PR in draft until its local checks pass:** `pnpm check:quick`, the E2E specs it touches (see _Commands_), `pnpm visual:docker` when stories changed, and `pnpm try-scaffolds` when it changes a scaffold or a file one edits. Drafts don't run CI and can't merge.
  - **One heavy run at a time on a shared machine** (product owner, 2026-11-26; `check:quick` and `check` added 2026-11-30, `template-thumbnails` and `try-scaffolds` 2026-12-12): `pnpm check:quick`, `pnpm check`, `pnpm e2e`, `pnpm e2e:packaged`, `pnpm visual`, `pnpm visual:docker`, `pnpm e2e:perf`, `pnpm bench`, `pnpm template-thumbnails` and `pnpm try-scaffolds` each take the machine, and claim it themselves: one started while another runs waits its turn (#2131). `pnpm machine-busy` names each heavy run on the machine and exits 1 while one is going (#1759). A heavy command that isn't one of these scripts takes its turn through `pnpm machine-busy --claim -- <command…>`. Rather than wait, you can run CI on your branch (`gh workflow run ci.yml --ref <branch>`). Timings for a performance decision come from CI, never from a shared machine.
  - **Show what people will see** (product owner, 2026-11-26): a PR that changes what the editor or an exported site looks like or how it behaves shows it before and after, at 960 × 600 and in dark (and light where colours change). Its description lists the changed story screenshots; what no story shows gets a story, or screenshots put up with `pnpm pr-shots <PR number> <files…>` and pasted into the description as it prints them. They go to `refs/pr-screenshots/<PR number>`, never `main`; CI fails a PR that adds or changes a file under `docs/pr-screenshots/` (#2142). Sessions take them with `pnpm visual:docker` or a Playwright script run from the shell, and put them up with `pnpm pr-shots`. They never use the app's built-in browser, for screenshots or anything else (no `preview_start`, no `.claude/launch.json` entry): starting a server there waits for the product owner's approval, and the session stops until they answer (product owner, 2026-12-22).
  - **Then mark it ready (`gh pr ready <n>`), without auto-merge, so CI runs while the author's review does** (product owner, 2026-11-26; see _Rules for coding assistants_). Push that review's fixes in one batch, with any CI fix that has shown by then, as each push starts CI again.
  - **Every PR gets a merge review before it merges** (product owner, 2026-10-23): a high-effort code review (`/code-review high`), after the author's own. A PR that changes what people see (a file under `packages/editor-ui`, the renderer, `packages/i18n` or `docs/help/`, or a string main shows) also gets `/ui-review <n>`, and passes only with nothing broken and nothing left unshown that its author could have shown (product owner, 2026-11-29); until v1.0, a finding under a rule `docs/ui-rules.md` marks **After the beta (PH6-16)** is filed as an issue instead (PH6-16). While a coordinating session runs, every PR goes to it for that review, whichever session wrote it: streams, research and one-off sessions alike, docs-only PRs included (product owner, 2026-10-26). Whoever has it run (the coordinating session, when streams work in parallel, through a fresh reviewer: below) turns on auto-merge once it passes and "CI passed" is green on the head it reviewed: `gh pr merge <n> --auto --squash`.
    - **Send it as soon as the author's review's fixes are pushed,** with the PR number; don't wait for CI (product owner, 2026-12-03). If the review passes before CI does, message again when "CI passed" is green, to have auto-merge turned on. Nothing wakes a stream on a green run, so it checks its ready PRs' CI whenever it wakes and before it goes idle and, on finding one green, says so at once, or sends it if it hasn't been sent.
    - **A fresh reviewer reads it; the coordinating session acts on what it finds** (product owner, 2026-12-07): the coordinating session critiqued the plan, so its own reading isn't independent. The reviewer is a subagent that has seen nothing but the PR and this file. It reports its findings, a verdict of pass or send back, and the head it read; it pushes nothing, comments nowhere and runs no heavy command (if a finding needs one, it says so and the coordinating session decides). The coordinating session sends the findings to the author, has the fixes checked on the new head, and turns auto-merge on once the verdict is a pass on the head "CI passed" is green on.
      - **Who checks the fixes** (product owner, 2026-12-18): the first review runs on Opus. A small fix is checked by a fresh reviewer on Sonnet, given each finding and both heads: 100 or fewer added plus deleted lines in the author's own commits since the reviewed head (a `main` merge in the same push doesn't count), with nothing no finding asked for (no new behaviour, refactoring or file beyond what the findings need). Any other fix goes back to the first reviewer (a fresh one on Opus, given the findings, if it has ended).
      - A push that only merges `main`, settling conflicts and adding nothing that neither side had, the coordinating session checks itself; any other push after the review goes back to a reviewer.
      - A stream still deals with the coordinating session only; the fresh reviewer speaks to no one else.
      - Reviews of different PRs run at once, one reviewer each. The coordinating session's own PRs go the same way: it never reviews what it wrote.
    - **Don't turn auto-merge on yourself for a PR you wrote,** or an up-to-date PR can go green and merge before its review. Once it is on, GitHub squash-merges the PR, with its title and description as the commit message, once "CI passed" is green on a branch that is up to date with `main`, and deletes the branch; the Merge queue workflow brings waiting PRs up to date one at a time.
    - **A push after the PR is sent, a CI fix included, is a push after the merge review.** Push nothing then without telling the coordinating session first, an Auto-fix push included: it turns auto-merge off, has the new commits reviewed, and turns it back on.
    - **A PR that is up to date waits for the one in flight** (product owner, 2026-11-27, #1529). Before turning auto-merge on, check whether a code PR is in flight: auto-merge on, up to date with `main`, and its CI running or held for approval (`gh pr list --base main --json number,headRefOid,autoMergeRequest`; for its head, `gh api repos/{owner}/{repo}/compare/main...<head> --jq .behind_by` and `gh run list --workflow ci.yml --commit <head> --event pull_request`). While one is, an up-to-date PR (a docs PR usually is) isn't armed: it would merge in seconds, and the other's run would start again behind `main`. It is armed once that PR has merged, failed CI or hit a conflict.
    - **Nothing sits green unseen** (product owner, 2026-12-03): the `awaiting merge review` label and the pinned issue **Stuck pull requests** show any ready PR whose CI is green with auto-merge off (`awaiting-review.yml`). The coordinating session checks them whenever it wakes, and keeps a background watcher running that wakes it for one (`/coordinator-resume`).
  - **Watch your PR until it merges** (product owner, 2026-11-26): a merge doesn't wake an idle session. Once auto-merge is on, start a background check of whether the PR has merged, so the `Actual days` comment, the clean-up and the report to the coordinating session follow the merge. CI failures, conflicts and review comments reach the session through Auto-fix.
    - **The Merge queue nudges a stuck PR** (#2132): it re-arms an armed PR left CLEAN with "CI passed" green for 10 minutes, and holds for 15 minutes for an up-to-date armed PR whose CI has just failed, so its stream can re-run or fix it, before it moves on.
  - **The PR's stream fixes whatever stops it:** a merge conflict with `main` (merge `main`, keep both sides) or a CI failure (`/ci-failure`), pushed in one batch; the PR then rejoins the queue.
  - Every ready PR runs on Linux, and on Windows (E2E and the packaged app; its unit tests run nightly) while the repository variable `FULL_CI_ENABLED` is `true`; the `changes` job skips what a PR can't affect, and docs-only PRs run nothing but "CI passed".
    - **macOS runs on a PR only where a change can behave differently there** (product owner, 2026-12-08; #2215): its E2E and packaged app when the PR touches main, preload, the renderer's start-up, packaging, Electron or a native module, `ci.yml`, the E2E helpers that launch the app or the packaged app's tests, and its exported-site part also when the exported site can change. `ci.yml`'s `macos_paths` lists them.
    - **`main` is checked nightly, on every system with every macOS leg;** each job that fails then gets a comment on its open `found-by/ci` issue, or opens one. `gh workflow run ci.yml --ref <branch>` runs everything at once.
- **Never push to `main` directly:** branch protection requires a PR.
- Record new architectural decisions as ADRs in `docs/adr/`.

## Working the plan

- Up to three streams (A: shell and panels, B: data and site, C: history and canvas); an issue's `Planned:` line names its stream and is where its place in the queue is decided. `spec/04` keeps a dated copy of the queues, which each Monday look back brings up to date from those lines (product owner, 2026-12-21). A stream's next item is its next issue whose dependencies are met (a dependency counts as met when the PR it needs is merged to `main`), one item in progress per stream. A stream's next item may start early, in a session of its own, to plan and have its plan critiqued while the current item is under way: it writes no code until the current item's PR has merged, then reads its plan again against what merged (product owner, 2026-12-22). The coordinating session starts it in a turn the product owner's message begins, since only then may it start a session.
- **Each item gets a session of its own** (product owner, 2026-12-18): the coordinating session starts it fresh, with a short brief (the issue, `/item-plan`, `/ship-pr`, and anything in flight on the same files), never in a long-lived stream session, whose history every call re-reads. A bug or chore taken from a stream's queue gets one too. Items the product owner agrees to batch (their `Planned:` lines say so) share one session, one plan comment and one PR that closes each of them, and each still gets its own `Actual days` (product owner, 2026-12-21). The session keeps the item through all its PRs. Once the PR that finishes it has merged, the session posts `Actual days`, cleans up its branch and worktree, tells the coordinating session, and stops; the coordinating session then archives it without asking, never deletes one (product owner, 2026-12-19), and starts the next item's session, or tells the one already planning it to build.
- Each plan item is a GitHub issue with `Phase`, `Estimate`, `Planned`, `Refs` and `Depends on` lines, scope and acceptance criteria; from Phase 2, items over 5 days are split into sub-issues (`2.9a`). Out-of-plan work gets an issue in the current milestone with `type/chore` or `type/bug`.
- **No estimate under half a day** (product owner, 2026-11-30): an item or bug is estimated at half a day or more, a smaller one rounded up; an open item's smaller estimate is raised when its plan is posted. An investigation's time box (below) is a box, not an estimate, and stays.
- **Plan, and have the plan critiqued, before writing code** (product owner, 2026-11-26; for every item since 2026-11-30): plan items, bugs, feedback and chores alike; a small item's plan is short. `/item-plan <issue>` has the steps. The `Implementation plan` comment on the issue gives the approach and the files it changes; **what else uses what it changes** (every caller, component, dialog or template that uses a shared piece it touches) and how each will be checked; **what it reuses and what it adds**, with any open issue that touches the same files or needs the same new piece, and anything it builds that another open issue could use, named on that issue; the window sizes, appearances, systems and states it will check, and what the help pages and screenshots need; for an item that changes a dialog, panel, menu, toolbar, title bar control or anything people read, **which rules of `docs/ui-rules.md` apply** and how each will be shown (product owner, 2026-11-29); and its risks and open questions. Then ask the coordinating session (or, without one, a reviewer that hasn't seen your reasoning) to critique it, and start once its points are answered. A PR that touches a shared piece checks everything that plan listed, and says so.
- **Read an older plan again when picking the item up** (product owner, 2026-11-28), against what has merged since it was posted. Post what changed as a comment, and ask for the critique again if the approach did.
- **A shared piece is built once, first** (product owner, 2026-11-28). When two open issues need the same new piece, it gets a small foundation issue that both depend on, its days taken out of theirs (changed in the places _Changing a plan item_ lists, when they're plan items). Never "whichever lands first builds it". A batch of new issues is checked against the milestone's open issues before it's filed.
- **A bug says whether its cause is known** (product owner, 2026-11-26). Its issue has a `Cause:` line, `known` (with where) or `unknown`. An unknown cause gets a time-boxed investigation first (a quarter of a day, or half for one that only fails in CI), which ends in the cause and a real estimate on the issue, or in what was ruled out.
- **Say how a bug was found and what caused it** (product owner, 2026-11-26): its issue gets one `found-by/*` label (`owner`, `review`, `ci`, `trial`, `stream`) and, when a PR introduced it, an `Introduced by #N` line.
- **A weekly look back** (product owner, 2026-11-26): each Monday the coordinating session reports to the product owner on the week before, from GitHub (`docs/weekly-look-back.md` lists what it covers; `/weekly-look-back` gathers it). It proposes one or two changes from the report; those the product owner adopts go into this file, and a mistake found a second time goes into `docs/anti-patterns.md`.
- When the PR that finishes an item merges, comment `Actual days: <n>` on the issue (ideal days, decimals allowed). The pace that re-plans the phases is measured from these comments.
- **Changing a plan item changes four places at once:** its GitHub issue (title, Estimate, Planned, Depends on), its table row, its entry under _Scope and acceptance criteria_ and its Gantt line, plus a scope-change line in `spec/04` §3 when days change. A move in a queue changes only the `Planned:` lines of the items it moves and of those that named them; `spec/04`'s queues catch up at the next weekly look back (product owner, 2026-12-21). Check the issue is still open before recording new scope on it; scope for a closed item goes to an open one.
- **Product decisions** get an ID in the Decisions table of the research note that proposed them (UI6, SP-n, LF-n, BS9-n), or in the plan's phase section for planning decisions (PH2-n), plus a line in `spec/02` §7 and the plan changes above. Competitor research copies patterns, layout, colours and density, never another product's code, CSS, icons, images or wording.

## Rules for coding assistants

- **No AI attribution.** Commit messages and PR descriptions never contain `Co-Authored-By: Claude …`, "Generated with Claude Code" or similar lines. This overrides any tool default.
- **Autofix wherever possible.** Fix problems instead of reporting them:
  - run `pnpm format` (Biome `--write`) rather than listing lint or format errors
  - apply code-review findings directly (`/code-review --fix`)
  - turn on the PR's CI Auto-fix when marking it ready (`gh pr ready`), not while it is a draft, so CI failures, merge conflicts and review comments get fixed and pushed (after the merge review, tell the coordinating session before a push: see _CI and merging_). A draft runs no CI, so its "CI passed" fails by design and would wake the session for nothing (product owner, 2026-12-19)
  - ask first only when a fix needs a product or design decision
- **The author's review.** Every PR gets two reviews: its author's, then the merge review (see _CI and merging_). Once the PR is ready and its CI is running, review its full diff at the merge review's level (product owner, 2026-12-03): `/code-review high`, plus `/ui-review <n>` for a PR that changes what people see, then `/simplify` for anything it writes that the codebase already has. Apply the fixes, run `pnpm format`, push, and summarise in the PR description what the review found and fixed.
  - **CI checks the fixes** (product owner, 2026-12-07). Re-run `pnpm check:quick`, and the E2E specs the fixes touch, locally first only when `pnpm machine-busy` says the machine is free; when it's busy, push without waiting. The same goes for the merge review's fixes and for a fix to a CI failure.
  - **A PR that changes what people see** has a _UI rules_ section in its description: the rules of `docs/ui-rules.md` that apply, and for each how it is shown (the test, the screenshot, or what was tried by hand); a rule broken on purpose names the decision that allows it (product owner, 2026-11-29).
  - **A docs-only PR** is reviewed for consistency: totals, dependencies and cross-references between the plan, the spec, the research notes and the issues.
- **Clean up after every merge.** Once a PR is merged, without asking:
  - delete its branch locally and on GitHub, after checking the branch tip is the PR's merged head commit (a squash merge leaves the branch outside `main`'s history, so ancestry alone can't confirm it);
  - remove any worktree that is no longer in use (its branch is merged and no running session works in it), after checking it has no uncommitted changes, then `git worktree prune`;
  - switch the checkout back to an up-to-date `main`.

  Never delete `main`, a branch with an open PR, a branch another open PR targets as its base, or a worktree with uncommitted work or an active session.
