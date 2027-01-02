import { changedDocuments, createSite, DEFAULT_THEME } from "@webforge/model";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_PREFERENCES } from "../shared/ipc/prefs.js";
import { fakeSubscribe } from "./api/call.test-helper.js";
import { createWebforgeApi, type Invoke, type Subscribe } from "./api.js";

const SESSION = "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d";
/** An export's operation id (A14). */
const OPERATION = "22222222-2222-4222-8222-222222222222";

const noEvents: Subscribe = () => () => undefined;

/** The API without main-process events, for the request/response tests. */
const apiWith = (invoke: Invoke) => createWebforgeApi(invoke, noEvents);

describe("createWebforgeApi", () => {
  it("calls the contract channel and returns the parsed app info", async () => {
    const invoke = vi.fn(async () => ({ name: "Webforge", version: "1.0.0" }));
    const api = apiWith(invoke);

    await expect(api.app.getInfo()).resolves.toEqual({ name: "Webforge", version: "1.0.0" });
    expect(invoke).toHaveBeenCalledWith("app:get-info");
  });

  it("rejects a response that does not match the contract", async () => {
    const api = apiWith(async () => ({ name: 42 }));

    await expect(api.app.getInfo()).rejects.toThrow();
  });

  it("calls the site channels and returns their parsed results", async () => {
    const project = {
      sessionId: SESSION,
      name: "Bakery",
      fileName: "Bakery.wforge",
      formatVersion: 1,
      syncService: "onedrive",
    };
    const site = createSite({
      name: "Bakery",
      language: "en",
      homeTitle: "Home",
      notFoundTitle: "Page not found",
    });
    const responses: Record<string, unknown> = {
      "project:create": { status: "opened", project },
      "project:open": { status: "canceled" },
      "project:get-current": null,
      "project:read-site": { status: "ok", site },
      "project:commit": { status: "saved" },
    };
    const invoke = vi.fn(async (channel: string, ..._args: unknown[]) => responses[channel]);
    const api = apiWith(invoke);

    const request = { name: "Bakery", theme: "light" };
    await expect(api.project.create(request)).resolves.toEqual({ status: "opened", project });
    expect(invoke).toHaveBeenCalledWith("project:create", request);
    await expect(api.project.open()).resolves.toEqual({ status: "canceled" });
    await expect(api.project.getCurrent()).resolves.toBeNull();
    await expect(api.project.readSite()).resolves.toEqual({ status: "ok", site });
    const changes = changedDocuments(undefined, site);
    await expect(api.project.commit(SESSION, changes)).resolves.toEqual({ status: "saved" });
    expect(invoke).toHaveBeenLastCalledWith("project:commit", SESSION, changes);
  });

  it("rejects a site result that does not match the contract", async () => {
    const api = apiWith(async () => ({ status: "opened", project: { path: "C:\\" } }));

    await expect(api.project.open()).rejects.toThrow();
  });

  it("rejects a site from main that is not a valid site", async () => {
    const api = apiWith(async () => ({ status: "ok", site: { formatVersion: 1 } }));

    await expect(api.project.readSite()).rejects.toThrow();
  });
});

