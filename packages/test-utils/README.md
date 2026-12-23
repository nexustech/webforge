# @webforge/test-utils

Shared test fixtures (sample sites, one `.wforge` file per released format version) and helpers.

Import it by an entry point, never its internal files. Only tests and `e2e/` may import it (`test-utils-only-in-tests` in `.dependency-cruiser.mjs`), and stories only its DOM-only `cut-off` entry (`test-utils-in-stories-dom-only`).

## `@webforge/test-utils`: fixtures, and helpers without Vitest

Playwright's E2E imports this entry too, so it never loads Vitest (#539).

- **Sites:** `sampleSite()`, a two-page `SiteSnapshot` (Header, Hero with photo, text, FAQ, About page, Footer) for the pipeline's and the export's tests. `heroPhoto()` is its photo (`fixtures/media/hero.jpg`, 1600×1000, generated, no rights issues), and `priceList()` its PDF price list, linked from the About page (1.28).
- **Large pages:** `largePage({ sections?, questions? })`, 225 nodes by default, for performance checks (ADR 0004 U7), and `countNodes(page)`.
- **Released files:** `copyWforgeFixture(version, dir)` copies the `.wforge` of a released format version, so a test can open and migrate it; one exists per version and none is ever deleted (standards §5, §10).
- **Imported documents:** `zipArchive(entries)`, `minimalDocx()` and `oleFile(classId)`, for import's tests.
- **Exported markup:** `headingSkips(html)`, each heading that skips a level (#1922), and `imagesWithoutSrc(html)` (#1924). A test expects an empty list, and sees any it finds.
- **Accessibility and wording:** `describedText(element)`, what a screen reader reads after a control's name (#1677), and `notTitleCase(label)`, the first word that breaks T5's Title Case (#1457).
- **Child processes and threads:** `TYPESCRIPT_HOOK`, the URL of a module hook that lets plain Node run the repository's TypeScript, for a process or a worker thread a test starts (`--import`).

## `@webforge/test-utils/vitest`: helpers that run in Vitest

- `tempDirFactory(prefix?)`: call it at the top of a file or `describe`. Each call of what it gives makes a fresh temporary folder, removed after its test. Make it before the file's own `afterEach` that closes what's in a folder: after-hooks run in reverse order (`sequence.hooks` is pinned to `stack`, #1977).
- `tempDirForFile(prefix?)`: one folder for a whole file or `describe`, removed once its tests have run (#1977).
- `TEST_DIR_REMOVAL`: the removal options both use, retried as Windows can refuse a moment (#1353).
- `scaledTestTimeout(ms)`: a test's own timeout, set for CI's runners and scaled to the run's workers (ADR 0014). Re-exported from `@webforge/test-run`, which a package below the engine takes instead.
- `reactCompiled()`: whether this run's code went through the React Compiler, as the app's does.

## `@webforge/test-utils/renderer`: the renderer's test kit

`createFakeEngine({ unstyled? })`, a canvas engine for the renderer's tests (B6), and `scaledTestTimeout`. The app's own fixtures are in `apps/desktop/src/renderer/testing/` ([docs/extending.md](../../docs/extending.md)).

## `@webforge/test-utils/netlify`: a stand-in for Netlify's API

`fakeNetlify({ addressOf? })`, in memory, given to the publisher as its `fetch`, with `FAKE_TOKEN` and `FAKE_CLIENT_ID`. Publish's tests call it, and e2e's mock Netlify answers HTTP with it (#70).

## `@webforge/test-utils/sftp`: a local SFTP server

`startSftpServer({ user, password, publicKey? })` listens on `127.0.0.1` with a `site` folder to publish to, nothing above it reachable, and gives its `port`, `site`, `hostPublicKey` and `stop()`. `readableKeyPair({ passphrase? })` makes every test's ed25519 key, again when ssh2 makes one it can't read back (#588, #901). Publish's tests and the E2E suite share it (#1977).

## `@webforge/test-utils/sources`: what a test scans (Node only)

`sourcesMatching(root, pattern, pathspecs, { fixed? })` finds the files under `root` with a line matching `pattern`, with one `git grep` over tracked and untracked files, and gives each with its text. A test that scans a package's source uses it instead of reading every file, which ran past the time limit in loaded runs (#1566, #1569). `isTestOrStory(path)` tells tests and stories apart from the code.

## `@webforge/test-utils/cut-off`: what of a toolbar is cut off (DOM only)

`cutOffIn(bar)` gives the toolbar's content width when it's wider than the toolbar, then the name of each `button`, `select` or `input` past its edges: empty when nothing is cut (#2729). A story's play calls it on the element; an E2E spec passes it to `locator.evaluate(cutOffIn)`. Playwright sends its source to the page, so it has no imports and calls nothing outside itself. It's the one entry a story may import.

## Boundaries

- Test-only: never imported by production code.
