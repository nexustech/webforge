import { canvasChannels } from "../shared/ipc/canvas.js";
import { clipboardChannels } from "../shared/ipc/clipboard.js";
import { componentsChannels } from "../shared/ipc/components.js";
import { fontsChannels } from "../shared/ipc/fonts.js";
import { helpChannels } from "../shared/ipc/help.js";
import { mcpChannels } from "../shared/ipc/mcp.js";
import { netlifyChannels } from "../shared/ipc/netlify.js";
import { postsChannels } from "../shared/ipc/posts.js";
import { prefsChannels } from "../shared/ipc/prefs.js";
import { templatesChannels } from "../shared/ipc/templates.js";
import { themesChannels } from "../shared/ipc/themes.js";
import { trustChannels } from "../shared/ipc/trust.js";
import type { WebforgeApi } from "../shared/webforge-api.js";
import { aiApi } from "./api/ai.js";
import { appApi } from "./api/app.js";
import { assistantApi } from "./api/assistant.js";
import {
  callsOf,
  createCallEntry,
  createListen,
  type Invoke,
  logDroppedEvent,
  type Subscribe,
} from "./api/call.js";
import { mediaApi, type PathOfFile } from "./api/media.js";
import { previewApi } from "./api/preview.js";
import { projectApi } from "./api/project.js";
import { publishApi } from "./api/publish.js";
import { siteApi } from "./api/site.js";
import { updatesApi } from "./api/updates.js";
import { versionsApi } from "./api/versions.js";

export type { Invoke, Subscribe } from "./api/call.js";
export type { PathOfFile } from "./api/media.js";

/**
 * Builds the `window.webforge` API on top of an IPC `invoke` function. Each IPC domain has its
 * builder in `./api/<domain>.ts`. `pathOf` finds a dropped file's path, for the main process only.
 */
export function createWebforgeApi(
  invoke: Invoke,
  subscribe: Subscribe,
  pathOf: PathOfFile = () => "",
): WebforgeApi {
  const callEntry = createCallEntry(invoke);
  // An event that fails its schema goes into the failure log by its channel (#1986).
  const listen = createListen(subscribe, logDroppedEvent(callEntry));
  return {
    ai: aiApi(callEntry, listen),
    app: appApi(callEntry, listen),
    canvas: callsOf(callEntry, canvasChannels),
    clipboard: callsOf(callEntry, clipboardChannels),
    fonts: callsOf(callEntry, fontsChannels),
    media: mediaApi(callEntry, listen, pathOf),
    prefs: callsOf(callEntry, prefsChannels),
    project: projectApi(callEntry, listen),
    site: siteApi(callEntry, listen),
    templates: callsOf(callEntry, templatesChannels),
    themes: callsOf(callEntry, themesChannels),
    preview: previewApi(callEntry, listen),
    publish: publishApi(callEntry, listen),
    trust: callsOf(callEntry, trustChannels),
    versions: versionsApi(callEntry, listen),
    mcp: callsOf(callEntry, mcpChannels),
    help: callsOf(callEntry, helpChannels),
    netlify: callsOf(callEntry, netlifyChannels),
    updates: updatesApi(callEntry, listen),
    posts: callsOf(callEntry, postsChannels),
    assistant: assistantApi(callEntry, listen),
    components: callsOf(callEntry, componentsChannels),
  };
}
