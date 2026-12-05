# Webforge Code Structure Review

**Date:** 5 Dec 2026 · **Commit:** `main` at `6928f2e58` · **Earlier reviews:** [codebase review](2026-11-13-codebase-review.md), [architecture 2](2026-10-30-architecture-review-2.md), [extensibility](2026-10-24-extensibility-review.md) · **Issues:** #1968–#2013, 46 of them ([list](#issues), [order](#order))

This review looks for structure, duplication, leftover code and design patterns, and lists the cleanups that would make later changes easier to write. It is not a security or a UI review.

The codebase is in good shape, and most of the 13 Nov review's findings are fixed. What is left is mostly one kind of problem: **a fact is written in several places by hand where it could be written once and derived.** An IPC call is written four times, a command's input twice, a section's header in 13 files, an E2E spec's set-up in about 90 files. Each new feature adds another copy.

**Ten changes to make first**, in the order of how much later work each one saves:

1. **Give the app's E2E specs one fixture and one set of locators** (TS1, TS2). 118 specs each launch the app, find the canvas and clean up by hand; a renamed panel is an edit in 60 to 90 files.
2. **Derive each IPC call from one definition** (MN1, MN2). A call has a contract entry, a hand-written API type, a preload mapping and a main handler, under two names. Events are untyped where they are sent.
3. **Write the "title, intro and cards" section once** (UI1). Nine section families copy it, and the scaffold adds a copy with each new family.
4. **One tree walker and one rule for "which props are slots"** (CD1). The rule is written inline 43 times with four different meanings.
5. **Let editor areas use services, and make the shell and the start screen areas** (RN1, RN2, RN3). `App.tsx` and `Editor.tsx` are still edited for most features.
6. **Define commands with `defineCommand`** (CD2, CD3). It removes the casts that hide a schema and type drifting apart, and the three unchecked lookups (see P1).
7. **Finish the main process's feature registry** (MN5, MN3, MN4). Six things are still wired by hand around it, and each handler retypes the "is this still the open site?" answer.
8. **Shared test builders** (TS3, TS4, UI4). `createSite({ … notFoundTitle … })` is typed 109 times in 86 test files.
9. **Carry component facts in the catalogue** (OP2). "Which forms post to the form service" is a list of type names in three files of two packages.
10. **Split the five files every stream edits** (UI13, OP1, MN6, RN7, TS5). They are the main source of merge conflicts between streams.

