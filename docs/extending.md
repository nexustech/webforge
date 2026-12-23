# Extending the editor

The editor is put together from **areas**: folders under `apps/desktop/src/renderer/` (`site/`, `layers/`, `media/`…), each adding panels, commands, toolbars or connections to the canvas through a few registries. This page says where each kind of addition goes, how it's registered, and what checks it. It comes from plan item 2.20 (#322) and the extensibility review in `docs/reviews/`.

A site component (a Hero, a Heading) is a different thing: it's what people place on their pages, and [docs/components.md](components.md) is its guide.

Before writing either, read [docs/anti-patterns.md](anti-patterns.md): the mistakes reviews keep finding here that no check catches.

## Starting one: `pnpm scaffold`

```bash
pnpm scaffold area Bookings
```

| What            | Command                                                      | Writes and registers                                                                                                                                                                                                                       |
| --------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| An area         | `pnpm scaffold area <Name> [--window]`                       | `renderer/<name>/area.ts` and its test, listed in the composition root; its strings file; a help page, in Help's contents, and a **?** topic                                                                                               |
| A panel         | `pnpm scaffold panel <Name> [--area <folder>] [--window]`    | the panel, its `register…Panel`, a `panelStory()` story and a test; an area for it, listed; its strings; its area's help page (written if it isn't there), and a **?** topic for its **?** button                                          |
| Commands        | `pnpm scaffold commands <Name> [--area <folder>] [--window]` | `register…Commands` with one command, and a test; an area for it, listed; its strings                                                                                                                                                      |
| A kind of field | `pnpm scaffold field-kind <Name>`                            | `fields/<kind>/` (renderer, registration, story, test), and the kind in all nine places it touches, storing a string                                                                                                                       |
| An IPC domain   | `pnpm scaffold ipc-domain <Name> --site` or `--app "<why>"`  | the contract with one call, keyed by method, and its contract test; main's handler and its test, in a folder of their own; each registered, the API derived and listed in the preload, and the call listed as the open site's or the app's |

What it writes passes `pnpm check` as it is; then make it what it should be. A panel or commands go in the folder `--area` names, or without it the name's own (`pnpm scaffold panel Notes` makes `renderer/notes/`). `--window` registers the area with the window rather than the editor (see [Two lists](#two-lists-the-editors-and-the-windows)). It refuses a name, folder, file, string key or **?** topic that's taken, and writes nothing when it refuses. An area's or a panel's help page (`docs/help/<name>.md`) is a heading and a line to write in the app's words, as `docs/help/README.md` says, and its line in that README's contents (HP-4). 2.19's `pnpm new-component` does the same for site components.

## Areas and the composition root

Each area exports its registrations from an `area.ts` next to its code (2.20, B1):

```ts
import type { Area, EditorContext } from "../editor/areas.js";
import { registerBookingsPanel } from "./register-bookings-panel.js";

/** The Bookings panel. */
export const bookingsPanelArea: Area<EditorContext> = {
  id: "bookingsPanel",
  register: ({ panels, session }) => registerBookingsPanel(panels, session),
};
```

