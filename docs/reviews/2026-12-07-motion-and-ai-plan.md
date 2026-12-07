# Implementation plan: animations, and custom components

**Status:** 🟡 Draft, with the product owner's answers of 7 Dec 2026 to its questions recorded in [section 9](#9-the-product-owners-answers). Nothing here is in `spec/04` yet; its issues are in [section 8](#8-the-issues). It turns the decisions of [product/33](../../research/product/33-motion-and-ai.md) (MO-1 to MO-13, decided 7 Dec 2026) into work items an issue can be filed from, after reading the code each one touches and the refactoring issues of [Phase 6](../../spec/04-implementation-plan.md#phase-6-foundations).

**Date:** 2026-12-07

## 1. How this was made

- **The code,** at `main` `5618e4624`, by reading and grep only. Nothing was built or run, so every "would" below is from the code as written.
- **The refactoring issues:** twenty, nineteen of Phase 6's and #2004, since moved to Phase 9, each checked against the code as it is now, with the [code structure review](2026-12-05-code-structure-review.md)'s order tables.
- **The trial's ground:** the worker, the page-capture window, the canvas's render context, the site file's parts, ADR 0012, 0017, 0019 and 0023, and both security reviews. Compiler candidates' licences and sizes are from the npm registry on 7 Dec 2026.
- **Estimates** are mine, in ideal days, none under half a day. They replace the note's rough sizes where the code showed more or less work, and say so.

## 2. What the code changed in the plan

Seven findings change what [product/33](../../research/product/33-motion-and-ai.md) proposed or what was said while it was decided.

