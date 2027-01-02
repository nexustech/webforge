# 0028. Custom components: compiled in a process of their own, drawn in a hidden view, kept in the site file

- Status: Accepted
- Date: 2026-12-07
- Related: MO-7, MO-9…MO-13 ([product/33](../../research/product/33-motion-and-ai.md) §8 and §11), the trial's results ([#2088](https://github.com/nexustech/webforge/issues/2088), [#2089](https://github.com/nexustech/webforge/issues/2089)), [the implementation plan of 7 Dec 2026](../reviews/2026-12-07-motion-and-ai-plan.md) §5, [the security review of custom components](../reviews/2026-12-07-custom-components-security-review.md), [ADR 0012](0012-site-format-migrations.md), [ADR 0017](0017-site-code-in-the-export.md), [ADR 0019](0019-code-trust.md), [ADR 0023](0023-app-scheme-and-canvas-boundary.md), [architecture §3 and §9](../../spec/01-architecture.md)

## Context

The product owner adopted custom components on 7 Dec 2026 (MO-7). A person or an AI writes a component in TypeScript and React, and the export writes it as static HTML, with no React in the site (MO-9). An AI may write one, behind the check, the hidden view, the review card and trusted code (MO-10). The build comes after the first beta sessions (MO-11) (before the beta since 22 Dec 2026, PH6-22).

Three of the project's rules stand in the way, and none of them is relaxed:

- **No code of the site's runs in the editor's page** (ADR 0023, point 4). A component's `render` is code someone else may have written.
- **No native compiler is packaged** (ADR 0017). esbuild and SWC are binaries for each system.
- **Code from someone else's file is trusted only once its owner confirms it** (ADR 0019).

A trial (plan items 5.50 and 5.51) built the riskiest part on a branch that was thrown away: one component compiled, drawn in a hidden view and shown on the canvas, with hostile components, a TypeScript 6 type check, and measurements in CI on Linux, Windows and macOS. Its results are on #2088 and #2089. This ADR decides from them.

## Decision

### 1. Compiling: sucrase, in the export worker

- **sucrase** (3.35.1, MIT) turns a component's TSX into a CommonJS module. It is JavaScript, so it bundles into the worker, with nothing to package for each system.
- **Not TypeScript 6's `transpileModule`.** The trial measured both on the same component, in CI:

  |                                |  Linux | Windows |  macOS |
  | ------------------------------ | -----: | ------: | -----: |
  | sucrase, median of 3           | 0.7 ms |  1.0 ms | 0.7 ms |
  | `transpileModule`, median of 3 | 2.6 ms |  4.5 ms | 4.7 ms |

  sucrase is a chunk of 519 kB, loaded by the compile job only. TypeScript would put its 9 MB `typescript.js` into a worker that every export, preview and start-up uses. TypeScript 6 still ships, for the type check only, in a process of its own (point 8).

