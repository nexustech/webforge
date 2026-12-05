# Open Issues: Groups and Phases

**Date:** 5 Dec 2026 · **From:** the 156 issues open on GitHub at `main` `1f7bc3ba7` · **Status:** decided by the product owner on 5 Dec 2026 ([Decisions](#decisions)). Not yet put in place: the milestones, the issues and `spec/04` are unchanged, and the coordinating session makes those changes.

The 156 open issues hold about 251 estimated days. Today 59 are in the Phase 5 milestone, 93 in v1.1 and 4 in none. v1.1 has grown to 157 days, which is too much for one release: it now mixes selling the licence, 42 code clean-ups, 34 small section options and a few large features.

This note groups the issues by kind, then sets out five phases in place of the two milestones.

## The issues by kind

| Kind                               | Issues  | Days       | What it is                                                                              |
| ---------------------------------- | ------- | ---------- | --------------------------------------------------------------------------------------- |
| Release work                       | 7       | 37         | Code signing, signed builds and the beta. 20 of the days are the four-week beta itself. |
| The product owner's own work       | 3       | 7          | Webforge's website and the import trial.                                                |
| Bugs people can see                | 20      | 13         | 16 in Phase 5 (9.25 days), 4 at v1.1 (3.75).                                            |
| Flaky tests and CI                 | 11      | 4.85       | Tests that failed once, and CI's own faults.                                            |
| Features, small and already queued | 13      | 10.5       | Version History, section options, two help pages.                                       |
| Features, large                    | 10      | 51.5       | Licensing, dark mode, language versions, code editing, stock photos, gradient text.     |
| Nice-to-haves                      | 39      | 35.75      | Section, theme and template options, and the 5 shared pieces they need.                 |
| Chores                             | 49      | 69.25      | 42 from the code structure review (63.5 days), 3 shared interface pieces, 4 small ones. |
| Held, not planned                  | 3       | 22         | The editor in other languages, right-to-left, events and portfolio.                     |
| Not work                           | 1       | –          | The pinned tracker, #1540.                                                              |
| **Total**                          | **156** | **250.85** |                                                                                         |

Three things stand out:

- **Bugs are a small part of it.** 20 bugs people can see, 13 days. None is marked must-fix.
- **Chores are the largest group,** at 69 days, and almost all of them came from one review.
- **Most of the count is small work.** 96 of the 156 issues are a day or less. The days are in a few places: the beta (20), language versions (18), dark mode (9) and licensing (9).

Two issues have no estimate (#833, which waits on the React Compiler, and #839). #15 is the parent of #850, so 2 of its days are counted twice.

## The phases

| Phase                                   | Goal                                     | Release                | Issues | Days  | Starts when                                                |
| --------------------------------------- | ---------------------------------------- | ---------------------- | ------ | ----- | ---------------------------------------------------------- |
| **5. Beta and v1.0** (as now, narrowed) | A signed beta, then v1.0                 | v1.0                   | 53     | 65.85 | Under way; its end waits on code signing.                  |
| **6. Foundations** (new)                | Later work is cheaper and safer to build | none of its own        | 54     | 75.25 | Now, beside Phase 5; nothing large merges during the beta. |
| **7. Selling**                          | A licence can be bought and activated    | v1.1                   | 3      | 13.5  | After v1.0; waits on Paddle's approval.                    |
| **8. Sections, themes and templates**   | More to build a site with                | v1.2                   | 34     | 31.75 | After Phase 6's section pieces.                            |
| **9. Larger features**                  | Dark mode, languages, code editing       | v1.3 onwards, one each | 8      | 42.5  | After Phase 8, one at a time.                              |
| Held                                    |                                          |                        | 3      | 22    | When there is demand.                                      |

### Phase 5: Beta and v1.0

Keep it to what a beta tester would notice, and the release itself:

- the release chain (7 issues, 37 days);
- the 16 bugs people can see (9.25);
- the 11 flaky tests and CI faults (4.85);
- the 13 small features and help pages already in the streams' queues (10.5);
- 4 small chores (1.75), and the product owner's website step 1 and import trial (2.5).

That is 45.85 days of work plus the four-week beta. **What changes (decision 4):** the six batches of small leftovers from the code structure review (#1972 to #1977, 6 days) move out to Phase 6. They change nothing a tester sees, and three of them build pieces Phase 6 uses. The four possible bugs from that review (#1968 to #1971) stay.

### Phase 6: Foundations

Everything that changes no behaviour but makes later work cheaper:

- the code structure review's clean-ups (42 issues, 63.5 days), in the order of the review's Order tables;
- the shared interface pieces from the UI rules check (#1754, #1756, #1757; 4 days), and the four bugs that each need one (#1751, #1752, #1753, #1755; 3.75);
- the shared pieces the section options need (#1640 to #1643 and #1646; 4 days).

It is large, so it has two halves:

- **6a, before the beta (about 28 days):** the test kits, the small leftovers, the section pieces and the interface pieces. They are low risk, and everything after them is cheaper to test.
- **6b (about 47.5 days):** the single definitions, and the registries and file splits. These rewrite how IPC calls, commands and editor areas are wired.

The streams have room for this now, as Phase 5's end waits on code signing. **The risk is 6b during the beta:** a large refactor on `main` while testers are sending findings could put a regression into v1.0. So 6a runs now, and 6b's riskier items (#1987, #1991, #2006 to #2008) either merge before the beta starts or wait until v1.0 is out (decision 1). Foundations has no release of its own: its work ships in whichever release is current.

### Phase 7: Selling (v1.1)

Licensing in the app and the licence server (#860, #861; 9 days), and steps 2 and 3 of Webforge's website (#1579; 4.5 days, the product owner's). It waits on Paddle's approval, not on the streams. This is the whole of v1.1 (decision 2), which keeps that release small and its date clear of everything else.

### Phase 8: Sections, themes and templates

It is v1.2, and comes before the larger features (decision 3). The 28 section and element options (21 days) and the 6 themes and templates (10.75). Almost all are under a day and independent of each other, so they fill gaps well. They wait for three things in Phase 6: the section pieces (#1640 to #1643, #1646), the section header written once (#1997), and the catalogue's file split (#2013). Built before those, each option adds another copy of code the review asks to remove.

### Phase 9: Larger features

| Issue               | Feature                                              | Days |
| ------------------- | ---------------------------------------------------- | ---- |
| #1033, #1034        | Language versions of a site, then translating a page | 22   |
| #1036               | Dark mode for visitors                               | 9    |
| #1520               | Gradient text                                        | 5    |
| #1223, #1224, #1225 | Code editing                                         | 3.5  |
| #867                | Stock photos                                         | 3    |

Each is a decision about what the product is for, more than a queue. They ship one per release, from v1.3.

## Decisions

The product owner decided these on 5 Dec 2026, each as recommended. They get their plan IDs when `spec/04` records them.

| No. | Question                                                     | Decision                                                                                                                                               |
| --- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | When does Foundations run?                                   | **Split around the beta.** The low-risk half (6a) now; the risky refactors before the beta starts or after v1.0. Nothing large merges during the beta. |
| 2   | What is in v1.1?                                             | **Only selling:** licensing (#860, #861) and the website's checkout pages (#1579).                                                                     |
| 3   | Phase 8 or Phase 9 first?                                    | **Sections first,** then the larger features one per release.                                                                                          |
| 4   | The review's six batches of small leftovers (#1972 to #1977) | **Move them to Phase 6.** The review's four possible bugs (#1968 to #1971) stay in Phase 5.                                                            |
| 5   | The three held issues (#1035, #1043, #1056)                  | **Keep them open with no milestone,** out of every phase's count.                                                                                      |
| 6   | Release names                                                | **Phase 6 has none of its own; Phase 7 is v1.1; Phase 8 is v1.2; Phase 9's features are v1.3 onwards.**                                                |
| 7   | Who puts it in place?                                        | **The coordinating session,** which owns the milestones, the stream queues and `spec/04`'s phase sections.                                             |

## To put in place

Not done yet, and the coordinating session's to do:

- **Milestones on GitHub:** a new one each for Phases 6, 8 and 9; v1.1 keeps only Phase 7's three issues. The table under [Every issue, by kind](#every-issue-by-kind) gives each issue's milestone today.
- **The issues:** the `Phase` and `Planned` lines of each issue that moves, 96 in all: the 6 leftovers from Phase 5 to Phase 6, and the 90 that leave v1.1 (48 to Phase 6, 34 to Phase 8 and 8 to Phase 9).
- **`spec/04`:** the new phase sections, a scope-change line, the decisions with their IDs, and a correction to the 5 Dec entry, which lists the six leftovers under Phase 5.
- **`spec/02` §7:** a line for the decisions.
- **A label for held issues,** so the three stay out of planning totals.

## Every issue, by kind

### Release work

7 issues, 37 days. The chain to v1.0: code signing, signed builds, the beta. It waits on enrolment (#11), and 20 of the days are the four-week beta itself. #15 is the parent of #850, so 2 of its days are counted twice.

| Issue | Title                                                                | Days | Milestone now |
| ----- | -------------------------------------------------------------------- | ---- | ------------- |
| #11   | 0.1 Start code-signing enrolment (Apple Developer + Windows signing) | 1    | Phase 5       |
| #15   | 0.5 Spike: signed installers and auto-update                         | 4    | Phase 5       |
| #77   | 5.2 Production builds, signing and update channels                   | 3    | Phase 5       |
| #79   | 5.4a Onboarding and tour                                             | 4    | Phase 5       |
| #82   | 5.7 Pre-beta checks and closed beta programme                        | 3    | Phase 5       |
| #83   | 5.8 Beta period (4 weeks): fix findings and release v1.0             | 20   | Phase 5       |
| #850  | 0.5b Signed installers and notarisation, and the macOS update test   | 2    | Phase 5       |

### The product owner's own work

3 issues, 7 days. Not stream work: Webforge's own website and the import trial.

| Issue | Title                                                                                             | Days | Milestone now |
| ----- | ------------------------------------------------------------------------------------------------- | ---- | ------------- |
| #1578 | Webforge's website, step 1: Home, Features and a waiting list (LP-5, LP-7)                        | 1.5  | Phase 5       |
| #1579 | Webforge's website, steps 2 and 3: the pages Paddle reviews, then the checkout (LP-3, LP-5, LP-6) | 4.5  | v1.1          |
| #1604 | Trial: bring an old site across with an AI app, and say how in the help (IM-4)                    | 1    | Phase 5       |

### Bugs people can see

20 issues, 13 days. Faults in the editor or an exported site. The four at v1.1 came from the UI rules check and need a shared piece each.

| Issue | Title                                                                                                                                   | Days | Milestone now |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------------- |
| #1415 | Ctrl+Alt+B doesn't show or hide the left panels on AltGr layouts                                                                        | 0.25 | Phase 5       |
| #1561 | Version History: a version's thumbnail shows the editor's outlines and badges, not only the page                                        | 0.25 | Phase 5       |
| #1671 | Colour picker: the closed picker stays in the page on Windows CI                                                                        | 0.25 | Phase 5       |
| #1738 | Simple mode still shows contrast ratios, hex and px, and file names in Page Settings                                                    | 0.5  | Phase 5       |
| #1739 | Edit menu: Undo and Redo don't name the step, as their title bar buttons do                                                             | 0.5  | Phase 5       |
| #1744 | Small faults: Help's menu has no groups, a disabled field looks live, Enter does nothing in AI Apps, rows that drag have no grab cursor | 0.5  | Phase 5       |
| #1751 | Pages, Media, the Add panel, Version History and the Menu panel make every row a Tab stop                                               | 1    | v1.1          |
| #1752 | A help link in every dialog, in one place: 6 of about 45 have one, in three places                                                      | 1    | v1.1          |
| #1753 | Icons: every section in the Add panel has the same one, and six icons mean two or three things                                          | 1    | v1.1          |
| #1755 | Search: Help needs every word spelt as the page spells it, and few commands answer to an everyday word                                  | 0.75 | v1.1          |
| #1781 | Right column at 200 px: a select's value is cut, and the Theme tab is under the search button                                           | 0.5  | Phase 5       |
| #1797 | Reasons: Report a Problem's Clear says to write, and refusal notices are in the old style                                               | 1.5  | Phase 5       |
| #1922 | Small titles: an <h3> straight after the page's <h1>, in the section that holds the page's heading                                      | 0.5  | Phase 5       |
| #1924 | Lightbox: the exported page has an <img> with no src until a picture is opened                                                          | 0.5  | Phase 5       |
| #1949 | The first unasked change waits for a version's save with no busy sign, and nothing measures the save                                    | 1    | Phase 5       |
| #1968 | AI commands: a shared section or media id of "constructor" gets past three unchecked lookups                                            | 0.5  | Phase 5       |
| #1969 | Main: one rule for "the same file" and one hash for trusted code                                                                        | 0.5  | Phase 5       |
| #1970 | Start screen: toasts are always dark, whatever the chosen appearance                                                                    | 0.5  | Phase 5       |
| #1971 | Failed calls to main: Copy Link and others fail without a word, and three ways of handling them                                         | 1    | Phase 5       |
| #2025 | A gallery's first image large asks for a file one column wide, not the two it shows                                                     | 0.5  | Phase 5       |

### Flaky tests and CI

11 issues, 4.85 days. Tests that failed once and CI's own faults. Small, but each one costs re-runs until it is dealt with.

| Issue | Title                                                                                                     | Days | Milestone now |
| ----- | --------------------------------------------------------------------------------------------------------- | ---- | ------------- |
| #839  | Playwright 1.65: Firefox crashes the page in the exported tabs test                                       | –    | Phase 5       |
| #1347 | CI: faster and steadier (flaky E2E tests, Check and Storybook in parallel)                                | 2    | Phase 5       |
| #1492 | Flaky unit test: the MCP logs test can be given a port fetch refuses (bad port)                           | 0.25 | Phase 5       |
| #1505 | test: site-documents' property test times out once in a full pnpm check, 1.3 s alone                      | 0.1  | Phase 5       |
| #1516 | test: the 150% pass of the title bar spec couldn't click Theme Studio… in the Site menu, once locally     | 0.25 | Phase 5       |
| #1549 | Title bar check: on macOS nothing checks the traffic lights' side                                         | 0.25 | Phase 5       |
| #1552 | test(visual): the trades template's pages timed out once in the docker visual run                         | 0.25 | Phase 5       |
| #1687 | test: dialog-fit's Colour picker case timed out clicking Brand Page once, locally on Windows, then passed | 0.25 | Phase 5       |
| #1805 | pnpm machine-busy once failed to parse Windows PowerShell's process list (exit 2)                         | 0.5  | Phase 5       |
| #1828 | check:quick's unit tests reported one unhandled error once, then passed on a re-run                       | 0.5  | Phase 5       |
| #1892 | Export E2E: the cookie banner doesn't show in consent-served on Windows CI                                | 0.5  | Phase 5       |

### Features: small, already queued

13 issues, 10.5 days. Version History, section options and two help pages, each already placed in a stream's Phase 5 queue.

| Issue | Title                                                                                      | Days | Milestone now |
| ----- | ------------------------------------------------------------------------------------------ | ---- | ------------- |
| #1484 | Version History: rename a version (PG-10)                                                  | 0.5  | Phase 5       |
| #1485 | Version History: each version says what it changed (PG-11)                                 | 1.5  | Phase 5       |
| #1494 | Version History: keep an automatic version (VH-1)                                          | 0.5  | Phase 5       |
| #1495 | Publish: say what changed since the last publish (VH-3)                                    | 0.5  | Phase 5       |
| #1526 | Help: what you get with Webforge, and moving from another website builder (UC-5)           | 1    | Phase 5       |
| #1531 | Gallery: images across, one shape, the space between, and a link on a picture (CP-1, CP-2) | 1.75 | Phase 5       |
| #1532 | Testimonials: an optional star rating (CP-3)                                               | 0.5  | Phase 5       |
| #1533 | A Quote element (CP-4)                                                                     | 0.5  | Phase 5       |
| #1542 | Accordion: which item starts open, and the icon and its side (CP-10)                       | 0.5  | Phase 5       |
| #1543 | Carousel: dots, and slide or fade (CP-12)                                                  | 1    | Phase 5       |
| #1645 | Help: making a site for someone else (FA-6)                                                | 0.5  | Phase 5       |
| #1923 | Titles and body text: balanced titles, and no word alone on a paragraph's last line        | 1    | Phase 5       |
| #2023 | Button's unavailable carries its reason, and tooltip is always what it does                | 0.75 | Phase 5       |

### Features: large

10 issues, 51.5 days. The v1.1 plan items and gradient text. Four of them are over 4 days.

| Issue | Title                                                                             | Days | Milestone now |
| ----- | --------------------------------------------------------------------------------- | ---- | ------------- |
| #860  | 6.0a Licensing: licence key, activation and trial in the app                      | 4    | v1.1          |
| #861  | 6.0b Licensing: the licence server and payment provider                           | 5    | v1.1          |
| #867  | 6.6 Stock photos in the image picker                                              | 3    | v1.1          |
| #1033 | 6.13 Language versions of a site: folders, hreflang, a Language switcher (CC-2)   | 18   | v1.1          |
| #1034 | 6.14 Translate a page with the Assistant or an AI app (CC-3)                      | 4    | v1.1          |
| #1036 | 6.11 Dark mode for visitors: follow the device, optional Light/dark switch (CC-5) | 9    | v1.1          |
| #1223 | 6.18 Code editor: Custom HTML and the site's code fields (TC-5)                   | 1.5  | v1.1          |
| #1224 | 6.19 Stylesheet editor: theme colours in the code (TC-6)                          | 1    | v1.1          |
| #1225 | 6.20 Advanced classes: a class previewed on the canvas (OL-20)                    | 1    | v1.1          |
| #1520 | Gradient text: chosen words, a whole title, and a phrase of a heading             | 5    | v1.1          |

### Nice-to-haves: shared pieces they need first

5 issues, 4 days. Each is built once and used by several of the options below.

| Issue | Title                                                                                  | Days | Milestone now |
| ----- | -------------------------------------------------------------------------------------- | ---- | ------------- |
| #1640 | Sections: one small line of text, built once for the five issues that add one          | 0.25 | v1.1          |
| #1641 | Site Check and sections: a card's own colours, and one colour cycle for cards and tags | 1.5  | v1.1          |
| #1642 | Sections: one picture field and drawing for an item in a list                          | 0.75 | v1.1          |
| #1643 | Site Check: find forms by what a component collects, not by its name                   | 0.75 | v1.1          |
| #1646 | Site components: one carousel frame and pause button, lifted out of the Carousel       | 0.75 | v1.1          |

### Nice-to-haves: section and element options

28 issues, 21 days. Small options the competitor comparisons turned up, 0.25 to 1.75 days each.

| Issue | Title                                                                       | Days | Milestone now |
| ----- | --------------------------------------------------------------------------- | ---- | ------------- |
| #1571 | Sections: card colours that take turns, and a Cards layout for Steps        | 1    | v1.1          |
| #1572 | Appearance: tilt an element a little left or right, at rest                 | 0.75 | v1.1          |
| #1573 | Sections: a Scrolling text band that can be paused                          | 1.75 | v1.1          |
| #1574 | List: a Tags style, items side by side in pills                             | 0.5  | v1.1          |
| #1585 | Hero and Call to action: a note under the buttons                           | 0.25 | v1.1          |
| #1586 | Hero: a line above the title                                                | 0.25 | v1.1          |
| #1587 | Hero: a picture that fills its half, for Image beside the text              | 1.5  | v1.1          |
| #1588 | Hero: an inset picture, for Image behind the text                           | 1    | v1.1          |
| #1589 | Pricing: ticks beside what is included, and one plan across the width       | 0.75 | v1.1          |
| #1590 | Pricing: a description for each plan                                        | 0.5  | v1.1          |
| #1591 | Pricing: a note under the plans                                             | 0.25 | v1.1          |
| #1592 | Pricing: the featured plan in reversed colours                              | 0.75 | v1.1          |
| #1593 | Pricing: an icon or picture for each plan                                   | 0.75 | v1.1          |
| #1597 | Testimonials: one at a time, with arrows                                    | 1.25 | v1.1          |
| #1598 | Testimonials: an introduction under the title                               | 0.25 | v1.1          |
| #1599 | Testimonials: a rating summary under the title                              | 0.75 | v1.1          |
| #1600 | Testimonials: highlighted words in a quote                                  | 0.5  | v1.1          |
| #1601 | Testimonials: a wall of cards at their own heights                          | 0.75 | v1.1          |
| #1606 | FAQ: questions divided by lines, not boxes                                  | 0.5  | v1.1          |
| #1607 | FAQ: the title beside the questions                                         | 0.75 | v1.1          |
| #1608 | FAQ: an introduction under the title                                        | 0.25 | v1.1          |
| #1609 | FAQ: a button under the questions                                           | 0.5  | v1.1          |
| #1610 | FAQ: number the questions                                                   | 0.25 | v1.1          |
| #1635 | Features: a Rows layout, a picture beside each feature's text, taking turns | 0.75 | v1.1          |
| #1636 | Image: a browser window or phone frame round a screenshot                   | 1.5  | v1.1          |
| #1637 | Hero: an email sign-up under the text, in place of the buttons              | 1.5  | v1.1          |
| #1638 | Newsletter: a consent line under the sign-up form                           | 0.5  | v1.1          |
| #1667 | Gallery: a Row layout that scrolls sideways, and a text under its title     | 1    | v1.1          |

### Nice-to-haves: themes and templates

6 issues, 10.75 days.

| Issue | Title                                                                               | Days | Milestone now |
| ----- | ----------------------------------------------------------------------------------- | ---- | ------------- |
| #1556 | Templates: a Repair template for a tech repair shop, with a Neon theme              | 2.5  | v1.1          |
| #1557 | Templates: a Restaurant template with a photo behind the Hero, beside Café          | 2.5  | v1.1          |
| #1558 | Templates: Café's Home shows its hours, a taste of the menu and a Find us button    | 0.75 | v1.1          |
| #1570 | Themes: a Hard shadow, solid and offset with no blur                                | 1    | v1.1          |
| #1575 | Themes: Pop, a bold and playful curated theme with hard shadows                     | 1    | v1.1          |
| #1634 | Templates: a Launch template for a new app, product or service, with a waiting list | 3    | v1.1          |

### Chores: small

4 issues, 1.75 days. #833 waits on the React Compiler and #1698 is held.

| Issue | Title                                                                                        | Days | Milestone now |
| ----- | -------------------------------------------------------------------------------------------- | ---- | ------------- |
| #833  | Babel 8 and @rolldown/plugin-babel 0.3 for the React Compiler's build                        | –    | Phase 5       |
| #1154 | Remove the picomatch audit exception (GHSA-fc5q-39xc-vjpf) once it's patched                 | 0.25 | Phase 5       |
| #1480 | AI catalogue: describe a link's value schema once, not in every link field                   | 0.5  | Phase 5       |
| #1698 | Dev metrics: where a pull request's hours go, from GitHub's stages and the sessions' timings | 1    | Phase 5       |

### Chores: shared interface pieces

3 issues, 4 days. From the UI rules check.

| Issue | Title                                                                                                       | Days | Milestone now |
| ----- | ----------------------------------------------------------------------------------------------------------- | ---- | ------------- |
| #1754 | Strings ready for another language: 27 older plurals, sentences built from pieces, lists joined with commas | 1    | v1.1          |
| #1756 | Forms: a field is checked as the person leaves it, in the form engine (UR-3)                                | 1.5  | v1.1          |
| #1757 | Forms: every label above its field, in one column, with optional fields marked by the engine (UR-4)         | 1.5  | v1.1          |

### Chores: code structure, small leftovers

6 issues, 6 days. From the code structure review of 5 Dec, as are the next three groups.

| Issue | Title                                                                                                          | Days | Milestone now |
| ----- | -------------------------------------------------------------------------------------------------------------- | ---- | ------------- |
| #1972 | Main: small leftovers (file choosers, E2E switches, one operations helper, duplicate members)                  | 1    | Phase 5       |
| #1973 | Renderer: small leftovers (one clean-up helper, one emitter, test fakes out of source)                         | 1    | Phase 5       |
| #1974 | Core packages: small repeats (storage's enums in model, document parts, limits, coded errors)                  | 1    | Phase 5       |
| #1975 | Engine and UI packages: small leftovers (one right-click menu, a placed picture, option lists, chrome colours) | 1    | Phase 5       |
| #1976 | Strings: delete eight unused keys, and check for unused ones                                                   | 0.5  | Phase 5       |
| #1977 | Tests and tools: small leftovers (temp folders, one SFTP server, CDP start, test names, READMEs)               | 1.5  | Phase 5       |

### Chores: code structure, test kits

8 issues, 10 days.

| Issue | Title                                                                             | Days | Milestone now |
| ----- | --------------------------------------------------------------------------------- | ---- | ------------- |
| #1978 | E2E: one fixture and one set of locators for the app's specs (foundation)         | 1.5  | v1.1          |
| #1979 | E2E: move the remaining app specs onto the shared fixture, and forbid the old way | 2    | v1.1          |
| #1980 | Unit tests: shared site and media builders in @webforge/test-utils                | 1    | v1.1          |
| #1981 | Main: one fake IPC and trusted-sender stub for its tests                          | 1    | v1.1          |
| #1982 | Site components: a test kit for rendering a component and running a behaviour     | 1    | v1.1          |
| #1983 | Export E2E: one module per fixture site, and the network blocked for every one    | 1.5  | v1.1          |
| #1984 | E2E: split dialog-fit.spec.ts into its cases, its runner and its self-tests       | 0.5  | v1.1          |
| #1985 | Tools: a shared lib for the scripts, and one file per scaffold                    | 1.5  | v1.1          |

### Chores: code structure, single definitions

17 issues, 28 days.

| Issue | Title                                                                                                        | Days | Milestone now |
| ----- | ------------------------------------------------------------------------------------------------------------ | ---- | ------------- |
| #1986 | IPC: events typed where they are sent and received                                                           | 1    | v1.1          |
| #1987 | IPC: one definition per call, with the API type, the preload and the handler derived from it                 | 4    | v1.1          |
| #1988 | Main: one answer to "is this still the open site?" for every handler                                         | 1    | v1.1          |
| #1989 | Worker and storage writer: each job paired with its outcome                                                  | 2    | v1.1          |
| #1990 | Commands: defineCommand and defineQuery, one result shape, and a plan that names its target                  | 2    | v1.1          |
| #1991 | Model: one rule for "which props are slots" and one tree walker                                              | 3    | v1.1          |
| #1992 | Storage: one table for a site's settings outside the document, and one write path's helpers                  | 1.5  | v1.1          |
| #1993 | Model: migrations in a folder, with the runner setting the version                                           | 1    | v1.1          |
| #1994 | Packages: check index exports for use, and trim what nothing imports                                         | 1.5  | v1.1          |
| #1995 | Catalogue: the component facts Site Check and the pipeline read, as flags and not type names                 | 1    | v1.1          |
| #1996 | Pipeline: buildEvents as named stages, with the page cache key derived from what rendering reads             | 1.5  | v1.1          |
| #1997 | Site components: the title, intro and card slot of a section, written once                                   | 1.5  | v1.1          |
| #1998 | Templates: store them at the current site format, and fail when one falls behind                             | 1    | v1.1          |
| #1999 | Site components and themes: one builder for classes per device, and one list of a theme's value declarations | 1.5  | v1.1          |
| #2000 | Editor UI: Input, Textarea, Select and Checkbox primitives, and one set of form controls                     | 1.5  | v1.1          |
| #2001 | Engine: split the canvas chrome, and share the handles' measuring and drag wiring                            | 2    | v1.1          |
| #2002 | Shell: every command id a constant, typed where commands are registered and run                              | 1    | v1.1          |

### Chores: code structure, registries and file splits

11 issues, 19.5 days.

| Issue | Title                                                                                                    | Days | Milestone now |
| ----- | -------------------------------------------------------------------------------------------------------- | ---- | ------------- |
| #2003 | Main: finish the feature registry (a closing hook, and one shape for every handler group)                | 2.5  | v1.1          |
| #2004 | Assistant: split the 720-line service by its state, with providers in a map                              | 2    | v1.1          |
| #2005 | Main: a folder per feature, and the report-totals CLI out of the app                                     | 1    | v1.1          |
| #2006 | Editor areas: use the window's services, and register their own overlays                                 | 3    | v1.1          |
| #2007 | Shell: its own commands and dialogs as an area, and one helper for a command that opens a dialog         | 1.5  | v1.1          |
| #2008 | Start screen: one api prop and its own area list, shared with the editor                                 | 2    | v1.1          |
| #2009 | Renderer: one hook for load-in-an-effect, and a ConfirmDialog for plain confirmations                    | 2    | v1.1          |
| #2010 | Renderer: Publish's and AI Apps' logic out of their components, and two 1,000-line files split           | 2.5  | v1.1          |
| #2011 | Dependencies that are optional only for tests become required, with fixtures (and an anti-pattern entry) | 1    | v1.1          |
| #2012 | Renderer: the Edit panel and the toolbars out of editor/, and one layout for area folders                | 1    | v1.1          |
| #2013 | Site components: one module per component in layout, elements and sections, and library.ts by subject    | 1    | v1.1          |

### Held, not planned

3 issues, 22 days. Held until there is demand, or marked for v1.2.

| Issue | Title                                                                             | Days | Milestone now |
| ----- | --------------------------------------------------------------------------------- | ---- | ------------- |
| #1035 | The editor in other languages (CC-4): held until there is demand                  | 8    | none          |
| #1043 | Events and Portfolio as collections on the Blog's engine, with Event data (CC-12) | 8    | none          |
| #1056 | Right-to-left languages (CC-3, part 2): held until there is demand                | 6    | none          |

### Not work

1 issues, 0 days. The pinned tracker for stuck pull requests.

| Issue | Title               | Days | Milestone now |
| ----- | ------------------- | ---- | ------------- |
| #1540 | Stuck pull requests | –    | none          |
