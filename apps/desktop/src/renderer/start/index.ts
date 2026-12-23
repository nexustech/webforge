/**
 * The start screen's area (opening and making sites, 1.8, #1745): what other areas use of it.
 * Another area imports only from this file (`pnpm deps`, B2); everything else here is the area's own.
 */

// One open at a time for the window (#1745): Version History's Open as New Site waits its turn
// and says it's opening as every other way in does (#1788).
// `endSiteOpening` ends the wait as a restart would, for other areas' tests.
export { endSiteOpening, openSiteWith } from "./open-site.js";
// The window's recent sites (3.18, #2008), for a test that builds a window's context.
export { createRecentList } from "./recent-list.js";
