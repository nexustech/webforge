import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { t } from "@webforge/i18n/main";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it, vi } from "vitest";
import type { AiRequest, AiResponse } from "../../shared/ipc/ai.js";
import { createCredentialStore } from "../credential-store.js";
import { reversingCipher } from "../credential-store.test-helper.js";
import { createJsonStore } from "../json-store.js";
import { siteChoices } from "../site/site-brief.js";
import { aiAppsFileSchema, createAiApps, NO_AI_APPS } from "./ai-apps.js";
import { CODE_TRIES } from "./mcp-limits.js";
import type { McpListener, McpListenerOptions } from "./mcp-listener.js";
import { answerMainTool, createMcpService } from "./mcp-service.js";

const tempDir = tempDirFactory("webforge-mcp-service-");

/** Two sites' project ids. */
const ROSA = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const MARCO = "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b";

/** A service with a fake listener, which takes `busy` ports as taken; the ports drawn in turn. */
function setUp(
  busy: readonly number[] = [],
  drawn: readonly number[] = [50_001, 50_002],
  refusal = "EADDRINUSE",
) {
  const dir = tempDir();
  const apps = createAiApps(
    createJsonStore(join(dir, "ai-apps.json"), aiAppsFileSchema, {
      empty: NO_AI_APPS,
      onDamaged: "move-aside",
    }),
    createCredentialStore(join(dir, "credentials.json"), reversingCipher()),
  );
  const listened: McpListenerOptions[] = [];
  const disconnected: string[] = [];
  let closed = 0;
  const listen = vi.fn(async (options: McpListenerOptions): Promise<McpListener> => {
    if (busy.includes(options.port)) throw Object.assign(new Error("taken"), { code: refusal });
    listened.push(options);
    return {
      port: options.port,
      connectedApps: () => [],
      disconnect: async (id) => {
        disconnected.push(id);
      },
      close: async () => {
        closed += 1;
      },
    };
  });
  const ports = [...drawn];
  const saveVersionBefore = vi.fn(
    async (_opening: string, _name: string): Promise<"saved" | "failed"> => "saved",
  );
  // The opening of the site open now, by its session id, and which site it is, by its project id.
  let opening: string | undefined = "session-1";
  let projectId: string | undefined = ROSA;
  const ask = vi.fn(
    async (_request: AiRequest, _appId?: string): Promise<AiResponse> => ({
      status: "done",
      data: {},
    }),
  );
  const cancel = vi.fn((_appId: string) => undefined);
  const changeStatus = vi.fn(
    (_input: unknown, _appId: string): AiResponse => ({ status: "not-found", message: "none" }),
  );
  const briefs = {
    ask: vi.fn(async () => ({ status: "declined", message: "closed" }) as const),
    choices: () => ({ status: "done", data: siteChoices([]) }) as const,
    status: vi.fn(() => ({ status: "not-found", message: "none" }) as const),
  };
  const service = createMcpService({
    apps,
    ask,
    cancel,
    changeStatus,
    info: { name: "Webforge", version: "1" },
    saveVersionBefore,
    opening: () => opening,
    projectId: () => projectId,
    briefs,
    listen,
    drawPort: () => ports.shift() ?? 59_999,
  });
  return {
    dir,
    apps,
    service,
    listen,
    listened,
    disconnected,
    saveVersionBefore,
    ask,
    cancel,
    changeStatus,
    briefs,
    closed: () => closed,
    /** Opens the site `project` as opening `session`; or, with none, closes it. */
    open: (session: string | undefined, project = ROSA) => {
      opening = session;
      projectId = session === undefined ? undefined : project;
    },
  };
}

