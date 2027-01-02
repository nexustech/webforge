// Package boundaries from engineering standards §3 and architecture §4.
// Run with `pnpm deps`. Paths are relative to the repository root.

/** Packages that hold core logic and stay framework-free. */
const CORE = "^packages/(errors|model|history|storage|pipeline|publish|commands|site-check|help)/";

/** Code that runs in a renderer (or must render without Node): no Node built-ins, no Electron. */
const RENDERER_SAFE = [
  "^apps/desktop/src/(renderer|shared)/",
  "^packages/(model|history|engine|site-components|themes|editor-ui|i18n|commands|site-check|help)/",
];

const REACT = "^(react|react-dom)(/|$)|(^|/)node_modules/(react|react-dom)/";
const ELECTRON = "^electron(/|$)|(^|/)node_modules/electron/";

/** @type {import('dependency-cruiser').IConfiguration} */
export default {
  forbidden: [
    {
      name: "no-circular",
      severity: "error",
      comment: "Circular imports make modules hard to reason about and to test in isolation.",
      from: {},
      to: { circular: true },
    },
    {
      name: "not-to-unresolvable",
      severity: "error",
      comment: "Every import must resolve to a file or an installed package.",
      from: {},
      // Vite-only suffixes (?raw, ?base64) on a package's exported file can't be resolved here, nor
      // a Vite plugin's virtual module (the site components' theme stylesheets, 2.13).
      to: { couldNotResolve: true, pathNot: "\\?(raw|base64)$|^virtual:webforge-" },
    },
    {
      name: "no-non-package-json",
      severity: "error",
      comment: "Import only packages declared in the importing workspace's package.json.",
      from: {},
      to: { dependencyTypes: ["npm-no-pkg", "npm-unknown"] },
    },
    {
      name: "core-no-react-or-electron",
      severity: "error",
      comment:
        "errors, model, history, storage, pipeline, publish, commands, site-check and help are framework-free (standards §3).",
      from: { path: CORE },
      to: { path: [REACT, ELECTRON] },
    },
    {
      name: "component-only-react",
      severity: "error",
      comment:
        "@webforge/component runs beside a component someone else may have written, in the hidden view (ADR 0028), so it loads nothing but React. Its tests may take what checks and compiles a component.",
      from: { path: "^packages/component/src/", pathNot: "\\.test(-helper)?\\.tsx?$" },
      to: { path: ".", pathNot: ["^packages/component/src/", REACT] },
    },
    {
      name: "component-only-in-its-view",
      severity: "error",
      comment:
        "Only the hidden view that draws a site's own components loads @webforge/component (C3, #2161), so it never reaches the editor's page. Its types, read as text, may be anywhere.",
      from: { pathNot: "^(packages/component|apps/desktop/src/component-view)/" },
      to: { path: "^packages/component/", pathNot: "^packages/component/src/contract\\.d\\.ts$" },
    },
    {
      name: "component-view-loads-little",
      severity: "error",
      comment:
        "The hidden view's page (C3, ADR 0028) runs beside code someone else may have written, so it loads React, @webforge/component and what it and main say to each other, and nothing else of the app's. Its tests may compile a component.",
      from: { path: "^apps/desktop/src/component-view/", pathNot: "\\.test(-helper)?\\.ts$" },
      to: {
        path: ".",
        pathNot: [
          "^apps/desktop/src/component-view/",
          "^apps/desktop/src/shared/component-view-protocol\\.ts$",
          "^packages/component/",
          REACT,
        ],
      },
    },
    {
      name: "picture-view-loads-nothing",
      severity: "error",
      comment:
        "The hidden window's page that converts added pictures (#2861) decodes what someone else may have made, so it loads what it and main say to each other, and nothing else of the app's.",
      from: { path: "^apps/desktop/src/picture-view/", pathNot: "\\.test\\.ts$" },
      to: {
        path: ".",
        pathNot: [
          "^apps/desktop/src/picture-view/",
          "^apps/desktop/src/shared/picture-view-protocol\\.ts$",
        ],
      },
    },
    {
      name: "renderer-no-node",
      severity: "error",
      comment:
        "Renderer code never imports Node built-ins or Electron; it uses the typed window.webforge API.",
      // Storybook's own config runs in Node: it writes the theme stories' stylesheets (2.13).
      from: {
        path: RENDERER_SAFE,
        pathNot: "^packages/site-components/\\.storybook/(main|theme-gallery)\\.ts$",
      },
      to: { dependencyTypes: ["core"] },
    },
    {
      name: "renderer-no-electron",
      severity: "error",
      comment:
        "Renderer code never imports Node built-ins or Electron; it uses the typed window.webforge API.",
      from: { path: RENDERER_SAFE },
      to: { path: ELECTRON },
    },
    {
      name: "renderer-no-node-packages",
      severity: "error",
      comment:
        "Renderer code never imports the packages that run in the main process or a worker: the pipeline, storage and publishing (R16).",
      from: { path: RENDERER_SAFE },
      // But publishing's error codes, which have no imports (@webforge/publish/codes, #988).
      to: {
        path: "^packages/(pipeline|storage|publish)/",
        pathNot: "^packages/publish/src/codes\\.ts$",
      },
    },
    {
      name: "main-no-react",
      severity: "error",
      comment: "Main-process and preload code never imports React.",
      from: { path: "^apps/desktop/src/(main|preload)/" },
      to: { path: REACT },
    },
    {
      name: "worker-not-to-main",
      severity: "error",
      comment:
        "The utility processes' code never imports the main process's (A14): what both need is in shared/. main/'s tests may run a worker's jobs inline (the storage writer's, `storage-writer.test-helper.ts`, #1989); the app runs them in their thread.",
      from: { path: "^apps/desktop/src/worker/" },
      to: { path: "^apps/desktop/src/main/" },
    },
    {
      name: "app-not-to-scripts",
      severity: "error",
      comment:
        "src/scripts/ holds developer tools the root's scripts run, such as `pnpm report-totals` (#2005): never part of the app, so nothing the app builds imports them.",
      from: { path: "^apps/desktop/src/(main|preload|renderer|shared|worker)/" },
      to: { path: "^apps/desktop/src/scripts/" },
    },
    {
      name: "main-preview-not-to-site",
      severity: "error",
      comment:
        "main/'s folders import one way (#2005): site/ draws through preview/ and export/, so preview/ never imports site/. Only site/'s test helpers are open to it, for preview's tests.",
      from: { path: "^apps/desktop/src/main/preview/" },
      to: {
        path: "^apps/desktop/src/main/site/",
        pathNot: "\\.test-helper\\.ts$",
      },
    },
    {
      name: "main-export-not-to-preview",
      severity: "error",
      comment:
        "main/'s folders import one way (#2005): preview/ takes export/'s snapshot of a site, so export/ never imports preview/.",
      from: { path: "^apps/desktop/src/main/export/" },
      to: { path: "^apps/desktop/src/main/preview/" },
    },
    {
      name: "main-usage-not-to-features",
      severity: "error",
      comment:
        "main/'s folders import one way (#2005): the features count their use through usage/, so usage/ imports none of them. Its tests may: usage-never-recorded.test.ts reads what each records.",
      from: {
        path: "^apps/desktop/src/main/usage/",
        pathNot: "\\.test\\.ts$",
      },
      to: { path: "^apps/desktop/src/main/(ai-apps|assistant|export|media|preview|publish)/" },
    },
    {
      name: "main-ai-apps-not-to-assistant",
      severity: "error",
      comment:
        "main/'s folders import one way (#2005): the assistant's tests check it against the AI apps' MCP server, so ai-apps/ never imports assistant/.",
      from: { path: "^apps/desktop/src/main/ai-apps/" },
      to: { path: "^apps/desktop/src/main/assistant/" },
    },
    {
      name: "main-site-not-to-media",
      severity: "error",
      comment:
        "main/'s folders import one way (#2005): media/ stores an import through site/'s site-media, so site/ never imports media/.",
      from: { path: "^apps/desktop/src/main/site/" },
      to: { path: "^apps/desktop/src/main/media/" },
    },
    {
      name: "main-export-not-to-publish",
      severity: "error",
      comment:
        "main/'s folders import one way (#2005): publish/ builds the site through export/'s worker, so export/ never imports publish/.",
      from: { path: "^apps/desktop/src/main/export/" },
      to: { path: "^apps/desktop/src/main/publish/" },
    },
    {
      name: "no-electron-remote",
      severity: "error",
      comment: "@electron/remote is banned; use the typed preload API.",
      from: {},
      to: { path: "(^|/)node_modules/@electron/remote/" },
    },
    {
      name: "only-engine-imports-puck",
      severity: "error",
      comment: "Puck stays behind the CanvasEngine adapter in packages/engine (C6).",
      from: { pathNot: "^packages/engine/" },
      to: { path: "(^|/)node_modules/(@measured/puck|@puckeditor/[^/]+)/" },
    },
    {
      name: "only-copilot-imports-its-sdk",
      severity: "error",
      comment:
        "GitHub's Copilot SDK starts a program that can read files and run commands: what keeps it " +
        "to Webforge's own tools and text is in one folder (6.37c, ADR 0030).",
      from: { pathNot: "^apps/desktop/src/main/assistant/copilot/" },
      to: { path: "(^|/)node_modules/@microsoft/copilot-sdk[^/]*/" },
    },
    {
      name: "only-the-type-check-imports-typescript",
      severity: "error",
      comment:
        "TypeScript 6 is 9 MB and reads code that may be hostile, so it's loaded only in the type " +
        "check's own process (#2167, ADR 0028 point 8). The app's build reads the texts it knows " +
        "through tools/src/type-files.ts, which asks for it by name as it runs.",
      from: {
        path: "^(packages|apps)/",
        pathNot: "^packages/pipeline/src/(check-types|type-findings)\\.ts$",
      },
      to: { path: "(^|/)node_modules/(typescript6|\\.pnpm/typescript@6[^/]*)/" },
    },
    {
      name: "only-editor-ui-imports-shadcn",
      severity: "error",
      comment: "Only editor-ui and the desktop renderer use shadcn/ui (Radix primitives).",
      from: { pathNot: "^(packages/editor-ui|apps/desktop/src/renderer)/" },
      to: { path: "(^|/)node_modules/(radix-ui|@radix-ui/[^/]+)/" },
    },
    {
      name: "site-components-no-editor",
      severity: "error",
      comment: "Site components render exported sites and must not depend on editor code.",
      from: { path: "^packages/site-components/" },
      to: { path: ["^packages/(engine|editor-ui|history|storage|pipeline|publish)/", "^apps/"] },
    },
    {
      name: "packages-not-to-apps",
      severity: "error",
      comment: "Packages are reusable; they never import from an app.",
      from: { path: "^packages/" },
      to: { path: "^apps/" },
    },
    {
      name: "no-deep-package-imports",
      severity: "error",
      comment: "Import another package only through its entry point (@webforge/<name>).",
      from: { path: "^(apps|packages)/([^/]+)/" },
      to: {
        path: "^packages/",
        pathNot: [
          "^packages/$2/",
          "^packages/[^/]+/src/index\\.tsx?$",
          // Declared subpath export: @webforge/i18n/lookup (the placeholder pattern t() fills, for
          // the strings check to read messages as the app does, #1754).
          "^packages/i18n/src/lookup\\.ts$",
          // Declared subpath exports: @webforge/component/host (reads and draws a site's own
          // component, for its hidden view only) and @webforge/component/contract.d.ts (the module's
          // types, to read as text, #2803).
          "^packages/component/src/(host\\.ts|contract\\.d\\.ts)$",
          // Declared subpath export: @webforge/pipeline/node (the Node-only resource loader).
          "^packages/pipeline/src/node-resources\\.ts$",
          // Declared subpath export: @webforge/pipeline/compile-component (compiling a site's own
          // component, with sucrase and acorn, which nothing else loads, #2160).
          "^packages/pipeline/src/compile-component\\.ts$",
          // Declared subpath export: @webforge/pipeline/check-types (the types of a site's own
          // component, #2167), so TypeScript is loaded by the type check's process alone.
          "^packages/pipeline/src/check-types\\.ts$",
          // Declared subpath export: @webforge/pipeline/testing (compiles a component and runs it,
          // #2803), for tests only.
          "^packages/pipeline/src/testing\\.ts$",
          // Declared subpath exports: @webforge/pipeline/light and @webforge/publish/light (what
          // the main process itself uses, without the export's or FTP's and SFTP's tools, #892).
          "^packages/(pipeline|publish)/src/light\\.ts$",
          // Declared subpath export: @webforge/publish/error (`PublishError` alone, for main's
          // start-up, which loads publish/light at its first use, #2884).
          "^packages/publish/src/error\\.ts$",
          // Declared subpath export: @webforge/storage/zip-writer (writing a ZIP beside its
          // destination and moving it into place, which the export shares, without the store, #987).
          "^packages/storage/src/zip-writer.ts$",
          // Declared subpath export: @webforge/storage/hash (the SHA-256 in hex blobs are named by,
          // `node:crypto` only), for the pipeline, main, the worker, the tools and the desktop
          // app's build config, without the store's SQLite (#2746).
          "^packages/storage/src/hash\\.ts$",
          // Declared subpath export: @webforge/publish/codes (publishing's error codes, with no
          // imports, for shared/ to derive its lists from, #988).
          "^packages/publish/src/codes\\.ts$",
          // Declared subpath export: @webforge/publish/ports (ports browsers and fetch reach,
          // node:net only, for main's listeners and the tests' and E2E's servers, #1492).
          "^packages/publish/src/ports\\.ts$",
          // Declared subpath export: @webforge/publish/time-limit (a limit that can start again, with
          // no imports, for main's workers, #3177).
          "^packages/publish/src/time-limit\\.ts$",
          // Declared subpath export: @webforge/themes/font-plan (zod only: no font catalogue, so
          // the preload and the catalogue build under plain Node can take it).
          "^packages/themes/src/fonts/plan\\.ts$",
          // Declared subpath export: @webforge/templates/node (reads the template folders).
          "^packages/templates/src/node\\.ts$",
          // Declared subpath export: @webforge/test-utils/renderer (the renderer's test kit, B6).
          "^packages/test-utils/src/renderer\\.ts$",
          // Declared subpath export: @webforge/test-utils/vitest (helpers that run in Vitest: scaled
          // timeouts, temporary folders), so Playwright's e2e, which imports the root entry, never
          // loads Vitest (#539).
          "^packages/test-utils/src/vitest\\.ts$",
          // Declared subpath export: @webforge/test-run/limits (why a limit is short, #3099): it
          // imports nothing, so Playwright's tests take it without loading Vitest.
          "^packages/test-run/src/limits\\.ts$",
          // Declared subpath export: the line for a long test, which reporters and a script share (#3084).
          "^packages/test-run/src/long-test\\.ts$",
          // Declared subpath export: a note on a GitHub run's page, which tests and a script print (#3037).
          "^packages/test-run/src/workflow-commands\\.ts$",
          // Declared subpath export: @webforge/test-utils/electron (Electron's binary unpacked
          // once by a Vitest global setup, without loading Vitest's own helpers, #2390).
          "^packages/test-utils/src/electron\\.ts$",
          // Declared subpath export: @webforge/editor-ui/testing (settles Sonner's toasts after each
          // test, #1487), for tests only, so the app's bundle doesn't carry it.
          "^packages/editor-ui/src/testing\\.ts$",
          // Declared subpath export: @webforge/site-check/testing (the fixture its read-count test and
          // the Site Check benchmarks share, #2324).
          "^packages/site-check/src/testing\\.ts$",
          // Declared subpath export: @webforge/storage/testing (every row of a site's file, for the
          // tests that compare a New Site file the writer built with one made the old way, #2614).
          "^packages/storage/src/testing\\.ts$",
          // Declared subpath export: @webforge/editor-ui/simple-mode (what Simple mode never shows,
          // and a render or a story at either level, #1738), for tests and stories only.
          "^packages/editor-ui/src/simple-mode\\.ts$",
          // Declared subpath export: @webforge/editor-ui/stories (the notices in a story's
          // appearance, #2689), for stories and tests only.
          "^packages/editor-ui/src/stories\\.tsx$",
          // Declared subpath export: @webforge/editor-ui/select-chrome (a select's padding, edge and
          // arrow, which E2E's cut-select check measures with, without loading React, #2050).
          "^packages/editor-ui/src/lib/select-chrome\\.ts$",
          // Declared subpath export: @webforge/help/pages (the help pages read, checked and
          // searched, with no relative imports, so `pnpm help-check` runs it under plain Node).
          "^packages/help/src/pages\\.ts$",
          // Declared subpath export: @webforge/site-components/schema (the components' schema,
          // types only, so a tool reads a component's fields without React or Vite, R7).
          "^packages/site-components/src/schema\\.ts$",
          // Declared subpath export: @webforge/test-utils/netlify (a stand-in for Netlify's API,
          // which publish's tests call and e2e's mock Netlify answers HTTP with, #70).
          "^packages/test-utils/src/netlify\\.ts$",
          // Declared subpath export: @webforge/test-utils/model-server (a stand-in for a model, which
          // the E2E suite's assistant and the Copilot runtime's guard ask, 6.37c).
          "^packages/test-utils/src/model-server\\.ts$",
          // Declared subpath export: @webforge/test-utils/sources (finds the source files a test
          // scans with one `git grep`, #1566): Node only, so neither the root entry nor the
          // renderer's kit loads it.
          "^packages/test-utils/src/sources\\.ts$",
          // Declared subpath export: @webforge/test-utils/cut-off (what of a toolbar is cut off,
          // DOM only and with no imports, for stories' plays and E2E's evaluate, #2729).
          "^packages/test-utils/src/cut-off\\.ts$",
          // Declared subpath export: @webforge/test-utils/sftp (a local SFTP server, which
          // publish's tests and the E2E suite share, #1977).
          "^packages/test-utils/src/sftp-server\\.ts$",
          // Declared subpath export: @webforge/model/testing (the builders of tests' sites, #1980),
          // for tests only (`model-testing-only-in-tests`).
          "^packages/model/src/testing\\.ts$",
          // Declared subpath export: @webforge/site-components/catalogue-data (the catalogue as
          // plain data, without React, for the command layer, 4.8).
          "^packages/site-components/src/catalogue-data\\.(ts|json)$",
          // Declared subpath export: @webforge/site-components/testing (a list with one more
          // component, #2158), for tests only (`site-components-testing-only-in-tests`).
          "^packages/site-components/src/testing\\.ts$",
          // Declared subpath export: @webforge/engine/puck-dom (Puck's DOM contract, without React or
          // Puck, for the canvas styles worker and the E2E tests, A19 and A20).
          "^packages/engine/src/puck/puck-dom\\.ts$",
          // Declared subpath export: @webforge/mcp-bridge/build (bundles the bridge with esbuild,
          // for the desktop app's build and the tests that run it bundled, ADR 0021).
          "^packages/mcp-bridge/src/build\\.ts$",
          // Declared subpath export: @webforge/i18n/site-text (a site's labels in its language,
          // 6.12), so main's start-up, which needs `t` alone, loads no other language's catalogue.
          "^packages/i18n/src/site-text\\.ts$",
          // Declared subpath export: @webforge/i18n/components (the whole catalogue, the site
          // components' words included), so main's start-up loads only the app's own (#1150).
          "^packages/i18n/src/components\\.ts$",
          // Declared subpath export: @webforge/i18n/main (main's own strings, generated by `pnpm
          // main-strings`), so main's start-up loads none of the editor's (#1317, ADR 0027).
          "^packages/i18n/src/main\\.ts$",
          // Declared subpath export: @webforge/i18n/avoided-words (the glossary's avoided words and
          // the everyday words people search by, with no imports), for the help's and the command
          // box's search and the checks of the strings and the help pages, without the catalogue
          // (#1933, #1938).
          "^packages/i18n/src/avoided-words\\.ts$",
          // Declared subpath export: @webforge/i18n/offer (the keys of the welcome's three sentences
          // on what you get, with no imports), for the start screen and `pnpm help-check`'s wording
          // check, which Node runs with type stripping (#1526).
          "^packages/i18n/src/offer\\.ts$",
          // Declared subpath export: @webforge/model/plain-text (text helpers, with no imports),
          // for the help's search, which Node runs with type stripping in `pnpm help-check` (#1938).
          "^packages/model/src/plain-text\\.ts$",
          // Declared subpath export: @webforge/model/escape (escaping text for HTML, with no imports),
          // for main and the desktop app's build config, without the whole model (#1972).
          "^packages/model/src/escape\\.ts$",
          // Declared subpath export: @webforge/model/emitter (one kind of event and its listeners,
          // with no imports), for the engine's canvas events and the editor's registries (#1973).
          "^packages/model/src/emitter\\.ts$",
          // Declared subpath export: @webforge/model/recently-used (values kept up to a size, with no
          // imports), for the error reporter, which the start screen loads before anything else and
          // without the whole model (#2841).
          "^packages/model/src/recently-used\\.ts$",
        ],
      },
    },
    {
      name: "commands-only-catalogue-data",
      severity: "error",
      comment:
        "packages/commands and packages/site-check read the catalogue as plain data, never the components, the canvas engine or the editor (architecture §4, 4.8, 3.6).",
      from: { path: "^packages/(commands|site-check)/" },
      to: {
        path: [
          "^packages/(site-components|engine|editor-ui|storage|pipeline|publish)/",
          "(^|/)node_modules/@puckeditor/",
        ],
        pathNot: "^packages/site-components/src/catalogue-data\\.(ts|json)$",
      },
    },
    {
      name: "colour-values-through-the-answer",
      severity: "error",
      comment:
        "What an item's Background, gradient, hover and Text colour values say is read by the one answer to what text is drawn on (text-around, ADR 0031), by what finds the choice that decides whether a text reads (text-by-colour, #2980), by what draws a button or a mark with colours of its own on that (on-ground, #3009, #3015) and by what draws the Appearance group. Anything else asks the answer (textAround, useOnGround, useMarkColour, textDownTo), so the drawing, the Edit panel and Site Check can't differ again (#3026).",
      from: {
        pathNot:
          "^packages/site-components/src/(appearance|background-values|define|joined-header|section-ground|text-around|on-ground|text-by-colour|text-on-background)\\.tsx?$|\\.test\\.tsx?$",
      },
      to: { path: "^packages/site-components/src/background-values\\.ts$" },
    },
    {
      name: "catalogue-data-no-react",
      severity: "error",
      comment:
        "The catalogue as data, the rich-text cleaning it offers, what a field may hold " +
        "(field-values, #667), which fields are hidden (hidden-fields, #670) and which pictures are " +
        "behind the content (picture-behind, #670) and which fields colour text " +
        "(text-colour-fields, CT-13) how many main headings one writes (main-heading, #982), what a component collects (collects, #1643), what else it declares (component-facts, #1995), what it draws itself on (own-surface, #1641), how the editor names a component (component-label, #2158), what a slot holds once (held-once, 5.39), what a build leaves out (left-out, #2791), a site's own component as data (stored-data, C1) and as it's defined (defined-descriptor, #2803), what adding or changing one does to the site (own-components, #2169), the values one is drawn with (drawn-values, 6.23) and its drawing cleaned (own-cleaned, own-html, own-parts, custom-code, #2163), what the check of one tries it with and says of its drawing (tried-values, own-findings, #2166), what a slot of a place allows (placed-slots, ADR 0005), what text is drawn on (text-around, text-by-colour, background-values, overlay, counted-sections, ADR 0031), what a rating stands for (ratings, #1532), whose words are somebody's (said-by, #3142), a site's opening hours as its pages list them (opening-hours, #3151), " +
        "load without " +
        "React or the components (4.8).",
      from: {
        path: "^packages/site-components/src/(background-values|catalogue-data|color-class|component-label|component-problem-words|counted-sections|defined-descriptor|custom-code|drawn-values|own-cleaned|own-components|own-findings|own-html|own-parts|rich-text-html|document-path|field-values|held-once|hidden-fields|left-out|main-heading|opening-hours|collects|component-facts|overlay|own-surface|picture-behind|placed-slots|price-marks|ratings|responsive-classes|said-by|shown-header|stored-data|text-around|text-by-colour|text-colour-fields|tried-values)\\.ts$",
      },
      to: {
        path: [REACT, "^packages/site-components/src/"],
        pathNot:
          "^packages/site-components/src/(background-values\\.ts|catalogue-data\\.(ts|json)|color-class\\.ts|component-label\\.ts|component-problem-words\\.ts|counted-sections\\.ts|custom-code\\.ts|defined-descriptor\\.ts|own-cleaned\\.ts|own-components\\.ts|own-findings\\.ts|own-html\\.ts|own-parts\\.ts|drawn-values\\.ts|icon-names-offered\\.json|rich-text-html\\.ts|document-path\\.ts|field-values\\.ts|held-once\\.ts|hidden-fields\\.ts|left-out\\.ts|main-heading\\.ts|opening-hours\\.ts|collects\\.ts|component-facts\\.ts|overlay\\.ts|own-surface\\.ts|picture-behind\\.ts|placed-slots\\.ts|price-marks\\.ts|ratings\\.ts|responsive-classes\\.ts|said-by\\.ts|shown-header\\.ts|stored-data\\.ts|text-around\\.ts|text-by-colour\\.ts|text-colour-fields\\.ts|tried-values\\.ts)$",
      },
    },
    {
      name: "publish-secrets-only-through-publish-secrets",
      severity: "error",
      comment:
        "A publish secret is saved only through PublishSecrets, tied to where it was typed for " +
        "(security review S2, S38): the keychain's store is opened by app.ts and used by " +
        "publish-secrets.ts, ai-apps.ts (its own MCP keys) and the assistant's service, " +
        "providers, keys, endpoint and GitHub tokens (its provider keys, ADR 0026 and 0030), and the publish IPC reads its " +
        "error type.",
      from: {
        path: "^apps/desktop/src/",
        pathNot: [
          "\\.test\\.tsx?$",
          "^apps/desktop/src/main/app\\.ts$",
          "^apps/desktop/src/main/publish/(publish-secrets|publish-destinations-ipc)\\.ts$",
          "^apps/desktop/src/main/ai-apps/ai-apps\\.ts$",
          "^apps/desktop/src/main/assistant/(assistant-service|assistant-providers|assistant-keys|endpoint|github-tokens)\\.ts$",
        ],
      },
      to: { path: "^apps/desktop/src/main/credential-store\\.ts$" },
    },
    {
      name: "test-utils-only-in-tests",
      severity: "error",
      comment:
        "test-utils holds fixtures and helpers for tests only. A package's Vitest files " +
        "(vitest.<name>.ts: its vitest.config.ts and the setup files beside it) run only in its " +
        "test runs, so they may use it too, as may a test's own helpers, which nothing shipped imports " +
        "(test-helpers-only-in-tests). Stories may take only its DOM-only helpers " +
        "(test-utils-in-stories-dom-only).",
      from: {
        pathNot: [
          "\\.test\\.tsx?$",
          "\\.test-helper\\.tsx?$",
          "\\.stories\\.tsx$",
          "^packages/test-utils/",
          "^e2e/",
          "^(apps|packages)/[^/]+/vitest\\.[a-z-]+\\.ts$",
        ],
      },
      to: { path: "^packages/test-utils/" },
    },
    {
      name: "test-utils-in-stories-dom-only",
      severity: "error",
      comment:
        "Stories run in Storybook's browser bundle, so they may take test-utils' DOM-only " +
        "helpers (@webforge/test-utils/cut-off, #2729) and nothing that loads its Node " +
        "fixtures: its root entry, the renderer's kit, or its Vitest, Netlify, SFTP or sources " +
        "helpers.",
      from: { path: "\\.stories\\.tsx$" },
      to: {
        path: "^packages/test-utils/",
        pathNot: ["^packages/test-utils/src/cut-off\\.ts$"],
      },
    },
    {
      name: "test-run-only-in-tests",
      severity: "error",
      comment:
        "@webforge/test-run (#2467) holds what a Vitest run provides its tests: tests, the " +
        "packages' Vitest files and test-utils, which re-exports it, may take it, and nothing " +
        "the app ships. Playwright's tests take its limits (#3099), which load no Vitest, and the " +
        "report on CI's jobs reads the line its reporters write for a long test (#3084). The script " +
        "that runs the chosen E2E files prints its notes as those tests do (#3037).",
      from: {
        pathNot: [
          "\\.test\\.tsx?$",
          "^packages/test-run/",
          "^packages/test-utils/",
          "^e2e/",
          "^tools/(dist/types/)?src/(ci-headroom|e2e-chosen)\\.(d\\.)?ts$",
          "^(apps|packages)/[^/]+/vitest\\.[a-z-]+\\.ts$",
        ],
      },
      to: { path: "^packages/test-run/" },
    },
    {
      name: "test-run-is-a-leaf",
      severity: "error",
      comment:
        "@webforge/test-run sits below every package, so any package's tests may take it " +
        "without a loop turbo refuses (PR 2465): it takes nothing of ours.",
      from: { path: "^packages/test-run/" },
      to: { path: "^(packages|apps|tools|e2e|bench)/", pathNot: "^packages/test-run/" },
    },
    {
      name: "renderer-areas-through-index",
      severity: "error",
      comment:
        "A renderer area (renderer/<area>/) uses another only through that area's index.ts (B2): " +
        "what it offers the others. shell/ and editor/ are what every area builds on, and " +
        "testing/ what every area's tests and stories use. " +
        "tools/src/check-area-cycles.ts checks there are no cycles between areas.",
      from: {
        path: "^apps/desktop/src/renderer/([^/]+)/",
        pathNot: "^apps/desktop/src/renderer/(shell|editor|testing)/",
      },
      to: {
        path: "^apps/desktop/src/renderer/[^/]+/",
        pathNot: [
          "^apps/desktop/src/renderer/(shell|editor|testing|$1)/",
          "^apps/desktop/src/renderer/[^/]+/index\\.ts$",
        ],
      },
    },
    {
      name: "renderer-editor-imports-no-area",
      severity: "error",
      comment:
        "editor/ is what every area builds on, so it imports no area (#379): what areas share " +
        "lives in editor/ or the model. Editor.tsx too: an area registers what the editor draws " +
        "for it as an overlay (#2006). Tests and stories may bring areas together to test them.",
      from: {
        path: "^apps/desktop/src/renderer/editor/",
        pathNot: ["\\.test\\.tsx?$", "\\.stories\\.tsx$"],
      },
      to: {
        path: "^apps/desktop/src/renderer/[^/]+/",
        pathNot: "^apps/desktop/src/renderer/(shell|editor|testing)/",
      },
    },
    {
      name: "renderer-shell-area-no-editor",
      severity: "error",
      comment:
        "shellArea and its context (shell/shell-area.ts) are the start screen's too (#2007, #2008), " +
        "so nothing they import may pull in the editor (#896): editor/ beyond its shared helpers, " +
        "the panels, the canvas engine or Puck. The start screen's whole list (start-areas.ts) isn't " +
        "held here: its Settings and site commands reach the editor only through an area's index " +
        "(fields/, help/) and through type-only imports, which this rule follows and the bundler " +
        "doesn't. e2e/app/startup.spec.ts holds the start screen's first load in the built app.",
      from: { path: "^apps/desktop/src/renderer/shell/shell-area\\.ts$" },
      to: {
        reachable: true,
        path: [
          "^apps/desktop/src/renderer/editor/",
          "^apps/desktop/src/renderer/shell/(panels|ShellLayout|panel-tabs|panel-context)\\.tsx?$",
          "^packages/engine/",
          "(^|/)node_modules/@puckeditor/",
        ],
        pathNot:
          "^apps/desktop/src/renderer/editor/(disposers|registry|settings-registry|loaded|use-loaded|generations)\\.ts$",
      },
    },
    {
      name: "renderer-shell-leaves-stay-leaves",
      severity: "error",
      comment:
        "The editor's helpers the start screen's areas may use (renderer-shell-area-no-editor's " +
        "exception: disposers, registry and settings-registry, #2008; loaded and generations, which " +
        "AI apps' pairing state uses, #2010; use-loaded, which Diagnostics and the other Help " +
        "dialogs use, #2009) stay leaves: they import nothing of the editor but each other, so the " +
        "exception can't let it into the start bundle (#896).",
      from: {
        path: "^apps/desktop/src/renderer/editor/(disposers|registry|settings-registry|loaded|use-loaded|generations)\\.ts$",
      },
      to: {
        path: [
          "^apps/desktop/src/renderer/editor/",
          "^apps/desktop/src/renderer/shell/(panels|ShellLayout|panel-tabs|panel-context)\\.tsx?$",
          "^packages/engine/",
          "(^|/)node_modules/@puckeditor/",
        ],
        pathNot:
          "^apps/desktop/src/renderer/editor/(disposers|registry|settings-registry|loaded|use-loaded|generations)\\.ts$",
      },
    },
    {
      name: "renderer-editor-tests-areas-through-index",
      severity: "error",
      comment:
        "editor/'s tests and stories use an area only through that area's index.ts (2.20, B8), " +
        "as the areas use each other.",
      from: {
        path: "^apps/desktop/src/renderer/editor/.*\\.(test\\.tsx?|stories\\.tsx)$",
      },
      to: {
        path: "^apps/desktop/src/renderer/[^/]+/",
        pathNot: [
          "^apps/desktop/src/renderer/(shell|editor|testing)/",
          "^apps/desktop/src/renderer/[^/]+/index\\.ts$",
        ],
      },
    },
    {
      name: "renderer-testing-only-in-tests",
      severity: "error",
      comment:
        "renderer/testing/ (B6) holds fixtures and story helpers for tests and stories only, so " +
        "none of it reaches the app or its bundle.",
      from: {
        pathNot: ["\\.test\\.tsx?$", "\\.stories\\.tsx$", "^apps/desktop/src/renderer/testing/"],
      },
      to: { path: "^apps/desktop/src/renderer/testing/" },
    },
    {
      name: "model-testing-only-in-tests",
      severity: "error",
      comment:
        "@webforge/model/testing (#1980) builds tests' sites: tests, their helpers and stories, " +
        "test-utils and the E2E suite may take it, and nothing the app ships.",
      from: {
        pathNot: [
          "\\.test\\.tsx?$",
          "\\.test-helper\\.tsx?$",
          "\\.stories\\.tsx?$",
          "(^|/)vitest\\.[^/]+\\.ts$",
          "^packages/test-utils/",
          "^e2e/",
          "^packages/model/src/testing\\.ts$",
        ],
      },
      to: { path: "^packages/model/src/testing\\.ts$" },
    },
    {
      name: "site-components-testing-only-in-tests",
      severity: "error",
      comment:
        "@webforge/site-components/testing (#2158) is a list with one more component for tests: " +
        "tests, their helpers and stories, test-utils and the E2E suite may take it, and nothing " +
        "the app ships.",
      from: {
        pathNot: [
          "\\.test\\.tsx?$",
          "\\.test-helper\\.tsx?$",
          "\\.stories\\.tsx?$",
          "(^|/)vitest\\.[^/]+\\.ts$",
          "^packages/test-utils/",
          "^e2e/",
          "^packages/site-components/src/testing\\.ts$",
        ],
      },
      to: { path: "^packages/site-components/src/testing\\.ts$" },
    },
    {
      name: "site-check-testing-only-in-tests",
      severity: "error",
      comment:
        "@webforge/site-check/testing (#2324) builds the site its rules' read-count test and " +
        "benchmarks share: those may take it, and nothing the app ships.",
      from: {
        // `bench/` takes it too, but `pnpm deps` doesn't scan `bench/`, so it needs no exception.
        pathNot: ["\\.test\\.tsx?$", "^packages/site-check/src/testing\\.ts$"],
      },
      to: { path: "^packages/site-check/src/testing\\.ts$" },
    },
    {
      name: "storage-testing-only-in-tests",
      severity: "error",
      comment:
        "@webforge/storage/testing (#2614) reads every row of a site's file, for the tests that " +
        "compare two: tests may take it, and nothing the app ships.",
      from: {
        pathNot: [
          "\\.test\\.tsx?$",
          // Kept out of the app by `test-helpers-only-in-tests`: the stalled writer's thread (#2751).
          "\\.test-helper\\.tsx?$",
          "^packages/storage/src/testing\\.ts$",
        ],
      },
      to: { path: "^packages/storage/src/testing\\.ts$" },
    },
    {
      name: "pipeline-testing-only-in-tests",
      severity: "error",
      comment:
        "@webforge/pipeline/testing (#2803) runs a site's own component where the test runs, not in " +
        "its hidden view (ADR 0028): tests may take it, and nothing the app ships.",
      from: {
        pathNot: ["\\.test\\.tsx?$", "^packages/pipeline/src/testing\\.ts$"],
      },
      to: { path: "^packages/pipeline/src/testing\\.ts$" },
    },
    {
      name: "test-helpers-only-in-tests",
      severity: "error",
      comment:
        "A `*.test-helper.ts` is for tests (#1989): tests, other test helpers, stories, Vitest's " +
        "config, test-utils and the E2E suite may take one, and nothing the app ships, so a " +
        "stand-in such as the inline storage writer never comes back into main.",
      from: {
        pathNot: [
          "\\.test\\.tsx?$",
          "\\.test-helper\\.tsx?$",
          "\\.stories\\.tsx?$",
          "(^|/)vitest\\.[^/]+\\.ts$",
          "^packages/test-utils/",
          "^e2e/",
        ],
      },
      to: { path: "\\.test-helper\\.tsx?$" },
    },
    {
      name: "editor-ui-testing-only-in-tests",
      severity: "error",
      comment:
        "@webforge/editor-ui/testing (#1487) is for tests and their setup files only, so it, and " +
        "the Vitest it imports, never reach the app or its bundle.",
      from: { pathNot: ["\\.test\\.tsx?$", "(^|/)vitest\\.[^/]+\\.ts$"] },
      to: { path: "^packages/editor-ui/src/testing\\.ts$" },
    },
    {
      name: "editor-ui-simple-mode-only-in-tests-and-stories",
      severity: "error",
      comment:
        "@webforge/editor-ui/simple-mode (#1738) checks and draws Simple mode in tests and " +
        "stories; the app takes the level from useEditorLevel.",
      from: { pathNot: ["\\.test\\.tsx?$", "\\.stories\\.tsx$", "(^|/)vitest\\.[^/]+\\.ts$"] },
      to: { path: "^packages/editor-ui/src/simple-mode\\.ts$" },
    },
    {
      name: "editor-ui-stories-only-in-stories",
      severity: "error",
      comment:
        "@webforge/editor-ui/stories (#2689) draws a story's notices in its appearance; the app " +
        "mounts its own Toaster in the window's.",
      from: { pathNot: ["\\.test\\.tsx?$", "\\.stories\\.tsx$"] },
      to: { path: "^packages/editor-ui/src/stories\\.tsx$" },
    },
    {
      name: "no-orphans",
      severity: "warn",
      comment: "A module nothing imports is probably dead code (knip checks this too).",
      from: {
        orphan: true,
        // webforge.js behaviours are loaded by import.meta.glob (behaviours.ts), which the cruiser
        // doesn't see as an import.
        pathNot: [
          "\\.d\\.ts$",
          "(^|/)[^/]+\\.config\\.ts$",
          "\\.test\\.tsx?$",
          "^packages/site-components/src/behaviours/[^/]+\\.js$",
        ],
      },
      to: {},
    },
  ],
  options: {
    // TypeScript 7 ships no JavaScript compiler API, so parse with swc instead of tsc.
    parser: "swc",
    doNotFollow: { path: "(^|/)node_modules/" },
    // Only our own build output. Excluding node_modules here would drop npm imports from the graph
    // and silently disable the rules above; doNotFollow already stops traversal into it.
    exclude: {
      path: [
        // Folders .gitignore lists as build or test output are excluded here too:
        // a report left by a local run is not the project's code (#1820).
        "^(apps|packages)/[^/]+/(out|dist|release|coverage|storybook-static)/",
        "(^|/)(playwright-report|test-results)/",
        "/test/golden/",
        // Read as data by the UI-string guard's tests, never imported.
        "^tools/test/fixtures/",
      ],
    },
    combinedDependencies: false,
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default", "types"],
      mainFields: ["module", "main", "types"],
      // dependency-cruiser itself resolves "./foo.js" imports to foo.ts, as TypeScript does.
      extensions: [".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".d.ts"],
    },
    reporterOptions: {
      text: { highlightFocused: true },
    },
  },
};