describe("createWebforgeApi site export", () => {
  const snapshot = {
    name: "Bakery",
    language: "en",
    theme: { ...DEFAULT_THEME, preset: "light" },
    layout: { header: [], footer: [] },
    pages: [
      { id: "home", path: "index", title: "Home", doc: { root: { props: {} }, content: [] } },
    ],
    media: [],
  };

  const choices = {
    format: "folder",
    minify: false,
    developerFiles: false,
    askWebAddress: true,
  } as const;
  const output = { minify: false, developerFiles: false } as const;
  const exported = {
    status: "exported",
    format: "folder",
    name: "site",
    location: "/sites/site",
    pages: 1,
    files: 5,
    bytes: 1200,
    warnings: [],
    warningCount: 0,
  };

  it("sends the snapshot on the export channel, as its operation, and parses the result", async () => {
    const invoke = vi.fn(async () => exported);
    const api = apiWith(invoke);

    await expect(
      api.site.export(SESSION, { snapshot, media: [], choices, output }, OPERATION),
    ).resolves.toEqual(exported);
    expect(invoke).toHaveBeenCalledWith(
      "site:export",
      SESSION,
      { snapshot, media: [], choices, output },
      OPERATION,
    );
  });

  it("rejects an export result that leaks a path", async () => {
    const api = apiWith(async () => ({ ...exported, path: "C:Userssamsite" }));

    await expect(
      api.site.export(SESSION, { snapshot, media: [], choices, output }, OPERATION),
    ).rejects.toThrow();
  });

  it("reads the last export choices and opens the last export through their channels (3.3)", async () => {
    const invoke = vi.fn(async (channel: string) =>
      channel === "site:export-choices"
        ? choices
        : channel === "site:set-export-choices"
          ? null
          : "missing",
    );
    const api = apiWith(invoke);

    await expect(api.site.exportChoices(SESSION)).resolves.toEqual(choices);
    await expect(api.site.setExportChoices(SESSION, choices)).resolves.toBeNull();
    await expect(api.site.openExport(SESSION)).resolves.toBe("missing");
    expect(invoke.mock.calls).toEqual([
      ["site:export-choices", SESSION],
      ["site:set-export-choices", SESSION, choices],
      ["site:open-export", SESSION],
    ]);
  });

  it("reads and remembers the editor mode through the project UI-state channels", async () => {
    const invoke = vi.fn(async (channel: string) =>
      channel === "project:get-ui-state" ? { editorMode: "content" } : { status: "saved" },
    );
    const api = apiWith(invoke);

    await expect(api.project.getUiState()).resolves.toEqual({ editorMode: "content" });
    await expect(api.project.setUiState(SESSION, { editorMode: "design" })).resolves.toEqual({
      status: "saved",
    });
    expect(invoke).toHaveBeenLastCalledWith("project:set-ui-state", SESSION, {
      editorMode: "design",
    });
    await expect(
      apiWith(async () => ({ editorMode: "zoom" })).project.getUiState(),
    ).rejects.toThrow();
  });

  it("gets and changes the preferences through the prefs channels", async () => {
    const preferences = { ...DEFAULT_PREFERENCES, theme: "light" };
    const invoke = vi.fn(async () => preferences);
    const api = apiWith(invoke);

    await expect(api.prefs.get()).resolves.toEqual(preferences);
    await expect(api.prefs.set({ theme: "light" })).resolves.toEqual(preferences);
    expect(invoke).toHaveBeenNthCalledWith(1, "prefs:get");
    expect(invoke).toHaveBeenNthCalledWith(2, "prefs:set", { theme: "light" });
  });

  it("imports dropped or chosen files through the media channels", async () => {
    const item = {
      id: "shop",
      hash: "a".repeat(64),
      name: "shop",
      fileName: "shop.jpg",
      kind: "image",
      mimeType: "image/jpeg",
      width: 640,
      height: 480,
      alt: "",
    };
    const result = { status: "imported", items: [item], rejected: [] };
    const invoke = vi.fn(async () => result);
    const api = apiWith(invoke);
    const files = [{ fileName: "shop.jpg", data: new Uint8Array([0xff, 0xd8]) }];

    await expect(api.media.import(SESSION, OPERATION, files)).resolves.toEqual(result);
    await expect(
      api.media.choose(SESSION, OPERATION, { files: "one", kind: "image" }),
    ).resolves.toEqual(result);
    expect(invoke).toHaveBeenNthCalledWith(1, "media:import", SESSION, OPERATION, files);
    expect(invoke).toHaveBeenNthCalledWith(2, "media:choose", SESSION, OPERATION, {
      files: "one",
      kind: "image",
    });
    await expect(
      apiWith(async () => ({ ...result, items: [{ ...item, hash: "x" }] })).media.choose(
        SESSION,
        OPERATION,
        { files: "one", kind: "image" },
      ),
    ).rejects.toThrow();
  });

  it("sends dropped files' paths to the main process only, saying which had none (R13b)", async () => {
    const result = { status: "imported", items: [], rejected: [] };
    const invoke = vi.fn(async () => result);
    const paths = new Map<unknown, string>();
    const file = (name: string, path: string) => {
      const made = { name } as File;
      paths.set(made, path);
      return made;
    };
    const pathOf = (dropped: File) => {
      const path = paths.get(dropped);
      if (path === undefined) throw new Error("not a dropped file");
      return path;
    };
    const api = createWebforgeApi(invoke, noEvents, pathOf);
    const files = [
      file("shop.jpg", "C:\\Photos\\shop.jpg"),
      file("from-page.png", ""),
      { name: "made.png" } as File,
    ];

    const imported = await api.media.importFiles(SESSION, OPERATION, files);

    expect(imported).toEqual({ result, withoutPath: [1, 2] });
    // No path comes back to the renderer.
    expect(JSON.stringify(imported)).not.toContain("Photos");
    expect(invoke).toHaveBeenCalledWith("media:import-paths", SESSION, OPERATION, [
      "C:\\Photos\\shop.jpg",
    ]);
    invoke.mockClear();
    await expect(api.media.importFiles(SESSION, OPERATION, [files[1] as File])).resolves.toEqual({
      result,
      withoutPath: [0],
    });
    expect(invoke).not.toHaveBeenCalled();
  });

  it("forwards nothing but getPathForFile's answers for real files: the trust boundary for paths", async () => {
    // As webUtils.getPathForFile: a path for a File the drop gave, and an error for anything else.
    const dropped = new File([new Uint8Array([1])], "shop.jpg");
    const pathOf = vi.fn((file: File) => {
      if (!(file instanceof File)) throw new TypeError("Not a File");
      return file === dropped ? "/home/sam/Photos/shop.jpg" : "";
    });
    const invoke = vi.fn(async () => ({ status: "imported", items: [], rejected: [] }));
    const api = createWebforgeApi(invoke, noEvents, pathOf);
    // What a hostile page could pass instead of files: paths of its own, or objects that say one.
    const forged = [
      "/etc/passwd",
      { name: "/etc/passwd", path: "/etc/passwd" },
      new File([], "/etc/passwd"),
    ] as unknown as File[];

    const imported = await api.media.importFiles(SESSION, OPERATION, [...forged, dropped]);

    expect(imported.withoutPath).toEqual([0, 1, 2]);
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith("media:import-paths", SESSION, OPERATION, [
      "/home/sam/Photos/shop.jpg",
    ]);
    // Every path sent is getPathForFile's own answer, for the very File passed.
    expect(pathOf.mock.calls.map(([file]) => file)).toEqual([...forged, dropped]);
  });
});