describe("the MCP service (4.9, ADR 0021)", () => {
  it("listens on nothing while AI apps is off, as it is at first", async () => {
    const { service, listen } = setUp();

    await service.start();

    expect(listen).not.toHaveBeenCalled();
    expect(await service.status()).toEqual({
      enabled: false,
      port: null,
      moved: false,
      lost: false,
      connected: [],
      unasked: new Set(),
    });
  });

  it("listens once on, on a port drawn once and remembered, and stops when off", async () => {
    const first = setUp();
    await first.service.setEnabled(true);
    expect(await first.service.status()).toMatchObject({ enabled: true, port: 50_001 });
    expect(await first.apps.port()).toBe(50_001);

    await first.service.setEnabled(false);
    expect(first.closed()).toBe(1);
    expect(await first.service.status()).toMatchObject({ enabled: false, port: null });

    // Webforge started again: the same port.
    await first.service.setEnabled(true);
    expect(first.listened.map(({ port }) => port)).toEqual([50_001, 50_001]);
  });

  it("draws another port only when the remembered one is taken, and says the apps must be added again", async () => {
    const { apps, service } = setUp([50_001], [50_002]);
    await apps.setPort(50_001);

    await service.setEnabled(true);

    expect(await service.status()).toMatchObject({ port: 50_002, moved: true });
    expect(await apps.port()).toBe(50_002);
  });

  it("draws another port when Windows has reserved the remembered one (EACCES, 5.6)", async () => {
    const { apps, service } = setUp([50_001], [50_002], "EACCES");
    await apps.setPort(50_001);

    await service.setEnabled(true);

    expect(await service.status()).toMatchObject({ port: 50_002, moved: true });
  });

  it("removes the apps that connect directly when the port moves, and says so until seen (S27)", async () => {
    const { apps, service } = setUp([50_001], [50_002]);
    await apps.setPort(50_001);
    const cursor = await service.add("Cursor", "other");
    const claude = await service.add("Claude Desktop", "claude");
    if (cursor.status !== "paired" || claude.status !== "paired") throw new Error("not paired");

    await service.setEnabled(true);

    // Cursor's address is stale, and its requests may have gone to whatever took the old port: it's
    // gone. Claude Desktop's bridge checks it's Webforge before sending anything, so it stays.
    expect((await service.list()).map(({ name }) => name)).toEqual(["Claude Desktop"]);
    expect(await apps.find(cursor.app.id)).toBeUndefined();
    expect(await apps.find(claude.app.id)).toMatchObject({ name: "Claude Desktop" });

    // Kept in the file, past a restart, until the person has seen it.
    await service.setEnabled(false);
    await service.setEnabled(true);
    expect((await service.status()).moved).toBe(true);
    await service.seen("moved");
    expect((await service.status()).moved).toBe(false);
  });

  it("says the list was lost until that's seen, and nothing else's seeing takes it away (#3165)", async () => {
    const { dir, service } = setUp();
    writeFileSync(join(dir, "ai-apps.json"), "{ cut off");

    await service.start();
    expect(await service.status()).toMatchObject({ enabled: false, lost: true });
    await service.seen("moved");
    expect((await service.status()).lost).toBe(true);
    await service.seen("lost");

    expect((await service.status()).lost).toBe(false);
  });

  it("starts listening as Webforge starts, if AI apps was left on", async () => {
    const { apps, service } = setUp();
    await apps.setEnabled(true);

    await service.start();

    expect((await service.status()).port).toBe(50_001);
  });

  it("brings the pairings made with a key up to date as it starts, without waiting for it (AIA-19)", async () => {
    const { apps, service, listen } = setUp();
    await apps.setEnabled(true);
    // An upgrade that never ends, as a keychain that never answers would leave it.
    const upgrade = vi.spyOn(apps, "upgrade").mockReturnValue(new Promise<void>(() => undefined));

    await service.start();

    expect(upgrade).toHaveBeenCalledOnce();
    expect(listen).toHaveBeenCalledOnce();
    expect((await service.status()).port).toBe(50_001);
  });

  it("names a request by its paired app, or else as the unlisted app, and says when an app isn't paired", async () => {
    const { service, listened } = setUp();
    await service.setEnabled(true);
    const pairing = await service.add("Cursor", "other");
    if (pairing.status !== "paired") throw new Error("not paired");
    const [options] = listened;
    if (options === undefined) throw new Error("not listening");

    expect(await options.appOf(pairing.app.id)).toEqual({ id: pairing.app.id, name: "Cursor" });
    expect(await options.appOf("6f1c1b8e-6a43-4f53-9a0b-4a4f8f3c2d11")).toBeUndefined();
    expect(options.unlisted).toEqual({ id: "unlisted", name: "Unlisted AI app" });
    expect(options.notPaired).toBe(t("aiApps.notPaired"));
  });

  it("claims a paired app's pairing when it connects, and claims nothing for the unlisted app", async () => {
    const { apps, service, listened } = setUp();
    await service.setEnabled(true);
    const pairing = await service.add("Cursor", "other");
    if (pairing.status !== "paired") throw new Error("not paired");
    const [options] = listened;
    if (options === undefined) throw new Error("not listening");
    options.connected(options.unlisted);
    // What the callback runs, awaited: the unlisted app is no listed app, so it claims nothing.
    await apps.connected(options.unlisted.id);
    expect((await service.list())[0]?.claimedAt).toBeNull();

    options.connected({ id: pairing.app.id, name: "Cursor" });
    await vi.waitFor(async () => expect((await service.list())[0]?.claimedAt).not.toBeNull());
  });

  it("cuts a removed app off at once", async () => {
    const { apps, service, disconnected } = setUp();
    await service.setEnabled(true);
    const pairing = await service.add("Claude", "other");
    if (pairing.status !== "paired") throw new Error("not paired");
    const { app } = pairing;

    await service.remove(app.id);

    expect(disconnected).toEqual([app.id]);
    expect(await service.list()).toEqual([]);
    expect(await apps.find(app.id)).toBeUndefined();
  });

  it("gives a paired app's proof to its bridge's challenge, and none for an app it doesn't list", async () => {
    const { apps, service, listened } = setUp();
    await service.setEnabled(true);
    const pairing = await service.add("Claude Desktop", "claude");
    if (pairing.status !== "paired") throw new Error("not paired");
    const [options] = listened;
    if (options === undefined) throw new Error("not listening");
    const stored = vi.spyOn(apps, "proofOf");

    expect(await options.proofOf(pairing.app.id)).toBe(pairing.proof);
    expect(await service.proofOf(pairing.app.id)).toBe(pairing.proof);
    // A made-up id never reaches the credential store.
    stored.mockClear();
    expect(await options.proofOf("6f1c1b8e-6a43-4f53-9a0b-4a4f8f3c2d11")).toBeNull();
    expect(stored).not.toHaveBeenCalled();

    await service.remove(pairing.app.id);
    expect(await options.proofOf(pairing.app.id)).toBeNull();
  });
});

