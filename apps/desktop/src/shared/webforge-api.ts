import type { AiApi } from "./ipc/ai.js";
import type { AppApi } from "./ipc/app.js";
import type { AssistantApi } from "./ipc/assistant.js";
import type { CanvasApi } from "./ipc/canvas.js";
import type { ClipboardApi } from "./ipc/clipboard.js";
import type { ComponentsApi } from "./ipc/components.js";
import type { FontsApi } from "./ipc/fonts.js";
import type { HelpApi } from "./ipc/help.js";
import type { McpApi } from "./ipc/mcp.js";
import type { MediaApi } from "./ipc/media.js";
import type { NetlifyApi } from "./ipc/netlify.js";
import type { PostsApi } from "./ipc/posts.js";
import type { PrefsApi } from "./ipc/prefs.js";
import type { PreviewApi } from "./ipc/preview.js";
import type { ProjectApi } from "./ipc/project.js";
import type { PublishApi } from "./ipc/publish.js";
import type { SiteApi } from "./ipc/site.js";
import type { TemplatesApi } from "./ipc/templates.js";
import type { ThemesApi } from "./ipc/themes.js";
import type { TrustApi } from "./ipc/trust.js";
import type { UpdatesApi } from "./ipc/updates.js";
import type { VersionsApi } from "./ipc/versions.js";

/**
 * The typed API the preload script exposes to the renderer as `window.webforge`.
 * The renderer reaches the main process only through this object. Each key is one IPC domain
 * (`./ipc/<domain>.ts`).
 */
export interface WebforgeApi {
  readonly app: AppApi;
  readonly canvas: CanvasApi;
  readonly clipboard: ClipboardApi;
  readonly fonts: FontsApi;
  readonly media: MediaApi;
  readonly prefs: PrefsApi;
  readonly project: ProjectApi;
  readonly site: SiteApi;
  readonly templates: TemplatesApi;
  readonly ai: AiApi;
  readonly themes: ThemesApi;
  readonly preview: PreviewApi;
  readonly publish: PublishApi;
  readonly trust: TrustApi;
  readonly versions: VersionsApi;
  readonly mcp: McpApi;
  readonly help: HelpApi;
  readonly netlify: NetlifyApi;
  readonly updates: UpdatesApi;
  readonly posts: PostsApi;
  readonly assistant: AssistantApi;
  readonly components: ComponentsApi;
}
