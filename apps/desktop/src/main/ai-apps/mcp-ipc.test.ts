import { describe, expect, it, vi } from "vitest";
import { type AiAppsNotice, mcpChannels } from "../../shared/ipc/mcp.js";
import { clientInstalls } from "../ai-clients/index.js";
import { fakeIpc, trustedSender } from "../fake-ipc.test-helper.js";
import { IPC_FAILED } from "../ipc.js";
import type { AppKind, PairedApp, Pairing } from "./ai-apps.js";
import type { ExtensionPairing } from "./claude-extension.js";
import { mcpFeature } from "./mcp-ipc.js";
import type { McpService, McpServiceStatus } from "./mcp-service.js";

const CLAUDE: PairedApp = {
  id: "0b0c8f4e-2a6d-4c1e-9e10-3f6b1b2c4d5e",
  name: "Claude",
  kind: "claude",
  pairedAt: 1,
  claimedAt: 2,
};
const VS_CODE: PairedApp = {
  id: "2e3f4a5b-6c7d-4e8f-9a0b-1c2d3e4f5a6b",
  name: "VS Code",
  kind: "vscode",
  pairedAt: 1,
  claimedAt: null,
};
/** Paired before kinds were kept (#794): set up by hand, with nothing to install. */
const CURSOR: PairedApp = {
  id: "3f4a5b6c-7d8e-4f9a-8b1c-2d3e4f5a6b7c",
  name: "Cursor",
  pairedAt: 1,
  claimedAt: null,
};
/** Paired with a key before AIA-19 (#2653): it connects directly, at the address without its id. */
const WINDSURF: PairedApp = {
  id: "4a5b6c7d-8e9f-4a0b-9c1d-2e3f4a5b6c7d",
  name: "Windsurf",
  kind: "other",
  pairedAt: 1,
  claimedAt: 2,
  addedWithKey: true,
};
/** The id a new pairing is given. */
const NEW_ID = "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5";

/** A service whose status, apps and answers a test sets. */
function fakeService(
  status: Partial<McpServiceStatus> = {},
  paired: readonly PairedApp[] = [CLAUDE, VS_CODE, CURSOR],
) {
  let current: McpServiceStatus = {
    enabled: true,
    port: 51_234,
    moved: false,
    lost: false,
    connected: [],
    unasked: new Set(),
    ...status,
  };
  let apps: PairedApp[] = [...paired];
  const service = {
    start: vi.fn(async () => undefined),
    setEnabled: vi.fn(async (enabled: boolean) => {
      current = { ...current, enabled, port: enabled ? 51_234 : null };
    }),
    seen: vi.fn(async (_what: AiAppsNotice) => undefined),
    setUnasked: vi.fn(async (id: string, _projectId: string, on: boolean) => {
      const unasked = new Set(current.unasked);
      if (on) unasked.add(id);
      else unasked.delete(id);
      current = { ...current, unasked };
    }),
    add: vi.fn(
      async (name: string, kind: AppKind): Promise<Pairing> => ({
        status: "paired",
        app: { id: NEW_ID, name, kind, pairedAt: 3, claimedAt: null },
        proof: kind === "claude" ? "p".repeat(43) : null,
      }),
    ),
    remove: vi.fn(async (id: string) => {
      apps = apps.filter((app) => app.id !== id);
    }),
    list: vi.fn(async () => apps),
    // Only Claude Desktop has a proof (AIA-19).
    proofOf: vi.fn(async (id: string) =>
      apps.some((app) => app.id === id && app.kind === "claude") ? "p".repeat(43) : null,
    ),
    status: vi.fn(async () => current),
    connectAssistant: vi.fn(async () => {
      throw new Error("not the assistant's test");
    }),
    close: vi.fn(async () => undefined),
  } satisfies McpService;
  return service;
}

/** Claude Desktop's extensions, written nowhere: what they were asked to do is kept. */
function fakeExtensions(outcome: "opened" | "shown" | Error = "opened") {
  return {
    install: vi.fn(async (pairing: ExtensionPairing) => {
      if (outcome instanceof Error) throw outcome;
      return { file: `${pairing.appId}.mcpb`, outcome };
    }),
    remove: vi.fn(async () => undefined),
  };
}