/** A client on a new connection of `app` to what the service listens with. */
async function connection(options: McpListenerOptions, app: { id: string; name: string }) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await options.serverFor(app).connect(serverSide);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(clientSide);
  return client;
}

describe("an app working without asking (UA-2, UA-9)", () => {
  const theme = { name: "setThemeTokens", arguments: { tokens: { spacing: "roomy" } } };
  /** The commands the window was asked, as main sent them. */
  const commandsAsked = (ask: ReturnType<typeof setUp>["ask"]) =>
    ask.mock.calls.map(([request]) => request).filter((request) => request.kind === "command");
  /** A paired app, connected, on a service listening. */
  const pairedAndConnected = async (fixture: ReturnType<typeof setUp>) => {
    await fixture.service.setEnabled(true);
    const [options] = fixture.listened;
    if (options === undefined) throw new Error("not listening");
    const pairing = await fixture.service.add("Claude Code", "claudeCode");
    if (pairing.status !== "paired") throw new Error(pairing.status);
    const app = { id: pairing.app.id, name: pairing.app.name };
    return { app, client: await connection(options, app) };
  };

  it("says so with the app's commands on the site it was ticked for, until it's unticked", async () => {
    const fixture = setUp();
    const { service, ask, saveVersionBefore } = fixture;
    const { app, client } = await pairedAndConnected(fixture);

    await client.callTool(theme);
    expect(commandsAsked(ask)[0]).toMatchObject({ appId: app.id });
    expect(commandsAsked(ask)[0]).not.toHaveProperty("unasked");

    await service.setUnasked(app.id, ROSA, true);
    expect((await service.status()).unasked).toEqual(new Set([app.id]));
    await client.callTool(theme);
    expect(commandsAsked(ask)[1]).toMatchObject({ appId: app.id, unasked: true });
    // The version before the app's first change is saved as ever.
    expect(saveVersionBefore).toHaveBeenCalledOnce();

    // No time runs out: it's on until the person unticks it, and then the next change asks.
    await service.setUnasked(app.id, ROSA, false);
    await client.callTool(theme);
    expect(commandsAsked(ask)[2]).not.toHaveProperty("unasked");
    expect((await service.status()).unasked.size).toBe(0);
  });

  it("stays on across closing and opening the site again, and for that site only", async () => {
    const fixture = setUp();
    const { service, ask, open } = fixture;
    const { app, client } = await pairedAndConnected(fixture);
    await service.setUnasked(app.id, ROSA, true);

    open(undefined);
    expect((await service.status()).unasked.size).toBe(0);
    // The same site opened again, a new opening of it: still on.
    open("session-2");
    await client.callTool(theme);
    expect(commandsAsked(ask)[0]).toMatchObject({ unasked: true });
    // Another site asks.
    open("session-3", MARCO);
    expect((await service.status()).unasked.size).toBe(0);
    await client.callTool(theme);
    expect(commandsAsked(ask)[1]).not.toHaveProperty("unasked");
  });

  it("stays on across a restart: a new service over the same file", async () => {
    const fixture = setUp();
    const { app } = await pairedAndConnected(fixture);
    await fixture.service.setUnasked(app.id, ROSA, true);

    const restarted = createMcpService({
      apps: fixture.apps,
      ask: fixture.ask,
      changeStatus: fixture.changeStatus,
      info: { name: "Webforge", version: "1" },
      saveVersionBefore: fixture.saveVersionBefore,
      opening: () => "session-9",
      projectId: () => ROSA,
      briefs: fixture.briefs,
      listen: fixture.listen,
    });

    expect((await restarted.status()).unasked).toEqual(new Set([app.id]));
  });

  it("asks when another opening begins while it reads whether the app is ticked (D7, R6)", async () => {
    const fixture = setUp();
    const { app, client } = await pairedAndConnected(fixture);
    await fixture.service.setUnasked(app.id, ROSA, true);
    // Each read of the file is slow enough for a hand-off: a new opening starts during it.
    const list = fixture.apps.list.bind(fixture.apps);
    let openings = 1;
    vi.spyOn(fixture.apps, "list").mockImplementation(async () => {
      openings += 1;
      fixture.open(`session-${openings}`);
      return list();
    });

    await client.callTool(theme);

    expect(commandsAsked(fixture.ask)[0]).not.toHaveProperty("unasked");
  });

  it("asks when AI apps' file can't be read", async () => {
    const fixture = setUp();
    const { app, client } = await pairedAndConnected(fixture);
    await fixture.service.setUnasked(app.id, ROSA, true);
    vi.spyOn(fixture.apps, "list").mockRejectedValue(new Error("locked"));

    await client.callTool(theme);

    expect(commandsAsked(fixture.ask)[0]).not.toHaveProperty("unasked");
  });

  it("never names the unlisted app in its commands, so each one asks (AIA-19)", async () => {
    const { service, listened, ask } = setUp();
    await service.setEnabled(true);
    const [options] = listened;
    if (options === undefined) throw new Error("not listening");
    const client = await connection(options, options.unlisted);

    await client.callTool(theme);

    const [asked] = commandsAsked(ask);
    expect(asked).toMatchObject({ kind: "command", app: "Unlisted AI app" });
    expect(asked).not.toHaveProperty("appId");
    expect(asked).not.toHaveProperty("unasked");
  });

  it("ends when the app is removed, and never marks a query", async () => {
    const fixture = setUp();
    const { service, ask } = fixture;
    const { app, client } = await pairedAndConnected(fixture);
    await service.setUnasked(app.id, ROSA, true);
    await client.callTool({ name: "outline", arguments: {} });
    expect(ask.mock.calls[0]?.[0]).toEqual({ kind: "query", name: "outline", input: {} });

    await service.remove(app.id);
    expect((await service.status()).unasked.size).toBe(0);
    expect(await fixture.apps.list()).toEqual([]);
  });
});

