import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import {
  changedDocuments,
  createSite,
  DEFAULT_EXPORT_CHOICES,
  DEFAULT_THEME,
  type ImageMeta,
  type MediaId,
  OLDEST_SITE_FORMAT,
  pageDocumentId,
  type SiteDocumentChange,
  siteDocuments,
} from "@webforge/model";
import { pngHeader } from "@webforge/model/testing";
import {
  type CreateProjectStep,
  type CreateStepTimer,
  FORMAT_VERSION,
  fileIdentity,
  ProjectFileError,
  ProjectStore,
  ReadOnlyProjectError,
  readSiteZip,
  SiteFileWriter,
} from "@webforge/storage";
import { TEMPLATES_DIR } from "@webforge/templates/node";
import { heroPhoto } from "@webforge/test-utils";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { projectChannels } from "../shared/ipc/project.js";
import { writerOutcome } from "../shared/storage-writer-protocol.js";
import { createWriterJobs } from "../worker/writer-jobs.js";
import { CLEAN_UP_WAIT_MS } from "./clean-up.js";
import { fakeIpc, trustedSender } from "./fake-ipc.test-helper.js";
import { log } from "./log.js";
import { makeNewSite, shippedTemplateReader } from "./new-site.js";
import { projectFeature } from "./project-ipc.js";
import type { ProjectSession } from "./project-session.js";
import {
  newSiteOf,
  projectDepsForTest,
  scoped,
  sessionForTest,
} from "./project-session.test-helper.js";
import type { SiteStoreAccess } from "./project-session-events.js";
import { createStorageWriter, type StorageWriter } from "./storage-writer.js";
import { inlineStorageWriter } from "./storage-writer.test-helper.js";
import { createStoreGate } from "./store-gate.js";

const tempDir = tempDirFactory("webforge-desktop-");
let dir: string;
let session: ProjectSession;

