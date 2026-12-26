# 0022. Benchmarks: compared with `main` in one CI job

- Status: Accepted
- Date: 2026-11-07
- Related: [spec/04 item 5.1](../../spec/04-implementation-plan.md) (#76), [architecture §10](../../spec/01-architecture.md#10-performance-targets), [engineering standards §5](../../spec/03-engineering-standards.md#5-testing-strategy), [ADR 0007](0007-large-page-performance.md)

## Context

The standards ask for `vitest bench` benchmarks in `bench/`, with CI failing on a regression of more than 20%. ADR 0007 kept `pnpm e2e:perf` out of CI because timings on shared runners are too noisy to gate PRs, and left the budgets to be set "on CI's runners" in 5.1.

Two things make a fixed baseline unworkable:

- **A runner's speed isn't fixed.** GitHub's standard runners differ from run to run by more than 20%. A baseline committed from one run would fail PRs on the next runner's speed alone.
- **The budgets are the app's, end to end.** Architecture §10 times what the person sees: a keystroke to the painted canvas, an edit to the preview's browser. A benchmark of the pipeline's own call is only part of that. On this computer, a theme colour's preview build takes 83 ms of the 100 ms budget, before the server's message and the browser's swap.

Vitest 5 changed its benchmarks. They are tests in `*.bench.ts` files, run by `vitest bench`, with a `bench` fixture:

- `bench(name, options, fn).run()` gives tinybench's statistics;
- `writeResult` writes them to a file;
- `bench.from(name, source)` reads one back as a baseline.

## Decision

1. **`bench/`, a workspace package of its own** (`@webforge/bench`), outside `pnpm test`'s projects and coverage. `pnpm bench` runs its files one at a time. They measure, on ADR 0004's 20-section page and §10's 20-page site:
   - the history: a keystroke's edit, undo and redo, and a jump through 50 steps;
   - autosave's commit of one changed page;
   - a full export with its images cached;
   - the preview's build after a page edit, and after a theme colour change;
   - Site Check before a publish.
2. **`pnpm bench` measures; it asserts nothing.** `measure()` (`bench/src/measure.ts`) writes each benchmark's result to `bench/results/<name>.json` and prints its median.
3. **CI's Benchmarks job compares two commits on one runner, in interleaved rounds.**
   - It runs when a PR changes what the benchmarks measure (the `changes` job's `bench` output), and "CI passed" needs it.
   - The base is `main` as the PR would merge into it: the merge commit's first parent, checked out as a worktree. Each side is installed once.
   - Then two rounds run: base, head, base, head.
   - `tools/src/compare-bench.ts` fails a benchmark only when the head is **more than 20% slower in both rounds, and at its best** (each side's lowest median). A difference under 0.1 ms never counts: sub-millisecond benchmarks move more than that with noise alone. So one lucky-fast base run, or a drift between runs minutes apart, can't fail CI alone (coordinator's review, 7 Nov 2026).
   - `bench/thresholds.json` gives a benchmark more room, with the spread that needed it.
   - Nightly, and from "Run workflow", the base is the commit itself, so the job measures the runner's own spread.
   - When the base has no `bench/` yet, the head runs once and nothing is compared.
   - Only like is compared with like (#2226): two runs whose benchmarks ran bundled (decision 5), or two that didn't. Each result says whether it ran bundled, so a run's results can't be mistaken for another's.
     - One mix passes: a base through the runner against a bundled head, the run of the PR that brought the bundling. It's timed, not gated, with a warning on the run's page.
     - Any other mix fails, saying why. A PR's head is its merge with `main`, so once the base is bundled, a head that isn't means something broke, such as a benchmark that writes its result without `measure()`.
4. **The §10 budgets aren't asserted by the benchmarks.** Each prints its budget beside its median. The budgets are checked where §10 means them: the app's own end-to-end timings (`pnpm e2e:perf`), on the Windows and macOS reference machines (5.1's later parts). They fail the job on Windows, and on macOS are reported only (#2386, ADR 0007's last addendum).
5. **What's timed: each benchmark bundled, as the app ships its code (#2226).** vitest loads code through vite's module runner, which exports each name as a getter and rewrites every call to an imported function to go through it. So under the runner, every call to an imported helper costs a getter first, and the app's bundles have none of that. #2218 found the gap: PR 2201 moved a check in Site Check's walk into an imported helper, and `site-check-publish` went about 20% slower under the runner, while bundled it didn't change. Unbundled, the runner's own cost was over half of what Site Check's benchmark timed (111–122 ms against 52–53 ms bundled, on one machine, interleaved, 9 Dec 2026).
   - **How:** `pnpm bench` runs `bench/build.ts` first. It bundles each `bench/src/*.bench.ts` with rolldown (vite's own version) into one file, `bench/dist/<name>.bench.mjs`, and `vitest bench` runs those. Only each file's entry goes through the runner. A benchmark's own code and everything it calls are one module, as in the app.
   - **Inlined:** the workspace packages and their dependencies.
   - **External:** `vitest`, Node's own modules, and `better-sqlite3`, which finds its native file from its own path.
   - **With main's options for every benchmark,** as main's bundle is built, where the export worker and the storage writer run. The history, Site Check and the theme's contrast run in the renderer, whose bundle differs in its target (Chrome's) but lowers no more syntax, so it times the same:
     - the Node of the app's Electron as the target (`node24.18`, electron-vite's for Electron 45);
     - the automatic JSX runtime (`react-jsx`), as the site components compile;
     - `NODE_ENV` as `production`: React's production build, as the app ships it. Main's build defines it too since #2539; before, it was left to run time and the export worker took React's development build;
     - readable and with source maps, so a failure's stack names the source.
   - **Nothing a benchmark times is shaken out:** `__PURE__` annotations are ignored (`treeshake.annotations: false`). React's `jsx` calls carry them, and a benchmark whose body called one without using its result would time nothing. The bundled-against-unbundled table under _Consequences_ is the check: no benchmark came out near nothing.
   - **No React Compiler:** the renderer's bundle compiles the editor's components with it (ADR 0010), but no benchmark times one.
     - The pipeline's benchmarks render the site components to a string, as the export worker and the preview's builder do. The site components are left out of the compiler, and main's bundle doesn't apply it.
     - The history, storage, Site Check and the theme's contrast are core packages, with no React.
     - So the bundles don't apply it.
   - **Each workspace module keeps its own place:** its `import.meta.url` and `import.meta.dirname` are its source's, not the bundle's. The pipeline finds the image codecs, Tailwind's stylesheets and the fonts from its own place, and the test kit its fixtures; the app's bundles bring those in by plugins of their own.
   - `build.ts` removes the last build's bundles first, so a build that fails part way never leaves stale ones to run. It leaves `bench/dist/types`, TypeScript's. It defines `process.env.WEBFORGE_BENCH_BUNDLED`, so `measure.ts` adds `bundled: true` to each result it writes, which `compare-bench.ts` reads to compare only like with like (decision 3). The flag is in each result, not the folder, so a result an older run left behind still says how it ran.
   - What this still isn't is the app's exact output: the renderer's minified bundle, and electron-vite's own plugins. That matters far less than the runner's getters.

## Consequences

- A PR that makes the history, a commit, an export, the preview's build or Site Check more than 20% slower fails CI, whatever runner it lands on. A slowdown spread over several PRs, each under 20%, passes. The nightly run's printed medians show that drift.
- The job takes two installs and four runs, about 10 minutes. It runs only when measured code changes.
- **The spread, measured on CI before relying on the gate.** Three "Run workflow" runs on 7 Nov 2026 (42397545174, 42398191584, 42399753720) compared a commit with itself, on three different runners:

  | Benchmark            | Each round's ratio, all three runs |
  | -------------------- | ---------------------------------- |
  | autosave-commit      | ×0.97 to ×1.12                     |
  | export-full          | ×0.86 to ×1.07                     |
  | history-jump         | ×0.98 to ×1.00                     |
  | history-keystroke    | ×0.96 to ×1.06                     |
  | history-undo-redo    | ×0.98 to ×1.02                     |
  | preview-page         | ×0.98 to ×1.02                     |
  | preview-theme-colour | ×0.95 to ×1.01                     |
  | site-check-publish   | ×0.96 to ×1.05                     |
  - No round went past ×1.12, and no benchmark past ×1.07 in both rounds of a run. That leaves the 20% threshold with room in every case, so `bench/thresholds.json` gave none more. Since 24 Dec 2026 it gives two of Site Check's rules, `outdatedYear` and `unusedCssRules`, a floor of 0.5 ms in place of 0.1: each failed once on a PR that didn't change the rule's code (#2798). Until that issue's fix removes the entries, `unusedCssRules` can be more than twice as slow, and `outdatedYear` up to about ×1.8, before CI fails. Since 25 Dec 2026 two more have a floor of 1 ms, `buyButtonLinks` and `externalResources`, which both ran about twice as slow in one run, and since 26 Dec 2026 so do `missingImages` and `notes`, which failed the same way. #2791 has since made all four faster, so until the fix a slowdown has to be large before CI fails: about ×6 for `missingImages`, `buyButtonLinks` and `externalResources`, and ×10 for `notes`. `site-check-publish`, the whole check, wouldn't show one either.
  - Between runners, the same commit's absolute times differed by up to 25%: the export's best median was 128 ms on one and 161 ms on another. That is why the base and the head run on one runner.
- A benchmark new in a PR has no baseline, so it can't fail until it is on `main`.
- **Bundled, the benchmarks time less (#2226).** The runner's getters are gone, so each benchmark is faster than before. The PR that brought the bundling wasn't gated on its own run, as its base predated it (decision 3). After the change merged, three "Run workflow" runs measure the bundled spread again, and the table above gets a second column. If any round goes past ×1.12, `bench/thresholds.json` is reconsidered, in the same PR as the new column.
- A benchmark that reaches a native package, or a package that reads its files from its own path, adds it to `build.ts`'s external list, with a comment saying why.
- **Bundled against unbundled, every benchmark (16 Dec 2026, one machine, two interleaved rounds, each side's best median):**

  | Benchmark                         | Unbundled   | Bundled    | Ratio          |
  | --------------------------------- | ----------- | ---------- | -------------- |
  | autosave-commit                   | 11.6 ms     | 9.6 ms     | ×0.82          |
  | export-full                       | 929 ms      | 350 ms     | ×0.38          |
  | history-jump                      | 3.47 ms     | 3.26 ms    | ×0.94          |
  | history-keystroke                 | 0.063 ms    | 0.058 ms   | ×0.92          |
  | history-undo-redo                 | 0.074 ms    | 0.069 ms   | ×0.93          |
  | preview-page                      | 137 ms      | 119 ms     | ×0.87          |
  | preview-theme-colour              | 108 ms      | 111 ms     | ×1.03          |
  | site-check-publish                | 117 ms      | 52 ms      | ×0.45          |
  | Site Check's rules over 1 ms (23) | 1.6–17.7 ms | 0.8–9.9 ms | ×0.25 to ×0.72 |
  | theme-contrast-whole-palette      | 16.8 ms     | 15.3 ms    | ×0.91          |
  - All 50 ran bundled, and none came out near nothing, as a body shaken empty would.
  - **The export's ×0.38 is mostly React's production build,** which the app ships (since #2539 for the export worker) and vitest doesn't load. Bundled with React's development build instead, it took 799 ms. On CI's runner the speed-up was smaller: ×0.78 (run 49785862568, 16 Dec 2026).
  - **Site Check's ×0.25 to ×0.72** is the runner's getters in its walks (#2218).
  - Benchmarks under 0.05 ms move by more than that with noise alone, so they aren't in the table.
- Results stay out of git (`bench/results/` is ignored).

### Alternatives

- **A baseline committed from one CI run, as Vitest's guide suggests.** Runner speed would fail PRs.
- **A baseline from the last nightly run, as an artifact.** It has the same problem, plus a store to keep.
- **Vitest's `experimental.viteModuleRunner: false`, rather than bundling (#2226).** Node's own loader would run the source without the runner's getters, but it can't strip JSX, so the site components' `.tsx` files would need a load hook of their own. It's experimental, `NODE_ENV` would need setting another way, and separate modules are further from what ships than a bundle.
- **`pnpm e2e:perf` in every PR's CI.** ADR 0007 measured its noise. The whole app, end to end, varies too much between runs to gate at 20%.