describe("an app giving up on a change waiting for the person (5.34, UA-1)", () => {
  const claude = { id: "app-1", name: "Claude" };

  it("closes the question when the app cancels its request or disconnects, never for a query", async () => {
    const { service, listened, ask, cancel } = setUp();
    await service.setEnabled(true);
    const [options] = listened;
    if (options === undefined) throw new Error("not listening");
    // The window asks the person, and answers only once the app's question closes.
    let close: (response: AiResponse) => void = () => undefined;
    ask.mockImplementation(async (request) =>
      request.kind === "query"
        ? { status: "done", data: {} }
        : new Promise<AiResponse>((resolve) => {
            close = resolve;
          }),
    );

    const client = await connection(options, claude);
    const stop = new AbortController();
    const asked = client.callTool(
      { name: "setThemeTokens", arguments: { tokens: { spacing: "roomy" } } },
      undefined,
      { signal: stop.signal },
    );
    await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce());
    expect(cancel).not.toHaveBeenCalled();
    stop.abort();
    await expect(asked).rejects.toThrow();
    await vi.waitFor(() => expect(cancel).toHaveBeenCalledExactlyOnceWith("app-1"));
    close({ status: "busy", message: "closed unanswered" });

    // Disconnecting gives up too.
    const again = await connection(options, claude);
    void again
      .callTool({ name: "setThemeTokens", arguments: { tokens: { spacing: "roomy" } } })
      .catch(() => undefined);
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(2));
    await again.close();
    await vi.waitFor(() => expect(cancel).toHaveBeenCalledTimes(2));
    close({ status: "busy", message: "closed unanswered" });

    // A query waits on no one: giving up on it closes nothing.
    const reader = await connection(options, claude);
    await reader.callTool({ name: "outline", arguments: {} });
    expect(cancel).toHaveBeenCalledTimes(2);
  });
});

