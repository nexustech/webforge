# 0016. Site Check's rules run in the renderer, from their own package

- Status: Accepted
- Date: 2026-10-27
- Related: #64 (3.6), F-CHK-1, X5, [architecture §2 and §7](../../spec/01-architecture.md), [ADR 0005](0005-export-pipeline-spike.md)

## Context

The architecture put Site Check in the pipeline: rules in `packages/pipeline`, run in the build worker as `Pipeline.check(snapshot, mode)`, as step 2 of an export.

Site Check is also a panel that is live: it updates as the person edits, and a finding jumps to its element and offers a _Fix_. Two things stood in the way of the worker:

- **The renderer can't reach the pipeline.** It never imports the packages that run in the main process or a worker (R16, `renderer-no-node-packages`). The pipeline also uses Node's `crypto`.
- **Each check would cost a round trip.** It would serialize the whole site, cross two processes and come back, on every pause in typing. Yet the rules only read the site document: links, names, alt text, theme colours, Media's sizes. None of them needs the rendered HTML, images or the disk.

## Decision

- **A package of its own:** `packages/site-check`, framework-free like the other core packages. It holds the rule registry and `checkSite(input, mode, ignored)`.
  - It reads the site document and the components as data (`@webforge/site-components/catalogue-data`, as `packages/commands` does), and the theme's contrast from `@webforge/themes`.
  - It never reads the components, the canvas engine or the editor.
- **It runs in the renderer:**
  - the panel checks the site at once, then again once it has been unchanged for 400 ms;
  - **a recheck runs in the renderer's idle time** (`requestIdleCallback`), as many rules as an idle period has room for and at least one, so no rule runs while the person types or a frame is due. A rule whose work grows with the site's colours gives its work in pieces (`CheckRule.steps`, #3072): _Colour contrast_ does a text at a time, and a recheck goes on with it in the next idle period. A window with no idle period for a second runs what's left in turns of 12 ms, giving way between them, so a busy one shows the report in about a second rather than a rule a second (#1207), and still answers (#3072). A change while it runs starts it again. _Ignore_ filters the latest findings again without running the rules;
  - File → Export runs `checkSite(…, "export")` before anything else, and stops on a _Must fix_.
- **Words live in the app.** Findings carry a rule id, a stable key, a place (an element, a menu item, a page, Media, the theme or the web address) and values, never text. The panel words them from `siteCheck.*`.
- **What the person ignored is UI state**, like the editor mode. It is kept in the site file's `meta` table, through the editor-state channel, never versioned or undone.

## Consequences

- **What a check costs:** on a site of five of ADR 0007's large pages (225 elements each), as the main thread's CPU time on a development machine (27 Oct 2026):
  - every rule together, about 27 ms;
  - the costliest, _Placeholder text_, 7 ms, then _Broken links_ 4.7 and _Underlined text_ 4.0; the rest under 3.5.
  - **The aim stays a frame:** each rule within about 16 ms on a development machine, so an idle period has room for it. A rule over it is split into `steps`, each of which is held to that instead (#3072). _Colour contrast_ is the one that is: with see-through colours on every section it takes longer than a frame, as it measures each text on each device, but its longest piece after the first walk took 1.2 ms on CI's runner.
  - **No test holds that as an absolute time any more** (#2324). A unit test once held each rule to three copies of the site through JSON, timed in alternating batches on one runner. But the ratio of a rule's CPU time to a copy's moved by 20–30% between runs, and _Placeholder text_ read 2.66–2.80 copies on Windows runners, so the bound had no margin there.
  - **Each rule's time is a benchmark** (`bench/src/site-check.bench.ts`, `site-check-rule-<id>`, and `site-check-published-site` for the copy the rules share). CI's Benchmarks job fails a PR that makes one more than 20% slower than its base in every round, and by at least 0.05 ms (ADR 0022). So a rule that takes under about 0.05 ms isn't held by its benchmark: only the read count holds it.
  - **How each rule walks the site is a unit test** (`check-reads.test.ts`), counted rather than timed, so it's the same on every machine. Each rule reads a site twice the size at most 2.1 times as much, and at most 6 times for each of the site's objects and values; every rule but six that read the site's settings reads at least as many times as the site has published pages and posts. The fixture has a draft in every five pages, linked from the page before it, so the copy the rules share is a copy, and a test holds that a rule of drafts is given the site and finds the link. It catches a rule that walks the site again per page or element. The benchmark catches one that gets slower per read.
  - Two fast paths brought the costliest rules down: the model's link walk only parses strings with `href=` in them, and objects with a `kind`; _Placeholder text_ skips the tag and entity patterns for plain text.
- **The export pipeline doesn't run Site Check.**
  - The build still refuses what it can't write (`reserved-name`, R16) and warns about broken links and missing images in its report.
  - The renderer's check comes first, so those refusals show up in Site Check before an export starts.
- **Publishing (4.5) runs `checkSite(…, "publish")` in the renderer the same way.** It is stricter (X5): broken links, a missing web address, placeholder text, unconfigured forms and missing titles become _Must fix_.
  - **Amended by [ADR 0018](0018-publishing-from-a-version.md) §4:** main also runs the publish gate (`publishGate`) on the version it builds, before the worker starts. A republished version (4.6) never passes through the renderer, so the renderer's check is for the panel, and main's is the one that can't be bypassed.
- **Amended for what the finished pages weigh** (SEO-13, [#2286](https://github.com/nexustech/webforge/issues/2286), product owner, 10, 28 and 30 Dec 2026). A page's weight on a phone can only be read from a build:
  - **The worker measures, the renderer judges.** `siteWeights` (`packages/pipeline`) works out from a build's files what each page loads, and the export's and the publish's outcome carry it. _Check Page Sizes_, a button in the panel, has the worker build the site the same way and write nothing (`page-sizes`). Only sizes, page paths and titles, font names and Media ids cross to the renderer, never files.
  - **The rules are a list of their own,** `BUILT_PAGE_RULES`, run by `checkBuiltPages` over those sizes. They aren't in `SITE_CHECK_RULES`, so the live check, its benchmarks, the publish gate and the usage counts don't know them, and nothing builds the site while the person edits.
  - **They run only** when the open site is exported or published, or from the button: never for an earlier version republished or restored, which isn't the site the panel is about.
  - **The results are kept in memory** until the site closes, with the site they're of. After an edit the panel compares the two as they'd be published, without drafts, in idle time, and says when they differ. That takes a few milliseconds on a large site; working out what a build reads, which takes a tenth of a second and more, isn't done where people type. So a part no page shows, such as an unused shared section, counts as a change too; an Undo back to the same site takes that away.
- **A rule that needs the rendered site cannot be written this way.** Examples are external requests found in Custom Code's output, or an image's bytes. Such a rule would run in the worker as part of the build and report back through the export's result. 3.9's external resources may be the first.
- **Later rules join the registry** (`SITE_CHECK_RULES`), with their words in `siteCheck.rule.<id>`: forms (3.7), external resources (3.9).
