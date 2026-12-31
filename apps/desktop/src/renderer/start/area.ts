import type { Area, WindowContext } from "../editor/areas.js";
import { TourShowing } from "../editor/window-services.js";
import { siteSession } from "../storage/index.js";
import { registerCloseSiteCommand } from "./close-site.js";
import { connectKeptCopy } from "./kept-copy.js";
import { registerSaveSiteZipCommand } from "./save-site-zip.js";
import { connectStartupNotices } from "./startup-notices.js";

// The start screen's areas in the window of an open site (#2012): what the File menu offers for the
// site and what the window says as it starts. The start screen's own, before any site is open, are
// `start-areas.ts`', declared where the editor isn't loaded (#896).

/** Close Site, last in the File menu. */
export const closeSiteArea: Area<WindowContext> = {
  id: "closeSite",
  register: ({ api, commands }) =>
    // The site this page was loaded for (R6, #663).
    registerCloseSiteCommand(
      commands,
      () => api.project.close(siteSession()),
      api.project,
      () => window.location.reload(),
    ),
};

/** Save a Copy as ZIP…, after Export in the File menu. */
export const saveSiteZipArea: Area<WindowContext> = {
  id: "saveSiteZip",
  register: ({ api, commands }) =>
    // A copy of the site this page was loaded for (R6, #663).
    registerSaveSiteZipCommand(commands, () => api.project.saveZip(siteSession()), api.project),
};

/**
 * Save the Copy from Before the Update…, in the File menu only while the open site has such a copy
 * (rare, so never greyed out on every site): looked for as the window starts, and offered in a
 * toast when one is kept as this site is first changed.
 */
export const keptCopyArea: Area<WindowContext> = {
  id: "keptCopy",
  register: connectKeptCopy,
};

/**
 * The notices for when the window has started (#1740, #1733), each shown once the tour isn't: the
 * one asked for before the window started over, about the site the Recent list has open, and the
 * notice after a crash.
 */
export const startupNoticesArea: Area<WindowContext> = {
  id: "startupNotices",
  uses: [TourShowing],
  register: ({ api, use }) => connectStartupNotices(api, use(TourShowing)),
};