describe("createWebforgeApi app events", () => {
  function withEvents() {
    const { subscribe, listeners } = fakeSubscribe();
    const invoke = vi.fn(async (_channel: string, ..._args: unknown[]) => null);
    return { api: createWebforgeApi(invoke, subscribe), invoke, listeners };
  }

  it("runs the save on a flush request and answers with its id and how it went (#3018)", async () => {
    const { api, invoke, listeners } = withEvents();
    const save = vi.fn(async (_leaving: boolean) => ({
      save: "saved" as const,
      dialogHasChanges: true,
    }));
    const stop = api.app.onFlushRequest(save);
    // Main may ask from now on (#3244).
    expect(invoke.mock.calls).toEqual([["project:answers-flush"]]);

    listeners.get("app:flush")?.(7, true);
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("project:flushed", 7, "saved", true),
    );

    // Told that the site is being left (#3261).
    expect(save).toHaveBeenCalledExactlyOnceWith(true);
    stop();
    expect(listeners.has("app:flush")).toBe(false);
  });

  it("gives main the home page to picture, with the request's id (#2129)", async () => {
    const { api, invoke, listeners } = withEvents();
    const given = { sessionId: SESSION, content: { media: [] }, page: "index.html" };
    const give = vi.fn(async () => given as never);
    const stop = api.preview.onSitePicture(give);

    listeners.get("preview:site-picture")?.(4);
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("preview:site-picture-content", 4, given),
    );
    stop();
    expect(listeners.has("preview:site-picture")).toBe(false);
  });

  it("answers none when giving the home page fails, or main refuses what was given (#2129)", async () => {
    const { api, invoke, listeners } = withEvents();
    api.preview.onSitePicture(async () => {
      throw new Error("no library");
    });
    listeners.get("preview:site-picture")?.(5);
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("preview:site-picture-content", 5, null),
    );

    // Main refuses an answer outside its contract: the preload then answers none, at once.
    const refused = withEvents();
    refused.invoke.mockImplementationOnce(async () => {
      throw new Error("refused");
    });
    refused.api.preview.onSitePicture(async () => ({ page: "../secret.html" }) as never);
    refused.listeners.get("preview:site-picture")?.(6);
    await vi.waitFor(() => expect(refused.invoke).toHaveBeenCalledTimes(2));
    expect(refused.invoke.mock.calls[1]).toEqual(["preview:site-picture-content", 6, null]);
  });

  it("says when the person has chosen a file in main's dialog, and nothing malformed (#1745)", () => {
    const { api, listeners } = withEvents();
    const chosen = vi.fn();
    const stop = api.project.onChosen(chosen);

    listeners.get("project:chosen")?.();
    listeners.get("project:chosen")?.("a path");
    expect(chosen).toHaveBeenCalledOnce();
    stop();
    expect(listeners.has("project:chosen")).toBe(false);
  });

  it("says when main asks the person something again, and nothing malformed (#1788)", () => {
    const { api, listeners } = withEvents();
    const unsaved = vi.fn();
    const stopUnsaved = api.project.onAskingUnsaved(unsaved);
    listeners.get("project:asking-unsaved")?.();
    expect(unsaved).toHaveBeenCalledOnce();
    stopUnsaved();
    expect(listeners.has("project:asking-unsaved")).toBe(false);
    const asking = vi.fn();
    const stop = api.project.onAsking(asking);

    listeners.get("project:asking")?.();
    listeners.get("project:asking")?.("a path");
    expect(asking).toHaveBeenCalledOnce();
    stop();
    expect(listeners.has("project:asking")).toBe(false);
  });

  it("logs a malformed event by its channel, never its content, and doesn't act on it (#1986)", async () => {
    const { api, invoke, listeners } = withEvents();
    const save = vi.fn(async () => ({ save: "saved" as const, dialogHasChanges: false }));
    api.app.onFlushRequest(save);
    invoke.mockClear();

    listeners.get("app:flush")?.("/home/sam/Bakery.wforge");

    await vi.waitFor(() => expect(invoke).toHaveBeenCalled());
    expect(invoke.mock.calls).toEqual([["app:log-failure", "ipc.event", "dropped app:flush"]]);
    expect(save).not.toHaveBeenCalled();
  });

  it("answers that it isn't saved when saving fails (#3018), and ignores malformed requests", async () => {
    const { api, invoke, listeners } = withEvents();
    const save = vi.fn(async () => {
      throw new Error("disk full");
    });
    api.app.onFlushRequest(save);

    listeners.get("app:flush")?.("seven", true);
    listeners.get("app:flush")?.(3, false);
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("project:flushed", 3, "not-saved", false),
    );

    expect(save).toHaveBeenCalledTimes(1);
  });

  it("passes on an export's progress with its operation, ignoring malformed messages, and cancels it (3.1, A14)", async () => {
    const { api, invoke, listeners } = withEvents();
    const listener = vi.fn();
    const stop = api.site.onExportProgress(listener);

    listeners.get("site:export-progress")?.(OPERATION, { stage: "pages", done: 0, total: 2 });
    listeners.get("site:export-progress")?.(OPERATION, { stage: "pages", path: "/home/sam" });
    listeners.get("site:export-progress")?.({ stage: "writing" });
    await api.site.cancelExport(OPERATION);

    expect(listener.mock.calls).toEqual([[OPERATION, { stage: "pages", done: 0, total: 2 }]]);
    expect(invoke).toHaveBeenCalledWith("site:cancel-export", OPERATION);
    stop();
    expect(listeners.has("site:export-progress")).toBe(false);
  });

  it("passes on a saved page's progress with its operation, and cancels it (#2909)", async () => {
    const { api, invoke, listeners } = withEvents();
    const listener = vi.fn();
    const stop = api.preview.onSavePageProgress(listener);

    listeners.get("preview:save-page-progress")?.(OPERATION, { stage: "drawing" });
    listeners.get("preview:save-page-progress")?.(OPERATION, { stage: "writing" });
    await api.preview.cancelSavePage(OPERATION);

    expect(listener.mock.calls).toEqual([[OPERATION, { stage: "drawing" }]]);
    expect(invoke).toHaveBeenCalledWith("preview:cancel-save-page", OPERATION);
    stop();
    expect(listeners.has("preview:save-page-progress")).toBe(false);
  });

  it("passes on a choose's progress with its operation, ignoring malformed messages, and cancels it (#2748)", async () => {
    const { api, invoke, listeners } = withEvents();
    const listener = vi.fn();
    const stop = api.media.onImportProgress(listener);

    listeners.get("media:import-progress")?.(OPERATION, { done: 1, total: 2 });
    listeners.get("media:import-progress")?.(OPERATION, { done: 1, total: 2, path: "/home/sam" });
    listeners.get("media:import-progress")?.({ done: 1, total: 2 });
    await api.media.cancelImport(OPERATION);

    expect(listener.mock.calls).toEqual([[OPERATION, { done: 1, total: 2 }]]);
    expect(invoke).toHaveBeenCalledWith("media:cancel-import", OPERATION);
    stop();
    expect(listeners.has("media:import-progress")).toBe(false);
  });
});

