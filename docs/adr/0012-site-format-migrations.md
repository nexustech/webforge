# 0012. Every change to a stored shape bumps the site format

- Status: Accepted
- Date: 2026-10-24
- Related: #247 (R14), F2 in [project file format](../../research/stack/06-project-file-format.md), [architecture §5](../../spec/01-architecture.md), [engineering standards §5](../../spec/03-engineering-standards.md), [ADR 0003](0003-wforge-sqlite-storage.md)

## Context

A site's documents carry a `formatVersion`. `migrateSite` (`packages/model/src/migrations.ts`) runs the migration chain from the stored version up to `SITE_FORMAT_VERSION`, then validates the result with `siteDocSchema`.

1.32 changed a Section's padding from one size (`"small"`, `"medium"`, `"large"`) to a box, a spacing token per side, without bumping the format. Instead, `box.ts` read the old sizes whenever it drew a Section (`LEGACY_PADDING`). That made two migration mechanisms:

- **The chain** runs once, when a site opens, and is tested by a fixture per format.
- **Read-time tolerance** is spread over every reader of the field: the canvas, the Edit panel, the export. It stays forever, isn't tied to a format, and an old shape survives in the file until someone edits that field.

The architecture review of 23 Oct 2026 asked for one mechanism.

## Decision

1. **Any change to what a stored document may hold bumps `SITE_FORMAT_VERSION`,** with a migration step and fixtures. This includes:
   - a new required field, or a field removed or renamed;
   - a value that changes shape, e.g. a size becoming a box;
   - a value whose meaning changes, e.g. a theme name becoming tokens.

   A new optional field that older sites simply don't have needs no bump, as long as leaving it out means what older sites meant. A document's optional `size` in Media (1.28) is one: a file imported before it has no size, which means its size isn't known. Site Settings' `search.readableByAi` (3.5) is another: a site from before it has none, which means AI tools get no `llms.txt`, as before; new sites store it switched on.
2. **Readers read the current format only.** No code outside the chain accepts an old shape. A value that isn't valid in the current format reads as the field's default, as any invalid value does.
3. **Steps never change once a build with them has been released.** A shape change that slipped past a format, as 1.32's did, gets a new step: format 6 (`MIGRATIONS[5]`, `sectionPaddingBoxes`) moved `LEGACY_PADDING` into the chain, so sites already at format 5 are migrated too. Editing the format 4 → 5 step instead would have left them unmigrated.
4. **Every step has its own fixture** in `packages/model/test/fixtures/v<n>/`, holding the shape the step changes, and a test that checks the result. Fixtures are never deleted. The down-and-up property in `migrations.test.ts` has a hand-written inverse of each step: an arbitrary current site taken down to any older format must migrate back to the same site.
5. **Migrating never writes.** `ProjectStore.readSite` keeps the migrated site in memory; the first commit writes it with its changes, in one transaction (ADR 0003, decision 7).

## Consequences