describe("the version before an AI app's changes (S20)", () => {
  const claude = { id: "app-1", name: "Claude" };

  it("is saved before an app's first command in each opening of the site, once however often it reconnects, and never for a query (S26)", async () => {
    const { service, listened, saveVersionBefore, ask, open } = setUp();
    await service.setEnabled(true);
    const [options] = listened;
    if (options === undefined) throw new Error("not listening");

    const first = await connection(options, claude);
    await first.callTool({ name: "outline", arguments: {} });
    // Checking a theme change makes none (AS-6).
    await first.callTool({ name: "checkThemeTokens", arguments: { tokens: { spacing: "roomy" } } });
    expect(saveVersionBefore).not.toHaveBeenCalled();
    await first.callTool({ name: "addPage", arguments: { title: "Menu" } });
    await first.callTool({ name: "addPage", arguments: { title: "Team" } });
    expect(saveVersionBefore).toHaveBeenCalledExactlyOnceWith(
      "session-1",
      "Before Claude's changes",
    );
    expect(ask).toHaveBeenCalledTimes(4);

    // Reconnecting adds none: the app can't push its own version out with versions (S26).
    for (let again = 0; again < 3; again++) {
      const next = await connection(options, claude);
      await next.callTool({ name: "addPage", arguments: { title: `Shop ${again}` } });
    }
    expect(saveVersionBefore).toHaveBeenCalledTimes(1);

    // Another app has its own; another opening of the site, another for each.
    const other = await connection(options, { id: "app-3", name: "Cursor" });
    await other.callTool({ name: "addPage", arguments: { title: "Blog" } });
    expect(saveVersionBefore).toHaveBeenLastCalledWith("session-1", "Before Cursor's changes");
    open("session-2");
    const later = await connection(options, claude);
    await later.callTool({ name: "addPage", arguments: { title: "News" } });
    expect(saveVersionBefore).toHaveBeenCalledTimes(3);
  });

  it("saves none for a plan, valid or not: the person's Allow saves one, so an invalid plan saves nothing (S26)", async () => {
    const { service, listened, saveVersionBefore, ask } = setUp();
    await service.setEnabled(true);
    const [options] = listened;
    if (options === undefined) throw new Error("not listening");
    const plan = {
      title: "Build the site",
      commands: [{ name: "addPage", input: { title: "Menu" } }],
    };

    const client = await connection(options, claude);
    await client.callTool({ name: "plan", arguments: plan });
    await client.callTool({ name: "plan", arguments: {} });
    expect(saveVersionBefore).not.toHaveBeenCalled();
    expect(ask).toHaveBeenCalled();
    // A single command still takes the app's first version.
    await client.callTool({ name: "addPage", arguments: { title: "Team" } });
    expect(saveVersionBefore).toHaveBeenCalledOnce();
  });

  it("saves none with no site open, and tries again after one that wasn't saved", async () => {
    const { service, listened, saveVersionBefore, open } = setUp();
    open(undefined);
    await service.setEnabled(true);
    const [options] = listened;
    if (options === undefined) throw new Error("not listening");
    const client = await connection(options, claude);
    await client.callTool({ name: "addPage", arguments: { title: "Team" } });
    expect(saveVersionBefore).not.toHaveBeenCalled();

    open("session-1");
    saveVersionBefore.mockResolvedValueOnce("failed");
    await client.callTool({ name: "addPage", arguments: { title: "Menu" } });
    await client.callTool({ name: "addPage", arguments: { title: "News" } });
    await client.callTool({ name: "addPage", arguments: { title: "Shop" } });
    expect(saveVersionBefore).toHaveBeenCalledTimes(2);
  });

  /**
   * Two of Claude's commands at once, on a version save that waits to fail: the second command
   * waits on the first's save. `failFirst` fails it.
   */
  const twoCommandsOnASlowSave = async () => {
    const fixture = setUp();
    let failFirst: (result: "failed") => void = () => undefined;
    fixture.saveVersionBefore.mockImplementationOnce(
      () =>
        new Promise((settle) => {
          failFirst = settle;
        }),
    );
    await fixture.service.setEnabled(true);
    const [options] = fixture.listened;
    if (options === undefined) throw new Error("not listening");
    const client = await connection(options, claude);
    const both = Promise.all([
      client.callTool({ name: "addPage", arguments: { title: "Menu" } }),
      client.callTool({ name: "addPage", arguments: { title: "News" } }),
    ]);
    await vi.waitFor(() => expect(fixture.saveVersionBefore).toHaveBeenCalledOnce());
    return { ...fixture, client, both, failFirst: () => failFirst("failed") };
  };

  it("has a command that waited on a version that wasn't saved try again itself (#2557)", async () => {
    const { client, both, failFirst, saveVersionBefore, ask } = await twoCommandsOnASlowSave();
    failFirst();
    await both;

    expect(saveVersionBefore).toHaveBeenCalledTimes(2);
    expect(ask).toHaveBeenCalledTimes(2);
    // Saved by the second, so the next command saves none.
    await client.callTool({ name: "addPage", arguments: { title: "Shop" } });
    expect(saveVersionBefore).toHaveBeenCalledTimes(2);
  });

  it("tries again for the opening it waited in, never the one open now (#2557)", async () => {
    const { client, both, failFirst, saveVersionBefore, open } = await twoCommandsOnASlowSave();
    // Another site opens while the first's version is saved, which then fails.
    open("session-2");
    failFirst();
    await both;

    // The retry is for the opening before, which Version History refuses as ended.
    expect(saveVersionBefore).toHaveBeenCalledTimes(2);
    expect(saveVersionBefore).toHaveBeenLastCalledWith("session-1", "Before Claude's changes");
    // The new opening's first command saves its own.
    await client.callTool({ name: "addPage", arguments: { title: "Shop" } });
    expect(saveVersionBefore).toHaveBeenLastCalledWith("session-2", "Before Claude's changes");
  });

  it("isn't saved for a brief, which is the app's by its id, not its name (4.12a)", async () => {
    const { service, listened, saveVersionBefore, briefs } = setUp();
    await service.setEnabled(true);
    const [options] = listened;
    if (options === undefined) throw new Error("not listening");

    // Removed and added again under the same name: another pairing, which can't read the first's.
    const client = await connection(options, { id: "app-2", name: "Claude" });
    await client.callTool({ name: "createSiteFromBrief", arguments: {} });
    await client.callTool({ name: "briefStatus", arguments: { briefId: "brief-1" } });

    expect(saveVersionBefore).not.toHaveBeenCalled();
    expect(briefs.ask).toHaveBeenCalledWith(expect.anything(), "app-2", expect.anything());
    expect(briefs.status).toHaveBeenCalledWith(expect.anything(), "app-2");
  });

  it("asks main's bridge what became of a change, by the app's id, saving nothing (#1364)", async () => {
    const { service, listened, saveVersionBefore, changeStatus, ask } = setUp();
    await service.setEnabled(true);
    const [options] = listened;
    if (options === undefined) throw new Error("not listening");

    const client = await connection(options, { id: "app-2", name: "Claude" });
    await client.callTool({ name: "changeStatus", arguments: { changeId: 3 } });

    expect(changeStatus).toHaveBeenCalledWith({ changeId: 3 }, "app-2");
    expect(ask).not.toHaveBeenCalled();
    expect(saveVersionBefore).not.toHaveBeenCalled();
  });

  it("lets the command run when the version can't be saved", async () => {
    const { service, listened, saveVersionBefore, ask } = setUp();
    saveVersionBefore.mockResolvedValue("failed");
    await service.setEnabled(true);
    const [options] = listened;
    if (options === undefined) throw new Error("not listening");

    const client = await connection(options, claude);
    const result = await client.callTool({ name: "addPage", arguments: { title: "Menu" } });

    expect(result.isError).toBeUndefined();
    expect(ask).toHaveBeenCalledOnce();
  });
});

