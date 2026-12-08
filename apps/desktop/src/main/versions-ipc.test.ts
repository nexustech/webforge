import { join } from "node:path";
import {
  changedDocuments,
  createSite,
  DEFAULT_THEME,
  type SiteDoc,
  VERSION_NAME_MAX,
} from "@webforge/model";
import {
  fillFromSiteZip,
  ProjectStore,
  readSiteZip,
  SITE_ZIP_MANIFEST,
  siteZipEntries,
} from "@webforge/storage";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import type { IpcMain, IpcMainInvokeEvent } from "electron";
import { strFromU8, strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SiteContent } from "../shared/ipc/site.js";
import type { VersionSummary } from "../shared/ipc/versions.js";
import { createOpenQueue } from "./open-queue.js";
import type { ProjectSession } from "./project-session.js";
import { sessionForTest } from "./project-session.test-helper.js";
import {
  BEFORE_SITE_WIDE_GAP_MS,
  e2eSlowSaveMs,
  registerVersionsHandlers,
  type VersionsOptions,
  versionsFeature,
} from "./versions-ipc.js";

type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => Promise<unknown>;

const APP_URL = "file:///app/index.html";
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
/** A version's site as the renderer sends it for its picture (#1561). */
const CONTENT: SiteContent = {
  snapshot: {
    name: "Rosa's Bakery",
    language: "en",
    theme: DEFAULT_THEME,
    layout: { header: [], footer: [] },
    pages: [
      { id: "home", path: "index", title: "Home", doc: { root: { props: {} }, content: [] } },
    ],
    media: [],
  },
  media: [],
  documents: [],
};

const tempDir = tempDirFactory("webforge-versions-");
let dir: string;
let session: ProjectSession;
let site: SiteDoc;

beforeEach(async () => {
  dir = tempDir();
  session = sessionForTest();
  site = createSite({
    name: "Rosa's Bakery",
    language: "en",
    homeTitle: "Home",
    notFoundTitle: "404",
  });
  await session.create(join(dir, "Rosa's Bakery.wforge"), {
    name: "Rosa's Bakery",
    fill: async ({ store }) => store.saveSite(site),
  });
  await session.readSite();
  // Failures are logged by design; keep test output clean.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(async () => {
  await session.close();
  vi.restoreAllMocks();
});

function setUp(options: Partial<VersionsOptions> = {}) {
  const handlers = new Map<string, Handler>();
  const ipc = {
    handle: (channel: string, handler: Handler) => handlers.set(channel, handler),
  } as unknown as Pick<IpcMain, "handle">;
  const beforeSwitch = vi.fn(async () => undefined);
  registerVersionsHandlers(ipc, (url) => url === APP_URL, {
    session,
    dialogs: { chooseNewProjectPath: async (name) => join(dir, `${name}.wforge`) },
    pictureOf: async () => JPEG,
    versionsKept: async () => 5,
    beforeSwitch,
    queue: createOpenQueue(),
    ...options,
  });
  const invoke = (channel: string, ...args: unknown[]) => {
    const handler = handlers.get(channel);
    if (handler === undefined) throw new Error(`No handler for ${channel}`);
    return handler({ senderFrame: { url: APP_URL } } as IpcMainInvokeEvent, ...args);
  };
  return { invoke, beforeSwitch, sessionId: session.current()?.sessionId ?? "" };
}

/** The site renamed, saved as autosave saves it. */
async function rename(name: string): Promise<void> {
  const next = {
    ...site,
    settings: { ...site.settings, general: { ...site.settings.general, name } },
  };
  await session.commit(changedDocuments(site, next));
  site = next;
}

const listed = async (invoke: ReturnType<typeof setUp>["invoke"], sessionId: string) => {
  const result = (await invoke("versions:list", sessionId)) as {
    status: string;
    versions: VersionSummary[];
  };
  return result.versions;
};

