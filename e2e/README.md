# @webforge/e2e

End-to-end tests with Playwright: the real desktop app (Playwright's Electron support) and the sites it exports (Chromium, Firefox and WebKit).

| Folder               | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/`               | Electron app tests. `smoke.spec.ts` checks the shell: window and version (main → IPC → preload → renderer), creating and opening a `.wforge` site, no errors in the renderer; `security.spec.ts` its lock-down: OS sandbox, no Node in the renderer, strict CSP, pop-ups and navigation blocked                                                                                                                                                                                                                      |
| `app/export.spec.ts` | **Export site** from the editor: the page is built in the export utility process and written to the chosen folder; folders with other files are refused                                                                                                                                                                                                                                                                                                                                                              |
| `export/`            | `export.setup.ts` exports the fixture sites, each a module of `export/sites/` (the fixture and its themed copy through the app, the others through the pipeline); the specs then open them from disk (`file://`) in Chromium, Firefox and WebKit with the network blocked: styles, fonts, image, links, mobile menu, FAQ keyboard access, axe (X1, C8)                                                                                                                                                               |
| `packaged/`          | Tests of the packaged app (`pnpm e2e:packaged`): its Fuses and icon; the fonts, notices, templates, bridge and Help it ships beside `app.asar`; the editor loaded from `webforge-app://`; a `.wforge` opened from the command line or double-clicked; an SFTP sign-in with ssh2's JavaScript; and on Windows, an installed version updating itself from a local feed (`update.spec.ts`). Both start the built app over DevTools (`cdp-app.ts`)                                                                       |
| `visual/`            | Stories and templates (`pnpm visual`): every Storybook story of `packages/editor-ui` and `packages/site-components` in dark and light, and every page of every template (`template-pages.spec.ts`), with axe (no serious or critical violations) and, in CI's Linux container, a screenshot compared with `visual/__screenshots__/` (R8)                                                                                                                                                                             |
| `perf/`              | The app's timings (`pnpm e2e:perf`): typing, dragging, undo/redo and memory on a 225-element page, and the cold start, against architecture §10 ([ADR 0007](../docs/adr/0007-large-page-performance.md)). In CI nightly on Windows and macOS (the Performance job), from Run workflow and on the release pull request, which a miss can fail; never on any other pull request, as a shared runner's timings are too noisy to gate one. Its figures gate on Windows and Linux; on macOS they're reported only (#2386) |

Templates' accessibility (standards §5) is checked in `visual/`: axe on every page of every template (`template-pages.spec.ts`, the `template-pages` project).

## Running

Once per machine, install the browsers for the exported-site tests:

```sh
pnpm --filter @webforge/e2e exec playwright install chromium firefox webkit
```

Then, from the repository root:

```sh
pnpm e2e
```

This builds `apps/desktop` and runs the tests against the production build (`out/`, loaded from `file://`), with the Electron version that `apps/desktop` depends on. On Linux, run it under a virtual display (`xvfb-run --auto-servernum pnpm e2e`); CI does this.

CI runs the tests in parts side by side on each OS (#1286): the app's (`--project=app`) in groups, four on Linux (#2910) and Windows (#2724) and five on macOS, and the exported site's (`--project=export-setup` and the browsers) in a job of its own, whose exported site Linux's Firefox and WebKit job opens. macOS's parts run nightly, for a release and from "Run workflow" only (#2910).

**On a pull request, Windows opens the exported sites in Chromium only** (#3067; product owner, 28 Dec 2026). Its job says so with a notice, "Browsers left out on Windows". Edge, Firefox and WebKit run there nightly, for a release and from "Run workflow", where Windows and macOS each have two jobs: `export` (Chromium, and Edge on Windows) and `export-firefox-webkit`. To check a change in all of them before it merges, run `gh workflow run ci.yml --ref <branch>`.

The app's groups take about the same time (#2133). Playwright's `--shard` splits by test count, and the app's specs differ a lot (a drag spec runs for minutes, a menu spec for seconds), so `tools/src/e2e-groups.ts` splits them by each spec's time on that system instead, from `e2e/app-durations.json`: the longest spec first, to the group with the least time so far. A spec the file doesn't have yet counts as the median. `pnpm e2e-durations` measures the file again from CI's logs; run it after adding, removing or splitting a spec, and commit the result (`docs/commands.md`). Playwright stops a part after 26 minutes on CI, and after 30 on macOS, whose slowest runners take a whole group up to 1.9 times longer (#2224); `pnpm e2e-durations --check` prints how close each comes to its limit, with every other job of CI, and fails when one is over 75%. To run one part locally, or see the groups:

```sh
pnpm e2e --project=app $(node tools/src/e2e-groups.ts windows 2/4)
pnpm e2e-groups macos --summary
pnpm e2e --project=export-setup --project=export-chromium
```

An exported-site test that fails also says which of the site's own requests failed, with the browser's error, and on Windows how the machine's TCP connections stood: a count by state and the number of dynamic ports, never an address (`export/failure-report.ts`, #1892). It's attached to the test as "failed requests and connections" and printed in its output.

In Chromium and Edge, an exported-site test runs once more only when its run failed and the site's own server refused a request with `net::ERR_NO_BUFFER_SPACE`, which Windows runners give now and then (#1892; product owner, 6 Dec 2026). Any other failure, a 404 or a page error fails it as before, and so does a second failure: a retry after any other failure fails at once, saying why (`export/buffer-space-retry.ts`). Each retry is a notice on the CI job, "Ran again on ERR_NO_BUFFER_SPACE (#1892)", and an annotation on the test in the report.

Three guards stop a run going quiet until the job's time limit, or failing without saying why (#2043, #2563):

- **The exported site's tests close each worker's browser within 35 s** (`browserClosesInTime`, `export/test.ts`). If it hasn't closed, they end the processes that worker launched, by their ids. Playwright's own close has no time limit, and a worker that is closing holds up the next project.
- **Edge opens a first page within 20 s, before any test** (`firstPageInTime`, `export/test.ts`). If none comes, the job fails, with a warning and a section of its summary naming any WebKit process or `Playwright.exe` still running, and when each started. This check launches nothing again: that would be a retry, which #1892's rule doesn't allow. Playwright's next worker, and the retry it refuses, launch Edge as after any failure. On Windows CI, each browser's launch also logs how many of the browsers' processes are running. Warnings and summary lines go through `workflow-commands.ts`, which escapes them as GitHub needs.
- **In CI, the app's and the exported site's suites and the packaged app's have a stall watch** (`stall-watch.reporter.ts`). It acts when nothing has happened for five minutes between tests, or for three minutes past a running test's own timeout. A step or a line of output counts as something happening. It prints where the run stopped and the runner's processes still alive, then ends the runner's workers, so the run goes on, writes its report and fails. The visual suite (six workers) and the timings (`e2e:perf`) don't have it.
- **In CI, a test that took half of its own limit or more is named in the log** (`long-test.reporter.ts`, #3084), as "Long test: 45.2 s of its 60 s limit: …". The weekly look back lists them (`pnpm e2e-durations --check`), so one is seen before a slow runner fails it. The unit tests have the same, from `@webforge/test-run`.
- **A story with no frame is checked by axe the quicker way** (`checkWithAxe`, `visual/axe.ts`, #3084), which can't look inside a frame of another origin; a page with one is checked the longer way. `visual/axe.spec.ts` holds that a fault inside a sandboxed frame is still found.

To check that a test waiting on timing, such as a drag, holds on a busy runner, slow the app's renderer from the moment its canvas shows (`waitForCanvas`) with `WEBFORGE_E2E_CPU_SLOWDOWN`, how many times slower, and repeat it ([anti-pattern 22](../docs/anti-patterns.md)):

```sh
WEBFORGE_E2E_CPU_SLOWDOWN=3 pnpm --filter @webforge/e2e exec playwright test --project=app app/shared-layout.spec.ts --repeat-each 20
```

In PowerShell:

```powershell
$env:WEBFORGE_E2E_CPU_SLOWDOWN=3; pnpm --filter @webforge/e2e exec playwright test --project=app app/shared-layout.spec.ts --repeat-each 20
```

That stays set for the rest of the session: `Remove-Item Env:WEBFORGE_E2E_CPU_SLOWDOWN` turns it off.

```sh
pnpm e2e:packaged
```

This packages the app with `electron-builder --dir` (asar, Fuses, unpacked better-sqlite3) and runs `packaged/` against the packaged executable on Windows or macOS. Fuses switch off `--inspect`, so these tests start the executable themselves and connect over the Chrome DevTools Protocol; they reach the renderer only ([ADR 0003](../docs/adr/0003-wforge-sqlite-storage.md)).

```sh
pnpm visual
```

This builds the editor UI's Storybook (`packages/editor-ui/storybook-static`, served on 127.0.0.1 by `visual/serve-storybook.ts`) and runs `visual/` in Chromium: axe on every story in both themes. Screenshots are compared only with `VISUAL_SCREENSHOTS=1`, which CI sets in the pinned `mcr.microsoft.com/playwright` Linux container, because fonts and anti-aliasing differ between machines. To make or update screenshots before CI, run `pnpm visual:docker` (Docker Desktop running): it runs these tests in that same container on this machine and writes screenshots for new stories into `visual/__screenshots__/`; after an intended visual change, `pnpm visual:docker --update` rewrites the changed ones. When a change affects many stories, `pnpm visual:github` has GitHub redraw them instead, in the same container, and puts the changed files here without taking the machine (#2951, `docs/commands.md`). Commit them with the PR. If a PR reaches CI without them, CI writes the missing ones, fails, and uploads them as the `visual-screenshots` artifact. CI runs the stories and templates in three shards side by side (`--shard=1/3` and so on, #1347), each with Playwright's two workers: more made screenshots time out under load (#754).

```sh
pnpm e2e:perf
```

This builds the app in perf mode (`electron-vite build --mode perf`, which adds the `__webforgePerf` hooks for loading a large page and adding history steps) and runs `perf/`. Results are printed and written to `perf-results/large-page.json` (git-ignored; outside `test-results/`, which every Playwright run empties). Every figure held to a budget goes through `holdToBudget` (`app/budget.ts`), which prints it and notes a miss as `over budget` (in CI, also a warning on the run's page and a line of the job's summary). On Windows and Linux a miss fails softly, so every measurement is still recorded; on macOS it's reported only (#2386), as the same commit's timings on its runner varied twofold within half an hour. A few figures are reported only on every system, through `reportOverBudget`: the first cold start on a new profile, a commit end to end, and the first unasked change. On every system a spec that errors (a page that doesn't load, an Undo that doesn't undo) still fails. `perf/cold-start.perf.ts` starts the app itself rather than through Playwright's launcher, which holds Electron's `ready` back, and connects to its window over DevTools: it times each stage from the launch to an editable canvas (#891), from the line a perf build's main process logs and the window's own marks, and writes them to `perf-results/cold-start.json`, the first launch on a new profile apart from the later ones. The later ones' median is held to §10's 3 s, and a miss prints each step's time, on Windows beside its usual one on CI's runner (`perf/cold-start-stages.ts`, #2992). It times launches without a site too, to the start screen's first render (`startScreen`, #896). Timings depend on the machine; compare runs on the same one. Afterwards run `pnpm e2e` (or rebuild) before the other tests: the smoke test checks that normal builds don't contain the hooks.

## Writing tests

- **Every check the suite makes has a fixture that fails on purpose** (#1835), and a test that shows the check catches it: a check that can't fail passes on what it should catch. `app/dialog-fit-checks.spec.ts`'s last test, `app/edit-panel.spec.ts`'s cut text, and `visual/stories.spec.ts`'s failing plays and cut text (#1865) do.
- **No story cuts text short without a tooltip** (#1865): every editor story is checked by `visual/cut-text-faults.ts`, after the control-edges check. A fault filed and not yet fixed is in `KNOWN_CUT`, with its issue: what a story cuts must be listed, and at least one listed text must still be cut, so once it's fixed, the entry comes out (`docs/extending.md`, Tests and stories).
- **How a new app spec starts** (#1978): import `test` and `expect` from `app/test.ts`, not from `@playwright/test`, and take the app and its window as the test's fixtures:

  ```ts
  import { editor } from "./editor.js";
  import { expect, test } from "./test.js";

  test.use({ siteFile: { name: "Bakery", build: (site) => { /* its pages, layout, media */ } } });

  test("does what it does", async ({ page }) => {
    const { right, selectHeading } = editor(page);
    await selectHeading();
    await expect(right.getByRole("heading", { name: "Heading", exact: true })).toBeVisible();
  });
  ```

  - **`app`** is launched for the test, with `test.use({ launch })`'s options (`launchDesktopApp`'s), and closed after it, whether it passed or failed. **`page`** is its first window, with the canvas waited for unless `launch: { site: false }`. Each test gets a user data folder of its own (unless `launch: { userDataDir }` gives one), removed when the test ends.
  - **`siteFile`** writes a new site that `build` changes (its pages, layout and media, with the `ProjectStore` for files such as pictures) to a folder of the test's own in the system's temporary folder, opens it, and removes the folder after. Without it, the app opens a new, empty site.
  - **`folder`** is a folder of the test's own in the system's temporary folder, for the files it makes (a site it saves, an export). The fixture removes it only once every app the test launched has gone, and fails the test naming it if one still runs (#2342), so a spec never removes it itself: an `afterEach` runs before the fixture closes the app. The folder is made before the app launches, so files the app needs from its start (a site it opens, user data it reads) go there from the spec's own `launch` override, `launch: async ({ launch, folder }, use) => ...` (`writeSite` from `app/test.ts` writes a site there as `siteFile` does), and the guard covers them once the app has launched. An app whose launch fails part way is closed by the launch itself (#2292), and its folder is then removed without the guard's check. No spec on the fixture makes a folder of its own for them (#2377); `dialog-fit`'s rounds launch without it.
  - **A failed test keeps a screenshot of the window** (an attachment named `window`), besides Playwright's own page snapshot and the steps.
  - **`editor(page)`** (`app/editor.ts`) gives the editor's parts, each written once: `canvas`, `left`, `right`, `leftStrip`, `rightStrip`, `drawer`, `toolbar` and `undoSteps`, with `selectHeading`, `selectSection`, `boxOf`, `addFromPanel` and `layersRow`. Their selectors are written once, in `app/selectors.ts`, which helpers such as `canvas-click.ts` import too. The side panels come from `sidePanels(page)` (`app/side-panels.ts`), which a helper `editor.ts` imports takes directly; the Biome plugin `no-inline-side-panels` refuses their names anywhere else in `e2e`, except, by exact path, `accessibility.spec.ts` and `small-window.spec.ts`, which use the names themselves (#2441). A spec needs no launch, clean-up or locator code of its own.
  - **`relaunch()` starts the app again on the same user data,** as a person quits and opens it (#1979): it closes the test's app first, as its single-instance lock would end the next, and gives the new `{ app, page }`. Preferences carry over; `relaunch({ freshUserData: true })` starts instead on new user data, as on another computer, so what the app shows of a site can only come from its file. The site it opens is the test's `siteFile` again, or one in `args` the test keeps; without either, a new, empty one. A second instance running beside the first is `launchSecondInstance()`, as `copy-paste` starts one.
- **Every app spec takes its app from the fixture** (#1979). The Biome plugin `app-specs-use-fixture` (`tools/biome/`) refuses, in `e2e/app/**/*.spec.ts`, a spec's own `launchDesktopApp()` or Playwright's `_electron.launch()`, and a typed `.editor__canvas` selector (`selectors.ts` and `editor(page)` have them). `biome.json` excepts, by exact path, the specs that test the launch itself (`launch-failures`, `single-instance`, `startup`, `startup-stages`, `start-time`), `templates`' warm-up launch (#1595), and `security`: read-only checks of the app's security settings, which share one app to save a launch each, so a check that changes anything belongs in a spec on the fixture instead (#2375). `dialog-fit` and `dialog-fit-checks` launch an app per round, sized and themed, through `dialog-fit/run.ts`' `start()`, which isn't a spec. A spec that must launch the app itself is added to that list, by its exact path, with its reason in the plugin's own header (`tools/biome/app-specs-use-fixture.grit`): a `biome-ignore` for the plugin alone clears the call but not its import, which also needs `// biome-ignore lint/style/noRestrictedImports: <reason>`.
- **A module-level `let page`,** bound from the fixture in `beforeEach` (and from `relaunch()`'s result), is a stop-gap for a spec whose helpers read it; a new spec passes `page` to its helpers instead.
- **A check waits up to 30 s** (`expect.timeout` in the configs, #3099), and a test has a minute, so a step that stalls doesn't fail it. Don't give a check a limit of its own, unless it has to be shorter: `shortLimit(ms, "why")` from `@webforge/test-run/limits`, or `TRY_WAIT` and `LOOK_WAIT` from `app/budget.ts`. `tools/src/short-limits.test.ts` refuses one without a reason ([ADR 0014](../docs/adr/0014-time-budgets-under-load.md) §6). An `expect(…).toPass()` has no limit but the test's, so give it `OPEN_WAIT` where its message matters. On CI, a part of the suite stops after 10 failed tests.
- **A test's timeout doesn't include the app's start** (#1582): the time `launchDesktopApp()` and `waitForCanvas()` take is added to the running test's timeout, up to 60 s in all, so a slow runner's launch no longer eats the time of the test's own steps. A start that hangs still fails, at its own wait. A test that calls `test.setTimeout()` after its launch sets its whole timeout again, without the start's time: in a fixture spec the launch has always happened by the test's body, so a longer timeout goes in `test.describe.configure({ timeout })`, which applies before it. Older specs still call `test.setTimeout()` in a test's body, and #2393 moves them.
- **`browser` and `context` in an app spec are Playwright's own Chromium,** for a page Preview opens, never the app: its window is the fixture's `page`. A test opens Preview's pages in `context`, or in `browser.newContext({ viewport })` where it needs a size, and closes that context itself.
- Use `page` for the window (`page.evaluate()` callbacks run in the renderer) and `app.evaluate()` for the main process.
- Biome's Playwright rules apply here (no missing `await`, no `waitForTimeout`, no `page.pause()`).
- **Every dialog and panel fits the window:** the dialog-fit specs (#1433) open each dialog, menu and panel in `CASES` (`app/dialog-fit/cases.ts`), in nine rounds (960 × 600 and 1366 × 768 in Dark and Light, 1366 × 768 at 125% text, 1440 × 900 at 150% text for the dialogs alone, and, on Linux and Windows, 1280 × 670 at Windows' 150% display scaling and 1536 × 816 at its 125% with 125% text, #2639; the ninth, `1440-bar`, opens none of them, and checks the title bar alone, with every optional control on and room to spare at the least room there is, #2475, UR-16), each round a spec file of its own, `app/dialog-fit/<slug>.spec.ts`, that runs `fitRound()` (`app/dialog-fit/round.ts`, #2739), and hold each to `app/fits.ts`'s rules: inside the window and below the title bar, nothing scrolling sideways, no scrolling itself as well as a list inside it, its top still through its changes of state (Dark rounds), and the title bar fitting with its optional controls showing. In one round (960 × 600, Dark), each dialog's first and last controls also let Shift+Tab and Tab leave them (rule 7, #1650), and Tab goes round each dialog at a person's pace, waiting for each tooltip to open, and must never land on the dialog itself (rule 8, #1672): Radix's focus trap did that when a node left the dialog mid-Tab. In every round, a select whose choice is cut short must show it whole in its tooltip (rule 9, `cutSelects`, #2050), as each case opens and after each change of state. `app/tab-until.ts`'s `tabUntil` walks the keyboard to a target for checks like it, and names the stops it passed when it doesn't get there.
  - **On a pull request, Windows runs one round, 960 × 600 in Dark** (#3030), the smallest window and the one with rules 7 and 8, and its run's summary says so. It runs all nine at night, for a release and by hand, and on a pull request that changes the rounds, what they measure with, the window or the title bar, or Electron (`fit_paths` in `ci.yml`). Linux always runs all nine.
  - Each case is a step with soft checks, so one failing dialog doesn't hide the rest; a case that leaves something open, or whose `after` fails, starts the app again for the next, and the round lists it. A round stops after five cases it couldn't check, as something they share is broken then.
  - After the editor's cases and its title bar, each round closes the site with File › Close Site and opens the cases the start screen has too (`windows: BOTH`), then says how many it opened in each window (#2370). They're reported as "Settings, on the start screen", in `KNOWN_FAULTS` too, and counted towards their own five. Rules 7 and 8 aren't repeated there.
  - The Assistant panel is opened with the assistant off and with it on (#2657), a stand-in for LM Studio answering on `127.0.0.1` (`app/model-server.ts`): no key, no request off the computer, and nothing in the app for tests.
  - A fault filed and not yet fixed goes in `KNOWN_FAULTS`, with its issue, and the change of state it shows after where the case drives several. The check then asserts that exact rule still fails there, and fails once it passes, so the fix removes the entry. Nothing is skipped silently.
  - A failure names the case, the round and what was measured (anti-pattern 20). `app/dialog-fit-checks.spec.ts`'s last test breaks one dialog per rule on purpose, to show each check catches it.
- **Waiting for a dialog or popover to leave:** `expectGone(target, what)` from `app/gone.ts` (#1671) waits as `expect(target).toHaveCount(0)` does, within `OPEN_WAIT`, 30 s. If it's still there, its failure says what kept it: never closed, an exit animation still running, or a window that had stopped drawing. Use it for a wait like that which has flaked, as the Colour picker's (`app/colour-picker.ts`) and Save Version's did.
- **Answering a question** (an alert dialog: Delete Page's, Switch Theme's, Export's web address): `answerQuestion(question, answer, what)` from `app/questions.ts` (#2598). It waits until the question is ready for a click, clicks its answer, then waits for it to go with `expectGone`; anything clicked in it first (its _Don't ask again_ box) waits for `questionReady`. Every answer goes through it: a click made as the question opened was lost twice on Windows CI, and a count made while a question is open reads 0 either way, as the window behind it is hidden from the accessibility tree (anti-pattern 36).
- **Focus in an iframe:** check `document.activeElement === frame` with `expect.poll`, and again once the frame has committed its page (`framenavigated`; with the network blocked, only Chromium commits one), not `toBeFocused`. That also needs the page to hold the window's focus, which Chromium on macOS briefly says it doesn't while a frame swaps process (#2534); `export/exported-site.spec.ts`'s video test is the example.

- **Pressing something that moves:** `settled(target, name, { at })` from `app/settled.ts` (#1831) waits until `target` is in the same place across two looks 100 ms apart, and a press at `at` (its centre by default, in the window's pixels as Playwright's `position` is) would hit it, at the canvas's zoom; it returns its box. Use it before any press on the canvas or on something just drawn, and `{ at: false }` for a box only read. It's the one such wait: no spec keeps its own. A zoom or window size the canvas is still fitting is waited for with `settledFit` (`app/canvas-click.ts`), as a box that hasn't started to move is still too.
- **Sizing and zooming the window:** `sizeWindow(app, page, { width, height, zoom })` from `app/fits.ts` is the way to zoom, and the helper for sizing. It presses View's zoom keys for `zoom`, so the editor draws that zoom (#2256), in a window with no modal dialog or menu open and the focus in none, or fails naming what's in the way. It then sizes the window's content and waits until the page is that size, within a pixel. A window its screen can't hold at that size fails naming the screen's work area (#2274). The Biome plugin `no-interface-zoom-pref` refuses a zoom set through `prefs.set()`.
- **Selecting a section:** `selectSection(page, section?)` from `app/canvas-click.ts` (#1831) clicks the first Section (or `section`) in its bottom padding, once settled with that point its own, and waits for the Edit panel to show it.

- **Text cut short:** `cutText(root, selector)` from `app/cut-text.ts` (#1719) measures each element matching `selector` in `root`, and returns how many it measured (`checked`) and the text of each one cut (`cut`): wider than its own box, as `truncate` cuts it, or with a word split across two lines, as `overflow-wrap` breaks one (a break after "-", "/", "–" or "—" isn't a split). Give it boxes, not inline elements, whose width is 0: the Edit panel's label cells are `[data-field-label]`. `edit-panel.spec.ts` checks them at 960 × 600, 125% and 150% text, with the right column at its 200 px minimum, and breaks them on purpose to show the check catches a cut and a split; docs/ui-rules.md §6, item 2 proposes it for every panel.

### The exported site's fixture sites (#1983)

Each fixture site is a module of `export/sites/`, which exports one `FixtureSite`: its setup's title, its folder (`siteDir("<name>")`, under `WEBFORGE_EXPORTED_SITE_DIR`, which is the root of them all) and its `build(dir)`. `export/sites/index.ts` lists them, and `export.setup.ts` empties each one's folder and builds it, in that order. Adding a site is a module and its line in the list. The fixture site (`fixture/`) and its themed copy (`themed/`) are exported in one opening of the app, so `sites/fixture.ts` builds both; the others go through the export pipeline alone (`exportThroughPipeline`).

A build loads the app's launch, the site's store and the pipeline only when it runs, with `import()`: the specs import the site modules for their folders, and CI's Firefox and WebKit job runs them in Playwright's container without the setup.

A spec opens a page with `openSite(page, SITE, "about.html", "#hash")` from `export/test.ts`, and takes a page's `file://` address from `siteUrl(SITE, file)`; a served spec serves `SITE.dir` (`served-site.ts`).

### Nothing leaves the computer (#1983)

Every export test blocks each request that would leave the computer: anything but `file:`, `data:`, `blob:` and `about:` addresses and the sites the worker serves (`serveSite` lets its own origin through while it's open). Any other address on the computer is blocked too: a dev server's `localhost:5173` left in a site is one a visitor's computer wouldn't answer. It's `outsideRequests` in `export/test.ts`, an automatic fixture, so a spec does nothing to have it. WebSockets are blocked by the same rule (#2647): a socket to a site the worker serves goes through to it, and any other is closed before it connects and recorded as a request with the method `WEBSOCKET` (`WEBSOCKET wss://…`), which a spec takes or allows as it does any request. Playwright routes a socket by replacing the page's `WebSocket`, so one opened from a Web Worker isn't seen; an exported site starts no workers. A request a page made and the test didn't take fails the test once it has ended, naming each one ("requests that left the computer"); a test that has failed already has them attached and in its output instead, as its failure report leaves addresses outside the computer out.

A test that expects a request takes it: `outsideRequests.take(match)` returns the requests `match` accepts (every one, with no `match`) and clears them, and `outsideRequests.seen()` lists those not taken yet, for `expect.poll`. The video and map buttons (`exported-site.spec.ts`) and a form sent to its service (`forms.spec.ts`) take theirs. `outsideRequests.allow(match)` permits requests for the rest of the test, made or not: Accept all loads every embed (`consent.spec.ts`), but a browser asks for one out of view only once it's scrolled to. A spec that routes requests itself, as `consent-served.spec.ts` answers for Google, is tried first, since Playwright tries the newest route first. `network.spec.ts` checks the block, for requests and WebSockets: a test it doesn't fail is a failure. `serveSite` opens a WebSocket asked of it and greets it with `served`, so that spec can tell a socket that reached the site from one Playwright mocked.

### Motion is off (#1493)

Tests run with motion off, so none reads the screen while something on it still moves.

- **What's off:** every page asks for reduced motion, and has a sheet with no transitions and every animation over at once (`no-motion.ts`), as the editor's own reduced-motion rule. Transitions at 0 s: a short one on every element would give each a transition of every property, drawn at its old value for a frame (#1497). Animations at 0.01 ms, so `animationend` still fires: Radix's Presence waits for it to unmount what's closing. Nothing in the editor waits for `transitionend`.
- **The app:** `launchDesktopApp()` applies both to each window and frame, the canvas's included, from the test's side, as Playwright's `reducedMotion` doesn't reach Electron's windows.
- **The exported site:** its projects set `reducedMotion: "reduce"`, and `export/test.ts` adds a sheet with no transitions or animations at all, as no script of the site's waits for one's end with reduced motion, and WebKit didn't always finish a 0.01 ms one before a test read it. Its specs import `test` and `expect` from `./test.js`, never `test` from `@playwright/test`; Biome says so.

A test about motion itself turns it back on, and says why:

- **The app:** `launchDesktopApp({ motion: true })`. The performance suite does, as it measures what people wait for.
- **The exported site:** `test.use({ motion: true, reducedMotion: "no-preference" })` in its `describe`.
- **A test of reduced motion itself** still asks for it with `page.emulateMedia({ reducedMotion: "reduce" })`, so it reads the same either way.

### A window that isn't on screen

On Windows, a minimised test window still renders frames, and ignores a resize (`setContentSize`): it keeps its size, once restored too. A covered one renders as well, as Playwright's Electron loader passes `--disable-backgrounding-occluded-windows`. Only a hidden one (`hide()`) stops rendering, so the resizes, animation frames and observers a test waits on don't come until it's shown (#2421).

### Closing the app as a person does (#2433)

A test never closes the window with `window.close()` from the page: Electron destroys it with no `close` event, so main's last save never runs. The Biome rule `no-page-window-close` refuses it.

- **An app on the fixture:** close it with `BrowserWindow.close()` in main (`app.evaluate`).
- **One driven over DevTools** (the packaged app, `cold-start.perf.ts`): use `closeAsAPerson(child)` from `cdp-app.ts`. On Windows it sends the app's own windows `WM_CLOSE`, as the title bar's button does; on macOS and Linux it sends `SIGTERM`, which Electron turns into its quit.
- **To close at once after an edit,** inside autosave's 2 s, make the close ready first with `prepareCloseAsAPerson`, and call its `close()` after the edit. Its `dispose()` goes in a `finally`.
