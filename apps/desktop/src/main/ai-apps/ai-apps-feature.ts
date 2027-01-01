import { join } from "node:path";
import type { Shell } from "electron";
import { clientInstalls } from "../ai-clients/index.js";
import type { AppFeature } from "../app-feature.js";
import { createJsonStore } from "../json-store.js";
import { logFailure } from "../log.js";
import { createSiteBriefs, type SiteBriefsOptions } from "../site/site-brief.js";
import type { Versions } from "../versions-ipc.js";
import { type AiApps, aiAppsFileSchema, createAiApps, NO_AI_APPS } from "./ai-apps.js";
import { type AiDeps, type AiSite, type AiWindow, aiFeature, exposeForE2eTests } from "./ai-ipc.js";
import { createClaudeExtensions } from "./claude-extension.js";
import { mcpFeature } from "./mcp-ipc.js";
import type { McpServerInfo } from "./mcp-server.js";
import { createMcpService, type McpService } from "./mcp-service.js";

/** What AI apps reach Webforge with (4.8, 4.9, 4.12a, #985). */
export type AiAppsFeatureDeps = {
  /** The person's own data folder: the paired apps' list and Claude Desktop's extensions. */
  readonly userData: string;
  /** Whether this is the installed app: E2E tests reach the bridge only in one that isn't. */
  readonly packaged: boolean;
  /** The bundled bridge Claude Desktop's extensions run (`webforge-bridge.mjs`). */
  readonly bridgeFile: string;
  readonly info: McpServerInfo;
  /** The editor's window, which answers AI apps' requests and shows their briefs. */
  readonly window: () => AiWindow | undefined;
  /**
   * The open site: whether a window's opening is still its own, which opening it is, and which site
   * (its project id), which AI apps' *Work without asking* is kept by (UA-9).
   */
  readonly site: AiSite & {
    current(): { readonly sessionId: string } | null;
    projectId(): string | undefined;
  };
  /** Told the code of each component an AI sends the window (C12, #2170). */
  readonly codeSent: AiDeps["codeSent"];
  /** The keychain's store, for AI apps' own keys only (S2, S38). */
  readonly credentials: Parameters<typeof createAiApps>[1];
  readonly templates: SiteBriefsOptions["templates"];
  readonly versions: Pick<Versions, "saveVersionBefore">;
  /** Looked up as each is called: the E2E tests stand in for Claude Desktop and the browser. */
  readonly shell: () => Pick<Shell, "openPath" | "showItemInFolder" | "openExternal">;
};

/** AI apps, with the calls the assistant makes on the same tools. */
export type AiAppsFeature = AppFeature & {
  /** The assistant's connection to the tools AI apps use (6.9b, ADR 0026 §1). */
  connectAssistant: McpService["connectAssistant"];
  /** Gives up on the requests of the app with id `appId` waiting for the window. */
  cancel(appId: string): void;
  /** Stops the MCP server, so it takes no more AI apps' requests, before the site closes. */
  closing(): Promise<void>;
};

/**
 * AI apps (4.8, 4.9, ADR 0021, #985): their requests go to the open site's window (F-AI-1), their
 * briefs show in it as the quick start (4.12a), and they reach Webforge through the MCP server
 * while *AI apps* is on. Claude Desktop's extensions are written in the person's own profile.
 */
export function aiAppsFeature(deps: AiAppsFeatureDeps): AiAppsFeature {
  // Made with the feature, as its `page` tells them; their calls are registered once Electron is
  // ready. Until then nothing waits on the window, nor is a brief shown.
  const ai = aiFeature({
    window: deps.window,
    site: deps.site,
    codeSent: deps.codeSent,
  });
  const briefs = createSiteBriefs({ window: deps.window, templates: deps.templates });
  let mcp: McpService | undefined;
  let apps: AiApps | undefined;
  return {
    // The window's page going: requests waiting settle, and the brief shown is declined (#2682).
    page: {
      loading: () => {
        ai.pageLoading();
        briefs.pageLoading();
      },
      gone: () => ai.pageGone(),
    },
    register(ipc, isTrustedSender) {
      ai.register(ipc, isTrustedSender);
      exposeForE2eTests(
        { ask: ai.ask, cancel: ai.cancel, changeStatus: ai.changeStatus },
        deps.packaged,
      );
      briefs.register(ipc, isTrustedSender);
      const paired = createAiApps(
        createJsonStore(join(deps.userData, "ai-apps.json"), aiAppsFileSchema, {
          empty: NO_AI_APPS,
          onDamaged: "move-aside",
        }),
        deps.credentials,
      );
      apps = paired;
      // Nothing listens until the person turns *AI apps* on.
      const service = createMcpService({
        apps: paired,
        // With the app's id, which the bridge's cancel finds a command's question by (5.34), and
        // what the person made of a change that answered waiting, for the app's limits (#1364).
        ask: (request, appId, late) => ai.ask(request, appId, late),
        cancel: (appId) => ai.cancel(appId),
        changeStatus: (input, appId) => ai.changeStatus(input, appId),
        briefs,
        info: deps.info,
        // Version History's, for the opening asked about: none once another has begun.
        saveVersionBefore: async (opening, name) => {
          // One from the last few minutes holds the site from before the changes already.
          const saved = await deps.versions.saveVersionBefore(opening, name);
          return saved.status === "failed" ? "failed" : "saved";
        },
        opening: () => deps.site.current()?.sessionId,
        projectId: () => deps.site.projectId(),
      });
      mcp = service;
      void service
        .start()
        .catch((error: unknown) =>
          logFailure("Webforge could not start the AI apps server", error),
        );
      const extensions = createClaudeExtensions({
        dir: join(deps.userData, "ai-apps"),
        bridgeFile: deps.bridgeFile,
        version: deps.info.version,
        open: (path) => deps.shell().openPath(path),
        show: (path) => deps.shell().showItemInFolder(path),
      });
      // Any left when Webforge last quit, with their proofs: they've been opened, or never will be.
      void extensions
        .sweep()
        .catch((error: unknown) =>
          logFailure(
            "Webforge could not clear the Claude Desktop extensions left from before",
            error,
          ),
        );
      // Each kind's install (#980). Looked up as it's called: the E2E tests replace `openExternal`.
      mcpFeature({
        service,
        site: deps.site,
        installs: clientInstalls({
          extensions,
          openExternal: (url) => deps.shell().openExternal(url),
        }),
      }).register(ipc, isTrustedSender);
    },
    async connectAssistant(beforeCommand, requests) {
      if (mcp === undefined) throw new Error("The MCP service isn't there");
      return mcp.connectAssistant(beforeCommand, requests);
    },
    cancel(appId) {
      ai.cancel(appId);
    },
    async closing() {
      await mcp
        ?.close()
        .catch((error: unknown) =>
          logFailure("Webforge could not close the AI apps server", error),
        );
    },
    // An app removed or added just before quitting, and the like, whole (#2999). Nothing before
    // Electron is ready, when there are none yet.
    quit: async () => apps?.idle(),
  };
}