describe("createWebforgeApi AI requests (4.8)", () => {
  function withEvents() {
    const { subscribe, listeners } = fakeSubscribe();
    const invoke = vi.fn(async (_channel: string, ..._args: unknown[]) => null);
    return { api: createWebforgeApi(invoke, subscribe), invoke, listeners };
  }

  it("answers an AI app's request with its id, and says when it listens", async () => {
    const { api, invoke, listeners } = withEvents();
    const answer = vi.fn(async () => ({ status: "done" as const, data: { name: "Bakery" } }));
    const stop = api.ai.onRequest(SESSION, answer);
    expect(invoke).toHaveBeenCalledWith("ai:listening", SESSION, true);

    const request = { kind: "query", name: "outline", input: {} };
    listeners.get("ai:request")?.(4, request);
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("ai:answer", 4, {
        status: "done",
        data: { name: "Bakery" },
      }),
    );
    expect(answer).toHaveBeenCalledWith(request, expect.any(Function), expect.any(Function));
    // Asking the person for it tells main, with its id (5.34).
    const asking = (answer.mock.calls[0] as unknown[] | undefined)?.[2] as () => void;
    asking();
    expect(invoke).toHaveBeenCalledWith("ai:asking", 4);

    stop();
    expect(listeners.has("ai:request")).toBe(false);
    expect(invoke).toHaveBeenLastCalledWith("ai:listening", SESSION, false);
  });

  it("answers busy when answering fails, and ignores malformed requests", async () => {
    const { api, invoke, listeners } = withEvents();
    const answer = vi.fn(async () => {
      throw new Error("no session");
    });
    api.ai.onRequest(SESSION, answer);

    listeners.get("ai:request")?.(5, { kind: "delete everything" });
    listeners.get("ai:request")?.(6, { kind: "query", name: "outline", input: {} });
    await vi.waitFor(() =>
      expect(invoke).toHaveBeenCalledWith(
        "ai:answer",
        6,
        expect.objectContaining({ status: "busy" }),
      ),
    );
    expect(answer).toHaveBeenCalledTimes(1);
  });
});
