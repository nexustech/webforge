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
   - Then three rounds run: base, head, three times over (two until #2798).
   - `tools/src/compare-bench.ts` fails a benchmark only when the head is **more than 20% slower in every round, and at its best** (each side's best round). So one lucky-fast base run, or a drift between runs minutes apart, can't fail CI alone (coordinator's review, 7 Nov 2026). A difference under 0.05 ms never counts. (It was 0.1 ms while the median was judged. #2791 then brought many of Site Check's rules to 0.1 to 0.2 ms, where that let one get up to twice as slow. The five same-code jobs under _Consequences_ ran with 0.05 ms, and none failed.)
   - **What it compares is each run's fastest sample, not its median (#2798).** From 23 to 26 Dec 2026 the median failed six of Site Check's rules on four PRs whose code didn't reach them.
     - **Why:** a rule under about 1 ms is measured for some 15 ms, and its speed isn't steady over that time. Timed for 1.25 s in twelve processes (run 51935061502), the same code ran in stretches of up to 600 ms about a sixth slower, with no garbage collection to explain them, and V8 settled some rules at speeds over a quarter apart from one process to the next. The median shows whichever speed most of its 30 samples met.
     - **Why three rounds:** `outdatedYear` once ran slowly in both rounds from its first sample to its last. No reading of those two rounds passes it; another process does. Timing each rule for longer was tried on those figures and didn't help: it narrowed the spread on one runner and widened it on the other.
     - **What it changed,** on the logs of 40 jobs whose head and base ran at the same speed (887 comparisons of a rule over 0.25 ms). The last three columns multiply the head's recorded times. The jobs had two rounds, so the third is drawn from the same job's four figures for that rule:

       | Judged by                               | False failures | ×1.3 slower is caught | ×1.5  | ×2    |
       | --------------------------------------- | -------------- | --------------------- | ----- | ----- |
       | Median, two rounds (before)             | 6              | 76.4%                 | 96.7% | 98.6% |
       | Fastest sample, two rounds              | 1              | 79.3%                 | 99.4% | 99.9% |
       | Fastest sample, three rounds            | 0.2 expected   | 75.7%                 | 99.0% | 99.8% |
       | The same, with a floor of 0.05 ms (now) | 0.2 expected   | 92.8%                 | 99.2% | 99.8% |
     - **What the fastest sample can't see** is work that only some of a benchmark's runs do, as SQLite's now and then in `autosave-commit`. So the table shows the medians too, and one over its limit in every round, while its fastest sample isn't, puts a warning on the run's page. It doesn't fail the job.
     - A result without its fastest sample fails the job, naming the file.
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
- The job takes two installs and six runs, about 4 to 5 minutes. It runs only when measured code changes.
- **The spread, measured on CI at the gate's own terms (26 Dec 2026, #2798).** One "Run workflow" run (51937362529) compared a commit with itself in five jobs, each on a runner of its own, three rounds each:

  | Benchmark                       | A round's ratio, fastest samples | Medians        | The most it was slower in every round of a job |
  | ------------------------------- | -------------------------------- | -------------- | ---------------------------------------------- |
  | autosave-commit                 | ×0.90 to ×1.05                   | ×0.88 to ×1.04 | ×0.97                                          |
  | export-full                     | ×0.90 to ×1.04                   | ×0.90 to ×1.08 | ×0.99                                          |
  | history-jump                    | ×0.96 to ×1.04                   | ×0.98 to ×1.05 | ×1.00                                          |
  | history-keystroke               | ×0.97 to ×1.04                   | ×0.97 to ×1.04 | ×1.00                                          |
  | history-undo-redo               | ×0.98 to ×1.04                   | ×0.99 to ×1.04 | ×1.01                                          |
  | preview-page                    | ×0.97 to ×1.04                   | ×0.96 to ×1.05 | ×1.01                                          |
  | preview-theme-colour            | ×0.99 to ×1.05                   | ×0.98 to ×1.05 | ×1.00                                          |
  | site-check-publish              | ×0.97 to ×1.03                   | ×0.99 to ×1.05 | ×1.00                                          |
  | Site Check's rules over 0.05 ms | ×0.78 to ×1.31                   | ×0.73 to ×1.49 | ×1.03                                          |
  | theme-contrast-whole-palette    | ×0.98 to ×1.02                   | ×0.98 to ×1.03 | ×1.00                                          |
  - The ×1.31 is one round of `outdatedYear`. It is why there are three rounds: the job's other rounds didn't all repeat it. So `bench/thresholds.json` gives no benchmark more room.
  - Between runners, the same commit's absolute times differed by up to twice: the export's best was 71 ms on one and 137 ms on another. That is why the base and the head run on one runner.
- A benchmark new in a PR has no baseline, so it can't fail until it is on `main`.
- **Bundled, the benchmarks time less (#2226).** The runner's getters are gone, so each benchmark is faster than before. The PR that brought the bundling wasn't gated on its own run, as its base predated it (decision 3). The spread above is the bundled one.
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
