# UI rules

What the editor's interface must do, on one page. Each rule came from a fault a review or the product owner found, and each says where it was decided and **what holds it**: a test, a shared component, or review alone.

Read it before building or changing a dialog, panel, menu, toolbar or title bar control, and when reviewing one. The detail of how to build each piece is in [extending.md](extending.md); the wording rules are in the [glossary](../research/product/01-terminology.md); the mistakes no check catches are in [anti-patterns.md](anti-patterns.md).

**Keeping it current.** A PR that adds a rule, or the check for one, changes its row here. A rule held by review alone is a candidate for a check: the three UX/UI reviews of November 2026 found most of these faults more than once before a test held them.

Sources: the [UI/UX audit of 14 Nov](reviews/2026-11-14-ui-ux-audit.md) (§), the [UX/UI review of 19 Nov](reviews/2026-11-19-ux-ui-review.md) (F-numbers), the [review of 25 Nov](reviews/2026-11-25-ux-ui-review.md) (S1, H1–H4, M1–M9, L1–L8) and [its verification against 0.4.0](reviews/2026-11-29-ux-ui-review-verification.md).

## 1. It fits the window

Checked at 960 × 600 and 1366 × 768, in Dark and Light, and at 125% interface text.

| Rule                                                                                                                                                                                                          | From                 | Held by                                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | -------------------------------------------------------------------------------------------- |
| **A dialog, panel or menu sits inside the window and below the title bar.**                                                                                                                                   | #1411, S1, #1536     | `e2e/app/dialog-fit.spec.ts`, rule 2                                                         |
| **Nothing scrolls sideways.**                                                                                                                                                                                 | #1410, #1007         | `dialog-fit.spec.ts`, rule 3; `edit-panel-fit.spec.ts`                                       |
| **One scrollbar.** When a list inside a dialog scrolls, the dialog doesn't. Its title and footer stay put.                                                                                                    | S1, M2, #1535        | `dialog-fit.spec.ts`, rule 4; editor-ui's `TabsContent` and `FormDialog`                     |
| **A dialog's top edge stays still as its content changes,** so nothing moves under the pointer. Content that varies gets a fixed height.                                                                      | H4, #1409            | `dialog-fit.spec.ts`, rule 5, for the changes of state its `CASES` drive                     |
| **The title bar's controls stay clear of each other and of the window's own,** with every optional one showing. A new one has a place in the folding order.                                                   | H1                   | `dialog-fit.spec.ts`, rule 6                                                                 |
| **The controls get the room.** In a dialog with a preview, the preview gives way first in a small window.                                                                                                     | H3                   | `e2e/app/styling-dialogs-fit.spec.ts`                                                        |
| **A toolbar fits its one line** and the canvas doesn't move as it comes and goes. No band is kept empty for something that isn't showing.                                                                     | L8, #1577            | `e2e/app/breadcrumb-line.spec.ts`                                                            |
| **A menu opened at a point** (a right-click) fits too, wherever the point is.                                                                                                                                 | #1713                | **Review only.** `CASES` opens menus from the title bar and from rows, not low on the canvas |
| **No label, name or file name is cut** where the window can't be made larger. It wraps to a second line, or its column takes the width its longest text needs. A file name never breaks inside its extension. | M7, L2, #1007, #1719 | **Review only**, but for the Edit panel's sideways scroll. Found three times                 |

## 2. Nothing typed is lost