beforeEach(() => {
  dir = tempDir();
  session = sessionForTest();
  // Failures are logged by design; keep test output clean.
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(async () => {
  await session.close();
  vi.restoreAllMocks();
});

describe("ProjectSession", () => {
  it("has no site until one is created or opened", () => {
    expect(session.current()).toBeNull();
  });

  it("creates a site named after its file and makes it current", async () => {
    const result = await session.create(join(dir, "Rosa's Bakery.wforge"));

    const project = {
      sessionId: expect.stringMatching(/^[0-9a-f-]{36}$/),
      name: "Rosa's Bakery",
      fileName: "Rosa's Bakery.wforge",
      formatVersion: FORMAT_VERSION,
      syncService: null,
    };
    expect(result).toEqual({ status: "opened", project });
    expect(session.current()).toEqual(project);
  });

  it("refuses a path without its .wforge, as nobody was asked about the file it would name (#3208)", async () => {
    await session.create(join(dir, "open.wforge"));
    writeFileSync(join(dir, "bakery.com.wforge"), "theirs");

    await expect(session.create(join(dir, "bakery.com"))).rejects.toThrow("extension");

    expect(readFileSync(join(dir, "bakery.com.wforge"), "utf8")).toBe("theirs");
    expect(session.current()?.fileName).toBe("open.wforge");
  });

  it("falls back to a default name when the file name is blank", async () => {
    const result = await session.create(join(dir, " .wforge"));

    expect(result).toMatchObject({ status: "opened", project: { name: "My site" } });
  });

  it("opens an existing site", async () => {
    const path = join(dir, "site.wforge");
    await session.create(path);
    await session.close();

    expect(await session.open(path)).toMatchObject({
      status: "opened",
      project: { name: "site" },
    });
  });

  it("replaces the current site when it creates one over the same file", async () => {
    const path = join(dir, "site.wforge");
    await session.create(path);

    // Windows can't replace a file that is open; the session closes it first.
    expect(await session.create(path)).toMatchObject({ status: "opened" });
    expect(session.current()?.fileName).toBe("site.wforge");
  });

  it("names and fills a new site from New Site before it opens (2.14a)", async () => {
    const site = createSite({
      name: "Rosa's Bakery",
      language: "en",
      homeTitle: "Home",
      notFoundTitle: "Page not found",
    });

    const photo = join(TEMPLATES_DIR, "cafe", "images", "hero.jpg");
    let hash = "";

    const result = await session.create(join(dir, "bakery.wforge"), {
      build: async (writer, at) => {
        // The whole file, built by the storage writer at the site's path, before it opens (#2614).
        const prepared = await writer.prepare("hero.jpg", photo);
        if (prepared.status !== "prepared") throw new Error("The photo wasn't prepared");
        hash = prepared.hash;
        const built = await writer.build(at, "Rosa's Bakery", site, [
          { prepared, mediaId: "photo00000000000", originalName: "hero.jpg" },
        ]);
        if (built.status !== "built") throw new Error("The site wasn't built");
        return built.file;
      },
      beforeOpen: async () => "go",
    });

    expect(result).toMatchObject({
      status: "opened",
      project: { name: "Rosa's Bakery", fileName: "bakery.wforge" },
    });
    expect(await session.readSite()).toEqual({ status: "ok", site });
    const sessionId = session.current()?.sessionId ?? "";
    const media = await session.forSession(sessionId).readMedia(hash);
    expect(new Uint8Array(media?.data ?? [])).toEqual(new Uint8Array(readFileSync(photo)));
    expect(readdirSync(dir)).toEqual(["bakery.wforge"]);
  });

  it("says a New Site the writer couldn't build failed as before, logging only its code (#2614)", async () => {
    const full = Object.assign(new Error("ENOSPC: no space left on device, write"), {
      code: "ENOSPC",
    });
    const writer = inlineStorageWriter(
      createWriterJobs(undefined, (step, run) => {
        if (step === "flush the new file") throw full;
        return run();
      }),
    );
    const hurried = sessionForTest({}, { writer });
    const error = vi.spyOn(log, "error");
    try {
      const result = await hurried.create(join(dir, "bakery.wforge"), {
        build: (built, at) =>
          makeNewSite(
            built,
            at,
            { name: "Rosa's Bakery", theme: "light" },
            shippedTemplateReader(TEMPLATES_DIR),
            "US",
          ),
        beforeOpen: async () => "go",
      });

      // The start screen's message for a create that failed, as when main built the file.
      expect(result).toEqual({ status: "failed", reason: "not-made" });
      expect(error).toHaveBeenCalledWith("Webforge could not create or open a site", {
        code: "Error ENOSPC",
      });
      expect(readdirSync(dir)).toEqual([]);
      expect(hurried.current()).toBeNull();
    } finally {
      await hurried.close();
    }
  });

  /** A site as New Site would fill a new one with (#1870). */
  const site = createSite({
    name: "Rosa's Bakery",
    language: "en",
    homeTitle: "Home",
    notFoundTitle: "Page not found",
  });
  /** The files in the test's folder that a create made under a temporary name (#1870). */
  const temporary = () => readdirSync(dir).filter((name) => /\.tmp(-journal)?$/.test(name));

  /** A build's steps, `failing` run and then failed, as a full disk fails it. */
  const failAt =
    (failing: CreateProjectStep): CreateStepTimer =>
    (step, run) => {
      const result = run();
      if (step === failing) throw new Error("SQLITE_FULL");
      return result;
    };

  it("keeps the current site, and makes no file, when building a new one fails (2.14a, #1852, #1870)", async () => {
    await session.create(join(dir, "good.wforge"));
    const made = join(dir, "new.wforge");

    const result = await session.create(
      made,
      newSiteOf("New", site, { timed: failAt("save the site") }),
    );

    expect(result).toEqual({ status: "failed", reason: "not-made" });
    expect(session.current()?.fileName).toBe("good.wforge");
    // Built under a temporary name, then deleted: nothing is left at either.
    expect(existsSync(made)).toBe(false);
    expect(temporary()).toEqual([]);
  });

  it.each(["store the images", "save the site"] as const)(
    "leaves the site a new one would replace as it was, when it fails to %s (#1870)",
    async (failing) => {
      const existing = join(dir, "existing.wforge");
      await session.create(existing);
      await session.commit(changedDocuments(undefined, site));
      await session.create(join(dir, "other.wforge"));
      const before = readFileSync(existing);

      const result = await session.create(
        existing,
        newSiteOf("New", site, { timed: failAt(failing) }),
      );

      expect(result).toEqual({ status: "failed", reason: "not-made" });
      expect(session.current()?.fileName).toBe("other.wforge");
      expect(readFileSync(existing)).toEqual(before);
      expect(temporary()).toEqual([]);
    },
  );

  /** What a synced folder brings, as the new site is made at the same path. */
  const FROM_ELSEWHERE = "from another computer";
  const beforeOpen = async () => "go" as const;

  it("leaves a file something else puts at the path of a new one that fails (#3162)", async () => {
    const made = join(dir, "Bakery.wforge");
    const fails = async () => {
      writeFileSync(made, FROM_ELSEWHERE);
      throw new Error("A template's image is missing");
    };

    const result = await session.create(made, { build: fails, beforeOpen });

    expect(result).toEqual({ status: "failed", reason: "not-made" });
    expect(readFileSync(made, "utf8")).toBe(FROM_ELSEWHERE);
  });

  it.each([
    ["built", false],
    ["built", true],
    ["empty", false],
    ["empty", true],
  ])(
    "a new site, %s, that won't open, where it replaced another: %s (#3162)",
    async (how, replaces) => {
      const made = join(dir, "Bakery.wforge");
      if (replaces) writeFileSync(made, "theirs");
      const { open } = ProjectStore;
      vi.spyOn(ProjectStore, "open").mockImplementation((path, options) => {
        if (path === made) throw new Error("It won't open");
        return open.call(ProjectStore, path, options);
      });

      const result = await session.create(
        made,
        how === "built"
          ? {
              build: async (_writer, at) => {
                writeFileSync(at, "the new site");
                return fileIdentity(at);
              },
              beforeOpen,
            }
          : undefined,
      );

      // Its own file goes; one that has taken the person's place stays, and is named.
      expect(existsSync(made)).toBe(replaces);
      expect(result).toEqual({
        status: "failed",
        reason: "not-made",
        ...(replaces ? { made: { fileName: "Bakery.wforge", folder: basename(dir) } } : {}),
      });
      expect(temporary()).toEqual([]);
    },
  );

  it.each([
    ["removes a new site's file that's damaged, its opening failing as it does", false],
    ["leaves the file, and names it, when the opening that failed changed it", true],
  ])("%s (#3162)", async (_, touched) => {
    const made = join(dir, "Bakery.wforge");
    if (touched) {
      // As a sync program setting its time does, or SQLite writing to it.
      const { open } = ProjectStore;
      vi.spyOn(ProjectStore, "open").mockImplementation((path, options) => {
        if (path === made) utimesSync(made, new Date(), new Date("2020-01-01T00:00:00Z"));
        return open.call(ProjectStore, path, options);
      });
    }

    const result = await session.create(made, {
      beforeOpen,
      build: async (_writer, at) => {
        // A whole site but for its last page, which SQLite's own check finds as it opens.
        const temp = join(dir, "building");
        const store = ProjectStore.create(temp, { name: "New" });
        store.saveSite(site);
        store.close();
        const whole = readFileSync(temp);
        writeFileSync(temp, whole.fill(0xff, whole.length - 4096));
        expect(() => ProjectStore.open(temp)).toThrow(ProjectFileError);
        const file = fileIdentity(temp);
        renameSync(temp, at);
        return file;
      },
    });

    expect(result).toEqual({
      status: "failed",
      reason: "not-made",
      ...(touched ? { made: { fileName: "Bakery.wforge", folder: basename(dir) } } : {}),
    });
    expect(readdirSync(dir)).toEqual(touched ? ["Bakery.wforge"] : []);
  });

  it("removes New Site's own file when it won't open, as it hands on which it is (#3162)", async () => {
    const made = join(dir, "Bakery.wforge");
    const { open } = ProjectStore;
    vi.spyOn(ProjectStore, "open").mockImplementation((path, options) => {
      if (path === made) throw new Error("It won't open");
      return open.call(ProjectStore, path, options);
    });

    const request = { name: "Rosa's Bakery", theme: "light" } as const;
    const result = await session.create(made, {
      beforeOpen,
      build: (writer, at) =>
        makeNewSite(writer, at, request, shippedTemplateReader(TEMPLATES_DIR), "US"),
    });

    expect(result).toEqual({ status: "failed", reason: "not-made" });
    expect(readdirSync(dir)).toEqual([]);
  });

  it("leaves the file there, and names it, when the new site's was swapped for it before it opened (#3162)", async () => {
    const made = join(dir, "Bakery.wforge");
    const result = await session.create(made, {
      beforeOpen,
      build: async (_writer, at) => {
        writeFileSync(at, "the new site");
        const file = fileIdentity(at);
        writeFileSync(join(dir, "other"), FROM_ELSEWHERE);
        renameSync(join(dir, "other"), at);
        return file;
      },
    });

    expect(result).toEqual({
      status: "failed",
      reason: "not-made",
      made: { fileName: "Bakery.wforge", folder: basename(dir) },
    });
    expect(readFileSync(made, "utf8")).toBe(FROM_ELSEWHERE);
  });

  it("opens the site it would replace again, as it was, when that was the open one (#1870)", async () => {
    const open = join(dir, "open.wforge");
    await session.create(open);
    await session.commit(changedDocuments(undefined, site));
    const sessionId = session.current()?.sessionId;
    const beforeOpen = vi.fn(async () => "go" as const);
    const renamed = { ...site, settings: { ...site.settings } };
    renamed.settings.general = { ...renamed.settings.general, name: "Typed meanwhile" };

    const result = await session.create(open, {
      build: async () => {
        // What's typed while the site is closed to be replaced: refused for now, so autosave keeps
        // it and tries again (`no-site`), never as another site's, which it would drop (#2751).
        expect(await session.commit(changedDocuments(site, renamed), sessionId)).toMatchObject({
          reason: "no-site",
        });
        throw new Error("SQLITE_FULL");
      },
      beforeOpen,
    });

    expect(result).toEqual({ status: "failed", reason: "not-made" });
    // Closed so its file could be replaced, then opened again, as the same opening, unchanged.
    expect(session.current()).toMatchObject({ fileName: "open.wforge", sessionId });
    expect(await session.readSite()).toEqual({ status: "ok", site });
    expect(temporary()).toEqual([]);
    expect(beforeOpen).not.toHaveBeenCalled();
    // Autosave's next try, in the same opening, is saved.
    await session.commit(changedDocuments(site, renamed), sessionId);
    expect(await session.readSite()).toEqual({ status: "ok", site: renamed });
  });

  it("puts a new site over the one it replaces only once it's built, naming nothing else (#1870)", async () => {
    const existing = join(dir, "existing.wforge");
    await session.create(existing);
    await session.create(join(dir, "other.wforge"));
    let builtAt = "";
    // What Recent, the backups, the daily version and the features hear of the site.
    const opened = vi.fn();
    session.listen({ opened });

    const result = await session.create(
      existing,
      newSiteOf("Rosa's Bakery", site, {
        timed: (step, run) => {
          // Built where it's being made, not yet over the old file.
          if (step === "flush the new file") builtAt = temporary().join();
          return run();
        },
      }),
    );

    expect(builtAt).toMatch(/^\.existing\.wforge\.[0-9a-f-]{36}\.tmp$/);
    expect(result).toMatchObject({ status: "opened", project: { fileName: "existing.wforge" } });
    // The session, and so Recent, backups, the daily version and the editor's state, which take
    // its path, name the site's own file; no temporary file is left.
    expect(session.currentPath()).toBe(existing);
    expect(opened.mock.calls.map(([, path]) => path)).toEqual([existing]);
    expect(await session.readSite()).toEqual({ status: "ok", site });
    expect(temporary()).toEqual([]);
  });

  it("saves the open site again once the new one is made, before that takes its place (#2751)", async () => {
    await session.create(join(dir, "open.wforge"));
    const sessionId = session.current()?.sessionId ?? "";
    const made = join(dir, "new.wforge");

    const result = await session.create(
      made,
      newSiteOf("New", site, {
        beforeOpen: async () => {
          // The new file is whole, and the open site still takes what was typed meanwhile.
          expect(existsSync(made)).toBe(true);
          await session.commit(changedDocuments(undefined, site), sessionId);
          return "go";
        },
      }),
    );

    expect(result).toMatchObject({ status: "opened", project: { fileName: "new.wforge" } });
    const left = ProjectStore.open(join(dir, "open.wforge"));
    expect(left.readSite()).toEqual(site);
    left.close();
  });

  it("saves nothing again when the new site replaced the open one's own file (#2751)", async () => {
    const open = join(dir, "open.wforge");
    await session.create(open);
    // The site it would save is gone, as the person asked: nothing left to save, or to ask about.
    const beforeOpen = vi.fn(async () => "stay" as const);

    const result = await session.create(open, newSiteOf("New", site, { beforeOpen }));

    expect(result).toMatchObject({
      status: "opened",
      project: { name: site.settings.general.name },
    });
    expect(beforeOpen).not.toHaveBeenCalled();
  });

  it("keeps the open site, and the new file whole and unopened, when its last changes can't be saved (#2751)", async () => {
    await session.create(join(dir, "open.wforge"));
    const made = join(dir, "new.wforge");

    expect(
      await session.create(made, newSiteOf("New", site, { beforeOpen: async () => "stay" })),
    ).toEqual({
      status: "canceled",
      made: { fileName: "new.wforge", folder: basename(dir) },
    });

    expect(session.current()?.fileName).toBe("open.wforge");
    expect(temporary()).toEqual([]);
    // Its file stays, though none was there before it, as they asked for it: only a failure removes one.
    expect(existsSync(made)).toBe(true);
    // Let go too: on Windows an open file couldn't be moved.
    renameSync(made, join(dir, "moved.wforge"));
    expect((await session.open(join(dir, "moved.wforge"))).status).toBe("opened");
  });

  it("saves a copy of the open site as a ZIP that opens again as a new site (4.7)", async () => {
    await session.create(join(dir, "Rosa's Bakery.wforge"));
    await session.commit(
      siteDocuments(
        createSite({ name: "Rosa's", language: "en", homeTitle: "Home", notFoundTitle: "Oops" }),
      ).map((document) => ({ type: "put" as const, ...document })),
    );
    const zip = join(dir, "copy.zip");

    expect(await scoped(session).saveSiteZip(zip)).toEqual({
      status: "saved",
      fileName: "copy.zip",
    });
    const site = readSiteZip(readFileSync(zip));
    // The name its settings have, not the one its file was made with (#3147).
    expect(site.name).toBe("Rosa's");
    expect(site.sitePackage.site.settings.general.name).toBe("Rosa's");
  });

  it("saves no copy over the open site's own file, nor the files beside it (4.7)", async () => {
    const site = join(dir, "Rosa's Bakery.wforge");
    await session.create(site);

    for (const path of [
      site,
      `${site}-wal`,
      `${site}-journal`,
      join(dir, ".", "Rosa's Bakery.wforge"),
    ]) {
      expect(await scoped(session).saveSiteZip(path), path).toEqual({
        status: "failed",
        reason: "own-file",
      });
    }
    // The site is still there, and still opens.
    expect(session.current()?.fileName).toBe("Rosa's Bakery.wforge");
    expect((await session.readSite()).status).not.toBe("failed");
  });

  it("saves no copy without an open site, nor over a folder (4.7)", async () => {
    expect(await scoped(session).saveSiteZip(join(dir, "copy.zip"))).toEqual({
      status: "failed",
      reason: "no-site",
    });
    await session.create(join(dir, "site.wforge"));
    mkdirSync(join(dir, "folder.zip"));
    expect(await scoped(session).saveSiteZip(join(dir, "folder.zip"))).toEqual({
      status: "failed",
      reason: "unknown",
    });
  });

  it("reads the new site before the open one is saved for the last time (#3164)", async () => {
    await session.create(join(dir, "open.wforge"));
    const steps: string[] = [];
    const { readSite } = ProjectStore.prototype;
    vi.spyOn(ProjectStore.prototype, "readSite").mockImplementation(function (this: ProjectStore) {
      steps.push("read");
      return readSite.call(this);
    });

    await session.create(
      join(dir, "new.wforge"),
      newSiteOf("New", site, {
        beforeOpen: async () => {
          steps.push("save");
          return "go";
        },
      }),
    );

    // Reading holds main: what's typed during it is still to be saved.
    expect(steps).toEqual(["read", "save"]);
  });

  it("asks nobody about unsaved changes for a new site it can't read, and removes its file (#3164)", async () => {
    await session.create(join(dir, "open.wforge"));
    const made = join(dir, "new.wforge");
    const beforeOpen = vi.fn(async () => "stay" as const);
    const unreadable = newSiteOf("New", site, { beforeOpen });
    const build: typeof unreadable.build = async (...args) => {
      await unreadable.build(...args);
      const store = ProjectStore.open(made);
      store.commit([
        { type: "put", id: pageDocumentId(site.homePageId), kind: "page", content: {} },
      ]);
      store.close();
      return fileIdentity(made);
    };

    expect(await session.create(made, { build, beforeOpen })).toEqual({
      status: "failed",
      reason: "not-made",
    });
    expect(beforeOpen).not.toHaveBeenCalled();
    expect(readdirSync(dir)).toEqual(["open.wforge"]);

    // Swapped for another since, its own can't be told from that, so what's there stays.
    const swapped = await session.create(made, {
      beforeOpen,
      build: async (...args) => {
        const file = await build(...args);
        writeFileSync(join(dir, "other"), readFileSync(made));
        renameSync(join(dir, "other"), made);
        return file;
      },
    });
    expect(swapped).toMatchObject({ made: { fileName: "new.wforge" } });
    expect(existsSync(made)).toBe(true);
    expect(session.current()?.fileName).toBe("open.wforge");
  });

  it("keeps the current site when another one fails to open", async () => {
    await session.create(join(dir, "good.wforge"));
    const bad = join(dir, "bad.wforge");
    writeFileSync(bad, "not a database");

    expect(await session.open(bad)).toEqual({ status: "failed", reason: "not-a-project" });
    expect(await session.open(join(dir, "missing.wforge"))).toEqual({
      status: "failed",
      reason: "not-found",
    });
    expect(session.current()?.fileName).toBe("good.wforge");
  });

  it("asks for an update instead of opening a site from a newer Webforge", async () => {
    const path = join(dir, "newer.wforge");
    await session.create(path);
    await session.close();
    const store = ProjectStore.open(path);
    const close = vi.spyOn(store, "close");
    vi.spyOn(store, "info", "get").mockReturnValue({ ...store.info, newerFormat: true });
    vi.spyOn(ProjectStore, "open").mockReturnValue(store);

    expect(await session.open(path)).toEqual({ status: "failed", reason: "newer-format" });
    expect(session.current()).toBeNull();
    expect(close).toHaveBeenCalled();
  });

  it("refuses a site saved before the format's floor in words, writing nothing to it (5.53)", async () => {
    const path = join(dir, "early.wforge");
    const made = ProjectStore.create(path, { name: "Early" });
    made.saveSite(site);
    const stored = made.readDocument("site");
    made.commit([
      {
        type: "put",
        id: "site",
        kind: "site",
        content: { ...(stored?.content as object), formatVersion: OLDEST_SITE_FORMAT - 1 },
      },
    ]);
    made.close();
    const before = readFileSync(path);

    expect(await session.open(path)).toEqual({ status: "failed", reason: "older-format" });
    expect(session.current()).toBeNull();
    expect(readFileSync(path).equals(before)).toBe(true);
  });

  it("reports other errors as unknown without logging the path", async () => {
    const folder = join(dir, "a-folder.wforge");
    mkdirSync(folder);

    expect(await session.create(folder)).toEqual({ status: "failed", reason: "not-made" });
    for (const [message] of vi.mocked(console.error).mock.calls) {
      expect(String(message)).not.toContain(dir);
    }
  });
});

describe("ProjectSession sessions (R6, #239)", () => {
  const site = createSite({
    name: "Rosa's Bakery",
    language: "en",
    homeTitle: "Home",
    notFoundTitle: "Page not found",
  });
  const idOf = (result: Awaited<ReturnType<ProjectSession["open"]>>) =>
    result.status === "opened" ? result.project.sessionId : "";

  it("gives each opening its own session, and calls one stale once another site opens", async () => {
    expect(
      session.staleReason(idOf(await session.create(join(dir, "none.wforge")))),
    ).toBeUndefined();
    await session.close();
    expect(session.staleReason("anything")).toBe("no-site");

    const first = idOf(await session.create(join(dir, "a.wforge")));
    expect(session.current()?.sessionId).toBe(first);
    const second = idOf(await session.create(join(dir, "b.wforge")));

    expect(second).not.toBe(first);
    expect(session.staleReason(first)).toBe("stale-session");
    expect(session.staleReason(second)).toBeUndefined();
    // Opening the first site again is another opening too.
    expect(idOf(await session.open(join(dir, "a.wforge")))).not.toBe(first);
  });

  it("refuses a late save from a renderer loaded for the site a hand-off replaced", async () => {
    const fake = fakeIpc();
    projectFeature(
      projectDepsForTest({
        session: session,
        dialogs: {
          chooseNewProjectPath: async () => undefined,
          chooseProjectToOpen: async () => undefined,
          chooseSiteZipToSave: async () => undefined,
          chooseKeptCopyToSave: async () => undefined,
          chooseSiteZipToOpen: async () => undefined,
        },
      }),
    ).register?.(fake.ipc, trustedSender);
    const commit = (sessionId: string, changes: SiteDocumentChange[]) =>
      fake.invoke(projectChannels.commit, sessionId, changes);
    const a = join(dir, "a.wforge");
    const fromA = idOf(await session.create(a));
    expect(await commit(fromA, changedDocuments(undefined, site))).toEqual({ status: "saved" });

    // Site B replaces A in the window, and A's last edit arrives only then.
    const b = join(dir, "b.wforge");
    await session.create(b);
    const page = site.pages[site.homePageId];
    if (page === undefined) throw new Error("no home page");
    const late: SiteDocumentChange[] = [
      { type: "put", id: pageDocumentId(page.id), kind: "page", content: page },
    ];

    expect(await commit(fromA, late)).toEqual({ status: "failed", reason: "stale-session" });
    expect(await session.readSite()).toEqual({ status: "empty" });
    await session.close();
    await session.open(a);
    expect(await session.readSite()).toEqual({ status: "ok", site });
  });

  it("keeps the open site, as the same opening, when a site can't be created over its file", async () => {
    const path = join(dir, "site.wforge");
    const opened = idOf(await session.create(path));
    expect(await session.commit(changedDocuments(undefined, site))).toEqual({ status: "saved" });
    vi.spyOn(ProjectStore, "create").mockImplementationOnce(() => {
      throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
    });

    expect(await session.create(path)).toEqual({ status: "failed", reason: "not-made" });

    expect(session.current()).toMatchObject({ fileName: "site.wforge", sessionId: opened });
    expect(session.staleReason(opened)).toBeUndefined();
    expect(await session.readSite()).toEqual({ status: "ok", site });
  });
});

describe("ProjectSession site documents", () => {
  const site = createSite({
    name: "Rosa's Bakery",
    language: "en",
    homeTitle: "Home",
    notFoundTitle: "Page not found",
  });

  it("reports no site and an empty new site", async () => {
    expect(await session.readSite()).toEqual({ status: "none" });
    expect(await session.commit([])).toEqual({ status: "failed", reason: "no-site" });

    await session.create(join(dir, "new.wforge"));
    expect(await session.readSite()).toEqual({ status: "empty" });
  });

  it("saves the first pages of a new site and reads them back after reopening", async () => {
    const path = join(dir, "site.wforge");
    await session.create(path);

    expect(await session.commit(changedDocuments(undefined, site))).toEqual({ status: "saved" });
    await session.close();
    await session.open(path);

    expect(await session.readSite()).toEqual({ status: "ok", site });
  });

  it("refuses changes that would break the site and keeps the file as it was", async () => {
    const path = join(dir, "site.wforge");
    await session.create(path);
    await session.commit(changedDocuments(undefined, site));

    const deleteHome = [{ type: "delete" as const, id: pageDocumentId(site.homePageId) }];
    expect(await session.commit(deleteHome)).toEqual({ status: "failed", reason: "invalid" });
    const badTheme = [{ type: "put" as const, id: "theme", kind: "theme" as const, content: {} }];
    expect(await session.commit(badTheme)).toEqual({ status: "failed", reason: "invalid" });

    await session.close();
    await session.open(path);
    expect(await session.readSite()).toEqual({ status: "ok", site });
  });

  it("says a write-protected file is read-only, and leaves it as it was (#2468)", async () => {
    const path = join(dir, "site.wforge");
    await session.create(path);
    await session.commit(changedDocuments(undefined, site));
    await session.close();
    const before = readFileSync(path);
    chmodSync(path, 0o444);
    try {
      expect(await session.open(path)).toMatchObject({ status: "opened" });
      expect(await session.readSite()).toEqual({ status: "ok", site });
      const next = { ...site, theme: { ...DEFAULT_THEME, preset: "cupcake" } };

      expect(await session.commit(changedDocuments(site, next))).toEqual({
        status: "failed",
        reason: "read-only",
      });
      await session.close();
      expect(readFileSync(path).equals(before)).toBe(true);
    } finally {
      // Or Windows can't delete the test's folder.
      chmodSync(path, 0o644);
    }
  });

  it("builds on the stored site when changes arrive before the editor read it", async () => {
    const path = join(dir, "site.wforge");
    await session.create(path);
    await session.commit(changedDocuments(undefined, site));
    await session.close();
    await session.open(path);

    const next = { ...site, theme: { ...DEFAULT_THEME, preset: "cupcake" } };
    expect(await session.commit(changedDocuments(site, next))).toEqual({ status: "saved" });
    expect(await session.readSite()).toEqual({ status: "ok", site: next });
  });

  it("reports a site whose documents broke since it opened without throwing", async () => {
    const path = join(dir, "site.wforge");
    await session.create(path, newSiteOf("Rosa's Bakery", site));
    expect((await session.readSite()).status).toBe("ok");
    const store = ProjectStore.open(path);
    store.commit([{ type: "put", id: "site", kind: "site", content: { formatVersion: 99 } }]);
    store.close();

    expect(await session.readSite()).toEqual({ status: "failed", reason: "newer-format" });
  });

  it("closes a site it couldn't read without a clean-up, and never one opened since (#3162)", async () => {
    const inline = inlineStorageWriter();
    const asked: string[] = [];
    const unread = sessionForTest(
      {},
      {
        writer: {
          ...inline,
          ask: (type, request) => {
            asked.push(type);
            return inline.ask(type, request);
          },
        },
      },
    );
    await unread.create(join(dir, "first.wforge"));
    const first = unread.current()?.sessionId ?? "";
    await unread.create(join(dir, "second.wforge"));
    asked.length = 0;

    await unread.closeUnread(first);
    expect(unread.current()?.fileName).toBe("second.wforge");
    await unread.closeUnread(unread.current()?.sessionId ?? "");
    expect(unread.current()).toBeNull();
    expect(asked).toEqual([]);
  });

  it("doesn't open a whole file whose home page isn't one, and leaves it as it was (#3164)", async () => {
    const path = join(dir, "site.wforge");
    const store = ProjectStore.create(path, { name: "Rosa's Bakery" });
    store.saveSite(site);
    store.commit([{ type: "put", id: pageDocumentId(site.homePageId), kind: "page", content: {} }]);
    store.close();

    const before = readFileSync(path);
    const opened = vi.fn();
    session.listen({ opened });

    expect(await session.open(path)).toEqual({ status: "failed", reason: "unreadable" });
    // Nobody hears of it, so nothing backs it up, and it's let go: on Windows an open file couldn't
    // be moved.
    expect(opened).not.toHaveBeenCalled();
    expect(session.current()).toBeNull();
    renameSync(path, join(dir, "moved.wforge"));
    expect(readFileSync(join(dir, "moved.wforge")).equals(before)).toBe(true);
  });

  it("reads the file once for an opening and the window's first read, then as it is (#3164)", async () => {
    const path = join(dir, "site.wforge");
    await session.create(path, newSiteOf("Rosa's Bakery", site));
    await session.close();
    const read = vi.spyOn(ProjectStore.prototype, "readSite");

    await session.open(path);
    expect(await session.readSite()).toEqual({ status: "ok", site });
    expect(read).toHaveBeenCalledTimes(1);
    expect(await session.readSite()).toEqual({ status: "ok", site });
    expect(read).toHaveBeenCalledTimes(2);

    // Saved before the window's first read: that gives what was saved.
    await session.open(path);
    const renamed = structuredClone(site);
    renamed.settings.general.name = "Renamed";
    expect(await session.commit(changedDocuments(site, renamed))).toEqual({ status: "saved" });
    expect(await session.readSite()).toEqual({ status: "ok", site: renamed });
  });

  it("says an error nobody expected is unknown, and lets the file go (#3164)", async () => {
    const path = join(dir, "site.wforge");
    await session.create(path, newSiteOf("Rosa's Bakery", site));
    await session.create(join(dir, "other.wforge"), newSiteOf("Other", site));
    const sessionId = session.current()?.sessionId;
    vi.spyOn(ProjectStore.prototype, "readSite").mockImplementationOnce(() => {
      throw new Error("The drive has gone");
    });

    expect(await session.open(path)).toEqual({ status: "failed", reason: "unknown" });
    expect(session.current()?.sessionId).toBe(sessionId);
    renameSync(path, join(dir, "moved.wforge"));
    expect(await session.commit(changedDocuments(undefined, site))).toEqual({ status: "saved" });
  });

  it("tells a damaged file from documents that make no site, whose file is whole (#3162)", async () => {
    const path = join(dir, "site.wforge");
    await session.create(path);
    await session.commit(changedDocuments(undefined, site));
    const read = vi.spyOn(ProjectStore.prototype, "readSite");
    onTestFinished(() => read.mockRestore());
    for (const [code, reason] of [
      ["corrupt", "damaged"],
      ["unexpected-schema", "invalid"],
    ] as const) {
      read.mockImplementationOnce(() => {
        throw new ProjectFileError(code, "no");
      });
      expect(await session.readSite()).toEqual({ status: "failed", reason });
    }
  });
});

describe("ProjectSession export choices (3.3)", () => {
  it("gives the defaults without a site, and remembers them with the open site", async () => {
    expect(await scoped(session).exportChoices()).toEqual(DEFAULT_EXPORT_CHOICES);
    // Without a site there is nothing to remember them in, and nothing fails.
    await scoped(session).setExportChoices({ ...DEFAULT_EXPORT_CHOICES, format: "zip" });

    const path = join(dir, "Bakery.wforge");
    await session.create(path);
    expect(await scoped(session).exportChoices()).toEqual(DEFAULT_EXPORT_CHOICES);
    const zip = { ...DEFAULT_EXPORT_CHOICES, format: "zip", minify: true } as const;
    await scoped(session).setExportChoices(zip);

    await session.close();
    await session.open(path);
    expect(await scoped(session).exportChoices()).toEqual(zip);
  });

  it("keeps the earlier choices of a site it can't write to, without failing", async () => {
    await session.create(join(dir, "Bakery.wforge"));
    const write = vi.spyOn(ProjectStore.prototype, "writeMeta");
    write.mockImplementationOnce(() => {
      throw new ReadOnlyProjectError();
    });

    await expect(scoped(session).setExportChoices(DEFAULT_EXPORT_CHOICES)).resolves.toBeUndefined();
    write.mockRestore();
  });
});

describe("ProjectSession editor mode", () => {
  it("says a write-protected site is read-only, which trying again can't mend (#3162)", async () => {
    await session.create(join(dir, "Bakery.wforge"));
    vi.spyOn(ProjectStore.prototype, "writeMeta").mockImplementation(() => {
      throw Object.assign(new Error("readonly"), { code: "SQLITE_READONLY" });
    });
    for (const change of [
      { editorMode: "content" as const },
      { siteCheckIgnored: ["altText:a"] },
    ]) {
      expect(await session.setUiState(change)).toEqual({ status: "failed", reason: "read-only" });
    }
  });

  it("has none without a site, and remembers it with the open site", async () => {
    expect(await session.uiState()).toBeNull();
    expect(await session.setUiState({ editorMode: "content" })).toEqual({
      status: "failed",
      reason: "no-site",
    });

    const path = join(dir, "Bakery.wforge");
    await session.create(path);
    expect(await session.uiState()).toEqual({
      editorMode: "design",
      siteCheckIgnored: [],
      onNetlify: false,
    });
    expect(await session.setUiState({ editorMode: "content" })).toEqual({
      status: "saved",
    });
    // Each part on its own: Site Check's ignored items leave the mode as it is (3.6).
    expect(await session.setUiState({ siteCheckIgnored: ["altText:a"] })).toEqual({
      status: "saved",
    });

    await session.close();
    await session.open(path);
    expect(await session.uiState()).toEqual({
      editorMode: "content",
      siteCheckIgnored: ["altText:a"],
      onNetlify: false,
    });
  });

  it("says whether the site has a Netlify destination, for Netlify Forms (4.2)", async () => {
    const path = join(dir, "Bakery.wforge");
    await session.create(path);
    await session.close();
    const store = ProjectStore.open(path);
    store.writeMeta("publishDestinations", [
      { id: "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10", name: "Live", kind: "netlify" },
    ]);
    store.close();

    await session.open(path);
    expect(await session.uiState()).toMatchObject({ onNetlify: true });
  });

  it("says when the site last went live, for Site Check (F-CM-8), whatever became of its versions", async () => {
    const path = join(dir, "Bakery.wforge");
    await session.create(path);
    await session.close();
    const store = ProjectStore.open(path);
    // The version that publish saved has been deleted since: the time is kept apart.
    const version = store.saveVersion("", "on-publish", {
      publishedTo: {
        destinationId: "host",
        publishedAt: "2027-01-03T09:00:00.000Z",
        check: "live",
      },
    });
    store.writeMeta("lastPublishedAt", "2027-01-03T09:00:00.000Z");
    store.deleteVersion(version.id);
    store.close();

    await session.open(path);
    expect(await session.uiState()).toEqual({
      editorMode: "design",
      siteCheckIgnored: [],
      lastPublishedAt: "2027-01-03T09:00:00.000Z",
      onNetlify: false,
    });
    // Read only: a change can't set it.
    expect(
      await session.setUiState({ lastPublishedAt: "2020-01-01T00:00:00.000Z" } as never),
    ).toEqual({ status: "saved" });
    expect((await session.uiState())?.lastPublishedAt).toBe("2027-01-03T09:00:00.000Z");
  });

  it("reports a read-only site or a write error instead of throwing", async () => {
    await session.create(join(dir, "Bakery.wforge"));
    const write = vi.spyOn(ProjectStore.prototype, "writeMeta");

    write.mockImplementationOnce(() => {
      throw new ReadOnlyProjectError();
    });
    expect(await session.setUiState({ editorMode: "content" })).toEqual({
      status: "failed",
      reason: "read-only",
    });

    write.mockImplementationOnce(() => {
      throw Object.assign(new Error("disk full"), { code: "SQLITE_FULL" });
    });
    expect(await session.setUiState({ editorMode: "content" })).toEqual({
      status: "failed",
      reason: "unknown",
    });
    expect(console.error).toHaveBeenCalledWith(
      "Webforge could not remember the editor state (code=Error SQLITE_FULL)",
    );
  });
});

describe("ProjectSession events", () => {
  it("tells listeners when a site opens, is saved and closes", async () => {
    const events = { opened: vi.fn(), committed: vi.fn(), closed: vi.fn() };
    const observed = sessionForTest(events);
    const path = join(dir, "events.wforge");
    const site = createSite({ name: "E", language: "en", homeTitle: "Home", notFoundTitle: "404" });

    await observed.create(path);
    // The store comes through the gate (R13b), not as it is.
    expect(events.opened).toHaveBeenCalledWith(expect.any(Function), path);
    await observed.commit(changedDocuments(undefined, site));
    expect(events.committed).toHaveBeenCalledTimes(1);
    await observed.commit([{ type: "delete", id: pageDocumentId(site.homePageId) }]);
    expect(events.committed).toHaveBeenCalledTimes(1);
    await observed.close();
    await observed.close();
    expect(events.closed).toHaveBeenCalledTimes(1);
  });
});

describe("ProjectSession site (A13)", () => {
  it("lets work for an opening reach the store only while that opening is open", async () => {
    const created = await session.create(join(dir, "Site store.wforge"));
    const sessionId = created.status === "opened" ? created.project.sessionId : "";
    const site = session.site(sessionId);
    const name = (kind: "shared" | "exclusive") =>
      site.withStore(
        kind,
        (store) => store.info.name,
        (reason) => reason,
      );

    expect(site.staleReason()).toBeUndefined();
    expect(site.openPath()).toBe(join(dir, "Site store.wforge"));
    expect(await name("shared")).toBe("Site store");
    expect(await name("exclusive")).toBe("Site store");

    await session.create(join(dir, "Other.wforge"));
    expect(site.staleReason()).toBe("stale-session");
    expect(await name("shared")).toBe("stale-session");
    expect(await session.site().withStore("shared", (store) => store.info.name, String)).toBe(
      "Other",
    );

    await session.close();
    expect(site.staleReason()).toBe("no-site");
    expect(session.site().staleReason()).toBe("no-site");
    expect(
      await site.writerTurn(
        async (path) => path,
        (reason) => reason,
      ),
    ).toBe("no-site");
  });

  it("stores an import only in the writer's turn, which a close that can't wait stops", async () => {
    const stop = vi.fn(async () => undefined);
    const store = vi.fn();
    const writer: StorageWriter = {
      warm: () => undefined,
      // A store that never finishes, as a writer thread that stops answering; anything else fails.
      ask: (type) => {
        if (type !== "store") return Promise.resolve(writerOutcome(type, undefined));
        store();
        return new Promise<never>(() => undefined);
      },
      discard: vi.fn(),
      stop,
    };
    const gated = sessionForTest({}, { writer });
    const created = await gated.create(join(dir, "Turn closed.wforge"));
    const sessionId = created.status === "opened" ? created.project.sessionId : "";
    const site = gated.site(sessionId);
    expect(Object.keys(site.writer).sort()).toEqual(["ask", "discard"]);
    const prepared = await createWriterJobs().prepare(1, "photo.jpg", { data: heroPhoto() });
    if (prepared.status !== "prepared") throw new Error("The photo wasn't prepared");
    vi.useFakeTimers();

    void site.writerTurn(
      (sitePath, writing) =>
        writing.ask("store", {
          prepared: prepared.token,
          sitePath,
          mediaId: "photo",
          originalName: "photo.jpg",
        }),
      () => ({ status: "failed" }),
    );
    await vi.advanceTimersByTimeAsync(0);
    const closing = gated.close();
    await vi.advanceTimersByTimeAsync(5_000);
    await closing;

    expect(store).toHaveBeenCalledOnce();
    expect(stop).toHaveBeenCalledOnce();
    expect(gated.current()).toBeNull();
    vi.useRealTimers();
  });

  it("gives the writer's turn the open site's file, for its opening only", async () => {
    const created = await session.create(join(dir, "Turn.wforge"));
    const sessionId = created.status === "opened" ? created.project.sessionId : "";

    expect(await session.site(sessionId).writerTurn(async (path) => path, String)).toBe(
      join(dir, "Turn.wforge"),
    );
    expect(await session.site("another").writerTurn(async (path) => path, String)).toBe(
      "stale-session",
    );
  });
});

describe("ProjectSession listeners (A12)", () => {
  it("tells every listener, in order, that a site replaced by another closed", async () => {
    const told: string[] = [];
    const listening = sessionForTest({ closed: () => told.push("first closed") });
    listening.listen({
      opened: (_access, path) => told.push(`second opened ${basename(path)}`),
      closed: () => told.push("second closed"),
    });

    await listening.create(join(dir, "One.wforge"));
    // A hand-off opens the other site in place of this one.
    await listening.create(join(dir, "Two.wforge"));
    await listening.close();

    expect(told).toEqual([
      "second opened One.wforge",
      "first closed",
      "second closed",
      "second opened Two.wforge",
      "first closed",
      "second closed",
    ]);
  });

  it("still tells the others, and still closes, when a listener throws", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const closed = vi.fn();
    const listening = sessionForTest({
      closed: () => {
        throw Object.assign(new Error("EIO: C:SitesBakery"), { code: "EIO" });
      },
    });
    listening.listen({ closed });
    await listening.create(join(dir, "Thrown.wforge"));

    await listening.close();

    expect(closed).toHaveBeenCalledOnce();
    expect(listening.current()).toBeNull();
    expect(error).toHaveBeenCalledWith(
      "Webforge could not act on the site being closed (code=Error EIO)",
    );
  });
});

describe("ProjectSession storeCopiedMedia (1.25)", () => {
  const bytes = heroPhoto();
  const photo: ImageMeta = {
    id: "photo" as MediaId,
    hash: createHash("sha256").update(bytes).digest("hex"),
    name: "shop",
    fileName: "shop.jpg",
    kind: "image",
    mimeType: "image/jpeg",
    width: 10,
    height: 10,
    alt: "",
  };

  it("stores a pasted item the site lacks, reading its bytes only then", async () => {
    await session.create(join(dir, "Pasted.wforge"));
    const read = vi.fn(() => bytes);

    expect(await scoped(session).storeCopiedMedia(photo, read)).toEqual({
      status: "stored",
      hash: photo.hash,
    });
    expect([...((await scoped(session).readMedia(photo.hash))?.data ?? [])]).toEqual([...bytes]);
    // Already there: its bytes aren't read again.
    expect(await scoped(session).storeCopiedMedia(photo, read)).toEqual({
      status: "stored",
      hash: photo.hash,
    });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("keeps the site's own item under that id, adding only missing bytes", async () => {
    await session.create(join(dir, "Own.wforge"));
    await scoped(session).importFile(photo.id, "a.png", { data: pngHeader(4, 3) });

    await scoped(session).storeCopiedMedia(photo, () => bytes);

    expect([...((await scoped(session).readMedia(photo.hash))?.data ?? [])]).toEqual([...bytes]);
    const store = ProjectStore.open(join(dir, "Own.wforge"), { readOnly: true });
    try {
      expect(store.readAsset(photo.id)?.mime).toBe("image/png");
    } finally {
      store.close();
    }
  });

  it("stores pasted and downloaded files through the storage writer, never this thread's connection (#664)", async () => {
    await session.create(join(dir, "Through the writer.wforge"));
    const putBlob = vi.spyOn(ProjectStore.prototype, "putBlob");
    const putAsset = vi.spyOn(ProjectStore.prototype, "putAsset");
    const written = vi.spyOn(SiteFileWriter.prototype, "putBlobs");
    const code = new TextEncoder().encode("window.x = 1;");

    expect(await scoped(session).storeCopiedMedia(photo, () => bytes)).toEqual({
      status: "stored",
      hash: photo.hash,
    });
    expect(await scoped(session).storeBlobs([{ data: code, mime: "text/javascript" }])).toEqual({
      status: "stored",
      hashes: [createHash("sha256").update(code).digest("hex")],
    });
    expect(await scoped(session).storeBlobs([])).toEqual({ status: "stored", hashes: [] });
    // A Download's files carry their address and file name too, which the writer never gets
    // (#1989): its schema is strict, and once refused them all.
    const downloaded = [
      { url: "https://cdn.example/x.js", file: "x.js", mime: "text/javascript", data: code },
    ];
    expect(await scoped(session).storeBlobs(downloaded)).toEqual({
      status: "stored",
      hashes: [createHash("sha256").update(code).digest("hex")],
    });

    expect(written).toHaveBeenCalledTimes(3);
    expect(putBlob).not.toHaveBeenCalled();
    expect(putAsset).not.toHaveBeenCalled();
    expect((await scoped(session).readMedia(photo.hash))?.mime).toBe("image/jpeg");
  });

  it("fails a put the writer answers without a hash for each file, as nothing stored (#1989)", async () => {
    const inline = inlineStorageWriter();
    const short: StorageWriter = {
      ...inline,
      ask: async (type, request) =>
        type === "put-blobs"
          ? writerOutcome(type, { status: "put", hashes: [] })
          : inline.ask(type, request),
    };
    const shorted = sessionForTest({}, { writer: short });
    await shorted.create(join(dir, "Short answer.wforge"));
    const code = new TextEncoder().encode("window.x = 1;");

    expect(await scoped(shorted).storeBlobs([{ data: code, mime: "text/javascript" }])).toEqual({
      status: "failed",
      reason: "unknown",
    });
    await shorted.close();
  });

  it("keeps no hash of a put answered with more hashes than files for Undo (#1989)", async () => {
    const inline = inlineStorageWriter();
    const kept: string[][] = [];
    const extra = "e".repeat(64);
    const answering: StorageWriter = {
      ...inline,
      ask: async (type, request) => {
        if (type === "clean-up" && "keep" in request) kept.push([...(request.keep ?? [])]);
        return type === "put-blobs"
          ? writerOutcome(type, { status: "put", hashes: ["d".repeat(64), extra] })
          : inline.ask(type, request);
      },
    };
    const answered = sessionForTest({}, { writer: answering });
    await answered.create(join(dir, "Extra hash.wforge"));
    const code = new TextEncoder().encode("window.x = 1;");

    expect(await scoped(answered).storeBlobs([{ data: code, mime: "text/javascript" }])).toEqual({
      status: "failed",
      reason: "unknown",
    });
    await answered.cleanUp(answered.current()?.sessionId ?? "");
    expect(kept).toHaveLength(1);
    expect(kept[0]).not.toContain(extra);
    await answered.close();
  });

  it("lets the site's writer only prepare outside the writer's turn, at run time too (R13b, #1989)", async () => {
    const inline = inlineStorageWriter();
    const asked: string[] = [];
    const watched: StorageWriter = {
      ...inline,
      ask: (type, request) => {
        asked.push(type);
        return inline.ask(type, request);
      },
    };
    const gated = sessionForTest({}, { writer: watched });
    await gated.create(join(dir, "Gated.wforge"));
    // A caller past the type: the store goes nowhere, and fails.
    const writer = gated.site().writer as unknown as Pick<StorageWriter, "ask">;
    const store = { prepared: 1, sitePath: "x.wforge", mediaId: "photo", originalName: "a.jpg" };

    expect(await writer.ask("store", store)).toEqual({ status: "failed" });
    expect(asked).not.toContain("store");
    await gated.close();
  });

  it("refuses kept bytes that aren't the pasted item's, storing nothing, so a paste after can store it (#664)", async () => {
    const path = join(dir, "Changed bytes.wforge");
    await session.create(path);
    const wrong = new Uint8Array([1, 2, 3]);

    expect(await scoped(session).storeCopiedMedia(photo, () => wrong)).toEqual({
      status: "failed",
      reason: "unknown",
    });
    const refused = ProjectStore.open(path, { readOnly: true });
    try {
      // No asset naming the wrong bytes, which the next paste would take as the item's.
      expect(refused.readAsset(photo.id)).toBeUndefined();
      expect(refused.hasBlob(createHash("sha256").update(wrong).digest("hex"))).toBe(false);
    } finally {
      refused.close();
    }
    expect(await scoped(session).storeCopiedMedia(photo, () => bytes)).toEqual({
      status: "stored",
      hash: photo.hash,
    });
    expect((await scoped(session).readMedia(photo.hash))?.mime).toBe("image/jpeg");
  });

  it("reports missing bytes, no site and a read-only site", async () => {
    expect(await scoped(session).storeCopiedMedia(photo, () => bytes)).toEqual({
      status: "failed",
      reason: "no-site",
    });
    await session.create(join(dir, "Missing.wforge"));
    expect(await scoped(session).storeCopiedMedia(photo, () => undefined)).toEqual({
      status: "missing",
    });
    // The same bytes under another item: those do.
    await scoped(session).importFile("other", "b.jpg", { data: bytes });
    expect(await scoped(session).storeCopiedMedia(photo, () => undefined)).toEqual({
      status: "stored",
      hash: photo.hash,
    });

    await session.close();
    const path = join(dir, "Missing.wforge");
    await session.open(path);
    // As a site from a newer Webforge will be, once the editor can show one.
    vi.spyOn(ProjectStore.prototype, "info", "get").mockReturnValue({
      projectId: "6f1c1b6e-8a3e-4c1e-9d55-2f5c1e0a7b10",
      name: "Missing",
      formatVersion: FORMAT_VERSION,
      createdAt: "2026-11-01T10:00:00.000Z",
      readOnly: true,
      newerFormat: true,
      olderSiteFormat: false,
    });
    const fresh = { ...photo, id: "fresh" as MediaId };
    expect(await scoped(session).storeCopiedMedia(fresh, () => bytes)).toEqual({
      status: "failed",
      reason: "read-only",
    });
  });
});

describe("ProjectSession and the store gate (R13b)", () => {
  const site = createSite({
    name: "Rosa's Bakery",
    language: "en",
    homeTitle: "Home",
    notFoundTitle: "Page not found",
  });
  const renamed = (title: string) => {
    const home = site.pages[site.homePageId];
    if (home === undefined) throw new Error("no home page");
    return [
      {
        type: "put" as const,
        id: pageDocumentId(home.id),
        kind: "page" as const,
        content: { ...home, title },
      },
    ];
  };

  it("reads the open site's own file again only after the saves before it (#3164)", async () => {
    const gate = createStoreGate();
    const own = sessionForTest({}, { gate });
    const path = join(dir, "site.wforge");
    await own.create(path, newSiteOf("Rosa's Bakery", site));
    // By another path, the same file: a link to its folder.
    const link = join(tempDir(), "link");
    symlinkSync(dir, link, "junction");
    for (const [at, title] of [
      [path, "Saved meanwhile"],
      [join(link, "site.wforge"), "Saved meanwhile too"],
    ] as const) {
      let release: () => void = () => undefined;
      const held = gate.run(
        "exclusive",
        () =>
          new Promise<void>((resolve) => {
            release = resolve;
          }),
      );
      await vi.waitFor(() => expect(gate.held()).toBe(true));
      const saving = own.commit(renamed(title));
      const opening = own.open(at);
      release();
      await held;
      expect(await saving).toEqual({ status: "saved" });
      expect((await opening).status).toBe("opened");

      const read = await own.readSite();
      expect(read.status === "ok" && read.site.pages[site.homePageId]?.title).toBe(title);
    }

    // And when it can't be read then, the open site stays open.
    const sessionId = own.current()?.sessionId;
    vi.spyOn(ProjectStore.prototype, "readSite").mockImplementationOnce(() => {
      throw new ProjectFileError("corrupt", "no");
    });
    expect(await own.open(path)).toEqual({ status: "failed", reason: "corrupt" });
    expect(own.current()?.sessionId).toBe(sessionId);
    expect(await own.commit(renamed("Still saved"))).toEqual({ status: "saved" });
    await own.close();
  });

  it("reaches the file only while it holds the gate, whatever it does", async () => {
    const gate = createStoreGate();
    const outside: string[] = [];
    // The store as the session sees it: every call made without the gate is noted. Its facts
    // (`info`) are read when it opens, and kept in memory. Until it's the open site's, nobody else
    // knows it, and it's read without the gate (#3164).
    let known: { told: boolean } = { told: false };
    const watched = (store: ProjectStore) => {
      const mine = { told: false };
      known = mine;
      return new Proxy(store, {
        get(target, key) {
          const value = Reflect.get(target, key, target);
          if (typeof value !== "function") return value;
          return (...args: unknown[]) => {
            if (mine.told && !gate.held()) outside.push(String(key));
            return Reflect.apply(value, target, args);
          };
        },
      });
    };
    const opened: SiteStoreAccess[] = [];
    const gated = sessionForTest(
      {
        opened: (access) => {
          known.told = true;
          opened.push(access);
        },
      },
      {
        gate,
        openStore: (path) => watched(ProjectStore.open(path)),
        createStore: (path, name) => watched(ProjectStore.create(path, { name })),
      },
    );
    const path = join(dir, "Gated.wforge");
    const bytes = heroPhoto();

    const created = await gated.create(path);
    const sessionId = created.status === "opened" ? created.project.sessionId : "";
    await gated.readSite();
    await gated.commit(changedDocuments(undefined, site), sessionId);
    await gated.readSite();
    const stored = await scoped(gated).importFile("photo", "a.jpg", { data: bytes });
    const hash = stored.status === "stored" ? stored.hash : "";
    await scoped(gated).readMedia(hash);
    await gated.forSession(sessionId).readMedia(hash);
    await gated.forSession(sessionId).importFile("again", "a.jpg", { data: bytes });
    await scoped(gated).storeCopiedMedia(
      {
        id: "pasted" as MediaId,
        hash,
        name: "pasted",
        fileName: "pasted.jpg",
        kind: "image",
        mimeType: "image/jpeg",
        width: 1,
        height: 1,
        alt: "",
      },
      () => bytes,
    );
    await gated.uiState();
    await gated.setUiState({ editorMode: "content" }, sessionId);
    await opened[0]?.((store) => store.isEmpty());
    await gated.close();
    await gated.open(path);
    await gated.commit(renamed("Welcome"));
    await gated.close();

    expect(outside).toEqual([]);
  });

  it("lands saves asked for while a writer has the file after it, in the order asked", async () => {
    const gate = createStoreGate();
    const gated = sessionForTest({}, { gate });
    await gated.create(join(dir, "Ordered.wforge"));
    await gated.commit(changedDocuments(undefined, site));
    const commit = vi.spyOn(ProjectStore.prototype, "commit");
    let finishWriting: () => void = () => undefined;
    const writing = gate.run(
      "exclusive",
      () =>
        new Promise<void>((resolve) => {
          finishWriting = resolve;
        }),
    );

    const first = gated.commit(renamed("First"));
    const second = gated.commit(renamed("Second"));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(commit).not.toHaveBeenCalled();

    finishWriting();
    await writing;
    expect(await first).toEqual({ status: "saved" });
    expect(await second).toEqual({ status: "saved" });
    expect(commit.mock.calls.map(([changes]) => changes)).toEqual([
      renamed("First"),
      renamed("Second"),
    ]);
    const read = await gated.readSite();
    expect(read.status === "ok" && read.site.pages[site.homePageId]?.title).toBe("Second");
    await gated.close();
  });

  it("checks a save's session once the gate lets it in, after a hand-off that waited ahead of it", async () => {
    const gate = createStoreGate();
    const gated = sessionForTest({}, { gate });
    const first = await gated.create(join(dir, "First.wforge"));
    const firstId = first.status === "opened" ? first.project.sessionId : "";
    await gated.commit(changedDocuments(undefined, site));
    let finishWriting: () => void = () => undefined;
    const writing = gate.run(
      "exclusive",
      () =>
        new Promise<void>((resolve) => {
          finishWriting = resolve;
        }),
    );

    // The hand-off asks for the file first, the late save after it.
    const handOff = gated.open(join(dir, "First.wforge"));
    const late = gated.commit(renamed("Late"), firstId);
    await new Promise((resolve) => setTimeout(resolve, 10));
    finishWriting();
    await writing;
    await handOff;

    expect(await late).toEqual({ status: "failed", reason: "stale-session" });
    await gated.close();
  });

  it("closes the site even when work on it doesn't finish", async () => {
    vi.useFakeTimers();
    const gate = createStoreGate();
    const gated = sessionForTest({}, { gate });
    await gated.create(join(dir, "Stuck.wforge"));
    void gate.run("exclusive", () => new Promise<void>(() => undefined));

    const closing = gated.close();
    await vi.advanceTimersByTimeAsync(5_000);
    await closing;

    expect(gated.current()).toBeNull();
    vi.useRealTimers();
  });

  it("saves while an import's file is still being read: reading holds nothing (#408 review)", async () => {
    // A writer that reads as slowly as a network share: as long as the test says.
    const reading = Promise.withResolvers<void>();
    const read = Promise.withResolvers<void>();
    const inline = inlineStorageWriter();
    const slow: StorageWriter = {
      ...inline,
      ask: async (type, request) => {
        if (type === "prepare") {
          reading.resolve();
          await read.promise;
        }
        return inline.ask(type, request);
      },
    };
    const gated = sessionForTest({}, { writer: slow });
    await gated.create(join(dir, "Slow share.wforge"));
    await gated.commit(changedDocuments(undefined, site));
    const order: string[] = [];

    const importing = scoped(gated)
      .importFile("photo", "photo.jpg", { data: heroPhoto() })
      .then((result) => {
        order.push("import");
        return result;
      });
    await reading.promise;
    const saving = gated.commit(renamed("Typed while it read")).then((result) => {
      order.push("save");
      return result;
    });

    expect(await saving).toEqual({ status: "saved" });
    read.resolve();
    expect((await importing).status).toBe("stored");
    expect(order).toEqual(["save", "import"]);
    await gated.close();
  });

  it("closes the site when the storage writer doesn't finish, stopping it; the import fails", async () => {
    // A writer thread that prepares, then never answers while it stores, holding the gate.
    let answer: (message: unknown) => void = () => undefined;
    const thread = {
      postMessage: vi.fn((message: { id: number; type: string }) => {
        if (message.type !== "prepare") return;
        queueMicrotask(() =>
          answer({
            id: message.id,
            outcome: {
              status: "prepared",
              token: message.id,
              hash: "a".repeat(64),
              size: 1,
              media: { kind: "image", mimeType: "image/jpeg", width: 1, height: 1 },
            },
          }),
        );
      }),
      on: vi.fn((event: string, listener: (message: unknown) => void) => {
        if (event === "message") answer = listener;
      }),
      terminate: vi.fn(async () => 0),
    };
    const gated = sessionForTest({}, { writer: createStorageWriter(() => thread) });
    await gated.create(join(dir, "Stuck writer.wforge"));
    vi.useFakeTimers();

    const importing = scoped(gated).importFile("photo", "photo.jpg", { data: heroPhoto() });
    await vi.advanceTimersByTimeAsync(0);
    expect(thread.postMessage.mock.calls.map(([message]) => message.type)).toEqual([
      "prepare",
      "store",
    ]);
    const closing = gated.close();
    await vi.advanceTimersByTimeAsync(5_000);
    // The clean-up after it is never answered either: it is stopped in its turn (#664).
    expect(thread.postMessage.mock.calls.at(-1)?.[0].type).toBe("clean-up");
    await vi.advanceTimersByTimeAsync(CLEAN_UP_WAIT_MS);
    await closing;

    expect(thread.terminate).toHaveBeenCalledTimes(2);
    expect(gated.current()).toBeNull();
    expect(await importing).toEqual({ status: "failed", reason: "unknown" });
    vi.useRealTimers();
  });

  it("lets a backup finish whole, from its own connection, when a close can wait no longer", async () => {
    const accesses: SiteStoreAccess[] = [];
    const gated = sessionForTest({ opened: (access) => accesses.push(access) });
    await gated.create(join(dir, "Backed up.wforge"));
    await gated.commit(changedDocuments(undefined, site));
    const target = join(dir, "backup.wforge");
    let carryOn: () => void = () => undefined;
    // A backup that takes longer than closing waits: it is still to start when the store closes.
    const backup = accesses[0]?.(async (store) => {
      await new Promise<void>((resolve) => {
        carryOn = resolve;
      });
      await store.backupTo(target);
      return "done";
    });
    vi.useFakeTimers();
    await vi.advanceTimersByTimeAsync(0);

    const closing = gated.close();
    await vi.advanceTimersByTimeAsync(5_000);
    await closing;
    vi.useRealTimers();
    expect(gated.current()).toBeNull();
    carryOn();

    expect(await backup).toBe("done");
    const copy = ProjectStore.open(target);
    try {
      expect(copy.readSite()).toEqual(site);
    } finally {
      copy.close();
    }
    expect(readdirSync(dir).filter((name) => name.endsWith(".tmp"))).toEqual([]);
  });
});