| #   | Finding                                                                                                                                                                                                                                                                                                                                                      | What it changes                                                                                                                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **A new site never uses its template's stored theme.** `siteFromTemplate` replaces it with the chosen preset's values (`packages/templates/src/template.ts:141`, `apps/desktop/src/main/new-site.ts:76`)                                                                                                                                                     | MO-2 can't be done in the eight `template.json` files. It is done where a new site is made                                             |
| 2   | **Switching theme replaces the whole theme** but the person's own colours (`switchPreset`, `renderer/theme/theme-edits.ts:629-653`)                                                                                                                                                                                                                          | A site's movement setting would be lost at a theme switch unless `switchPreset` keeps it                                               |
| 3   | **A theme value reaches a component only as CSS,** or as `looks` and `darkGrounds` in the render context (`site-components/src/schema.ts:460-568`); and the export picks behaviours from a node's own values (`render-static.tsx:166-186`)                                                                                                                   | MO-1 needs the theme's setting in the render context, and `animate` added the way back-to-top is (`pipeline/src/build.ts:371-385`)     |
| 4   | **"Movement" is already a label:** the hover's easing (`field.hoverEasing`, `docs/help/styling.md:50`)                                                                                                                                                                                                                                                       | MO-1's setting is called **Animations** (section 9, answer 1)                                                                          |
| 5   | **"None" and "not set" are the same today** for a section's entrance: the field has no default                                                                                                                                                                                                                                                               | "A section's own setting wins" needs a way to say "follow the theme" (item M1)                                                         |
| 6   | **Three parts of MO-5 and MO-6 meet earlier decisions.** Numbers that count up were declined in CC-11 ([#1042](https://github.com/nexustech/webforge/issues/1042)), and the Stats section's own comment says "never counted up" (`catalogue/stats.tsx:24-25`). A logo strip is BS9-6 and page transitions are BS9-9, both decided for v1.1 and not yet items | The count-up is left out (section 9, answer 2). The strip and the transitions are BS9-6 and BS9-9, not new work                        |
| 7   | **A component is drawn in seven places, each at once:** the canvas, the Add panel's previews, the class collection for the site's styles, the engine's page render, the export, the preview and the CSS tab                                                                                                                                                  | A custom component is an ordinary component whose `render` returns HTML already drawn and cached; the hidden view only fills the cache |

Two more, about what MO-3 and MO-4 lean on:

- **There is no shared text an AI is given.** The MCP prompt is in `packages/i18n/src/en/ai.ts:95-120`, the assistant's system text is English in code (`main/assistant/assistant-loop.ts:73-90`), and the MCP server gives no `instructions` (`mcp-server.ts:134`). DG-1, which MO-3 was written into, was undecided when this was read; it was adopted on 7 Dec (section 9, answer 4; item M5b).
- **AS-9's nudges don't exist.** 5.17's "what next" cards are written by the model (`assistant-suggest.ts`). MO-4 stays blocked until AS-9 is decided.

## 3. Refactoring: what goes first

All twenty issues read (not every one is named below) are open and still true of the code. Reading the code changed the advice given on 7 Dec in conversation.

### 3.1 Before the animation items: nothing has to

| Issue                                                                                                                                                                                                                            | Said before                                         | Now                                                                                                                                                                                           |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [#1998](https://github.com/nexustech/webforge/issues/1998) Templates at the current format                                                                                                                                       | First, since MO-2 edits every template              | **Not needed for movement** (finding 1). Needed for the format floor (section 6)                                                                                                              |
| [#1999](https://github.com/nexustech/webforge/issues/1999) One list of a theme's value declarations                                                                                                                              | First, since MO-1 adds a theme value                | **Not needed:** MO-1's setting is a switch read by the render context and one rule in `styleRules`, not a value declared three times. `motion.ts` already uses the shared `perDevice`         |
| [#1975](https://github.com/nexustech/webforge/issues/1975) → [#1642](https://github.com/nexustech/webforge/issues/1642) → [#1997](https://github.com/nexustech/webforge/issues/1997) The title, intro and card slot written once | First, so the stagger isn't copied into each family | **Not needed** if the stagger is CSS on `wf-card` by `:nth-child` (item M2): cards are direct children of their row in the export (`render-static.tsx:209-221`). Only Pricing lacks the class |
| [#1982](https://github.com/nexustech/webforge/issues/1982) A test kit for a component and a behaviour (1 day)                                                                                                                    | Useful                                              | **Worth doing first:** M2, M7 and M8 each add behaviour or component tests, which today copy the same thirty lines                                                                            |
| [#2013](https://github.com/nexustech/webforge/issues/2013) One module per component (1 day)                                                                                                                                      | Before the build                                    | **Never beside the animation items:** it moves `elements.tsx`, `sections.tsx` and `library.ts`, which they edit. Before they start, or after they merge                                       |

### 3.2 Before the custom-components trial: nothing

The trial is thrown away. Its job is to settle the design the foundation issue below is written from.

### 3.3 Before the custom-components build

| Issue                                                                                                                                            | Days      | Stream | Why                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | --------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **No issue yet: a site's own component list** (F1, section 5.4)                                                                                  | not sized | –      | Nine places import `siteLibrary` and eleven places read `CATALOGUE` as a constant (ten import it, and the usage summary loads it later); the only code that turns a list into catalogue data is in a test (`catalogue-data.test.ts:51`) |
| [#1643](https://github.com/nexustech/webforge/issues/1643) → [#1995](https://github.com/nexustech/webforge/issues/1995) Component facts as flags | 0.75 + 1  | B      | Site Check and the export find forms, embeds and code by type name. A custom component has a name nobody wrote down                                                                                                                     |
| [#1991](https://github.com/nexustech/webforge/issues/1991) One rule for slots, one tree walker                                                   | 3         | C      | **Large.** 44 lines in about 30 files disagree on whether an empty list is a slot. It gates #1990                                                                                                                                       |
| [#1990](https://github.com/nexustech/webforge/issues/1990) `defineCommand` and `defineQuery`                                                     | 2         | B      | The AI's two new tools are new commands                                                                                                                                                                                                 |
| [#1989](https://github.com/nexustech/webforge/issues/1989) Worker jobs paired with their outcomes                                                | 2         | B      | Compiling is a new worker job; a wrong outcome today compiles and kills the worker at run time                                                                                                                                          |
| [#2013](https://github.com/nexustech/webforge/issues/2013), then [#1994](https://github.com/nexustech/webforge/issues/1994)                      | 1 + 1.5   | C      | `component-def.ts` and the package's exports become what a custom component may import                                                                                                                                                  |
| [#1480](https://github.com/nexustech/webforge/issues/1480) A link's schema once                                                                  | 0.5       | –      | Each custom component makes the AI's catalogue answer longer                                                                                                                                                                            |
| [#1983](https://github.com/nexustech/webforge/issues/1983) One module per export fixture                                                         | 1.5       | B      | A fixture site with a custom component, opened with the network blocked                                                                                                                                                                 |

About 13.25 days. Helpful and not blocking: [#1987](https://github.com/nexustech/webforge/issues/1987) (IPC, 4 days, large), [#2003](https://github.com/nexustech/webforge/issues/2003), and [#2004](https://github.com/nexustech/webforge/issues/2004) (the assistant's service, moved to Phase 9 on 6 Dec because nothing waited for it; the consent wording of MO-10 lands in that file).

**The timing clash.** PH6-8 says a large refactor merges before the beta starts or waits until v1.0 is out. #1991 gates #1990 and so the AI's tools for custom components: it goes before the beta starts, or that phase waits for v1.0.

**No open pull request** touches the source of site-components, themes, templates, commands, model, pipeline, site-check or the worker (7 Dec 2026), so none of this conflicts with work in flight.

## 4. Animations: the work items

Each item below is written to become one issue. "Before v1.0" and "after v1.0" are the product owner's placings of 7 Dec 2026.

### M1. The theme's Animations setting, and sections that follow it (MO-1) — before v1.0, 2 days, stream C

**Scope.** The theme gains one setting with three values called **Animations** (Off, Subtle, Lively). With it on, a section with no entrance of its own moves in: Subtle fades, Lively slides up. A section's or element's own entrance still wins, and a section can be told not to move.

**Approach.**

- **Model:** an optional value in `themeTokensSchema` (`packages/model/src/theme.ts:200-290`); absent means Off, so no site changes. The format goes to 25 with a step that changes nothing but the version, as theme `looks` did (`migrations.ts:286-293`): the schema is strict, so an older build would otherwise refuse the file where a bump opens it read-only. This corrects what was said on 7 Dec ("no format change"): no data is migrated, but the version moves.
- **Render context:** a new part carrying the theme's setting, set by the export (`pipeline/src/export-context.ts:234`) and by the canvas (`engine/src/puck/render-context-sources.ts`, with a setter beside `setLooks`). A new part must be listed in `RENDER_CONTEXT_SOURCES` or the build fails.
- **Sections:** `frame.tsx:390-438` reads it. `motion.ts` gains a function that gives the entrance to use: the section's own, else the theme's.
- **"Follow the theme":** the entrance field gains a first choice that means so, which is what an unset field shows; **None** then means none (finding 5). `entranceOf` (`motion.ts:59`) is the one place that reads it.
- **The script:** `build.ts:371-385` adds `animate` when the theme's setting is on, as it adds `back-to-top`.
- **Theme switch:** `switchPreset` keeps the setting, as it keeps own colours.

**What else uses what it changes.**

- `entranceClasses`, `entranceAttributes` and `entranceBehaviours`: `frame.tsx` and 14 elements in 8 files (Heading, Text, Image, Button, Columns, List, Icon, Accordion, Buy button, two embeds, Form, Table, Tabs). Elements don't follow the theme in this item; each is checked to draw as before.
- The theme schema: `setThemeTokens` and the `theme` query (no tool change; the snapshot `mcp-tools.json.snap` only if a description changes), _My themes_ (`main/my-themes.ts:59`), `themeShape` (`theme-css.ts:526-562`, so a change redraws the preview).
- A section in a Footer column hides its entrance (`frame.tsx:373-379`); it must not follow the theme either.

**Reuses:** `back-to-top`'s way of adding a behaviour; `setLooks`' path for a render-context part; `looks`' version-only step.

**Generated and golden files:** `packages/model/test/fixtures/v25`, the inverse in `migrations.test.ts`, `test/arbitraries.ts`; `pipeline/test/golden/**` only where a fixture turns the setting on.

**Checks.** Unit tests of the function that chooses the entrance (own, theme, none, in a Footer column); the export's E2E `describe("entrance animations")` (`e2e/export/exported-site.spec.ts:486-563`) with a themed site; `pnpm bench` (the export's hot path). The visual suite runs with reduced motion, so no screenshot should change; a change is a fault.

**Help:** `docs/help/themes.md`, `styling.md` (the entrance field's new first choice), `glossary.md`.

**Risks.** Every section on every site reads a new context part: a mistake shows everywhere. The first section in view never hides (`animate.js:38-45`), which is what keeps the hero's largest element from fading in; a test should hold that.

**Depends on:** nothing. Better after #1982.

### M2. Cards arrive one after another (MO-1) — before v1.0, 1 day, stream C

**Scope.** With the theme on Lively, the cards of Features, Stats, Team, Testimonials and Pricing come in one after another once their section shows.

**Approach.** Theme CSS only, in `styleRules` (`themes/src/theme-css.ts:361-407`): `wf-card` waits while its section waits, and each takes a longer delay by `:nth-child`, up to a limit. Pricing's plans gain `wf-card` (`catalogue/pricing.tsx:134`). No component's render changes otherwise, and the canvas, which never plays entrances, is untouched.

**What else uses it.** `wf-card` carries the theme's card rules (`theme-css.ts:382-395`): adding it to Pricing changes how a plan is drawn unless those rules are checked against it first. `themeCss` feeds the canvas, the preview, Storybook's gallery and the 15 golden theme stylesheets.

**Generated and golden files:** `pipeline/test/golden/themes/*.css`; story screenshots of Pricing if `wf-card` changes its look (`pnpm visual:docker`).

**Checks.** A CSS test of the delays and their limit; the export's entrance E2E with a Features section; reduced motion shows every card at once.

**Risk.** A row of twelve cards must not take seconds: the limit is part of the item.

**Depends on:** M1.

### M3. The setting in the Theme tab and Theme Studio (MO-1) — before v1.0, 1 day, stream A

**Scope.** A row for the setting in both places, with its strings and help; Layers marks a section the theme moves.

**Approach.** Rows are made from the schema (`renderer/theme/theme-controls.ts:67-79`), but `valuesOf` (L53-59) skips an optional value: it learns to unwrap one, showing the absent value as Off. `GROUP_ORDER` (L38-50) places it. Strings: `theme.token.<path>` and one for each value, a group and a history label (`packages/i18n/src/en/theme.ts`); `theme-controls.test.ts:39-53` fails until all exist. Layers: `renderer/editor/layers.ts:106-110` uses the function M1 adds.

**What else uses it.** Two places draw the list: `ThemePanel.tsx:207-229` and `studio/StudioStyles.tsx:16-42`. `valuesOf`'s change reaches every optional theme value there is or will be (`looks` is optional and must still get no row).

**UI rules** (`docs/ui-rules.md`): a row whose choice changes every page, one undo step with a label, and wording from the glossary. The Theme tab and Theme Studio are already cases of `dialog-fit.spec.ts`; a new row needs no new case, and both are checked at 960 × 600 in dark and at 125% text.

**Generated files:** story screenshots of the Theme tab and Theme Studio (`pnpm visual:docker`); `pnpm help-check`.

**Depends on:** M1.

### M4. A site made from a template starts on Subtle (MO-2) — before v1.0, 0.5 days, stream B

**Scope.** A new site from any template but Blank, and a _Try an example_ site, has the setting on Subtle. Sites that exist don't change.

**Approach.** Where a new site's theme is chosen (`main/new-site.ts:76`, `templates/src/template.ts:141`), not in the presets and not in `template.json` (finding 1). Presets stay without it, so switching theme never turns movement on by itself.

**What else uses it.** The quick start (`renderer/start/quick-start.ts:169-173`) and the AI's site from a brief (`main/site-brief.ts:54-65`) both make sites this way and get it. _Try an example_ takes the same path and starts on Subtle too; Blank doesn't.

**Generated and golden files:** `pipeline/test/golden/templates/**` and its file-list snapshot (the hashed `webforge.*.js` name appears once `animate` ships with every template). Thumbnails and visual screenshots run with reduced motion and shouldn't change: run `pnpm template-thumbnails` to confirm, and commit nothing if nothing changed.

**Checks.** `templates.test.ts`'s goldens; a new-site test for Blank and one other; MO-2's own open question, a template's speed score before and after, measured once in CI.

**Help:** `docs/help/templates.md`, `themes.md`.

**Depends on:** M1.

### M5. Animations in what an AI is told (MO-3) — before v1.0, 0.5 days, stream B

**Scope.** Both texts say: set the site's movement, not each section; less is more. _Things you can ask_ gains an example that asks for it.

**Approach.** One constant beside `EXAMPLES_RULE` in `packages/commands/src/ai-tools.ts`, used by the MCP prompt (`main/mcp-prompts.ts:25-44`) and the assistant's system text (`assistant-loop.ts:73-90`), so it is written once. The example reads "Add some animation to my site". An example id in `renderer/assistant/assistant-examples.ts:11-18` under the theme topic, with its string in `i18n/src/en/assistant.ts`.

**What else uses it.** `EXAMPLES_RULE` and `UNTRUSTED_SITE_TEXT` are the pattern. An example must be something the tools can do: 5.21's test (`assistant-examples.test.ts`) and its E2E hold that.

**Generated files:** story screenshots of `AssistantExamplesDialog`. No snapshot pins either text today.

**Help:** `docs/help/assistant.md` (the list of topics).

**Note.** The constant is the one M5b fills out.

**Depends on:** M1 (the setting's name in the text).

### M5b. Design guidance in what an AI is told (DG-1) — before v1.0, 1 day, stream B

**Scope.** DG-1 of [product/32](../../research/product/32-design-guidance-for-ai.md): one short text in Webforge's own words (a tested theme and font pairing before single elements; the theme, not each element; sections that vary down a page; one accent colour; a headline that says what the business does and where; a button that names what happens), written for a small model as much as a large one.

**Approach.** M5's constant grows into it, used by the MCP prompt and the assistant's system text; the MCP server gains `instructions` (`mcp-server.ts:134` passes none today). The assistant's text is English in code: whether the guidance is a string in the catalogue or stays in code is settled in the item, as `EXAMPLES_RULE` did.

**Checks.** A test that both texts carry it. DG-4's briefs, adopted as QS-12, are what shows whether it helps: run before and after.

**Depends on:** M5.

### M6. _More movement_ and _Calmer_ (MO-4) — blocked

AS-9 is undecided and nothing of it exists. When it is decided, the pair sits beside `SuggestedNext` in `AssistantPanel.tsx:240-260`, and needs the panel to know that a reply changed the theme. Half a day then. Not filed until AS-9 is.

### M7. More ways to move (MO-5) — after v1.0, 3.5 days in three parts

| Part | What                                 | Where                                                                                                                                           | Days | Notes                                                                                                                                       |
| ---- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| a    | **Blur in,** a new entrance          | `motion.ts` (`ENTRANCES`, `ENTRANCE_START`), `i18n/en/components/shared.ts`                                                                     | 0.5  | The choice appears on every section and 14 elements, and in the catalogue (`pnpm catalogue-data`)                                           |
| b    | **A strip of logos that runs**       | `catalogue/logos.tsx`: a third layout, CSS keyframes, the items repeated with the copies hidden from screen readers, a pause on hover and focus | 1.5  | **This is BS9-6,** decided for v1.1: one item, not two. No template uses Logos, so it shows nowhere until one does                          |
| c    | **A headline revealed word by word** | Hero and Heading; a behaviour that splits the text at run time, since the canvas gives a headline as an editor node (`basic.tsx:92-149`)        | 1.5  | Never the first section in view: `animate.js` already shows that at once. What a screen reader reads from split text is settled in the item |

Numbers that count up were part of MO-5 and are left out (section 9, answer 2): CC-11 stands.

**Generated files for each:** `pnpm behaviours` (b, c), `pnpm catalogue-data`, story screenshots, `pipeline/test/golden/webforge.js` where `animate.js` changes.

**Help:** `styling.md`, `sections.md`, `elements.md`.

**Depends on:** #1982 for b and c. Not beside #2013.

### M8. Transitions between pages (MO-6) — after v1.0; a trial of 0.5 days, then 1 day

**This is BS9-9,** decided for v1.1: one item.

**The trial.** A spec beside `exported-site.spec.ts:295-308` that opens two pages of the fixture site from disk with `@view-transition { navigation: auto; }` in the stylesheet, in Chromium, Firefox and WebKit, and the same over `served-site.ts`. It answers three things nobody knows: whether a transition runs between two files from disk, whether Tailwind's `compile()` keeps the rule as written, and what Firefox does.

**The build, if the trial passes.** The rule in `pipeline/src/css.ts`'s `siteStylesheetSource` (L84-129), not in `themeCss`, so it never reaches the canvas; inside `prefers-reduced-motion: no-preference`; on when the theme's movement is.

**Depends on:** M1 for the build.

### Animations: totals

| When        | Items                   | Days |
| ----------- | ----------------------- | ---- |
| Before v1.0 | M1, M2, M3, M4, M5, M5b | 6    |
| After v1.0  | M7, M8                  | 5    |
| Blocked     | M6                      | 0.5  |

MO-1 to MO-3 were sized at about 4 days in the note; they are 5 here (6 with DG-1's M5b), since the setting needs the render context, a version step and a change to how optional theme values get a row. MO-5 was 4 days and is 3.5 without the numbers that count up. MO-12's trial was 3 to 4 days and is 4.5 with the type check (T2) and the ADR and review (T3).

#2013's own order still holds for it (after #1975, #1995, #1997 and #1999, so code isn't moved twice); those four aren't needed before the animation items, and are outside section 3.3's days.

## 5. Custom components: the work items

### 5.1 T1. The trial (MO-12) — now, 3 days, stream C

Thrown away at its end. In this order, each with what it copies:

1. **A compile job in the worker,** with sucrase (MIT, pure JavaScript, 1.1 MB, so it bundles into `export-worker.js` with nothing unpacked): TSX in, JavaScript and syntax errors with their line out, with a size limit and a time limit. Copies `compile-css` end to end (`shared/export-worker-protocol.ts:126-135`, `worker/compile-css.ts`, `main/canvas-css.ts:55-75`, `shared/ipc/canvas.ts:88-94`). Measures the first and a later compile, and how much the worker's bundle grows.
2. **A hidden view that draws.** A sandboxed window with no preload on a partition of its own, its own scheme and its own page (`render.html`, a third renderer entry with its own policy in `CSP_PAGES`). Copies the page-capture window (`main/page-capture.ts:206-238`) and the app scheme's responder (`main/app-scheme.ts:65-88`). Unlike that window, scripts are on. Measures its start, its memory and a first draw.
3. **The round trip.** Main serves the compiled file at an address of its own; the page loads it as a script from itself, so nothing is evaluated, draws it with `renderToStaticMarkup`, and returns the HTML with the definition's label, fields and defaults. Two ways back are tried: a request to its own scheme, and the debugger's `Runtime.evaluate`, as page capture uses.
4. **On the canvas.** A generated `ComponentDef` whose `render` reads the drawn HTML from a new render-context part, with Custom Code's contained box (`catalogue/custom-code.tsx:22,50-59`). Measures the time from a changed field to pixels, the style compile included, and whether rebuilding Puck's config for a changed list resets the canvas (`puck-engine.tsx:360`).
5. **In the export.** A preview build with the HTML given to the worker, checked against the canvas's.
6. **A hostile component:** an endless loop, a network call, a new window, a navigation, a huge result, a script in the result. What stops each is written down.
7. **Packaged,** once, in CI: the scheme, the archive and the Fuses.
8. **Storage, on paper only:** a `components` part with a format step, or an optional field in the site's code.

**What it must answer:** how long the two waits are; which way back works with no preload; what a component's values look like once they must be plain data (pictures, links, rich text, bindings); how much wider the canvas's sanitiser must be, and whether canvas and export then differ too much; one view kept or one a draw; whether untrusted code may be drawn before it is kept.

**The worker must never run a component's code.** It holds the sign-in during a publish (`export-worker-protocol.ts:68-80`). It compiles text; only the hidden view runs it.

### 5.2 T2. A type check, tried (asked 7 Dec 2026) — with T1, 0.5 days

TypeScript 7, which the repository uses, is a program for each system with no way to call it in-process. TypeScript 6 is JavaScript and can be bundled. The probe bundles it into a worker of its own, with React's types and a small hand-written description of the component contract, and measures the installer's growth and a first and a later check. A test holds that TypeScript 6 can read the contract's description. The result decides whether the code view shows type errors or syntax errors only.

### 5.3 T3. The ADR, the decision record and the security review — after T1, 1 day

- **A new ADR:** the compiler, the hidden view and its scheme, the way back, storage, and what is cached.
- **Amended:** ADR 0023 (the hidden view is the case its fourth point foresaw), ADR 0019 (a component's source as a piece that is trusted or not; AI-written code is untrusted), ADR 0017 (the compiler it deferred, and why esbuild is still out), ADR 0012 (the new part), and `spec/01` §3 and §9 (the diagram; S19 narrowed for custom components, MO-10).
- **Recorded as reversed:** "no runtime plugin loader" (plan item 2.19 and the [extensibility review](2026-10-24-extensibility-review.md)), and GA4's long-term plugin API brought forward in this narrower form.
- **The security review** opens again S1 and S6 (code from someone else's file), S8 and S23 (the canvas, and a new place HTML is written into it), S12 (a limit on what is read, applied in one place only), S19, S22 (a wider sanitiser) and S35 (a policy for each page), and adds S15's Fuse test for the new view.

### 5.4 F1. A site's own component list — after T3; not sized

The foundation the build stands on, and the one with no issue. It is written from the trial's result. It covers:

- a `catalogueOf(library)` in production code, where today only a test has one;
- commands taking the catalogue from their host: `catalogue.ts:2`, `command-checks.ts:24`, `element-commands.ts:3` and `queries.ts:3` import it as a constant;
- Site Check's four callers passing the site's (`publish-gate.ts:20`, `renderer/ai/app-tools.ts:175`, `editor/build-flow.ts:41`, `site-check/site-check-store.ts:131`);
- the other three that read the constant taking the site's too: the help's area (`renderer/help/area.ts:14`), diagnostic names (`renderer/shell/diagnostic-names.ts:67`) and the usage summary (`main/usage-summary.ts:59-65`);
- a session whose list can change (`EditorSession.library` is set once, `editor-session.ts:96,176`);
- the worker's pipeline, the CSS tab's item HTML and publish taking the site's list (`worker/export-worker.ts:36,52`, `worker/item-html.ts:13`);
- a placeholder for an unknown type in place of a thrown `UnknownComponentError` (`render-static.tsx:39`, `pipeline/src/build.ts:406`).

Built-in behaviour is unchanged by it; it can merge before any custom component exists.

### 5.5 The build's phases — after the first beta sessions; sized by T1

As [product/33 §8.3](../../research/product/33-motion-and-ai.md#83-phases): components written by hand; the check and the code view; the AI's two tools and the review card; _My components_. Each becomes items once T1 has measured, T3 has decided and F1 is sized. The refactors of section 3.3 come before them.

## 6. The format floor — just before the beta starts, 1 day, stream B

Decided by the product owner, 7 Dec 2026: only they have sites made with the prereleases, so the formats before the beta's need not be read.

**Scope.** The format the beta ships with becomes the oldest Webforge opens. Every migration step and fixture below it goes. An older file gets a message that says which version of Webforge can still open it.

**Steps.**

1. [#1998](https://github.com/nexustech/webforge/issues/1998) first: the eight templates are at format 7, so they must be saved at the current format before the steps that read them are deleted.
2. The product owner opens and saves each of their own sites in the last build before the floor, as must any site kept for tests or screenshots. The item lists them.
3. `packages/model/src/migrations.ts` (721 lines) keeps only the steps from the floor on; `test/fixtures/v<n>` below it are deleted; `migrations.test.ts` (1,606 lines) follows.
4. The clipboard's older payloads (`readClipboardPayload`) and _My themes_ files are checked: what was copied or saved at an older format is refused in words.
5. A string for the message, and a help line.

**What it reverses.** ADR 0012's "fixtures are never deleted", once, with the reason recorded there. From the beta on, the rule stands as written.

**What it eases.** #1991 need keep no twin of the migrations' raw walker for steps that are gone.

**Depends on:** #1998, and M1's format step if M1 merges first (the floor is then 25).

## 7. Order

**Now, beside Phase 5's remaining work** (which waits on code signing):

1. #1982 (the test kit), then M1 → M2, with M3, M4 and M5 following M1 in the other streams.
2. T1 and T2, then T3.
3. #1643 → #1995, #1989 and #1998, which nothing above conflicts with.

**Before the beta starts:** M1 to M5b merged; #1991 (large), then #1990; the format floor, last. During the beta nothing merges that changes the file format.

**After the first beta sessions:** F1, #2013 and #1994, then the build's phases.

**After v1.0:** M7 and M8.

## 8. The issues

Filed on 7 Dec 2026 from the items above. M6 (blocked on AS-9), F1 (written from the trial, by T3) and the build's phases have none yet.

| Item                                                    | Issue                                                      | Milestone | Days |
| ------------------------------------------------------- | ---------------------------------------------------------- | --------- | ---- |
| M1 The theme's setting, and sections that follow it     | [#2082](https://github.com/nexustech/webforge/issues/2082) | Phase 5   | 2    |
| M2 Cards one after another                              | [#2083](https://github.com/nexustech/webforge/issues/2083) | Phase 5   | 1    |
| M3 The row in the Theme tab and Theme Studio            | [#2084](https://github.com/nexustech/webforge/issues/2084) | Phase 5   | 1    |
| M4 New sites start on Subtle                            | [#2085](https://github.com/nexustech/webforge/issues/2085) | Phase 5   | 0.5  |
| M5 What an AI is told about animations                  | [#2086](https://github.com/nexustech/webforge/issues/2086) | Phase 5   | 0.5  |
| M5b Design guidance (DG-1)                              | [#2087](https://github.com/nexustech/webforge/issues/2087) | Phase 5   | 1    |
| T1 The trial                                            | [#2088](https://github.com/nexustech/webforge/issues/2088) | Phase 5   | 3    |
| T2 A type check, tried                                  | [#2089](https://github.com/nexustech/webforge/issues/2089) | Phase 5   | 0.5  |
| T3 The ADR, the decision record and the security review | [#2090](https://github.com/nexustech/webforge/issues/2090) | Phase 5   | 1    |
| The format floor                                        | [#2091](https://github.com/nexustech/webforge/issues/2091) | Phase 5   | 1    |
| M7a Blur in                                             | [#2092](https://github.com/nexustech/webforge/issues/2092) | Phase 8   | 0.5  |
| M7b A strip of logos that runs (BS9-6)                  | [#2093](https://github.com/nexustech/webforge/issues/2093) | Phase 8   | 1.5  |
| M7c A headline revealed word by word                    | [#2094](https://github.com/nexustech/webforge/issues/2094) | Phase 8   | 1.5  |
| M8 Transitions between pages (BS9-9)                    | [#2095](https://github.com/nexustech/webforge/issues/2095) | Phase 8   | 1.5  |

Phase 5 gains 11.5 days and Phase 8 gains 5. They are in `spec/04` as PH5-7: the Phase 5 issues are plan items 5.44 to 5.53, in the order above.

**Filed later the same day,** from two further code reads and not from this plan: AI styling ([#2108](https://github.com/nexustech/webforge/issues/2108), [#2109](https://github.com/nexustech/webforge/issues/2109), [#2110](https://github.com/nexustech/webforge/issues/2110)), the Theme Studio foundation ([#2111](https://github.com/nexustech/webforge/issues/2111)–[#2114](https://github.com/nexustech/webforge/issues/2114)) and the subscription sign-in trial ([#2115](https://github.com/nexustech/webforge/issues/2115)), all in Phase 5 as 5.54 to 5.61; and one issue for each later group, [#2116](https://github.com/nexustech/webforge/issues/2116)–[#2123](https://github.com/nexustech/webforge/issues/2123) in Phase 8 and [#2124](https://github.com/nexustech/webforge/issues/2124) in Phase 9.

## 9. The product owner's answers

Asked on 7 Dec 2026; the items above are written to these answers.

| #   | Question                                   | Answer                                                                                                          |
| --- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| 1   | The setting's name                         | ✅ **Animations** (Off, Subtle, Lively). The hover's _Movement_ label stays                                     |
| 2   | Numbers that count up, which reverse CC-11 | ❌ **Left out.** CC-11 stands; M7 keeps its other three parts                                                   |
| 3   | Which new sites start on Subtle            | ✅ **Every template but Blank, and _Try an example_ sites.** Blank starts still; sites that exist don't change  |
| 4   | DG-1, the shared design guidance           | ✅ **Adopted, before v1.0** (item M5b)                                                                          |
| 5   | Feature work during the beta               | ✅ **The animation items merge before the beta starts;** during it, nothing merges that changes the file format |
| 6   | #1991                                      | ✅ **Before the beta starts,** with #1990 after it                                                              |
| 7   | When the beta starts                       | ⏳ **Not decided.** "Before the beta starts" stays a relative placing                                           |
| 8   | The type-check probe (T2)                  | ✅ **With the trial**                                                                                           |

Not asked: whether #2004 comes back from Phase 9, which waits on the subscription trial (AIA-17).

## 10. What isn't known

- Whether a view transition runs between two files opened from disk (M8's trial).
- What movement costs a template's speed score (M4 measures it).
- Whether sucrase's errors are good enough for a code view, and how well it is kept up; its release dates were read from the registry only.
- Whether React draws unchanged in the hidden view at an acceptable speed (T1).
- The size of TypeScript 6's package and whether it gives the check T2 needs.
- Which sites of the product owner's must be saved before the floor.
- When the beta starts: not decided (section 9, answer 7), and the animation items, #1991 and the format floor are placed by it.