- A shape change costs a step, fixtures and an inverse for the property, so it's visible in review. In exchange, readers stay simple and every old site is tested.
- The format number rises more often. That's free: it is only compared, never shown.
- An older build opens a site of a newer format read-only (`newer-format`), so a bump also stops older builds from writing shapes they don't know.
- **Copied elements go through the chain too** (#671, 1 Nov 2026). The clipboard's JSON names the site format it was copied in (`clipboardPayload`). A paste (`readClipboardPayload`) brings older elements up through the chain, refuses newer ones (_copied in a newer version of {appName}_), and takes a payload without a version as format 12, the format of every build before it, none of them released.
  - **The carrier:** the elements ride through the chain in a site holding nothing else. Their nodes are a page's content, their Media items the site's Media, and it has no theme, settings or shared sections.
  - **What that asks of every step:** it must take such a site, as every step up to format 12 does. A step that reads a part the carrier lacks must leave it absent, or build it from nothing as format 5's theme step does.
  - **The test:** `clipboard.test.ts` carries elements through the whole chain, so a new step that fails on the carrier fails it. Since 5.53 the chain starts at the floor, format 24 (see the amendment of 9 Dec 2026 below).

## Amendment, 7 Dec 2026 (ADR 0028): a site's components

- **A `components` part is added to the site file,** with each component's source, descriptor, contract version and whether it is kept ([ADR 0028](0028-custom-components.md), point 6). It is a new part, so it takes a format step, a fixture and an inverse, as point 1 requires.
- **It is not the optional value the 7 Dec 2026 ruling covers.** That ruling exempts an optional setting with a safe default from the beta's freeze. By point 1 it needs no version step, but MO-1's Animations took one (`MIGRATIONS[24]`), so that an older build says the site is from a newer version; whether a setting added during the beta should do the same isn't decided. A new part of the file is a format change, so it can't merge during the beta: it lands after v1.0, unless the product owner rules otherwise.
- **A component's contract version is not the site's format.** A component records the version of the contract it was written for. A later Webforge migrates a component from its contract version, separately from the chain.

- _23 Dec 2026 (C1, [#2159](https://github.com/nexustech/webforge/issues/2159)):_ the part is format 26 (`MIGRATIONS[25]`, `siteComponents`), with the fixture `test/fixtures/v26`. It lands before the beta (PH6-22), so the beta ships with format 26, and the floor stays at 24 (the amendment below).

## Amendment, 9 Dec 2026 (5.53, #2091): a floor before the beta

Point 4's "fixtures are never deleted" was set aside once, here. From the beta on, it stands as written.

- **The product owner's decision (7 Dec 2026):** {appName} isn't released, and only the product owner has sites from the prereleases, so the formats before the beta's protect nobody. They cost about 720 lines of steps, 1,600 lines of tests and a fixture folder each.
- **The floor is format 24** (`OLDEST_SITE_FORMAT` in `site-doc.ts`). Every step and fixture below it went: `MIGRATIONS` keeps only 24 → 25, and `test/fixtures/` only `v24` and `v25`.
  - The beta ships with format 25, so the owner's rule would put the floor there. 24 is one step more permissive, for testability (the coordinator's ruling of 9 Dec 2026, recorded on #2091). One real step keeps an older but readable site in the tests: the copy kept before a format change (#1525), the first save after a migrated read, an older paste or version, and the down-and-up property. No one's site is affected.
  - The floor moves up with the first format change after the beta, which brings its own step.
  - _23 Dec 2026 (C1, #2159):_ the `components` part (format 26) lands before the beta, so the beta ships with format 26, not 25, and `test/fixtures/` gains `v26`. The floor stays at 24: it moves only with a change after the beta. 0.6.0 and 0.7.0 open a format 26 site read-only, as from a newer version.
  - _27 Dec 2026 ([#1635](https://github.com/nexustech/webforge/issues/1635)):_ Features' new layout, _Rows_, is a new value of a field an older build would refuse, so it's format 27 (`MIGRATIONS[26]`, `featureRows`), with the fixture `test/fixtures/v27`. It too lands before the beta, which ships with format 27. The floor stays at 24.
- **Older sites are refused in words, on every path**, as `older-format` (`SiteFormatError`, `ProjectFileError` and `SiteZipError`):
  - **opening a site:** `ProjectStore` reads the stored site's format as it opens (`info.olderSiteFormat`), and the session refuses it before anything can write to it;
  - **a site ZIP:** refused as one; a version in a ZIP from before the floor is left out, as it is when a ZIP is written;
  - **a paste:** refused in words when it looks like copied elements. A payload without a version, format 12 by the rule above, is now older than the floor;
  - **Version History:** a version saved before the floor can't be shown, restored or published, and says so.
- **The message names the release to use, and what to do in it:** "In {appName} 0.6.0, open it and choose Save a Copy as ZIP…, then choose Open Site from ZIP… here" (`OLDER_SITES_RELEASE`).
  - **Why a ZIP:** 0.6.0's `siteZipEntries` writes the site and every version migrated to its format, 25, which this build opens, so the versions come too. Opening and saving in 0.6.0 isn't enough: its `ProjectStore.commit` writes the migrated site only with a real change (point 5), and Ctrl+S only flushes autosave.
  - A test opens the ZIP of a site saved at the floor's format, written with its site brought up to date.
  - A test holds the floor at or below that release's format.
- **The product owner's answers (9 Dec 2026, on #2091):** no site saved by 0.5.x or earlier needed opening and saving first ("No, nothing to keep"), and versions saved before the floor becoming unrestorable, with a message, is "acceptable". The storage format (1–3) keeps its own steps; it was out of this item's scope.
- **The repository's own old sites** were brought to format 24 first, in a commit of their own, while the steps still existed: the `.wforge` storage fixtures' sites (their storage format unchanged). Their versions keep the formats they were saved in, which hold the refusals' tests.

## Amendment, 28 Dec 2026 (#1597, #1601): format 28, two layouts for Testimonials

- **A new choice of a stored setting is a format step** (point 1): _One at a time_ (`single`) and _Wall_ (`wall`) are values of the Testimonials `variant` that an older build has no drawing for. `MIGRATIONS[27]` (`testimonialLayouts`) only raises the number, as no stored site has either, and `test/fixtures/` gains `v28`.
- **The ratings added with them need none:** a site without `rating`, `overallRating`, `ratingLine` or `dots` means what it meant before (decision 1).
- It lands before the beta, so the beta ships with format 28. The floor stays at 24.

## Amendment, 28 Dec 2026 (#2942): format 29, more in a list's items

- **A new kind of field in a component's descriptor is a format step** (point 1): the items of a list in a site's own component may have a picture, a link and rich text (`media`, `link`, `richtext`), which an older build's `listItemFieldDataSchema` refuses. Without the step it would refuse such a site as damaged, not as one from a newer version. `MIGRATIONS[28]` (`richListItems`) only raises the number, as no stored site has any, and `test/fixtures/` gains `v29`.
- It lands before the beta, so the beta ships with format 29. The floor stays at 24.

## Amendment, 30 Dec 2026 (#1634): format 30, a business that is a new app or product

- **A new choice of a stored setting is a format step** (point 1): `Organization` is a value of Site Settings' `businessKind` that an older build's schema refuses. `MIGRATIONS[29]` (`appOrProduct`) only raises the number, as no stored site has it, and `test/fixtures/` gains `v30`.
- It lands before the beta, so the beta ships with format 30. The floor stays at 24.

## Amendment, 30 Dec 2026 (#1667): format 31, a Gallery's Row

- **A new choice of a stored setting is a format step** (point 1): _Row_ (`row`) is a value of the Gallery's `variant` that an older build has no drawing for. `MIGRATIONS[30]` (`galleryRow`) only raises the number, as no stored site has it, and `test/fixtures/` gains `v31`.
- **The text added with it needs none:** a Gallery without `showText` shows no text, as before (decision 1).
- It lands before the beta, so the beta ships with format 31. The floor stays at 24.

## Amendment, 31 Dec 2026 (#2093): format 32, a Logos section's Strip

- **A new choice of a stored setting is a format step** (point 1): _Strip_ (`strip`) is a value of Logos' `variant` that an older build has no drawing for. `MIGRATIONS[31]` (`logosStrip`) only raises the number, as no stored site has it, and `test/fixtures/` gains `v32`.
- **What came with it needs none:** Logos without `speed` or `direction` is a Row or a Grid, which don't use them, and a new kind of section (Scrolling text, #1573) is shown by an older build as one it doesn't know (decision 1).
- It lands before the beta, so the beta ships with format 32. The floor stays at 24.

## Amendment, 1 Jan 2027 (#1574, #1571, #1570, #1572): format 33, a more playful look

- **One step for four kinds of choice** (point 1): a List's _Tags_ (`style: "tags"`), a Steps section's _Cards_ (`variant: "cards"`), and a theme's _Hard_ shadow (`shadow: "hard"`) are values an older build has no drawing for. `MIGRATIONS[32]` (`playfulLook`) only raises the number, as no stored site has one, and `test/fixtures/` gains `v33`.
- **What came with them needs no step of its own:** _Card colours_ (`cardColors`), _Tag colours_ (`tagColors`) and _Tilt_ (`lookTilt`) are optional, and a site without them draws as before. A theme's looks (`looksSchema`) refuse a field they don't know, though, so a look with a Tilt does need the number.
- The curated theme Pop (#1575) is stored as its values, as every theme is, so it's no part of the format but for its Hard shadow.
- It lands before the beta, so the beta ships with format 33. The floor stays at 24.
