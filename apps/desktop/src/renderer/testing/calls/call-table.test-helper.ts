import type { internalChannels, ipcDomains, windowChannels } from "../../../shared/ipc-contract.js";
import type { CallRow, RowsOf } from "./call-row.test-helper.js";
import { appRows } from "./rows/app.test-helper.js";
import { assistantRows } from "./rows/assistant.test-helper.js";
import { canvasRows } from "./rows/canvas.test-helper.js";
import { clipboardRows } from "./rows/clipboard.test-helper.js";
import { componentsRows } from "./rows/components.test-helper.js";
import { fontsRows } from "./rows/fonts.test-helper.js";
import { helpRows, helpWindowRows } from "./rows/help.test-helper.js";
import { mcpRows } from "./rows/mcp.test-helper.js";
import { mediaInternalRows, mediaRows } from "./rows/media.test-helper.js";
import { netlifyRows } from "./rows/netlify.test-helper.js";
import { postsRows } from "./rows/posts.test-helper.js";
import { prefsRows } from "./rows/prefs.test-helper.js";
import { previewRows } from "./rows/preview.test-helper.js";
import { projectRows } from "./rows/project.test-helper.js";
import { publishRows } from "./rows/publish.test-helper.js";
import { siteRows } from "./rows/site.test-helper.js";
import { templatesRows } from "./rows/templates.test-helper.js";
import { themesRows } from "./rows/themes.test-helper.js";
import { trustRows } from "./rows/trust.test-helper.js";
import { updatesRows } from "./rows/updates.test-helper.js";
import { versionsRows } from "./rows/versions.test-helper.js";

// Every call the editor makes to main, and what the person is told when it goes wrong (#3100): each
// domain's rows, so a new call doesn't compile without one. `call-row.test-helper.ts` says what a
// row can be.

/** The rows of each domain of `Domains`. */
type TableOf<Domains> = { readonly [Domain in keyof Domains]: RowsOf<Domains[Domain]> };

const ANSWERS_MAIN: CallRow = {
  nobodyWaits: "work behind the scenes",
  why: "The editor's answer to something main asked it: main is the one that waits",
};

export const CALLS: TableOf<typeof ipcDomains> = {
  app: appRows,
  canvas: canvasRows,
  clipboard: clipboardRows,
  fonts: fontsRows,
  media: mediaRows,
  prefs: prefsRows,
  project: projectRows,
  site: siteRows,
  templates: templatesRows,
  themes: themesRows,
  preview: previewRows,
  publish: publishRows,
  trust: trustRows,
  versions: versionsRows,
  mcp: mcpRows,
  help: helpRows,
  netlify: netlifyRows,
  updates: updatesRows,
  posts: postsRows,
  assistant: assistantRows,
  components: componentsRows,
};

/** The calls only the preload's hand-written methods make, which no domain's API has by name. */
export const INTERNAL_CALLS: TableOf<typeof internalChannels> = {
  ai: {
    answer: ANSWERS_MAIN,
    asking: ANSWERS_MAIN,
    listening: ANSWERS_MAIN,
    briefAnswer: ANSWERS_MAIN,
  },
  media: mediaInternalRows,
  preview: { sitePictureContent: ANSWERS_MAIN },
  project: { flushed: ANSWERS_MAIN, answersFlush: ANSWERS_MAIN },
};

/** The Help window's calls. */
export const WINDOW_CALLS: TableOf<typeof windowChannels> = {
  help: helpWindowRows,
};