| Rule                                                                                                                                                                     | From    | Held by                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| **Esc, the X or a click outside never throws typed work away without asking.** With changes, a click outside does nothing and Esc or the X asks "Discard your changes?". | H2      | editor-ui's `Dialog` with `useUnsavedChanges`; `dialog.test.tsx`. A new dialog with fields must report its changes: **review only** |
| **Cancel never asks; Back inside a dialog asks as Esc does.**                                                                                                            | M3, L6  | `DialogCancel`, `FormPane`, `useAskBeforeDiscarding`                                                                                |
| **A form isn't a dialog on top of a dialog.** It is a step inside the one that opened it, with one title and one X.                                                      | L6      | `FormPane`; review                                                                                                                  |
| **One way of saving in one place.** A dialog's tabs all apply at once or all wait for the same button.                                                                   | M1      | Review only                                                                                                                         |
| **A change Undo reverses is applied, with a notice that offers Undo.** No confirmation, no red.                                                                          | F4, F17 | Glossary T6; [anti-pattern 17](anti-patterns.md#17-a-confirmation-or-a-red-button-for-a-change-undo-reverses)                       |

## 3. Every control can be found, reached and understood

| Rule                                                                                                                                                   | From                   | Held by                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **No control is hidden until the pointer is on it.** A quiet control is muted at rest and full strength on hover or focus.                             | M5, #1697              | `RowActions` and `QUIET_CONTROL_CLASSES` for a row's actions. Elsewhere **review only**: #1697 found it again in the Edit panel and Layers           |
| **What a row's "…" button offers, a right-click and Shift+F10 on the row offer too.**                                                                  | M5                     | `useRowMenus`                                                                                                                                        |
| **No control is under 24 × 24 px.** A card whose whole surface is the button counts as the card.                                                       | F7, L4                 | `e2e/app/target-size.spec.ts`                                                                                                                        |
| **A control's edge is at least 3:1 against what it sits on,** in Dark and Light.                                                                       | #1409, #1683           | `e2e/visual/control-edges.ts`, on every story                                                                                                        |
| **A disabled control says why,** to the pointer and to the keyboard.                                                                                   | §8.3, L1, #1677, #1714 | Standards §4 _Refusals_; [anti-pattern 15](anti-patterns.md#15-an-action-that-cant-happen-and-doesnt-say-why). **Review only, and found four times** |
| **Tab leaves every control and goes round a dialog;** the focus returns to what opened it.                                                             | #1650, #1672           | `dialog-fit.spec.ts`, rules 7 and 8; editor-ui's `DialogContent`                                                                                     |
| **Tooltips are the editor's own,** with the name and the shortcut, never the browser's `title`.                                                        | §8                     | `pnpm ui-strings`                                                                                                                                    |
| **Something that looks like a choice is one, and a choice looks like one,** in both appearances. A placeholder never reads as a value already entered. | L3                     | Review only                                                                                                                                          |

## 4. The app's words, never its insides

| Rule                                                                                                                                                                                                                                                                           | From               | Held by                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **No ID, key, code or stored name on screen.** A lookup that misses falls back to the kind's name in words. A language is "English", not "en".                                                                                                                                 | F1, F15, M6, #1718 | [Anti-pattern 16](anti-patterns.md#16-an-internal-value-on-screen-when-a-lookup-misses); Diagnostics has its own pattern test (#1447). Elsewhere **review only** |
| **Rows that look the same say what differs.** A list never repeats one line without the reason on each.                                                                                                                                                                        | M8                 | Review only                                                                                                                                                      |
| **A preview shows the thing, large enough to read, or isn't drawn.** Never an empty box. Its sample text is phrased as an instruction (T10).                                                                                                                                   | M9, #1712          | Review only                                                                                                                                                      |
| **Red is for what Undo can't bring back** (T6). **A name in running text is in curly double quotation marks** (T7). **"…" only where a dialog, form or question always follows** (T8). **Title Case for menu items, dialog titles and buttons; sentence case elsewhere** (T5). | M4, L7, §7.3       | The glossary; `pnpm ui-strings` checks the quotation marks. The rest: review                                                                                     |
| **Every string through `t()`,** in the glossary's words, the app's name as `{appName}`.                                                                                                                                                                                        | `CLAUDE.md`        | `pnpm ui-strings`                                                                                                                                                |

## 5. One of each

| Rule                                                                                                                                 | From      | Held by                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------ | --------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **Every dialog ends with the same footer:** other actions, the way out, Back, the primary last. The way out is the grey `secondary`. | M3        | `footerFaults` in `e2e/visual/stories.spec.ts`; [extending.md](extending.md#a-dialogs-buttons)                                            |
| **A shared component, never a hand-built copy:** `Button`, `FormDialog`, `Picker`, `RowActions`, `EmptyState`.                       | §9.5, F12 | [Anti-pattern 18](anti-patterns.md#18-hand-building-a-piece-of-interface-that-has-a-shared-component); `/simplify` in the author's review |
| **A dialog is as wide as its code asks.** A width class the primitive overrides does nothing: measure the dialog drawn.              | L5        | Review only                                                                                                                               |
| **A new dialog, panel, menu or title bar control joins `CASES`** and has a story.                                                    | #1433     | `tools/src/panel-stories.test.ts` for panels; `CASES` by review                                                                           |

## 6. Rules still held by review alone

In the order a check would pay back, by how often each fault came back:

1. **A disabled control with no reason** (four times). A walk of every menu and every story's disabled controls, failing one with no reason. #1714 asks for a test of each control it names (three menu items and the Edit panel's disabled group buttons); the walk itself has no issue yet.
2. **Cut text** (three times). A story and E2E helper that fails a label whose text is wider than its box. #1719 asks for it in the Edit panel.
3. **A control hidden until hovered** (twice). `target-size.spec.ts` already finds hover-only controls; it could fail one that has no resting state. #1697.
4. **A menu opened at a point** (once, after two faults of the same kind in dialogs and the View menu). A right-click case low on the canvas in `CASES`. #1713.
5. **An internal value on screen** (three times). Diagnostics' identifier-pattern test, run over every story's text.

When a check lands, its row above names it, and the mistake moves to anti-patterns' _Now checked_.

## 7. After a batch of UI fixes

The fixes for the 25 Nov review brought or left six new faults in the screens beside them, found only because the review was run again against the release (#1712–#1715, #1718, #1719). A fix to a shared piece is checked on everything that uses it (`CLAUDE.md`, _Working the plan_), and **a review's findings are verified against the next release, with regressions looked for on purpose**: the same screenshots at the same sizes, and each fix's neighbours.

## 8. Rules from the earlier reviews, and states not yet tested

**UR-1. Adopted (product owner, 29 Nov 2026).** Sections 1 to 5 write down what was already decided and fixed. These thirty-five are rules the same reviews point to that nothing stated as a rule, and states no review has tested. They are held by review until a check is written. **What already holds each one was not checked beyond what its row says:** many of the faults named were fixed at the time, so a row may already have a test, and it will name it once that's looked at.

### 8.1 The app says what it did, and what it's doing

| Rule                                                                                                                                                                                                                                                                                                                         | From                                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **Every action shows a result.** A button that changes the site says what changed, in a notice with Undo, even when the change is somewhere the person isn't looking.                                                                                                                                                        | F17 (Fix made a page and added it to the menu with no message)                                                            |
| **What a click opens shows what it promised.** A panel opened from a count shows the first rows of what was counted, at the smallest window too.                                                                                                                                                                             | F2 (Site Check opened one line tall)                                                                                      |
| **Selecting something from outside the canvas brings it into view:** from Site Check, Layers, Find, Undo History. A new page opens at its top.                                                                                                                                                                               | F3, F19                                                                                                                   |
| **Work that takes over a second shows that it's going,** and half-drawn content is never shown: no unstyled page, no blank canvas, no picture arriving late into a space that wasn't kept for it. One shared loading component: editor-ui's `Loading` (#1745), shown after `LOADING_DELAY_MS` (1 s) by `useShownAfterDelay`. | Audit fix 7, F21, L2, #1682, #1745; audit §9.5 found no loading component                                                 |
| **A button that starts work can't be pressed twice,** and work that takes over 10 seconds can be stopped (§9.2).                                                                                                                                                                                                             | No finding: no review has tested it                                                                                       |
| **An empty state says the next step, and the right one for now.** It is `EmptyState`, never a bare sentence.                                                                                                                                                                                                                 | Audit fix 6 (Elements said "Add a section first" with a section selected)                                                 |
| **An error says what went wrong and what to do next,** where the person is looking. On a form, the first field at fault is scrolled to and focused. No "Fill this in.", no "… didn't work." alone.                                                                                                                           | F18, audit §7.5, audit fix 8                                                                                              |
| **A warning comes with the change that causes it,** not later in Site Check.                                                                                                                                                                                                                                                 | F15 (a brand colour that failed contrast gave no warning when chosen)                                                     |
| **Two places that report the same thing agree:** the same count, the same words, the same size for the same file.                                                                                                                                                                                                            | F8 (the export report against Site Check), F2 ("should fix" against "Worth a look"), audit §9.5 (three file-size formats) |

### 8.2 The editor stays out of the site's way

| Rule                                                                                                                                                                       | From                                                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **The editor's own marks never cover what is being edited:** the selection bar sits outside the selected element's text.                                                   | F5; `e2e/app/selection-bar.spec.ts`                                                                                        |
| **A picture of the site shows only the site.** No outline, bar, badge or grip in a thumbnail, a preview or a version's picture.                                            | F13, then #1561 (open). Found twice: [anti-pattern 26](anti-patterns.md#26-the-editors-own-marks-in-a-picture-of-the-site) |
| **The page is readable at the smallest window.** With the default panels open at 960 × 600 the canvas shows the page at a size its text can be read, or a panel gives way. | F11 (the page at 33%, body text about 5 px)                                                                                |

### 8.3 Words

| Rule                                                                                                                                 | From                                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| **One thing, one name,** everywhere: the glossary's. A new word for something the glossary already names fails review.               | Audit §7.4 (Image, Picture, Photo; Menu, Navigation; Remove, Delete), F24 |
| **No codes or units in Simple mode:** no hex, px, ratio, file name or protocol where a swatch, a named size or a plain word will do. | F15, audit §7.2                                                           |
| **Buttons in a list are told apart by name.** Seven buttons called "Fix" become "Fix: Privacy page". Never Yes, No or OK.            | F17; audit §7.1 and §9.5                                                  |
| **Nothing is asked twice.** What the quick start or an earlier step was told is filled in later.                                     | Audit fix 8 (the web address asked again in Publish), F20                 |
| **Undo says what it will undo:** "Undo Edited Hero title".                                                                           | Audit §8.3; `CLAUDE.md`'s rule on history labels                          |

### 8.4 Controls

| Rule                                                                                                                                                                            | From                                                      |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| **A disabled control looks disabled,** as well as saying why: a muted fill, never the primary's colour with grey text.                                                          | Audit §9.3 (1.17:1 on a disabled primary)                 |
| **Every keyboard stop shows where the focus is, one way.** No `outline-none` with nothing in its place.                                                                         | F12, audit §9.5 (three focus styles), §10                 |
| **A list or a set of steps is one Tab stop,** with the arrow keys inside it.                                                                                                    | F27                                                       |
| **One primary button in a dialog.**                                                                                                                                             | Audit §9.5 (two in the web host form and the quick start) |
| **The product's main actions are named in words where there is room,** not icons told apart by colour. Colours that mean a state (amber, green, red) aren't used as decoration. | Audit fix 3, §9.2                                         |
| **An icon-only control has a tooltip with its name and its shortcut;** text shortened on purpose shows in full in one.                                                          | Audit §8.2, §8.3                                          |
| **A list that scrolls shows that it does:** a scrollbar, or a row cut at the fold on purpose.                                                                                   | M7, audit §9.4                                            |
| **Anything dragged has a grab area of at least 8 px and the cursor for it,** and another way to do the same without dragging.                                                   | F2 (a 1 px divider with a 4 px grab area); WCAG 2.5.7     |
| **A notice with an action can be reached by keyboard, with a dialog open too,** and stays while the pointer or the focus is on it.                                              | #1528 (open)                                              |
| **Placeholder text is an example, never the only label, and is readable.**                                                                                                      | Audit §9.3 (3.04:1 in Light), L3                          |
| **A menu's items are grouped,** with separators, in an order that follows the task.                                                                                             | F22, audit fix 10; `shell/menu-groups.ts`                 |
| **Sizes and colours come from the tokens.** No text under 11 px; no colour typed into a component.                                                                              | Audit §9.1 (a 10 px badge), §9.2 (30 hard-coded colours)  |

### 8.5 States no review has tested

The three reviews ran one synthetic site, on Windows, at two window sizes. These are the states they didn't reach, each a likely source of the same faults:

| Rule                                                                                                                                                                                                                                                           | Why                                                                                                                                             |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Every screen is checked with the longest and the emptiest content:** a 60-character site name, page name and file name; no pages, sections or pictures; fifty pages and two hundred pictures. Stories gain a "long" state beside the six the standards list. | Every cut-text fault (M7, L2, #1007, #1719) was a longer string than the one the screen was built with                                          |
| **A dialog left open through a window resize, a change of appearance or a change of text size is still right.**                                                                                                                                                | #1715 is the first fault of this kind, and `dialog-fit.spec.ts` sets the size before it opens each dialog                                       |
| **Window sizes are the sizes the person gets.** A 1366 × 768 laptop at Windows' usual 125% scaling gives the app about 1093 × 614, between the two sizes checked.                                                                                              | Diagnostics reports the display's scaling; no check runs at it                                                                                  |
| **Each platform's own habits are kept:** the menu bar and the window controls on macOS, and the system's own dialogs with a named button, never "OK".                                                                                                          | #1549, audit §9.5; the reviews ran on Windows only                                                                                              |
| **The app follows the computer's settings** for appearance, reduced motion and high contrast, unless the person chose otherwise.                                                                                                                               | F26, audit §10: reduced motion is followed; no `forced-colors` rule is in the styles; whether appearance follows the system wasn't checked here |
| **A screen reader hears what a sighted person sees happen:** a selection, a notice, the save status, an error.                                                                                                                                                 | Named as needing a manual pass in all three reviews, and never run                                                                              |

## 9. Established practice

**UR-2. Adopted (product owner, 29 Nov 2026).** Twenty-two practices from outside this project: Nielsen's heuristics and response-time limits, the laws of Fitts, Hick and Jakob, and WCAG 2.2. They are held by review until a check is written, and **the app hasn't been checked against them yet**: where it already follows one, the row will say so once that's looked at; where it doesn't, the fault gets an issue.

### 9.1 Forms and input

| Rule                                                                                                                                                | Source                                                                                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| **A field is checked when the person leaves it,** never on each key and never before they've typed. What they entered stays when there's a problem. | Nielsen, error prevention; WCAG 3.3.1                                                     |
| **Constrain, don't correct.** A picker, a list or a switch wherever free text could be wrong.                                                       | Nielsen, error prevention                                                                 |
| **Every field has a default that works,** and the safe or most common choice is the one selected.                                                   | Nielsen, recognition over recall                                                          |
| **Labels sit above their fields, in one column.** Optional fields are marked, not required ones. A field's width hints at how much goes in it.      | Form usability research; L3 and M2 found mixed layouts and a long form in a narrow column |
| **A password field takes a paste and can show what was typed.**                                                                                     | WCAG 3.3.8                                                                                |
| **Options most people never need sit behind one "More options" step,** not beside the basics.                                                       | Progressive disclosure; F9 (Apache and `.htaccess` beside Host and Password)              |

### 9.2 Feedback and timing

| Rule                                                                                                                                                                                                       | Source                                                                               |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| **Three limits.** Something shows within 0.1 s of an action; after 1 s the control or area shows it's busy; after 10 s there is progress and a way to stop. This is the measure for 8.1's "over a second". | Nielsen's response-time limits; architecture §10's budgets                           |
| **Every task ends by saying it worked and what to do next,** as Site Exported and Your Site Is Live do.                                                                                                    | Peak–end; Nielsen, visibility of system status                                       |
| **Nothing interrupts for what needs no decision.** Information is a notice, not a dialog, and nothing opens unasked over the person's work as the app starts.                                              | Nielsen, user control and freedom                                                    |
| **A mode is always shown where the person is working:** Design or Content, the phone preview, Simple or Advanced.                                                                                          | Mode errors; H1                                                                      |
| **Anything that leaves the computer says so first:** publishing, an AI app, a check for updates, Report a Problem.                                                                                         | The product's promise that a site works from disk; `CLAUDE.md`, _Never log or store_ |

### 9.3 Layout and choice

| Rule                                                                                                                                      | Source                                                         |
| ----------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| **A control sits beside what it changes.**                                                                                                | Gestalt proximity; Fitts's law; M7 (Sort parted from its list) |
| **Few choices, with one marked as recommended:** templates, publish destinations, where a style applies.                                  | Hick's law                                                     |
| **Standard keys do the standard thing.** Enter runs the primary, Esc is the way out, and the system's usual shortcuts keep their meaning. | Jakob's law                                                    |
| **One icon, one meaning.** No icon stands for two things, and a list doesn't put the same icon on every row.                              | Nielsen, consistency and standards; F14                        |

### 9.4 Accessibility

| Rule                                                                                                                                                                                                              | Source      |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| **Colour is never the only signal.** A problem or a state has an icon or words too.                                                                                                                               | WCAG 1.4.1  |
| **A tooltip can be closed with Esc, pointed at without vanishing, and stays while the pointer or the focus is on it,** until Esc or until it no longer applies.                                                   | WCAG 1.4.13 |
| **The interface works at 200% text.** How this meets the 960 × 600 minimum is an open question: at 200% that window has the room of 480 × 300. Decide the size at which 200% must work before a check is written. | WCAG 1.4.4  |
| **Help is in the same place on every screen:** each dialog's link to its help page sits in the same corner.                                                                                                       | WCAG 3.2.6  |

### 9.5 Writing

| Rule                                                                                                                                                | Source                                               |
| --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| **Plain words, the important one first.** Short sentences, no blame in an error, and a reading level to test against.                               | Plain-language practice; the glossary                |
| **Strings are ready for another language.** No sentence built by joining pieces, plurals through the catalogue, and room for text 30 to 40% longer. | Localisation practice; ties to 8.5's longest content |
| **Search forgives.** The command box and Help take a misspelling and an everyday word for the app's own, and an empty result suggests something.    | Nielsen, flexibility and efficiency                  |

### 9.6 Two practices not adopted

- **"Never disable a form's button; let it be pressed and say what's missing."** The project decided the other way: disabled, with the reason (standards §4, OL-11). That stands.
- **44 px targets for touch.** The project's minimum is 24 × 24 px (LF-18). It stands unless touch laptops become a target.
