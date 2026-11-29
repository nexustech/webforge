# @webforge/test-utils

Shared test fixtures (sample sites, one `.wforge` file per released format version) and helpers.

Fixtures:

- `sampleSite()`: a two-page `SiteSnapshot` (Header, Hero with photo, text, FAQ, About page, Footer) for pipeline and export tests.
- `heroPhoto()`: the fixture JPEG in `fixtures/media/hero.jpg` (1600×1000, generated, no rights issues).

**Status:** first fixtures (Phase 0 export spike).

## Public API

`src/index.ts` is the only entry point; import the package as `@webforge/test-utils`, never its internal files.

- `sampleSite()`, `heroPhoto()`: see above.
- `describedText(element)`: what a screen reader reads after a control's name, from its `aria-describedby` and `aria-description`. For a greyed-out control's reason (#1677).
- `notTitleCase(label)`: the first word of a menu item's, dialog title's or button's name that breaks T5's Title Case (`research/product/01-terminology.md`), or `undefined`. A note after a colon is left alone. The sheet of shortcuts' unit test and the command box's E2E check use it (#1457).
- `tempDirFactory(prefix?)`: call it in a test file; each call of the returned function makes a fresh temporary folder, deleted after the test.
- `@webforge/test-utils/sources` (Node only, a subpath of its own): `sourcesMatching(root, pattern, pathspecs, { fixed? })` finds the source files under `root` with a line matching `pattern`, with one `git grep` over tracked and untracked files, and gives each with its text. A test that scans a package's source uses it instead of reading every file, which ran past the time limit in loaded runs (#1566, #1569). `isTestOrStory(path)` tells tests and stories apart from the code.

## Boundaries

- Test-only: never imported by production code.