- **`register(ctx)` returns how to remove what it registered.** `connectAreas(areas, ctx, services)` registers a list in order, each area with its `use` of the window's services, and removes it in reverse.
- **An area is declared only in its folder's `area.ts`** (#2012), and the composition root imports each from `./<folder>/area.js`. What it does stays in the file that does it, and `area.ts` names it: `start/area.ts` declares Close Site, Save a Copy as ZIP, the kept copy and the startup notices, whose work is `start/close-site.ts`', `connectKeptCopy` and the like. A Biome plugin, `tools/biome/area-in-area-file.grit`, fails the lint at an `Area<…>` declared anywhere else in the renderer, tests and stories aside. The start screen's own `ShellArea`s (`shellArea`, `siteCommandsArea`) are declared where `start-areas.ts` takes them without the editor (#896).
- **The composition root,** `renderer/areas.ts`, lists every area in order. Menus, the command box and each panel slot list what is registered in the order it registers, so an area's place in its list is its place there.
- **Where an area's files live:** in its folder, beside its `area.ts`. The selected element's own toolbars (Heading, List, Header, Columns, Footer) are `toolbars/`; the Undo History panel is `undo-history/`. `editor/` keeps the editor's session, the canvas and the area framework, with what several areas share (#2012). The Edit panel's host, its fields and the CSS tab are `editor/editing/`, not `edit-panel/`: Theme draws them too (the Style dialog and the studio's components), and `edit-panel/area.tsx` uses Theme's index, so in an area of their own the two areas would need each other (`check-area-cycles.ts`). `edit-panel/` keeps the area that places them in the window.
- **The context** (`editor/areas.ts`) holds what an area registers into and works on:
  - every context: `api`, `session`, `commands`, `panels`, `preferences`, and `use` for the services;
  - the editor's: `toolbars`, `engine`, `compileCss` (`api`'s, the one way the site's CSS is compiled: a test fakes `api`), `editPreviews`, `imagePicks` (the Edit panel's image picker, opened from the canvas), `dialogs` (`pickImage`, which opens it), and `overlays` (what the area draws over the canvas: see [Editor overlays](#editor-overlays));
  - the window's: its basics only, `settings`, `windowDialogs`, `info` (the app's name and version) and `siteUiState` (the open site's UI state when the window opened). `api`, `commands`, `windowDialogs` and `info` are `ShellContext` (`shell/shell-context.ts`, #2007): what the shell's own areas need, which the start screen can give too (#2008).
  - State areas share, in either list, is a **service** (#984, #2006), never a new field on the context, a prop of `Editor` or a line in `App.tsx`. See [Services](#services).
  - `SiteWide`, the question before what changes more than the page shown (D7), has `setBeforeSiteWideAction(hook)`: the hook runs before an action that changes every page, once the person has agreed or the question was skipped (#2543), as 4.6's automatic version before a site-wide action does. Each `SiteWideAction` says whether it's `skippable`: one Undo brings back, which the person's _Ask before changes that reach beyond this page_ may skip (never a red one, nor an AI app's). A skipped question's change is made at once, and `onSkipped` tells who announces it.
- **Even the editor's own panels are areas** (#668): Undo and Redo with Undo History (`undo-history/`) and the Edit panel (`edit-panel/`) head `EDITOR_AREAS`, so `Editor.tsx` registers nothing by hand.
- **Main only through `ctx.api`** (#668): an area never reads `window.webforge`. It passes `ctx.api.<domain>` (or a call of it) to what it registers, as the Media panel gets `ctx.api.media`. `App` takes the API as one prop, `api`, which is `window.webforge` in the app, and gives the same object to both lists; it is fixed for the window's life. A new call needs no new prop or context field: add it to its IPC domain, and the area calls it.
- **The site's components** (#2158) can change while the site is open: a site's own join Webforge's (ADR 0028). Read `session.library` when called, or follow `session.components` (`useComponents(session)` in a component); never keep it. What reads them as data takes `session.catalogue()`, never `CATALOGUE`. The usage summary and Diagnostics name Webforge's own only, as a site's own component is the person's content.
- **The canvas engine** is there only while the editor has one mounted. Use `ctx.engine.whileMounted(({ engine, connection }) => connect…)`: it connects to each engine as it mounts and undoes that as the engine goes. Flush the canvas's pending edit with `ctx.engine.flush()` before a command changes the document.
- **Design or Content mode:** follow it with `followLayoutLock(ctx.preferences, (locked) => …)` (`shell/preferences-store.ts`). Never hold a ref for someone else to call.
- **A build of the site** (Export, and Publish and Republish from 4.5) composes `editor/build-flow.ts` (#668): `gateOnSiteCheck(site, mode, …)` stops it on a _Must fix_ in that mode and shows Site Check; `runWithProgress(…)` runs it with its progress in a toast whose Cancel button stops it.
- **An area with more to do than register** keeps it in a controller, `create…Controller(deps)` returning its `state`, its actions and `dispose`, tested without React, as Publish's is (`publish/publish-controller.ts`, #2007): the area then only registers what draws it and the commands. What a controller reads from main is a `Loaded<T>` in its state (`editor/loaded.ts`): loading, ready with its value, or failed. Work it starts that may answer after the dialog has gone, or after a newer read, sets the state through `createGenerations(state)` (`editor/generations.ts`): a `setter()` taken as the work starts sets nothing once `end()` has been called, as Publish's destinations and AI Apps' pairing state do.

### Services

What one area keeps and others use, such as the year of the last publish, is a service: a token in `editor/window-services.ts`, typed by its value, that one area provides and others use, in either list (#2006).

```ts
// editor/window-services.ts: in editor/, so any area imports it without importing another area.
export const PublishedYear = defineService<StoreApi<number | undefined>>("publishedYear");

// publish/area.ts: made once, before any area registers, from the window's basics.
export const publishArea: Area<WindowContext> = {
  id: "publish",
  provides: [provide(PublishedYear, ({ siteUiState }: WindowContext) => createStore(…))],
  register: ({ use }) => { const publishedYear = use(PublishedYear); … },
};

// site/area.ts
export const pageCommandsArea: Area<WindowContext> = {
  id: "pageCommands",
  uses: [PublishedYear],
  register: ({ use }) => { … use(PublishedYear).getState() … },
};
```

- **`App` makes every service once, with `createWindowServices(windowContext)` (`renderer/areas.ts`: both lists' services),** before either list registers, a service another uses first (a provider's `make` may `use` the services its area lists). It lives as long as the window, which loads again for another site, so a service's state is the open site's. Making one has no side effect: an area subscribes, listens or calls main when it registers.
- **A service is made from the window's context, in either list,** so an editor area's service can't reach the canvas engine, which comes and goes (`editor/areas.test.ts` holds that by its types). Connect to the engine in `register`, with `ctx.engine.whileMounted`.
- **`App` and `Editor` list the services they read themselves, as an area does** (`APP_SERVICES` in `renderer/areas.ts`, `EDITOR_SERVICES` in `editor/window-services.ts`), and read them through `services.forArea(…)`: `App` gives `Editor` the set as one prop, `services`. The composition root's check covers their lists too.
- **It throws before any area registers** on a service no area provides, one provided twice, or providers that use each other in a cycle; `use` throws on a service the area doesn't list in `uses` (or `provides`). The composition root's test (`editor/areas.test.ts`) checks both lists, and App's and Editor's own reads, together with `checkServices`, so a missing provider fails a unit test, not the window.
- **The services now:**
  - Publish provides `PublishedYear`, `OnNetlify` (whether the site has a Netlify destination) and `Publishing` (Version History's republish requests);
  - Code trust provides `TrustedCode` (#649: asks before the site's code runs);
  - Site provides `PageSettings`; Version History provides `VersionHistory`;
  - Site Check provides `SiteCheckIgnored` and `SiteCheckToFix`; onboarding provides `TipPlaces` and `TourShowing`;
  - the shell provides `SiteWide` (D7), `AskingFirst` (the person's _Ask before changes…_: whether a covered control asks, the question's _Don't ask me again_, and `skip(reach)` for a panel's own question it skips, #2543) and `CanvasView` (the canvas toolbar's readout); Theme provides `OwnThemes` (My themes, 2.23); the editor's canvas areas provide `CanvasPointer` (what a panel points at on the canvas, which Layers uses) and keep `CanvasView` in step with each engine; Add provides `SectionPreviews` (UX-10); shared sections provide `SharedSectionNamingRequest`; the element menu provides `LayerRenaming`.
- **`TipPlaces`,** the first-time tips (OB-4): `use(TipPlaces).reached("export")` says the person has reached a tip's place, and the onboarding area shows it if it's the first time. A tip that follows a dialog is reached once the dialog has closed (`whenClosed` in `editor/first-tips.ts`); a new tip adds its id to `TipId`, its strings and, if it points at something, an anchor in `onboarding/tips.ts`.
- **In a test** that registers one area alone, give its services with `servicesForTest([PublishedYear, store], …)` (`testing/services.ts`). A test that draws `Editor` without the window takes `windowServicesForTest({ api, session, commands, panels })` (`testing/window-services.ts`): the real lists' services, as `App` makes them.

### Two lists: the editor's and the window's

`EDITOR_AREAS` is connected by `Editor` as its canvas mounts; `WINDOW_AREAS` by `App`; `START_AREAS` (`start-areas.ts`) by the start screen, the same objects for what both windows have: the Help menu's items, the site commands with Open Recent, AI apps and Settings (#2008). Each window gives them a `StartContext`, with `siteOpen` saying which it is, and its recent sites. Both use the one set of services `App` made first. React runs a child's effects before its parent's, so the Edit menu's commands (all the editor's) come after Undo and Redo. An area needing the canvas engine, or drawing an overlay, goes in `EDITOR_AREAS`; one adding to the File, View or Help menus usually belongs in `WINDOW_AREAS`. The window's context is made once, so its areas register once and a panel keeps what it shows. App registers no command and draws no dialog of the shell's (#2007):

- **The Help menu's own items** ({appName} Help and the help pages, About, Open-Source Licences, Keyboard Shortcuts and Diagnostics) are `shellArea` (`shell/shell-area.ts`), a `ShellArea` on `ShellContext` alone. A new Help-menu dialog is one more `register…` call there. Nothing it imports may reach the editor (`renderer-shell-area-no-editor`), so the start screen can take it (#896); an area that needs the preferences, as Report a Problem does (`reportProblemArea`), goes beside it in `shell/area.ts`.
- **View's toggles** (`viewTogglesArea`) are registered once and relabelled with `commands.update` as the preferences change, never registered again from an effect.
- **The panel toggles and Reset Panels** (`panelCommandsArea`) ask the layout through `PanelControls`, a service: `ShellLayout` attaches what it does with `controls.attach(actions)` and says what it shows with `controls.show(state)`, which ticks the commands.

### Boundaries

`pnpm deps` checks them:

- **Another area only through its `index.ts`** (`renderer-areas-through-index`, B2): the index says what an area offers the others; everything else in its folder is its own.
- **No cycles between areas** (`tools/src/check-area-cycles.ts`): two areas needing each other move what both need into `editor/` or `shell/`.
- **`shell/`, `editor/` and `testing/` are what every area builds on,** not areas.
  - `editor/` imports no area (`renderer-editor-imports-no-area`, #379). What two areas share, such as the shared sections' and Layers' commands, the links' changes or the settings registry, lives in `editor/`, or in `@webforge/model` when it is a pure function of the document.
  - `Editor.tsx` too, with no exception: an area registers what the editor draws for it as an overlay (#2006). `editor/`'s tests and stories may use areas, through their `index.ts`.
- **`renderer/testing/` is for tests and stories only** (`renderer-testing-only-in-tests`).
- **The renderer never imports Node or Electron,** and only `packages/engine` imports Puck.

### File names

In the renderer, a file whose main export is a component is named after it, in PascalCase: `versions/VersionHistoryPanel.tsx`. A file for registration or logic is kebab-case, even when it draws a small component of its own: `versions/register-version-history-panel.tsx`, `edit-panel/area.tsx`, `add/section-preview.tsx`. A file's test and story take its name (`register-site-panel.test.tsx`, `register-site-panel.stories.tsx`).

### The start screen's code

The start screen draws without the editor's code (#896): `main.tsx` loads `editor-start.tsx`, and with it `App`, with `import()` when a site is open, and on the start screen only once it has drawn and the window is idle (`preloadEditorWhenIdle`, #945). A site opened from the start screen reloads the window, which then finds the editor's code compiled already.

- **Taking one thing from an index takes only that.** The bundler leaves out a module of Webforge's own (`apps/desktop/src`, `packages/*/src`) when nothing it exports is used (`tools/src/bundle-side-effects.ts`). So the start screen can take `hexOf` from `fields/index.ts` without every kind of field, and Puck with them.
- **A module that does something when loaded,** beyond what it exports, is listed in `SIDE_EFFECT_MODULES` there, as `shell/form-messages.ts` is; otherwise it is left out wherever nothing it exports is used. The test fails for an import made only to load a module (`import "./x.js";`) that isn't listed.
- **Keep what the start screen needs out of the editor's modules.** A function the start screen takes from a module that imports a panel brings the panel; `recipeName` has a module of its own for that reason. The start screen's first bundle is measured by `e2e/perf/`'s cold-start check.
- **The start screen's first load is held by the built app** (`e2e/app/startup.spec.ts`, #2008): the scripts it asks for before the editor's code stay within a budget, raised only in the diff that needs it, and hold none of the component catalogue's data. Something large the start screen needs only now and then loads when it's used, as Diagnostics' dialog does (`React.lazy`, `shell/diagnostics-command.tsx`).

## Panels

A panel is a tab in one of the window's slots: `left.top`, `left.bottom`, `left.lower`, `right.top`, `right.bottom` or `drawer` (`shell/panels.ts`).

- **Register it** with `panels.register({ id, slot, title: t(…), component, icon?, order?, advancedOnly? })`, from a `register…Panel(panels, session)` function in its area. `order` sorts a slot's tabs, lowest first; ties keep registration order.
- **It has a story,** made with `panelStory()` from `renderer/testing/stories.tsx`, which registers it as the area does and draws it. `tools/src/panel-stories.test.ts` fails for a `register…Panel` without one, and says how to add it.
- **A dialog's story** uses `dialogStory()`.
- **An editor panel** joins the list of panels `Editor.test.tsx` expects, so a panel an area adds by mistake fails it.
- **A new dialog, panel, menu or title bar control joins `CASES` in `e2e/app/dialog-fit/cases.ts`,** with how to open it and the changes of state that can move it (a section switched, an error shown, a choice changed). The dialog-fit specs check it fits the window, below the title bar, at 960 × 600 and 1366 × 768, in Dark and Light and at 125% text, never scrolling sideways or scrolling itself as well as a list inside it, its top still as its content changes (#1433), and with Shift+Tab from its first control and Tab from its last leaving that control, never trapping the keyboard (rule 7, #1650), and with Tab going round it at a person's pace, its tooltips opening, never landing on the dialog itself (rule 8, #1672), and with each select whose choice is cut short showing it whole in a tooltip (rule 9, #2050: use `Select`, which does), and, for a menu, with each item that's off saying why, under it or under the last of its run (rule 10, #2251). Don't take a node out of a dialog as the focus leaves a control (a description, a placeholder): hide it instead, as `WithTooltip` and the styling previews do. Tabs or a choice of options first in a dialog come from `TabsList` and `ToggleGroup`, which already let Shift+Tab out. A title bar control that shows only in some states is made to show before the round's title bar step (`dialog-fit/round.ts`). **A new round** (a window size, appearance or text size) goes in `ROUNDS` (`dialog-fit/rounds.ts`) with a `slug`, and gets a spec file of its own, `e2e/app/dialog-fit/<slug>.spec.ts`, the same two lines as the others (`test(...fitRound(import.meta.filename))`): CI's E2E parts are groups of whole files, so each round is one (#2739). `dialog-fit-checks.spec.ts` fails a round with no file and a file with no round. Give its file a time in `e2e/app-durations.json` on each system, from a run of it or from the rounds it's most like, as `docs/commands.md` says after splitting a spec. A case left out on one system while a fault that comes and goes there is found out is quarantined: `// Quarantined on <system> (#N): …` directly above its `when:` line, which `pnpm quarantines` counts (#2473); a fault the specs expect on every run goes in `KNOWN_FAULTS` instead.

### Work under way

Work that can take over a second says it's going with `Loading` from `@webforge/editor-ui` (#1745, UI rules §8.1), as an empty list says so with `EmptyState`. Give it `busy` while the work goes on, and keep it mounted: it shows a spinner and a line of words once the work has gone on for `LOADING_DELAY_MS` (1 s, the one figure for every busy state), so quicker work shows nothing flash past, and its status is there, empty, from the start, so a screen reader hears the words when they come. Its words are one string from the catalogue, the count in it where it's known ("Adding 3 of 20 pictures…"), and `count` draws the bar. Elsewhere, `useShownAfterDelay(busy)` gives the same delay. A progress notice (`toast.loading`) draws the same spinner through `Toaster`. Work that counts its way through and can be stopped runs through `runWithProgress` (`renderer/editor/build-flow.ts`), as export, publishing and Media's import do: its notice has the count and **Cancel**, and with `after: LOADING_DELAY_MS` it shows only once the work has gone on that long, for work that is often quick. Work that can run over 10 seconds has a way to stop.

A call to main that can fail goes through `callMain(call, { context, failed? })` (`renderer/call-main.ts`, #1971), never a `try` that logs and then says so by hand: it logs the failure once, by `context` and the error's code, and shows `failed` for work the person started and is waiting on. Leave `failed` out only for work nobody waits on (a look in the background, a choice that falls back to its default), and say why beside the call. A message that depends on how far the work got is a function, read when it fails, that mustn't throw (#2077). Something main opens and answers whether it did (a help page, a guide, a licence file) goes through `openThroughMain(call, { context, failed })`: a `false` is said and logged as `AnsweredFalse`, as a failure is. A call that answers a failure as a result rather than throwing throws `new AnsweredFalse(reason)` inside the call, so it's handled the same way; its reasons are `AnsweredFalseCode`'s. An answer that isn't a failure (a read-only site, a window whose site has closed) comes back as the call's result, for the caller to handle, and isn't logged.

A component that reads something from main as it's drawn uses `useLoaded(key, load, { context, failed? })` (`editor/use-loaded.ts`, #2009), not an effect with a flag of its own. It gives a `Loaded<T>`: `loading` as soon as `key` changes, never the last key's answer, then `ready` or `failed`, the failure logged as `callMain` logs it. `key` is a list of values, as an effect's dependencies are; an answer for a key gone sets nothing. Give `undefined` while nothing should be read (a dialog that's closed): it asks nothing and keeps what it read, so a dialog keeps its content as it closes, and the next key reads afresh; anything else draws nothing from it while its key is `undefined`. `failed` is said only while the answer is still wanted. Draw `loading` with `Loading`. A read that keeps showing the last answer while it reads again (a preview redrawn as a theme changes), runs on a timer, or changes a list in place stays an effect of its own.

### A row's actions

A list whose rows have a "…" menu (Pages, the Menu panel, Version History) draws it with `RowActions` from `@webforge/editor-ui` (#1446):

- **Its button is always shown,** muted at rest and full strength while its row is hovered or focused (`QUIET_CONTROL_CLASSES`). Never hide a control until its row is hovered: people who don't point at the row never learn it's there. Any other quiet control on a row takes the same classes.
- **A right-click on the row, or Shift+F10 on it, opens the same items** at the pointer or below the row. The list calls `useRowMenus()` once and gives each row `of(key).onContextMenu` and its `RowActions` `of(key)`; the row needs the `group` class.
- **The items are one render function,** drawn by both menus. Items that open a dialog use `useMenuDialog`, passed whole as `menuDialog`: `RowActions` wires both menus' opening, the right-click's from its point, and their close (#2397).
- **A right-click menu with no "…" button** (an Add panel item, an Edit panel group or field) is a `PointMenu`, given `useRowMenus().of(key)`, whose `onContextMenu` goes on the thing right-clicked. It's the editor's one kind of right-click menu: a `DropdownMenu` opened at a point, which closes as every menu does (#689) and gives the focus back (#1975). There's no Radix `ContextMenu`.
- A menu opened at a point elsewhere (the canvas's element menu) uses `menuPointOf` and `MenuPointTrigger` from the same file.

### A dialog's buttons

Every dialog ends with the same footer (#1444), so the eye learns it once:

- **At the bottom right, in this order:**
  1. other actions;
  2. the way out, **Cancel** or **Close**;
  3. **Back**, in a dialog of steps, so it sits beside the primary it pairs with;
  4. the primary, last.
- **The way out is always the filled grey `secondary`:**
  - `DialogCancel` in a dialog, and the Cancel `ConfirmDialog` draws in a confirmation;
  - `DialogCloseButton` where there's nothing to save.
- **`DialogCancel` never asks.** It calls the dialog's own handler, never Radix's Close, which goes through `onOpenChange` and would ask "Discard your changes?" (#1439).
- **A dialog with nothing to save ends with one Close:** About, Keyboard Shortcuts, Publish, AI Apps.
- **One that finishes a task ends with Done as its primary:** Site Exported, Your Site Is Live.
- **The primary says Save** unless Save would be unclear. The title already names what's saved (Link, Note, a destination). An action keeps its name: Use This, Add Page, Create Site.
- **An answer, not a way out, is the primary.** While You Were Away's **Keep** keeps the AI's changes, so it's the primary, not a Close by another name.
- **A form drawn as a step inside another dialog ends with Back, not Cancel** (`FormPane`, #1456): Publish's destination forms. Back asks "Discard your changes?" first, as Esc does (`useAskBeforeDiscarding`), and Esc or the X close the whole dialog.

`e2e/visual/stories.spec.ts` checks every editor story's footers against this rule (`footerFaults`).

### A confirmation

A question asked before an action is `ConfirmDialog` (`@webforge/editor-ui`, #2009), never one built from `AlertDialog`'s parts:

- **Ask only where UI rules §2 says.** A change Undo reverses is applied with a notice that offers Undo; it asks first only where D7 asks, for a change that reaches past the page being edited.
- **Every word is the caller's:** `title` (the question), `description` (what happens, and whether Undo brings it back: text, or `<p>`s), `confirm` (the action, named in words, never "OK") and `cancel`.
- **It draws Cancel, focused, then the action,** at the right. The action is red only with `destructive`, for what Undo can't bring back (T6, #1445); `e2e/visual/stories.spec.ts` checks that against `CONFIRMATIONS`, where each new confirmation's story goes.
- **`onConfirm` or `onCancel`, never both:** the action calls `onConfirm` alone; Cancel and Esc call `onCancel`; a click outside does nothing. Each closes the dialog by setting `open` false.
- **Also:** `children`, shown under the description (the pictures an AI app's change would show); `alternative`, a quieter second answer before Cancel (_Always allow_); `long`, for a description that can be longer than the window, which then scrolls with the buttons kept in view; and `dontAskAgain`, a tick above the buttons (_Don't ask me again_, #2543), acted on only when the person confirms, for a question the person may turn off.

Only a question that needs more than this is built on `AlertDialog`'s parts. Those there are today, and why: _Discard your changes?_ (`dialog.tsx`) places the focus as it closes; Code Trust and Export's web address have more than a question in them; and deleting one of Theme Studio's own colours that's in use is a choice, not a confirmation, whose **Use That Colour** shows only while there's another colour to use (`Base/AlertDialog`'s story shows one).

### Window dialogs

A dialog an area opens from anywhere (Theme Studio), not from inside one of its panels, is drawn once by the window: `windowDialogs.register({ id, component, close })` from a window area (`shell/window-dialogs.tsx`). Each is drawn inside its own error boundary, whose message closes it through `close` (#1320). A dialog a panel opens for itself stays in that panel.

- **They are drawn in the order they register,** except a question that must sit above any other dialog, whenever either registered: `layer: "top"`, as the site-wide question (`siteWideArea`) has, over Theme Studio (#2007). Never rely on an area's place in its list for this: StrictMode and a hot reload register areas again.

- **Its open state** is a `DialogRequest` (`shell/dialog-request.ts`, #2007): `createDialogRequest<T>()` gives `open(value)`, `close()`, `current()`, and the hook `useOpen()`, which is `{ value }` while it's open and `null` while it's closed. `T` is what it opens with, such as the page and tab Page Settings opens on; a dialog that only opens and closes has none.
- **A dialog its own command opens** takes one call: `registerCommandDialog(ctx, { id, command, render })` (`shell/command-dialog.ts`), where `ctx` is a `CommandDialogContext`, `{ commands, windowDialogs }`. It registers the dialog and the command, whose `run` opens it, and returns one remover. `render({ open, close, onOpenChange, opened })` draws the dialog: pass `onOpenChange` straight to the dialog, and `close` to a Cancel of its own. A dialog that reads something each time it opens keys `useLoaded` on `[opened]`, new each opening, so running its command again while it's open reads again; what an action answers is kept with `useOpeningState(opened)`, so it shows only in the opening it was asked in: one that answers after the dialog was closed says nothing in the next (#2528; anti-pattern 35). Pass a `request` you made to open it from somewhere else too, as AI apps' toast does.
- **A dialog with more state than open or closed** keeps its own store, such as the phone preview's status, Publish's dialogs, Download and bundle's question, the AI apps' media question and their while-away notice, code trust's question, My themes' question, the tour, and Theme Studio's section and the style dialog's scope, which each keeps while closed.

### Editor overlays

What an area draws over or beside the canvas (the element menu, a text's link popover, the assistant's rewrite, the shared section's name dialog) is an overlay: `overlays.register({ id, component })` from an editor area (`editor/editor-overlays.tsx`), whose `component` the editor draws once, with `engine` (the canvas engine while one is mounted, else `null`) and `session`. It draws them in the order they register, with `Editor.tsx` importing none of them (#2006). What opens one from elsewhere is a `DialogRequest` service its area provides, as `SharedSectionNamingRequest` (opened by the Add panel and the shared-section commands) and `LayerRenaming` (opened by F2 and the element menu's Rename) are; the overlay follows it with `useOpen()`. Each overlay is drawn inside its own error boundary (#2007), as a window dialog is: closing its message calls the overlay's `close`, where its area keeps its state, and draws it anew, closed. Once its message has been closed, any further error from that overlay draws nothing until the editor is opened again (the site reopened, or the window reloaded), so a message can't keep coming back (`giveUp`); one with an open state (F2's rename) then does nothing when next opened. Window dialogs draw nothing while closed, so they show their message for each error. The window dialogs and the overlays share `createRegistry` (`editor/registry.ts`).

## Commands

A command is in the command box, and in a menu if it names one (`shell/commands.ts`).

- **Register it** with `registry.register({ id, label: t(…), run, menu?, shortcut?, enabled?, palette?, keywords? })`, from a `register…Commands(registry, …)` function; it returns how to remove it. `registry.update(id, { enabled })` changes it later. A command with `submenu: <id of another command>` is listed in that command's submenu instead of a menu of its own (File › Open Recent), after a separator with `separated: true`; the title bar and macOS's menu bar both draw it. The command box leaves out the item that opens the submenu and lists the submenu's commands, by `paletteLabel` where their menu label needs the submenu's name ("Open Recent: Rosa's Bakery"). A menu's groups, the separators between them and its own submenus (Edit › Style, #1016) are listed in `shell/menu-groups.ts`: put a new Edit command in a group or submenu there, or it comes last, in a group of its own; a submenu item there can have a shorter name, without the submenu's word (Edit › Shared Section › Rename…).
- **Every id is a constant** in `COMMAND_IDS` (`shared/command-ids.ts`, which main reads too; #2002), dotted (`edit.cut`, `site.export`): in the app's source, register and refer to a command by `COMMAND_IDS.cut`, never by its text (a test may name a made id, `page.goto.home`). Ids are typed `CommandId`, so a misspelt one doesn't compile in `register`, `run`, `update`, `useCommand`, the menu groups or the shortcut standard. Ids made from something else belong to a family in `COMMAND_FAMILIES` (`page.goto.<page's id>`); text from outside the code (main's menu bar, a log) is narrowed with `isCommandId`. A test that needs an id that names no command takes `testCommandId()` (`testing/command-ids.ts`), never a cast of its own.
- **The usage summary counts every command** (BD-1): every id in `COMMAND_IDS` but the few in `UNCOUNTED` (`shared/usage.ts`), each family by its name, so a new command is counted as soon as its id is added, and none is missed. No longer counting a command, or adding one to `UNCOUNTED`, is the product owner's decision: `main/usage/usage-commands.test.ts` pins what's counted and what isn't. `pnpm scaffold commands` puts a new command's id in `COMMAND_IDS`, and refuses a name or an id that's there already. For a new area, it also gives Help › Diagnostics… the area's name (`diagnostics.name.commandArea.<area>` in `i18n/en/help.ts`, "A Bookings command"), which names a command it can't find registered (#2382).
- **A change to the site goes through `session.history`** as one undo step with a meaningful label ("Changed Hero button link"), never around it.
- **Shortcuts** follow the standard (Mod for Ctrl or Cmd). Text keeps its own keys while it's being edited (`textKeys`). Keys without Mod are left to a focused field, list or menu, except a function key marked `everywhere` in the standard (F1, F6), which no control types with.
- **Parts of the window:** a new top-level part (a panel column, a bar) carries `data-region` (`REGION_ATTRIBUTE` from `shell/regions.ts`), so F6 and Shift+F6 reach it, in document order.
- **Focus** shows one way (UI rules §8.4, #1734): a control that sets `outline-none` takes `focus-visible:focus-ring` beside it, or `focus-ring-inset` in a list or panel that would clip it (`has-[:focus-visible]:focus-ring` on a card round a hidden input). `pnpm ui-strings` fails an `outline-none` with nothing in its place and any other focus ring or outline; where something else shows the focus (a menu row's highlight), say what with a `// focus: shown by <what>` comment on the line or the two above it. On the canvas, a control of the chrome's own takes the `wf-focus` class.
- **Dialogs** built on editor-ui's `DialogContent` or `AlertDialogContent` give the focus back to what had it when they opened, with or without a trigger; an `onCloseAutoFocus` that prevents the default places it itself.

## Contextual toolbars

The selected element's own controls, in the row under the canvas toolbar (SP-4, `shell/contextual-toolbars.ts`): `toolbars.register({ id, types: ["Heading"], component, inContentMode? })`, in an editor area. A toolbar changing the design shows in Design mode only; `inContentMode` for one changing only what an element says (a List's items).

## Kinds of field

What a component's field is (`text`, `select`, `media`, `link`…) decides how the Edit panel draws it (2.20, B5). `FIELD_KINDS` (`renderer/fields/field-kinds.ts`) lists every kind with the renderer that draws it and that renderer's story. **Its comment is the checklist for a new kind** (#979): the nine places every kind touches, from `FieldDef` to `TYPED` and `EMPTIABLE`, then those some kinds need: its Edit panel group, a file it holds (Media's count and copying), the export's renderer, and the model.

Four tests fail until a kind has all it needs, each saying what to add:

- **Renderer and story:** the renderer's field-kind test (`renderer/fields/field-kinds.test.ts`) checks the kind's renderer and that its story's title exists.
- **Puck:** the engine's every-kind test checks it maps to a Puck field.
- **Type check:** a kind missing from `FIELD_KINDS` doesn't type-check.
- **Files:** `renderer/media/field-kind-files.test.ts` doesn't type-check until a new kind says whether it holds a file, and then checks Media and copying find it.

`pnpm scaffold field-kind` writes a kind storing a string, drawn as a text box, in all nine places; then make it store and draw what it should, and go through the rest of the checklist.

Some kinds belong to no component, so they skip places 1–3, 6 and `FIELD_KINDS`. They need only their `FieldSpecs` entry, their `TYPED` and `EMPTIABLE` entries, and a renderer:

- **The forms' own** (`number`, `time`, `choice`, `multiChoice`, `imageChoice`, `action`), drawn by editor-ui. An `action` is a button that runs its `run` at once and holds no value, so Save keeps nothing for it: Settings › App's _Open AI apps…_ (#752), for a dialog that acts as it's used rather than on Save.
- **The Theme tab's** (`themeColor`, `font`), drawn by the app (`renderer/fields/theme-color/`, `fields/font/`, given to the tab by `themeFieldRenderers`).

The form engine's _Every kind_ story lists every kind, so a new one appears there too.

A colour shown to choose or compare, in a field or anywhere else, is editor-ui's `Swatch` (#1822). It has the raised edge at 3:1 on every surface, a mark for a choice with no colour, and the `data-swatch` that `e2e/visual/control-edges.ts` measures. Don't draw a swatch by hand.

A control the person types in or chooses from is one of editor-ui's form controls (#2000):

- `Input` and `Textarea`;
- `Select`, which takes its choices as data, groups included, and shows a cut choice whole in a tooltip;
- `Checkbox`, whose label is its target.

Each takes its element's props and owns the look, so a field's focus ring, error edge and disabled state stay one. A `className` adds a width; it doesn't restyle the control. `fieldControlClass` isn't for new code: outside editor-ui, Biome fails an import of it, save where `biome.json` says why (#2140). That rule is an override, and an override's `noRestrictedImports` replaces the base list rather than adding to it, so it repeats the base's paths: a path added to the base list is added to the override too.

## Site Check rules

A rule (`packages/site-check`, [ADR 0016](adr/0016-site-check-in-the-renderer.md)) is:

- **a `CheckRule`:** an `id`, a level (`must`, `should` or `tip`), `strictOnPublish` if publishing makes it _Must fix_ (X5), and `check({ site, catalogue })`. Three more flags are optional (`src/types.ts`): `group: "found"` lists it under _Being found_ (3.17, SEO-7); `oneTime` makes it a one-time tip, listed only while it has something to say, whose finding is _Done_ rather than ignored; `drafts` gives it the whole site, draft pages included, where every other rule gets the site as it is published (G37, #864). It returns findings, each with a key that stays the same while the problem lasts (what _Ignore_ remembers) and a place the panel can jump to;
- **listed** in `SITE_CHECK_RULES` (`src/check.ts`), in the panel's order;
- **worded** in `packages/i18n/src/en/siteCheck.ts`: `siteCheck.rule.<id>` for its name, `.pass` for its verdict when nothing is found, and `.fail.one` and `.fail.other` for its verdicts that count;
- **tested** with a site built for it by `testSite` from `@webforge/model/testing` (see _Tests and stories_), and run with `findIn` from `src/test-site.test-helper.ts`.

`eachFieldValue` walks the values of fields of given kinds, as the catalogue describes them. It leaves out hidden elements and shared sections no page holds, as the export does. A one-click fix, if the rule has one, is the app's: `fixFor` in `renderer/site-check/actions.ts`, as one undo step.

## Collections

A collection (a Blog; later a Portfolio or Events) is a set of pages that share its fields and a design drawn above and below each item's own content ([ADR 0025](adr/0025-collections.md)). The model is `packages/model/src/collections.ts`; a new preset is another entry in `COLLECTION_PRESETS` there, with no code paths of its own. A component's fields show an item's values through bindings: see `itemBindable`, `boundText` and `boundImage` in [docs/components.md](components.md#fields).

## The assistant

The built-in assistant ([ADR 0026](adr/0026-assistant.md), 6.9a–d, #870–#873) runs its loop in main and reuses the AI apps' tools; the renderer only shows the conversation. Its panel and review card are in `renderer/assistant/`, and its contract with main is the `assistant` IPC domain (`shared/ipc/assistant.ts`, `main/assistant-ipc.ts`). The ADR fixes that contract: a change to it needs a note to stream A.

## AI tools

Every tool an AI app or the assistant can call is one `ToolDef` (#981, `@webforge/commands`), and nothing else keys on its name. A definition has:

- its name, its kind (`query` or `command`), its zod `input` and its description;
- who answers it (`answeredBy`): main, or the window, for the site open in it;
- whether a version is saved before it (`savesVersionFirst`);
- whether the assistant has it too (`forAssistant`).

The MCP server lists each one with the JSON Schema made from its zod, and the untrusted-site-text line added. It passes the definition with each call, and main routes the call and saves the version by it. Where a new one goes:

- **A query or command of the command layer** goes in `QUERIES` or `COMMANDS` (`packages/commands`): `AI_TOOLS` lists it. A command also has a `summarize`, typed by its input, which adds what it does to a plan's one question (pages added, renamed or removed, elements changed). A command without one fails typecheck.
- **One the window answers itself** goes in `WINDOW_TOOLS` (`apps/desktop/src/shared/ai-tools.ts`), with its handler in `renderer/ai/area.ts`'s `WindowToolHandlers`. One without a handler fails typecheck.
- **One main answers** goes in `MAIN_TOOLS`, with its handler in `mcp-service.ts`'s `MAIN_TOOL_HANDLERS`, which is checked the same way.

`main/ai-apps/__snapshots__/mcp-tools.json.snap` is what `tools/list` gives: a change to a tool shows there, for review.

## AI clients

The kinds of AI app the person can pair in AI apps (4.9, #980), such as Claude Desktop, Claude Code and VS Code, are a registry, so the dialog has no vendor in its code. To add one:

1. **A module in `apps/desktop/src/shared/ai-clients/`** exports an `AiClient`:
   - its `id`, kept as the paired app's kind, so never renamed;
   - whether it `verifiesServer` (checks it's Webforge before it sends anything, as Claude Desktop's extension does; Webforge then names it by that check, and an app that doesn't is named by its own address, `/mcp/<id>`, AIA-19);
   - its label, default name and hint for _Which app?_;
   - and, where it has them, its setup `steps` or `setup` (numbered steps made from its own address), something to `copy` (its address, or a command made from it), an `install` button and what each outcome says, and a `note` on where what it copies goes.

   The dialog shows each part it has, and adds the risk line for an app that doesn't verify the server.
2. **Its entry in `AI_CLIENTS` and `AI_CLIENT_IDS`** (`shared/ai-clients/index.ts`). `AI_CLIENTS`' order is _Which app?_'s.
3. **Its strings under `aiApps.client.<id>.*`.**
4. **If main installs it,** such as by writing a file or opening a link: a module in `apps/desktop/src/main/ai-clients/` with its `ClientInstall`, and its entry in `clientInstalls`. A test checks that main installs exactly the kinds that offer an install.

Nothing else changes: pairing stores the kind, `mcp:install` dispatches by it, and removing an app removes what any install left.

## Templates

The templates New Site offers are the folders of `packages/templates/templates/`: each a `template.json` (the site), an `images.json` (its pictures' sources and licences) and a `thumbnail.png`. Nothing lists them by hand (#983):

- **`pnpm new-template <id> --type <business type>`** writes one from Blank's folder: Home, About and Contact as short skeletons, no pictures. It also adds its name and description to `packages/i18n/src/en/templates.ts` and a row to the templates help page, then regenerates the index. What it writes passes `pnpm check` as it is. Fill in its pages, theme and pictures, and word its strings and its help row.
- **`pnpm template-thumbnails`** draws its thumbnail, in Docker. Until then it has Blank's, which CI's Storybook job finds out of date.
- **`pnpm check:quick`** (or `pnpm check`) writes its export's golden files and its Site Check snapshot the first time it runs: commit them with the template.
- **`packages/templates/src/template-index.ts`** is generated by `pnpm template-index` (`tools/src/build-template-index.ts`). It holds `TEMPLATE_IDS`, in New Site's order (by business type, then Blank), and each template's manifest. A test in the templates package fails when it doesn't match the folders. Run it after renaming or removing a folder too.

## IPC domains

The renderer reaches the main process only through `window.webforge`, the preload's typed API (`shared/webforge-api.ts`), which areas get as `ctx.api`. Each domain is one definition per call (#1987): `pnpm scaffold ipc-domain <Name>` writes all of it.

- **Its contract,** in `shared/ipc/<domain>.ts`: a record of its calls, keyed by the method name its API gives each (`themesChannels.list`). Each entry names its channel (`<domain>:<call>`) and its request and response as zod schemas, which main checks on every call. An entry's JSDoc is the method's.
- **Its contract test,** `shared/ipc/<domain>.test.ts`: `describeChannels("<domain>", <domain>Channels)` runs the contract kit's checks. `contract-checks.test.ts` fails for a record that has none (anti-pattern 32).
- **Listed** in `shared/ipc-contract.ts`' `ipcDomains`, and in `WebforgeApi`.
- **Its API** is `ApiOf<typeof themesChannels>` (`shared/ipc-api.ts`), so there's no interface to write. The preload builds it with `callsOf(callEntry, themesChannels)` in `preload/api.ts`.
- **Main's handlers,** `main/<domain>/<domain>-ipc.ts`, a folder of the domain's own (#2005), or the feature's folder it belongs to (`publish/`, `media/`, `ai-apps/`, `site/`…; `apps/desktop/README.md` lists them and which imports which); a domain older than that keeps its flat `main/<domain>-ipc.ts`: one feature, `<domain>Feature(deps: <Domain>Deps): AppFeature`, whose `register(ipc, isTrustedSender)` calls `registerDomain(ipc, isTrustedSender, themesChannels, impl)` (#2003). What its calls work with is one named `<Domain>Deps`, never positional arguments: each field required but a production-valued seam a test replaces (a clock, a timer's duration, `fetch`), which may keep the default the app relies on (`Date.now`), or none when it needs nothing (`<domain>Feature()`). A deps type older than #2003 keeps its name (`VersionsOptions`, `PostsParts`, `DiagnosticsParts`); a new one is `<Domain>Deps` (`MyThemesDeps` for `myThemesFeature`). A domain's calls-only part is `<domain>Feature` when nothing else has the name, and `<domain>CallsFeature` beside an app-level feature of the domain's own (`mediaCallsFeature`, which `mediaFeature` registers). A feature's tests call its function, `<domain>Feature(deps)` or `<domain>CallsFeature(deps)`, then `.register?.(fake.ipc, trustedSender)`. A calls-only part's deps are `<Domain>CallsDeps` (`MediaCallsDeps`, `UpdatesCallsDeps`), beside the app-level feature's own (`MediaFeatureDeps`, `UpdatesDeps`). A function that makes a feature from the app's parts names its deps after itself (`usageFeatureFor(deps: UsageForDeps)`, `siteFontsOf(deps: SiteFontsOfDeps)`). A group of features that registers its parts, as the site's calls do, builds them as `CallsFeature` (calls only), so a part with a `started`, `site`, `page`, `closing` or `quit`, written in it or typed as an `AppFeature`, fails to compile until it's listed in the app's features itself. A part whose work must end as the editor's page goes is made with its group, not in its `register`, and the group's own `page` calls it: AI apps' requests and briefs (`pageLoading`, `pageGone`) are, as `createExportFeature` makes the exports its `site` hook and its calls share (#2682). `impl` has a handler for each call, so one left out, or of the wrong type, fails to compile. A handler may give back nothing for a call that answers `null`. `registerDomain` refuses a renderer it doesn't trust. The feature is listed last in the app's features, in their order (`main/app-features.ts`'s `APP_FEATURE_ORDER`, #985, #2365): sites' events reach the features in that order. It goes last unless its `closing` must run before another's, as the clipboards' does (#2003). A domain whose handlers live in several files registers each file's entries there, from a part of its record.

A domain with events, or a call with logic of its own, adds them by hand with `DomainApi<typeof xChannels, Extras>`, and its preload builder (`preload/api/<domain>.ts`) spreads `callsOf` and adds them: an extra can't share a name with a generated method, which fails to compile, so a hand-written one can't replace it (`updates`' `onStatus`). A method's array and tuple arguments are readonly to the renderer, as it holds them, an optional or nullable one's too. A window other than the editor has its own calls apart, in `windowChannels` (the Help window's `helpWindowChannels`), registered for that window's page only.

A call that only a hand-written method makes, and isn't a method itself, goes in `internalChannels` (`media`'s `importPaths`, which its `importFiles` makes once the preload has read the files' paths; `project`'s two answers to `app`'s events). A domain whose API is all hand-written, as `ai`'s is (`onRequest` and `onBrief`, which answer main's requests and briefs), keeps all its calls there and isn't in `ipcDomains`. The preload leaves trailing `undefined` arguments out of a request, so an optional argument a caller doesn't have isn't sent. A request's trailing element that takes `undefined` must therefore be `.optional()`, which `ipc-contract.test.ts` checks.

`allChannels` lists every domain's entries, every window's, and the internal calls, for the wire-level checks.

A message main sends a window unasked (a progress, a request to flush) is an **event**: an entry of the domain's `<domain>Events` (`{ channel, args }`, `args` a `z.tuple`), checked `satisfies Record<string, IpcEvent>` (`shared/ipc-event.ts`, #1986), and listed under its domain in `shared/ipc-contract.ts`' `ipcEvents` (#2314). `contract-checks.test.ts` fails on a record of events (one checked `satisfies Record<string, IpcEvent>`) left out of it, or on an entry that isn't its domain's. The `ipc-domain` scaffold writes no events, so a domain that adds them adds the line. Main sends it with `sendEvent(window, <domain>Events.<event>, …args)` (`main/send-event.ts`), which types the arguments by the schema and does nothing without a window. Each preload listens through `createSubscribe(ipcRenderer)` (`preload/api/call.ts`), and a domain's builder with `listen(<domain>Events.<event>, listener)` (`createListen`), which calls the listener with the arguments once they match `args`. One that doesn't match is dropped, and the editor's preload logs it by its channel only, each channel at most once a minute (`logDroppedEvent`, through `app:log-failure` and its cap, #2314); the Help window's, which can't reach that log, drops it unlogged. A Biome plugin, `tools/biome/no-raw-ipc-send.grit`, fails the lint at a raw send elsewhere in main: `send`, `sendToFrame` or `postMessage` on a `webContents` or an IPC event's `sender`, `send` or `postMessage` on a main frame or an event's `senderFrame` (each with or without `?.`), and `event.reply`. It also fails at an `ipcRenderer` listener elsewhere in the preload (`on`, `once`, `addListener`, `prependListener`, `prependOnceListener`). It reads only what's written out, so review still catches the rest: a `webContents` or `ipcRenderer` kept under another name or destructured, a method taken by reference or through `.call` or `.bind`, `ipcRenderer?.on`, a computed method (`["send"]`), and frames reached otherwise (`mainFrame.frames[0]`, `focusedFrame`, `webContents.fromId`).

Two windows call main: the editor's, and the Help window (5.4b, HP-10), whose page has its own preload (`preload/help.ts`, `window.webforgeHelp`). `startApp`'s `isTrustedSender` is the editor's page only. A call for the Help window is registered with `helpWindows.isHelpPage` instead, as `help:open-external` is (`main/help-ipc.ts`), so neither window can make the other's calls.

A **?** that opens Help at a page and heading (5.4b) is a topic in `renderer/help/help-links.json` and a `<HelpButton topic="…" />` where it's drawn; `pnpm help-check` fails on a topic whose page or heading isn't there. A new site component needs a heading on its help page for _Help for This Element_, which `help-check` checks too.

Every domain's calls are registered as a feature. One with work that must stop when its site closes, or finish before Webforge exits, is a fuller feature (`AppFeature` in `main/app-feature.ts`, A12): its `register`, its `site` events (opened, committed, closed, a site a hand-off replaced included), its `page` events (the editor's window loading its page again, or its window or renderer gone: `PageEvents` in `main/window-pages.ts`), its `closing` and its `quit`, made beside its handlers, as `createExportFeature` is, and listed in the app's features (`main/app-features.ts`: its name in `APP_FEATURE_ORDER`, and the feature by that name in `appFeatures`). `startApp` registers each, has the project session tell each as sites open and close, has the editor's window tell each of its page from every window's first load (a feature never watches a window itself, #2682), and has quitting wait for each `quit` once the site has closed.

`closing` is a feature's work as Webforge quits, before the site closes (#2003), such as stopping a server that could still reach the site, or clearing what it put on the clipboard:

- quitting awaits each feature's `closing` one after another, in `APP_FEATURE_ORDER`, so its place in the list sets when it runs;
- each gets at most 2 s, and all of them at most 3 s, however many there are: work before the site closes gets at most 3 s, and doesn't come out of the site's own time to close;
- one that fails or runs out of time is logged by its name in the list, and the next still runs.

An operation on the open site's file is a function of its own module, written on `projectSession.site(sessionId)` (a `SiteStore`, A13), as `site/site-media.ts`, `export/export-choices.ts`, `editor-state.ts` and `site/site-zip.ts` are: `withStore(kind, work, none)` runs it through the store gate, and gives `none` once that opening has gone; only `writerTurn` stores an import. `ProjectSession` itself keeps to opening and closing sites, the gate, the opening's id, and reading and saving the site's documents (`readSite`, `commit`), because every save is checked against the site as last read or saved, which it holds. The operations a call may use are listed once, in `SITE_OPERATIONS` (#2418): `SessionSite` and `forSession` follow from it, but for the four that need more of the session (`current`, `staleReason`, `listVersions` and `readVersionSite`), and `uiState` and `setUiState` hand on to `editor-state.ts`. A write that throws becomes what the renderer is told through `storeFailure`, which logs it by its code only.

A call that reads or changes the open site names the opening of it the page was loaded for, as its first argument (`sessionIdSchema`, the renderer's `siteSession()`; R6, #663). Main reaches the site only through `projectSession.forSession(sessionId)`, so a call that waited for a dialog while a hand-off replaced the site changes nothing in the next one. `shared/ipc-sessions.test.ts` lists every channel, as the site's or another's with the reason, and fails on a new channel until it is listed. `pnpm scaffold ipc-domain` lists its call there: `--site` makes it take the opening first and main refuse a replaced one; `--app "<why>"` gives the reason it needn't. It writes main's handler test on `fakeIpc()` (see _Tests and stories_): a call from the app's page, one from another frame refused, and with `--site` one for a replaced opening refused.

A long-running call (an export; a publish, 4.5) is an operation (A14): the renderer names each one as it starts it, with a new UUID (`operationIdSchema` in `shared/ipc/site.ts`), its progress events come back under that name, and its cancel names it, so cancelling one stops no other. Main keeps the operations under way by that id, and refuses a second one under an id already running.

Never log or store site content, credentials or personal data on the way; secrets stay in the OS keychain.

A job for a utility process (a build, a thumbnail, the canvas's CSS) is a schema in `workerJobSchema` with its outcome's (`shared/export-worker-protocol.ts`), a handler in `worker/export-worker.ts`'s dispatch table, which TypeScript makes list every kind, and a call from main through `createWorkerChannel(start).run(job, { outcome, timeoutMs, signal?, onProgress?, readMedia? })` (`main/worker-channel.ts`, A14). The channel and the worker's dispatch carry each job's id, its cancel, its progress and its reads of the site's bytes, and fail it on a timeout, an exit or anything the worker sends that isn't asked for. `worker/` imports nothing of `main/`; what both need is in `shared/`.

## Strings

No UI text is hard-coded (`pnpm ui-strings` checks): every string goes through `t()` from `@webforge/i18n`, worded from the glossary (`research/product/01-terminology.md`).

- **Each area's strings** are in one file under `packages/i18n/src/en/`, listed in `en.ts`; a test fails on a key in two files. A new area gets its own (`<area>.ts`). The areas from before then share files, which `pnpm scaffold` knows (`STRINGS_FILES` in `tools/src/scaffold/plan.ts`):
  - `panels.ts`: add, element-menu, layers, links, menu, site;
  - `site.ts`: clipboard, code-trust, media, site-settings, start;
  - `canvas.ts`: edit-panel, shared-sections;
  - `shell.ts`: preview, settings, toolbars, undo-history (whose panel title, from before it was an area, is in `panels.ts`);
  - their own: export (`export.ts`), storage (`storage.ts`);
  - none of their own: fields (the colour field's are in `components/shared.ts`), perf.

  The scaffold refuses an area it can't place, rather than starting a second file for it.
- **The site components' strings** (`packages/i18n/src/en/components/`: their fields, starter content and the site's labels) are a catalogue of their own, which main never loads (#1150). Code that uses their keys imports `t`, `template` and `plural` from `@webforge/i18n/components`, whose `t` takes every key; `@webforge/i18n`'s takes the app's own. The editor's lists import `optionsOf` from there too: a list's options, each labelled by its key (`optionsOf("newSite.sort.", SORTS)`), with every key checked by its type.
- **Main's strings** (#1317, [ADR 0027](adr/0027-main-strings.md)) are a catalogue of their own too, so main's start-up loads only the words it shows. Main's code, and shared code main reads at start-up, imports `t` from `@webforge/i18n/main`, which takes main's keys only. After adding a string there, run `pnpm main-strings`, which copies main's keys from `en/` into `en/main.ts` (a test fails until it's run). A key built at run time also needs a builder and a line in `MAIN_RUNTIME_KEYS` (`apps/desktop/src/main/main-strings.ts`).
- **`t(key, params)` is typed by the message:** its `{placeholders}` are the params it needs, checked when it compiles.
- **Counts** use `plural(base, count)`, with `base.one` and `base.other` keys, never two keys picked by `count === 1` (#1754): a language with more forms than English's two adds them under the same base. One thing named for one and counted for several ("Deleted Hero", "Deleted 3 elements") keeps its named key and counts with a plural. `pnpm ui-strings` fails a message with `{count}` outside a plural, and a plural's form with no `.one` or `.other` beside it (`tools/src/ui-strings/counts.ts`); a number that isn't a count of things is named for what it is (`{total}`, `{number}`), and one that must stay says why in `// count: <reason>` just above its key. A base built from data is told apart with `isPluralKey`; a disabled control's reason for a count is `pluralReason(base, count)`.
- **Sentences are one message,** never built from pieces in code (#1754): a language orders a sentence's words its own way. A value goes in as a `{placeholder}`; an element inside a sentence (a link, a key) goes in with `Message` from `@webforge/editor-ui` (`<Message k="theme.studio.sample" parts={{ link: <a>…</a> }} />`), which takes the words around it from the same message. Words set aside or labelling what follows are `ui.withAside` ("{label} ({aside})"), `ui.aside` and `ui.labelBefore` ("{label}:"); a change in a Blog design is named with `inDesign(site, id, change)`. `pnpm ui-strings --pieces` fails a message beside other text or another value in a template literal, a `+` or an element's children (`tools/src/ui-strings/pieces.ts`); what's no sentence (words for an AI app, CSS selectors, a screen reader's pause before a state) says why in `// pieces: <reason>` on its line or just above it, and an escape with nothing to let through fails.
- **Lists** are `formatList(items)` from `@webforge/i18n`, "A, B and C" as the catalogue's language joins them (`{ type: "or" }`, and `{ more: n }` for "A, B and 3 more"), never `.join(", ")`, which the same check fails. A list of elements (keys) is laid out from `listParts(count, type)`. Separate facts on one line ("Restaurant · 5 pages") are `formatFacts(facts)`. The language is `CATALOGUE_LANGUAGE` in `packages/i18n/src/lookup.ts`, which the plural rules and numbers read too.
- **An error** (a key named `…failed…`, `…error…`, `…unreadable…`, `…refused…`, `…rejected…`) says what went wrong, then what to do, in two sentences ("The connection didn't work. Check the host, user name and password, then try again."); `packages/i18n/src/errors.test.ts` fails one that stops at the failure, and `ERROR_EXCEPTIONS` lists the few that needn't, each with why (#1737). A disabled control's reason reads "why: what to do." instead (UR-11): add its key to `DISABLED_REASON_KEYS` in `packages/i18n/src/reasons.ts`, which `reasons.test.ts` holds to the form, and make it with `reason(key)` (`componentReason` for a site component's key). Every place that shows a reason takes only what `reason()` makes, so text written out doesn't compile (#1796). A notice that says why something someone tried didn't happen (a paste, a move, an export) reads the same way, in one sentence, even when its key is named like an error (`aiApps.add.failed.off`): add its key to `REFUSAL_KEYS` there, or to `REFUSALS_WITHOUT_ACTION` where there's nothing to do (#1797), and make it with `refusal(key)` (`pluralRefusal(base, count)` for a count; main's own `refusal` from `@webforge/i18n/main`). What carries nothing but refusals (a bulk action's `refused`, `copyLayer`'s answer, Site Check's gate) takes only the `RefusalText` it makes, so text written out doesn't compile there; a notice or toast carries other words too and takes a `string`, so a refusal sent to one under a key off the list is caught in review (#2033). A template that makes refusals and other messages alike (`` `assistant.error.${code}` ``) stays `t`, with a comment naming its refusals.
- **The app's own names in running text** (a setting such as “Let AI apps connect”) are in curly quotes too: `pnpm ui-strings` checks the names on `QUOTED_NAMES` in `tools/src/ui-strings/unquoted-names.ts`. Add a name there when a message first quotes it (#1797).
- **Every key is read** (#1976): `pnpm ui-strings` fails a key of `packages/i18n/src/en/` that no tracked .ts, .tsx or .json reads, whole, through a literal ending in a dot (`"publish.failed." + reason`), through a template whose fixed text starts it (`` `section.${kind}.label` ``), or as a plural through its base. A key in `REFUSAL_KEYS` isn't read by being listed there. Delete a key once nothing reads it; one read by a name built where the check can't follow, or added for planned work, goes in `UNUSED_KEY_EXCEPTIONS` in `tools/src/ui-strings/unused-keys.ts`, with why (and its issue).
- **Code that fills placeholders itself** (a script, Puck) uses `template(key)`.
- **A file's size** is `formatFileSize(bytes)` from `@webforge/i18n` ("820 KB", "1.4 MB", 1,000-based), never written by hand: `apps/desktop/src/file-sizes.test.ts` fails another (#1732). A limit people are told in MB is a multiple of 1,000,000 bytes, so what's shown and what's refused agree (`MAX_MEDIA_BYTES`).

No control has the browser's `title` (`pnpm ui-strings` checks the renderer, `editor-ui` and the engine for one in JSX or set with `setAttribute`, and the engine for `element.title =` too, #1011): it is slow, unstyled and never shown on focus. Give a `Button` its `tooltip`, which says what it does; give one that's off `unavailable={cond && reason(key)}`, its reason from `reason(key)`, never a string, nor `true` with no reason (#2023). Its tooltip then shows what it does, then why it's off. Such a button sits in its tooltip's wrapper, so a class placing it in its parent's layout (`self-start`, `ml-auto`, `w-full`) goes in its `place`, which the wrapper takes (#2187). A menu's item that's off takes `unavailable={why}` the same way, `reason(key)` its reason, and has no `disabled` (`DropdownMenuItem`, `MenubarItem`, their checkbox and sub-trigger items, and `DropdownMenuRadioItem`; #2251): the item is off and described by the reason, and its label shows it with `LabelWithReason` (`CommandLabel` for a command), once under a run sharing it (`reasonShown`, from `reasonsShown`). A plain item can say why in a tooltip instead (`reasonAs="tooltip"`, UR-15: the Edit panel's Resets): it stays focusable, `aria-disabled`, choosing it does nothing, and its tooltip opens as the pointer or the arrow keys reach it. Wrap another control in `WithTooltip` (`disableable` for one that can be disabled, `whenCut` for a label cut short), and give a control on the canvas `data-wf-tip`. An `iframe` keeps its `title`, which names it.

A Copy button that says Copied once pressed is a `CopyButton` (#2692): the caller keeps whether it has copied, and it is always as wide as the longer of its two labels, so pressing it moves nothing beside it. Any other text that swaps for another in place holds room for the longer with `RoomFor`, which keeps the other in a hidden `::before` that isn't read (the Box px field's range and problem, #1945).

## The site format

A change to what a site file may hold (a new value in a select, a new component, a renamed field) bumps `SITE_FORMAT_VERSION` with a migration step and fixtures ([ADR 0012](adr/0012-site-format-migrations.md)). It then runs `pnpm templates-upgrade`, so the templates are stored at the new format: a templates test fails until it does (#1998). **A PR that changes the format takes the next number on `main` and never reuses one; a step that does nothing is fine.** Two PRs that bump at once conflict on the number, and the second takes the next one. Gathering every change before a release under one number was considered and dropped (#1644, 28 Nov 2026): later PRs would edit an earlier PR's step, and builds between releases would hold sites changed in different ways under the same number.

## Tests and stories

- **A test's site** is `testSite(homeNodes?, changes?)` from `@webforge/model/testing` (#1980): a new site, "Bakery" in English, whose home page holds the elements given, with `changes` (its `layout`, `theme`, `media`…) put over it. `testNode(type, id, props?)` makes an element, `testImage(id, changes?)` and `testFile(id, size, changes?)` Media items, and `testHash(char?)` a made-up file hash. Build on these, never on a `createSite` call or a builder of your own: a test that needs more (a second page, a shared section) wraps `testSite`. Model's own tests import `./testing.js`. The entry loads no Vitest, so stories and `e2e/` take it too; only those, tests and test-utils may import it (`model-testing-only-in-tests`). `sampleSite()` from `@webforge/test-utils` is something else: a whole site as it's saved, with its images' bytes.
- **A reader of the site's components** is tested with `extraLibrary` from `@webforge/site-components/testing` (#2158): Webforge's own list with two of a site's own, `EXTRA_TYPE` (an element, `EXTRA_LABEL`) and `EXTRA_ENQUIRY_TYPE` (one that takes messages, embeds another site and gives the page's main heading). A session over it is `createEditorSession(() => extraLibrary, site)`; one whose list changes takes a `listFor(site)` that answers by the site. Only tests, stories and `e2e/` may import the entry (`site-components-testing-only-in-tests`). The command layer, which may import nothing of site-components but its data, builds its own catalogue as `site-catalogue.test.ts` does.
- **A site component's test** takes its page, its render and its behaviour's run from the site components' test kit, `packages/site-components/src/component-test-kit.test-helper.ts` (#1982; [`docs/components.md`](components.md), _Behaviours_).
- **Main's IPC handlers** are tested through `fakeIpc()` from `apps/desktop/src/main/fake-ipc.test-helper.ts` (#1981), never a hand-built `{ handle: … }`. Its `ipc` goes where main's registration takes an `ipcMain`, with `trustedSender`, main's own check of the app's page (`TEST_APP_URL`). The registration is main's real one, so the sender and the request are checked as in the app. `invoke(<domain>Channels.<method>, …)` calls from the app's page, typed by the contract. `invokeRaw(entry, …)` sends any arguments, for a request the contract refuses, and `invokeFrom(url, entry, …)` calls from another frame. A test that starts the whole app passes the page `startApp` trusts (`fakeIpc("webforge-app://editor/index.html")`), and the fake's own `trustedSender` trusts the page it calls from. A Biome plugin, `tools/biome/no-hand-built-ipc.grit`, fails the lint at a hand-built fake in main's tests and test helpers. Fakes of Electron's `protocol.handle` aren't IPC, and it leaves them alone. A stand-in `fakeIpc()` can't replace, such as one for electron-log's own `ipcMain`, says why in a `biome-ignore lint/plugin/no-hand-built-ipc` comment.
- **The fake canvas engine** is `createFakeEngine()` from `@webforge/test-utils/renderer`.
- **An app spec** (`e2e/app/**/*.spec.ts`) takes `test` and `expect` from `e2e/app/test.ts`, and its app, window, `relaunch`, `siteFile` and `folder` from that fixture (#1978, #1979); the canvas and the panels come from `editor(page)` and `selectors.ts`. The Biome plugin `app-specs-use-fixture` refuses a spec's own launch or a typed canvas selector; `e2e/README.md` says how a new one starts and which specs are excepted.
- **A local SFTP server** is `startSftpServer()` from `@webforge/test-utils/sftp` (#1977): one user signing in with a password or a key, a `site` folder to publish to, nothing above it reachable. Publish's tests and the E2E suite share it; `readableKeyPair()` there makes every test's ed25519 key. Only tests and `e2e/` may import test-utils (`test-utils-only-in-tests`).
- **The app's fixtures** are in `renderer/testing/`:
  - `sessionWith(site?, pageId?)`: an editor session on a new site's starter page, unless given another;
  - `registriesForTest({ mac? })`: empty panel, command and toolbar registries, as the app creates them (Windows' keys unless `mac`), with what the window gives every area: `preferences` (a `preferencesForTest()`), `siteWide` (a `siteWideForTest({ agree?, askFirst? })`, which agrees unless told, and skips a skippable question with `askFirst: false`) and `canvas` (a `canvasPointerForTest()`, which records what it's told to show);
  - `askFirstForTest({ askFirst?, session?, preferences? })`: the window's `AskingFirst` (#2543), on unless told, announcing on `session`; `skippedNoticesForTest(siteWide, session)`: the words of each notice of a skipped question, wired as the window wires it;
  - `preferencesForTest({ preferences?, mode? })`: the default preferences with any given over them, in Design mode unless told; it saves nowhere and keeps each change in `saved`;
  - `appSettingsDepsForTest(deps)`: what the app's parts of Settings are registered with, as the window gives it; `addPanelOptionsForTest(options)` (`testing/add-fixtures.ts`), and `sitePanelDepsForTest(deps)` and `pagesPanelDepsForTest(deps)` (`testing/site-fixtures.ts`), the same for the Add panel, the Site panel and the Pages actions;
  - `fakePreloadApi(overrides)`: a `window.webforge` in which every call not overridden is a `vi.fn()`, for `App`'s `api`, `Editor`'s and an area's context;
  - `storyPreloadApi(overrides)` (`testing/story-preload.ts`): the same without Vitest, which Storybook doesn't load: a call not overridden does nothing;
  - `panelStory()` and `dialogStory()`: the story helpers;
  - `scrollToTop(element)`: for a play of the app's stories that shows a part further down. It lays the page out, waits for the fonts and a frame, scrolls, and leaves the list on a whole pixel, so its screenshot comes out the same on every run (#2175). A play in the app that scrolls uses it rather than `scrollIntoView`, which could leave the list a pixel off when a font loaded after it.
- **Toasts settle on their own** (#1477, #1487): the setup files of `editor-ui` and the app (`vitest.waits.ts`) call `settleToastsAfterEachTest()` from `@webforge/editor-ui/testing`. After a test in which a Toaster drew a toast, it waits out Sonner's removal of a closed one (about 250 ms); after any test that showed one, it dismisses what's left, so a test needs no wait or `toast.dismiss()` of its own. A new project whose tests show toasts calls it in its setup file too. Only tests and setup files may import that entry (`editor-ui-testing-only-in-tests`).
- **Simple mode in tests and stories** (#1738): `@webforge/editor-ui/simple-mode` has `simpleModeCodesIn(element)`, which returns each text in the element, and each name an attribute gives, that holds what Simple mode never shows (a contrast ratio, a hex code, px, a `.html` file, FTP or SFTP). It reads each text node on its own, as `textContent` joins them with no space and a code touching the next word would pass. `simpleModeCodes(texts)` does the same for strings a test already has. `atLevel(level)` is a `render` wrapper at either level, and `inAdvancedMode` a story's decorator. The level defaults to Simple, so a test that checks codes renders with `{ wrapper: atLevel("advanced") }`, and a screen's Simple-mode test expects `simpleModeCodesIn(...)` to be empty. The entry loads no Vitest, so stories take it too; the app doesn't.
- **Why there are two places:** packages can't import the app, so only the engine fake is in `@webforge/test-utils`, and the helpers typed by the app are in the app (B6). That's a change from the issue's wording.
- **Wait for events, not times** ([ADR 0014](adr/0014-time-budgets-under-load.md), #1052). Tests run beside other work, so a clock in a test fails when the machine is busy:
  - **Wait for what you test:** a promise, `vi.waitFor` or `findBy…` on the state you mean, or fake timers. Never sleep a fixed time and hope.
  - **Waits are generous by default:** `WAIT_MS` (`vitest.load.ts`), 10 s scaled to the run, for Testing Library, `vi.waitFor` and `expect.poll` in the app and the editor UI; `SHORT_WAIT_MS` (4 s scaled) for `expect.poll` in `tools/`, whose tests keep Vitest's 5 s (#2700). A wait ends as soon as what it waits for happens, so don't shorten it.
  - **Don't assert a duration.** Check the order of events, or the work done (a thread's CPU time, what was read or encoded). A pattern that could backtrack gets an input on which it would take minutes, and the test's timeout fails it. Speed belongs in `pnpm bench` and `e2e/perf`.
  - **A heavy test states its timeout and why,** in a comment: one that builds a site, loads the pipeline's resources, starts a worker or a process, or runs a compiler. Scale it with `scaledTestTimeout()`, from `@webforge/test-run`, which any package's tests may take, or from `@webforge/test-utils/vitest`, which re-exports it (ADR 0014). The defaults stay for the rest.
- **Stories** run in Storybook's axe and screenshot checks (`pnpm visual:docker`; commit new screenshots with the PR). A story that draws after it renders says so with `data-story-state="drawing"` until it has, as `panelStory()` does.
  - **A story's play that fails, fails the check** (#1835): one that throws, or whose `expect` fails, shows Storybook's error display, which `e2e/visual/stories.spec.ts` fails with the play's message. Name what a play finds by its role and its string, `t("…")`, not by words that may be reworded. Wait for what it waits on to be drawn (`findBy…`, `waitFor`). Never catch a play's error to make it pass, nor set `throwPlayFunctionExceptions` in a story or its file: each build's preview turns it on, and the suite fails a story that turns it off, as its play's errors would go unseen (#1858).
  - **A story's toasts stay until its screenshot** (#2553): the preview (`packages/editor-ui/.storybook/preview.tsx`) wraps every story in `ToastsStayInStories`, so a `Toaster` keeps a toast that sets no time of its own, where Sonner would close it after 4 s, and dismisses every toast when the story is left. Don't give a story's `Toaster` `duration={Infinity}`. A toast that sets its own time (the undo notices') still closes, so its story passes `Infinity` where it shows it.
  - **A story's notices are drawn in its appearance** (#2689): it mounts them with `<StoryToaster globals={globals} />` from `@webforge/editor-ui/stories`, the app's `Toaster` in the theme toolbar's appearance, never a `Toaster` with the theme worked out by hand. A component that mounts its own `Toaster` (the start screen) takes the appearance from `storyTheme(globals)`. Only stories and tests may import the entry (`editor-ui-stories-only-in-stories`); `./testing` loads Vitest, which Storybook doesn't.
  - **`fails-on-purpose`** is for the self-tests only. In `packages/editor-ui/src/fixtures/`, `Tests/Failing play` holds the stories whose plays fail on purpose (one of them with throwing turned off, #1858), and `Tests/Cut text` the cut-text check's (#1865); the suite checks it fails each. With `!dev` they're left out of Storybook's sidebar.
  - **Text a story cuts short needs a tooltip** (#1865, UI rules §1 and §8.4): `e2e/visual/cut-text-faults.ts` fails an element drawn to cut its text (`truncate`, or `whitespace-nowrap` with its overflow hidden), its own or its children's, whose text is wider than its box, unless a tooltip on it or on the control that holds it says that text whole (`data-tooltip-text`, which `WithTooltip` sets from a string tooltip; #1731). A tooltip saying something else, such as a button's action, doesn't count. Wrap it in `WithTooltip whenCut`, or let it wrap. `whenCut` opens on the keyboard's focus of the control round the text too, so a card or a row needs nothing more. Text for screen readers only and an `aria-hidden` decoration (a theme card's sample) are left out. A fault filed and not yet fixed goes in `KNOWN_CUT` in `stories.spec.ts`, with its issue: each text the story cuts must be listed there, and at least one still cut, so the entry comes out with the fix, or the suite fails. A text that only just doesn't fit may fit in CI's fonts, so a listed one need not be cut everywhere.
