import { aiEvents, aiInternalChannels } from "./ipc/ai.js";
import { appChannels, appEvents } from "./ipc/app.js";
import { assistantChannels, assistantEvents } from "./ipc/assistant.js";
import { canvasChannels } from "./ipc/canvas.js";
import { clipboardChannels } from "./ipc/clipboard.js";
import { componentsChannels, componentsEvents } from "./ipc/components.js";
import { fontsChannels } from "./ipc/fonts.js";
import { helpChannels, helpEvents, helpWindowChannels } from "./ipc/help.js";
import { mcpChannels } from "./ipc/mcp.js";
import { mediaChannels, mediaEvents, mediaInternalChannels } from "./ipc/media.js";
import { netlifyChannels } from "./ipc/netlify.js";
import { postsChannels } from "./ipc/posts.js";
import { prefsChannels } from "./ipc/prefs.js";
import { previewChannels, previewEvents, previewInternalChannels } from "./ipc/preview.js";
import { projectChannels, projectEvents, projectInternalChannels } from "./ipc/project.js";
import { publishChannels, publishEvents } from "./ipc/publish.js";
import { siteChannels, siteEvents } from "./ipc/site.js";
import { templatesChannels } from "./ipc/templates.js";
import { themesChannels } from "./ipc/themes.js";
import { trustChannels } from "./ipc/trust.js";
import { updatesChannels, updatesEvents } from "./ipc/updates.js";
import { versionsChannels, versionsEvents } from "./ipc/versions.js";
import type { IpcEntry } from "./ipc-api.js";
import type { IpcEvent } from "./ipc-event.js";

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

/*
 * The IPC contract (#1987): each domain's calls, keyed by the method name its API gives each, in
 * `ipcDomains`; the Help window's in `windowChannels`; and the calls only a hand-written method
 * makes in `internalChannels`. `allChannels` (below) is the full list. Each entry names its channel
 * and the zod schemas for the request arguments and the response. The main process validates every
 * incoming request against `request`; no channel exists outside these three.
 *
 * Each domain keeps its schemas and channels in its own file under `./ipc/` (file name = channel
 * prefix = `window.webforge` key), so a new domain adds a file and a line in `ipcDomains`
 * (`pnpm scaffold ipc-domain <Name>` writes them).
 */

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
  components: componentsChannels,
} as const;

/**
 * Calls a domain's hand-written methods make (#1987), keyed by domain as {@link ipcDomains} is:
 * registered and checked like the rest, but not methods of the API themselves: media's file paths,
 * which its `importFiles` reads in the preload first; all of `ai`'s, whose API is only
 * hand-written methods answering main's requests and briefs; `project`'s answer to `app`'s flush,
 * which `app`'s `onFlushRequest` makes; and `preview`'s answer to its own `site-picture` event,
 * which `preview`'s `onSitePicture` makes (#2129).
 */
export const internalChannels = {
  ai: aiInternalChannels,
  media: mediaInternalChannels,
  preview: previewInternalChannels,
  project: projectInternalChannels,
} as const;

/**
 * The calls of windows other than the editor (#1987), keyed by domain as {@link ipcDomains} is: the
 * Help window's, which main registers for that window only.
 */
export const windowChannels = {
  help: helpWindowChannels,
} as const;

/**
 * The events main sends each domain's page unasked (#1986, #2314), keyed by domain as
 * {@link ipcDomains} is: every `<domain>Events` record. A new domain's events go here; a test
 * fails on one left out, or on an entry whose record isn't its domain's.
 */
export const ipcEvents = {
  ai: aiEvents,
  app: appEvents,
  assistant: assistantEvents,
  components: componentsEvents,
  help: helpEvents,
  media: mediaEvents,
  preview: previewEvents,
  project: projectEvents,
  publish: publishEvents,
  site: siteEvents,
  updates: updatesEvents,
  versions: versionsEvents,
} as const;

/**
 * Every call's contract entry, of every domain (#1987): what the wire-level checks go through (every
 * channel handled, each one's session).
 */
export const allChannels: readonly IpcEntry[] = [
  ...Object.values(ipcDomains),
  ...Object.values(windowChannels),
  ...Object.values(internalChannels),
].flatMap((channels): IpcEntry[] => Object.values(channels));

/** Every event of every domain (#2314), as {@link allChannels} has every call. */
export const allEvents: readonly IpcEvent[] = Object.values(ipcEvents).flatMap(
  (events): IpcEvent[] => Object.values(events),
);
