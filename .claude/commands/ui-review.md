---

description: Review a pull request against the editor's UI rules in docs/ui-rules.md
argument-hint: "<PR number>"
---

Review pull request $ARGUMENTS against the rules the editor's interface is held to. This is the UI part of a merge review: it runs beside `/code-review high`, never in place of it. It reports; it changes nothing and posts nothing unless asked.

## 1. Load context (read, don't skim)

- `docs/ui-rules.md`, all of it: each rule, where it came from and what holds it
- `docs/anti-patterns.md`, the section _What people see_
- `research/product/01-terminology.md`: the glossary and decisions T5 to T10
- `docs/extending.md`, the parts on panels, a row's actions, a dialog's buttons and `CASES`

## 2. Read the pull request

- `gh pr view $ARGUMENTS --json title,body,files,headRefOid` and `gh pr diff $ARGUMENTS`
- The screenshots it shows: the story screenshots it changed, and the images its description links (put up with `pnpm pr-shots`, under `refs/pr-screenshots/$ARGUMENTS`; a PR made before 8 Dec 2026 committed them under `docs/pr-screenshots/$ARGUMENTS/`). Open them; don't judge a screen from its code alone when a picture of it is there.
- Its description's _UI rules_ section, which says which rules its author checked and how.

If it changes nothing people see (no file under `packages/editor-ui`, `apps/desktop/src/renderer`, `packages/i18n` or `docs/help`, no string main shows, and nothing in `packages/engine` that changes what the editor draws on the canvas), say so in one line and stop.

## 3. Decide which rules apply

From what the diff touches: a dialog, a panel, a menu, a toolbar, a title bar control, a form, a list, a notice, a string. List the rules of `docs/ui-rules.md` that apply, by section and the rule's first words. A rule about something the diff doesn't touch is left out, not marked as passed.

## 4. Check each rule that applies

Mark each one:

- **Held:** say by what. A test the diff adds or that already covers the changed piece (name the file), a shared component it uses, or a screenshot that shows it.
- **Broken:** the file and line, or the screenshot, and what a person would see.
- **Not shown:** the rule applies and nothing in the diff, the tests or the screenshots shows it either way. Say what would show it: a screenshot at 960 × 600, a story's state, a line in the description.
- **Deferred (PH6-16):** until v1.0, a finding under a rule or part of a rule that `docs/ui-rules.md` marks **After the beta (PH6-16)**: one only a screen-reader or keyboard-only user would notice. Say what it is and where, and write it as an issue to file (title, what a person would hit, milestone _Phase 5b: Beta and v1.0_, label `accessibility`, planned after the beta has started and before v1.0). It doesn't fail the UI part, and it isn't asked of the author. A rule marked **Keeps blocking**, and any check that fails, is judged as before.

Look for these in every diff, since reviews have found each more than once:

- a disabled control with no reason;
- text that is cut where the window can't be made larger;
- a control hidden until the pointer is on it (`opacity-0` with `group-hover`);
- an ID, a key or a code on screen when a lookup misses;
- a hand-built button, empty state, footer or dialog where `@webforge/editor-ui` has one;
- a new dialog, panel, menu or title bar control that isn't in `CASES` in `e2e/app/dialog-fit/cases.ts`, or a panel without a story;
- a new word for something the glossary already names;
- a price, a discount, a trial length or a refund term in a string or a help page.

What a diff and a picture can't show is said, not guessed: timing, where the focus goes, what happens after a resize, what a screen reader says. List those under **Needs the running app**, with the steps to try; until v1.0, what a screen reader says is listed as deferred (PH6-16), not as a step the PR waits on.

## 5. Report

One table of the rules that apply, with **Held**, **Broken**, **Not shown** or **Deferred** and the evidence, the broken ones first. Then **Needs the running app**. Then **Deferred, file a later-phase issue**: each deferred finding as the issue to file. Then one line: whether the UI part of the merge review passes (nothing broken, and nothing not shown that the author could have shown; a deferred finding doesn't count against it).

A rule the pull request breaks on purpose passes only if its description names the product decision that allows it. A fault that no rule covers, found for the second time, is proposed as a new row for `docs/ui-rules.md` or an entry for `docs/anti-patterns.md`.