describe("the versions IPC calls (4.6)", () => {
  it("saves a version with the person's name, newest first, and its picture after (#1561)", async () => {
    const saved = vi.fn();
    const pictureOf = vi.fn(async () => JPEG);
    const { invoke, sessionId } = setUp({ saved, pictureOf });

    const first = await invoke("versions:save", sessionId, {
      name: " Before the menu ",
      reason: "manual",
    });
    await rename("Rosa's");
    await invoke("versions:save", sessionId, { name: "", reason: "before-site-wide" });

    expect(first).toMatchObject({
      status: "saved",
      version: { name: "Before the menu", reason: "manual" },
    });
    // Saved without waiting for a picture, which takes a build to draw; the window is told of each.
    expect((first as { version: VersionSummary }).version.thumbnailHash).toBeUndefined();
    expect(pictureOf).not.toHaveBeenCalled();
    const versions = await listed(invoke, sessionId);
    expect(versions.map((version) => version.reason)).toEqual(["before-site-wide", "manual"]);
    expect(saved.mock.calls).toEqual([
      [sessionId, versions[1]?.id],
      [sessionId, versions[0]?.id],
    ]);

    // The window then asks for the first's picture, drawn from its site as the window sends it.
    const id = versions[1]?.id ?? "";
    expect(await invoke("versions:add-picture", sessionId, id, CONTENT, "about.html")).toEqual({
      status: "added",
    });
    expect(pictureOf).toHaveBeenCalledWith(
      sessionId,
      expect.objectContaining({ snapshot: expect.objectContaining({ name: "Rosa's Bakery" }) }),
      "about.html",
    );
    // The picture is a blob of the site's, which the media protocol serves by its hash.
    const hash = (await listed(invoke, sessionId))[1]?.thumbnailHash ?? "";
    expect((await session.forSession(sessionId).readMedia(hash))?.mime).toBe("image/jpeg");
  });

  it("adds no picture it couldn't draw, nor one for a version that's gone or another opening", async () => {
    const pictureOf = vi.fn(async (): Promise<Uint8Array | undefined> => undefined);
    const { invoke, sessionId } = setUp({ pictureOf });
    await invoke("versions:save", sessionId, { name: "No picture", reason: "manual" });
    const id = (await listed(invoke, sessionId))[0]?.id ?? "";

    expect(await invoke("versions:add-picture", sessionId, id, CONTENT, "index.html")).toEqual({
      status: "failed",
      reason: "draw",
    });
    expect((await listed(invoke, sessionId))[0]?.thumbnailHash).toBeUndefined();

    pictureOf.mockResolvedValue(JPEG);
    const gone = "0d6c1e2f-3a4b-4c5d-8e6f-7a8b9c0d1e2f";
    expect(await invoke("versions:add-picture", sessionId, gone, CONTENT, "index.html")).toEqual({
      status: "not-found",
    });
    // Another opening's: refused before anything is drawn.
    pictureOf.mockClear();
    expect(
      await invoke(
        "versions:add-picture",
        "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d",
        id,
        CONTENT,
        "index.html",
      ),
    ).toEqual({ status: "failed", reason: "stale-session" });
    expect(pictureOf).not.toHaveBeenCalled();
  });

  it("says where and when each version was last published, by its destination's name (4.6b)", async () => {
    const { invoke, sessionId } = setUp();
    await invoke("versions:save", sessionId, { name: "Spring", reason: "manual" });
    await invoke("versions:save", sessionId, { name: "Summer", reason: "manual" });
    const [summer, spring] = await listed(invoke, sessionId);
    const destination = {
      id: "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10",
      name: "Rosa's host",
      kind: "file-transfer" as const,
      settings: { protocol: "ftps" as const, host: "ftp.example.com", user: "rosa", folder: "/" },
    };
    const at = (destinationId: string) => ({
      destinationId,
      publishedAt: "2026-11-07T09:15:00.000Z",
      check: "live" as const,
    });
    await session.site(sessionId).withStore(
      "shared",
      (store) => {
        store.writeMeta("publishDestinations", [destination]);
        store.recordPublish(summer?.id ?? "", at(destination.id));
        // Published to a destination removed since.
        store.recordPublish(spring?.id ?? "", at("0b9a8f6e-3c2d-4e1f-8a7b-6c5d4e3f2a10"));
      },
      () => undefined,
    );

    const versions = await listed(invoke, sessionId);
    expect(versions.map((version) => version.published)).toEqual([
      { at: "2026-11-07T09:15:00.000Z", to: "Rosa's host" },
      { at: "2026-11-07T09:15:00.000Z" },
    ]);
  });

  it("keeps the person's Versions kept of Webforge's own versions, and every one of the person's", async () => {
    let time = 0;
    const { invoke, sessionId } = setUp({ versionsKept: async () => 2, now: () => time });
    await invoke("versions:save", sessionId, { name: "Mine", reason: "manual" });
    for (let index = 0; index < 4; index++) {
      await invoke("versions:save", sessionId, { name: "", reason: "before-site-wide" });
      time += BEFORE_SITE_WIDE_GAP_MS;
    }

    const versions = await listed(invoke, sessionId);
    expect(versions.map((version) => version.reason)).toEqual([
      "before-site-wide",
      "before-site-wide",
      "manual",
    ]);
  });

  it("asks the renderer to save its last changes before it saves a version (ADR 0018 §3)", async () => {
    const order: string[] = [];
    const { invoke, sessionId } = setUp({
      flush: async () => {
        order.push("flush");
      },
      saved: () => {
        order.push("saved");
      },
    });
    await invoke("versions:save", sessionId, { name: "Mine", reason: "manual" });
    expect(order).toEqual(["flush", "saved"]);
  });

  it("saves one version before a burst of changes to every page, and keeps the daily one (4.6)", async () => {
    let time = Date.parse("2026-11-06T10:00:00Z");
    const { invoke, sessionId } = setUp({ now: () => time, versionsKept: async () => 5 });
    await session.forSession(sessionId).saveVersion({
      name: "",
      reason: "daily",
      kept: 5,
    });

    // Ten pages deleted inside five minutes.
    const results = [];
    for (let page = 0; page < 10; page++) {
      results.push(
        await invoke("versions:save", sessionId, { name: "", reason: "before-site-wide" }),
      );
      time += 20_000;
    }

    expect(results.map((result) => (result as { status: string }).status)).toEqual([
      "saved",
      ...Array.from({ length: 9 }, () => "skipped"),
    ]);
    expect((await listed(invoke, sessionId)).map((version) => version.reason)).toEqual([
      "before-site-wide",
      "daily",
    ]);
    // Five minutes after the first, the next change is a new burst; the person's own are never held back.
    time = Date.parse("2026-11-06T10:05:00Z");
    expect(
      await invoke("versions:save", sessionId, { name: "", reason: "before-site-wide" }),
    ).toMatchObject({ status: "saved" });
    expect(
      await invoke("versions:save", sessionId, { name: "Mine", reason: "manual" }),
    ).toMatchObject({ status: "saved" });
  });

  it("counts main's own version before an app's changes in the same burst (4.9, S20)", async () => {
    const versions = registerVersionsHandlers({ handle: () => undefined } as never, () => true, {
      session,
      dialogs: { chooseNewProjectPath: async () => undefined },
      queue: createOpenQueue(),
      pictureOf: async () => undefined,
      versionsKept: async () => 5,
      now: () => 0,
    });
    const sessionId = session.current()?.sessionId ?? "";

    expect(await versions.saveVersionBefore(sessionId, "Before Claude's changes")).toMatchObject({
      status: "saved",
      version: { name: "Before Claude's changes" },
    });
    // The second of a burst isn't saved: the first holds the site from before it.
    expect(await versions.saveVersionBefore(sessionId, "Before Claude's changes")).toEqual({
      status: "skipped",
    });

    const result = await session.forSession(sessionId).listVersions();
    expect(result.status === "ok" ? result.versions.length : 0).toBe(1);
  });

  it("cleans up once the renderer has saved its last changes, for its own opening only (P3)", async () => {
    const flush = vi.fn(async () => undefined);
    const { invoke, sessionId } = setUp({ flush });

    expect(await invoke("versions:clean-up", sessionId)).toMatchObject({ status: "cleaned" });
    expect(flush).toHaveBeenCalledOnce();
    expect(await invoke("versions:clean-up", "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d")).toEqual({
      status: "failed",
      reason: "stale-session",
    });
    expect(flush).toHaveBeenCalledOnce();
  });

  it("reads a version's site as it was, and deletes it", async () => {
    const { invoke, sessionId } = setUp();
    const saved = (await invoke("versions:save", sessionId, {
      name: "First",
      reason: "manual",
    })) as {
      version: VersionSummary;
    };
    await rename("Rosa's");

    expect(await invoke("versions:read-site", sessionId, saved.version.id)).toMatchObject({
      status: "ok",
      site: { settings: { general: { name: "Rosa's Bakery" } } },
    });
    expect(await invoke("versions:delete", sessionId, saved.version.id)).toEqual({
      status: "deleted",
    });
    expect(await invoke("versions:delete", sessionId, saved.version.id)).toEqual({
      status: "not-found",
    });
    expect(await invoke("versions:read-site", sessionId, saved.version.id)).toEqual({
      status: "not-found",
    });
  });

  it("renames a version and keeps one Webforge saved, and says which the live site came from (#1484, #1494)", async () => {
    const { invoke, sessionId } = setUp();
    const save = async (name: string, reason: "manual" | "before-site-wide") =>
      ((await invoke("versions:save", sessionId, { name, reason })) as { version: VersionSummary })
        .version;
    const before = await save("Before deleting 3 pages", "before-site-wide");
    const mine = await save("", "manual");

    expect(
      await invoke("versions:update", sessionId, before.id, { name: " The old menu " }),
    ).toEqual({ status: "updated" });
    expect(await invoke("versions:update", sessionId, before.id, { kept: true })).toEqual({
      status: "updated",
    });
    expect(await invoke("versions:update", sessionId, crypto.randomUUID(), { kept: true })).toEqual(
      { status: "not-found" },
    );
    const facts = async () =>
      (await listed(invoke, sessionId)).map(({ name, renamed, keptBy }) => ({
        name,
        renamed,
        keptBy,
      }));
    expect(await facts()).toEqual([
      { name: "", renamed: undefined, keptBy: undefined },
      { name: "Before deleting 3 pages", renamed: "The old menu", keptBy: "person" },
    ]);

    // An empty name puts back the one it was saved with; stopped, it's kept no more.
    await invoke("versions:update", sessionId, before.id, { name: "", kept: false });
    expect((await facts())[1]).toEqual({
      name: "Before deleting 3 pages",
      renamed: undefined,
      keptBy: undefined,
    });
    expect(mine.keptBy).toBeUndefined();
  });

  it("refuses an update that changes nothing, or a name past Save Version's limit", async () => {
    const { invoke, sessionId } = setUp();
    const id = crypto.randomUUID();
    await expect(invoke("versions:update", sessionId, id, {})).rejects.toThrow();
    await expect(
      invoke("versions:update", sessionId, id, { name: "x".repeat(VERSION_NAME_MAX + 1) }),
    ).rejects.toThrow();
    await expect(invoke("versions:update", sessionId, id, { kept: "yes" })).rejects.toThrow();
  });

  it("lists a site opened from a ZIP whose version has a long name and an id that isn't a UUID (#2038)", async () => {
    // A ZIP edited by hand: its one version named 300 characters, with an id of "v1".
    const source = ProjectStore.create(join(dir, "Source.wforge"), { name: "Rosa's Bakery" });
    source.saveSite(site);
    source.saveVersion("First", "manual");
    const entries = Object.fromEntries(siteZipEntries(source));
    source.close();
    const manifest = JSON.parse(strFromU8(entries[SITE_ZIP_MANIFEST] as Uint8Array)) as {
      versions: Record<string, unknown>[];
    };
    entries[SITE_ZIP_MANIFEST] = strToU8(
      JSON.stringify({
        ...manifest,
        versions: manifest.versions.map((version) => ({
          ...version,
          id: "v1",
          name: "x".repeat(300),
        })),
      }),
    );
    const zip = readSiteZip(zipSync(entries));
    await session.create(join(dir, "From ZIP.wforge"), {
      name: "Rosa's Bakery",
      fill: async ({ store }) => fillFromSiteZip(store, zip),
    });
    await session.readSite();

    const { invoke, sessionId } = setUp();
    const [version] = await listed(invoke, sessionId);
    expect(version?.name).toBe("x".repeat(VERSION_NAME_MAX));
    expect(version?.id).not.toBe("v1");
  });

  it("does nothing for a renderer loaded for another opening of the site (R6)", async () => {
    const { invoke } = setUp();
    const other = "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d";
    expect(await invoke("versions:save", other, { name: "x", reason: "manual" })).toEqual({
      status: "failed",
      reason: "stale-session",
    });
    expect(await invoke("versions:list", other)).toEqual({
      status: "failed",
      reason: "stale-session",
    });
    expect(await invoke("versions:open-as-new-site", other, crypto.randomUUID(), "Copy")).toEqual({
      status: "canceled",
    });
  });

  it("opens a version as a new site only once a switch of site already running has ended (#1778)", async () => {
    const queue = createOpenQueue();
    const { invoke, sessionId, beforeSwitch } = setUp({ queue });
    const saved = (await invoke("versions:save", sessionId, {
      name: "First",
      reason: "manual",
    })) as { version: VersionSummary };
    let release: () => void = () => undefined;
    // A site handed over, say, opening as the person asks for the version.
    const running = queue.run(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
      () => undefined,
    );

    const opening = invoke("versions:open-as-new-site", sessionId, saved.version.id, "Copy");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(beforeSwitch).not.toHaveBeenCalled();

    release();
    await running;
    expect(await opening).toMatchObject({ status: "opened", project: { name: "Copy" } });
    expect(beforeSwitch).toHaveBeenCalledOnce();
    await session.close();
  });

  it("tells the window once the new site's file is chosen, never when its dialog is canceled (#1788)", async () => {
    const chosen = vi.fn();
    const { invoke, sessionId } = setUp({ chosen });
    const saved = (await invoke("versions:save", sessionId, {
      name: "First",
      reason: "manual",
    })) as { version: VersionSummary };

    const canceled = setUp({ chosen, dialogs: { chooseNewProjectPath: async () => undefined } });
    expect(
      await canceled.invoke("versions:open-as-new-site", sessionId, saved.version.id, "Copy"),
    ).toEqual({ status: "canceled" });
    expect(chosen).not.toHaveBeenCalled();

    expect(
      await invoke("versions:open-as-new-site", sessionId, saved.version.id, "Copy"),
    ).toMatchObject({ status: "opened" });
    expect(chosen).toHaveBeenCalledOnce();
    await session.close();
  });

  it("refuses a renderer it doesn't trust", async () => {
    const handlers = new Map<string, Handler>();
    registerVersionsHandlers(
      { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) } as never,
      () => false,
      {
        session,
        dialogs: { chooseNewProjectPath: async () => undefined },
        queue: createOpenQueue(),
        pictureOf: async () => undefined,
        versionsKept: async () => 5,
      },
    );
    await expect(
      handlers.get("versions:list")?.(
        { senderFrame: { url: "https://x" } } as IpcMainInvokeEvent,
        "",
      ),
    ).rejects.toThrow();
  });

  it("opens a version as a new site, which replaces the open one with no destinations (P5)", async () => {
    const { invoke, sessionId, beforeSwitch } = setUp();
    const saved = (await invoke("versions:save", sessionId, {
      name: "First",
      reason: "manual",
    })) as {
      version: VersionSummary;
    };
    await rename("Rosa's");

    const opened = await invoke(
      "versions:open-as-new-site",
      sessionId,
      saved.version.id,
      "Rosa's Bakery (First)",
    );

    // Named as the renderer words it; its site's own name is the version's.
    expect(opened).toMatchObject({ status: "opened", project: { name: "Rosa's Bakery (First)" } });
    expect(beforeSwitch).toHaveBeenCalledOnce();
    expect(session.current()?.sessionId).not.toBe(sessionId);
    expect(await session.readSite()).toMatchObject({
      status: "ok",
      site: { settings: { general: { name: "Rosa's Bakery" } } },
    });
    await session.close();
    // A site of its own: no versions of the first, and its own id.
    const copy = ProjectStore.open(join(dir, "Rosa's Bakery (First).wforge"));
    try {
      expect(copy.listVersions()).toEqual([]);
    } finally {
      copy.close();
    }
  });

  it("saves main's own version before an app's changes, the last changes saved first (4.9, S20)", async () => {
    const flush = vi.fn(async () => undefined);
    const saved = vi.fn();
    const handlers = new Map<string, Handler>();
    const versions = registerVersionsHandlers(
      { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) } as never,
      () => true,
      {
        session,
        dialogs: { chooseNewProjectPath: async () => undefined },
        queue: createOpenQueue(),
        pictureOf: async () => JPEG,
        versionsKept: async () => 5,
        flush,
        saved,
      },
    );
    const sessionId = session.current()?.sessionId ?? "";

    expect(await versions.saveVersionBefore(sessionId, "Before Claude's changes")).toMatchObject({
      status: "saved",
    });
    expect(
      await versions.saveVersionBefore("9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d", "x"),
    ).toMatchObject({ status: "failed" });

    // Once, for the opening it saves in; another opening's request saves nothing.
    expect(flush).toHaveBeenCalledOnce();
    expect((await session.forSession(sessionId).listVersions()).status).toBe("ok");
    const listed = await session.forSession(sessionId).listVersions();
    expect(listed.status === "ok" ? listed.versions : []).toMatchObject([
      { name: "Before Claude's changes", reason: "before-site-wide" },
    ]);
    // The window is told, as for the person's own, and asks for its picture (#1561).
    expect(saved).toHaveBeenCalledWith(
      sessionId,
      listed.status === "ok" ? listed.versions[0]?.id : "",
    );
  });

  it("opens nothing when the version has gone, or the person cancels", async () => {
    const { invoke, sessionId } = setUp({
      dialogs: { chooseNewProjectPath: async () => undefined },
      queue: createOpenQueue(),
    });
    expect(
      await invoke("versions:open-as-new-site", sessionId, crypto.randomUUID(), "Copy"),
    ).toEqual({
      status: "failed",
      reason: "not-found",
    });
    const saved = (await invoke("versions:save", sessionId, {
      name: "First",
      reason: "manual",
    })) as {
      version: VersionSummary;
    };
    expect(await invoke("versions:open-as-new-site", sessionId, saved.version.id, "Copy")).toEqual({
      status: "canceled",
    });
    expect(session.current()?.sessionId).toBe(sessionId);
  });
});

