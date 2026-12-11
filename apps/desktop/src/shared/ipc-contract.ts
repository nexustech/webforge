import type { z } from "zod";
import { aiInternalChannels } from "./ipc/ai.js";
import { appChannels } from "./ipc/app.js";
import { assistantChannels } from "./ipc/assistant.js";
import { canvasChannels } from "./ipc/canvas.js";
import { clipboardChannels } from "./ipc/clipboard.js";
import { fontsChannels } from "./ipc/fonts.js";
import { helpChannels, helpWindowChannels } from "./ipc/help.js";
import { mcpChannels } from "./ipc/mcp.js";
import { mediaChannels, mediaInternalChannels } from "./ipc/media.js";
import { netlifyChannels } from "./ipc/netlify.js";
import { postsChannels } from "./ipc/posts.js";
import { prefsChannels } from "./ipc/prefs.js";
import { previewChannels } from "./ipc/preview.js";
import { projectChannels } from "./ipc/project.js";
import { publishChannels } from "./ipc/publish.js";
import { siteChannels } from "./ipc/site.js";
import { templatesChannels } from "./ipc/templates.js";
import { themesChannels } from "./ipc/themes.js";
import { trustChannels } from "./ipc/trust.js";
import { updatesChannels } from "./ipc/updates.js";
import { versionsChannels } from "./ipc/versions.js";
import type { IpcEntry } from "./ipc-api.js";

export type { AppInfo } from "./ipc/app.js";
export type { MediaImportResult } from "./ipc/media.js";
export type { Preferences, PreferencesChange } from "./ipc/prefs.js";
export type {
  CommitResult,
  ProjectFailureReason,
  ProjectResult,
  ProjectSummary,
  ReadSiteResult,
  RecentSite,
  SaveSiteZipResult,
  SiteUiChange,
  SiteUiState,
  UiStateResult,
} from "./ipc/project.js";
export type { ExportResult } from "./ipc/site.js";

/**
 * The IPC channels of the domains still keyed by their old names, until #1987's last part moves
 * them: `allChannels` (below) is the full list. Each entry names its channel and the zod schemas for
 * the request arguments and the response. The main process validates every incoming request against
 * `request`; no channel exists outside `ipcDomains`, `windowChannels` and `internalChannels`.
 *
 * Each domain keeps its schemas and channels in its own file under `./ipc/` (file name = channel
 * prefix = `window.webforge` key), so a new domain adds a file and one line in each object below.
 */
export const ipcContract = {
  ...appChannels,
  ...projectChannels,
  ...assistantChannels,
} as const;

/** The channels of each domain, keyed by domain; the tests check none overwrites another. */
export const ipcDomains = {
  app: appChannels,
  canvas: canvasChannels,
  clipboard: clipboardChannels,
  fonts: fontsChannels,
  media: mediaChannels,
  prefs: prefsChannels,
  project: projectChannels,
  site: siteChannels,
  templates: templatesChannels,
  themes: themesChannels,
  preview: previewChannels,
  publish: publishChannels,
  trust: trustChannels,
  versions: versionsChannels,
  mcp: mcpChannels,
  help: helpChannels,
  netlify: netlifyChannels,
  updates: updatesChannels,
  posts: postsChannels,
  assistant: assistantChannels,
} as const;

/**
 * Calls a domain's hand-written methods make (#1987), keyed by domain as {@link ipcDomains} is:
 * registered and checked like the rest, but not methods of the API themselves: media's file paths,
 * which its `importFiles` reads in the preload first, and all of `ai`'s, whose API is only
 * hand-written methods answering main's requests and briefs.
 */
export const internalChannels = {
  ai: aiInternalChannels,
  media: mediaInternalChannels,
} as const;

/**
 * The calls of windows other than the editor (#1987), keyed by domain as {@link ipcDomains} is: the
 * Help window's, which main registers for that window only.
 */
export const windowChannels = {
  help: helpWindowChannels,
} as const;

/**
 * Every call's contract entry, of every domain (#1987): what the wire-level checks go through (every
 * channel handled, each one's session). `ipcContract` keys the domains not yet keyed by method
 * name, by their old names, until the last moves.
 */
export const allChannels: readonly IpcEntry[] = [
  ...Object.values(ipcDomains),
  ...Object.values(windowChannels),
  ...Object.values(internalChannels),
].flatMap((channels): IpcEntry[] => Object.values(channels));

/** Name of an entry in {@link ipcContract}. */
export type IpcName = keyof typeof ipcContract;

/** Arguments the renderer sends for an IPC call. */
export type IpcRequest<N extends IpcName> = z.infer<(typeof ipcContract)[N]["request"]>;

/** Value the main process returns for an IPC call. */
export type IpcResponse<N extends IpcName> = z.infer<(typeof ipcContract)[N]["response"]>;
