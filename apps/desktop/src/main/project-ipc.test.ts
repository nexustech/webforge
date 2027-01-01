import { chmodSync, linkSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { createSite, type SiteDocumentChange } from "@webforge/model";
import { ProjectStore, writeSiteZip } from "@webforge/storage";
import { TEMPLATES_DIR } from "@webforge/templates/node";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it, vi } from "vitest";
import type { NewSiteRequest } from "../shared/ipc/project.js";
import { projectChannels } from "../shared/ipc/project.js";
import type { ProjectResult } from "../shared/ipc-contract.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { type RequestFlush, SAVE_FIRST_WAIT_MS } from "./flush-on-close.js";
import { createHandOff } from "./hand-off.js";
import { IPC_FAILED } from "./ipc.js";
import { type NewSiteWriter, shippedTemplateReader } from "./new-site.js";
import { createOpenQueue } from "./open-queue.js";
import { type ProjectDeps, type ProjectDialogs, projectFeature } from "./project-ipc.js";
import type { ProjectSession } from "./project-session.js";
import { projectDepsForTest } from "./project-session.test-helper.js";
import { setUsageSink, type UsageEvent } from "./usage/usage.js";

// A disk that fills part-way through a copy, when a test says so (#2468).
const disk = vi.hoisted(() => ({ full: false }));
vi.mock("node:fs", async (importOriginal) => {
  const fs = await importOriginal<typeof import("node:fs")>();
  return {
    ...fs,
    writeSync: (fd: number, bytes: Buffer, offset: number, length: number) => {
      if (!disk.full) return fs.writeSync(fd, bytes, offset, length);
      fs.writeSync(fd, bytes, offset, 1);
      throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
    },
  };
});

const tempDir = tempDirFactory();
const project = {
  name: "Bakery",
  fileName: "Bakery.wforge",
  formatVersion: 1,
  syncService: null,
  sessionId: "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d",
};
const opened: ProjectResult = { status: "opened", project };
const bakery: NewSiteRequest = {
  name: "Rosa's Bakery",
  theme: "bistro",
  template: "cafe",
};