/** The opening of the site open now, as the window was loaded for it. */
const OPENING = "6f7a8b9c-0d1e-4f2a-8b3c-4d5e6f7a8b9c";
/** An opening that has ended: another site opened since (R6). */
const ENDED = "7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d";
/** The open site's project id, which *Work without asking* is kept by (UA-9). */
const PROJECT = "8b9c0d1e-2f3a-4b4c-9d5e-6f7a8b9c0d1e";

/** AI apps' calls, registered as the app registers them (#1981). */
function setUp(
  service: McpService,
  extensions = fakeExtensions(),
  openExternal: (url: string) => Promise<void> = async () => undefined,
  /** `null`: no site open to keep a tick by. */
  projectId: string | null = PROJECT,
) {
  const fake = fakeIpc();
  mcpFeature({
    service,
    installs: clientInstalls({ extensions, openExternal }),
    site: {
      staleReason: (sessionId) => (sessionId === OPENING ? undefined : "stale-session"),
      projectId: () => projectId ?? undefined,
    },
  }).register?.(fake.ipc, trustedSender);
  return fake;
}

/** Each call from the app's page, typed by the contract. */
const handlers = (...args: Parameters<typeof setUp>) => setUp(...args).invoke;

describe("the mcp IPC calls (4.9)", () => {
  it("shows AI apps: on, at which address, each app and whether it's connected", async () => {
    const call = handlers(fakeService({ connected: [CLAUDE.id] }, [CLAUDE]));

    expect(await call(mcpChannels.status)).toEqual({
      enabled: true,
      address: "http://127.0.0.1:51234/mcp",
      moved: false,
      lost: false,
      apps: [
        {
          id: CLAUDE.id,
          name: "Claude",
          claimed: true,
          connected: true,
          unasked: false,
          addedWithKey: false,
          address: null,
        },
      ],
      unlisted: false,
    });
  });

  it("says the list was lost, and takes only what was seen (#3165)", async () => {
    const service = fakeService({ enabled: false, port: null, lost: true }, []);
    const call = handlers(service);

    expect(await call(mcpChannels.status)).toMatchObject({ lost: true, moved: false, apps: [] });
    expect(await call(mcpChannels.seen, "lost")).toBeNull();
    expect(service.seen).toHaveBeenCalledExactlyOnceWith("lost");
  });

  it("gives each app that connects directly its own address in its row, and Claude Desktop none (#2665)", async () => {
    const call = handlers(fakeService({}, [CLAUDE, VS_CODE, CURSOR, WINDSURF]));

    expect(await call(mcpChannels.status)).toMatchObject({
      apps: [
        { id: CLAUDE.id, address: null },
        { id: VS_CODE.id, address: `http://127.0.0.1:51234/mcp/${VS_CODE.id}` },
        // Paired before kinds were kept: connects directly, as `other` does.
        { id: CURSOR.id, address: `http://127.0.0.1:51234/mcp/${CURSOR.id}` },
        { id: WINDSURF.id, address: `http://127.0.0.1:51234/mcp/${WINDSURF.id}` },
      ],
    });
    // Off, nothing listens: no app has an address to show.
    const off = handlers(fakeService({ enabled: false, port: null }, [VS_CODE, WINDSURF]));
    expect(await off(mcpChannels.status)).toMatchObject({
      apps: [{ address: null }, { address: null }],
    });
  });

  it("says when an unlisted app is connected, and which apps were added with a key (AIA-19)", async () => {
    const call = handlers(fakeService({ connected: ["unlisted"] }, [CLAUDE, WINDSURF]));

    expect(await call(mcpChannels.status)).toMatchObject({
      apps: [
        { id: CLAUDE.id, addedWithKey: false, connected: false },
        { id: WINDSURF.id, addedWithKey: true, connected: false },
      ],
      unlisted: true,
    });
    expect(
      await handlers(fakeService({ connected: [CLAUDE.id] }, [CLAUDE]))(mcpChannels.status),
    ).toMatchObject({ unlisted: false });
  });

  it("lets an app work without asking, or no longer, and says so (UA-9)", async () => {
    const service = fakeService({}, [CLAUDE]);
    const call = handlers(service);

    expect(await call(mcpChannels.setUnasked, OPENING, CLAUDE.id, true)).toMatchObject({
      apps: [{ id: CLAUDE.id, unasked: true }],
    });
    expect(service.setUnasked).toHaveBeenCalledWith(CLAUDE.id, PROJECT, true);
    expect(await call(mcpChannels.setUnasked, OPENING, CLAUDE.id, false)).toMatchObject({
      apps: [{ id: CLAUDE.id, unasked: false }],
    });
  });

  it("says a tick that couldn't be saved failed, and changes nothing (UA-9)", async () => {
    const service = fakeService({}, [CLAUDE]);
    service.setUnasked.mockRejectedValueOnce(new Error("locked"));

    expect(await handlers(service)(mcpChannels.setUnasked, OPENING, CLAUDE.id, true)).toEqual({
      status: "failed",
      reason: "unknown",
    });
    expect(await handlers(service)(mcpChannels.status)).toMatchObject({
      apps: [{ id: CLAUDE.id, unasked: false }],
    });
  });

  it("refuses a tick from a window loaded for another opening, ticking nothing (R6, UA-9)", async () => {
    const service = fakeService({}, [CLAUDE]);

    expect(await handlers(service)(mcpChannels.setUnasked, ENDED, CLAUDE.id, true)).toEqual({
      status: "failed",
      reason: "stale-session",
    });
    expect(service.setUnasked).not.toHaveBeenCalled();
  });

  it("refuses a tick with no site's project id to keep it by, ticking nothing (UA-9)", async () => {
    const service = fakeService({}, [CLAUDE]);
    const call = handlers(service, fakeExtensions(), async () => undefined, null);

    expect(await call(mcpChannels.setUnasked, OPENING, CLAUDE.id, true)).toEqual({
      status: "failed",
      reason: "no-site",
    });
    expect(service.setUnasked).not.toHaveBeenCalled();
  });

  it("pairs an app that connects directly while on, with no key, and its own address, which names it (AIA-19)", async () => {
    const service = fakeService();
    const call = handlers(service);

    expect(await call(mcpChannels.add, "Cursor", "other")).toEqual({
      status: "paired",
      app: expect.objectContaining({
        name: "Cursor",
        claimed: false,
        connected: false,
        addedWithKey: false,
        address: `http://127.0.0.1:51234/mcp/${NEW_ID}`,
      }),
      address: `http://127.0.0.1:51234/mcp/${NEW_ID}`,
    });
    expect(await call(mcpChannels.add, "VS Code", "vscode")).toMatchObject({
      address: `http://127.0.0.1:51234/mcp/${NEW_ID}`,
    });
    service.add.mockResolvedValueOnce({ status: "name-taken" });
    expect(await call(mcpChannels.add, "Claude", "claude")).toEqual({ status: "name-taken" });
  });

  it("gives Claude Desktop the server's bare address, as its bridge names it by the challenge", async () => {
    const call = handlers(fakeService());

    expect(await call(mcpChannels.add, "Claude", "claude")).toMatchObject({
      status: "paired",
      app: { address: null },
      address: "http://127.0.0.1:51234/mcp",
    });
  });

  it("pairs nothing while off, nor when the proof can't be kept", async () => {
    expect(
      await handlers(fakeService({ enabled: false, port: null }))(
        mcpChannels.add,
        "Cursor",
        "other",
      ),
    ).toEqual({ status: "off" });
    const service = fakeService();
    service.add.mockRejectedValueOnce(new Error("encryption-unavailable"));
    expect(await handlers(service)(mcpChannels.add, "Cursor", "other")).toEqual({
      status: "failed",
    });
  });

  it("turns AI apps on and off, and says so even when it couldn't start listening", async () => {
    const service = fakeService({ enabled: false, port: null });
    const call = handlers(service);

    expect(await call(mcpChannels.setEnabled, true)).toMatchObject({ enabled: true });
    expect(await call(mcpChannels.setEnabled, false)).toMatchObject({
      enabled: false,
      address: null,
    });
    service.setEnabled.mockRejectedValueOnce(new Error("No free port"));
    expect(await call(mcpChannels.setEnabled, true)).toMatchObject({ address: null });
  });

  it("removes an app, and its Claude Desktop extension", async () => {
    const service = fakeService({}, [CLAUDE]);
    const extensions = fakeExtensions();

    expect(await handlers(service, extensions)(mcpChannels.remove, CLAUDE.id)).toMatchObject({
      apps: [],
    });
    expect(service.remove).toHaveBeenCalledWith(CLAUDE.id);
    expect(extensions.remove).toHaveBeenCalledWith(CLAUDE.id);
  });

  it("writes a paired app's Claude Desktop extension with the address and its proof, and opens it", async () => {
    const extensions = fakeExtensions();
    const call = handlers(fakeService(), extensions);

    expect(await call(mcpChannels.install, CLAUDE.id)).toEqual({ status: "opened" });
    expect(extensions.install).toHaveBeenCalledWith({
      appId: CLAUDE.id,
      address: "http://127.0.0.1:51234/mcp",
      proof: "p".repeat(43),
      pairedAt: CLAUDE.pairedAt,
    });
  });

  it("says when nothing opened the extension, and why none was written", async () => {
    expect(
      await handlers(fakeService(), fakeExtensions("shown"))(mcpChannels.install, CLAUDE.id),
    ).toEqual({ status: "shown" });
    expect(await handlers(fakeService({ port: null }))(mcpChannels.install, CLAUDE.id)).toEqual({
      status: "off",
    });
    expect(
      await handlers(fakeService())(mcpChannels.install, "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5"),
    ).toEqual({ status: "unknown" });
    expect(
      await handlers(fakeService(), fakeExtensions(new Error("EACCES")))(
        mcpChannels.install,
        CLAUDE.id,
      ),
    ).toEqual({ status: "failed" });
    // A bridge with no proof couldn't check the server: no extension is written for it.
    const unproved = fakeService();
    unproved.proofOf.mockResolvedValue(null);
    const extensions = fakeExtensions();
    expect(await handlers(unproved, extensions)(mcpChannels.install, CLAUDE.id)).toEqual({
      status: "unknown",
    });
    expect(extensions.install).not.toHaveBeenCalled();
  });

  it("opens VS Code's install link for a paired app, at its own address, with no proof and no key (5.13, AIA-19)", async () => {
    const opened: string[] = [];
    const service = fakeService();
    const call = handlers(service, fakeExtensions(), async (url) => {
      opened.push(url);
    });

    expect(await call(mcpChannels.install, VS_CODE.id)).toEqual({ status: "opened" });
    expect(opened).toHaveLength(1);
    const [link] = opened;
    expect(link).toMatch(/^vscode:mcp\/install\?/);
    const server = JSON.parse(decodeURIComponent(link?.split("?")[1] ?? ""));
    expect(server).toEqual({
      name: "webforge",
      type: "http",
      url: `http://127.0.0.1:51234/mcp/${VS_CODE.id}`,
    });
    expect(service.proofOf).not.toHaveBeenCalled();
  });

  it("opens no link while off or for an app that's gone, and says when nothing opened it", async () => {
    const openExternal = vi.fn(async () => undefined);
    expect(
      await handlers(
        fakeService({ port: null }),
        fakeExtensions(),
        openExternal,
      )(mcpChannels.install, VS_CODE.id),
    ).toEqual({ status: "off" });
    expect(
      await handlers(
        fakeService(),
        fakeExtensions(),
        openExternal,
      )(mcpChannels.install, "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5"),
    ).toEqual({ status: "unknown" });
    expect(openExternal).not.toHaveBeenCalled();
    expect(
      await handlers(fakeService(), fakeExtensions(), async () => {
        throw new Error("No application is associated with the specified file");
      })(mcpChannels.install, VS_CODE.id),
    ).toEqual({ status: "failed" });
  });

  it("installs each app as its kind does, and nothing for one set up by hand (#980)", async () => {
    const extensions = fakeExtensions();
    const openExternal = vi.fn(async () => undefined);
    const call = handlers(fakeService(), extensions, openExternal);
    expect(await call(mcpChannels.install, VS_CODE.id)).toEqual({ status: "opened" });
    expect(extensions.install).not.toHaveBeenCalled();
    expect(openExternal).toHaveBeenCalledOnce();
    expect(await call(mcpChannels.install, CURSOR.id)).toEqual({ status: "unknown" });
    expect(openExternal).toHaveBeenCalledOnce();
    expect(extensions.install).not.toHaveBeenCalled();
  });

  it("checks what it's given, and refuses a renderer it doesn't trust", async () => {
    const fake = setUp(fakeService());
    await expect(fake.invokeRaw(mcpChannels.remove, "not an id")).rejects.toThrow(IPC_FAILED);
    await expect(fake.invokeRaw(mcpChannels.install, "https://example.com")).rejects.toThrow(
      IPC_FAILED,
    );
    await expect(fake.invokeRaw(mcpChannels.setEnabled, "yes")).rejects.toThrow(IPC_FAILED);
    await expect(fake.invokeFrom("https://elsewhere.example/", mcpChannels.status)).rejects.toThrow(
      IPC_FAILED,
    );
  });
});