describe("main's own tools (4.12a)", () => {
  const main = () => ({
    briefs: {
      ask: vi.fn(async (): Promise<AiResponse> => ({ status: "declined", message: "closed" })),
      choices: vi.fn(() => ({ status: "done", data: siteChoices([]) }) as const),
      status: vi.fn((): AiResponse => ({ status: "not-found", message: "none" })),
    },
    changeStatus: vi.fn((): AiResponse => ({ status: "not-found", message: "none" })),
  });

  it("answers each by its name", async () => {
    const each = main();
    const command = { kind: "command", input: {}, app: "Claude" } as const;

    await answerMainTool(each, { ...command, name: "createSiteFromBrief" }, "app-1");
    await answerMainTool(each, { kind: "query", name: "siteChoices", input: {} }, "app-1");
    await answerMainTool(each, { kind: "query", name: "briefStatus", input: {} }, "app-1");
    await answerMainTool(each, { kind: "query", name: "changeStatus", input: {} }, "app-1");

    expect(each.briefs.ask).toHaveBeenCalledOnce();
    expect(each.briefs.choices).toHaveBeenCalledOnce();
    expect(each.briefs.status).toHaveBeenCalledWith({}, "app-1");
    expect(each.changeStatus).toHaveBeenCalledWith({}, "app-1");
  });

  it("refuses a name it has no tool for, rather than starting a brief (#978)", async () => {
    const each = main();

    const answer = await answerMainTool(
      each,
      { kind: "command", name: "deleteSite", input: {}, app: "Claude" },
      "app-1",
    );

    expect(answer).toEqual({ status: "invalid", message: "There is no such tool." });
    expect(each.briefs.ask).not.toHaveBeenCalled();
    expect(each.briefs.choices).not.toHaveBeenCalled();
    expect(each.briefs.status).not.toHaveBeenCalled();
    expect(each.changeStatus).not.toHaveBeenCalled();
  });
});