describe("versionsFeature (#985)", () => {
  const options = (): VersionsOptions => ({
    session,
    dialogs: { chooseNewProjectPath: async (name) => join(dir, `${name}.wforge`) },
    queue: createOpenQueue(),
    pictureOf: async () => JPEG,
    versionsKept: async () => 5,
  });

  it("saves no version before its calls are registered, as with no site open", async () => {
    const feature = versionsFeature(options());
    const sessionId = session.current()?.sessionId ?? "";

    expect(await feature.saveVersionBefore(sessionId, "Before Claude's changes")).toEqual({
      status: "failed",
      reason: "unknown",
    });
  });

  it("registers Version History's calls, and saves through them once it has", async () => {
    const channels: string[] = [];
    const ipc = {
      handle: (channel: string) => channels.push(channel),
    } as unknown as Pick<IpcMain, "handle">;
    const feature = versionsFeature(options());

    feature.register?.(ipc, (url) => url === APP_URL);

    expect(channels).toContain("versions:save");
    const sessionId = session.current()?.sessionId ?? "";
    expect(await feature.saveVersionBefore(sessionId, "Before Claude's changes")).toMatchObject({
      status: "saved",
      version: { name: "Before Claude's changes" },
    });
  });
});

describe("e2eSlowSaveMs (#1949)", () => {
  it("slows a version's save only in an unpackaged app the E2E tests launch, up to 10 s", () => {
    const slowed = { WEBFORGE_E2E_SLOW_VERSION_SAVE: "2500" };
    expect(e2eSlowSaveMs(false, slowed)).toBe(2500);
    // Never in the installed app, and nothing without the variable or with a bad one.
    expect(e2eSlowSaveMs(true, slowed)).toBe(0);
    expect(e2eSlowSaveMs(false, {})).toBe(0);
    expect(e2eSlowSaveMs(false, { WEBFORGE_E2E_SLOW_VERSION_SAVE: "soon" })).toBe(0);
    expect(e2eSlowSaveMs(false, { WEBFORGE_E2E_SLOW_VERSION_SAVE: "600000" })).toBe(10_000);
  });
});