Four possible bugs turned up in passing. They are in [the next section but one](#possible-bugs-found-in-passing), not in the list above. Every finding is filed as an issue ([last section but two](#issues)), and that section gives [the order to do them in](#order).

## Scope and method

The review covers the desktop app, the 17 workspace packages, `tools/` and `e2e/`: about 185,000 lines of non-test TypeScript and about 200,000 lines of tests.

| Area                                             | Non-test lines |
| ------------------------------------------------ | -------------- |
| `apps/desktop` (main, preload, renderer, worker) | 94,600         |
| `site-components`                                | 15,100         |
| `engine`, `model`                                | 10,400 each    |
| `editor-ui`                                      | 9,200          |
| `tools`, `e2e` helpers, `i18n`                   | 6,900–7,800    |
| `pipeline`                                       | 5,000          |
| `storage`, `commands`                            | 3,400–3,600    |
| `themes`, `publish`, `site-check`                | 2,700–2,900    |
| The other six packages                           | under 1,300    |

- Five reviewers each read one area, read-only: main, preload, shared and worker; the renderer; the core data packages; the engine and UI packages; the output packages with the tools and tests.
- Each read the earlier reviews and `docs/anti-patterns.md` first, so the findings below are new, or are earlier ones that came back.
- The headline counts and every item under _Possible bugs_ were then checked again in the code. Nothing was run: no tests, no builds, no timings.
- Sizes are rough: **S** is under half a day, **M** is half a day to two days, **L** is more.

## What the 13 Nov review found, today

Of its 17 issues, the structural ones are almost all fixed.

| Finding                                         | Today  | Evidence                                                                                         |
| ----------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------ |
| E1 main-tool dispatch                           | Fixed  | `MAIN_TOOL_HANDLERS` map in `main/mcp-service.ts:120`                                            |
| E2 scaffolds pass `pnpm check`                  | Fixed  | By reading; the scaffolds were not run                                                           |
| E3 AI client registry, E4 one tool shape        | Fixed  | `shared/ai-clients/`, `answeredBy` and `savesVersionFirst` on each tool                          |
| E5 component types named outside the catalogue  | Partly | The main heading and the theme studio read flags; about 17 type names remain (OP2)               |
| E6 templates                                    | Fixed  | Generated `template-index.ts`, `pnpm new-template`                                               |
| E7 `WindowContext` grab-bag                     | Partly | Services exist, but `ownThemes` was added as a context field a week later (RN1)                  |
| D1 three pieces of copied logic                 | Fixed  | `grip-drag.ts`, `storage/src/zip-writer.ts`, `worker/build-failure.ts`                           |
| D2 lists and patterns that can drift            | Mostly | Two local `escapeHtml` and one `MenuIcon` remain (MN15, UI15)                                    |
| M1 branded-id casts                             | Partly | Checked by a Biome rule, which three `as never` index casts get past (CD3)                       |
| M2 `startApp` closure                           | Partly | `main/app.ts` is 398 lines (was 875) with 21 features; six things still go around the list (MN5) |
| M3 five files over 850 lines                    | Fixed  | All five are under 800. Five other files are now over 850 (see _Large files_)                    |
| L1, L3, L5, L6                                  | Fixed  |                                                                                                  |
| L2 effects that reset state on open             | Partly | Four more of the same shape in the renderer (RN5)                                                |
| L4 thin IPC contract tests, repeated test setup | Mostly | `shared/` has a test per domain; media fixtures and site builders are still copied (TS3)         |

Two anti-patterns have come back since they were listed: `JSON.stringify` as an equality test (12) at `commands/src/settings-command.ts:141` and `main/assistant/assistant-service.ts:592`, and a model limit typed again as a number (6) at `commands/src/page-commands.ts:38,119,215`.

## Possible bugs found in passing

These are not cleanups. Each was confirmed by reading the code, and none was run.

| ID  | What                                                                                                                                                                                                                                                                                                                                              | Where                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| P1  | **An AI app can probably crash a command with a shared section called `constructor`.** `nodesAt` reads `site.sharedSections[id as never]` with an id checked only for length. `"constructor"` finds `Object`, so `nodesAt` returns `[undefined]` and `locate` throws on `node.props`. `site.media["constructor"]` likewise passes a missing file. | `commands/src/locations.ts:28`, `command-checks.ts:134,323`              |
| P2  | **Two rules for "the same file".** Backups and Recent ids lower-case the path everywhere but Linux; `samePath` lower-cases on Windows only. On macOS, two spellings of one file share a backup folder but are not `samePath`, which guards "never save over the open site".                                                                       | `main/backups.ts:77`, `main/recent-sites.ts:60`, `main/site-paths.ts:23` |
| P4  | **The start screen's toasts are always dark.** `<Toaster theme="dark" />`, though the start screen follows the chosen theme; `App.tsx:331` passes `theme`.                                                                                                                                                                                        | `renderer/start/StartScreen.tsx:391`                                     |
| P5  | **Some failed calls to main tell nobody.** Copy Link logs a rejection and shows nothing; Open Recent's list load neither logs nor tells.                                                                                                                                                                                                          | `renderer/publish/area.ts:204–217`, `renderer/start/OpenRecent.tsx:86`   |

Three more things were looked at:

- `WEBFORGE_STEP_TIMINGS` (`main/step-timings.ts:34`) is read with no packaged-build gate in that file, though its comment says a packaged app never records.
- Two quarantined tests cited issues closed on 4 Dec (#1871, #1912) at the reviewed commit. Both quarantines were lifted the same day (PRs 1946 and 1950, merged after `6928f2e58`), so this is not a finding.
- Only 6 files under `e2e/export/` install a network route, while `e2e/README.md` says exported sites are opened with the network blocked (TS6).

## The main pattern: one definition, derived everywhere

The codebase already does this well in places: `COMMANDS` gives the AI tools, `FIELD_KINDS` is an exhaustive map, the template and behaviour indexes are generated. The findings below are the places that don't yet.

| Fact                               | Written                                                                                 | Derive it from                                   | ID   |
| ---------------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------ | ---- |
| An IPC call                        | Contract, `XxxApi` interface, preload mapping, main handler; the domain list four times | The domain's zod contract                        | MN1  |
| An event's arguments               | The schema, 16 untyped sends, 15 hand-parsed listeners                                  | The event's `args` schema                        | MN2  |
| A command's input                  | The zod schema and a hand-written type, for 12 commands                                 | `z.output` of the schema                         | CD2  |
| A worker job's outcome             | The handler's return and a schema picked by hand at each caller                         | A `{ job, outcome }` pair per job                | MN8  |
| A storage writer job               | Protocol, worker switch, three writer implementations, session wrappers                 | A `{ request, outcome }` pair per job            | MN9  |
| A per-site setting outside the doc | Six places in `storage`                                                                 | One `META` table                                 | CD5  |
| The site's document parts          | `PARTS` and `SITE_PART_SCHEMAS`; the three site fields five times                       | `keysOf(SITE_PART_SCHEMAS)`                      | CD8  |
| Storage's small enums              | Storage and again in the IPC layer (version reasons 4 times, editor mode 5)             | `@webforge/model`                                | CD4  |
| "Which props are slots"            | 43 inline tests, four meanings                                                          | `slotsOf(node)` in model                         | CD1  |
| A component's capability           | Type names in Site Check and the pipeline                                               | A flag in `catalogue-data`                       | OP2  |
| A section's header and card slot   | Nine families                                                                           | `SectionHeader`, `TITLE_FIELD`, an items context | UI1  |
| A command's id                     | 67 constants and about 27 ids that exist only as string literals                        | `COMMAND_IDS` and a `CommandId` type             | RN9  |
| Classes per device                 | Three builders, `DEVICE_RANGE` twice                                                    | One `responsive-classes.ts`                      | UI3  |
| A theme's value declarations       | `themeCss`, `themeValuesCss` and `themeShape`                                           | One declaration list                             | UI12 |

## Findings by area

Paths in the desktop tables are under `apps/desktop/src/`; paths in the package tables are under `packages/`.

### Main, preload, shared and worker (MN)

| ID   | Finding                                                                                                                                                                                                                                                                                                                     | Cleanup                                                                                                                                                                                                                                                 | Size | Risk   |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------ |
| MN1  | **Each IPC call is written four times under two names.** About 141 contract entries, a hand-written `XxxApi` per domain, 121 one-line preload mappings and 139 `registerIpcHandler` calls. The `Api` types retype what the zod response says. `main/assistant-ipc.ts:15–71` is 19 pass-throughs.                            | Key each domain's channels by its API method name. Derive the API type (`ApiOf<C>`), one generic preload builder, and `registerDomain(ipc, trusted, channels, impl)` in main. Keep hand code for events and the few calls with logic. One domain first. | L    | Medium |
| MN2  | **Events are untyped where sent and hand-parsed where received.** A changed tuple compiles, and the preload then drops the message silently.                                                                                                                                                                                | `sendEvent(window, event, ...args)` in main and `on(subscribe, event, listener)` in `preload/api/call.ts`, both typed by the event's schema.                                                                                                            | S–M  | Low    |
| MN3  | **The stale-site guard is retyped per handler.** `staleReason(` appears 35 times in 16 files, in two spellings; the reason list is typed 10 times in 7 contract files. `SessionSite` lists 13 operations that `forSession` lists again.                                                                                     | A `siteFailure()` schema helper in `shared/ipc/project.ts`, and `registerSiteHandler(…, onStale)` in main that answers the stale case once.                                                                                                             | M    | Low    |
| MN4  | **Export and publish copy the long-running-operation scaffold:** the `underWay` map, the refusal of a second run, the cancel handler, and `readMedia` that aborts on a replaced site. The wire spelling is `"canceled"` in 4 contract files and `"cancelled"` in 8.                                                         | `main/operations.ts` with `run(id, work)` and `cancel(id)`. One spelling for new contracts.                                                                                                                                                             | S    | Low    |
| MN5  | **The feature registry is half-applied.** Preferences, the site picture, flush-on-close, the two clipboards and `aiApps.close` are wired by hand in `app.ts:318–335` and `app-lifecycle.ts:123–169`, because `AppFeature` has no hook before the site closes.                                                               | Add `closing?()` to `AppFeature`, and make those six features. `QuittingDeps` then takes `features`, `session` and `install`.                                                                                                                           | M    | Medium |
| MN6  | **`createAssistantService` is a 720-line closure over nine pieces of state** (`main/assistant/assistant-service.ts:200–919`). `provider.kind` is branched on 19 times; the month rollover and the "held … discarded" event are each written more than once.                                                                 | Split by state: settings, keys, replies, held changes. A `PROVIDERS` map by kind in place of the ternaries.                                                                                                                                             | M–L  | Medium |
| MN7  | **Two identity rules are copied.** The path rule (P2), and `hashOf` for code trust, defined identically in `main/code-trust.ts:33`, `main/publish-run.ts:148` and `worker/run-publish.ts:33`. If one changes, a publish blanks trusted code or runs untrusted code.                                                         | One `normalisedPath` in `main/site-paths.ts`; one `codeHash` in `shared/`.                                                                                                                                                                              | S    | Low    |
| MN8  | **A worker job's outcome isn't tied to the job.** `JobHandlers` returns `unknown` and each caller picks a schema. The fonts and media resources block is identical in the three runners.                                                                                                                                    | `WORKER_JOBS = { export: { job, outcome }, … }`; `worker/build-resources.ts`.                                                                                                                                                                           | M    | Low    |
| MN9  | **The storage writer has three implementations, two of them test-only code in production files.** A new writer job edits seven places.                                                                                                                                                                                      | Make `writer` required on `ProjectSession`; move the inline writers to a test helper; a `{ request, outcome }` pair per job.                                                                                                                            | M    | Low    |
| MN10 | **Handler registration has two shapes.** 26 `registerXHandlers` take a deps object or up to six positional arguments. Every option of `registerProjectHandlers` is optional for tests, so its body has 14 `?.` on things the app always supplies.                                                                           | `xFeature(deps): AppFeature` with a named deps type everywhere; required dependencies and a test fixture.                                                                                                                                               | M    | Low    |
| MN11 | **13 file choosers in `main/dialogs.ts:64–224` are the same three steps.** `chooseMediaFiles` is the only one with no test answer.                                                                                                                                                                                          | Local `saveFile`, `openFile`, `openFiles` helpers.                                                                                                                                                                                                      | S    | Low    |
| MN12 | **E2E switches are spread over nine modules** with a hand-repeated `!packaged && env[X] === "1"`. They weaken protections, so the set should be readable in one place.                                                                                                                                                      | `main/e2e-hooks.ts` listing every variable with one gate.                                                                                                                                                                                               | S    | Low    |
| MN13 | **Main's tests rebuild the same fakes:** a fake `IpcMain` 31 times, a temp folder in 25 files.                                                                                                                                                                                                                              | `main/testing/fake-ipc.test-helper.ts` with `fakeIpc()` and `tempDir()`.                                                                                                                                                                                | M    | Low    |
| MN14 | **`main/` is one flat folder of 259 files.** Features exist only as name prefixes. `report-totals.ts` and its CLI are a developer tool that nothing in the app imports.                                                                                                                                                     | A folder per feature, as `assistant/` is. Move `report-totals*` to `tools/`.                                                                                                                                                                            | M    | Timing |
| MN15 | **Small leftovers.** `openProjectId()` duplicates `projectId()` (one caller). An orphaned doc comment at `project-session.ts:728`. `AI_CLIENTS` and `AI_CLIENT_IDS` are two hand-kept lists. A local `escapeHtml` at `main/assistant/openrouter-sign-in.ts:80`. Thirteen `logFailure` events use short tags, not sentences. | One PR.                                                                                                                                                                                                                                                 | S    | Low    |

### Renderer (RN)

| ID   | Finding                                                                                                                                                                                                                                                                                                | Cleanup                                                                                                                                                             | Size | Risk   |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------ |
| RN1  | **Editor areas can't use services,** so shared state is made in `App.tsx`, passed to `Editor` and copied into `EditorContext`: `preferences`, `siteWide`, `ownThemes`, `canvasView`, `canvasPointer`. `Editor.tsx:25–30,457–479` also hard-wires six hosts from five areas.                            | Hand the window's `use` to `EDITOR_AREAS`. Make those five services. Add an `editorOverlays` registry and move the six hosts into their areas.                      | L    | Medium |
| RN2  | **The shell's own commands and dialogs are components mounted in `App.tsx`.** Thirteen component files register commands in `useEffect`. A window dialog is hosted three different ways.                                                                                                               | A `shellArea` at the head of `WINDOW_AREAS` for About, Licences, Shortcuts, Report a Problem, Diagnostics and Help. Update toggle labels with `registry.update`.    | M    | Low    |
| RN3  | **The start screen is a second, hand-wired root.** AI Apps and app settings are wired twice; following the computer's theme is done two ways; `StartScreen` and `SiteCommands` take about 14 optional per-domain props.                                                                                | One `api` prop and a `START_AREAS` list. Delete `AiAppsCommand.tsx`. Keep the start bundle small (#896).                                                            | M–L  | Medium |
| RN4  | **Command-plus-dialog boilerplate is repeated in about ten area modules,** and `publish/area.ts`'s `register` is 185 lines of logic in a closure.                                                                                                                                                      | `registerCommandDialog(ctx, { id, command, render })` in `shell/`. A `createPublishController` beside `publish-flow.ts`.                                            | M    | Low    |
| RN5  | **Load-in-an-effect is written about 18 times,** with five names for the liveness flag and uneven failure handling. Six files hand-build the loading text though `Loading` exists.                                                                                                                     | One `useLoaded(load, deps, { context })` hook that reports failure itself, paired with `Loading`.                                                                   | M    | Low    |
| RN6  | **Seventeen confirmations hand-compose `AlertDialog`,** 12 to 25 lines each. "Red only for what can't be undone" is decided again at each.                                                                                                                                                             | A `ConfirmDialog` in `@webforge/editor-ui`; convert the dozen plain cases.                                                                                          | M    | Low    |
| RN7  | **Large components that hold logic.** `PublishDialog.tsx:219–640` (one component, 7 states, tested only by rendering) and `AiAppsDialog.tsx:378–710` (14 states and a pairing state machine).                                                                                                          | `createDestinationsController` and `createPairingState` as plain modules, tested directly (anti-pattern 8).                                                         | M    | Medium |
| RN8  | **Observable state is built three ways:** about 17 hand-rolled listener sets, zustand in 36 files, and 23 `useSyncExternalStore` sites.                                                                                                                                                                | One `createEmitter<T>()` for the registries; zustand for anything holding a value.                                                                                  | S–M  | Low    |
| RN9  | **Command ids are half constants, half literals.** `"edit.cut"` and four siblings appear 39 times in all. `Command.id` and `registry.run` take `string`; the only guard is a test that greps source text.                                                                                              | Every id in `COMMAND_IDS`, a `CommandId` type on `register`, `run`, `update`, the menu groups and the shortcut table.                                               | S–M  | Low    |
| RN10 | **Optional "for tests" dependencies make a path production never takes.** `siteWide?` is optional in about 20 places, and without it a change skips the site-wide confirmation. `registerThemePanel` takes 7 parameters, 5 optional.                                                                   | Make them required, with `siteWideForTest()` in `testing/fixtures.ts`. A deps object for any `register…` with more than three parameters.                           | M    | Low    |
| RN11 | **`editor/` is a 74-file catch-all:** the area framework, the canvas host, the Edit panel and five toolbars. `edit-panel/` and `undo-history/` each hold only `area.tsx`. Areas are declared outside `area.ts` in six files.                                                                           | Move the Edit panel's files to `edit-panel/`, the toolbars to `toolbars/`. Add `start/area.ts`. One import rule in `renderer/areas.ts`.                             | M    | Timing |
| RN12 | **Clean-up of registrations is composed three ways:** reversed loops, forward loops, and removers called by hand in 23 files.                                                                                                                                                                          | One `disposers()` helper that runs in reverse.                                                                                                                      | S    | Low    |
| RN13 | **A failed call to main is handled three ways** (see P5): 99 `reportFailure` lines, about 18 `.catch(() => undefined)`, and toasts with no log.                                                                                                                                                        | `callMain(promise, { context, failed? })` in `renderer/log.ts`, which always logs and shows `failed` when given. Which failures to show is a product call for each. | M    | Low    |
| RN14 | **Small leftovers.** `assistant/fake-assistant.ts` (322 lines) and `fields/font/fake-fonts.ts` are test code in source, and the first is exported. Four files still fall back to `window.webforge`. Component types are named in `editor/header-background-line.ts:7` and `site-check/actions.ts:143`. | One PR.                                                                                                                                                             | S    | Low    |

### Core data packages (CD)

| ID   | Finding                                                                                                                                                                                                                                                                                 | Cleanup                                                                                                                                                                                             | Size | Risk   |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------ |
| CD1  | **"Which props are slots" is written inline 43 times with four meanings.** `filter(isNodeDoc)` takes a mixed array; `every(isNodeDoc)` counts an empty list field as a slot; six sites add `length > 0`; migrations use `some`. `findNode` and `removeNode` in `node-tree.ts` disagree. | Export `slotsOf(node)`, a generator `eachNode(nodes)` and `mapNodes` from `model/src/node-tree.ts`. Rebuild model's and commands' walkers on them, then move the other packages over one at a time. | M–L  | Medium |
| CD2  | **Each command's input is declared twice, and the dispatch casts it away.** Twelve `plan` functions hand-write the type their zod `input` defines; `api.ts:92,141` and `plan-command.ts` cast to `unknown` and `never`.                                                                 | `defineCommand` and `defineQuery` in `commands/src/define.ts`, typed by `z.output`, as `defineComponent` is.                                                                                        | M    | Low    |
| CD3  | **Commands has its own address model with unchecked lookups** (P1). `Location` sits beside model's `ElementPlace`. One id has three length limits (64, 200, 200) while model's id schemas are exported and unused.                                                                      | Build the inputs from model's id schemas; call `sharedSectionOf` and `mediaItem`; add `as never` on an index to the Biome rule.                                                                     | S–M  | Low    |
| CD4  | **Storage's small enums are retyped in the IPC layer:** version reasons four times, the publish check three, editor mode five.                                                                                                                                                          | Move the dependency-free schemas into model and import them everywhere.                                                                                                                             | S    | Low    |
| CD5  | **A per-site setting outside the document is listed in six places** in `storage`, and whether it travels in a ZIP is decided by three hand lists.                                                                                                                                       | One `META` table with `schema`, `fallback` and `packaged`; generic `readMeta` and `writeMeta`.                                                                                                      | M    | Low    |
| CD6  | **Two write paths into a project file, each with members only tests call.** `ProjectStore.collectGarbage` and `SiteFileWriter.put` have no production caller (anti-pattern 14). The asset upsert is written in both classes.                                                            | Share `insertBlob` and `upsertAsset` in `connection.ts`; delete the two uncalled members.                                                                                                           | S–M  | Low    |
| CD7  | **Each of the 21 migrations restates its version, and all share one 696-line file.** Six steps are only the version line.                                                                                                                                                               | The runner sets `formatVersion`; a `migrations/` folder with one file per step or era.                                                                                                              | M    | Low    |
| CD8  | **The site's document parts are listed twice,** and its three site-level fields five times in `site-documents.ts`.                                                                                                                                                                      | `keysOf(SITE_PART_SCHEMAS)` and loops.                                                                                                                                                              | S    | Low    |
| CD9  | **No mapping twin of `eachElement`.** `withKeptCode` rebuilds "every place nodes live" by hand, with three casts.                                                                                                                                                                       | `mapSiteNodes(site, change)` beside `eachElement`.                                                                                                                                                  | S    | Low    |
| CD10 | **Model's index is a 492-line barrel, and about 80 of its 535 names have no user outside model.** (The count is from a word scan, so it is approximate.)                                                                                                                                | Trim it, or split into subpaths. See UI5 for the check.                                                                                                                                             | S–M  | Low    |
| CD11 | **Commands signals failure four ways,** and `targetOf` in `api.ts:42–58` switches on four command names.                                                                                                                                                                                | One `Plan \| Failure` shape with small makers; a `target` field on `Plan`.                                                                                                                          | M    | Low    |
| CD12 | **Small repeats.** The page title limit (three times, though `PAGE_TITLE_MAX` exists), `JSON.stringify` equality, `mediaNameSchema` declared twice, the MCP secret pattern in three files, three ways to read a site's format.                                                          | One PR.                                                                                                                                                                                             | S    | Low    |
| CD13 | **Storage throws plain `Error` in four places** beside its coded errors.                                                                                                                                                                                                                | Give them `ProjectFileError` codes.                                                                                                                                                                 | S    | Low    |

### Engine and UI packages (UI)

| ID   | Finding                                                                                                                                                                                                                                                                                           | Cleanup                                                                                                                                                                                 | Size | Risk   |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------ |
| UI1  | **The "title, intro and a slot of cards" section is written again in every family.** The title field appears 23 times, `SectionIntro` under a `SectionTitle` 13 times, the same `{ layout, hover }` context in four files, `frame: () => "bg-base-100"` on 17 of 23 sections.                     | `TITLE_FIELD` and `INTRO_FIELD`, a `SectionHeader`, `createItemsContext()`, a default frame in `defineSection`, and the scaffold changed to use them. Exported HTML must stay the same. | M    | Medium |
| UI2  | **All 8 templates are stored at format 7 while the site format is 22.** Every read runs 15 migrations, and whoever edits a template writes into a shape later migrations rewrite.                                                                                                                 | A `pnpm templates-upgrade` tool, and a test that fails when a template falls behind.                                                                                                    | M    | Low    |
| UI3  | **Three "classes per device" builders,** with `DEVICE_RANGE` identical in `appearance.ts:536` and `library.ts:503`.                                                                                                                                                                               | One `responsive-classes.ts`. Class strings must stay byte-identical.                                                                                                                    | S–M  | Medium |
| UI4  | **`site-components` has no test kit.** The window clean-up is in 28 test files, an identical `page(html)` in 9, the behaviour runner in 15.                                                                                                                                                       | A `src/testing.ts` with `pageOf`, `renderComponent`, `runBehaviour`, as `@webforge/editor-ui/testing` does.                                                                             | M    | Low    |
| UI5  | **Package indexes export much that nothing outside uses, and nothing checks it.** `knip.jsonc` has no `includeEntryExports`. Unused outside: 58 of 208 in editor-ui, 38 of 145 in site-components. Some are code only tests call: `slotComponent`, `optionValue`, `TimeInput`, `catalogueFamily`. | Turn on `includeEntryExports` for the private packages, delete the dead functions, stop exporting internals.                                                                            | S–M  | Low    |
| UI6  | **editor-ui has two sets of form controls and no plain input.** `Check` and `CheckField` are the same checkbox; `TimeInput` and `TimeField` the same. The package exports a class string instead: 30 app files import `fieldControlClass`, and the renderer has 48 raw controls.                  | `Input`, `Textarea`, `Select` and `Checkbox` primitives that own the classes; the fields built on them; delete `TimeInput`.                                                             | M    | Low    |
| UI7  | **Two right-click menu mechanisms.** The Radix `ContextMenu` family (11 exports) has one user, the Add panel; every other menu opens a `DropdownMenu` at a point, which also has a closing fix `ContextMenu` lacks.                                                                               | Move the Add panel to `useRowMenus`; delete `context-menu.tsx`.                                                                                                                         | S    | Low    |
| UI8  | **The "resolve a placed picture" idiom is copied in 8 to 10 components,** each with its own alt-text rule.                                                                                                                                                                                        | `placedPicture(value, context)` in `picture.tsx`.                                                                                                                                       | S    | Low    |
| UI9  | **`engine/src/puck/chrome.tsx` (786 lines) is four modules in one:** 260 lines of CSS, token reading, the selection outline and the quick-action bar. The Add button's placement lives in `spacing-handles.tsx`.                                                                                  | `chrome-css.ts`, `selection-outline.tsx`, `quick-action-bar.tsx`, `add-place.ts`.                                                                                                       | S–M  | Timing |
| UI10 | **The canvas handles share a measuring effect and drag wiring by copy,** three times. A local `px` helper is defined three times.                                                                                                                                                                 | `useCanvasMeasure` and `useGripDrag`. Grip placement has a history of flaky tests, so run the E2E specs slowed.                                                                         | M    | Medium |
| UI11 | **`puck-engine.tsx` hand-manages optional render-context parts.** `staticPage` lists 7 edit-only parts by name; nothing makes a new one be stripped.                                                                                                                                              | An `editOnly` mark in `render-context-sources.ts`; small `withParts` and `oncePerTurn` helpers.                                                                                         | S    | Low    |
| UI12 | **`themeCss` and `themeValuesCss` state the same declarations twice,** and `themeShape` a third time. `presets.ts` redeclares what `curated/palette.ts` exports, with a slightly different `warning`.                                                                                             | One declaration list both emit. Compiled CSS must stay identical.                                                                                                                       | S–M  | Medium |
| UI13 | **Oversized multi-component modules,** against the package's "one module per family" rule: `catalogue/layout.tsx` (970), `elements.tsx` (843, ten components), `sections.tsx` (610), `library.ts` (740).                                                                                          | Split by component: `header.tsx`, `footer.tsx`, `image.tsx`, `button.tsx`, `hero.tsx`, `faq.tsx`; `library.ts` into types, bindings, box classes and slots.                             | M    | Timing |
| UI14 | **64 hand-written option lists** of the same shape; `ALIGNMENTS` declared three times with different members.                                                                                                                                                                                     | A typed `optionsOf(prefix, VALUES)`. Check first that `pnpm ui-strings` still sees the keys.                                                                                            | S    | Low    |
| UI15 | **Small leftovers in the canvas chrome.** Hard-coded colours with no token; two definitions of the padding and margin tints; two Puck selectors written in `chrome.tsx:207` (anti-pattern 11); `MenuIcon` beside `StrokeIcon`.                                                                    | One PR.                                                                                                                                                                                 | S    | Low    |

### Output packages (OP)

| ID  | Finding                                                                                                                                                                                                                                                        | Cleanup                                                                                                                                          | Size | Risk   |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---- | ------ |
| OP1 | **`buildEvents` is one 495-line generator holding every export stage** (`pipeline/src/build.ts:331–825`). The page-cache key is held by a comment: "A new input of rendering must be added here".                                                              | Stage functions over a small `BuildState`. Derive the cache key from the object passed to the page renderer.                                     | M    | Medium |
| OP2 | **Component types are still named in Site Check and the pipeline** (anti-pattern 10). `new Set(["ContactForm", "Form"])` is in `site-check/src/rules/forms.ts:6`, `rules/privacy.ts:15` and `pipeline/src/thanks-page.ts:13`; about 14 more type names follow. | Flags on the definition, carried in `catalogue-data` as `mainHeading` is: what a form collects, where it posts, whether it embeds a third party. | S–M  | Low    |
| OP3 | **Nothing checks for unused strings.** Eight keys have no reference, among them `pages.cancel`, `site.settings.save` and `versionHistory.picture`.                                                                                                             | Delete them; add an unused-key pass to `check-ui-strings.ts`.                                                                                    | S    | Low    |

### Tests and tools (TS)

| ID   | Finding                                                                                                                                                                                                                                                                               | Cleanup                                                                                                                                                            | Size | Risk |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---- | ---- |
| TS1  | **App E2E specs have no shared fixture or locators.** `let app: ElectronApplication` is in 84 files; `.editor__canvas iframe` is typed 124 times in 86; `"Left panels"` 104 times; `selectHeading` is defined in 8 specs. No app spec uses `test.extend`, though the export specs do. | `e2e/app/test.ts` with `app` and `page` fixtures, and `e2e/app/editor.ts` with the locators. Move specs over area by area. Keep the launch-time allowance (#1582). | M–L  | Low  |
| TS2  | **Site-file set-up and temp-folder clean-up are copied per spec.** `ProjectStore.create` in 35 files; 24 files remove their folder with an `rm` that can throw in `afterEach`, though `removeWhenFree` was written for that.                                                          | A `siteFile` fixture. Replace the 24 `rm` calls first; that is small on its own.                                                                                   | M    | Low  |
| TS3  | **No shared site or media builders for unit tests.** `notFoundTitle: "` is typed 109 times in 86 files; a local `site()` is in 25 test files; 54 fake a media hash. `site-check` has the right helper, for itself only.                                                               | Move `siteWith`, `element`, `image` and `file` into `@webforge/test-utils`.                                                                                        | M    | Low  |
| TS4  | **43 unit-test files manage temp folders by hand,** beside `tempDirFactory`, which has 43 users.                                                                                                                                                                                      | A mechanical swap.                                                                                                                                                 | S    | Low  |
| TS5  | **`dialog-fit.spec.ts` is a 1,567-line spec with its own library,** and every new dialog edits it.                                                                                                                                                                                    | `dialog-fit/cases.ts` (the data), `keyboard.ts`, `run.ts`, and two specs.                                                                                          | S–M  | Low  |
| TS6  | **Each exported fixture site is spread over three files, and one spec blocks the network.** `export.setup.ts` is 913 lines with 12 set-ups; `blockNetwork` is private to one spec.                                                                                                    | One module per fixture site; an `openSite` helper; network blocking as an automatic fixture, turned off by the served specs.                                       | M    | Low  |
| TS7  | **Tools scripts each carry copies of shared helpers** because of a "no relative imports" rule whose reason no longer holds (`tools/src/ts-imports.ts` resolves them). `realGh` is defined four times; `scaffold.ts` is 1,293 lines for five scaffolds.                                | A `tools/src/lib/` for arguments, file walking, `gh`, text edits and names. Then one file per scaffold.                                                            | M    | Low  |
| TS8  | **The SFTP test server exists twice and has diverged:** the E2E copy guards paths above the root, the unit-test copy doesn't.                                                                                                                                                         | One server from a `@webforge/test-utils` subpath, as the fake Netlify is.                                                                                          | S    | Low  |
| TS9  | **Starting a built app over DevTools is written three times** (two packaged specs and the cold-start timing).                                                                                                                                                                         | `e2e/cdp-app.ts`.                                                                                                                                                  | S    | Low  |
| TS10 | **20 test files have machine-made names,** such as `zz-security-ipc-2-electron-log-registers-an-ipc-channel-ou.test.ts`. Nobody editing the unit finds its regression test.                                                                                                           | Rename to `<unit>.security.test.ts`, keeping the finding's number in the `describe`.                                                                               | S    | None |
| TS11 | **Leftovers in E2E.** The keychain skip condition typed 17 times; Puck selectors still written in about 12 spec lines (anti-pattern 11); 19 polls that return only true or false (anti-pattern 20).                                                                                   | `needsKeychain()`; add the selectors to `puck-dom.ts`; these fit in TS1's `editor.ts`.                                                                             | S    | Low  |
| TS12 | **Four READMEs describe an earlier state:** `tools/README.md` lists 18 of 28 scripts; `e2e/README.md` says the timings are not in CI; `test-utils` and `i18n` list fewer entries than exist.                                                                                          | Fix by hand, or generate the tools table from each script's header.                                                                                                | S    | None |

## Large files

Five files are over 850 lines today. None was in the 13 Nov list, so the size has moved rather than gone.

| File                                                   | Lines | Finding                                                          |
| ------------------------------------------------------ | ----- | ---------------------------------------------------------------- |
| `e2e/app/dialog-fit.spec.ts`                           | 1,567 | TS5                                                              |
| `tools/src/scaffold.ts`                                | 1,293 | TS7                                                              |
| `apps/desktop/src/renderer/theme/theme-edits.ts`       | 1,036 | Split by subject: tokens, looks, own themes, own colours         |
| `apps/desktop/src/renderer/add/section-preview.tsx`    | 1,009 | Split into sample data, the section preview and the item preview |
| `packages/site-components/src/catalogue/layout.tsx`    | 970   | UI13                                                             |
| `apps/desktop/src/main/assistant/assistant-service.ts` | 919   | MN6                                                              |
| `e2e/export/export.setup.ts`                           | 913   | TS6                                                              |

`packages/model/src/format-5-themes.ts` (992) is a frozen migration snapshot and stays.

## Issues

Every finding is filed: 46 issues, 66 days. The possible bugs and the small leftovers are in the Phase 5 milestone; the rest are in v1.1, not yet plan items. None is scheduled: each names a suggested stream, and the coordinator places it when the next block is planned. `spec/04` does not list them yet.

After filing, the 46 were read against each other for work listed twice, for pieces more than one of them needs, and for the order that follows. The results are under [Checked against each other](#checked-against-each-other) and [Order](#order), and on the issues themselves.

**1. Possible bugs and small leftovers (Phase 5, 8.5 days)**

| Issue | Findings                   | Days |
| ----- | -------------------------- | ---- |
| #1968 | P1, CD3 (part)             | 0.5  |
| #1969 | P2, MN7                    | 0.5  |
| #1970 | P4                         | 0.5  |
| #1971 | P5, RN13                   | 1    |
| #1972 | MN4, MN11, MN12, MN15      | 1    |
| #1973 | RN8, RN12, RN14 (part)     | 1    |
| #1974 | CD4, CD8, CD12, CD13       | 1    |
| #1975 | UI7, UI8, UI11, UI14, UI15 | 1    |
| #1976 | OP3                        | 0.5  |
| #1977 | TS4, TS8–TS12              | 1.5  |

**2. Test kits (v1.1, 10 days)**

| Issue | Findings              | Days |
| ----- | --------------------- | ---- |
| #1978 | TS1, TS2 (foundation) | 1.5  |
| #1979 | TS1, TS2 (the rest)   | 2    |
| #1980 | TS3                   | 1    |
| #1981 | MN13 (the fake IPC)   | 1    |
| #1982 | UI4                   | 1    |
| #1983 | TS6                   | 1.5  |
| #1984 | TS5                   | 0.5  |
| #1985 | TS7                   | 1.5  |

**3. Single definitions (v1.1, 28 days)**

| Issue | Findings         | Days |
| ----- | ---------------- | ---- |
| #1986 | MN2              | 1    |
| #1987 | MN1              | 4    |
| #1988 | MN3              | 1    |
| #1989 | MN8, MN9         | 2    |
| #1990 | CD2, CD3, CD11   | 2    |
| #1991 | CD1, CD9         | 3    |
| #1992 | CD5, CD6         | 1.5  |
| #1993 | CD7              | 1    |
| #1994 | CD10, UI5        | 1.5  |
| #1995 | OP2, RN14 (part) | 1    |
| #1996 | OP1              | 1.5  |
| #1997 | UI1              | 1.5  |
| #1998 | UI2              | 1    |
| #1999 | UI3, UI12        | 1.5  |
| #2000 | UI6              | 1.5  |
| #2001 | UI9, UI10        | 2    |
| #2002 | RN9              | 1    |

**4. Registries and file splits (v1.1, 19.5 days)**

| Issue | Findings                         | Days |
| ----- | -------------------------------- | ---- |
| #2003 | MN5, MN10                        | 2.5  |
| #2004 | MN6                              | 2    |
| #2005 | MN14                             | 1    |
| #2006 | RN1                              | 3    |
| #2007 | RN2, RN4                         | 1.5  |
| #2008 | RN3                              | 2    |
| #2009 | RN5, RN6                         | 2    |
| #2010 | RN7 and the two 1,000-line files | 2.5  |
| #2011 | RN10                             | 1    |
| #2012 | RN11                             | 1    |
| #2013 | UI13                             | 1    |

Three open issues from before the review touch the same files and are named on the new ones: #1643 (forms found by what they collect) with #1995, and #1640, #1641 and #1642 (section foundations) with #1997.

Two checks would stop the copies returning, and each is in an issue above:

- knip's `includeEntryExports` for the private packages (#1994);
- `as never` on an index added to `tools/biome/no-branded-id-cast.grit` (#1968).

One entry is worth adding to `docs/anti-patterns.md`, as it was found in main, the renderer and storage: **a dependency made optional for tests, so the code has a path production never takes** (MN9, MN10, RN10). #2011 adds it; #1989 and #2003 apply the same rule in main.

### Checked against each other

**No two issues are the same work, and none was closed.** Five pieces of work were listed on two issues each. Each now has one owner, and the other issue says so. The days are unchanged: each piece is small beside its issue.

| Listed twice                                        | Was on       | Now on | Why there                                                                    |
| --------------------------------------------------- | ------------ | ------ | ---------------------------------------------------------------------------- |
| `mapSiteNodes` for `withKeptCode` (CD9)             | #1974, #1991 | #1991  | It is built on the tree walker #1991 writes.                                 |
| The two component type names in the renderer (RN14) | #1973, #1995 | #1995  | They read the catalogue flags #1995 adds.                                    |
| Temp folders in main's tests (TS4, MN13)            | #1977, #1981 | #1977  | #1977 swaps every unit test to `tempDirFactory`.                             |
| `ShellLayout.tsx`'s four panel commands (RN2, RN7)  | #2007, #2010 | #2007  | The shell area registers them; the file is already under #2010's size limit. |
| Deleting `TimeInput` (UI5, UI6)                     | #1994, #2000 | #2000  | #2000 merges the two time controls; #1994 deletes what is left.              |

One acceptance criterion could not be met by its own issue: #1973 asked for no `window.webforge` outside the composition roots, but the start screen's 19 fallbacks are #2008's. #1973 now covers the four sites it names.

**No new foundation issue is needed.** Thirteen pieces are needed by more than one issue. Each already sits in one issue, which builds it, and the issues that use it now depend on that one:

| Shared piece                                                    | Built by | Used by                                                   |
| --------------------------------------------------------------- | -------- | --------------------------------------------------------- |
| `callMain`, one way to handle a failed call to main             | #1971    | #2009's `useLoaded`                                       |
| `disposers()` and `createEmitter`                               | #1973    | #2007's `registerCommandDialog`, #2006's overlay registry |
| `placedPicture`                                                 | #1975    | #1997, for the photo Team and Testimonials share          |
| Puck selector constants in `puck-dom.ts`, and `needsKeychain()` | #1977    | #1978's `editor(page)` locators and fixture               |
| The app specs' fixture and locators                             | #1978    | #1979                                                     |
| `fakeIpc()` for main's tests                                    | #1981    | #1987, #2003                                              |
| Typed events (`sendEvent`, `on`)                                | #1986    | #1987                                                     |
| `registerDomain`, a domain's handlers as one object             | #1987    | #1988's `withSite`, #2003                                 |
| A `ProjectSession` fixture with the inline writer               | #1989    | #2003's `projectDepsForTest()`                            |
| Model's id schemas and checked lookups in commands              | #1968    | #1990                                                     |
| The tree walker (`slotsOf`, `eachNode`, `mapNodes`)             | #1991    | #1990's `nodesAt`, #1994                                  |
| `CommandId`                                                     | #2002    | #2007                                                     |
| The window's services handed to editor areas                    | #2006    | #2011, and #2007 and #2008 through `App.tsx`              |

#1988 changed shape because of this: its stale-site check is now `withSite`, a wrapper around one method of a domain, where it was a second way to register a handler beside #1987's.

Two pairs need a word in each other's plan:

- **#1975 and #1976.** #1975's `optionsOf(prefix, VALUES)` passes a string key's prefix as a plain string, which #1976's unused-key check would not count as a use. Whichever lands second teaches the check that form.
- **#2007 and #2010.** #2007's `createPublishController` (the Publish command) and #2010's `createDestinationsController` (the Publish dialog) are the two halves of Publish's logic, and are planned together.

### Order

An issue starts when the ones it depends on have merged. Within a stream, the order below also keeps two issues off the same files at once. Days are each stream's total.

**Stream A (34 days).** The main chain (steps 5 to 10) and the renderer chain (steps 11 to 19) share no files, so a second stream could take either; A carries more than half the work as suggested.

| Step | Issue                             | Days | Waits for                         | Why here                                                                     |
| ---- | --------------------------------- | ---- | --------------------------------- | ---------------------------------------------------------------------------- |
| 1    | #1970, #1971, #1972, #1973, #1976 | 4    |                                   | Phase 5: the two bugs, and the helpers later issues use.                     |
| 2    | #1984                             | 0.5  |                                   | Every new dialog edits `dialog-fit.spec.ts`; split it before #1979 moves it. |
| 3    | #1978                             | 1.5  | #1977 (B)                         | The fixture, with ten specs moved.                                           |
| 4    | #1979                             | 2    | #1978, #1984                      | A PR per area, between the steps below.                                      |
| 5    | #1981                             | 1    |                                   | The fake IPC, before handlers change shape.                                  |
| 6    | #1986                             | 1    |                                   | Events, in the files #1987 rewrites.                                         |
| 7    | #1987                             | 4    | #1981, #1986                      | One domain first, then the rest.                                             |
| 8    | #1988                             | 1    | #1987                             | `withSite` wraps a domain's method.                                          |
| 9    | #2003                             | 2.5  | #1981, #1989 (B)                  | The same handler files as steps 7 and 8.                                     |
| 10   | #2005                             | 1    | #1972, #2003, #1989 and #2004 (B) | Moves only, so last in main.                                                 |
| 11   | #2002                             | 1    |                                   | Typed ids before a new helper takes one.                                     |
| 12   | #2006                             | 3    | #1973                             | Services for editor areas; it edits `App.tsx` first.                         |
| 13   | #2007                             | 1.5  | #1973, #2002, #2006               | The shell area and `registerCommandDialog`.                                  |
| 14   | #2008                             | 2    | #2007                             | The start screen lists the same areas.                                       |
| 15   | #2011                             | 1    | #2006                             | Makes required only what is not a service by then.                           |
| 16   | #2010                             | 2.5  | #2007, #2011                      | The two controllers, then the file splits.                                   |
| 17   | #2009                             | 2    | #1971, #2010                      | Converts the loads the controllers leave.                                    |
| 18   | #2000                             | 1.5  |                                   | Any time; agree the order with #1756 and #1757.                              |
| 19   | #2012                             | 1    | #2006 to #2011                    | Moves only, so last in the renderer.                                         |

**Stream B (19.5 days)**

| Step | Issue                      | Days | Waits for                   | Why here                                                             |
| ---- | -------------------------- | ---- | --------------------------- | -------------------------------------------------------------------- |
| 1    | #1968, #1969, #1974, #1977 | 3.5  |                             | Phase 5. #1977 unblocks A's fixture.                                 |
| 2    | #1985                      | 1.5  |                             | Before #1982, #1987 and #1997 change what the scaffolds write.       |
| 3    | #1980                      | 1    |                             | Builders for the core packages' tests, before those packages change. |
| 4    | #1989                      | 2    |                             | Its session fixture unblocks #2003 (A).                              |
| 5    | #1992                      | 1.5  | #1974                       | The same file, `store-types.ts`.                                     |
| 6    | #1993                      | 1    |                             |                                                                      |
| 7    | #1990                      | 2    | #1968, #1991's first PR (C) | `nodesAt` is built on the walker.                                    |
| 8    | #1995                      | 1    | #1643                       | It uses #1643's `collects`.                                          |
| 9    | #1996                      | 1.5  |                             |                                                                      |
| 10   | #1998                      | 1    |                             |                                                                      |
| 11   | #1983                      | 1.5  |                             |                                                                      |
| 12   | #2004                      | 2    |                             | Before #2005 (A) moves main's files.                                 |

**Stream C (12.5 days)**

| Step | Issue | Days | Waits for                      | Why here                                                                       |
| ---- | ----- | ---- | ------------------------------ | ------------------------------------------------------------------------------ |
| 1    | #1975 | 1    |                                | Phase 5; with #1976 (A) for `optionsOf`.                                       |
| 2    | #1991 | 3    |                                | Its first PR unblocks #1990 (B).                                               |
| 3    | #1997 | 1.5  | #1975                          | Before #1640, #1641 and #1642 add to the same section families.                |
| 4    | #1999 | 1.5  |                                |                                                                                |
| 5    | #1982 | 1    |                                | After #1985 (B), so the scaffold is edited once.                               |
| 6    | #2001 | 2    | #1975                          | The file split, then the hooks.                                                |
| 7    | #1994 | 1.5  |                                | After #1974, #1991, #1992, #1999 and #2000, which add, move or delete exports. |
| 8    | #2013 | 1    | #1975, #1995 (B), #1997, #1999 | Moves only, so last in the catalogue.                                          |

**What starts first.** Nothing waits on the bugs (#1968 to #1971). Five issues unblock the most and wait for nothing: #1973, #1975, #1977, #1981 and #1991. The four that only move files (#2005, #2012, #2013 and #1979's per-area PRs) conflict with open PRs and belong between blocks of feature work.

## Keep doing

- **One IPC path:** `registerIpcHandler` checks the sender and parses both ways, and `main/app.test.ts` checks every channel is handled.
- **Exhaustive `satisfies` maps:** `FIELD_KINDS`, `MAIN_TOOL_HANDLERS`, `RENDER_CONTEXT_SOURCES`, the worker's `JobHandlers`.
- **Commands as data,** with the AI tools derived from them and `summarize` required by the type.
- **Storage's write discipline:** every `ProjectStore` write goes through `#write`, held by a test.
- **Clean layering** in the core packages: model depends on errors and zod only; history has no model import.
- **The area model** in the renderer, with services checked before anything registers.
- **Plain-module logic with direct tests** where it was extracted: `edit-panel-controller.ts`, `publish-flow.ts`, `layers.ts`.
- **`defineComponent` and the table-driven `appearance.ts`,** where a new control is one row.
- **Site Check's rules and the publishers:** one shape each, capabilities as named fields, one registry.
- **Generated indexes with staleness tests,** and tools scripts written as `main(args, deps)`.
- **E2E helpers with one owner each** (`settled`, `drag` with `into`, `cutText`), and checks that are broken on purpose to prove they catch.

## Not confirmed

- **P1** (#1968) was traced by reading. It depends on `site.sharedSections` being an ordinary object after parsing, which was not run.
- **P2:** the two rules differ in code; whether a person can reach a wrong outcome on macOS was not shown.
- **P4** was not looked at in the running app.
- **Unused exports and strings** (CD10, UI5, OP3) come from text scans. A name used only through an alias would be over-counted, and some exports may be kept for planned work.
- **Scaffolds** (E2) are marked fixed from reading; neither was run through `pnpm check`.
- **`staticPage` and `belowHeader`:** `puck-engine.tsx:627–636` strips `joinedHeader` and `pageHeading` but not `belowHeader`. It may be harmless.
- **Old site-file formats in storage:** format 1 is handled in four separate places, so a format 3 would probably need a conditional in each. Not traced.
- **Helper tests in Playwright:** four specs test helpers with no app launched. Whether moving them to Vitest would save shard time was not measured.