describe("the assistant's connection to the tool layer (6.9b, ADR 0026 §1)", () => {
  it("works with AI apps off, as Assistant, with the command layer's tools and Site Check alone", async () => {
    const { service, listen, ask, saveVersionBefore } = setUp();
    const before = vi.fn(async () => undefined);
    const { client, close } = await service.connectAssistant(before, { told: () => [] });
    expect(listen).not.toHaveBeenCalled();

    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).toContain("addNode");
    expect(names).toContain("outline");
    expect(names).toContain("runSiteCheck");
    for (const other of ["openPreview", "requestMedia", "createSiteFromBrief", "siteChoices"]) {
      expect(names).not.toContain(other);
    }
    expect(await client.callTool({ name: "openPreview", arguments: {} })).toMatchObject({
      isError: true,
    });

    // A command is the assistant's, its safety version left to it; a query and a plan take none.
    ask.mockResolvedValueOnce({
      status: "done",
      label: "AI (Assistant): Added page 'Menu'",
      entryId: "h1",
      target: { pageId: "page-1" },
    });
    const added = await client.callTool({ name: "addPage", arguments: { title: "Menu" } });
    expect(ask).toHaveBeenLastCalledWith(
      { kind: "command", name: "addPage", input: { title: "Menu" }, app: "Assistant" },
      "assistant",
      expect.any(Function),
    );
    expect(added.content).toEqual([
      {
        type: "text",
        text: JSON.stringify({
          status: "done",
          label: "AI (Assistant): Added page 'Menu'",
          entryId: "h1",
          target: { pageId: "page-1" },
        }),
      },
    ]);
    await client.callTool({ name: "outline", arguments: {} });
    await client.callTool({ name: "plan", arguments: { steps: [] } });
    expect(before).toHaveBeenCalledTimes(1);
    expect(saveVersionBefore).not.toHaveBeenCalled();
    await close();
  });

  it("sends what the person told it with each command, as it is by then, and no query (#3075)", async () => {
    const { service, ask } = setUp();
    let told: readonly string[] = ["amount:850.00"];
    const { client, close } = await service.connectAssistant(async () => undefined, {
      told: () => told,
    });
    await client.callTool({ name: "outline", arguments: {} });
    await client.callTool({ name: "addPage", arguments: { title: "Menu" } });
    told = ["time:09:00", ...told];
    await client.callTool({ name: "addPage", arguments: { title: "Hours" } });
    expect(ask.mock.calls.map(([request]) => (request as { told?: unknown }).told)).toEqual([
      undefined,
      ["amount:850.00"],
      ["time:09:00", "amount:850.00"],
    ]);
    await close();
  });

  it("gives each reply its own tries at a component's code (#2169)", async () => {
    const { service, ask } = setUp();
    const write = async (times: number) => {
      const { client, close } = await service.connectAssistant(async () => undefined, {
        told: () => [],
      });
      ask.mockClear();
      for (let at = 0; at < times; at++) {
        ask.mockResolvedValueOnce({
          status: "refused",
          message: "It doesn't compile.",
          problems: [{ problem: "It doesn't compile." }],
        });
        await client.callTool({ name: "createComponent", arguments: { source: `code ${at}` } });
      }
      await close();
      return ask.mock.calls.length;
    };
    // The fourth runs nothing; the next reply starts again.
    expect(await write(CODE_TRIES.most + 1)).toBe(CODE_TRIES.most);
    expect(await write(1)).toBe(1);
  });

  it("sends a held reply's requests to its stage in the window (6.9e)", async () => {
    const { service, ask } = setUp();
    const stage = "5d1c2b3a-4f5e-4d6c-8b7a-9e8f7d6c5b4a";
    const { client, close } = await service.connectAssistant(async () => undefined, {
      told: () => [],
      stage,
    });
    await client.callTool({ name: "outline", arguments: {} });
    await client.callTool({ name: "addPage", arguments: { title: "Menu" } });
    expect(ask).toHaveBeenNthCalledWith(
      1,
      { kind: "query", name: "outline", input: {}, stage },
      "assistant",
      expect.any(Function),
    );
    expect(ask).toHaveBeenNthCalledWith(
      2,
      { kind: "command", name: "addPage", input: { title: "Menu" }, app: "Assistant", stage },
      "assistant",
      expect.any(Function),
    );
    await close();
  });

  it("closes its server when the client can't connect (#1028's review)", async () => {
    const { service } = setUp();
    const failed = new Error("no connection");
    const connect = vi.spyOn(Client.prototype, "connect").mockRejectedValueOnce(failed);
    const close = vi.spyOn(Server.prototype, "close");
    try {
      await expect(
        service.connectAssistant(async () => undefined, { told: () => [] }),
      ).rejects.toBe(failed);
      expect(close).toHaveBeenCalledOnce();
    } finally {
      connect.mockRestore();
      close.mockRestore();
    }
  });

  it("never tells an AI app a command's undo step or what it changed", async () => {
    const { service, listened, ask } = setUp();
    await service.setEnabled(true);
    const [options] = listened;
    if (options === undefined) throw new Error("not listening");
    ask.mockResolvedValueOnce({
      status: "done",
      label: "AI (Claude): Added page 'Menu'",
      id: "page-1",
      entryId: "h1",
      target: { pageId: "page-1" },
    });
    const client = await connection(options, { id: "app-1", name: "Claude" });
    const added = await client.callTool({ name: "addPage", arguments: { title: "Menu" } });
    expect(added.content).toEqual([
      {
        type: "text",
        text: JSON.stringify({
          status: "done",
          label: "AI (Claude): Added page 'Menu'",
          id: "page-1",
        }),
      },
    ]);
  });

  it("passes on what an AI app should tell the person: a picture's cleared alt text (#1371)", async () => {
    const { service, listened, ask } = setUp();
    await service.setEnabled(true);
    const [options] = listened;
    if (options === undefined) throw new Error("not listening");
    const note = 'The new picture in "image" has no alt text.';
    ask.mockResolvedValueOnce({
      status: "done",
      label: "AI (Claude): Edited Image image",
      entryId: "h1",
      note,
    });
    const client = await connection(options, { id: "app-1", name: "Claude" });
    const set = await client.callTool({
      name: "updateFields",
      arguments: { location: { pageId: "page-1" }, nodeId: "logo", values: {} },
    });
    expect(set.content).toEqual([
      {
        type: "text",
        text: JSON.stringify({ status: "done", label: "AI (Claude): Edited Image image", note }),
      },
    ]);
  });
});
