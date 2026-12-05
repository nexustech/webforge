import { readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { createSite } from "@webforge/model";
import { ProjectStore, writeSiteZip } from "@webforge/storage";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import type { IpcMain, IpcMainInvokeEvent } from "electron";
import { describe, expect, it, vi } from "vitest";
import type { ProjectResult } from "../shared/ipc-contract.js";
import { createHandOff } from "./hand-off.js";
import { createOpenQueue } from "./open-queue.js";
import { type ProjectDialogs, registerProjectHandlers } from "./project-ipc.js";
import type { ProjectSession } from "./project-session.js";
import { setUsageSink, type UsageEvent } from "./usage.js";

type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>;

const APP_URL = "file:///app/index.html";
const tempDir = tempDirFactory();
const project = {
  name: "Bakery",
  fileName: "Bakery.wforge",
  formatVersion: 1,
  syncService: null,
  sessionId: "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d",
};
const opened: ProjectResult = { status: "opened", project };
const bakery = { name: "Rosa's Bakery", theme: "bistro", template: "cafe" };

function setUp(
  dialogs: Partial<ProjectDialogs> = {},
  options: Partial<Parameters<typeof registerProjectHandlers>[4]> = {},
) {
  const handlers = new Map<string, Handler>();
  const ipc = {
    handle: (channel: string, handler: Handler) => {
      handlers.set(channel, handler);
    },
  } as unknown as Pick<IpcMain, "handle">;
  const session = {
    create: vi.fn(() => opened),
    open: vi.fn(() => opened),
    current: vi.fn(() => project),
    currentPath: vi.fn((): string | undefined => "/sites/Bakery.wforge"),
    openProjectId: vi.fn((): string | undefined => "project-1"),
    readSite: vi.fn(() => ({ status: "empty" })),
    commit: vi.fn(() => ({ status: "saved" })),
    uiState: vi.fn(() => ({ editorMode: "content" })),
    setUiState: vi.fn(() => ({ status: "saved" })),
    saveSiteZip: vi.fn(async (path: string) => ({ status: "saved", fileName: basename(path) })),
    close: vi.fn(async () => undefined),
    staleReason: vi.fn((sessionId: string) =>
      sessionId === project.sessionId ? undefined : "stale-session",
    ),
    // The site as one opening's call reaches it (R6, #663).
    forSession: (sessionId: string) => ({
      current: () => session.current(),
      staleReason: () => session.staleReason(sessionId),
      saveSiteZip: (path: string) => session.saveSiteZip(path),
    }),
  };
  registerProjectHandlers(
    ipc,
    (url) => url === APP_URL,
    session as unknown as ProjectSession,
    {
      chooseNewProjectPath: async () => "/sites/Bakery.wforge",
      chooseProjectToOpen: async () => "/sites/Bakery.wforge",
      chooseSiteZipToSave: async () => "/backups/Bakery.zip",
      chooseSiteZipToOpen: async () => "/backups/Bakery.zip",
      chooseKeptCopyToSave: async () => undefined,
      ...dialogs,
    },
    // A queue of its own unless the test shares one (#1778, #1788).
    { queue: createOpenQueue(), ...options },
  );
  const invoke = (channel: string, senderUrl = APP_URL, ...args: unknown[]) => {
    const handler = handlers.get(channel);
    if (handler === undefined) {
      throw new Error(`No handler for ${channel}`);
    }
    return handler({ senderFrame: { url: senderUrl } } as unknown as IpcMainInvokeEvent, ...args);
  };
  return { invoke, session };
}

describe("registerProjectHandlers", () => {
  it("creates a site at the path chosen in the save dialog, which offers its name", async () => {
    const chooseNewProjectPath = vi.fn(async (_name: string) => "/sites/Bakery.wforge");
    const { invoke, session } = setUp({ chooseNewProjectPath });

    await expect(invoke("project:create", APP_URL, bakery)).resolves.toEqual(opened);
    expect(chooseNewProjectPath).toHaveBeenCalledWith("Rosa's Bakery");
    // Named as typed, whatever the file is called, and filled by New Site (2.14a).
    expect(session.create).toHaveBeenCalledWith("/sites/Bakery.wforge", {
      name: "Rosa's Bakery",
      fill: expect.any(Function),
    });
  });

  it("refuses a New Site request without a name, or for a template the app doesn't have", async () => {
    const { invoke, session } = setUp();

    for (const request of [
      undefined,
      { ...bakery, name: "  " },
      { ...bakery, template: "../../secrets" },
      { ...bakery, extra: true },
    ]) {
      await expect(invoke("project:create", APP_URL, request)).rejects.toThrow("ipc-failed");
    }
    expect(session.create).not.toHaveBeenCalled();
  });

  it("gives the quick start's paragraph to the new site's editor once, and to no other (QS-7)", async () => {
    const { invoke } = setUp();
    const about = "We bake sourdough and rye in Leeds, and sell it from our shop on Kirkgate.";
    const other = "0e1d2c3b-4a59-4687-9a8b-7c6d5e4f3a2b";

    await invoke("project:create", APP_URL, { ...bakery, about });
    await expect(invoke("project:take-about", APP_URL, other)).resolves.toBeNull();
    await expect(invoke("project:take-about", APP_URL, project.sessionId)).resolves.toBe(about);
    await expect(invoke("project:take-about", APP_URL, project.sessionId)).resolves.toBeNull();
  });

  it("forgets the paragraph once another site opens, and holds none without one", async () => {
    const { invoke } = setUp();

    await invoke("project:create", APP_URL, { ...bakery, about: "Sourdough." });
    await invoke("project:open");
    await expect(invoke("project:take-about", APP_URL, project.sessionId)).resolves.toBeNull();

    await invoke("project:create", APP_URL, bakery);
    await expect(invoke("project:take-about", APP_URL, project.sessionId)).resolves.toBeNull();
  });

  it("opens the site chosen in the open dialog", async () => {
    const { invoke, session } = setUp();

    await expect(invoke("project:open")).resolves.toEqual(opened);
    expect(session.open).toHaveBeenCalledWith("/sites/Bakery.wforge");
  });

  it("does nothing when the user cancels a dialog", async () => {
    const { invoke, session } = setUp({
      chooseNewProjectPath: async () => undefined,
      chooseProjectToOpen: async () => undefined,
    });

    await expect(invoke("project:create", APP_URL, bakery)).resolves.toEqual({
      status: "canceled",
    });
    await expect(invoke("project:open")).resolves.toEqual({ status: "canceled" });
    expect(session.create).not.toHaveBeenCalled();
    expect(session.open).not.toHaveBeenCalled();
  });

  it("tells the window once a file is chosen in a dialog, and never for one cancelled (#1745)", async () => {
    const chosen = vi.fn();
    const { invoke, session } = setUp({}, { chosen });
    session.open.mockImplementation(() => {
      // Before the site opens, so the window says it's opening only from here.
      expect(chosen).toHaveBeenCalledOnce();
      return opened;
    });

    await invoke("project:open");
    await invoke("project:create", APP_URL, bakery);
    expect(chosen).toHaveBeenCalledTimes(2);

    const cancelled = vi.fn();
    const none = setUp(
      {
        chooseNewProjectPath: async () => undefined,
        chooseProjectToOpen: async () => undefined,
        chooseSiteZipToOpen: async () => undefined,
      },
      { chosen: cancelled },
    );
    await none.invoke("project:open");
    await none.invoke("project:create", APP_URL, bakery);
    await none.invoke("project:open-zip");
    expect(cancelled).not.toHaveBeenCalled();
  });

  it("returns the current site", async () => {
    const { invoke } = setUp();

    await expect(invoke("project:get-current")).resolves.toEqual(project);
  });

  it("reads the site and commits validated change lists", async () => {
    const { invoke, session } = setUp();
    const changes = [{ type: "delete", id: "page:about" }];

    await expect(invoke("project:read-site")).resolves.toEqual({ status: "empty" });
    await expect(invoke("project:commit", APP_URL, project.sessionId, changes)).resolves.toEqual({
      status: "saved",
    });
    expect(session.commit).toHaveBeenCalledWith(changes, project.sessionId);
  });

  it("refuses changes and the editor mode from a renderer loaded for another site (R6)", async () => {
    const { invoke, session } = setUp();
    const late = "3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";

    await expect(
      invoke("project:commit", APP_URL, late, [{ type: "delete", id: "page:about" }]),
    ).resolves.toEqual({ status: "failed", reason: "stale-session" });
    await expect(
      invoke("project:set-ui-state", APP_URL, late, { editorMode: "design" }),
    ).resolves.toEqual({ status: "failed", reason: "stale-session" });
    expect(session.commit).not.toHaveBeenCalled();
    expect(session.setUiState).not.toHaveBeenCalled();
    // A renderer with no site (one in memory) sends the nil UUID: refused the same way.
    await expect(
      invoke("project:commit", APP_URL, "00000000-0000-0000-0000-000000000000", []),
    ).resolves.toEqual({ status: "failed", reason: "stale-session" });
    // Not a session id at all: refused by the contract.
    await expect(invoke("project:commit", APP_URL, "x", [])).rejects.toThrow();
  });

  it("rejects change lists that don't match the contract", async () => {
    const { invoke, session } = setUp();
    const bad = [
      [{ type: "rename", id: "x" }],
      [{ type: "put", id: "x", kind: "script" }],
      [{ type: "put", id: "junk", kind: "theme", content: {} }],
      [{ type: "put", id: "settings", kind: "page", content: {} }],
      [{ type: "delete", id: "settings" }],
      "x",
    ];

    for (const changes of bad) {
      await expect(invoke("project:commit", APP_URL, project.sessionId, changes)).rejects.toThrow();
    }
    expect(session.commit).not.toHaveBeenCalled();
  });

  it("offers a damaged site's backups when one is configured", async () => {
    const recovery = {
      backups: { list: vi.fn(() => []), restore: vi.fn(() => "") },
      dialogs: {
        ask: vi.fn(async () => "cancel" as const),
        chooseBackup: vi.fn(async () => undefined),
      },
    };
    const { invoke, session } = setUp({}, { recovery });
    session.open.mockReturnValueOnce({ status: "failed", reason: "corrupt" } as never);

    await expect(invoke("project:open")).resolves.toEqual({ status: "failed", reason: "corrupt" });
    expect(recovery.backups.list).toHaveBeenCalledWith("/sites/Bakery.wforge");
    // No backup yet: the renderer says it's damaged and what to do next, with no box (#1733).
    expect(recovery.dialogs.ask).not.toHaveBeenCalled();
  });

  describe("tells the window when main asks the person again (#1788)", () => {
    it("a damaged site: asking before each of its backups' questions, chosen after each", async () => {
      const steps: string[] = [];
      const recovery = {
        backups: {
          list: vi.fn(() => [{ path: "/backups/a/1.wforge", takenAt: new Date(0) }]),
          restore: vi.fn(() => ""),
        },
        dialogs: {
          ask: vi.fn(async () => {
            steps.push("restore a backup?");
            return "choose" as const;
          }),
          chooseBackup: vi.fn(async () => {
            steps.push("which backup?");
            return undefined;
          }),
        },
      };
      const { invoke, session } = setUp(
        {},
        { recovery, chosen: () => steps.push("chosen"), asking: () => steps.push("asking") },
      );
      session.open.mockReturnValueOnce({ status: "failed", reason: "corrupt" } as never);

      // Canceled at the second question: the window's wait ends.
      await expect(invoke("project:open")).resolves.toEqual({ status: "canceled" });
      expect(steps).toEqual([
        "chosen",
        "asking",
        "restore a backup?",
        "chosen",
        "asking",
        "which backup?",
        "chosen",
      ]);
    });
  });

  it("saves the open site before another replaces it", async () => {
    const order: string[] = [];
    const beforeSwitch = vi.fn(async () => {
      order.push("before");
    });
    const { invoke, session } = setUp({}, { beforeSwitch });
    session.create.mockImplementation(() => {
      order.push("create");
      return opened;
    });
    session.open.mockImplementation(() => {
      order.push("open");
      return opened;
    });

    await invoke("project:create", APP_URL, bakery);
    await invoke("project:open");

    expect(order).toEqual(["before", "create", "before", "open"]);
  });

  it("closes the open site once it's saved, and never for an opening that's been replaced (#1016)", async () => {
    const order: string[] = [];
    const beforeSwitch = vi.fn(async () => {
      order.push("saved");
    });
    const { invoke, session } = setUp({}, { beforeSwitch });
    session.close.mockImplementation(async () => {
      order.push("closed");
    });

    await expect(
      invoke("project:close", APP_URL, "22222222-2222-4222-8222-222222222222"),
    ).resolves.toBeNull();
    expect(order).toEqual([]);

    await expect(invoke("project:close", APP_URL, project.sessionId)).resolves.toBeNull();
    expect(order).toEqual(["saved", "closed"]);
    await expect(invoke("project:close")).rejects.toThrow();
  });

  it("lists, opens and removes recent sites by id, never by path", async () => {
    const id = "a".repeat(32);
    const recent = {
      list: vi.fn(async (_openPath?: string) => []),
      pathOf: vi.fn(async (asked: string) => (asked === id ? "/sites/Bakery.wforge" : undefined)),
      remove: vi.fn(async () => undefined),
      setPinned: vi.fn(async () => undefined),
      clearUnpinned: vi.fn(async () => undefined),
    };
    const { invoke, session } = setUp({}, { recent });

    await expect(invoke("project:list-recent")).resolves.toEqual([]);
    // Main says which listed site is open, from the path only it knows.
    expect(recent.list).toHaveBeenCalledWith("/sites/Bakery.wforge");
    await expect(invoke("project:open-recent", APP_URL, id)).resolves.toEqual(opened);
    expect(session.open).toHaveBeenCalledWith("/sites/Bakery.wforge");
    await expect(invoke("project:open-recent", APP_URL, "b".repeat(32))).resolves.toEqual({
      status: "failed",
      reason: "not-found",
    });
    await expect(invoke("project:open-recent", APP_URL, "/etc/passwd")).rejects.toThrow();
    await expect(invoke("project:remove-recent", APP_URL, id)).resolves.toBeNull();
    expect(recent.remove).toHaveBeenCalledWith(id);
    await expect(invoke("project:pin-recent", APP_URL, id, true)).resolves.toBeNull();
    expect(recent.setPinned).toHaveBeenCalledWith(id, true);
    await expect(invoke("project:pin-recent", APP_URL, id, "yes")).rejects.toThrow();
    await expect(invoke("project:clear-recent")).resolves.toBeNull();
    expect(recent.clearUnpinned).toHaveBeenCalledOnce();
  });

  it("takes a recent site whose file has gone off the list", async () => {
    const id = "a".repeat(32);
    const recent = {
      list: vi.fn(async (_openPath?: string) => []),
      pathOf: vi.fn(async () => "/gone.wforge"),
      remove: vi.fn(async () => undefined),
      setPinned: vi.fn(async () => undefined),
      clearUnpinned: vi.fn(async () => undefined),
    };
    const { invoke, session } = setUp({}, { recent });
    session.open.mockReturnValueOnce({ status: "failed", reason: "not-found" } as never);

    await expect(invoke("project:open-recent", APP_URL, id)).resolves.toMatchObject({
      status: "failed",
    });
    expect(recent.remove).toHaveBeenCalledWith(id);
  });

  it("has an empty Recent list without one configured", async () => {
    const { invoke } = setUp();

    await expect(invoke("project:list-recent")).resolves.toEqual([]);
    await expect(invoke("project:open-recent", APP_URL, "a".repeat(32))).resolves.toEqual({
      status: "failed",
      reason: "not-found",
    });
    await expect(invoke("project:remove-recent", APP_URL, "a".repeat(32))).resolves.toBeNull();
    await expect(invoke("project:clear-recent")).resolves.toBeNull();
  });

  it("rejects calls from other frames before showing a dialog", async () => {
    const chooseNewProjectPath = vi.fn(async () => "/x.wforge");
    const { invoke } = setUp({ chooseNewProjectPath });

    await expect(invoke("project:create", "https://example.com/")).rejects.toThrow("ipc-failed");
    expect(chooseNewProjectPath).not.toHaveBeenCalled();
  });

  it("reads and remembers the editor mode, refusing modes it doesn't know", async () => {
    const { invoke, session } = setUp();

    await expect(invoke("project:get-ui-state")).resolves.toEqual({ editorMode: "content" });
    await expect(
      invoke("project:set-ui-state", APP_URL, project.sessionId, { editorMode: "design" }),
    ).resolves.toEqual({ status: "saved" });
    expect(session.setUiState).toHaveBeenCalledWith({ editorMode: "design" }, project.sessionId);
    await expect(
      invoke("project:set-ui-state", APP_URL, project.sessionId, { editorMode: "zoom" }),
    ).rejects.toThrow();
  });
});

describe("a site's ZIP (4.7)", () => {
  /** A ZIP of a new site called `name`, with a version, written as Save a Copy as ZIP writes it. */
  async function siteZip(name: string): Promise<string> {
    const dir = tempDir();
    const store = ProjectStore.create(join(dir, "source.wforge"), { name });
    store.saveSite(createSite({ name, language: "en", homeTitle: "Home", notFoundTitle: "Oops" }));
    store.saveVersion("Before the change", "manual");
    const path = join(dir, "Rosa's Bakery.zip");
    await writeSiteZip(store, path);
    store.close();
    return path;
  }

  it("tells the window chosen once the ZIP is chosen, asking before where to save it, chosen after (#1788)", async () => {
    const zip = await siteZip("Rosa's Bakery");
    const steps: string[] = [];
    const { invoke, session } = setUp(
      {
        chooseSiteZipToOpen: async () => {
          steps.push("the ZIP's dialog");
          return zip;
        },
        chooseNewProjectPath: async () => {
          steps.push("the Save dialog");
          return "/sites/Rosa.wforge";
        },
      },
      { chosen: () => steps.push("chosen"), asking: () => steps.push("asking") },
    );
    session.create.mockImplementation(() => {
      steps.push("make the site");
      return opened;
    });

    await expect(invoke("project:open-zip")).resolves.toEqual(opened);
    expect(steps).toEqual([
      "the ZIP's dialog",
      "chosen",
      "asking",
      "the Save dialog",
      "chosen",
      "make the site",
    ]);
  });

  it("is canceled when its Save dialog is, so the window's wait ends (#1788)", async () => {
    const zip = await siteZip("Rosa's Bakery");
    const steps: string[] = [];
    const { invoke, session } = setUp(
      { chooseSiteZipToOpen: async () => zip, chooseNewProjectPath: async () => undefined },
      { chosen: () => steps.push("chosen"), asking: () => steps.push("asking") },
    );

    await expect(invoke("project:open-zip")).resolves.toEqual({ status: "canceled" });
    expect(steps).toEqual(["chosen", "asking"]);
    expect(session.create).not.toHaveBeenCalled();
  });

  it("saves a copy of the open site where the person chooses, its last changes first", async () => {
    const order: string[] = [];
    const chooseSiteZipToSave = vi.fn(async (_name: string) => {
      order.push("dialog");
      return "/backups/Bakery.zip";
    });
    const { invoke, session } = setUp(
      { chooseSiteZipToSave },
      {
        flush: async () => {
          order.push("flush");
        },
      },
    );
    session.saveSiteZip.mockImplementation(async (path: string) => {
      order.push("save");
      return { status: "saved", fileName: basename(path) };
    });

    await expect(invoke("project:save-zip", APP_URL, project.sessionId)).resolves.toEqual({
      status: "saved",
      fileName: "Bakery.zip",
    });
    expect(chooseSiteZipToSave).toHaveBeenCalledWith("Bakery");
    expect(session.saveSiteZip).toHaveBeenCalledWith("/backups/Bakery.zip");
    expect(order).toEqual(["dialog", "flush", "save"]);
  });

  it("saves nothing without an open site, or when the person cancels", async () => {
    const closed = setUp();
    closed.session.current.mockReturnValue(null as unknown as typeof project);
    await expect(closed.invoke("project:save-zip", APP_URL, project.sessionId)).resolves.toEqual({
      status: "failed",
      reason: "no-site",
    });

    const canceled = setUp({ chooseSiteZipToSave: async () => undefined });
    await expect(canceled.invoke("project:save-zip", APP_URL, project.sessionId)).resolves.toEqual({
      status: "canceled",
    });
    expect(canceled.session.saveSiteZip).not.toHaveBeenCalled();
  });

  it("saves nothing for an opening a hand-off has replaced, nor asks where (#663)", async () => {
    const chooseSiteZipToSave = vi.fn(async (_name: string) => "/backups/Bakery.zip");
    const { invoke, session } = setUp({ chooseSiteZipToSave });
    await expect(
      invoke("project:save-zip", APP_URL, "22222222-2222-4222-8222-222222222222"),
    ).resolves.toEqual({ status: "canceled" });
    expect(chooseSiteZipToSave).not.toHaveBeenCalled();
    expect(session.saveSiteZip).not.toHaveBeenCalled();
    await expect(invoke("project:save-zip")).rejects.toThrow();
  });

  it("opens a site's ZIP as a new site, named as it was, where the person chooses", async () => {
    const zip = await siteZip("Rosa's Bakery");
    const chooseNewProjectPath = vi.fn(async (_name: string) => "/sites/Rosa.wforge");
    const beforeSwitch = vi.fn(async () => undefined);
    const chosen = vi.fn();
    const { invoke, session } = setUp(
      { chooseSiteZipToOpen: async () => zip, chooseNewProjectPath },
      { beforeSwitch, chosen },
    );

    await expect(invoke("project:open-zip")).resolves.toEqual(opened);
    expect(chooseNewProjectPath).toHaveBeenCalledWith("Rosa's Bakery");
    // After each dialog: the window says it's opening from then (#1745, #1788).
    expect(chosen).toHaveBeenCalledTimes(2);
    expect(beforeSwitch).toHaveBeenCalled();
    expect(session.create).toHaveBeenCalledWith("/sites/Rosa.wforge", {
      name: "Rosa's Bakery",
      fill: expect.any(Function),
    });

    // Its fill writes the site, with its version, into the new file.
    const fill = (session.create.mock.calls[0] as unknown[] | undefined)?.[1] as {
      fill: (target: { store: ProjectStore }) => Promise<void>;
    };
    const target = ProjectStore.create(join(tempDir(), "new.wforge"), { name: "Rosa's Bakery" });
    await fill.fill({ store: target });
    expect(target.readSite().settings.general.name).toBe("Rosa's Bakery");
    expect(target.listVersions().map((version) => version.name)).toEqual(["Before the change"]);
    // A project of its own, so publishing never takes it for the site it was saved from (A8).
    const source = ProjectStore.open(join(dirname(zip), "source.wforge"));
    expect(target.info.projectId).not.toBe(source.info.projectId);
    source.close();
    target.close();
  });

  it("says why a ZIP can't be opened before asking where to save it", async () => {
    const dir = tempDir();
    const notAZip = join(dir, "photo.zip");
    writeFileSync(notAZip, "not a zip");
    const chooseNewProjectPath = vi.fn(async () => "/sites/Rosa.wforge");

    for (const [path, reason] of [
      [notAZip, "not-a-project"],
      [join(dir, "gone.zip"), "not-found"],
    ] as const) {
      const { invoke, session } = setUp({
        chooseSiteZipToOpen: async () => path,
        chooseNewProjectPath,
      });
      await expect(invoke("project:open-zip")).resolves.toEqual({ status: "failed", reason });
      expect(session.create).not.toHaveBeenCalled();
    }
    expect(chooseNewProjectPath).not.toHaveBeenCalled();
  });

  it("does nothing when the person cancels either dialog", async () => {
    const zip = await siteZip("Rosa's Bakery");
    for (const dialogs of [
      { chooseSiteZipToOpen: async () => undefined },
      { chooseSiteZipToOpen: async () => zip, chooseNewProjectPath: async () => undefined },
    ]) {
      const { invoke, session } = setUp(dialogs);
      await expect(invoke("project:open-zip")).resolves.toEqual({ status: "canceled" });
      expect(session.create).not.toHaveBeenCalled();
    }
  });
});

describe("making and saving sites in the usage summary (5.40)", () => {
  it("counts a site once, as how it was made: a brief's as a brief, the quick start's, a template's", async () => {
    const counted: UsageEvent[] = [];
    setUsageSink((event) => counted.push(event));
    try {
      const { invoke } = setUp();
      await invoke("project:create", APP_URL, { ...bakery, business: {}, fromBrief: true });
      await invoke("project:create", APP_URL, { ...bakery, business: {} });
      await invoke("project:create", APP_URL, bakery);
      await invoke("project:create", APP_URL, { name: "Blank", theme: "light" });
    } finally {
      setUsageSink();
    }

    expect(counted).toEqual([
      { kind: "siteStarted", how: "brief", template: "cafe" },
      { kind: "siteStarted", how: "quickStart", template: "cafe" },
      { kind: "siteStarted", how: "template", template: "cafe" },
      { kind: "siteStarted", how: "blank" },
    ]);
  });

  it("counts a save that failed by its reason, but not one another site's opening refused", async () => {
    const counted: UsageEvent[] = [];
    setUsageSink((event) => counted.push(event));
    try {
      const { invoke, session } = setUp();
      session.commit.mockReturnValueOnce({ status: "failed", reason: "read-only" } as never);
      await invoke("project:commit", APP_URL, project.sessionId, []);
      await invoke("project:commit", APP_URL, "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f", []);
    } finally {
      setUsageSink();
    }

    expect(counted).toEqual([{ kind: "saveFailed", reason: "read-only" }]);
  });
});

describe("the copy from before an update (#1525)", () => {
  const tempDir = tempDirFactory("webforge-kept-ipc-");
  /** A kept copy of the site in `formats`, as the backups give it: by default, older than 0.1.0. */
  const keptAt = (path: string, formats = { fileFormat: 2, siteFormat: 11 }) => ({
    keptBeforeUpdate: vi.fn((projectId: string) =>
      projectId === "project-1"
        ? { path, ...formats, keptAt: new Date("2026-11-27T10:00:00.000Z"), size: 4 }
        : undefined,
    ),
  });

  it("says whether the open site has one, with the releases that open its formats", async () => {
    const dir = tempDir();
    const backups = keptAt(join(dir, "kept.wforge"));
    const { invoke } = setUp({}, { keptCopies: { backups, version: "0.4.0" } });

    await expect(invoke("project:kept-copy", APP_URL, project.sessionId)).resolves.toEqual({
      status: "kept",
      first: "0.1.0",
      last: "0.3.1",
      keptAt: "2026-11-27T10:00:00.000Z",
      size: 4,
    });
    // Found by the site's id and its file's path.
    expect(backups.keptBeforeUpdate).toHaveBeenCalledWith("project-1", "/sites/Bakery.wforge");
    // Formats no release opens: none named.
    const unnamed = setUp(
      {},
      { keptCopies: { backups: keptAt("x", { fileFormat: 1, siteFormat: 1 }), version: "0.4.0" } },
    );
    await expect(
      unnamed.invoke("project:kept-copy", APP_URL, project.sessionId),
    ).resolves.toMatchObject({ first: null, last: null });
    // None for a replaced opening, or a site without one.
    await expect(
      invoke("project:kept-copy", APP_URL, "22222222-2222-4222-8222-222222222222"),
    ).resolves.toEqual({
      status: "none",
    });
    const none = setUp(
      {},
      { keptCopies: { backups: { keptBeforeUpdate: () => undefined }, version: "0.4.0" } },
    );
    await expect(none.invoke("project:kept-copy", APP_URL, project.sessionId)).resolves.toEqual({
      status: "none",
    });
  });

  it("saves the kept file byte for byte where the person chooses, named for the releases", async () => {
    const dir = tempDir();
    const kept = join(dir, "kept.wforge");
    writeFileSync(kept, Buffer.from([1, 2, 3, 4]));
    const chooseKeptCopyToSave = vi.fn(async (_name: string) => join(dir, "Saved.wforge"));
    const { invoke } = setUp(
      { chooseKeptCopyToSave },
      { keptCopies: { backups: keptAt(kept), version: "0.4.0" } },
    );

    await expect(invoke("project:save-kept-copy", APP_URL, project.sessionId)).resolves.toEqual({
      status: "saved",
      fileName: "Saved.wforge",
    });
    expect(chooseKeptCopyToSave).toHaveBeenCalledWith("Bakery (for Webforge 0.1.0 to 0.3.1)");
    expect(readFileSync(join(dir, "Saved.wforge")).equals(readFileSync(kept))).toBe(true);
  });

  it("names the copy for the one release that opens it, or for the update when none does", async () => {
    const chooseKeptCopyToSave = vi.fn(async (_name: string) => undefined);
    // Saved by 0.3.1: the releases before it have an older site format.
    const one = setUp(
      { chooseKeptCopyToSave },
      { keptCopies: { backups: keptAt("x", { fileFormat: 2, siteFormat: 22 }), version: "0.4.0" } },
    );
    await one.invoke("project:save-kept-copy", APP_URL, project.sessionId);
    expect(chooseKeptCopyToSave).toHaveBeenLastCalledWith("Bakery (for Webforge 0.3.1)");

    // Saved by a development build, newer than any release.
    const none = setUp(
      { chooseKeptCopyToSave },
      { keptCopies: { backups: keptAt("x", { fileFormat: 2, siteFormat: 99 }), version: "0.4.0" } },
    );
    await none.invoke("project:save-kept-copy", APP_URL, project.sessionId);
    expect(chooseKeptCopyToSave).toHaveBeenLastCalledWith("Bakery (from before the update)");
  });

  it("saves nothing without a copy, when the person cancels, or for a replaced opening", async () => {
    const without = setUp(
      {},
      { keptCopies: { backups: { keptBeforeUpdate: () => undefined }, version: "0.4.0" } },
    );
    await expect(
      without.invoke("project:save-kept-copy", APP_URL, project.sessionId),
    ).resolves.toEqual({ status: "failed", reason: "no-copy" });

    const canceled = setUp({}, { keptCopies: { backups: keptAt("x"), version: "0.4.0" } });
    await expect(
      canceled.invoke("project:save-kept-copy", APP_URL, project.sessionId),
    ).resolves.toEqual({ status: "canceled" });

    await expect(
      canceled.invoke("project:save-kept-copy", APP_URL, "22222222-2222-4222-8222-222222222222"),
    ).resolves.toEqual({ status: "canceled" });

    // Never over the open site's own file, which the store has open.
    const over = setUp(
      { chooseKeptCopyToSave: async () => "/sites/Bakery.wforge" },
      { keptCopies: { backups: keptAt("x"), version: "0.4.0" } },
    );
    await expect(
      over.invoke("project:save-kept-copy", APP_URL, project.sessionId),
    ).resolves.toEqual({ status: "failed", reason: "open-site" });
  });
});

describe("one switch of site at a time, with a site handed over (#1778)", () => {
  it("opens a site handed over during an open from Recent only once that open has ended", async () => {
    const queue = createOpenQueue();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const steps: string[] = [];
    const { invoke, session } = setUp(
      {},
      {
        queue,
        recent: {
          list: async () => [],
          pathOf: async () => "/sites/Older.wforge",
          remove: async () => undefined,
          setPinned: async () => undefined,
          clearUnpinned: async () => undefined,
        },
      },
    );
    session.open.mockImplementationOnce(() => {
      steps.push("open Older");
      return held.then(() => {
        steps.push("opened Older");
        return opened;
      }) as unknown as typeof opened;
    });
    const handOff = createHandOff({
      queue,
      currentPath: () => "/sites/Older.wforge",
      leaveSite: async () => {
        steps.push("save before the hand-off");
      },
      open: async (path) => {
        steps.push(`open ${basename(path, ".wforge")}`);
        return opened;
      },
      focus: () => undefined,
      show: () => undefined,
      failed: async () => false,
      chooseSite: async () => undefined,
    });

    const fromRecent = invoke("project:open-recent", APP_URL, "a".repeat(32));
    await vi.waitFor(() => expect(steps).toEqual(["open Older"]));
    const handedOver = handOff.open("/sites/Handed.wforge");
    // While the open from Recent runs, the hand-off neither saves nor opens.
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(steps).toEqual(["open Older"]);

    release();
    await expect(fromRecent).resolves.toEqual(opened);
    await handedOver;
    expect(steps).toEqual([
      "open Older",
      "opened Older",
      "save before the hand-off",
      "open Handed",
    ]);
  });

  it("gives an open from Recent that a later hand-off replaced while it waited as canceled, never an error", async () => {
    const queue = createOpenQueue();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { invoke } = setUp({}, { queue });
    // A switch runs: a close, say.
    const running = queue.run(
      () => held,
      () => undefined,
    );
    const fromDialog = invoke("project:open");
    await new Promise((resolve) => setTimeout(resolve, 10));
    const later = queue.run(
      async () => "handed over",
      () => "superseded",
    );

    await expect(fromDialog).resolves.toEqual({ status: "canceled" });
    release();
    await running;
    await expect(later).resolves.toBe("handed over");
  });
});