- **esbuild is still out,** as ADR 0017 decided: a native binary for each system.
- **The compile job is a worker job** with a paired outcome (#1989): a compiled module, or the check's errors. (Since 24 Dec 2026 it runs in a process of its own: see the amendment at the end.) It runs in the canvas styles worker, the long-lived instance of the export worker that starts with the editor, as in the trial: a style compile there waits 5–9 ms behind twenty component compiles (point 7).
- **The compile check refuses, before anything runs:**
  - an import of anything but `react`, `react/jsx-runtime` and `@webforge/component`. sucrase turns a dynamic `import()` into a `require`, so that is refused too;
  - `eval`, `Function` and `new Function`, by a read of the code. The hidden view's page policy, with no `unsafe-eval`, refuses them again;
  - a source longer than a set limit, before sucrase reads it, so a site file can't hand the worker an input of any size (S12). C2 sets the limit.
- **Compiled code is cached by the SHA-256 of its source, in memory only,** and never stored. In the trial, the first compile, which loads sucrase, took 6–14 ms in the worker, and later ones 0.7–1.5 ms, round trip from main.

### 2. Drawing: a hidden view of its own

- **A `BrowserWindow` that is never shown,** with:
  - its own partition, and its own scheme, `webforge-component://`, answered by main from memory: the page, its script and the compiled modules;
  - no preload, no Node, `sandbox` and `contextIsolation`, as every window has (`hardenWebContents`: no new windows, no navigation);
  - a page policy of `default-src 'none'; script-src 'self'; connect-src 'self'; img-src data:`;
  - a request filter on its session that cancels anything not on its own origin.

  (These let names be looked up and packets out: the amendment on the hidden view, 24 Dec 2026, closes both.)
- **A hidden `BrowserWindow`, not a `WebContentsView` with no window.** A `WebContentsView` is made to be shown inside a `BaseWindow`, and one hosted in a hidden `BaseWindow` is a window all the same, with the same exclusions to make. The app already draws pages off screen in hidden `BrowserWindow`s (`page-capture.ts`, for a page's picture or PDF), with the secure preferences and a partition of their own, and main already leaves those out of its window lists; the view follows that pattern. The trial didn't try a `WebContentsView`, and nothing it found needs one.
- **No code cache** on its scheme, as ADR 0023's amendment of 10 Nov requires of every scheme of the app's.
- **The view is not one of the app's windows.** As a `BrowserWindow`, the trial's view was counted by single-instance, the menus, the theme and zoom, and broke dozens of unrelated tests until it was left out. Main already leaves the Help window out with `helpWindows.is`, and the capture windows with `captureWindows.is` (`app.ts`); the view joins them as a third set (the trial's check was named `isComponentView`). Anything that lists the app's windows, or counts a test's pages, leaves it out.
  - **Nor does it keep the app running.** In the packaged trial, closing the editor's window no longer quit Webforge: the view was still an open window, so `window-all-closed` never fired. When the last of the app's own windows closes, main destroys the view, and quitting goes on as before.
- **One view, kept alive,** started on the first draw and again after a failure. It takes 83–112 MB of memory, about the same with one component or twenty. Starting one takes 43 ms on Linux, 100–130 ms on Windows and 280–390 ms on macOS, so one view for each draw would pay that every time.
- **Which view draws a component is decided on this computer, never from the site file,** which a file from someone else can fill as it likes:
  - **trusted code** (ADR 0019's `code-trust.json`) draws in the shared view;
  - **an AI's code its owner hasn't kept yet** (MO-10) **draws in a view of its own,** so it can't disturb the trusted components' realm. That a component is an AI's and not yet kept is known only from this session: the AI's tool call that wrote it and the review card that shows it, held in main's memory and recorded nowhere else. Nothing in a site file can make a component count as one. It has a view of its own because one component can disturb a shared one: in the trial, a component that replaced the page's `fetch` broke the way back for every other component until the timeout started a new view;
  - **any other untrusted component isn't drawn until its owner confirms it,** (but the check runs one once, shown to nobody: the amendment of 29 Dec 2026 on the check) and shows a placeholder, as research note 33 §8.2 decides: an imported component, one in someone else's site file, and an AI's unkept one once the site has been closed and opened again.
- **What the file's `kept` flag is for:** it records that a component is an AI's draft that wasn't kept, so a draft left on its review card isn't taken for a finished component. A file from someone else can set it, so it is never trust, never chooses a view, and never shows who wrote a component:
  - **_Keep_ and _Discard_ are offered only for a draft this session's AI wrote.**
  - **A component the file flags as a draft,** once the site is reopened or in a file from anywhere, is shown as a component to confirm, never as one the owner's AI wrote. It is trusted only through the window's `TrustedCode` service (ADR 0019's prompt, _Keep the Code…_ for it alone, or an accepted import: the amendment of 30 Dec 2026), so a file can't pass its code off as the owner's draft and skip the prompt.
  - **A draft's `kept: false` and a hostile file's `kept: false` or `kept: true`** are all untrusted code, not drawn until confirmed.
- **Draws from different components are queued fairly,** so one slow component doesn't hold up the others behind it.

### 3. What bounds a component

- **The draw timeout, not the renderer.** A draw that hasn't answered in 3 s is ended: main destroys the view, and the next draw starts a new one.
  - The trial's endless loop and its page takeover were both stopped this way, and the sample drew again after each, on all three systems.
  - **The renderer's own memory limit is no bound.** To find it, the trial lengthened the timeout to 120 s. A component that allocates in a loop killed its view at 5.9 s on Windows (`oom`) and 49 s on macOS (`crashed`). On Linux the view didn't die within the test's 3 minutes; the trial didn't record whether the 120 s timeout fired, nor whether destroying the view ended its process.
  - A `render` runs to its end before it returns, so a timeout that destroys the view ends an allocation inside it, provided destroying the view ends its renderer's process. C3 tests that on Linux: an allocating render's process is gone once its view is destroyed.
- **Main watches each view's memory** (`app.getAppMetrics`), and stops a view above a limit, for code that keeps allocating after a draw (a timer a module started).
  - **The limit is per view, starting at 512 MB:** between four and five times the most the trial measured (112 MB).
  - **At most two views run at once:** the trusted components' and, while an AI's unkept component is on screen, its own.
  - **The value is measured and tuned in the build** (C3, below), not fixed by this ADR.
- **(Replaced on 24 Dec 2026: see the amendment on the hidden view at the end.)** **A component is marked failing only once it is shown to be the cause,** except after a second memory stop the search couldn't explain (below). In the shared view one component can break the others' draws (point 2's `fetch`), so the component whose draw failed isn't always the one at fault:
  - **A draw in the shared view that dies or times out:** main starts a fresh view and draws that component again, alone. It is marked only if it fails again there. If it draws, it isn't marked, and the components that shared the old view are drawn again in the fresh one as they are needed, each one that then fails tried alone in turn.
  - **A view stopped for memory:** the process doesn't say whose code holds it, so main marks none straight away. It looks for the cause one component at a time, in one view that replaces the shared one, so there are still at most two views and the trusted components still have one:
    - each component that was in the stopped view is drawn there alone, in turn, and watched with the same limit for a set time, which C3 tunes with the limit; meanwhile the others keep their last drawn HTML, and their new draws wait;
    - the one that goes over alone is marked, and the shared view starts again with the rest;
    - if none goes over alone, none is marked and the shared view starts again. If the view is stopped for memory again in the session, every component that was in it both times is marked. **This is a deliberate fallback, and the one exception to the rule above:** it stops a cause the search couldn't find from stopping the view again and again. Its cost: a component that only shared the view may be marked, and then shows a placeholder, and fails the export (point 4), until its source changes or the session ends.
  - **An AI's own view** holds one component, so its failure marks that one.
  - **A marked component:** main answers its draws at once with nothing, the canvas stops asking, and no view is started for it again in the session. Changing its source clears the mark. In the trial, which had one hostile component in each test, a marked component started no further views.
- **What a draw returns is read up to 2 MB.** Main refuses the rest: a 50 MB result came back as `too-large`.

### 4. Drawing never blocks start-up or the opening of a site

As built in the trial, defining a component meant drawing it once, to learn its label, fields and defaults, and the editor's start waited for that. A component that allocates until its view dies held up the whole editor:

| ms from launch, in CI                                           |                         Linux | Windows |  macOS |
| --------------------------------------------------------------- | ----------------------------: | ------: | -----: |
| **Drawn at start:** the canvas shown                            | not measured (2 min at least) |   6,727 | 50,062 |
| **Descriptor stored, nothing drawn at start:** the canvas shown |                         2,015 |   2,492 |  3,873 |
| … the component added → its placeholder shown                   |                            98 |     169 |    299 |

So:

- **Each component's descriptor** (label, fields, defaults) **is stored in the site file** (point 6). The editor learns a component's shape without running its code.
- **The editor shows at once, with a placeholder** for any component not drawn yet, or marked failing.
- **No draw blocks start-up, the opening of a site, an export or a preview.** A component that can't be drawn when an export needs it is a failure in the export report, and its HTML is left out of the site. _Amended 27 Dec 2026 (#2163): an export and a publish wait for their draws, and stop if one can't be made just then: see [the last amendment](#amendment-27-dec-2026-625-2163-a-drawing-in-an-export-a-preview-and-a-publish)._
- **The descriptor is read when the source changes:** the hidden view evaluates `defineCustomComponent`'s result once, and the descriptor is stored with the source in the same history step.

### 5. The way back: a request to the view's own scheme

- **The view's page long-polls `next` for a job and POSTs its HTML to `result`,** both on `webforge-component://`. The scheme is registered with `supportFetchAPI`, and the page's policy allows `connect-src 'self'`.
- **Main reads at most 2 MB of a result,** and refuses the rest.
- **Not the debugger's `Runtime.evaluate`.** It was faster (0.7–1.7 ms a draw against 2.5–11 ms), but it holds the whole value in main's memory before anything can measure it.

### 6. Storage

- **A `components` part in the site file,** beside the theme, Media and Custom Code, so a backup, Version History, undo and a copy of the site all carry its components. Each component has:
  - its id, and a type name kept apart from built-in types and from another site's component of the same name;
  - its **source** (the TSX);
  - its **descriptor** (label, fields, defaults), checked against a zod schema;
  - the version of the component contract it was written for, so a later Webforge can migrate it or say it can't;
  - whether its owner has **kept** it (MO-10). Trust itself stays outside the file, as ADR 0019 decides.
- **It is a new part, so it takes a format step** (ADR 0012, as this decision amends it). _Built 23 Dec 2026 (C1, #2159): format 26, the part `components` in `packages/model/src/components.ts`. Its type is `custom:<id>`, its source at most 100,000 characters, and its descriptor's fields are the catalogue's (`fieldDataSchema`), without slots, code, a box's spacing or pages._
- **Compiled code isn't stored,** nor is drawn HTML. The export writes the HTML, and the draw cache is rebuilt each session.

**When C1 can merge.** A new part of the site file with a format step is a format change. The 7 Dec 2026 ruling that an optional setting with a safe default isn't one doesn't cover a new part. Nothing that changes the format merges during the beta (PH5-7), and item 87 of `spec/02` §7 puts the build after the first beta sessions. So **C1 can't merge during the beta: it lands after v1.0, unless the product owner rules otherwise.** _Amended 22 Dec 2026 (PH6-22, product owner): the build comes before the beta starts, no longer after the first beta sessions, so C1 merges before the beta if it is ready first; the rule that nothing changing the format merges during the beta stands, so if the beta starts first, C1 still waits for v1.0._

### 7. What a drawn component's HTML may hold

_Amended 27 Dec 2026 (6.25, #2163): the tokens, the cleaning and what is widened are as [that amendment](#amendment-27-dec-2026-625-2163-pictures-links-and-rich-text-in-a-drawing) says, which wins where this differs. Amended again 29 Dec 2026 (6.26, #2164): [`<button>` and the behaviours](#amendment-29-dec-2026-626-2164-webforges-scripts-and-button-in-a-drawing)._

**A value that needs the site's files or pages arrives as a token** that the pipeline replaces after the draw, as the view loads nothing but its own scheme:

- **Pictures:** an asset id, which the pipeline writes as the same `<picture>`, WebP and fallback that built-in elements get. The component sees `{ alt, width, height }` and a token for the source.
- **Links:** a page id or an address, written per page as a relative `href` after the draw, so one draw serves every page.
- **Rich text:** the site's sanitised HTML, put in place by a contract helper (`<RichText value={…} />`), never by `dangerouslySetInnerHTML` in the component.
- **Site Settings bindings:** resolved before the draw, and part of the draw key, so a changed setting draws again.

**One sanitiser for the canvas and the export,** so the two can't differ. It starts from Custom Code's (`sanitizeCustomCode`), which the trial ran on a hostile component's HTML on all three systems. It kept a relative `<img>`, a `data:` image, an `<a>`'s text without its `javascript:` link, SVG `<a>` and `<text>` without the web address, `class`, and a safe `style`. It dropped:

- `<script>` and what it held, and every `on…` handler;
- `<button>` (its text kept), SVG `<animate>`, and `<form>`, `<input>` and `<iframe>`;
- a `style` holding `url(https://…)`;
- `data-wf-carousel` and every `data-*`;
- `<picture>`, `<source>`, `srcset` and `loading`.

**Widened for custom components:**

- `srcset`, `<picture>`, `<source>` and `loading`, only as the pipeline writes them from an asset token, never from a component;
- `<button>`, for tier 2's behaviours;
- `data-wf-*` attributes, named by the behaviours that read them.

Nothing from the web and nothing that runs: X1 and S22's limits stand. The export's own check that the written site makes no external requests runs on a custom component's HTML as on any other.

**The canvas's class collection sees drawn HTML.** It rendered the page without it, so a drawn component's classes were never compiled, and nothing collected again when a draw arrived. The trial versioned the drawn HTML and collected again when it grew. A changed choice that brings a new class is styled 350–410 ms after the change, mostly the collection's scheduling: the style compile itself is 1.4–2.4 ms, and 5–9 ms with twenty compiles queued beside it.

### 8. The type check: TypeScript 6, in a process of its own

- **TypeScript 6.0.3** (Apache-2.0, as the npm alias `typescript6`), with its standard library, React's types and the contract's hand-written `.d.ts` in memory, in a utility process of its own.
- **It starts with the code view and stops when it closes.** The first check takes 0.6–0.8 s on Linux and Windows and 1.5 s on macOS, loading included. Later checks take 20–50 ms (85 ms once, on macOS), about as long as a draw. The process holds 248–268 MB while it runs, and adds 12.9 MB to `out/main`.
- **Type errors, not only syntax errors:** a misspelt field, a default of the wrong kind, a choice not among the options. These are the mistakes an AI's code makes too.
- **Worded for people.** TypeScript's text names `ValuesOf<…>`. The code view maps the common errors to sentences that name the field, and shows TypeScript's text behind _Details_.
- **TypeScript 6 is the last major version in JavaScript.** It will get fixes and no new language features. The contract is small and changes rarely, so that is acceptable here; TypeScript 7 is a native binary, which ADR 0017 keeps out.

### 9. Reversed

- **"No runtime plugin loader"** (plan item 2.19, and the [extensibility review of 24 Oct 2026](../reviews/2026-10-24-extensibility-review.md)). A site's own components are loaded while the editor runs. What made a loader wrong then still holds for any code with the editor's reach, so this is narrower: a component's code runs only in the hidden view, never in the editor's page, the worker or main.
- **GA4's plugin API, "long-term,"** is brought forward in this narrower form: a component, not a plugin. A gallery or marketplace online is still long-term.

## What the sandbox holds, and its limits

**What it holds.** Tested in the trial on Linux, Windows and macOS, with hostile components (#2088):

- **The editor, main and the person's files are out of reach.** A component's code runs only in the hidden view: a sandboxed renderer with no preload and no Node, on its own partition and scheme.
- **The network is out of reach.** The page's policy and the session's request filter both refuse every request off the view's origin. A `fetch`, a `new Image()` and an `<img>` from the web sent nothing.
- **No new windows and no navigation,** as for every window of the app's.
- **Nothing runs from text, and nothing else is loaded.** `eval`, `Function`, `require` and `import()` of anything but the contract are refused at compile, and the page's policy refuses `eval` again.
- **Only HTML comes back,** at most 2 MB, through the sanitiser. A script, handlers and `javascript:` links in a result ran nothing on the canvas.
- **Nothing a component writes reaches a published site as script** (tiers 1 and 2). The export writes the sanitised HTML.

**What it doesn't stop.** Each limit is accepted, or bounded by another part of this decision:

- **Time and memory.** A component can hang or allocate.
  - **Bounded by:** the 3 s timeout, the memory limit for each view, and marking it failing (point 3).
  - **Not measured:** the memory limit wasn't built in the trial. C3 builds and measures it.
- **The other components' draws.** Trusted components share one view, so one of them can break the others' draws until the view starts again. In the trial, a component that replaced the page's `fetch` did.
  - **Bounded by:** the timeout, a fresh view after a failure, a failing component drawn alone before it is marked (point 3), and a view of its own for an AI's code not yet kept (point 2).
  - **Accepted:** trusted components share a realm, as their owner confirmed each.
- **What its HTML says.** The sanitiser removes what runs or loads from the web, not what is misleading. A component can draw text that is false, or a link to a page the owner didn't mean. Its owner looks at it on the review card before keeping it, and Site Check's link rules apply to its links as to any other.
- **An exploit of Chromium's renderer.** The view's boundary is Chromium's renderer sandbox, the one every browser tab relies on. Code that broke out of a renderer and then out of its sandbox would reach the computer.
  - **Not tested:** the trial can't try it.
  - **The defence:** Electron kept current, as for every page the app shows.
- **What the compile check can't see.** It reads code, and a determined author can hide a call from a read. The hidden view, not the check, is what protects the editor; the check is there for clear errors and early refusals.
- **What the trial didn't try:**
  - timing side channels;
  - WebAssembly, or the GPU through a canvas or WebGL;
  - CPU work that slows the computer but finishes inside the 3 s.

  C3 sets the view's other web preferences to switch off what a component doesn't need (WebGL among them), and the review of the build tries each.

## The build, proposed

**Adopted by the product owner on 7 Dec 2026 (PH5-8),** as proposed below: F1 after the first beta sessions, C1 and what needs it after v1.0 (point 6), and plan review §3.3's refactors first. **Placed by the coordinator the same day:** F1 is plan item 5.62 ([#2158](https://github.com/nexustech/webforge/issues/2158)) in Phase 5; C1–C16 are 6.21–6.36 ([#2159](https://github.com/nexustech/webforge/issues/2159)–[#2174](https://github.com/nexustech/webforge/issues/2174)) in Phase 9, the release set by Phase 9's order. The text below is the proposal as it was put. **Amended 22 Dec 2026 (PH6-22, product owner):** custom components "Now, before beta": F1 (5.62) comes before the beta starts, and C1–C13 (6.21–6.33) moved to Phase 5, C1–C10 in stream B and C11–C13 in the AI queue; C14–C16 stay in Phase 9.

**For the product owner to decide, with its milestones** (MO-11 puts it after the first beta sessions). The estimates come from the trial; F1's from the places it found. The coordinator puts this to the product owner once this ADR has merged, and the plan change that adds the items follows that decision.

| Item                                                | What                                                                                                                                                                                                                                                                                                                                                                                                                                               |   Days |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -----: |
| **F1**                                              | A site's own component list ([plan §5.4](../reviews/2026-12-07-motion-and-ai-plan.md#54-f1-a-sites-own-component-list--after-t3-not-sized)), with the trial's additions: the export and the preview take the session's list, and the Add panel lists a changed one                                                                                                                                                                                 |      4 |
| **Phase 1: written by hand, tiers 1 and 2**         |                                                                                                                                                                                                                                                                                                                                                                                                                                                    | **15** |
| C1                                                  | The `components` part: schema, format step and migration, undo, Version History. After v1.0 (point 6); before the beta if it is ready first, since 22 Dec 2026 (PH6-22)                                                                                                                                                                                                                                                                            |      2 |
| C2                                                  | The compile job: sucrase, the import list, `eval` refused, a cap on the source's length (S12), cached by hash                                                                                                                                                                                                                                                                                                                                      |    1.5 |
| C3                                                  | The hidden view: its scheme, policy and request filter; the way back with its 2 MB limit; the timeout and the memory limit, measured and tuned; a failure confirmed by drawing the component alone before it is marked, and after a memory stop one component at a time, each for a set time, in the view that replaces the shared one; a Linux test that a destroyed view's process ends; a fair queue; out of the app's windows; S15's Fuse test |      3 |
| C4                                                  | The canvas: drawn HTML in place, placeholders, nothing blocking start-up, the class collection seeing draws                                                                                                                                                                                                                                                                                                                                        |    2.5 |
| C5                                                  | Export, preview and publish: the widened sanitiser; the tokens for pictures, links, rich text and Settings                                                                                                                                                                                                                                                                                                                                         |      3 |
| C6                                                  | Tier 2: a component names the behaviour it uses; `<button>` and `data-wf-*`                                                                                                                                                                                                                                                                                                                                                                        |    1.5 |
| C7                                                  | Importing a component file, untrusted and shown as a placeholder until confirmed; the Add panel; the help page                                                                                                                                                                                                                                                                                                                                     |    1.5 |
| **Phase 2: the check and the code view**            |                                                                                                                                                                                                                                                                                                                                                                                                                                                    |  **7** |
| C8                                                  | The check's five steps (product/33 §8.2), with errors worded for people                                                                                                                                                                                                                                                                                                                                                                            |      2 |
| C9                                                  | The type check: TypeScript 6 in a process of its own, started with the code view; the common errors reworded                                                                                                                                                                                                                                                                                                                                       |      2 |
| C10                                                 | The code view on CodeMirror, in Advanced mode, with errors beside the line; the help page                                                                                                                                                                                                                                                                                                                                                          |      3 |
| **Phase 3: the AI's two tools and the review card** |                                                                                                                                                                                                                                                                                                                                                                                                                                                    |  **5** |
| C11                                                 | Create and change: the whole file, the check's errors back to the AI, a limit on tries, one undo step                                                                                                                                                                                                                                                                                                                                              |      2 |
| C12                                                 | The review card: the component drawn, then kept or discarded; a view of its own for unkept code; _Keep_ only for this session's drafts, and a flagged draft from a file confirmed through `codeTrust.confirm`                                                                                                                                                                                                                                      |      2 |
| C13                                                 | The consent's wording for code sent to the model (MO-10), and S19's amendment in the tools                                                                                                                                                                                                                                                                                                                                                         |      1 |
| **Phase 4: _My components_**                        |                                                                                                                                                                                                                                                                                                                                                                                                                                                    |  **6** |
| C14                                                 | The library folder: _Save to My components_ and _Add from My components_, a thumbnail, a version                                                                                                                                                                                                                                                                                                                                                   |      3 |
| C15                                                 | Updates offered both ways; the contract's version, and migrating to it                                                                                                                                                                                                                                                                                                                                                                             |      2 |
| C16                                                 | A component exported as a file, and imported on another computer                                                                                                                                                                                                                                                                                                                                                                                   |      1 |

- **About 37 days with F1,** inside product/33's guess of 30 to 45 for phases 1 to 4.
- **The refactors of [plan §3.3](../reviews/2026-12-07-motion-and-ai-plan.md#33-before-the-custom-components-build) go first:** #1643, #1995, #1991, #1990, #1989, #2013, #1994, #1480 and #1983, and before F1 where they overlap.
- **Proposed milestones:** F1 and the build after the first beta sessions (item 87), not F1 in Phase 6 now.
- **Product/33's phase 5** (a script of its own; elements inside a component) stays unsized.

## Consequences

- **The editor's page stays free of the site's code.** ADR 0023's boundary holds: a component's code runs only in the hidden view, which has no route to the editor.
- **A component can cost the person time, not safety.** The worst a hostile one did in the trial was hang or crash its view, and the timeout, the memory limit and marking it failing bound that.
- **An AI's component can be drawn for its owner to look at before they keep it,** in its own view. It goes into the export only once kept (MO-10).
- **Every reader of the component list takes the site's** (F1): the editor, the export worker, the canvas's CSS, the catalogue, Site Check, the commands and the usage summary.
- **The tests a real build changes,** so its first PRs plan for them. The trial broke each of these:
  - `app.ts`'s length budget (`app.test.ts`, #985): the view's wiring goes in a module of its own;
  - `site-css.test.ts`'s call counts: the class collection runs again when a draw arrives;
  - `ipc-sessions.test.ts`: each new IPC channel is classified as the site's or another's;
  - `puck-engine.test.tsx`: a new render-context source is listed;
  - `scaffold.test.ts`: a new renderer folder with strings is registered;
  - dependency-cruiser, which can't resolve a Vite virtual module: the type check's library files need a rule or a real module;
  - the packaged tests: `appWindow` and the `.wforge` tests count the app's pages, and the hidden view is one; the quit test (R13d) fails if the view keeps the app running.
- **Rebuilding Puck's config for a changed list doesn't reset the canvas.** With one more component, the canvas's document wasn't reloaded and the selection was kept, on all three systems. The Add panel didn't list the new component, as it reads the fixed list: F1's scope.
- **The installers grow** by 2.1 MB on macOS and 1.7 MB on Windows, the type check included, and stay under the 150 MB budget (architecture §10).

## Amendment, 24 Dec 2026 (6.22, #2160): a process of its own for compiling

Point 1 had the compile run in the canvas styles worker. Building it showed that a source can hang the compiler, or fill its memory, so it runs apart from everything else.

- **The cap on the source's length doesn't bound the work.** sucrase reads nested arrow functions again for each level: 101 characters took 5 s, and 126 take minutes. An import's long name, used through a short alias, compiles 95,000 characters to 420 million.
- **A thread inside the canvas styles worker wasn't enough.** In the packaged app, on all three systems, a hung one was stopped within 15 ms. But when that 95,000-character source ran out of memory, V8 ended the whole process, and the canvas's styles with it.
- **So a utility process only compiles** (`worker/component-compiler.ts`, with main's side in `main/component-compiler.ts`).
  - It starts at the first compile, and stops two minutes after the last, as it takes 98 to 142 MB at rest. Starting it again takes 0.2 to 0.7 s.
  - Main sends it one source at a time: 15 s to start, then 5 s for the compile. Past either, main ends the process.
- **Inside it, one thread does the compiling,** which reads as one too many until you know that Electron takes no memory limit on a utility process. `--max-old-space-size=256`, as its `execArgv` or set from inside, left V8's limit at about 4 GB everywhere. A thread takes one: 256 MB.
  - V8 checks the limit as it clears memory, so a source can pass it for a moment. On Linux, in the finished process's trial (the table's last row), the 95,000-character source got as far as the compiler's own refusal of its size.
- **There is one way for it to end.** Past its limit, V8 ends either the thread or the process. The process exits when its thread does, so main sees an exit in both cases.

The trials, in the packaged app on CI's runners (24 Dec 2026). The process's own thread loaded the compiler too then, which it no longer does, so starting and resting should take less than this:

|                                                              |          Linux |        Windows |          macOS |
| ------------------------------------------------------------ | -------------: | -------------: | -------------: |
| Start, with the limited thread                               |     194–237 ms |     220–481 ms |     231–647 ms |
| Memory at rest (working set)                                 |         142 MB |      98–125 MB |         114 MB |
| 95,000 characters that compile to 420 million                |      exit, 134 |      exit, 134 |        exit, 6 |
| Memory filled with objects, or with arrays                   | exit, our code | exit, our code | exit, our code |
| Smallest limit for 99,700 characters of real component parts |          32 MB |          32 MB |          32 MB |
| Smallest limit for 99,600 characters of empty elements       |          64 MB |          64 MB |          64 MB |
| The same 95,000 characters, in the finished process          |      too large |  out of memory |  out of memory |

- **What main keeps, in memory only:**
  - compiled code and refusals, by the SHA-256 of the source. The compiler and its rules aren't in the key, since they can't change while Webforge runs; they would have to be if any of this were ever stored;
  - a source that ran out of time or memory twice, which is then answered at once.

  A changed source has another key, and closing the site forgets everything.
- **None of this is written up as a crash of Webforge's.** The finished process and main's side of it were tried in the packaged app on all three systems too: the canvas's styles worker was never restarted, and no report was written. Only main's side knows whether something was compiling, so the crash handlers leave this process's exits to it. An exit while nothing was compiling is still reported. V8's own abort also leaves a minidump, on this computer only, as any native crash does.
- **The check reads the code's syntax tree** (acorn, and acorn-walk, both MIT), not its text. `\u0065val("1")` and ``import/**/(`fs`)`` pass a search for the words, and "eval" in a sentence fails one. It also refuses:
  - a call of something's `.constructor`, which is the usual way round `Function`. That includes a harmless `new this.constructor()`;
  - a TypeScript `namespace`, which sucrase leaves out without a word;
  - `<!--` and `-->` where a script reads them as a comment and the check read them as code;
  - compiled code of more than ten times the longest source.
- **An import that's used only for its types, or not at all, is left out** instead of refused, as TypeScript leaves it out. No code of it is left to run.
- **The check still isn't a boundary.** A name built as the code runs gets past it. The hidden view's page policy (point 2) is what stops that.

## Amendment, 24 Dec 2026 (#2803): the components' contract, and what version 1 promises

Point 6 stores the version of the contract a component was written for, and this ADR didn't say what the contract holds, nor when its number changes. A component is written once and may never be touched again, so both are settled before the first one is made.

- **The contract is a package of its own,** `@webforge/component` (`packages/component`). It loads nothing but React, and only the hidden view loads it. Its types are written by hand in `contract.d.ts`, whose text C9 gives to the type check and C11 to an AI app, so what an AI is told and what is checked can't differ.
- **Version 1 offers** `defineCustomComponent` and `RichText`, and six kinds of field: `text` (a date too), `toggle`, `select`, `slider`, `richtext` and `list`. C5 adds `media` and `link`, each with its helper. Left out:
  - **an icon field:** a component can draw its own as inline SVG, so all that's missing is the picker;
  - **colours and spacing:** the Edit panel's format for them would become part of the promise. A `select` of theme colours does for most;
  - **a value for each device;**
  - **the Style tab for text and lists:** only a toggle, a select or a slider may be there, as in Webforge's own components (C4), since Copy Style takes what is.
- **What it promises,** for as long as Webforge opens files with `contract: 1`:
  - the two exports, the kinds and their options stay, and so does what `render` gets for each;
  - `render` gets every field, each a value its field allows. Main sees to that before a draw (C3): a value the field can't hold is replaced by the field's default;
  - `render` is called as a React component and drawn once to HTML. Hooks work; effects and event handlers never run.
- **What it doesn't promise:** how often `render` is called, and in what order; what's inside a rich text value, or inside what `defineCustomComponent` returns; the element `RichText` wraps its text in; and Tailwind's and daisyUI's class names, which Webforge's own sections depend on just as much.
- **Any change to what's offered makes a new number, additions included.** The number is all a file says. Without a new one, an older Webforge would open a component that uses a later helper and fail as it draws it, where it could have said that a newer version made it. Only a removal, or a changed meaning, needs a migration (C15).
- **Version 1 stayed open until C7 merged,** as nobody could put a component in a site before that, so C5, C6 and C8 added to it freely. C7 closed it (#2165): any change now makes version 2.
- **An edited component takes the current number,** as its source is checked against the current contract then. One that's only opened or drawn keeps its own.
- **Webforge ships one React.** A component written for an older number is drawn with the current one. When a new major removes something, the new number brings a look at what was removed, and a migration or a clear message. A test fails when React's major changes.
- **What a component says of itself is checked in main,** by `definedDescriptorSchema` (`packages/site-components`), as the view has just run someone else's code. It's stricter than the site file's own schema, which can't be tightened without a format step:
  - it takes only what the contract offers;
  - every field has a default, of a kind it can hold, and a list's items each have an id of their own;
  - no field has a name a theme's look goes by, such as `hover`.
- **A file made by hand can hold a component that fails it.** That one isn't compiled or drawn, and says why (C3). Its elements keep their values.

## Amendment, 24 Dec 2026 (6.23, #2161): the hidden view as built

Building the view showed that point 2's settings let data out, and that point 3's search for a component at fault could mark an innocent one. Both are replaced here. The rest of points 2, 3 and 5 stands.

### What else keeps a component's code in

- **WebRTC and DNS look-ups got past the page's policy and the request filter,** on all three systems: a component sent packets to a server of ours, and had names looked up, which can carry text. Now:
  - `setWebRTCIPHandlingPolicy("disable_non_proxied_udp")` stops WebRTC's packets and its look-ups;
  - Blink's setting `dnsPrefetchingEnabled=false`, given to this window only, stops `<link rel="dns-prefetch">`. Electron doesn't document it, so an E2E test reads Chromium's own network log on each system. If an upgrade drops it, the same switch for the whole app is the fallback;
  - the session's proxy leads nowhere (`255.255.255.255:1`, this computer's own addresses included), for anything the filter never sees.
- **`sandbox allow-scripts` in the page's policy** gives the page no origin. So it has no storage, and nothing a component leaves stays for the next one; it has no dialogs, downloads or pop-ups either. `worker-src 'none'` stops workers.
- **The view refuses every navigation,** the editor's own page included. WebGL and speech are off, and the page is muted.
- **The page takes off itself, before any component loads,** what could load main from inside the view:
  - `fetch`, `sendBeacon` and the rest of what sends a body: Chromium hands main all of it before main can refuse it. 300 MB took main to about 1 GB;
  - what makes blobs, which Chromium keeps in main's memory and not the view's;
  - `navigator.gpu`.

  It keeps its own copies of what it needs, so a component that replaces one breaks nothing.
- **Main bounds the rest:** one request for a job at a time, 20 requests from one job to the next, and an end to the view if main itself grows by 512 MB while it's open.
- **Tried with these on,** and reaching nothing: `preconnect`, `prefetch`, speculation rules, WebTransport, `location`, the clipboard, the camera, a frame, a worker, `eval`, WebGL, a download.

### Which component is to blame

**A component is marked failing only when it hangs, crashes, fills the memory or breaks the view in a view that has held no other.** It breaks the view when the page closes, asks main for too much or out of turn, or answers as it never does. Nobody innocent is marked, so point 3's search, and its fallback that marked every component in a view stopped twice, are gone.

- **Only a good drawing is believed from a view that has held another component.** Anything else (a lost view, an error, something that isn't a component, an answer too large, another descriptor) is tried again alone, in a new view that takes the shared one's place. That answer is the one that counts.
  - It fails alone too: it's marked if it hung, crashed, filled the memory or broke the view. Any other failure is kept as the answer for those values.
  - It draws alone: something else broke the view, nobody is marked, and **components stop sharing.** Each change of component then starts a view, so the one at fault is caught alone in ordinary use, and no draw waits for a search.
- **A view that fills its memory with nothing to draw** (a timer) marks its component if it has held only one. Otherwise nobody is marked and components stop sharing.
- **A crash or a broken view may be heard of late:** it came with nothing to draw, and main learns of it only once it asks for the next draw. So in a view that was already open, that draw is tried once more in a new one, and what happens there counts. **At the third time for the same component it's marked,** while its site is open: main hears of most before a draw, so three aren't the system's doing. Otherwise one that crashes at each second draw would start a view, and could leave a crash dump, every time.
- **They share again** once one is marked, after two minutes without a draw, or as the site closes.
- **What a view drew is forgotten when it's lost or turns out to have been wrong,** as any of it may be another component's doing. Main tells the editor as it finds out, which for a view lost with nothing to draw is at the next draw, and the editor drops its own copies and asks again.
- **Never marked for:**
  - **main's own growth.** It's measured from when the view opened, so an import of pictures, or a long day's editing, can end a view. That never counts against a component, not even alone, and components go on sharing;
  - a crash with nothing to draw, which can be the system's doing when it's short of memory;
  - a view that closes, or stops asking for its next job, with nothing to draw;
  - a view that ends as Webforge quits or its site closes.
- **A marked component** is answered at once, with no view, until its source changes or its site closes.
- **What it leaves open:** a component that leaks too slowly to pass the limit before another takes its turn is never marked, and does no harm, as its view goes each time. One that changes another's drawing without anything failing isn't noticed, which point 2 accepts for components their owner trusts. One whose timer closes or crashes its view after each draw, heard of before the next, is never counted or marked, as nothing at rest marks a component except its memory: it starts a view at each draw, and each crash can leave a dump.

### Its limits and its life

|                      | Limit                                                          | Then                                                                              |
| -------------------- | -------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Starting             | 15 s                                                           | Nobody's fault; not tried again for a minute                                      |
| A draw beside others | 3 s                                                            | Tried again alone                                                                 |
| A draw alone         | 10 s                                                           | Marked. A real component drew in 25 ms at most in CI, so a slow computer has room |
| A view's memory      | 512 MB, read every 250 ms in a draw and every second otherwise | As above                                                                          |
| No draw              | 2 minutes                                                      | The view ends, as the compiler does. Point 2 kept it alive                        |

- **Time is counted in main's own ticks,** so a computer that slept, or a busy main, uses up none of a component's time.
- **Components take turns,** and each one's own draws keep their order. While they don't share, one draws up to ten in a row, as each change starts a view.
- **There are never more than two views:** the shared one, or the one that took its place, and one more. That was C12's, for an AI's unkept component; the check takes it now while it runs (#2166), so C12 has to settle who has the second.

Measured in CI, on unpackaged Electron (24 Dec 2026):

|                                        |      Linux |    Windows |      macOS |
| -------------------------------------- | ---------: | ---------: | ---------: |
| Start                                  |   46–62 ms |   70–85 ms | 136–281 ms |
| A draw of 300 elements, there and back |   10–12 ms |   10–25 ms |   10–25 ms |
| Memory at rest                         |     104 MB |      92 MB |      92 MB |
| Memory when stopped at the limit       | 558–875 MB | 662–903 MB | 585–672 MB |
| A destroyed view's process gone after  |   11–41 ms |   13–41 ms |   20–59 ms |

- **A destroyed view's process always ends by itself,** a hung one on Linux too, so nothing kills it (S41). A test checks it on each system.
- **A view's end is no crash of Webforge's,** so no crash report is written, unless the view died before any component's code ran in it.
- **Native crash dumps are the exception.** A view that crashes leaves one, and on Linux one that main ends can too. It may hold the values being drawn. It stays on this computer, as the editor's own does, and nothing clears that folder.
- **In code,** main's lists of windows all come from `editorWindows()`, which leaves out Help's window and every one of `hiddenWindows`, where `captureWindows` went.

## Amendment, 25 Dec 2026 (6.24, #2162): a drawn component on the canvas as built

- **The editor asks, not the canvas.** It asks main to draw each element of a component on the page shown, with that component's own fields only. It asks for nothing until the canvas has shown the site with its styles, so neither the compiler nor a view starts while a site opens (point 4, S42). A test opens a site with three components that hang and checks the order.
- **One ask at a time for each component,** with the latest values. The last drawing stays until the next comes. What was drawn is kept by its values, up to 20 million characters, so a duplicate, an undo and a page shown again have theirs at once.
- **The HTML is cleaned where it's written** (point 7), once for each drawing, so nothing can hand the canvas HTML that skipped it. **At most 100,000 characters of one element are shown,** counted before the cleaning and after (#2163), which runs on the editor's own thread.
- **It's written in an element of its own,** a `<section>` or a `<div>`, which keeps in its margins and what it places (`relative isolate flow-root`). On the canvas `contain: layout` also keeps in a part fixed to the window, so it can't cover the editor's page.
- **A drawing waits for the CSS its classes need,** a second at the most for each element, so it's never seen unstyled first. Its classes are compiled at once, or together with others' as soon as a compile under way ends.
- **An element with nothing to show says why in its place:** not drawn yet, code not confirmed, values it can't be drawn with, its code at fault, a newer version's, or nothing left once cleaned. Main's own trouble (a view or the compiler that didn't start) is none of these: the last drawing stays, and it's asked for once more after a minute, then as the page changes.
- **A website has them since C5** (#2163): [the last amendment](#amendment-27-dec-2026-625-2163-a-drawing-in-an-export-a-preview-and-a-publish) says how.

## Amendment, 27 Dec 2026 (6.25, #2163): pictures, links and rich text in a drawing

Point 7 as built. It says how a value that needs the site's files or pages gets into a drawing, and what a drawing may hold.

- **A token is the name of a field, not an asset's or a page's id.** `<Picture>`, `<Link>` and `<RichText>` draw a place that names its field: `<img data-wf-field="photo">`, `<a data-wf-field="more">`, `<div data-wf-field="blurb">`. After the draw and the cleaning, Webforge puts the element's own value there (`filledDrawing`, in `packages/site-components`), on the canvas and in a build alike. So:
  - one draw serves every page, and changing a picture, a link or a text for another draws nothing again: a drawing is kept by whether there is one;
  - a text is cleaned once for all its places, and a drawing that comes to more than 500,000 characters with them isn't shown (`OWN_FILLED_MAX`), as one text can be in thousands of places. That's room for 100,000 of the component's own and twenty of the longest texts a field holds (20,000 each);
  - a component that writes a place by hand gets no more than its own field's value;
  - `srcset`, `<picture>`, `<source>` and `loading` aren't let through the cleaning at all, as only Webforge writes them, after it.
- **A component learns only whether there is one.** Each value is an object React refuses to print, and `undefined` while its field is empty. A picture's width, height and alt text aren't given to it: no component has needed them, and they can come with a later number.
- **A picture and a link have no default,** as a component can't know a site's pictures or pages. They start empty.
- **The alt text is always the person's own,** whatever a component writes. An empty picture shows the canvas's hint, at the size and shape the component gave the picture, and nothing on the website. An empty link still shows what's in it, going nowhere, without the classes that make it look like a link (`link`, `underline`, `hover:…`). One that's a button (`btn`) isn't on the website, as a Button without its link isn't (#1256), and the canvas shows it greyed, with the Button's hint.
- **Site Settings tokens are dropped** until a component's field can be bound to a setting, as nothing would use them.
- **The cleaning is stricter than Custom Code's,** which it starts from (`cleanOwnHtml`), as nothing cleans a drawing again on its way to a visitor. The canvas and the website get the same:
  - a component's own `<a href>` goes only to `mailto:`, `tel:` or `#…`, and its own `<img src>` is only a PNG, JPEG, GIF, WebP or AVIF written into the code (`data:`): never an SVG, as nothing in one is cleaned and its clips can keep Chromium drawing without end. Anywhere else is a field's, where its owner can change it and Site Check reads it;
  - a class that names an address is dropped, and so is one that styles the page round the component: a variant in brackets with a selector in its list that doesn't start with `&`, and the daisyUI classes that style `:root`. A test compiles every class and fails if that list is out of date;
  - a class may be written only with the characters Tailwind's own use, a `/` only between two values, as Tailwind writes it into the stylesheet as it is: a comment, a `{`, a `}` or a `;` in one would switch off the rules after it. A test holds that every class of Tailwind and daisyUI passes. An at-rule in brackets is a condition (`@media`, `@supports`, `@container`, `@starting-style`) or it's dropped. So is a `/` straight before a quote, and `theme(…)` or `--alpha(…)`, which Tailwind works out as it compiles, so what they come to can't be read in the name;
  - **those are the first of two checks, by name.** The second goes by what a class compiles to (`OwnClassGate`): Tailwind compiles each class alone, and it's refused when that CSS styles anything but the component's own element and what's in it, loads an address, or has a quote, bracket or comment left open. Tailwind's and daisyUI's own classes, with no value of their own, are let through though they name other classes of theirs, also after a variant in brackets (`max-[400px]:btn`), unless that variant could name a class itself. The canvas and the build use the same check;
  - only SVG's own tags are kept in an `<svg>`: a page's parser ends the drawing at any other, and a closing tag left over would close the component's own element;
  - ids, and what refers to them, start with the element's id, so two copies of a component don't share them.
- **Clips aren't supported.** `<clipPath>` stays out of the cleaning, as clips that clip each other keep Chromium drawing without end and no rule against that holds (PR 2962). A clipped shape shows uncut on the canvas and on the website, which the contract says and #2166's check names.
- **`<button>` and the behaviours** came with C6 (#2164): see its amendment.
- **A field in a list's item** is named `list/item/field`, the item by its id, encoded as part of an address is (#2942). No field's name can be that, so an element's own fields keep theirs. An item's `richtext`, `media` and `link` are drawn as a field's own are: the component is told only whether there is one, and gives its place. The contract has them from version 1.

## Amendment, 27 Dec 2026 (6.25, #2163): a drawing in an export, a preview and a publish

- **Main draws them before the build,** in the same hidden view as the canvas's, one element at a time and those alike once. A drawing is handed to the build's worker by what it was drawn from: the component and its fields' values. The worker runs none of the site's code, and takes no drawing from the editor.
- **Main draws only what its owner trusts** (ADR 0019). A preview, an export and a publish each leave out one whose code isn't kept, and its source goes to no worker.
- **Two ways of having no drawing are told apart:**
  - **The component's own doing** (its code, its values, a newer contract, code not kept, or nothing to show) leaves it out, and the export's report says why.
    - **One that hangs, crashes or fills the memory, as it's compiled or drawn, gets one more try in an export or a publish,** alone in a new view or compiler after all the rest, even one the canvas has marked: a sound component can run out of time on a very busy computer. If it fails again it's left out, as a component that always hangs can't be let stop every publish. A good drawing of it kept from before is used as it is, so the try goes to what failed. The canvas forgets that it failed once main draws or compiles it, and the editor's own check before a publish never goes by a time-out or a crash: main's has the last word. So a sound one can still go from a live site, on a computer too busy for it twice; the publish says what it leaves out from #2937.
  - **Webforge's own trouble,** such as a view that didn't start, is tried twice, the second time in a new view or compiler whatever the limit of one start a minute. Then an export, a publish or a page being saved as an image or a PDF stops, and the message names the item and where it is, and says it can be set to _Don't publish_. A preview and the versions' pictures go on without it.
- **The worker checks each drawing again,** whatever main checked, before it's in a page:
  - it's cleaned (point 7);
  - its classes go through the check the canvas uses, by what each compiles to, and those refused are taken out. The build then compiles them apart from the page's own, through that check again. A site's developer files list the classes that passed, and don't read its pages, as Tailwind would take a refused class back from a page's words;
  - it's read as a browser reads it, with `parse5`, in a section, a list's item and a table's cell. One that doesn't stay in its own element is left out, as a browser moves such markup and could end the page's own element with it. `parse5` only checks: the HTML written is the cleaned text. It loads at the first build that has a component, never at start-up.
- **A list's item in no list, or a table's part in no table, is refused wherever the component is,** though it does harm only inside a list or a table, as an element can be moved. The canvas and the report say which it is; the contract gives the fix.
- **A drawing with more than 400 different classes is shown nowhere,** on the canvas or the website, and both say why. Each class is compiled and checked alone first, which takes milliseconds for a heavy one, such as daisyUI's `select` after a variant: with 4,900 on a page, every compile passed its 20 seconds and nothing new on the canvas was styled. At the limits, a page of 20 ordinary components and two of 385 heavy classes each was styled 5 seconds after its site opened, and in 10 with 10 of the 12 threads of the computer busy.
- **The canvas compiles at most 3,000 classes of the site's own components together, 800 of them after a variant.** Variants are what make heavy ones without end; an ordinary class takes a tenth of a millisecond. Pages visited keep theirs until there are more; then only the page on screen counts. A page past it by itself, with well over twenty ordinary sections, shows the components that don't fit without their styles, in the editor only. Nothing on the canvas says so; the component's own error could (#2165).
- **What reaches out of a component's place is cut on the website as on the canvas,** 40 px past its edge, so a shadow shows. Safari has no `overflow-clip-margin`, so a shadow is cut at the edge there.
- **A picture deleted from Media counts as not chosen.** The component is drawn as if its field were empty, so what it puts round a picture goes too, on the canvas as on the website. The export's report and Site Check still name the picture, also when it was all the component showed, so the component is left out.
- **What a component drew counts on its page:**
  - an `<h1>` in it, with words or a picture, is the page's main heading, so no section's title is made one, and Site Check counts it;
  - a section of the site's own is one of those a theme's every second colour goes by, on the canvas and the website alike;
  - on a page shorter than the window, the Footer sits on a last section of the site's own, the space going above it. Its colour is only in its HTML, so it's taken for a coloured one, but it never grows: the space in it would show as the page's colour.

## Amendment, 28 Dec 2026 (#2942): pictures, links and rich text in a list's items

A list's items may have `media`, `link` and `richtext` fields, as the component itself may, from site format 29 (ADR 0012). They hold what those fields hold elsewhere, with none of the options that need a post or a button's label. The contract offers them in #2942's second part, still as version 1.

- **A place in an item is `list/item/field`,** the item by the id it's drawn with, as `encodeURIComponent` writes it. `valueByPlace` (`drawn-values.ts`) is the one reader of a place's name, for what the canvas and a website put in and for what's counted as empty. It never decodes a name: it compares it with the names the element's own items have, so a name a component writes by hand gets nothing but the element's own values, of the tag's own kind.
- **An item is drawn with an id its places can be named by.** One with half a character in it (a lone surrogate) gets one of its own, as a missing, repeated or too long one does.
- **Stored or drawn.** What's put on a page goes by the items drawn (`drawnItems`: the first 100, each with its own value or the field's default): the export's pictures and documents, the canvas's styles, the places. What's kept goes by every item stored: Media's count, what a copy takes with it, the cleaning, Find & Replace, Site Check, and the pictures deleted from Media. An item past the hundredth is still the person's, and still in the Edit panel.
- **One walk of a list's items** (`listItemValues` in `@webforge/model`) serves whatever reads them by their kind, and says an item's id only for the first item with it, so nothing found by an id is ever another item. Media's count and what a copy takes with it read a list whole instead, whatever is in it, so no file is taken for unused.
- **Site Check names the item.** A finding's place has the item, and the keys of a picture's, a link's and a rich text's are by its id, so what's ignored stays so as items are moved. A text's keep its place in the list, as sites store those ignored.
- **Each text is cleaned once, by what it says** (`rememberedByText`): typing a letter in a list of 100 cleans one text, not 100.

## Amendment, 29 Dec 2026 (6.26, #2164): Webforge's scripts and `<button>` in a drawing

Point 7 had a component write the `data-wf-*` attributes a behaviour reads, and the cleaning let them through. It doesn't, as built:

- **A component marks a place, and Webforge writes the markup its script reads.** A helper of `@webforge/component` draws `data-wf-behaviour`, with one of a few fixed names, on the one tag that may have it. After the cleaning, `fillHoles` puts Webforge's own markup there, as it does a picture's or a link's, on the canvas and in a build alike. So:
  - what screen readers hear is right, and in the site's language, which isn't known when a component is drawn;
  - a script still reads only attributes Webforge wrote. None is let through the cleaning, so a component can't reach the page's own consent banner, menu or lightbox, and a script's attributes can change without breaking a component;
  - there is no list of behaviours to declare, and so nothing new in the site's file. The scripts a website has go by what each element drew (`drawnBehaviours`): a component that opens a picture larger only when a setting is on ships the script only then. One left out of the website asks for none.
- **What's offered:** `lightbox`, a picture that opens larger (`<Picture enlarge>`), in the lightbox the page's own Images share. In a link or a button it does nothing, as a link can't be in another. The link round the picture takes the picture's place in what's round it, and is hidden where the picture's own classes hide it by the window or by what's round it, so the keyboard doesn't stop on nothing. A class that goes by the picture's own place or state (`first:hidden`), or two that contradict each other, isn't followed: the keyboard then stops there, but a picture that shows is never hidden. `carousel`, slides in a strip (`<Carousel>`, `<Slide>`), and `tabs`, panels shown one at a time (`<Tabs>`, `<Tab>`), as the built-in Carousel and Tabs are.
- **A carousel or tabs are Webforge's round the component's own content.** The component draws the slides or the panels. Webforge draws all a script finds or a visitor is told: the strip, the arrows, the dots, the button that stops one that moves by itself, the row of tabs and the panels' ids. The built-in components and a drawing share the code for it (`carouselFrame`, `tabsFrame`), so the two can't differ.
  - A component may draw its own arrows (`<CarouselButton>`) and place them. Webforge names one with no words a screen reader hears, and keeps them large enough to press and seen while the keyboard is on them: a class that scales or cuts one, or what's round it, is taken off. One the component hides altogether (`hidden`) can't be reached. Webforge's own row is outside the box they're placed in, and over it, so they don't cover the button that stops the slides.
  - The parts go where their helpers put them: a slide straight in a carousel, a label first in its tab, neither a carousel nor tabs in a link, a button or a slide, up to 100 slides or tabs in each, and 100 carousels and tabs in all. Put together by hand another way, the component isn't shown, with the reason `misplaced-part`. One with no slides or tabs is left out by itself.
  - **No class picks out the controls Webforge draws,** or a component could hide the button that stops a carousel (WCAG 2.2.2) by one class. One that styles tags other than its own (`*:hidden`, `[&_button]:hidden`, `space-y-4`, daisyUI's `toast`) is taken off a carousel or tabs and off all round them; what comes before them loses only one that styles what's after it (`[&~*]:hidden`). daisyUI's and Webforge's are in a list (`REACHING_CLASSES`), and a test compiles every class there is and compares the two. In a slide, or in a tab with neither in it, the class stays. This is about selectors only. The controls still take what's inherited, such as the text's colour or how see-through what's round them is, and something a component places over them covers them (`fixed inset-0`). Neither is stopped: the contract says to set the text's colour on the slides, and to put nothing over the controls.
  - The canvas has no scripts, so it shows every slide, one under another, and every panel under its label.
- **What isn't, on purpose:** `embed`, which loads another site; `form`; `menu`, `header-hide`, `sticky`, `joined`, `section-spy`, `announcement`, `back-to-top` and `consent`, which belong to the page; and `animate`, as CSS can reveal a component's parts.
- **A name that isn't offered,** or one on another tag, can only be written by hand. The component isn't shown, and the canvas, the export's report and Site Check say why (`unknown-behaviour`).
- **`<button>` is let through, only to be pressed.** It keeps what any tag keeps, and Webforge writes `type="button"`. It has no `name`, `value`, `form…`, `popovertarget`, `command` or `autofocus`, so it sends no form and opens nothing over the page. One with nothing to do, so any but a carousel's arrows, is greyed on the canvas and isn't on the website, with all that's in it, as a button without its link isn't (#1256).
- **A `<button>` in a link has the link's work to do,** so it's written as a `<span>` with its classes, as HTML allows no `<button>` in a link, and it does what the link's own words do. A link with nothing in it but such a button (`btn`) is a button itself: with nothing chosen for it, it's greyed with the Button's hint, left off the website, and listed by Site Check.

## Amendment, 29 Dec 2026 (6.28, #2166): the check runs a component before its owner confirms it

A component comes from a file, the code view or an AI's tool. Before it is added or changed, its source goes through one check, `components:check`, whoever asks. Without running it there is no description, so nothing to store and nothing to ask its owner about. Point 2 says an untrusted component isn't drawn until its owner confirms it, and that stands for the canvas, a preview and a build. **For the check alone, the product owner allows its code to run once first** ("Yes sealed off", 29 Dec 2026), within four limits:

1. **In a sealed view of its own,** ended with the check. It is the second of the two a computer may have open, so the shared view goes on drawing, and what the code breaks is only its own. Its drawing is shown to nobody and kept nowhere.
2. **Only a file just picked, or code just written.** Opening a site checks nothing. Whoever calls the check holds to this: it can't tell where a source came from.
3. **Code the read of it refuses never runs.** The compile's refusals, and what the read finds besides, come first.
4. **Passing is no trust.** The check neither reads nor writes `code-trust.json`. A component that passed is still confirmed, as ADR 0019 has it, before it is drawn.

What it answers:

- **`passed`,** with the draft that was checked (source, description and contract), so what is added is what was checked, and with warnings; **`refused`,** with up to 20 problems, errors first; or **`failed`,** when Webforge couldn't check it, which is never the component's doing.
- **A problem is a code, a line, a field and a name,** and `problemWords` has its sentence. What the code itself wrote is made one line, with nothing in it that hides or turns the words round it, and is always in quotation marks, as an AI reads it too.
- **What a component loses and still draws without is a warning,** and the rest is an error. `COMPONENT_PROBLEMS` has one row for each.
- **The read's findings aren't the compile's refusals.** A component already in a site goes on drawing, whatever the check learns to find.
- **The text of an error the code throws is given to the check only.** A draw still leaves it out, as it may hold the site's content. A check is given none of that.
- **The view reads the description in a job of its own,** with no values, and draws nothing in it.

Then it draws the component, and reads what it drew:

- **It's drawn up to three times, in the same view:** as a new one starts; with everything turned over (a picture, a link and rich text chosen, each switch the other way, each choice its last, an empty list with an item); and emptied (no items, no text). A draw the same as one before is left out. A mistake a later draw finds says so (`when`), and the first draw's wins where two find the same. The first that hangs, or takes too much memory, ends the check.
- **Emptied, it may show nothing.** It may not fail. Only one that shows nothing in every other draw is refused (`empty`).
- **What it drew is read by the rules a build goes by,** never by a second copy of them: the cleaning, the check of what its classes compile to, the browser's own reading of the HTML, and Site Check's list of what a page loads. What the cleaning takes out is found by comparing the HTML with what's left of it, so a rule the cleaning gains is one the check tells.
- **The canvas styles worker reads it,** as it has the site's styles loaded. A read has 10 seconds, half of what a compile has, as nothing else runs there meanwhile. One that takes longer ends that worker, and the canvas's next compile starts another.
- **A name that isn't there is a warning:** a field the component doesn't have, on its values or a list's item, an option a helper doesn't take, or one it needs and isn't given (`no-such-field`, `no-such-option`, `option-needed`). Such a name reads as nothing, so the code runs and only looks wrong. The check draws a second time with values that note each name asked for. That draw's HTML and errors aren't used, and the canvas and a build never draw so. What React and JavaScript ask for by themselves is said nothing of.
- **Asking for the present date or time is a warning** (`clock`, #3137, 31 Dec 2026), as a website is drawn once. The check's page watches `Date`, `Intl.DateTimeFormat` and `Temporal.Now` from before the component's file loads, and gives the lines that asked. The canvas's view and a build's never do. It warns of asking, not of showing, and it isn't a boundary. It doesn't see a time asked for in an effect or a handler, as neither runs: the warning below is about those.
- **An effect is a warning** (`effect`, #3184, 1 Jan 2027), as none runs when a component is drawn to HTML. It's found in the code, by the name of the React hook it calls (`useEffect`, `useLayoutEffect`, `useInsertionEffect`), and says that what it does won't happen on the website.
- **A repeated mistake is one problem, with every line it's on** (`alsoOn`, #3140, 31 Dec 2026). The words name four besides the first and count the rest. What's found in the drawing is looked for in the code by its name, so there it's `guessed`, and they say it _may_ also be on those lines.
- **A class is asked about in the default theme.** The site's own may differ, and its build asks again.

## Amendment, 30 Dec 2026 (6.27, #2165): adding one from a file, as built

- **Main picks and reads the file; the window decides.** `components:choose-file` opens the system's dialog and answers with the file's name and text, or why it can't be one: not a `.tsx` or a `.txt`, too long, empty, or not UTF-8 text. The window never gets a path. That call and `components:check` are apart, as the code view and an AI's tools check text that comes from no file.
- **Only the pick starts a check,** which limit 2 of the check's amendment asks of its callers. Opening a site, selecting a component, going to its page and opening the Add panel start none.
- **Trust has three ways in, all in the window's `TrustedCode` service,** which alone calls main's `trust`:
  - `confirm`, the prompt before a preview, an export or a publish, for all of a site's code (ADR 0019);
  - `confirmComponent`, _Keep the Code…_ in the Edit panel, for one component that came with a site. It keeps the text that was shown as the question opened, and only while the site still holds that text;
  - `trustSource`, an accepted import, for exactly the text the check passed.
- **An accepted import is trusted, then added,** in that order. If main can't record the trust, nothing is added. The other way round, a failure would leave a component in the site that its owner had said yes to and still can't see.
- **The yes is to the code as a component's alone** (ADR 0019's amendment of 30 Dec 2026). The same text in Custom Code or Settings, which would run for the site's visitors, is still asked about, and a yes there draws no component.
- **Cancel stops an import that is being added.** Its code may be trusted by then, as its owner had said yes, and nothing joins the site.
- **Cancel while a file is checked ends that check, and no other** (`components:cancel-check`, #3157, 31 Dec 2026), so the next file doesn't wait for it, and an AI's goes on. Its hidden view goes at once. A compile under way and the reading of what it drew run on, as the canvas shares their processes: 5 seconds and a restart at most, or 10.
- **Trust is no undo step.** Undo takes the component out and leaves its text trusted, as it's the same code its owner said yes to. Redo, or the same file added again, brings back one that draws.
- **A component's `category` never makes a group in the Add panel.** A file could name one of Webforge's own, such as Favourites, and pass for part of the app. What's made for a site is in one group, by name, and `category` holds words the search finds it by.
- **A name is one component's for its place.** A file has no id, so its name, as the Add panel shows it, and whether it's a section or an element are what it's matched by. A file whose name the site already has there replaces that one, so an import never makes two rows alike under **Made for your site** in a tab: whatever the case, the spaces, the characters that can't be seen, or how the accents are stored. Names that look different are different, “Team²” and “Team2” among them, as a match replaces what's there. It can have the name of one of Webforge's own, such as Hero, or a section the name of an element: its row is told apart by its group and its tab, while Favourites, Recently used and Search Commands show the name alone. Where a site has two already, neither is replaced: the person deletes one first.
- **A name has something in it that can be seen.** A file whose name has nothing is refused. One in a site's file already is called Untitled section or Untitled element, and still draws.
- **Replacing keeps the component's id, and so its uses.** They keep every value the new fields can hold, by point 4's rules. The dialog says first how many pages show it and which fields lose some of what they hold, and does only what it said: if the site has changed by the time the button is pressed, or the code is trusted, it shows what's so now and asks again. It's one undo step, and the component takes the new file's contract number.
- **A page with more of these classes than the canvas compiles** shows the components that don't fit without some of their styles, and the Edit panel says so for each. It is the canvas's limit only: a build styles them all.
- **The contract says what being drawn once means for the date and the time** (product owner, 30 Dec 2026): they are those of when the website was made, so a component mustn't show whether a shop is open now, or count down.
- **Version 1 of the contract is closed.**

## Amendment, 31 Dec 2026 (#2169, #2171): an AI makes and changes a component, as built

- **Four tools, the same for AI apps and the assistant:**
  - `componentGuide` gives the contract's own file, `contract.d.ts`, whole. Its first line says what its last one is, as whoever passes it on may cut it, which can't be seen from here.
  - `componentCode` gives the source of one of the site's own components. It gives nothing of Custom Code or of Settings' code.
  - `createComponent` and `changeComponent` take the whole file. The name, the place, the fields and the starting values are read from it by the check, never told apart from it.
- **The code goes through `components:check`, and is in the site only if it passes.** What is added is the check's own draft. A refusal gives every problem, with every line. Bad input, a type the site hasn't, Content mode and a person who is typing are refused before any of the code runs, and looked at again after the check, with what it would change planned against the site as it then is.
- **The check's second limit holds:** a source reaches it from these tools alone, as an AI has just written it. **Webforge can't tell whether an AI app wrote the code or copied it from somewhere.** So nothing here is trust: neither tool calls `trustSource`, `confirmComponent` or `codeWritten`, and `kept` is false after both. The owner is asked, as for a file from anyone.
- **Until it's kept it isn't drawn,** as point 2 has any untrusted component: a placeholder on the canvas, left out of a preview, an export and a publish, each of which asks first. An AI's own view, _Keep_ and _Discard_ on the review card are C12's (#2170): the amendment of 1 Jan 2027.
- **One undo step each,** with a version saved before an AI's first change. `changeComponent` keeps the component's id and its uses by point 4's rules, and asks first (D7) when more than one page has it, naming the fields that lose something. A change of place, or a name the site already has for that place, is refused, with what to do instead.
- **A change is made only to the code the AI read** (#3203, 1 Jan 2027). `componentCode`, `createComponent` and `changeComponent` answer with a `codeVersion`, which `changeComponent` needs back.
  - It's a short fingerprint (`shortHash`) of the code the site keeps, and of nothing else: applying a held reply makes its component again under another type, and its later changes still have to fit. It tells versions apart and decides nothing about trust.
  - It's compared before the check, after it, and after the question, as the person, an Undo, a _Discard_ or another AI can change the code during either. A change made from another version is refused, isn't a try, and isn't told the present version, which could be sent back with the code unread. _Keep_ changes no code, so it refuses nothing.
  - Code put back to what the AI read fits again, as it's the code that's compared and not its history.
  - It comes last in `componentCode`'s answer, so one cut at its end on its way to the AI has none. One cut in the middle isn't noticed.
- **Neither can be a step of a plan,** which is planned at once, with one question for all of it.
- **Three tries in a row, over both tools,** counted in main for each AI app and each reply. Only a refusal by the check counts. Trouble of Webforge's own (`failed`), a person who is typing, or a name that's taken doesn't. A fourth is refused without running anything. They start again when code passes, or after ten minutes.
- **A check has a minute from when it's asked for.** Then, or on Stop, it's ended (`components:cancel-check`), so it holds up no other.
- **The starting words an AI made up are marked as examples as the component is placed,** by the AI or by the person. The tool takes the names of the fields that hold them, and a price, a phone number and the like that nobody gave are found anyway. The AI's placing marks them too when it sends the same words back as the component's values. The names are kept for as long as the window is open, by the code's own text, and never in the site file. After that nobody can say whose the words are, as with a component from a file: an AI's placing marks every starting text it leaves or sends back, and a person's marks nothing. A change by an AI says nothing of the starting texts it leaves as they were, so those stay not known, apart from the ones it made up.
- **A held reply makes its component in the draft** (ADR 0026, _Review before applying_). Applying makes it again on the site, checked again, and what the reply did with the draft's type is done with the site's.

## Amendment, 1 Jan 2027 (6.32, #2170): reviewing an AI's component, as built

- **Main alone decides what may be drawn unkept.** `components:draw-draft` takes a source and its values. Main draws it only if that very text came in an AI's request and passed the check, both since this site was opened. Anything else answers `untrusted`, and none of it is compiled or run. What it knows is in main's memory only, by the code's SHA-256, and goes when the site closes or the page reloads. The window can't add to it, and a site file has no part in it.
- **The window holds only the labels:** which component an AI wrote, who did, and what its code was before (`writtenCode`). They decide what the review says and what _Discard_ goes back to, never what is drawn or trusted. Point 2's "held in main's memory" is so of the part that decides.
- **The second view is shared by turns.** A draft's drawing and a check each have a sealed view of their own, ended with it, and one runs at a time: so there are never more than two views, the shared one and this.
- **The review's drawing is its own.** The check's second limit, that its drawing is shown to nobody and kept nowhere, stands. The review draws again, and shows that to the site's owner, cleaned as any drawing is and in a frame that runs no scripts. The canvas never has it.
- **_Keep the Code_ trusts the very text that was drawn,** through `trustSource`, and is off until the drawing can be seen: its styles are made in the window, which can take a while or fail, and its frame has loaded. It's no undo step.
- **_Discard_ deletes a component an AI made.** One it changed gets back the last code that was kept on this computer or, if none was, the code it had before the AI's first change, as one undo step. What its uses had in a field the AI took away doesn't come back with it, and the notice says so. It also names the fields only the newer code has, whose values go in the same step, which Undo brings back. _Discard_ is off in Content mode, and until main has said what was kept: a kept component is never deleted by a guess.
- **Every _Keep the Code…_ goes through `confirmComponent`,** which opens the review for an AI's present code, and the plain question for any other. The Add panel's menu has it too, so one that's on no page can be kept.
- **Whose code it is, is said as far as it's known.** An AI can change somebody else's code and leave the rest, or copy it into a new component. So one changed from code that came with the site says that, and a new one says so while the site holds other code nobody kept.
- **Once the site is closed it's any other component,** to confirm without a drawing, as point 2 has it.
- **`kept` decides nothing.** A component from a file is stored with `true`, and one an AI wrote with `false`. Nothing reads it, so the function that marked one kept went. It stays in the format.
- **What's past a phone's edge is measured in the window,** in a frame as wide as a phone: words, a picture or a control that end past it, with nothing round them that scrolls sideways. It's a line in the review, never a refusal.

## Amendment, 2 Jan 2027 (#2167): the type check, as built

- **It warns, and never refuses.** A component with a type error can draw as it should, and the same mistakes are refused already where they stop it. So `components:check` answers as before to whoever doesn't ask for types, and they're asked for by the code view alone: an import, and an AI's tool and review, show none of them.
- **One call, two ways to ask.** With `types: "with-check"`, the whole check runs and the types are checked beside it, told in the one list. With `"only"`, the code is read and its types checked, and none of it runs: that's for code its owner hasn't said may run. Its answer, `read`, is never a pass.
- **Each fault is told once** (`main/component-view/with-types.ts`). A name both found keeps the check's words and takes TypeScript's lines. A line with an error on it has nothing more said of it. Code that can't be read has nothing said of its types, and of code whose description TypeScript can't take, only the names nothing has are told. Where the whole check took that description, the answer says `types: "unchecked"`.
- **A mistake is known by TypeScript's number for it and by the code it's about,** never by its sentence. Those with no words of Webforge's own are said to not fit, with TypeScript's sentence below. Of a plain tag's attributes it says only that a picture, a link or rich text can't be one: React draws the rest. Code without types is JavaScript as it should be: an argument or an option left out, or a list that starts empty, is no mistake.
- **TypeScript is given texts and no way to the disk.** JavaScript's library, React's types, csstype and the contract are gathered as the app is built (`tools/src/type-files.ts`), into the process's own code. The build fails if one of them refers to a text that isn't there: TypeScript would say nothing, and call sound components wrong. A component that names a file of the computer's gets nothing of it.
- **It knows no browser.** With TypeScript's own list of a browser's names, a forgotten field called `name`, `status` or `top` would pass. The few a component may rightly use are known, as anything at all.
- **The limits:** 15 seconds to start, 20 for a check, and 256 MB. 165 characters of types can use all of it. A text that hangs or fills the memory isn't tried again until it changes, and the answer says `types: "unchecked"`, never that nothing is wrong. A newer text waits two seconds for the check of an older one, whose process is then ended.
- **The code view starts the process as it opens and ends it as it closes** (`components:code-view`). It ends with the site, the page and the window too, and after two minutes with nothing to do.
- **`// @ts-nocheck` turns the types off and nothing else:** every other step reads the code or runs it, and none goes by TypeScript.
