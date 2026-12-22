import { beforeEach, describe, expect, it, vi } from "vitest";
import { aiInternalChannels } from "../../shared/ipc/ai.js";
import { mcpChannels } from "../../shared/ipc/mcp.js";
import type { SaveVersionResult } from "../../shared/ipc/versions.js";
import type { FileCredentialStore } from "../credential-store.js";
import { fakeIpc, trustedSender } from "../fake-ipc.test-helper.js";
import { type AiAppsFeatureDeps, aiAppsFeature } from "./ai-apps-feature.js";
import type { McpServiceOptions } from "./mcp-service.js";

const mcp = vi.hoisted(() => ({
  options: undefined as McpServiceOptions | undefined,
  start: vi.fn(async () => undefined),
  close: vi.fn(async () => undefined),
  connectAssistant: vi.fn(async () => ({ client: {}, close: async () => undefined })),
}));
vi.mock("./mcp-service.js", () => ({
  createMcpService: (options: McpServiceOptions) => {
    mcp.options = options;
    return { start: mcp.start, close: mcp.close, connectAssistant: mcp.connectAssistant };
  },
}));
/** What the bridge was asked, by whom: the real bridge's ask, watched. */
const bridge = vi.hoisted(() => ({ asked: [] as unknown[][] }));
/** What each part heard of the window's page, in order (#2682). */
const heard = vi.hoisted(() => ({ page: [] as string[] }));
vi.mock("./ai-ipc.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./ai-ipc.js")>();
  return {
    ...actual,
    aiFeature: (...args: Parameters<typeof actual.aiFeature>) => {
      const real = actual.aiFeature(...args);
      return {
        ...real,
        ask: (...asked: Parameters<typeof real.ask>) => {
          bridge.asked.push(asked);
          return real.ask(...asked);
        },
        pageEvents: {
          loading: () => heard.page.push("requests: loading"),
          gone: () => heard.page.push("requests: gone"),
        },
      };
    },
  };
});
vi.mock("../site/site-brief.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../site/site-brief.js")>();
  return {
    ...actual,
    createSiteBriefs: (...args: Parameters<typeof actual.createSiteBriefs>) => ({
      ...actual.createSiteBriefs(...args),
      pageEvents: { loading: () => heard.page.push("briefs: loading") },
    }),
  };
});
const sweep = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("./claude-extension.js", () => ({
  createClaudeExtensions: () => ({ sweep, install: vi.fn(), remove: vi.fn() }),
}));

const OPENING = "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d";

/** AI apps, with the site `open` (or none) and Version History answering `saved`. */
function setUp(open: boolean, saved: SaveVersionResult = { status: "skipped" }) {
  const fake = fakeIpc();
  const saveVersionBefore = vi.fn(async () => saved);
  const deps: AiAppsFeatureDeps = {
    userData: "/no/such/folder",
    packaged: true,
    bridgeFile: "/no/such/bridge.mjs",
    info: { name: "Webforge", version: "1.0.0" },
    window: () => undefined,
    site: {
      staleReason: () => undefined,
      current: () => (open ? { sessionId: OPENING } : null),
      projectId: () => (open ? "4b3c2d1e-0f9a-4b8c-8d7e-6f5a4b3c2d1e" : undefined),
    },
    credentials: {} as FileCredentialStore,
    templates: () => [],
    versions: { saveVersionBefore },
    shell: () => ({ openPath: vi.fn(), showItemInFolder: vi.fn(), openExternal: vi.fn() }),
  };
  return {
    feature: aiAppsFeature(deps),
    ipc: fake.ipc,
    channels: fake.channels,
    saveVersionBefore,
  };
}

beforeEach(() => {
  mcp.options = undefined;
  bridge.asked = [];
  heard.page = [];
  vi.clearAllMocks();
});

describe("aiAppsFeature (4.9, #985)", () => {
  it("has no tools for the assistant before Electron is ready, and nothing to close", async () => {
    const { feature } = setUp(true);

    await expect(feature.connectAssistant(async () => undefined)).rejects.toThrow(
      "The MCP service isn't there",
    );
    feature.cancel("assistant");
    await feature.closing();
    expect(mcp.close).not.toHaveBeenCalled();
  });

  it("registers AI apps' calls, starts the MCP server and clears last session's extensions", () => {
    const { feature, ipc, channels } = setUp(true);

    feature.register?.(ipc, trustedSender);

    expect(channels()).toEqual(
      expect.arrayContaining([
        aiInternalChannels.answer.channel,
        aiInternalChannels.asking.channel,
        aiInternalChannels.listening.channel,
        aiInternalChannels.briefAnswer.channel,
        mcpChannels.status.channel,
        mcpChannels.setEnabled.channel,
      ]),
    );
    expect(mcp.start).toHaveBeenCalledOnce();
    expect(sweep).toHaveBeenCalledOnce();
    expect(mcp.options?.opening()).toBe(OPENING);
  });

  it("asks the window with the app's id, which a cancel finds its question by (5.34)", async () => {
    const { feature, ipc } = setUp(true);
    feature.register?.(ipc, trustedSender);
    const request = { kind: "command", name: "setThemeTokens", input: {}, app: "Claude" } as const;

    // No window here: the answer is that no site is open, but the bridge heard who asked, and
    // where a change that waits on the person tells its outcome (#1364).
    const late = vi.fn();
    await mcp.options?.ask(request, "app-1", late);

    expect(bridge.asked).toEqual([[request, "app-1", late]]);
  });

  it("passes the window's page on to its requests and its briefs, once registered (#2682)", () => {
    const { feature, ipc } = setUp(true);
    // Before Electron is ready: no parts, and no window, to tell.
    feature.page?.loading?.();
    expect(heard.page).toEqual([]);

    feature.register?.(ipc, trustedSender);
    feature.page?.loading?.();
    feature.page?.gone?.();

    // A brief shown is declined as the page loads again; nothing of it waits on a page gone.
    expect(heard.page).toEqual(["requests: loading", "briefs: loading", "requests: gone"]);
  });

  it("gives the assistant the MCP server's tools, and closes the server when asked", async () => {
    const { feature, ipc } = setUp(true);
    feature.register?.(ipc, trustedSender);
    const beforeCommand = async () => undefined;

    await feature.connectAssistant(beforeCommand, "draft");
    await feature.closing();

    expect(mcp.connectAssistant).toHaveBeenCalledWith(beforeCommand, "draft");
    expect(mcp.close).toHaveBeenCalledOnce();
  });

  it("saves a version of the open site before an app's changes: one held counts as saved", async () => {
    const held = setUp(true, { status: "skipped" });
    held.feature.register?.(held.ipc, trustedSender);
    expect(await mcp.options?.saveVersionBefore("Before Claude's changes")).toBe("saved");
    expect(held.saveVersionBefore).toHaveBeenCalledWith(OPENING, "Before Claude's changes");

    const failed = setUp(true, { status: "failed", reason: "read-only" });
    failed.feature.register?.(failed.ipc, trustedSender);
    expect(await mcp.options?.saveVersionBefore("Before Claude's changes")).toBe("failed");
  });

  it("saves no version with no site open", async () => {
    const { feature, ipc, saveVersionBefore } = setUp(false);
    feature.register?.(ipc, trustedSender);

    expect(await mcp.options?.saveVersionBefore("Before Claude's changes")).toBe("failed");
    expect(saveVersionBefore).not.toHaveBeenCalled();
  });
});