function setUp(
  dialogs: Partial<ProjectDialogs> = {},
  options: Partial<Omit<ProjectDeps, "session" | "dialogs">> = {},
) {
  const fake = fakeIpc();
  const session = {
    create: vi.fn(() => opened),
    open: vi.fn(() => opened),
    current: vi.fn(() => project),
    currentPath: vi.fn((): string | undefined => "/sites/Bakery.wforge"),
    projectId: vi.fn((): string | undefined => "project-1"),
    readSite: vi.fn(() => ({ status: "empty" })),
    commit: vi.fn(() => ({ status: "saved" })),
    uiState: vi.fn(() => ({ editorMode: "content" })),
    setUiState: vi.fn(() => ({ status: "saved" })),
    saveSiteZip: vi.fn(async (path: string) => ({ status: "saved", fileName: basename(path) })),
    close: vi.fn(async () => undefined),
    closeUnread: vi.fn(async (_sessionId: string) => undefined),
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
  // A queue of its own unless the test shares one (#1778, #1788).
  projectFeature(
    projectDepsForTest({
      session: session as unknown as ProjectSession,
      dialogs: {
        chooseNewProjectPath: async () => "/sites/Bakery.wforge",
        chooseProjectToOpen: async () => "/sites/Bakery.wforge",
        chooseSiteZipToSave: async () => "/backups/Bakery.zip",
        chooseSiteZipToOpen: async () => "/backups/Bakery.zip",
        chooseKeptCopyToSave: async () => undefined,
        ...dialogs,
      },
      ...options,
    }),
  ).register?.(fake.ipc, trustedSender);
  // Typed from the app's page; invokeRaw for requests the contract refuses, invokeFrom for another
  // frame's (#1981).
  const { invoke, invokeRaw, invokeFrom } = fake;
  return { invoke, invokeRaw, invokeFrom, session };
}

type Invoke = ReturnType<typeof setUp>["invoke"];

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

describe("projectFeature", () => {
  it("creates a site at the path chosen in the save dialog, which offers its name", async () => {
    const chooseNewProjectPath = vi.fn(async (_name: string) => "/sites/Bakery.wforge");
    const { invoke, session } = setUp({ chooseNewProjectPath });

    await expect(invoke(projectChannels.create, bakery)).resolves.toEqual(opened);
    expect(chooseNewProjectPath).toHaveBeenCalledWith("Rosa's Bakery");
    // Built by the storage writer (2.14a, #2614).
    expect(session.create).toHaveBeenCalledWith("/sites/Bakery.wforge", {
      build: expect.any(Function),
      beforeOpen: expect.any(Function),
    });
  });

  it("gives each new site the computer's country as it is when it's made (#3092)", async () => {
    let country = "GB";
    const { invoke, session } = setUp(
      {},
      { country: () => country, template: shippedTemplateReader(TEMPLATES_DIR) },
    );
    /** The language of the site New Site has the storage writer build. */
    const languageMade = async () => {
      await invoke(projectChannels.create, { name: "Bakery", theme: "bistro" });
      const [, newSite] = session.create.mock.lastCall as unknown as [
        string,
        { build: (writer: NewSiteWriter, path: string) => Promise<unknown> },
      ];
      const built = vi.fn<NewSiteWriter["build"]>(async () => ({ status: "built", steps: [] }));
      const prepare = async () => ({ status: "failed" }) as const;
      await newSite.build(
        { prepare, build: built, discard: () => undefined },
        "/sites/Bakery.wforge",
      );
      return built.mock.lastCall?.[2].settings.general.language;
    };

    await expect(languageMade()).resolves.toBe("en-GB");
    country = "IE";
    await expect(languageMade()).resolves.toBe("en-IE");
  });

  it("tells the quick start the language a new site would start in (#3150)", async () => {
    let country = "GB";
    const { invoke } = setUp({}, { country: () => country });
    await expect(invoke(projectChannels.newSiteLanguage)).resolves.toBe("en-GB");
    country = "FR";
    await expect(invoke(projectChannels.newSiteLanguage)).resolves.toBe("en");
  });

  it("refuses a New Site request without a name, or for a template the app doesn't have", async () => {
    const { session, invokeRaw } = setUp();

    for (const request of [
      undefined,
      { ...bakery, name: "  " },
      { ...bakery, template: "../../secrets" },
      { ...bakery, language: "tlh" },
      { ...bakery, extra: true },
    ]) {
      // Refused by the contract, sent as it is.
      await expect(invokeRaw(projectChannels.create, request)).rejects.toThrow(IPC_FAILED);
    }
    expect(session.create).not.toHaveBeenCalled();
  });

  it("gives the quick start's paragraph to the new site's editor once, and to no other (QS-7)", async () => {
    const { invoke } = setUp();
    const about = "We bake sourdough and rye in Leeds, and sell it from our shop on Kirkgate.";
    const other = "0e1d2c3b-4a59-4687-9a8b-7c6d5e4f3a2b";

    await invoke(projectChannels.create, { ...bakery, about });
    await expect(invoke(projectChannels.takeBusinessAbout, other)).resolves.toBeNull();
    await expect(invoke(projectChannels.takeBusinessAbout, project.sessionId)).resolves.toBe(about);
    await expect(invoke(projectChannels.takeBusinessAbout, project.sessionId)).resolves.toBeNull();
  });

  it("forgets the paragraph once another site opens, and holds none without one", async () => {
    const { invoke } = setUp();

    await invoke(projectChannels.create, { ...bakery, about: "Sourdough." });
    await invoke(projectChannels.open);
    await expect(invoke(projectChannels.takeBusinessAbout, project.sessionId)).resolves.toBeNull();

    await invoke(projectChannels.create, bakery);
    await expect(invoke(projectChannels.takeBusinessAbout, project.sessionId)).resolves.toBeNull();
  });

  it("opens the site chosen in the open dialog", async () => {
    const { invoke, session } = setUp();

    await expect(invoke(projectChannels.open)).resolves.toEqual(opened);
    expect(session.open).toHaveBeenCalledWith("/sites/Bakery.wforge");
  });

  it("does nothing when the user cancels a dialog", async () => {
    const { invoke, session } = setUp({
      chooseNewProjectPath: async () => undefined,
      chooseProjectToOpen: async () => undefined,
    });

    await expect(invoke(projectChannels.create, bakery)).resolves.toEqual({
      status: "canceled",
    });
    await expect(invoke(projectChannels.open)).resolves.toEqual({ status: "canceled" });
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

    await invoke(projectChannels.open);
    await invoke(projectChannels.create, bakery);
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
    await none.invoke(projectChannels.open);
    await none.invoke(projectChannels.create, bakery);
    await none.invoke(projectChannels.openZip);
    expect(cancelled).not.toHaveBeenCalled();
  });

  it("returns the current site", async () => {
    const { invoke } = setUp();

    await expect(invoke(projectChannels.getCurrent)).resolves.toEqual(project);
  });

  it("closes a site it can't read, however that fails, so it isn't left open unseen (#3162)", async () => {
    const { invoke, session } = setUp();
    session.readSite.mockReturnValueOnce({ status: "failed", reason: "damaged" } as never);
    expect(await invoke(projectChannels.readSite)).toEqual({
      status: "failed",
      reason: "damaged",
    });
    // The opening it read, never whatever is open by then.
    expect(session.closeUnread).toHaveBeenCalledExactlyOnceWith(project.sessionId);

    session.readSite.mockImplementationOnce(() => {
      throw new Error("the drive has gone");
    });
    expect(await invoke(projectChannels.readSite)).toEqual({
      status: "failed",
      reason: "invalid",
    });
    expect(session.closeUnread).toHaveBeenCalledTimes(2);
    await invoke(projectChannels.readSite);
    expect(session.closeUnread).toHaveBeenCalledTimes(2);
  });

  it("reads the site and commits validated change lists", async () => {
    const { invoke, session } = setUp();
    const changes: SiteDocumentChange[] = [{ type: "delete", id: "page:about" }];

    await expect(invoke(projectChannels.readSite)).resolves.toEqual({ status: "empty" });
    await expect(invoke(projectChannels.commit, project.sessionId, changes)).resolves.toEqual({
      status: "saved",
    });
    expect(session.commit).toHaveBeenCalledWith(changes, project.sessionId);
  });

  it("refuses changes and the editor mode from a renderer loaded for another site (R6)", async () => {
    const { invoke, session, invokeRaw } = setUp();
    const late = "3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";

    await expect(
      invoke(projectChannels.commit, late, [{ type: "delete", id: "page:about" }]),
    ).resolves.toEqual({ status: "failed", reason: "stale-session" });
    await expect(
      invoke(projectChannels.setUiState, late, { editorMode: "design" }),
    ).resolves.toEqual({
      status: "failed",
      reason: "stale-session",
    });
    expect(session.commit).not.toHaveBeenCalled();
    expect(session.setUiState).not.toHaveBeenCalled();
    // A renderer with no site (one in memory) sends the nil UUID: refused the same way.
    await expect(
      invoke(projectChannels.commit, "00000000-0000-0000-0000-000000000000", []),
    ).resolves.toEqual({ status: "failed", reason: "stale-session" });
    // Not a session id at all: refused by the contract.
    await expect(invokeRaw(projectChannels.commit, "x", [])).rejects.toThrow(IPC_FAILED);
  });

  it("rejects change lists that don't match the contract", async () => {
    const { session, invokeRaw } = setUp();
    const bad = [
      [{ type: "rename", id: "x" }],
      [{ type: "put", id: "x", kind: "script" }],
      [{ type: "put", id: "junk", kind: "theme", content: {} }],
      [{ type: "put", id: "settings", kind: "page", content: {} }],
      [{ type: "delete", id: "settings" }],
      "x",
    ];

    for (const changes of bad) {
      // Refused by the contract, sent as it is.
      await expect(invokeRaw(projectChannels.commit, project.sessionId, changes)).rejects.toThrow(
        IPC_FAILED,
      );
    }
    expect(session.commit).not.toHaveBeenCalled();
  });

  it("offers a damaged site's backups when one is configured", async () => {
    const dialogs = {
      ask: vi.fn(async () => "cancel" as const),
      chooseBackup: vi.fn(async () => undefined),
      notPutBack: vi.fn(async () => undefined),
    };
    const recovery = {
      backups: { list: vi.fn(() => []), restore: vi.fn() },
      check: vi.fn(),
      dialogs: () => dialogs,
    };
    const { invoke, session } = setUp({}, { recovery });
    session.open.mockReturnValueOnce({ status: "failed", reason: "corrupt" } as never);

    await expect(invoke(projectChannels.open)).resolves.toEqual({
      status: "failed",
      reason: "corrupt",
    });
    expect(recovery.backups.list).toHaveBeenCalledWith("/sites/Bakery.wforge");
    // No backup yet: the renderer says it's damaged and what to do next, with no box (#1733).
    expect(dialogs.ask).not.toHaveBeenCalled();
  });

  describe("tells the window when main asks the person again (#1788)", () => {
    it("a damaged site: asking before each of its backups' questions, chosen after each", async () => {
      const steps: string[] = [];
      const recovery = {
        backups: {
          list: vi.fn(() => [{ path: "/backups/a/1.wforge", takenAt: new Date(0) }]),
          restore: vi.fn(),
        },
        check: async () => ({ states: new Map(), stopped: false }),
        dialogs: () => ({
          ask: vi.fn(async () => {
            steps.push("restore a backup?");
            return "choose" as const;
          }),
          chooseBackup: vi.fn(async () => {
            steps.push("which backup?");
            return undefined;
          }),
          notPutBack: vi.fn(async () => undefined),
        }),
      };
      const { invoke, session } = setUp(
        {},
        { recovery, chosen: () => steps.push("chosen"), asking: () => steps.push("asking") },
      );
      session.open.mockReturnValueOnce({ status: "failed", reason: "corrupt" } as never);

      // Canceled at the second question: the window's wait ends.
      await expect(invoke(projectChannels.open)).resolves.toEqual({ status: "canceled" });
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

  it("saves the open site again before a backup is restored, given what the first save answered (#3164)", async () => {
    const restore = vi.fn();
    const saveAgain = vi.fn(async () => "stay" as const);
    const { invoke, session } = setUp(
      {},
      {
        beforeSwitch: async () => "left-unsaved",
        saveAgain,
        recovery: {
          backups: { list: () => [{ path: "/backups/a/1.wforge", takenAt: new Date(0) }], restore },
          check: async () => ({ states: new Map(), stopped: false }),
          dialogs: () => ({
            ask: async () => "restore",
            chooseBackup: async () => undefined,
            notPutBack: async () => undefined,
          }),
        },
      },
    );
    session.open.mockReturnValueOnce({ status: "failed", reason: "corrupt" } as never);

    expect(await invoke(projectChannels.open)).toEqual({ status: "canceled" });
    expect(saveAgain).toHaveBeenCalledWith("left-unsaved");
    expect(restore).not.toHaveBeenCalled();
  });

  it("saves the open site before another replaces it", async () => {
    const order: string[] = [];
    const beforeSwitch = vi.fn(async () => {
      order.push("before");
      return "go" as const;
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

    await invoke(projectChannels.create, bakery);
    await invoke(projectChannels.open);

    expect(order).toEqual(["before", "create", "before", "open"]);
  });

  it.each([
    ["New Site", (invoke: Invoke) => invoke(projectChannels.create, bakery)],
    ["a site's ZIP", (invoke: Invoke) => invoke(projectChannels.openZip)],
  ])(
    "has %s save the open site again before it's opened, told how it was left (#2751)",
    async (_, make) => {
      const zip = await siteZip("Rosa's Bakery");
      const saveAgain = vi.fn(async () => "stay" as const);
      const { invoke, session } = setUp(
        { chooseSiteZipToOpen: async () => zip },
        { beforeSwitch: async () => "left-unsaved", saveAgain },
      );
      const answers: string[] = [];
      vi.mocked(session.create as unknown as ProjectSession["create"]).mockImplementation(
        async (_path, newSite) => {
          answers.push((await newSite?.beforeOpen()) ?? "");
          return opened;
        },
      );

      await make(invoke);

      expect(saveAgain).toHaveBeenCalledExactlyOnceWith("left-unsaved");
      expect(answers).toEqual(["stay"]);
    },
  );

  it("offers a ZIP's site under its own name, made safe to show (#3147)", async () => {
    const offered: string[] = [];
    const openZipOf = async (name: string) => {
      const zip = await siteZip(name);
      const { invoke } = setUp({
        chooseSiteZipToOpen: async () => zip,
        chooseNewProjectPath: async (siteName) => {
          offered.push(siteName);
          return undefined;
        },
      });
      expect(await invoke(projectChannels.openZip)).toEqual({ status: "canceled" });
    };

    await openZipOf("Rosa's Bakery");
    await openZipOf("Rosa's\n\u202EBakery");
    await openZipOf("\u200B ");

    expect(offered).toEqual(["Rosa's Bakery", "Rosa's Bakery", "My site"]);
  });

  it("closes the open site once it's saved, and never for an opening that's been replaced (#1016)", async () => {
    const order: string[] = [];
    const beforeSwitch = vi.fn(async () => {
      order.push("saved");
      return "go" as const;
    });
    const { invoke, session, invokeRaw } = setUp({}, { beforeSwitch });
    session.close.mockImplementation(async () => {
      order.push("closed");
    });

    await expect(
      invoke(projectChannels.close, "22222222-2222-4222-8222-222222222222"),
    ).resolves.toBe("closed");
    expect(order).toEqual([]);

    await expect(invoke(projectChannels.close, project.sessionId)).resolves.toBe("closed");
    expect(order).toEqual(["saved", "closed"]);
    // Refused by the contract, sent as it is.
    await expect(invokeRaw(projectChannels.close)).rejects.toThrow(IPC_FAILED);
  });

  it("replaces and closes nothing when the person keeps working on unsaved changes (#3018)", async () => {
    const id = "a".repeat(32);
    const zip = await siteZip("Rosa's Bakery");
    const { invoke, session } = setUp(
      { chooseSiteZipToOpen: async () => zip },
      {
        beforeSwitch: async () => "stay",
        recent: {
          list: async () => [],
          pathOf: async () => "/sites/Other.wforge",
          remove: async () => undefined,
          setPinned: async () => undefined,
          clearUnpinned: async () => undefined,
        },
      },
    );
    const kept = { status: "canceled" };

    expect(await invoke(projectChannels.create, bakery)).toEqual(kept);
    expect(await invoke(projectChannels.open)).toEqual(kept);
    expect(await invoke(projectChannels.openRecent, id)).toEqual(kept);
    expect(await invoke(projectChannels.openZip)).toEqual(kept);
    expect(await invoke(projectChannels.close, project.sessionId)).toBe("kept");

    expect(session.create).not.toHaveBeenCalled();
    expect(session.open).not.toHaveBeenCalled();
    expect(session.close).not.toHaveBeenCalled();
  });

  it("goes on with a switch, and a close, whose changes the person let go (#3018)", async () => {
    const { invoke, session } = setUp({}, { beforeSwitch: async () => "left-unsaved" });

    expect(await invoke(projectChannels.open)).toEqual(opened);
    expect(await invoke(projectChannels.close, project.sessionId)).toBe("closed");
    expect(session.close).toHaveBeenCalledOnce();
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
    const { invoke, session, invokeRaw } = setUp({}, { recent });

    await expect(invoke(projectChannels.listRecent)).resolves.toEqual([]);
    // Main says which listed site is open, from the path only it knows.
    expect(recent.list).toHaveBeenCalledWith("/sites/Bakery.wforge");
    await expect(invoke(projectChannels.openRecent, id)).resolves.toEqual(opened);
    expect(session.open).toHaveBeenCalledWith("/sites/Bakery.wforge");
    await expect(invoke(projectChannels.openRecent, "b".repeat(32))).resolves.toEqual({
      status: "failed",
      reason: "not-found",
    });
    // Refused by the contract, sent as it is.
    await expect(invokeRaw(projectChannels.openRecent, "/etc/passwd")).rejects.toThrow(IPC_FAILED);
    await expect(invoke(projectChannels.removeRecent, id)).resolves.toBeNull();
    expect(recent.remove).toHaveBeenCalledWith(id);
    await expect(invoke(projectChannels.pinRecent, id, true)).resolves.toBeNull();
    expect(recent.setPinned).toHaveBeenCalledWith(id, true);
    // Refused by the contract, sent as it is.
    await expect(invokeRaw(projectChannels.pinRecent, id, "yes")).rejects.toThrow(IPC_FAILED);
    await expect(invoke(projectChannels.clearRecent)).resolves.toBeNull();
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

    await expect(invoke(projectChannels.openRecent, id)).resolves.toMatchObject({
      status: "failed",
    });
    expect(recent.remove).toHaveBeenCalledWith(id);
  });

  it("answers an empty Recent list, and not-found for an id it doesn't know", async () => {
    const { invoke } = setUp();

    await expect(invoke(projectChannels.listRecent)).resolves.toEqual([]);
    await expect(invoke(projectChannels.openRecent, "a".repeat(32))).resolves.toEqual({
      status: "failed",
      reason: "not-found",
    });
    await expect(invoke(projectChannels.removeRecent, "a".repeat(32))).resolves.toBeNull();
    await expect(invoke(projectChannels.clearRecent)).resolves.toBeNull();
  });

  it("rejects calls from other frames before showing a dialog", async () => {
    const chooseNewProjectPath = vi.fn(async () => "/x.wforge");
    const { invokeFrom } = setUp({ chooseNewProjectPath });

    // A request the contract takes, so only the sender check can refuse it.
    await expect(
      invokeFrom("https://example.com/", projectChannels.create, bakery),
    ).rejects.toThrow(IPC_FAILED);
    expect(chooseNewProjectPath).not.toHaveBeenCalled();
  });

  it("reads and remembers the editor mode, refusing modes it doesn't know", async () => {
    const { invoke, session, invokeRaw } = setUp();

    await expect(invoke(projectChannels.getUiState)).resolves.toEqual({ editorMode: "content" });
    await expect(
      invoke(projectChannels.setUiState, project.sessionId, { editorMode: "design" }),
    ).resolves.toEqual({ status: "saved" });
    expect(session.setUiState).toHaveBeenCalledWith({ editorMode: "design" }, project.sessionId);
    // Refused by the contract, sent as it is.
    await expect(
      invokeRaw(projectChannels.setUiState, project.sessionId, { editorMode: "zoom" }),
    ).rejects.toThrow(IPC_FAILED);
  });
});

describe("a site's ZIP (4.7)", () => {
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

    await expect(invoke(projectChannels.openZip)).resolves.toEqual(opened);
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

    await expect(invoke(projectChannels.openZip)).resolves.toEqual({ status: "canceled" });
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
          return "saved";
        },
      },
    );
    session.saveSiteZip.mockImplementation(async (path: string) => {
      order.push("save");
      return { status: "saved", fileName: basename(path) };
    });

    await expect(invoke(projectChannels.saveZip, project.sessionId)).resolves.toEqual({
      status: "saved",
      fileName: "Bakery.zip",
    });
    expect(chooseSiteZipToSave).toHaveBeenCalledWith("Bakery");
    expect(session.saveSiteZip).toHaveBeenCalledWith("/backups/Bakery.zip");
    // Before it asks where, and again for what changed while the dialog was up (#3018).
    expect(order).toEqual(["flush", "dialog", "flush", "save"]);
  });

  it("offers the name the site has once its last changes are saved (#3147)", async () => {
    const dir = tempDir();
    const keptCopies = {
      backups: {
        keptBeforeUpdate: () => ({
          path: "x",
          fileFormat: 1,
          siteFormat: 1,
          keptAt: new Date("2026-11-27T10:00:00.000Z"),
          size: 4,
        }),
      },
      version: "0.4.0",
    };
    const offered: string[] = [];
    const choose = async (name: string) => {
      offered.push(name);
      return undefined;
    };
    for (const channel of [projectChannels.saveZip, projectChannels.saveKeptCopy]) {
      const { invoke, session } = setUp(
        { chooseSiteZipToSave: choose, chooseKeptCopyToSave: choose },
        {
          keptCopies,
          flush: async () => {
            session.current.mockReturnValue({ ...project, name: "Rosa's Café" });
            return "saved";
          },
        },
      );
      expect(await invoke(channel, project.sessionId)).toEqual({ status: "canceled" });
    }
    expect(offered).toEqual(["Rosa's Café", "Rosa's Café (from before the update)"]);

    // Another site opened while they were saved: nothing is asked about that one.
    for (const channel of [projectChannels.saveZip, projectChannels.saveKeptCopy]) {
      const { invoke, session } = setUp(
        { chooseSiteZipToSave: choose, chooseKeptCopyToSave: choose },
        {
          keptCopies,
          flush: async () => {
            session.staleReason.mockReturnValue("stale-session");
            return "saved";
          },
        },
      );
      expect(await invoke(channel, project.sessionId)).toEqual({ status: "canceled" });
    }
    expect(offered).toHaveLength(2);

    // The copy from before the update is saved all the same when the changes can't be.
    const kept = join(dir, "kept.wforge");
    writeFileSync(kept, "kept");
    const { invoke } = setUp(
      { chooseKeptCopyToSave: async () => join(dir, "Saved.wforge") },
      {
        keptCopies: {
          ...keptCopies,
          backups: {
            keptBeforeUpdate: () => ({ ...keptCopies.backups.keptBeforeUpdate(), path: kept }),
          },
        },
        flush: async () => "not-saved",
      },
    );
    expect(await invoke(projectChannels.saveKeptCopy, project.sessionId)).toEqual({
      status: "saved",
      fileName: "Saved.wforge",
    });
  });

  it.each(["not-saved", "no-answer"] as const)(
    "makes no ZIP of a site whose changes may be missing from it, nor asks where (%s, #3018)",
    async (reason) => {
      const chooseSiteZipToSave = vi.fn(async (_name: string) => "/backups/Bakery.zip");
      const flush = vi.fn<RequestFlush>(async () => reason);
      const { invoke, session } = setUp({ chooseSiteZipToSave }, { flush });

      expect(await invoke(projectChannels.saveZip, project.sessionId)).toEqual({
        status: "failed",
        reason,
      });
      expect(flush).toHaveBeenCalledExactlyOnceWith(SAVE_FIRST_WAIT_MS);
      expect(chooseSiteZipToSave).not.toHaveBeenCalled();

      // Or once it has asked, when a change since couldn't be saved.
      flush.mockResolvedValueOnce("saved");
      expect(await invoke(projectChannels.saveZip, project.sessionId)).toEqual({
        status: "failed",
        reason,
      });
      expect(chooseSiteZipToSave).toHaveBeenCalledOnce();
      expect(session.saveSiteZip).not.toHaveBeenCalled();
    },
  );

  it("saves nothing without an open site, or when the person cancels", async () => {
    const closed = setUp();
    closed.session.current.mockReturnValue(null as unknown as typeof project);
    await expect(closed.invoke(projectChannels.saveZip, project.sessionId)).resolves.toEqual({
      status: "failed",
      reason: "no-site",
    });

    const canceled = setUp({ chooseSiteZipToSave: async () => undefined });
    await expect(canceled.invoke(projectChannels.saveZip, project.sessionId)).resolves.toEqual({
      status: "canceled",
    });
    expect(canceled.session.saveSiteZip).not.toHaveBeenCalled();
  });

  it("saves nothing for an opening a hand-off has replaced, nor asks where (#663)", async () => {
    const chooseSiteZipToSave = vi.fn(async (_name: string) => "/backups/Bakery.zip");
    const { invoke, session, invokeRaw } = setUp({ chooseSiteZipToSave });
    await expect(
      invoke(projectChannels.saveZip, "22222222-2222-4222-8222-222222222222"),
    ).resolves.toEqual({ status: "canceled" });
    expect(chooseSiteZipToSave).not.toHaveBeenCalled();
    expect(session.saveSiteZip).not.toHaveBeenCalled();
    // Refused by the contract, sent as it is.
    await expect(invokeRaw(projectChannels.saveZip)).rejects.toThrow(IPC_FAILED);
  });

  it("forgets the quick start's paragraph once a ZIP's site takes the open one's place (QS-7)", async () => {
    const zip = await siteZip("Rosa's Bakery");
    const { invoke } = setUp({ chooseSiteZipToOpen: async () => zip });
    await invoke(projectChannels.create, { ...bakery, about: "Sourdough." });

    await expect(invoke(projectChannels.openZip)).resolves.toEqual(opened);

    await expect(invoke(projectChannels.takeBusinessAbout, project.sessionId)).resolves.toBeNull();
  });

  it("opens a site's ZIP as a new site, named as it was, where the person chooses", async () => {
    const zip = await siteZip("Rosa's Bakery");
    const at = join(tempDir(), "new.wforge");
    const chooseNewProjectPath = vi.fn(async (_name: string) => at);
    const beforeSwitch = vi.fn(async () => "go" as const);
    const chosen = vi.fn();
    const { invoke, session } = setUp(
      { chooseSiteZipToOpen: async () => zip, chooseNewProjectPath },
      { beforeSwitch, chosen, country: () => "GB" },
    );
    vi.mocked(session.create as unknown as ProjectSession["create"]).mockImplementation(
      async (path, newSite) => {
        // As a session does, but for opening it: a ZIP is built by its own thread, not this writer.
        await newSite?.build({} as NewSiteWriter, path);
        return opened;
      },
    );

    await expect(invoke(projectChannels.openZip)).resolves.toEqual(opened);
    expect(chooseNewProjectPath).toHaveBeenCalledWith("Rosa's Bakery");
    // After each dialog: the window says it's opening from then (#1745, #1788).
    expect(chosen).toHaveBeenCalledTimes(2);
    expect(beforeSwitch).toHaveBeenCalled();
    expect(session.create).toHaveBeenCalledWith(at, {
      build: expect.any(Function),
      beforeOpen: expect.any(Function),
    });

    // What it built is the site, with its version, in the new file.
    const target = ProjectStore.open(at);
    expect(target.info.name).toBe("Rosa's Bakery");
    expect(target.readSite().settings.general.name).toBe("Rosa's Bakery");
    // In the language it was saved with, on a computer in the UK too: only New Site's follows it.
    expect(target.readSite().settings.general.language).toBe("en");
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
      await expect(invoke(projectChannels.openZip)).resolves.toEqual({ status: "failed", reason });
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
      await expect(invoke(projectChannels.openZip)).resolves.toEqual({ status: "canceled" });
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
      await invoke(projectChannels.create, { ...bakery, business: {}, fromBrief: true });
      await invoke(projectChannels.create, { ...bakery, business: {} });
      await invoke(projectChannels.create, bakery);
      await invoke(projectChannels.create, { name: "Blank", theme: "light" });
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
      await invoke(projectChannels.commit, project.sessionId, []);
      await invoke(projectChannels.commit, "0c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f", []);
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

    await expect(invoke(projectChannels.keptCopy, project.sessionId)).resolves.toEqual({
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
      unnamed.invoke(projectChannels.keptCopy, project.sessionId),
    ).resolves.toMatchObject({
      first: null,
      last: null,
    });
    // None for a replaced opening, or a site without one.
    await expect(
      invoke(projectChannels.keptCopy, "22222222-2222-4222-8222-222222222222"),
    ).resolves.toEqual({
      status: "none",
    });
    const none = setUp(
      {},
      { keptCopies: { backups: { keptBeforeUpdate: () => undefined }, version: "0.4.0" } },
    );
    await expect(none.invoke(projectChannels.keptCopy, project.sessionId)).resolves.toEqual({
      status: "none",
    });
  });

  it("tells the window a copy is being saved once its file is chosen, never before (#3162)", async () => {
    const dir = tempDir();
    writeFileSync(join(dir, "kept.wforge"), "kept");
    const keptCopies = { backups: keptAt(join(dir, "kept.wforge")), version: "0.4.0" };
    for (const channel of [projectChannels.saveZip, projectChannels.saveKeptCopy]) {
      const chosen = vi.fn();
      const choose = async () => {
        expect(chosen).not.toHaveBeenCalled();
        return join(dir, "Saved.file");
      };
      const { invoke } = setUp(
        { chooseSiteZipToSave: choose, chooseKeptCopyToSave: choose },
        { chosen, keptCopies },
      );
      await invoke(channel, project.sessionId);
      expect(chosen).toHaveBeenCalledOnce();

      const canceled = vi.fn();
      const none = setUp(
        { chooseSiteZipToSave: async () => undefined },
        { chosen: canceled, keptCopies },
      );
      await none.invoke(channel, project.sessionId);
      expect(canceled).not.toHaveBeenCalled();
    }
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

    // As an earlier version kept a write-protected site's (#2468): the person can edit theirs.
    chmodSync(kept, 0o444);
    await expect(invoke(projectChannels.saveKeptCopy, project.sessionId)).resolves.toEqual({
      status: "saved",
      fileName: "Saved.wforge",
    });
    expect(chooseKeptCopyToSave).toHaveBeenCalledWith("Bakery (for Webforge 0.1.0 to 0.3.1)");
    expect(statSync(join(dir, "Saved.wforge")).mode & 0o200).toBe(0o200);
    expect(readFileSync(join(dir, "Saved.wforge")).equals(readFileSync(kept))).toBe(true);
  });

  it("leaves the kept file whole when it's saved over itself, or over a link to it (#2468)", async () => {
    const dir = tempDir();
    const kept = join(dir, "kept.wforge");
    const link = join(dir, "link.wforge");
    writeFileSync(kept, "Bakery");
    linkSync(kept, link);
    for (const chosen of [kept, link]) {
      const { invoke } = setUp(
        { chooseKeptCopyToSave: async () => chosen },
        { keptCopies: { backups: keptAt(kept), version: "0.4.0" } },
      );

      // True: the file they chose holds the copy.
      await expect(invoke(projectChannels.saveKeptCopy, project.sessionId)).resolves.toEqual({
        status: "saved",
        fileName: basename(chosen),
      });
      expect(readFileSync(kept, "utf8")).toBe("Bakery");
      expect(readFileSync(chosen, "utf8")).toBe("Bakery");
    }
  });

  it("leaves no broken file, and the one it would replace whole, when the disk fills (#2468)", async () => {
    const dir = tempDir();
    const kept = join(dir, "kept.wforge");
    writeFileSync(kept, "Bakery");
    writeFileSync(join(dir, "Old.wforge"), "earlier");
    disk.full = true;
    try {
      for (const name of ["New.wforge", "Old.wforge"]) {
        const { invoke } = setUp(
          { chooseKeptCopyToSave: async () => join(dir, name) },
          { keptCopies: { backups: keptAt(kept), version: "0.4.0" } },
        );
        await expect(invoke(projectChannels.saveKeptCopy, project.sessionId)).resolves.toEqual({
          status: "failed",
          reason: "unknown",
        });
      }
    } finally {
      disk.full = false;
    }

    expect(readdirSync(dir).sort()).toEqual(["Old.wforge", "kept.wforge"]);
    expect(readFileSync(join(dir, "Old.wforge"), "utf8")).toBe("earlier");
  });

  it("names the copy for the one release that opens it, or for the update when none does", async () => {
    const chooseKeptCopyToSave = vi.fn(async (_name: string) => undefined);
    // Saved by 0.3.1: the releases before it have an older site format.
    const one = setUp(
      { chooseKeptCopyToSave },
      { keptCopies: { backups: keptAt("x", { fileFormat: 2, siteFormat: 22 }), version: "0.4.0" } },
    );
    await one.invoke(projectChannels.saveKeptCopy, project.sessionId);
    expect(chooseKeptCopyToSave).toHaveBeenLastCalledWith("Bakery (for Webforge 0.3.1)");

    // Saved by a development build, newer than any release.
    const none = setUp(
      { chooseKeptCopyToSave },
      { keptCopies: { backups: keptAt("x", { fileFormat: 2, siteFormat: 99 }), version: "0.4.0" } },
    );
    await none.invoke(projectChannels.saveKeptCopy, project.sessionId);
    expect(chooseKeptCopyToSave).toHaveBeenLastCalledWith("Bakery (from before the update)");
  });

  it("saves nothing without a copy, when the person cancels, or for a replaced opening", async () => {
    const without = setUp(
      {},
      { keptCopies: { backups: { keptBeforeUpdate: () => undefined }, version: "0.4.0" } },
    );
    await expect(without.invoke(projectChannels.saveKeptCopy, project.sessionId)).resolves.toEqual({
      status: "failed",
      reason: "no-copy",
    });

    const canceled = setUp({}, { keptCopies: { backups: keptAt("x"), version: "0.4.0" } });
    await expect(canceled.invoke(projectChannels.saveKeptCopy, project.sessionId)).resolves.toEqual(
      {
        status: "canceled",
      },
    );

    await expect(
      canceled.invoke(projectChannels.saveKeptCopy, "22222222-2222-4222-8222-222222222222"),
    ).resolves.toEqual({ status: "canceled" });

    // Never over the open site's own file, which the store has open.
    const over = setUp(
      { chooseKeptCopyToSave: async () => "/sites/Bakery.wforge" },
      { keptCopies: { backups: keptAt("x"), version: "0.4.0" } },
    );
    await expect(over.invoke(projectChannels.saveKeptCopy, project.sessionId)).resolves.toEqual({
      status: "failed",
      reason: "open-site",
    });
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
        return "go";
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

    const fromRecent = invoke(projectChannels.openRecent, "a".repeat(32));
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

  it("keeps the site when Close Site was dropped while it waited (#3018)", async () => {
    const queue = createOpenQueue();
    const { invoke } = setUp({}, { queue });
    const held = Promise.withResolvers<void>();
    const running = queue.run(
      () => held.promise,
      () => undefined,
    );
    const closing = invoke(projectChannels.close, "22222222-2222-4222-8222-222222222222");
    await new Promise((resolve) => setTimeout(resolve, 10));

    queue.dropWaiting();
    await expect(closing).resolves.toBe("kept");
    held.resolve();
    await running;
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
    const fromDialog = invoke(projectChannels.open);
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
