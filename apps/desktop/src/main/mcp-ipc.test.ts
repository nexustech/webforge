import { describe, expect, it, vi } from "vitest";
import { ipcContract } from "../shared/ipc-contract.js";
import type { PairedApp, Pairing } from "./ai-apps.js";
import { clientInstalls } from "./ai-clients/index.js";
import type { ExtensionPairing } from "./claude-extension.js";
import { type ContractEntry, fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { IPC_FAILED } from "./ipc.js";
import { registerMcpHandlers } from "./mcp-ipc.js";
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
const KEY = "k".repeat(43);

/** A service whose status, apps and answers a test sets. */
function fakeService(
  status: Partial<McpServiceStatus> = {},
  paired: readonly PairedApp[] = [CLAUDE, VS_CODE, CURSOR],
) {
  let current: McpServiceStatus = {
    enabled: true,
    port: 51_234,
    moved: false,
    connected: [],
    unasked: new Map(),
    ...status,
  };
  let apps: PairedApp[] = [...paired];
  const service = {
    start: vi.fn(async () => undefined),
    setEnabled: vi.fn(async (enabled: boolean) => {
      current = { ...current, enabled, port: enabled ? 51_234 : null };
    }),
    seenMoved: vi.fn(async () => undefined),
    setUnasked: vi.fn((id: string, minutes: number | null) => {
      const unasked = new Map(current.unasked);
      if (minutes === null) unasked.delete(id);
      else unasked.set(id, 1_000_000 + minutes * 60_000);
      current = { ...current, unasked };
    }),
    add: vi.fn(
      async (name: string): Promise<Pairing> => ({
        status: "paired",
        app: { id: "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5", name, pairedAt: 3, claimedAt: null },
        key: KEY,
        proof: "p".repeat(43),
      }),
    ),
    remove: vi.fn(async (id: string) => {
      apps = apps.filter((app) => app.id !== id);
    }),
    list: vi.fn(async () => apps),
    proofOf: vi.fn(async (id: string) =>
      apps.some((app) => app.id === id) ? "p".repeat(43) : null,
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

/**
 * Each call, with any arguments, from the app's page, or from another frame when `trusted` is
 * false (#1981).
 */
function handlers(
  service: McpService,
  trusted = true,
  extensions = fakeExtensions(),
  openExternal: (url: string) => Promise<void> = async () => undefined,
) {
  const fake = fakeIpc();
  registerMcpHandlers(
    fake.ipc,
    trustedSender,
    service,
    clientInstalls({ extensions, openExternal }),
  );
  return (entry: ContractEntry, ...args: unknown[]) =>
    trusted
      ? fake.invokeRaw(entry, ...args)
      : fake.invokeFrom("https://elsewhere.example/", entry, ...args);
}

describe("the mcp IPC calls (4.9)", () => {
  it("shows AI apps: on, at which address, each app and whether it's connected", async () => {
    const call = handlers(fakeService({ connected: [CLAUDE.id] }, [CLAUDE]));

    expect(await call(ipcContract.mcpStatus)).toEqual({
      enabled: true,
      address: "http://127.0.0.1:51234/mcp",
      moved: false,
      apps: [{ id: CLAUDE.id, name: "Claude", claimed: true, connected: true, unaskedUntil: null }],
    });
  });

  it("lets an app work without asking for a while, or no longer, and says until when (5.35)", async () => {
    const service = fakeService({}, [CLAUDE]);
    const call = handlers(service);

    expect(await call(ipcContract.mcpSetUnasked, CLAUDE.id, 60)).toMatchObject({
      apps: [{ id: CLAUDE.id, unaskedUntil: 1_000_000 + 3_600_000 }],
    });
    expect(service.setUnasked).toHaveBeenCalledWith(CLAUDE.id, 60);
    expect(await call(ipcContract.mcpSetUnasked, CLAUDE.id, null)).toMatchObject({
      apps: [{ id: CLAUDE.id, unaskedUntil: null }],
    });
  });

  it("pairs an app while on, with its key once and the address to give it", async () => {
    const service = fakeService();
    const call = handlers(service);

    expect(await call(ipcContract.mcpAdd, "Cursor", "other")).toEqual({
      status: "paired",
      app: expect.objectContaining({ name: "Cursor", claimed: false, connected: false }),
      key: KEY,
      address: "http://127.0.0.1:51234/mcp",
    });
    service.add.mockResolvedValueOnce({ status: "name-taken" });
    expect(await call(ipcContract.mcpAdd, "Claude", "claude")).toEqual({ status: "name-taken" });
  });

  it("pairs nothing while off, nor when the key can't be kept", async () => {
    expect(
      await handlers(fakeService({ enabled: false, port: null }))(
        ipcContract.mcpAdd,
        "Cursor",
        "other",
      ),
    ).toEqual({ status: "off" });
    const service = fakeService();
    service.add.mockRejectedValueOnce(new Error("encryption-unavailable"));
    expect(await handlers(service)(ipcContract.mcpAdd, "Cursor", "other")).toEqual({
      status: "failed",
    });
  });

  it("turns AI apps on and off, and says so even when it couldn't start listening", async () => {
    const service = fakeService({ enabled: false, port: null });
    const call = handlers(service);

    expect(await call(ipcContract.mcpSetEnabled, true)).toMatchObject({ enabled: true });
    expect(await call(ipcContract.mcpSetEnabled, false)).toMatchObject({
      enabled: false,
      address: null,
    });
    service.setEnabled.mockRejectedValueOnce(new Error("No free port"));
    expect(await call(ipcContract.mcpSetEnabled, true)).toMatchObject({ address: null });
  });

  it("removes an app, and its Claude Desktop extension", async () => {
    const service = fakeService({}, [CLAUDE]);
    const extensions = fakeExtensions();

    expect(
      await handlers(service, true, extensions)(ipcContract.mcpRemove, CLAUDE.id),
    ).toMatchObject({
      apps: [],
    });
    expect(service.remove).toHaveBeenCalledWith(CLAUDE.id);
    expect(extensions.remove).toHaveBeenCalledWith(CLAUDE.id);
  });

  it("writes a paired app's Claude Desktop extension with the address and its proof, and opens it", async () => {
    const extensions = fakeExtensions();
    const call = handlers(fakeService(), true, extensions);

    expect(await call(ipcContract.mcpInstall, CLAUDE.id)).toEqual({ status: "opened" });
    expect(extensions.install).toHaveBeenCalledWith({
      appId: CLAUDE.id,
      address: "http://127.0.0.1:51234/mcp",
      proof: "p".repeat(43),
      pairedAt: CLAUDE.pairedAt,
    });
  });

  it("says when nothing opened the extension, and why none was written", async () => {
    expect(
      await handlers(
        fakeService(),
        true,
        fakeExtensions("shown"),
      )(ipcContract.mcpInstall, CLAUDE.id),
    ).toEqual({ status: "shown" });
    expect(await handlers(fakeService({ port: null }))(ipcContract.mcpInstall, CLAUDE.id)).toEqual({
      status: "off",
    });
    expect(
      await handlers(fakeService())(ipcContract.mcpInstall, "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5"),
    ).toEqual({ status: "unknown" });
    expect(
      await handlers(
        fakeService(),
        true,
        fakeExtensions(new Error("EACCES")),
      )(ipcContract.mcpInstall, CLAUDE.id),
    ).toEqual({ status: "failed" });
  });

  it("opens VS Code's install link for a paired app, at the address, with no key (5.13)", async () => {
    const opened: string[] = [];
    const call = handlers(fakeService(), true, fakeExtensions(), async (url) => {
      opened.push(url);
    });

    expect(await call(ipcContract.mcpInstall, VS_CODE.id)).toEqual({ status: "opened" });
    expect(opened).toHaveLength(1);
    const [link] = opened;
    expect(link).toMatch(/^vscode:mcp\/install\?/);
    const server = JSON.parse(decodeURIComponent(link?.split("?")[1] ?? ""));
    expect(server).toMatchObject({ url: "http://127.0.0.1:51234/mcp" });
    expect(link).not.toContain(KEY);
    expect(link).not.toContain("p".repeat(43));
  });

  it("opens no link while off or for an app that's gone, and says when nothing opened it", async () => {
    const openExternal = vi.fn(async () => undefined);
    expect(
      await handlers(
        fakeService({ port: null }),
        true,
        fakeExtensions(),
        openExternal,
      )(ipcContract.mcpInstall, VS_CODE.id),
    ).toEqual({ status: "off" });
    expect(
      await handlers(
        fakeService(),
        true,
        fakeExtensions(),
        openExternal,
      )(ipcContract.mcpInstall, "1c2d3e4f-5a6b-4c7d-8e9f-a0b1c2d3e4f5"),
    ).toEqual({ status: "unknown" });
    expect(openExternal).not.toHaveBeenCalled();
    expect(
      await handlers(fakeService(), true, fakeExtensions(), async () => {
        throw new Error("No application is associated with the specified file");
      })(ipcContract.mcpInstall, VS_CODE.id),
    ).toEqual({ status: "failed" });
  });

  it("installs each app as its kind does, and nothing for one set up by hand (#980)", async () => {
    const extensions = fakeExtensions();
    const openExternal = vi.fn(async () => undefined);
    const call = handlers(fakeService(), true, extensions, openExternal);
    expect(await call(ipcContract.mcpInstall, VS_CODE.id)).toEqual({ status: "opened" });
    expect(extensions.install).not.toHaveBeenCalled();
    expect(openExternal).toHaveBeenCalledOnce();
    expect(await call(ipcContract.mcpInstall, CURSOR.id)).toEqual({ status: "unknown" });
    expect(openExternal).toHaveBeenCalledOnce();
    expect(extensions.install).not.toHaveBeenCalled();
  });

  it("checks what it's given, and refuses a renderer it doesn't trust", async () => {
    const call = handlers(fakeService());
    await expect(call(ipcContract.mcpRemove, "not an id")).rejects.toThrow(IPC_FAILED);
    await expect(call(ipcContract.mcpInstall, "https://example.com")).rejects.toThrow(IPC_FAILED);
    await expect(call(ipcContract.mcpSetEnabled, "yes")).rejects.toThrow(IPC_FAILED);
    await expect(handlers(fakeService(), false)(ipcContract.mcpStatus)).rejects.toThrow(IPC_FAILED);
  });
});
