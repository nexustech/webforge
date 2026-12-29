# 0014. Time in tests, on a busy machine

- Status: Accepted
- Date: 2026-10-27
- Related: #446, #489, #526, #945, [standards §5](../../spec/03-engineering-standards.md#test-conventions), [ADR 0007](0007-large-page-performance.md), [ADR 0013](0013-store-gate.md) (R13, R15)

## Context

Tests checked time in three ways, and all three failed when the machine ran other work beside them (another worktree's checks, an install, three streams at once), on `main` as well as on branches. On CI, #489 failed an unrelated PR's merge on the Windows runner.

- **Budgets from the spec.** "A site opens in under 3 s" (spec/02, F-SITE-1) was checked in every run as wall time, from the Create click to the hero on the canvas (`templates.spec.ts`, `start-screen.spec.ts`).
  - Under load it took 3.0–5.1 s.
  - With nothing else of ours running, on a machine other sessions keep near 50% busy, the Café template still took 2.8–3.1 s.
  - The work it does was steady all the while: 6.5–6.9 CPU-seconds across Webforge's processes, within about 5%.
- **Waits.** Playwright's 5 s `expect` timeout ran out before a template's heading showed on CI's Windows runner, and the spell checker's 15 s poll ran out on a busy machine (#446).
- **Unit test timeouts.** Under `pnpm check`, the App, edit-panel and store-gate tests went past their timeouts (#446). The store-gate property test waited on real timers: 60 runs of up to 12 works.

Re-running a failed job hides all three, and each makes the next failure harder to read.

## Decision

1. **Measure the work where a clock isn't the point.**
   - ADR 0013 measures the main thread's CPU time, and R15 checks that nothing is read or encoded. Neither slows down with the machine.
   - The store-gate property test holds each piece of work for a few turns of the microtask queue rather than 0–3 ms of real time. It checks the gate's order and exclusion with no clock in it.
2. **Opening a site is checked in every run by its CPU time, with a loose wall-clock backstop** (`e2e/app/budget.ts`).
   - **What is measured:** `measureWork(app)` takes each process's `cumulativeCPUUsage` (Electron's `app.getAppMetrics()`) just before Create, and again once the hero shows. A process that starts in between, such as the export worker, counts from 0. One that exits in between is lost, so the count can only come out low.
   - **The check:** `expectWorkWithin(work, OPEN_BUDGET, what)` checks the CPU budget, then the backstop, and prints both in the report and the log, with each kind of process's share (the canvas's tab, the browser process, the GPU process, each utility process by its service name), so a rise says where it is (#945).
   - **The CPU budget** is about 30% over the most CI's runners measured for any opening, per platform. CPU-seconds scale with clock speed, and the runners differ.
     - **CI** (`CI=true`): Linux 4.4, Windows 5.4, macOS 7.3 CPU-s (#526, 27 Oct 2026; macOS re-measured by #1052, 14 Nov 2026, below). They're set from every E2E job of 26 and 27 Oct, on `main` and on PRs, every attempt included: 31 runs per platform, about 300 openings each (six templates, a template from the start screen, Personal / CV and the example).

       | Platform | Openings | CPU-s: least, median, most | Wall: median, slowest |
       | -------- | -------- | -------------------------- | --------------------- |
       | Linux    | 306      | 1.34, 2.34, 3.34           | 1.0 s, 1.6 s          |
       | Windows  | 297      | 1.64, 2.53, 4.16           | 1.4 s, 7.8 s          |
       | macOS    | 315      | 1.15, 1.92, 3.51           | 1.0 s, 2.6 s          |

     - **The budgets are the most plus 30%.** The first budgets came from two runs (27 Oct: Linux 1.75–3.31, Windows 1.64–2.85, macOS 1.36–3.26) and failed three unrelated PRs on Windows the same day (#522 at 3.92 CPU-s, #538 at 4.00–4.16, and #520's 7.8 s wall).
     - **What a job costs depends on the runner it gets, not on the day's changes.** The Windows jobs' median openings stayed within 1.9–2.9 CPU-s from the first run to the last, before and after the Appearance group, the text marks, the hover row, section backgrounds and Site Check merged, with two exceptions.
       - Those two jobs had the costliest openings, all nine of them dearer: #522's (median 2.98, most 3.92) and #538's second attempt (median 3.29, most 4.16).
       - #538's third attempt, the same commit, cost a median 2.74, most 3.04.
       - GitHub's runners don't all have the same processors, so the same work costs a different number of CPU-seconds from job to job.
     - **A slow runner gets a larger budget** (#677, 31 Oct 2026). On one macOS job all nine openings cost 5.5–7.5 CPU-s, over the 4.6 budget, with nothing changed.
       - So each worker times a fixed piece of work in Webforge's main process once its first opening is measured (`calibrate`: reading and writing a JSON document of 20,000 records 40 times, the quickest of three tries). It times that thread only, with `process.threadCpuUsage()`: the process's other threads may still be saving the new site, and their work would make the runner look slow.
       - A runner slower at it than the slowest of CI's usual ones (`CI_CALIBRATION_SECONDS`: Linux 0.18, Windows 0.19, macOS 0.22 CPU-s) gets a CPU budget that much larger, at most twice; the others keep CI's. Each `[work]` line shows the factor and the calibration.
       - Opening costs follow it. Over 18 E2E jobs on 31 Oct (about 1,100 openings), one Linux runner calibrated at 0.25 and opened each template in a median 3.1 CPU-s, where Linux runners at 0.125–0.18 took 1.9–2.3. With the openings repeated 20 times on every platform, none went over.
       - An opening three times costlier still fails on a slow runner, since its cost grows as its budget does: the budgets are about twice a usual opening. With twice an opening's work added to every opening, all 27 timed openings failed, on every platform.
       - **A miss is judged again** (#1466, 26 Nov 2026). On CI, an opening over its CPU budget calibrates again at once (`openBudget(app, { fresh: true })`) and is judged against the budget for the runner as it is then. A Linux runner had slowed to about 1.75 times its own calibration mid-job: every process of four template openings cost that much more, so they went 2–24% over, and passed on a re-run. Divided by their run's calibration, openings over 16 Linux runs cost 15.6–19.9 times it, and those four 32.1. The worker's calibration stays as it was for its later openings, and the second budget is capped by `MAX_RUNNER_FACTOR` as the first is. Both budgets and both verdicts go in the `[work]` line, and a miss against the second fails, so it can't hide a regression: one costs more at either calibration. Off CI the budget doesn't follow the calibration, so no second verdict is given there.
     - **Locally:** three times CI's, or `WEBFORGE_E2E_CPU_SCALE` times. A development machine cost 2–3 times as much: 5.3–7.8 CPU-s on Windows. Its canvas is drawn on a larger, high-DPI screen (more pixels to raster and composite), and it shares its CPU with other work, whose switching costs our processes CPU time too.
     - **A miss** says which budget applied, CI's or the local one, with what was measured.
   - **The backstop** (`CI_OPEN_WALL_BACKSTOP_MS`) catches what costs time but no CPU: an added timer, a lost event, IPC round trips in series. On CI it is at least twice the slowest opening measured, and never under 6 s, twice the target:
     - Linux and macOS: 6 s (slowest 1.6 and 2.6 s);
     - Windows: 30 s, which is `OPEN_WAIT`, so on Windows it catches a hang only, and the median of a spec's openings a wait added to each (see Consequences). Windows' runners stall now and then without spending more CPU:
       - #515's 6.6 s and #520's 7.8 s openings cost 2.1 and 2.7 CPU-s, well within the CPU budget, and the first backstop of 16 s allowed for them.
       - On 28 Oct 2026 a Café opening took 21.5 s at 2.26 CPU-s (#561). In the same hour, the unit test that makes the same site without Electron took 18.3 s, where it takes 0.3–1.8 s.
       - Twice that is past `OPEN_WAIT`. An added wait still fails on Linux and macOS, which run the same code.
       - **Making a site from a template didn't get slower** (#561). Across every Windows E2E job of 26–28 Oct, the Café opening's median was 1.38 s and 2.54 CPU-s before 2.29's templates merged (48 openings), and 1.35 s and 2.43 CPU-s after (21). The unit test's median was 0.57 s before and 0.55 s after (95 runs).
     - Locally it is 12 s, or CI's for the platform if more: openings took up to 8.4 s on a development machine under load.
   - **If a platform's Electron gives no `cumulativeCPUUsage`** (it is optional in Electron's types), the test fails and says so. It never skips.
   - **Nothing is retried.**
3. **The 3 s is the product's target, checked where it means something:** `pnpm e2e:perf` (ADR 0007) opens each template on a quiet machine, three times, each in a freshly launched app, and checks the median against 3 s (#1621), keeping the times in `e2e/perf-results/open-site.json`. Since 27 Dec 2026 (#2992) a cold start with a site is held to 3 s there too, so CI's Windows run fails on it: at night, from Run workflow and on the release pull request, never on another pull request.
4. **Waits are generous, so a slow run fails on its budget, never on a wait.**
   - What a timed operation shows is waited for up to `OPEN_WAIT` (30 s).
   - Work the system does in its own time, such as the spell checker, is waited for up to `BACKGROUND_WAIT` (45 s), in tests marked `test.slow()`.
   - **Every other check waits `OPEN_WAIT` too** (#3099, 29 Dec 2026), set once as `expect.timeout` in the Playwright configs, where it was Playwright's 5 s. A step stalls now and then on a runner that is otherwise as quick as ever. A stories' check waits 15 s: a story opens no window and saves nothing.
   - Closing with nothing to save was timed against the save request's 5 s timeout. Under load, closing can also wait on the store gate (ADR 0013), behind a backup on a busy disk, and took 6–13 s with the request answered at once. The unit tests check that the start screen answers and that the window closes on the answer, so the E2E test no longer times the close.
5. **Unit test timeouts scale to the run's workers** (`vitest.load.ts`).
   - **A test or a hook has 60 s, and a wait in one 10 s** (`HUNG_MS` and `WAIT_MS`; #3099, 29 Dec 2026). Until then a test had Vitest's 5 s, or 15 s in the app and the editor UI and 30 s in storage. One that takes 0.1 s once took 17 s on CI with nothing wrong in it (#1546): a limit says a test has hung, not how fast it should be.
   - They're set for CI's runners, where `pnpm test` runs 2 workers (4 vCPUs, `maxWorkers: "50%"`). A run with more workers gives each test as much more time: `workers / 2`, never less than 1. So on a 12-thread machine (6 workers) they are three times as long as on CI.
   - **Where it applies:** every workspace, each in its own `vitest.config.ts`, which spreads `SCALED_TIMEOUTS` from `vitest.load.ts`: the limits above, scaled, and the scale for a test that sets its own.
   - **Everywhere since #1505 (6 Dec 2026):** until then a package without a config of its own kept Vitest's unscaled 5 s, and model's property test timed out in a loaded `pnpm check`. Vitest won't run an inline project beside directory projects with different `maxWorkers`, so the root config can't set them: each workspace's config does.
   - **A test that sets a longer timeout** scales it with `scaledTestTimeout()`, from `@webforge/test-run`, which `@webforge/test-utils/vitest` re-exports (#2467). It's a package of its own that takes nothing of ours, so that a package below the engine can take it: `@webforge/test-utils` builds on the engine, and themes, model or engine taking it makes a loop turbo refuses (PR 2465). A dependency rule (`test-run-is-a-leaf`) keeps it that way.
6. **A shorter limit says why** (#3099, 29 Dec 2026; the product owner agreed it, from #3027's investigation of the tests that fail now and then).
   - `shortLimit(ms, reason)`, from `@webforge/test-run/limits` (which imports nothing, so Playwright's tests take it) or `@webforge/test-utils/vitest`, is the one way to write a limit under 60 s for a test, a group or a hook, 30 s for a wait in the app's and the exported site's tests, or 10 s for one in a unit test. Checks that share a reason share a named wait: `TRY_WAIT`, one try in a loop that tries again, and `LOOK_WAIT`, a look at what shows now (`e2e/app/budget.ts`).
   - **Good reasons:** the wait must end before something else does (the test's own limit, a notice that closes by itself), nothing happening is an answer and is waited out, or the speed is what's checked.
   - `tools/src/short-limits.test.ts` holds it: it reads every test's syntax and refuses a short limit without a reason, one it can't work out, and a unit test's own limit that isn't scaled. It can't see a loop written by hand with a deadline, a fixed pause followed by one look, or a small number passed to a helper that has given its reason.
   - **A check that something happens at once compares with the wait it should have skipped,** not with a small number: a reply cancelled "at once" is one that ends before the 30 s it would otherwise have waited.
   - **Left out:** `e2e/perf` and `bench`. A budget there is what's measured, not a wait.
7. **A part of CI's E2E stops after 10 failed tests** (`maxFailures`, #3099): with a minute for each, a badly broken pull request would run out of the part's time with most of its report unwritten.

## Consequences

- **Every run catches the opening doing more work, or waiting longer,** whatever else the machine runs. Whether it opens in 3 s is a question for a quiet machine: answer it with `pnpm e2e:perf` before a release, and after work that touches opening a site.
- **The CPU budget follows CI's runners.** If a platform's runners get much slower or faster, re-measure from the `[work]` lines of every E2E job over a day or two, every attempt included (a re-run job's first attempt is only in `actions/runs/<id>/attempts/<n>/jobs`), and set its budget again at the most plus 30%, and `CI_CALIBRATION_SECONDS` at the most the usual runners' calibrations took. One or two runs aren't enough (#526). A developer whose machine needs more than three times CI's sets `WEBFORGE_E2E_CPU_SCALE`.
- **Work started during an opening counts in it, and that's what the budget is for** (#945, 11 Nov 2026).
  - **What happened:** openings cost about twice as much on CI from 10 Nov (Linux's nightly 1.6–1.95 CPU-s on 9 Nov, 3.8–4.1 on 10 Nov), and macOS went over its 4.6 sixteen times on 10 and 11 Nov, never before. Its runners' calibration was as usual, so the slow-runner allowance rightly didn't move.
  - **Where it was,** measured locally against `main` of 9 Nov (89171021), each template opened twice, by process:

    | Build     | The canvas's tab | The styles worker | All     | Wall      |
    | --------- | ---------------- | ----------------- | ------- | --------- |
    | 9 Nov     | 1.6–2.1          | 0.8–1.2           | 3.5–5.0 | 1.6–2.0 s |
    | 11 Nov    | 2.6–3.4          | 0.5–1.8           | 4.6–6.8 | 2.0–2.5 s |
    | With #945 | 1.9–2.7          | 1.2–1.4           | 4.6–5.6 | 1.8–2.1 s |
    - **The tab, from #905:** the start screen no longer loads the editor's code (#896), so opening a site from it, which reloads the window, compiled the editor's 5 MB chunk inside the opening. Before, the start screen had compiled it before it showed, and the reloaded window compiled it again for much less.
    - **The styles worker, from #904:** the canvas asks for its shown page's classes, then for the whole site's (#895). Each compile prepared a Tailwind compiler afresh, about as costly as the whole compile, so the second doubled the worker's work.
    - **Not #902:** its worker starts early only when the app opens with a site, never on the start screen the timed openings start from.
  - **What was done, without changing the budgets or what is measured:**
    - **Waste removed:** the canvas's worker keeps its Tailwind compiler between jobs (`createStyleCompiler`), from the moment it starts preparing it, so the whole site's compile, asked for while the shown page's is prepared, reuses it.
    - **Work moved out of the opening, for the person too:** the start screen loads the editor's code once it has drawn and the window is idle (`preloadEditorWhenIdle`), so it still draws without it (#896), and a site opened from it finds it compiled. It shows about 0.4 s sooner locally.
  - **What's left, and expected:** about 0.5 CPU-s over 9 Nov locally (all 4.6–5.6 against 3.5–5.0). The worker still builds twice, on one compiler (1.2–1.4 against 0.8–1.2), and the canvas applies a second stylesheet. That's #904's price for showing a large site's first styles sooner. On CI, macOS's openings took 2.37–3.04 CPU-s, inside what #526 measured (1.15–3.51).
  - **Not re-measured:** the budgets stay #526's. If CI's openings stay above #526's most after this, re-measure them as Consequences above says, and record it here.
- **macOS re-measured** (#1052, 14 Nov 2026). Its openings stayed above #526's most after #945, and the 4.6 budget failed about one CI run in ten: on `main`'s nightly on 14 Nov, and on PRs whose changes couldn't touch opening.
  - **Measured:** the `[work]` lines of every macOS E2E job of 13 and 14 Nov, every attempt included: 126 jobs, 1,125 openings.

    | Openings | CPU-s: least, median, 90th percentile, most | Most, a slow runner's allowance taken out |
    | -------- | ------------------------------------------- | ----------------------------------------- |
    | 1,125    | 1.23, 2.59, 3.67, 6.14                      | 5.61                                      |

  - **Where the misses were:** 11 openings over budget, in 7 jobs, each on a runner whose openings all cost more: those jobs' medians were 3.6–4.7 CPU-s, against 2.59 over all jobs. In the dearest openings every process cost about twice its median, not one of them: the canvas's tab 2.2–3.1 (median 1.25), the styles worker 1.1–1.4 (0.66), the browser process 0.8–1.1 (0.45) and the GPU process 0.4–0.7 (0.21). Their calibration was as usual, 0.125–0.216 CPU-s, so the slow-runner allowance didn't apply: whatever makes these runners slow, the main process's JSON work doesn't show it.
  - **What the rise since #526 is:** the median opening went from 1.92 to 2.59 CPU-s, about what #945 left as expected (#904's second compile and stylesheet).
  - **The macOS budget is now 7.3 CPU-s,** 5.61 plus 30%, as Consequences above says to set it. Linux's and Windows' stay #526's: the misses #1052 found were all on macOS.
  - **What it still catches:** an opening twice as costly fails on nearly every runner as slow as those 7 jobs' (their medians, doubled, are 7.2–9.5), and one three times as costly on a usual runner (2.59 × 3 = 7.8). A smaller rise on a usual runner needs `pnpm e2e:perf`, as before.
- **A real hang still fails, just later:** a wait after up to 45 s, a unit test after its scaled timeout.
- **On Windows, each opening's wall time is checked for hangs only** (#561), so a wait in a Windows-only branch of the open path (a retry with a delay after `EBUSY`, say) gets past it: Linux and macOS never run that branch.
  - **The median of templates.spec's openings catches it instead** (#569, `expectMedianWithin` in its `afterAll`).
  - On CI the median may take 6 s (`CI_OPEN_MEDIAN_MS`), twice the 3 s target as Linux's and macOS's backstops. Locally it is the local backstop.
  - One stall doesn't move a median. Windows' usual median was 1.36 s, and its slowest 3.85 s, in a job whose every opening was slow (69 jobs, 26–28 Oct 2026).
  - It catches a wait of about 5 s added to every opening. A shorter one still needs code review.
- **A hang takes longer to fail** (#3099): a minute for a unit test on CI rather than 5 to 30 s, and 30 s for a wait rather than 5 s. Only a failing test waits that long.
- **A new check of time picks one of these:** measure the work (best), a CPU budget with a wall-clock backstop, a unit test of the logic a time stood in for, or a generous wait. A bare `expect(Date.now() - started).toBeLessThan(…)` with a target from the spec is what this replaces.
