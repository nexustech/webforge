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
- **Every dialog and panel fits the window** (product owner, 2026-11-26): at 960 × 600 and 1366 × 768, in dark and light and at 125% interface text, it sits inside the window and below the title bar, doesn't scroll sideways, doesn't scroll itself when something inside it scrolls, and keeps its top edge still as its content changes. The title bar's controls stay clear of the window controls, with every optional one showing. `e2e/app/dialog-fit.spec.ts` checks them (#1433): a new dialog, panel or title bar control is added to its `CASES` (`docs/extending.md`), and a known fault goes in its `KNOWN_FAULTS` with its issue until it's fixed.

## Commands (pnpm 12, run from the repo root)

What each one builds, checks and writes, and how CI runs it, is in `docs/commands.md`.

- `pnpm dev`: start the desktop app with hot reload. `pnpm build`: build all workspaces. `pnpm format`: apply Biome fixes.
- `pnpm check:quick`: the static checks and the unit tests the branch's changes can reach, without coverage. Run it before opening a PR, and after a fix while the PR is a draft; it's a heavy run (see _CI and merging_). Once the PR is ready, CI checks a review's or CI's fixes (see _The author's review_). `pnpm check` runs every test with coverage, as CI does (a heavy run too, about 25 minutes here): run it to chase a unit-test or coverage failure CI found (#1472).
- `pnpm e2e`: builds the desktop app and runs the Playwright tests of the Electron app and of the exported fixture site. CI runs all of it on three systems for every ready PR, so on this machine run only the specs a change touches (`pnpm e2e app/<name>.spec.ts`, with no `--`), when touching main, preload, the renderer bootstrap, security settings, site components or the pipeline; all of it only to chase a failure CI found.
- `pnpm e2e:packaged`: packages the app and runs `e2e/packaged/` against it. Run it when touching packaging, Fuses or native modules.
- `pnpm visual`: axe and keyboard checks on the editor UI's and the site components' stories and on every page of every template. Run it when touching `packages/editor-ui`, `packages/site-components` or `packages/templates`.
- `pnpm visual:docker`: the same with screenshots, in CI's pinned Playwright container on this machine (Docker Desktop must be running); `--update` also rewrites changed ones. Run it before marking a PR ready whenever stories were added or changed, and commit the screenshots with the PR.
- `pnpm template-thumbnails`: rewrites each template's `thumbnail.png`. Run it after adding a template or changing one, or anything its home page is drawn with, and commit the result.
- `pnpm bench`: the benchmarks of the history, autosave's commit, the export, the preview's builds and Site Check. Run it when touching those packages' hot paths.
- `pnpm e2e:perf`: the app's timings against architecture §10's budgets. Run it before and after performance work and when upgrading Puck.
- `pnpm scaffold area|panel|commands|field-kind|ipc-domain <Name>` and `pnpm new-component <Name> --place section|element|child --help-page <page> [--category <group>]`: write a new part of the editor, or a site component, with its strings, story and test, and register it (`docs/extending.md`, `docs/components.md`).
- Generated files: run the command after the change it names and commit the result.
  - `pnpm behaviours`: after adding or renaming a behaviour file.
  - `pnpm font-catalogue`: after editing the bundled family list in `tools/src/build-font-catalogue.ts`.
  - `pnpm catalogue-data`: after changing a component's fields or defaults.
  - `pnpm main-strings`: after adding or changing a string main shows.
  - `pnpm app-icons`: after changing one of the logo's masters in `apps/desktop/branding`.
- `/plan-next [phase or item IDs]` (Claude Code command in `.claude/commands/`): plan the next block of work from `spec/04-implementation-plan.md` and the live GitHub milestones and issues. It presents a plan for approval before changing anything.
- `/ui-review <PR number>` (in the same folder): review a PR against `docs/ui-rules.md`, as the UI part of the author's review and of the merge review. It marks each rule that applies as held, broken or not shown, and lists what only the running app can show.
- Workspace packages are consumed from source (`exports` → `src/index.ts`). Import them as `@webforge/<name>`, never by path. Relative imports use `.js` extensions (`./foo.js` for `foo.ts`).

## Workflow

- **No secrets in a push:** lefthook's `pre-push` hook runs Gitleaks over the commits being pushed (`tools/src/gitleaks.ts`; the first push downloads the pinned release and checks its SHA-256). A made-up value a test needs goes in `.gitleaks.toml` with a reason; a real secret comes out of every commit that holds it. `pnpm secrets-check` scans the whole history.
- Conventional Commits (`feat(history): …`), enforced by commitlint in a lefthook `commit-msg` hook. The subject's first character is lower-case: `docs(research): screenshot pass of Bootstrap Studio` passes, `docs(research): Bootstrap Studio screenshot pass` fails.
- Short-lived branches, PRs into `main`, squash merge.
- **Closing keywords close issues on merge.** GitHub reads `Closes`, `Fixes` or `Resolves` (and their other forms) followed by `#N` anywhere in a PR description, even inside quotation marks, and closes that issue on merge. Don't count on code formatting to hide one.
  - Only the PR that finishes a plan item may contain one, and it must: `Closes #N`; the `Actual days` comment follows the merge (see _Working the plan_).
  - Every other PR for the item, such as part 1 of 3 or prep work, uses `Refs #N` and describes later parts in other words ("part 3 will finish #N").
  - Past tenses count too ("closed #N" in a sentence about history closes #N again). After opening or editing a PR, check what it will close: `gh pr view <n> --json closingIssuesReferences`. GitHub can take a minute to update that, so check again before it merges.
- **CI and merging** (public repository since 2026-10-23, so GitHub's standard runners are free; the mechanics are in the headers of `.github/workflows/ci.yml` and `merge-queue.yml`). A PR goes through these in order:
  - **Keep a PR in draft until its local checks pass:** `pnpm check:quick`, the E2E specs it touches (see _Commands_) and, when stories changed, `pnpm visual:docker`. Drafts don't run CI and can't merge.
  - **One heavy run at a time on a shared machine** (product owner, 2026-11-26; `check:quick` and `check` added 2026-11-30): `pnpm check:quick`, `pnpm check`, `pnpm e2e`, `pnpm e2e:packaged`, `pnpm visual`, `pnpm visual:docker`, `pnpm e2e:perf` and `pnpm bench` each take the machine, and claim it themselves: one started while another runs waits its turn, saying whom for, and starts once the machine is free (#2131). They also wait while machine-busy's scan finds a heavy run not started through them (a hand-run `npx playwright test`, a `visual:docker` container, a run left by a killed script). Run `pnpm machine-busy` to see who's running: it names each heavy run on the machine and its worktree, `visual:docker`'s container included, and exits 1 while one is going (#1759). A heavy command that isn't one of these scripts takes its turn through `pnpm machine-busy --claim -- <command…>`. Rather than wait, you can run CI on your branch (`gh workflow run ci.yml --ref <branch>`). Timings for a performance decision come from CI, never from a shared machine.
  - **Show what people will see** (product owner, 2026-11-26): a PR that changes what the editor or an exported site looks like or how it behaves shows it before and after, at 960 × 600 and in dark (and light where colours change), so the product owner can catch a problem before it merges. Its description lists the changed story screenshots, which GitHub shows side by side in the PR's files; what no story shows gets a story, or screenshots committed under `docs/pr-screenshots/<PR number>/` (open the draft PR first, to have its number).
  - **Then mark it ready (`gh pr ready <n>`), without auto-merge, so CI runs while the author's review does** (product owner, 2026-11-26; see _Rules for coding assistants_). A ready PR without auto-merge can't merge, and the Merge queue leaves it alone. Push the author's review's fixes in one batch, with any CI fix that has shown by then, as each push starts CI again.
  - **Ask for the merge review once the author's review's fixes are pushed, while CI runs; auto-merge goes on once CI is green on the reviewed head** (product owner, 2026-12-03). Every PR gets a merge review before it merges: a high-effort code review (`/code-review high`), after the author's own (product owner, 2026-10-23). A PR that changes what people see (a file under `packages/editor-ui`, the renderer, `packages/i18n` or `docs/help/`, or a string main shows) also gets `/ui-review <n>`, and passes only with nothing broken and nothing left unshown that its author could have shown (product owner, 2026-11-29). Whoever has it run (the coordinating session, when streams work in parallel, through a fresh reviewer: below) turns on auto-merge once it passes and "CI passed" is green on the head it reviewed: `gh pr merge <n> --auto --squash`. While a coordinating session runs, every PR goes to it for that review, whichever session wrote it: streams, research and one-off sessions alike, docs-only PRs included (product owner, 2026-10-26).
    - **A fresh reviewer reads it; the coordinating session acts on what it finds** (product owner, 2026-12-07). The coordinating session gives each merge review to a reviewer that has seen nothing but the PR and this file: a subagent, started with the PR's number, the level (`/code-review high`, with `/ui-review <n>` where it applies; both are skills, so the brief says to run them, or carries their text where the reviewer can't run a skill), and what the coordinating session knows that the PR doesn't say (a test already known to be flaky, a PR in flight that touches the same files, a ruling the change depends on). It doesn't pass on the plan it critiqued or the author's reasoning.
      - **The reviewer reports and changes nothing:** its findings, a verdict of pass or send back, and the head it read. It pushes nothing, comments nowhere, and runs no heavy command; if a finding needs one, it says so and the coordinating session decides.
      - **The coordinating session** sends the findings to the PR's author, has the same reviewer check the fixes on the new head (or, if a restart or a compaction has ended it, a fresh one given the findings and the head they were made on), and turns auto-merge on once the verdict is a pass on the head "CI passed" is green on. It still places the work, critiques the plans, checks for a PR in flight and watches the merges.
      - **A push that only merges `main` needs no fresh reviewer.** Where the push's combined diff settles conflicts and adds nothing that neither side had, the coordinating session checks it itself; any other push after the review goes back to a reviewer.
      - **A stream still deals with the coordinating session only.** Where the rules below say a stream tells or hears from "the reviewer", that is the coordinating session; the fresh reviewer speaks to no one else.
      - **Reviews of different PRs run at once,** one reviewer each, so a PR doesn't wait behind another's review.
      - **Its own PRs go the same way.** The coordinating session never reviews what it wrote, and no session turns auto-merge on for its own PR on its own reading.
      - **Why:** the coordinating session critiques a plan and then reviews the code written to it, so its review isn't independent; and one session reviewing in turn is a queue. Of the 78 PRs merged on 3–7 Dec, 71% were marked ready while another was still waiting for auto-merge, and a third of them held 70% of the waiting.
    - **Send it as soon as the author's review is done and its fixes are pushed,** with the PR number; don't wait for CI. The review then runs beside CI, so the fixes it asks for are pushed while CI is still running, instead of after a green run (on 29 Nov–3 Dec, PRs whose review sent them back waited a median of 115 minutes, and made up 72% of the time spent waiting for review).
    - **If the review passes before CI does,** the reviewer says so, and the stream messages it again when "CI passed" is green, to have auto-merge turned on. A stream can't watch its own CI (Auto-fix wakes it on failures only), so it checks its ready PRs' CI whenever it wakes and before it goes idle, and tells the reviewer of a green one at once (or sends it, if it hasn't been sent).
    - **A push after the PR is sent, a CI fix included,** is a push after the merge review: tell the reviewer, who reviews the new commits (see _Watch your PR until it merges_).
    - **Nothing sits green unseen:** the `awaiting merge review` label and the pinned issue **Stuck pull requests** show any ready PR whose CI is green with auto-merge off (`awaiting-review.yml` flags each as its CI passes). The coordinating session checks them whenever it wakes, and keeps a background watcher running that wakes it when a PR has carried the label for 20 minutes, and every 2 hours for one it is holding for a PR in flight (product owner, 2026-12-03: on 30 Nov, from 03:22 to 09:12 UTC, six PRs went green with nothing to wake it).
  - **Don't turn auto-merge on yourself for a PR you wrote,** or an up-to-date PR can go green and merge before its review. Once the reviewer turns it on, GitHub squash-merges the PR, with the PR's title and description as the commit message, once "CI passed" is green on a branch that is up to date with `main`, and deletes the branch; the Merge queue workflow brings waiting PRs up to date one at a time.
  - **A PR that is up to date waits for the one in flight** (product owner, 2026-11-27, #1529). Before turning auto-merge on, check whether a code PR is in flight: auto-merge on, up to date with `main`, and its CI running or held for approval (`gh pr list --base main --json number,headRefOid,autoMergeRequest`; for its head, `gh api repos/{owner}/{repo}/compare/main...<head> --jq .behind_by` and `gh run list --workflow ci.yml --commit <head> --event pull_request`). If one is, and this PR is up to date with `main` too (a docs PR usually is), hold its auto-merge: turned on now, it would merge in seconds, and the other's run would start again behind `main`. The reviewer turns it on once that PR has merged, or has failed CI or hit a conflict. After an hour, the pinned issue **Stuck pull requests** lists a PR waiting like this.
  - **Watch your PR until it merges** (product owner, 2026-11-26): a merge doesn't wake an idle session. Once auto-merge is on, start a background check of whether the PR has merged (`gh pr view <n> --json state`, every few minutes, for up to three hours), so the `Actual days` comment, the clean-up and the next item follow the merge. It checks for the merge only: CI failures, conflicts and review comments reach the session through Auto-fix. Push nothing after the merge review without telling its reviewer first, an Auto-fix push included: they turn auto-merge off, review the new commits, and turn it back on.
  - **The PR's stream fixes whatever stops it:** a merge conflict with `main` or a CI failure. Auto-fix is turned on when the PR opens (see _Rules for coding assistants_), so resolve the conflict (merge `main`, keep both sides) or fix the failure and push, in one batch; the PR then rejoins the queue.
  - Every ready PR runs on Linux, and on Windows and macOS (E2E and the packaged app; their unit tests run nightly) while the repository variable `FULL_CI_ENABLED` is `true`; the `changes` job skips what a PR can't affect, and docs-only PRs run nothing but "CI passed". `main` is checked nightly; `gh workflow run ci.yml --ref <branch>` runs everything at once.
- **Never push to `main` directly:** branch protection requires a PR.
- Record new architectural decisions as ADRs in `docs/adr/`.

## Working the plan

- Up to three stream sessions (A: shell and panels, B: data and site, C: history and canvas); `spec/04` lists each stream's queue, and an issue's `Planned:` line names its stream. Pick the next issue in your stream whose dependencies are met (a dependency counts as met when the PR it needs is merged to `main`), one item in progress per stream. When picking one up, read its `Implementation plan` again against what has merged since it was posted: a piece it meant to build may be there now, and a file it names may have changed. Post what changed as a comment, and ask for the critique again if the approach did (product owner, 2026-11-28).
- Each plan item is a GitHub issue with `Phase`, `Estimate`, `Planned`, `Refs` and `Depends on` lines, scope and acceptance criteria; from Phase 2, items over 5 days are split into sub-issues (`2.9a`). Out-of-plan work gets an issue in the current milestone with `type/chore` or `type/bug`.
- **No estimate under half a day** (product owner, 2026-11-30): an item or bug is estimated at half a day or more, a smaller one rounded up; an open item's smaller estimate is raised when its plan is posted. The look back of 30 Nov found items estimated under half a day took 1.56 times their estimate. An investigation's time box (a quarter of a day, in _A bug says whether its cause is known_) is a box, not an estimate, and stays.
- **Plan, and have the plan critiqued, before writing code** (product owner, 2026-11-26; for every item since 2026-11-30): plan items, bugs, feedback and chores alike; a small item's plan is short. Post an `Implementation plan` comment on the issue:
  - the approach, and the files and packages it changes;
  - **what else uses what it changes:** every caller, component, dialog or template that uses a shared piece it touches (a dialog primitive, a token, the title bar, a section every template has), and how each will be checked;
  - **what it reuses and what it adds:** the shared pieces it takes (searched for first, in `docs/extending.md` and in the code), any open issue that touches the same files or needs the same new piece, and anything it builds that another open issue could use, named on that issue;
  - the window sizes, appearances, systems and states it will check, and what the help pages and screenshots need;
  - **which UI rules apply** (product owner, 2026-11-29), for an item that changes a dialog, panel, menu, toolbar, title bar control or anything people read: the rules of `docs/ui-rules.md` it must meet, and how each will be shown (a test, a screenshot, by hand);
  - its risks and open questions.
    Then ask the coordinating session (or, without one, a reviewer that hasn't seen your reasoning) to critique it, and start once its points are answered. A PR that touches a shared piece checks everything that plan listed, and says so.
- **A shared piece is built once, first** (product owner, 2026-11-28). When two open issues need the same new piece, it gets a small foundation issue that both depend on, its days taken out of theirs (changed in the places _Changing a plan item_ lists, when they're plan items). Never "whichever lands first builds it". A batch of new issues is checked against the milestone's open issues before it's filed.
- **A bug says whether its cause is known** (product owner, 2026-11-26). Its issue has a `Cause:` line, `known` (with where) or `unknown`. An unknown cause gets a time-boxed investigation first (a quarter of a day, or half for one that only fails in CI), which ends in the cause and a real estimate on the issue, or in what was ruled out.
- **Say how a bug was found and what caused it** (product owner, 2026-11-26): its issue gets one `found-by/*` label (`owner`, `review`, `ci`, `trial`, `stream`) and, when a PR introduced it, an `Introduced by #N` line.
- **A weekly look back** (product owner, 2026-11-26): each Monday the coordinating session reports to the product owner on the week before, from GitHub (`docs/weekly-look-back.md` lists what it covers). It proposes one or two changes from the report; those the product owner adopts go into this file, and a mistake found a second time goes into `docs/anti-patterns.md`.
- When the PR that finishes an item merges, comment `Actual days: <n>` on the issue (ideal days, decimals allowed). The pace that re-plans the phases is measured from these comments.
- **Changing a plan item changes five places:** its table row, its entry under _Scope and acceptance criteria_, its Gantt line, its stream queue and its GitHub issue (title, Estimate, Planned, Depends on), plus a scope-change line in `spec/04` §3 when days change. Check the issue is still open before recording new scope on it; scope for a closed item goes to an open one.
- **Product decisions** get an ID in the Decisions table of the research note that proposed them (UI6, SP-n, LF-n, BS9-n), or in the plan's phase section for planning decisions (PH2-n), plus a line in `spec/02` §7 and the plan changes above. Competitor research copies patterns, layout, colours and density, never another product's code, CSS, icons, images or wording.

## Rules for coding assistants

- **No AI attribution.** Commit messages and PR descriptions never contain `Co-Authored-By: Claude …`, "Generated with Claude Code" or similar lines. This overrides any tool default.
- **Autofix wherever possible.** Fix problems instead of reporting them:
  - run `pnpm format` (Biome `--write`) rather than listing lint or format errors
  - apply code-review findings directly (`/code-review --fix`)
  - turn on the PR's CI Auto-fix when opening a PR, so CI failures, merge conflicts and review comments get fixed and pushed (after the merge review, tell its reviewer before a push: see _CI and merging_)
  - ask first only when a fix needs a product or design decision
- **The author's review.** Every PR gets two reviews: its author's, then the merge review (see _CI and merging_). Once the PR is ready and its CI is running, review its full diff at the merge review's level (product owner, 2026-12-03, so the merge review sends less back): `/code-review high`, plus `/ui-review <n>` for a PR that changes what people see, then `/simplify` for anything it writes that the codebase already has. Apply the fixes, run `pnpm format`, push, and summarise in the PR description what the review found and fixed. The PR is ready, so CI checks the fixes. Re-run `pnpm check:quick`, and the E2E specs the fixes touch, locally first only when `pnpm machine-busy` says the machine is free. When it's busy, push without waiting. The same goes for the merge review's fixes and for a fix to a CI failure (product owner, 2026-12-07: each PR ran `check:quick` two or three times locally, and in the week of 30 Nov–6 Dec the machine was at 90% CPU or more for 27% of the time). A PR that changes what people see also checks itself against `docs/ui-rules.md` (the `/ui-review` run above), and its description has a _UI rules_ section: the rules that apply, and for each how it is shown (the test, the screenshot, or what was tried by hand); a rule broken on purpose names the decision that allows it (product owner, 2026-11-29). For a docs-only PR the review is for consistency: totals, dependencies and cross-references between the plan, the spec, the research notes and the issues.
- **Clean up after every merge.** Once a PR is merged, without asking:
  - delete its branch locally and on GitHub, after checking the branch tip is the PR's merged head commit (a squash merge leaves the branch outside `main`'s history, so ancestry alone can't confirm it);
  - remove any worktree that is no longer in use (its branch is merged and no running session works in it), after checking it has no uncommitted changes, then `git worktree prune`;
  - switch the checkout back to an up-to-date `main`.

  Never delete `main`, a branch with an open PR, a branch another open PR targets as its base, or a worktree with uncommitted work or an active session.
