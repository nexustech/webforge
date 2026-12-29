# Anti-patterns

Mistakes that reviews of this codebase keep finding and that **no check catches**: not Biome, dependency-cruiser, knip, the type checker or a guard test. Each entry says what the mistake looks like here, why it hurts, what to do instead, and which review found it. Read it before writing code and while reviewing a PR.

The examples are the ones the reviews gave; most have been fixed since, and they are here to show the shape of the mistake. Finding IDs are each review's own: the extensibility review and the codebase review both use E-numbers, so those are written "ext E1" and "codebase E1". "Arch 1" is the [architecture review of 23 Oct 2026](reviews/2026-10-23-architecture-review.md), whose findings are tracked by its issues R1–R17.

**Keeping it current.** A review that finds a mistake for the second time, with no check to catch it, adds an entry. When a check starts to catch one, move it to [Now checked](#now-checked) and name the check. Seeded on 20 Nov 2026 from `docs/reviews/` (OL-17, [competitors/04](../research/competitors/04-onlook.md#76-decisions)).

## Safety and trust

### 1. A guard on one path and not on its siblings

- **Looks like:** the 50-megapixel decode limit was enforced in the import worker only, while pictures inside an opened site file went straight to the decoder (S12). The Must-fix gate lived only in the renderer's export command, so republishing a version skipped it (A6). Removing and moving an element skipped the Custom Code guard other commands had (S19).
- **Why it hurts:** the unguarded path is the one an attacker or an AI app uses.
- **Instead:** put the guard in the one function every path goes through (main's handler, a shared schema), and test each way in.
- **Found by:** [security review](reviews/2026-10-30-security-review.md) S1, S12, S19; [security review 2](reviews/2026-11-08-security-review-2.md) S31; [architecture review 2](reviews/2026-10-30-architecture-review-2.md) A6; [codebase review](reviews/2026-11-13-codebase-review.md) N1, N4.

### 2. Treating what a site file says as what the owner decided

- **Looks like:** a saved password was looked up by project and profile alone, while the host, port and protocol it would be sent to lived in the same shareable `.wforge` (S2). Publish destinations sat in the undoable, versioned document, so an undo could drop Netlify's site ID (A3). An imported `custom.css` was exported with no trust prompt (N1).
- **Why it hurts:** a file that comes back from someone else can redirect the real hosting password or put code in front of visitors.
- **Instead:** trust and secrets live in the app's own data and the keychain, never in the site file. Code from a file the owner didn't write goes behind the trust prompt. Per-site state that must not be undone stays out of the document.
- **Found by:** security review S1, S2, S3; security review 2 S32, S38; architecture review 2 A3; codebase review N1.

### 3. Unbounded work on input from outside

- **Looks like:** a lazy regular expression in the Markdown import took 25 s on 160 KB of unclosed emphasis, on the renderer's main thread (N2). A table was read before the file's structure was checked, so a crafted view froze the main process (S4). A download's size limit was checked after the whole body was in memory (S11). Recursive walkers over untrusted depth threw a `RangeError` that `safeParse` doesn't turn into a validation error (arch 1).
- **Why it hurts:** the app hangs until it is force-quit, and unsaved edits are lost.
- **Instead:** linear scans or a length cap; iterative walkers with a depth cap; limits checked while streaming; structure checks before any read; heavy work in the writer thread or a worker.
- **Found by:** codebase review N2; security review S4, S11, S12; arch 1 (R13, R14); architecture review 2 A5.

### 4. Writing a value into the document without checking it against its field

- **Looks like:** a list edit wrote the value it was given without checking the list's fields, and paste accepted any string for a select, slider or spacing field, so pasting a Section's `gap: "none"` onto Columns stored a value off its scale (A11).
- **Why it hurts:** the invalid value becomes an undo step and is autosaved.
- **Instead:** every new way to write a field value goes through `acceptsFieldValue` (`packages/site-components/src/field-values.ts`), as changes, paste, list edits and field drags do.
- **Found by:** arch 1 (R10); architecture review 2 A11.

### 28. A guard moved onto a helper that walks only child nodes

- **Looks like:** #1991 gave every walk of the page tree one rule for what holds child nodes: `isChildList` in `node-tree.ts`, a non-empty array whose every item is a node. Three walks that guard something were moved onto it with the others:
  - the pipeline's `withCustomCode` (`site-code.ts`), which blanks code the owner hasn't let run (#649);
  - the clipboard's `withoutAdvancedOnly` (`element-clipboard.ts`), which leaves Custom Code out of a paste in Simple mode (#649, S1);
  - `media-usage.ts`, which counts the pictures in use, so the rest can be removed.

  They used to look at every node in every array, item by item. Moved, they skipped an array that also holds something other than nodes, Custom Code and pictures included. The merge review of PR 2233 found the first; the author's review of PR 2235 found the other two.
- **Why it hurts:** the guard fails open. Code nobody allowed is kept, Custom Code reaches a Simple-mode page, or a picture in use is counted as unused and removed. The schema refuses such an array today, so the guard rests on another layer holding, which is [#1](#1-a-guard-on-one-path-and-not-on-its-siblings) again.
- **Instead:** tell a guard from an ordinary walk by what a missed node leads to, not by what the walk does. Counting can be either: media-usage counts, and it's a guard. If missing a node is unsafe or can't be undone, the walk is a guard: untrusted content gets through, something is removed, or a limit is passed for good. A guard keeps its own walk:
  - item by item over every array, whatever else it holds (`Array.isArray(value)`, then `isNodeDoc` on each item);
  - with a comment saying why it doesn't use the shared rule;
  - with a test of an array that mixes a node with something else.

  Any other walk uses the shared rule: it misses nothing a valid site has. The borderline case is add-items' slot limit in `accepts`, which refuses an element a full slot can't take. A limit it missed would be passed, but in the design only: Layers shows it and Undo takes it back. So it stays on the shared rule (coordinator, 9 Dec 2026).

  `node-tree.ts`' module comment names these walkers as left out on purpose.
- **Found by:** merge review of PR 2233 (`site-code.ts`); author's review of PR 2235 (`element-clipboard.ts`, `media-usage.ts`), 9 Dec 2026.

## Structure

### 5. The same rule written again instead of imported

- **Looks like:** six copies of "how an element is named", with different handling of an empty name. Five value-equality helpers with different meanings (A18). Three abortable sleeps, one rejecting and two resolving on abort. Three file-size formatters, so one file showed two sizes in Media and in Site Check.
- **Why it hurts:** a fix lands in one copy and misses the others, and the copies decide things that matter, such as whether an edit becomes an undo step.
- **Instead:** look for the helper first (`elementName`, `sameJson` in `@webforge/model`, `sleep` in `@webforge/publish`, `sha256HexSchema`); if it's missing, add one in the lowest package that can own it. One that only its caller needs can stay beside that caller; the PR that brings a second caller moves it and uses it from both, and never copies it. Don't write it for callers that don't exist yet and aren't planned, as a helper made general ahead of its second use grows options nobody asked for: a piece two open issues need is a foundation issue, built first ([23](#23-a-shared-piece-left-to-whichever-lands-first)). The author's review runs `/simplify`, which looks for this in the diff.
- **Found by:** arch 1 (R10); architecture review 2 A18; codebase review D1, D2; [UI/UX audit](reviews/2026-11-14-ui-ux-audit.md) §9.5.

### 6. A model limit typed again as a number

- **Looks like:** `maxLength={200}` in a dialog and `MAX_NAME_LENGTH = 100` in two files, each repeating a limit the model's schema already sets.
- **Why it hurts:** the form and the schema drift apart, and a value the form accepts fails at the boundary.
- **Instead:** export the limit from `@webforge/model` and use it in the form.
- **Found by:** arch 1 (R10); [extensibility review](reviews/2026-10-24-extensibility-review.md) ext E12.

### 7. Adding a feature by editing a central file

- **Looks like:** `Editor.tsx` calling ten `connect*` and `register*` functions in one effect (ext E1). `startApp` growing into one closure of several hundred lines (A12, M2). The project session gaining a public method, a private twin and a registry entry for each feature (A13).
- **Why it hurts:** every area edits the same files in an order that matters, and a missed teardown (a publish left running through quit) is easy to miss in review.
- **Instead:** the registries in [extending.md](extending.md): an area registers itself and returns its own clean-up; a main feature is a `createXFeature(deps)` listed in the app's features (`main/app-features.ts`: `APP_FEATURE_ORDER` and `appFeatures`).
- **Found by:** arch 1 (R8); extensibility review ext E1; architecture review 2 A12, A13; codebase review codebase E7, M2, M3.

### 8. Logic written inside a React component and tested by rendering it

- **Looks like:** the Edit panel's host held the change, list, gesture and text-session logic, grew from 484 to 882 lines between two reviews, and had a 1,187-line test that reached pure write logic through a rendered component (A10).
- **Why it hurts:** the logic is rebuilt on every render and can only be tested slowly.
- **Instead:** a module with no React in it (`createEditPanelController`), unit-tested directly, and a thin component that binds it.
- **Found by:** arch 1 (R9); architecture review 2 A10.

### 9. A catch-all branch, or a vendor's name standing in for a capability

- **Looks like:** a `switch` on an AI tool's name whose `default:` created a site from a brief, so an unknown tool quietly did that (codebase E1). `kind !== "claude"` used to mean "this client verifies the server" (codebase E3).
- **Why it hurts:** a new case takes the wrong path with no compile error.
- **Instead:** an exhaustive map checked with `satisfies`, and capabilities as named fields on the registry entry (`verifiesServer`, `savesVersionFirst`).
- **Found by:** codebase review codebase E1, E3, E4; architecture review 2 A14.

### 10. Naming a component type outside the catalogue

- **Looks like:** a Site Check rule listing Heading, Hero and Custom Code as the types that write a page's main heading (codebase E5).
- **Why it hurts:** a new section with a main heading needs an edit in another package that nothing points to.
- **Instead:** a flag on the component's definition, carried into the catalogue data, that other packages read.
- **Found by:** codebase review codebase E5; extensibility review §1.

### 11. A Puck or Tiptap selector written outside `puck-dom.ts`

- **Looks like:** `data-puck-component` typed out in seven engine files, a canvas selector in the themes package (A19), and about forty selectors hard-coded across the E2E tests (A20).
- **Why it hurts:** when Puck's markup changes on an upgrade, a feature stops working without any check failing.
- **Instead:** add the selector to `packages/engine/src/puck/puck-dom.ts`, with its assertion in `puck-dom.test.tsx`, and import it, in E2E tests too.
- **Found by:** arch 1 (R8); architecture review 2 A19, A20.

### 12. `JSON.stringify` as an equality test

- **Looks like:** page-list changes detected by comparing `JSON.stringify` output in four files; "differs from the default" decided the same way (A18).
- **Why it hurts:** the order of keys changes the answer, and the answer decides whether an undo step is made.
- **Instead:** compare references where the data is structurally shared, or use `sameJson` from `@webforge/model`.
- **Found by:** arch 1 (R9); architecture review 2 A12, A18.

### 34. A dependency made optional so tests can leave it out

- **Looks like:** `siteWide?` on the Pages panel's actions, the shared-section commands, Apply Look, the style dialog and the theme's edits, each with a branch for its absence: delete the page at once, skip the question, or do nothing. The app always passed it; only tests and stories left it out. The same went for the Add, Layers and Editor's `preferences?`, Layers' `canvas?`, Cut's `confirmSharedCut?` and the start screen's `preferences?` (#2011). In main, every option of `registerProjectHandlers` was optional for tests, so its body had 14 `?.` on things the app always gives (MN10, #2003), and the storage writer had two test-only writers in production files (MN9, #1989).
- **Why it hurts:** the code has a path production never takes, and the tests run that path rather than the real one. A branch that skips a confirmation is anti-pattern 1 waiting for a caller: the next one to leave the dependency out changes every page without asking, and no test fails. Optional parameters also pile up into long positional lists: `registerThemePanel` took 7, 5 of them optional, until it took one deps object.
- **Instead:** make the dependency required, and give tests and stories a fixture from the renderer's `testing/fixtures.ts`, or the theme's from `testing/theme-fixtures.ts`:
  - `siteWideForTest()` agrees at once. `agree: false` refuses, and setting its `agree` answers no, then yes.
  - `themeAsksForTest()` gives what a theme change and _Style this ‹kind›…_ ask with; `ownThemesForTest(listed)` gives My themes; `themePanelDepsForTest()` gives what the Theme tab is registered with.
  - `canvasPointerForTest()` records what it's told to show.
  - `preferencesForTest()` gives the default preferences, with any given over them, and keeps each change in `saved`.
  - `registriesForTest()` gives the registries an area registers into, with those preferences, a `siteWide` and a `canvas`, so a story or a test registers a panel as its area does.
  - A `register…` function's deps have one too: `addPanelOptionsForTest()` for the Add panel, `sitePanelDepsForTest()` and `pagesPanelDepsForTest()` for the Site panel and the Pages actions, `appSettingsDepsForTest()` for the app's parts of Settings.

  A fixture that stories import too stays free of Vitest. A `register…` with more than three parameters takes one deps object: `(registry, session, deps)`, or `(registry, deps)` with no session, its type named beside it (#2011).
- **Checked by:** the Biome plugin `tools/biome/no-optional-site-wide.grit`, in the renderer's app code (tests, test helpers, stories and `testing/` left out). It refuses the common spellings: `siteWide` made optional (a member, method signature, class property or parameter with `?`; a type with `undefined`, `null` or `void` among its top-level members; a default, destructured or not, and `??=`, `||=` and `&&=`); its absence tested (`siteWide` alone as an `if` or a conditional's test, either side of `&&`, `||` or `??`, `Boolean(siteWide)`, `!siteWide`, compared with `undefined`, `null` or `void 0`, or `typeof siteWide` with "undefined"); `siteWide?.`; and `createSiteWideConfirm` called or passed as an argument. Each also at the end of a path (`asks.siteWide`, `useDeps().siteWide`). `shell/area.ts`, which makes the window's, says so in a `biome-ignore`; `shell/SavingFirstNote.tsx`, whose `undefined` means nothing waits, is left out. Any other spelling (a loop's or a `switch`'s test, a comment inside a test, a type alias or `Partial`, a quoted key, a rename) and any other dependency made optional for tests is for review to catch.
- **Found by:** the [code structure review](reviews/2026-12-05-code-structure-review.md) RN10, MN9 and MN10; #2011, #2003 and #1989.

## Truth

### 13. A comment, document or review stating behaviour that no test holds

- **Looks like:** four comments and a README said unused blobs are collected "at open or close", while the function that does it had no caller in the app, so every site file grew without limit (A1). A comment said a VPN's address is never used while the code took any adapter's (S9). A review said a setting was "verified" when no test read it (S15).
- **Why it hurts:** reviewers and later sessions trust the sentence.
- **Instead:** when a comment or document claims a behaviour, add the test that fails without it. When a standard isn't followed, change the code or change the standard.
- **Found by:** architecture review 2 A1, A22; security review S8, S9, S15; security review 2 S39; arch 1 (R17); codebase review codebase E2.

### 14. Code that is tested but that nothing in the app calls

- **Looks like:** the blob collector above (A1); a Netlify sign-in module that only its own test imported, and which saved a token outside the agreed record (S38); a publish-destination schema that was always empty and read by nothing (A3).
- **Why it hurts:** it reads as done, and the next item wires it up as it stands or builds on a shape that fits nothing. knip doesn't flag it, because a test uses it.
- **Instead:** wire it in the same PR, with a test at the caller, or leave it out.
- **Found by:** architecture review 2 A1, A3, A16; security review 2 S38.

### 31. A function put between a doc comment and the function it documents

- **Looks like:** `reasonFaults` added just above `selectFaults` in `dialog-fit.spec.ts`, under `selectFaults`' doc comment (PR 2280); `selectionCount` added the same way under `registerClipboardCommands`' (PR 2303).
- **Why it hurts:** the editor shows the new function's comment, or the old one, on the wrong function, and the documented function shows none; Biome and the type checker pass it.
- **Instead:** add a new function above the doc comment of the one it goes before, or after the end of the function it follows, and read the lines around it once it's placed.
- **Found by:** PR 2280's merge review; PR 2303's author's review.

## What people see

### 15. An action that can't happen and doesn't say why

- **Looks like:** disabled menu items and title-bar buttons with no reason given; a handler that returns quietly on a state it doesn't accept.
- **Why it hurts:** "why can't I click this?" is the most common dead end for someone new, and a click that does nothing looks like a broken app.
- **Instead:** the rule in [standards §4](../spec/03-engineering-standards.md#4-code-style--conventions), _Refusals_ (OL-11): every refusal says why, in words from the catalogue. A command gives its `disabledReason`; a drop or paste that isn't allowed says what is.
- **Found by:** UI/UX audit §3 fix 4, §8.3; [UX/UI review](reviews/2026-11-19-ux-ui-review.md) §5; [UX/UI review of 25 Nov](reviews/2026-11-25-ux-ui-review.md) L1, then #1677; [its verification](reviews/2026-11-29-ux-ui-review-verification.md) (#1714). Four times, so it needs a check ([UI rules](ui-rules.md#6-rules-still-held-by-review-alone)).

### 16. An internal value on screen when a lookup misses

- **Looks like:** Site Check listed "LD5wURuiGOJhw1YE on Home" for an element added since the site opened, because the description fell back to the element's ID (F1). A raw string key shown when a string was missing.
- **Why it hurts:** the person can't tell what to change, just before publishing.
- **Instead:** fall back to the kind's name in words, never an ID or a key, and test with elements added in the same sitting, nested ones and shared sections.
- **Found by:** UX/UI review F1, F15, §5; UI/UX audit §7.5; UX/UI review of 25 Nov M6 (Diagnostics' stored names); its verification (#1718, a language shown as its code, "in en").

### 17. A confirmation, or a red button, for a change Undo reverses

- **Looks like:** one colour change took two dialogs and a red button, while deleting a section asked nothing and showed "Deleted FAQ · Undo" (F4).
- **Why it hurts:** red means danger, and the dialog itself said the change could be undone.
- **Instead:** apply the change and show a toast that says how far it reached and offers Undo (LF-15, M1). Ask first only where [D7](../research/stack/03-undo-redo.md) asks for a change that reaches past the page being edited, such as deleting a page or an image in use, and then not in red. Red is for what can't be undone (T6, #1445). [UI rules §2](ui-rules.md#2-nothing-typed-is-lost) lists what still asks; a new question of that kind is `skippable` (#2543), so the person's _Ask before changes that reach beyond this page_ can turn it off, and its control's “…” follows that preference (T8). An AI app's or the assistant's changes ask under their own decisions, with **Allow** (UA-2, S18; see [AI apps](help/ai-apps.md)).
- **Found by:** UX/UI review F4, F17; UI/UX audit §9.2. **See:** D7, M1 ([#1442](https://github.com/nexustech/webforge/issues/1442)), LF-15 ([#1168](https://github.com/nexustech/webforge/issues/1168)), [#1445](https://github.com/nexustech/webforge/issues/1445), [#2503](https://github.com/nexustech/webforge/issues/2503), [#2543](https://github.com/nexustech/webforge/issues/2543).

### 18. Hand-building a piece of interface that has a shared component

- **Looks like:** raw `<button>` elements beside the shared `Button`; nine hand-written empty states; the warning callout copied three times; a slider that removed the focus outline and put nothing in its place (F12); dialogs exporting their own `Field`.
- **Why it hurts:** the same control looks and behaves differently a few pixels apart, and keyboard users lose their place.
- **Instead:** the `@webforge/editor-ui` component (`Button`, the form engine, `FormDialog`); where one is missing, add it there and use it everywhere.
- **Found by:** UI/UX audit §9.5, §10; UX/UI review F12; extensibility review ext E3, E5.

### 24. Text cut where the window can't be made larger

- **Looks like:** New Site cut a template's name (M7). Settings' logo picker broke a file name inside its extension (L2). Two colours to a row cut their names to "Sur…" in the Edit panel (#1007), and after the fixes for those, the Edit panel still showed "Text alignme…" at 960 × 600 (#1719).
- **Why it hurts:** 960 × 600 is the smallest window, so the person can't make room, and a cut label is one they can't read. Each fix was made for the one label reported, at the size it was reported.
- **Instead:** let the text wrap to a second line, or give its column the width its longest text needs. Check every label of the panel or dialog at 960 × 600 and at 125% text, not the one in the issue. `cutText` (`e2e/app/cut-text.ts`) fails a cut label or a word split across lines; only the Edit panel's labels are checked with it so far ([UI rules](ui-rules.md#6-rules-still-held-by-review-alone)). A select's cut choice is checked in every dialog and panel the dialog-fit specs open (`cutSelects`, its rule 9).
- **Found by:** UX/UI review of 25 Nov M7, L2; its verification (#1719); #1007 before them.

### 25. A control hidden until the pointer is on it

- **Looks like:** a page's "…" button at `opacity-0` until its row was hovered (M5, #1446). The same class on a field group's actions in the Edit panel and on a shown layer's eye in Layers, found after the first was fixed (#1697).
- **Why it hurts:** people who don't point at the row never learn the control is there, and a touch screen has no hover.
- **Instead:** `RowActions` for a row's menu, and `QUIET_CONTROL_CLASSES` for any other quiet control: muted at rest, full strength on hover or focus ([extending.md](extending.md#a-rows-actions)). Search for `opacity-0 group-hover` before adding one.
- **Found by:** UX/UI review of 25 Nov M5; #1697.

### 26. The editor's own marks in a picture of the site

- **Looks like:** a recent site's card on the start screen showed the blue section bar and the spacing grips over the page (F13). After that was fixed, a version's thumbnail in Version History showed the editor's outlines and badges (#1561).
- **Why it hurts:** the picture is how the person recognises their site or picks a version to go back to, and it shows the tool instead.
- **Instead:** a thumbnail, a preview or a version's picture is taken of the page alone, with the editor's outlines, bars, badges and grips off. A new place that takes one uses the way the others do, and its test looks for those marks in the picture ([UI rules](ui-rules.md#8-rules-from-the-earlier-reviews-and-states-not-yet-tested)).
- **Found by:** UX/UI review of 19 Nov F13; #1561.

### 33. A menu item that runs its dialog while the menu is still open

- **Looks like:** a menu item whose `onSelect` runs the command or opens the dialog itself: the title bar's `AppMenu` ran `registry.run(command.id)` there (#2385). The dialog opens with the focus on the menu item, takes that item for what opened it, and the item has gone by the time the dialog closes. So Esc puts the focus on the page, not back where the person was. A dialog with a field loses its focus to the closing menu instead.
- **Why it hurts:** a keyboard or screen-reader user starts again from the top of the window after every dialog opened from a menu, while the same dialog opened by its shortcut gives the focus back (5.5). No check fails it: the dialog opens and closes as it should.
- **Instead:** choose in `onSelect` with editor-ui's `useMenuDialog`, and open the dialog from its `onCloseAutoFocus`, once the menu has closed. Where the menu can run any command, as the title bar's can, give the focus back to what had it as the menu opened before running it. Keep where the focus goes back to with the choice, not in state a later opening can change. And give the menu's root `useMenuDialog`'s `onOpenChange`: a menu opened again while it fades out (#689) never closes, so its choice would wait (#2397). Such a menu is not modal (`modal={false}`), so it closes as the dialog takes the focus; a modal one stays open behind it and takes the focus back as it closes. A menu opened by its `open` prop (a right-click's) hears no opening from Radix: call `onOpenChange(true)` from an effect on its point, new on each right-click, as `PointMenu` and the element menu do.
- **Found by:** the panels' menus, which `useMenuDialog` was written for (PR 390); #2385, the title bar's menus, found trying PR 2380 in the running app.

### 35. An answer that lands in the dialog's next opening

- **Looks like:** a dialog's action sets the dialog's state when main answers, with nothing tying the answer to the opening it was asked in. The person closes the dialog before the answer comes and opens it again, and the answer is drawn there: Publish's late save filled the next form (#2474), and Diagnostics showed "cleared" and the cleared summary in an opening where nothing had been cleared (#2528). Clearing the state as a new opening draws (the old `useEachOpen`) doesn't help, as the answer comes after.
- **Why it hurts:** the dialog says something happened in this opening that didn't, or puts out what this opening read. Every test of one opening passes.
- **Instead:** tie each answer to its opening. A controller with its own store takes a setter from `createGenerations` (`editor/generations.ts`) as its work starts, and ends the generation when its dialog goes; a read whose latest answer wins ends it as each read starts (#2499). Its `replace` sets the whole state, for a store that holds that one value alone. A dialog that keeps the answer in its own state uses `useOpeningState(opened)` (`shell/command-dialog.ts`), whose setter belongs to the opening it was drawn in. The work in main still happens: the person asked for it.
- **The check a reviewer runs:** for each `.then` (or `await`) in a dialog that sets state, ask what happens if the dialog is closed and opened again before it answers. Its test holds the answer, closes and reopens the dialog, then lets it come, and expects nothing from it.
- **Found by:** the author's review of PR 2520 (#2474) and of PR 2527 (#2528); then #2583, the image field's _Add a New Image…_, whose image was placed after its picker had closed, on whatever was selected by then. A field that writes the selected element ties its answer to the picker's opening and to the selection it was asked from (a ref set as the picker opens, as `ImageField` does).
- **Stores and controllers too** (#2581): an answer kept in an area's store shows in a later opening just the same. Start a Site's commands replaced an AI app's brief opened meanwhile, the phone preview's failed run showed in the next opening, and Publish's Test results stayed for good. Each takes a setter as its work starts and ends the generation as its dialog closes or opens again; the Report a Problem dialog, hidden while its screenshot is taken, puts the screenshot in the opening shown when it comes.

### 37. A button whose label changes width as it's pressed

- **Looks like:** a button that says one thing at rest and another while it works or once it's done, each as wide as its own words: `{busy ? t("…ing") : t("…")}` inside a `Button`. AI Apps' Copy buttons narrowed from 154 px to 58 px as they said Copied, and the address beside them wrapped again (#2692). The assistant's held-change card's Apply Changes says Applying… while it applies, so Discard, beside it in a footer laid out from the right, moves sideways as it's pressed (#2717).
- **Why it hurts:** the button shrinks or grows under the pointer, so a second click meant for it lands on its neighbour, and whatever is beside it jumps. Every test of the label passes.
- **Instead:** wrap the label in `RoomFor` from `@webforge/editor-ui`, with the label that isn't shown as its `room`, as `CopyButton` does: the button is then as wide as the longer label, and the room is hidden, so it isn't read out or in a test's `textContent`. A Copy button is `CopyButton` itself. Search for a `Button` whose label is a choice between two strings before adding one.
- **The check:** a story of the button runs `pressKeepsSizes` (`@webforge/editor-ui/stories`) in its play: it presses the button, waits for the new label, and fails if the button or what's round it changed size. It checks only the stories that call it, so a new button that swaps its label needs such a story.
- **Found by:** #2692 (fixed in PR 2711, which added `RoomFor` and `CopyButton`), found in PR 2677's merge review; then #2717, filed from a review on 21 Dec 2026. `RoomFor` is the Box px field's pattern (#1945), moved to editor-ui for its second use.

### 39. Something drawn over the canvas that reaches past the page's edge

- **Looks like:** a grip, bar or badge placed a fixed distance outside an element, measured from the page it's drawn in. Near the page's edge it reaches past it and brings a scrollbar, which narrows the page, which moves what it's measured from. The element's bar flickered between two widths (#1886), a moved spacing grip moved the bar and then itself without end (#1957), and an Image's width grips went back and forth until React stopped them, so adding an Image broke the page at common window sizes (#2840).
- **Why it hurts:** it shows only where the zoom, the window and the page's length line up, so it works on the author's screen and on CI's. Where it doesn't loop, it leaves a scrollbar on a page that has none.
- **Instead:** place it from the room the page has there, with `pageSize` (`packages/engine/src/puck/spacing-handles.tsx`), never the page's scroll size, and draw it inside the edge where there's no room. Before it's measured, it takes none. A cap on repeats hides the loop and keeps the scrollbar.
- **The check:** none for a new one. A test of it at 1366 × 768 on a short page compares the page's scroll width with its client width, as `image.spec.ts` does.
- **Found by:** #1886, #1957 and #2242, then #2840.

## Tests

### 19. Measuring once what the app or the platform settles a moment later

- **Looks like:** the title bar's fit was measured once after a resize, while on Linux the window controls' overlay reports the room for the size before it for a moment (`small-window.spec.ts`, fixed in #1341). The canvas's tooltips were hovered before the canvas was ready (#1125). Theme Studio's accent radio was read while the studio was still laying out (#1277). A point on a new Table's row was picked before the canvas had compiled the Table's styles, so the rows grew under the pointer and left it on the Table's headings (#1350). The element menu's arrow keys were pressed one after another without waiting: Radix moves the focus in a timer after each key, so on a slow macOS runner the presses made before it had moved all aimed at the same next item, and thirty presses never reached the last (#1707). A forced click on the canvas was another, now checked ([Now checked](#now-checked), #2238).
- **Why it hurts:** the test passes on a fast machine and fails at random on a busy CI runner, often on one OS only. Each failure costs a fix and a full re-run, and the merge queue holds every PR behind it: races like these were among the most common causes of the 32% of PR runs that failed in the week of 16 Nov 2026.
- **Instead:** wait for the condition itself, with `expect.poll` or `toPass` around the measurement, never a fixed sleep or a longer timeout. A click on the canvas goes through `clickOnCanvas` (`e2e/app/canvas-click.ts`), which checks both before its forced click; with `settle: false`, for a click that must be made at once, it checks the point only. A failure on one OS only is a real bug until shown otherwise.
- **Motion is off by default (#1493):** every E2E test runs with reduced motion and a sheet that ends each transition and animation at once (`e2e/no-motion.ts`), so a new test doesn't need its own wait for a fade or a slide. What motion doesn't cover still needs a wait: layout settling, timers, a slow renderer, and something that unmounts once its animation ends (a closing dialog, #1478). A test about motion itself turns it back on (`e2e/README.md`).
- **Found by:** #1347's survey of the CI failures of 9–23 Nov 2026; again in #1707 (a key press read before Radix's timer had moved the focus); #2130 and #2219 (a forced canvas click on a moving or covered target); #2340 (`layers-tools.spec.ts` right-clicked the canvas once its heading had text, before its cover had gone. Playwright skips its check that an iframe is its parent's hit target when the iframe sits under a transform, and Puck scales the canvas's root, so the click landed on the cover and no menu opened).

### 20. A poll whose failure doesn't say what it saw

- **Looks like:** `table.spec.ts`'s outline poll returned `true` or `false`. After 30 s on macOS CI, all it said was "Expected: true, Received: false", the trace keeps no measurements, and no run here reproduced it (#1347).
- **Why it hurts:** a failure seen only in CI can't be diagnosed, so it gets a longer timeout instead of a fix.
- **Instead:** poll for a value that says what was measured, such as `"fits"` or the two boxes, and compare it with the one wanted, so the error holds the evidence.
- **Found by:** #1347.

### 21. Taking the first of Puck's outlines as the selected element's

- **Looks like:** `canvas().locator(OVERLAY).first()`, measured or clicked as the selected element's outline or bar. Puck draws an outline, with its bar, for each hovered element as well as the selected one, and keeps them in the order they were first drawn, so the first can be another element's. `table.spec.ts` measured it this way until #1350: with the Table left hovered, its outline came first in some runs, and the test said the row's outline didn't fit. The quick-action tests had found the same thing and pick the selected outline instead (`canvas-chrome.spec.ts`).
- **Why it hurts:** the test checks whichever element was outlined first, so it fails, or passes, for something it doesn't name.
- **Instead:** find the outline by what it's for: `.wf-outline[data-state="selected"]`, or `[data-wf-id="<id>"]` for one element's. To check that nothing else is outlined, count the outlines drawn and say whose each one is.
- **Found by:** #1350.

### 22. Letting a drag go on any drop preview

- **Looks like:** an E2E drag that waits for a drop preview anywhere on the canvas and then lets go. `shared-layout.spec.ts`'s drag of a Heading into the Footer's first column did so, at a point measured once before the drag. The links it aimed at are 44 × 12 px at the canvas's fitted zoom. On a busy Windows runner the preview was still in a zone the pointer had crossed on its way, or never reached the small target, and the test failed with "No drop preview where the drag ends" (PR 1356, then PR 1360). Slowed 3× with CDP CPU throttling it failed almost every time, and at 2× it always passed.
- **Why it hurts:** the drop lands in whichever zone the preview happened to be in, so the test fails at random on a slow runner, or passes having dropped somewhere it doesn't check.
- **Instead:** pass `drag()` the zone the drop is aimed at as `into`. It then lets go only once the preview is inside that zone. Give the point as a function, such as `() => lowerHalf(links)`, so it's measured again at every try. To check a drag is robust, run it with the renderer slowed: `WEBFORGE_E2E_CPU_SLOWDOWN=3` with `--repeat-each 20` (`e2e/README.md`). A miss says where the preview was and which zones were under the pointer, which is how #1393 found a place on the canvas where nothing dropped.
- **Found by:** #1336's review (PR 1360).

### 27. Checking a change at once that's made only after a version is saved

- **Looks like:** a test makes the first change of an opening that asks nothing, then checks its result with a short wait, such as Playwright's own 5 s, which every check had until #3099. That change might be a theme colour, a font, Theme Studio's Use These Colours, or Add to Your Colours. It is made only after Version History has saved a version before it (4.6, `beforeUnaskedChange`), through main. A change confirmed at a site-wide question waits for one too, every time. On a busy runner that save takes over 5 s. `theme.spec.ts` failed this way twice (#1147, #1694). Then `edit-panel.spec.ts`'s TC-3 did on Windows (#1928): its "Brick" radio never showed, **Add to Your Colours** was still disabled, and the title bar still said **Saving…**.
- **Why it hurts:** the test fails at random on a busy runner, usually Windows. Its failure points at the control, not at the save it was waiting for, so it looks like a bug in the change.
- **Instead:** leave the check the wait every one has, 30 s, or give a `toPass` `UNTIL_SAVED` from `e2e/app/budget.ts`. Never shorten the first check after such a change. How long the save takes is a budget's question, not the test's (#1949).
- **Found by:** #1147, #1694 and #1928, from CI.

### 29. An untyped way round the type checker where the typed path works

- **Looks like:**
  - main's IPC tests moving onto `fakeIpc()` (#1981) sent calls that should succeed through `invokeRaw`, which takes any arguments and answers `unknown`. That was two of the themes tests' calls (PR 2259), then about 80 calls across export's, mcp's, publish destinations', failure's, updates' and help's tests (PR 2268).
  - the same holds for an `as` cast over a call's answer, or a raw channel string where a contract entry would do.
- **Why it hurts:** the type checker stops seeing the call. A request the contract would refuse, or an answer read as the wrong shape, compiles and fails only at run time, if a test happens to reach it. Typing PR 2268's calls found:
  - an export request fixture whose read-only arrays the contract doesn't take;
  - a sign-in kind widened to `string`;
  - a list's answer read without checking that it was the success.
- **Instead:** take the typed path (`invoke(<domain>Channels.<method>, …)`, a fixture typed by the request's exported type or the API's `Parameters<…>`, an answer narrowed on its `status`) wherever it compiles. Keep the escape hatch for the case the types refuse on purpose: a request outside the contract, sent to show it refused, which is `invokeRaw`'s one use. Say so beside it. A helper that has to serve both offers a typed call and a separate raw one, never one untyped call for both.
- **Found by:** merge review of PR 2259 (`themes-ipc.test.ts`), 10 Dec 2026; merge review of PR 2268 (six of main's IPC tests), 10 Dec 2026.

### 30. A refusal test that another check would pass too

- **Looks like:** a test says a call from another frame is refused, but sends a request the contract refuses too. Without the sender check, the contract check would still refuse it, and the test would stay green:
  - Version History's untrusted case listed versions for `""`, which isn't a session (PR 2261);
  - project-ipc's untrusted New Site call sent no request at all (PR 2283).

  The same shape the other way round is a request "refused by the contract" sent from a frame nothing trusts.
- **Why it hurts:** the test names one check and rests on two. Removing or breaking the check it names leaves it passing, so it guards nothing.
- **Instead:** make every check but the one the test names pass, so only that one can refuse:
  - an untrusted sender sends a request the contract takes;
  - a request the contract refuses comes from the trusted page.

  Pin the refusal to the error it should be (`IPC_FAILED`, not any error). The same holds for any layered check: a permission test with valid input, a validation test with full permission.
- **Found by:** merge review of PR 2261 (`versions-ipc.test.ts`), 10 Dec 2026; merge review of PR 2283 (`project-ipc.test.ts`), 10 Dec 2026; merge review of PR 2293 (`product-files.test.ts`: a walk test that the rule's own patterns passed, whether or not the walk skipped `node_modules`), 10 Dec 2026.

### 32. A call moved to a new record loses its contract-kit checks

- **Looks like:** an IPC call moves out of its domain's record into a record of its own (`helpWindowChannels`, `mediaInternalChannels`), and nobody adds `describeChannels(…)` for the new record. The domain's contract test still runs for the record it names, so nothing fails, but the moved call's arguments (one too many, a wrong type, a value over its cap) are no longer checked.
- **Why it hurts:** the calls that move are the ones that differ: the Help window's, the less trusted window; a dropped file's paths. They lose the checks that matter most, silently.
- **Instead:** a new record of calls gets its own `describeChannels` in its domain's contract test, beside the record it came from. `apps/desktop/src/contract-checks.test.ts` checks it: every record listed in `ipcDomains`, `windowChannels` or `internalChannels` must be named in some `describeChannels` block, or it fails, naming the record.
- **Found by:** merge review of PR 2330 (`help.test.ts`: `helpWindowChannels`), 11 Dec 2026; merge review of PR 2337 (`media.test.ts`: `mediaInternalChannels`), 11 Dec 2026.

### 36. Clicking a question's answer before the question is ready

- **Looks like:** an E2E test opens a question (an alert dialog: Delete Page's, Switch Theme's, an AI app's Allow) and clicks its answer at once. Twice on Windows CI the click reached the button, took about 100 ms and threw nothing, but ran no handler, and the question stayed open:
  - `pages.spec.ts`'s _Delete Page_ (#2216);
  - dialog-fit's _Confirm: delete a blog_ (#2598).

  About 40 clicks in e2e did the same. Several also counted what the answer removed while the question was still open. The window behind a question is hidden from the accessibility tree, so that count reads 0 whether or not anything went.
- **Why it hurts:** the test fails at random on a slow runner, and its failure names the next step, not the lost click. A count made behind an open question passes even if the answer did nothing.
- **Instead:** answer it with `answerQuestion(question, answer, what)` from `e2e/app/questions.ts`. It waits for the question to be ready (taking the pointer, which Radix gives it a render after turning pointer events off for the window, and with the focus inside it where it has a Cancel), then clicks, then waits for the question to go with `expectGone`, which says what kept it. Anything clicked in the question before the answer (its _Don't ask again_ box) waits for `questionReady` first.
- **Not yet checked:** a syntax rule can't follow a question kept in a variable or a helper, which is how most are found. #2600 gives `questions.ts` every alert dialog lookup, with `answer()` the only way to click, and a Grit rule refusing `"alertdialog"` anywhere else.
- **Found by:** #2216's investigation, 9 Dec 2026; #2598's, 17 Dec 2026.

### 38. A library's timer that outlives its test file

- **Looks like:** a library starts a timer as its component mounts or closes and doesn't clear it as the component unmounts, and a test ends within the timer's delay. The timer fires after the test environment's teardown, its `setState` reaches React, React reads `window.event`, and with no `window` the run fails on an uncaught `ReferenceError: window is not defined`, though every test passed:
  - Sonner's 200 ms removal timer after a toast closed (#1477);
  - Puck's 500 ms loader timer, started as its canvas mounts (#2781). Five test files waited 600 ms in an `afterAll` for it; `rich-text-library.test.tsx` didn't, and failed in CI.
- **Why it hurts:** it fails only when the timer fires in the moments between the teardown and the worker's end, so it passes on a re-run, names a library's file rather than the test, and looks like noise. A wait in each test file is a copy every new file has to remember.
- **Instead:** clear the timer where it starts. In a library, that's a patch (`patches/`, with a contract test that fails without it, as `patch-contract.test.tsx`'s item 13 does for Puck's). Where the library isn't patched for it, one shared end-of-test wait, as `settleToasts` is for Sonner's (#1487; the patch in `patches/` is for something else), not one in each file. To find one, record the timers a test starts with a `setTimeout` wrapper and see what is pending when the file ends, as #2781's investigation did: `vitest run --detectAsyncLeaks` finds some, but not a timer started in a React effect, whose stack doesn't pass through the test file.
- **Not yet checked:** a check of every pending timer would have to wrap `setTimeout` in every test, and most timers left at a file's end are harmless (#1487's comment of 23 Dec 2026 gives the reasons).
- **Found by:** #1477, 26 Nov 2026; #2781, 23 Dec 2026.

### 40. A test that passes by finding nothing

- **Looks like:** a test looks through a set of things for a fault, and passes when the set is empty or nothing was measured, because it only fails on a fault it finds:
  - the title bar's round of the dialog-fit specs swallowed an error in a poll's `catch`, so a width whose bar was never measured passed (PR 2986);
  - the export's walk of text on Backgrounds drew carousels with no slides, so their arrows never showed and were never read (PR 2998);
  - a guard over every kind of section asked `type !== "TurningCards" || …`, true of every other kind, so it would have gone on passing if the walk stopped yielding the one it was written for (PR 2972).
- **Why it hurts:** it's green on the day it's written and stays green when the thing it guards breaks, or leaves the page. Nothing in the run says that it looked at nothing.
- **Instead:** assert that there was something to look at, before asserting that it's right: the count, the names, or the one example by name. Start a measurement as "wasn't measured", so an error or a time-out is a fault with its reason, and never swallow an error in a poll. Then take the fix out and see the test fail (`CLAUDE.md`, _The author's review_). Beside it, [#30](#30-a-refusal-test-that-another-check-would-pass-too): a test that passes for another reason.
- **Found by:** the merge reviews of PR 2972 and PR 2986 and the work on PR 2998, 27 Dec 2026.

### 41. A fault in a committed screenshot that nobody looked at

- **Looks like:** a story's screenshot shows a fault, and it's committed as the picture to compare with, so the visual check passes for as long as the fault stays. The photo beside a long quote in Testimonials is an oval in `site-components-testimonials--photo-beside-each-quote--light--desktop.png` (#3034, since #387).
- **Why it hurts:** a screenshot test says that nothing changed, not that it's right. Once the fault is in the picture, the check protects it, and a later fix looks like the regression.
- **Instead:** open each new or changed screenshot and look at it before committing it, at its full size: shapes, cut text, what overlaps, what's missing. Give the story content that would show a fault (a long quote, more items than fit), as short text hides one: Team's _List_ has the same cause, and its story doesn't show it.
- **Found by:** the coordinating session, 28 Dec 2026 (#3034).

## Planning

### 23. A shared piece left to "whichever lands first"

- **Looks like:** an issue whose `Depends on` says a piece another open issue also needs is built by whichever lands first, or whichever is built second uses what the first made. Four v1.1 issues said it of a small line of text (#1585, #1586, #1591, #1609), and four of card colours and a card's own surface for Site Check (#1571, #1574, #1592, #1593); both now depend on foundation issues (#1640, #1641), as do a picture in a list item (#1642), forms found by what they collect (#1643) and the Carousel's frame and pause button (#1646). The Image's and the Gallery's link on a picture (#1541, #1531) said it too, until #1541 was made to build it first for both (28 Nov 2026).
- **Why it hurts:** with three streams working at once, two can build the piece at the same time, or the first builds it in a shape only it needs and the second reworks it. It's the same mistake as [#18](#18-hand-building-a-piece-of-interface-that-has-a-shared-component), made before any code is written.
- **Instead:** a small foundation issue that both depend on, its days taken out of theirs, planned with every user in view and built first (`CLAUDE.md`, _Working the plan_). `/plan-next` groups a block's items by the pieces they'd change and proposes the foundations.
- **Found by:** the review of the v1.1 issues for shared pieces, 28 Nov 2026; then #1541 and #1531 in the sweep of the streams' queues the same day.

## Now checked

These were found by reviews too, and a check now catches each. They are listed so nobody adds them above.

| Mistake                                                                                                                                                                        | Checked by                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A cast to a branded ID (`as PageId`) or to `keyof SiteDoc`, anywhere in the cast's type (#2482), or a key cast to `never` to index a record (`site.media[id as never]`, #1968) | The Biome plugin `tools/biome/no-branded-id-cast.grit`. Gets past it: `as keyof typeof site.pages` (#2498), an alias (`type Site = SiteDoc`, then `as keyof Site["pages"]`) and a wrapper (`as keyof Readonly<SiteDoc["pages"]>`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| The browser's `title` in place of the shared tooltip                                                                                                                           | `pnpm ui-strings`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| An IPC channel that touches the site without naming its session                                                                                                                | `apps/desktop/src/shared/ipc-sessions.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `console` in app code                                                                                                                                                          | Biome's `noConsole`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Manual memoisation, or a write to a ref or state while rendering                                                                                                               | `pnpm react-compiler`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| One renderer area importing another's files, and import cycles                                                                                                                 | dependency-cruiser's area rules and `tools/src/check-area-cycles.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| A panel without a story                                                                                                                                                        | `tools/src/panel-stories.test.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `t()` called with the wrong parameters                                                                                                                                         | The type checker (typed parameters in `@webforge/i18n`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| A scroll area in a dialog that isn't positioned (#1535)                                                                                                                        | the dialog-fit specs' rules 3 and 4; `TabsContent`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| A click with Playwright's `force: true` in an E2E test, which skips the checks that it hits its target and that the target holds still (#2130, #2219)                          | The Biome plugin `tools/biome/no-forced-click.grit`, for `force: true` written in a click's, double click's or tap's options (not options passed in a variable, nor a forced hover or check); `clickOnCanvas` makes the canvas's forced click                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| The editor's side panels found in an E2E test by their names, `page.getByRole("region", { name: LEFT_PANELS })`, in about 40 places (#2441, PR 2439's review)                  | The Biome plugin `tools/biome/no-inline-side-panels.grit`, over `e2e`: `LEFT_PANELS`, `RIGHT_PANELS` (an aliased import or a re-export too), and "Left panels" or "Right panels" in a string, template or regex; a string that is only a panel's name in any case ("left panels"), as Playwright ignores a name's case, and a regex in any case only with its `i` flag (#2456), so `/^Hide Right Panels$/i` is refused too. The Panels menu's own item, named exactly "Left Panels" or "Right Panels", is refused as well: find it with a case-sensitive regex, `{ name: /^Left Panels/ }`. A test takes the panels from `editor(page)`, or `sidePanels(page)` (`e2e/app/side-panels.ts`). A test's title or step is refused only when it holds "Left panels" or "Right panels" as written, case and all: reword it, or keep it with a `biome-ignore` that says why. Gets past it: a concatenated string (`"Left" + " panels"`), a part of the name ("left panel"), a regex that spells the space or the words otherwise (`/Left\s+panels/`), the constants by bracket (`sel["RIGHT_PANELS"]`), a quoted re-export name, `export * from` and `export { type RIGHT_PANELS }` |
| An E2E test setting the interface's zoom with `prefs.set({ interfaceZoom })`, which main applies but the editor never hears of, so it draws as at 100% (#2256, #2274)          | The Biome plugin `tools/biome/no-interface-zoom-pref.grit`, for `interfaceZoom` written in the change given to a `prefs` object's `set()`; `sizeWindow`'s `zoom` (`e2e/app/fits.ts`) presses View's keys                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `window.close()` from the page, in a test or the app, which Electron answers by destroying the window with no `close` event, so main's last save never runs (#2433)            | The Biome plugin `tools/biome/no-page-window-close.grit`, over `e2e`, the renderer, the preload, `editor-ui`, the engine and `commands`; a test closes the app with `prepareCloseAsAPerson` or `closeAsAPerson` (`e2e/cdp-app.ts`), or with `BrowserWindow.close()` in main. It can't see types: a local named `top`, `parent` or `self` with a `close()`, or a member in parentheses that names one (`(o.window).close()`), is refused too (rename it, or drop the parentheses), and an alias or `window["close"]()` gets past it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Webforge's fixed list of components (`siteLibrary`, `CATALOGUE`) read in app code, where the site's list, which can hold its own components, belongs (#2158)                   | The Biome plugin `tools/biome/no-fixed-component-list.grit`, over app code and the core packages (tests, test helpers, stories and the modules that make the lists left out). It refuses a static import or re-export naming either, renamed too; a dynamic one that takes either (`const` or `var`, `(await import(…)).CATALOGUE`, a `.then(…)` callback naming it); and the whole module, static or dynamic (`import * as m`, `const m = await import(…)`). It doesn't match a `let` declaration, or a module handed on whole from a `.then(…)` callback: review catches those. The usage summary, Diagnostics, main's publish gate and the MCP resource with no site open say why in a `biome-ignore`. A list passed on from one of those is for review to catch.                                                                                                                                                                                                                                                                                                                                                                                                        |

A scroll area that isn't positioned lets a child placed absolutely, such as a visually hidden input, sit against something outside it, so the dialog scrolls as well as the list. It was found three times: #1437 in Settings, #1443 in Page Settings and #1535 in Theme Studio. editor-ui's `TabsContent` is now positioned (`relative`), so a tab that scrolls holds its children, and the dialog-fit specs fail any dialog that scrolls itself (rule 4) or sideways (rule 3).
