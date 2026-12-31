import { readdirSync, readFileSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { changedDocuments, createSite, type SiteDoc, type VersionReason } from "@webforge/model";
import {
  type CreateProjectStep,
  ProjectStore,
  SITE_ZIP_MAX_BYTES,
  writeSiteZip,
} from "@webforge/storage";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createWriterJobs } from "../../worker/writer-jobs.js";
import { log } from "../log.js";
import { newSiteOf, sessionForTest } from "../project-session.test-helper.js";
import type { StorageWriter } from "../storage-writer.js";
import { inlineStorageWriter } from "../storage-writer.test-helper.js";
import { createSiteReaders, type SiteReader } from "./site-readers.js";
import { inlineSiteReaders } from "./site-readers.test-helper.js";

const tempDir = tempDirFactory("webforge-readers-");
let dir: string;

beforeEach(() => {
  dir = tempDir();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

const siteNamed = (name: string): SiteDoc =>
  createSite({ name, language: "en", homeTitle: "Home", notFoundTitle: "Oops" });

/** A ZIP of a site called `name`, at `path`. */
async function zipAt(path: string, name: string): Promise<string> {
  const store = ProjectStore.create(join(tempDir(), "source.wforge"), { name });
  store.saveSite(siteNamed(name));
  await writeSiteZip(store, path);
  store.close();
  return path;
}

/** A site at `path` with one version, whose id is given back. */
function siteWithVersion(path: string, reason: VersionReason = "manual"): string {
  const store = ProjectStore.create(path, { name: "Bakery" });
  store.saveSite(siteNamed("Bakery"));
  const { id } = store.saveVersion("First", reason);
  store.close();
  return id;
}

const nameIn = (path: string) => {
  const store = ProjectStore.open(path);
  try {
    return store.readSite().settings.general.name;
  } finally {
    store.close();
  }
};

/** A thread that is asked `hold` and answers only once it's stopped, with nothing. */
function heldThread(hold: string, writer = inlineStorageWriter()) {
  let end: () => void = () => undefined;
  let asked: () => void = () => undefined;
  const reached = new Promise<void>((resolve) => {
    asked = resolve;
  });
  const stop = vi.fn(async () => end());
  const ask = vi.fn(((type, request) => {
    if (type !== hold) return writer.ask(type, request);
    asked();
    // What a stopped writer answers: the job's own `failed`.
    return new Promise((resolve) => {
      end = () => resolve({ status: "failed" } as never);
    });
  }) as StorageWriter["ask"]);
  return { thread: { ask, stop } as Pick<StorageWriter, "ask" | "stop">, stop, ask, reached };
}

/** Reads version `id` of the site at `path`, with the gate free. */
const versionOf = (reader: SiteReader, path: string, id: string) =>
  reader.readVersion(id, (read) => read(path));

describe("createSiteReaders (#2751)", () => {
  it("reads a ZIP and builds the new site from what it read, though the ZIP changes meanwhile", async () => {
    const zip = await zipAt(join(dir, "site.zip"), "Bakery");
    const made = join(dir, "new.wforge");

    await inlineSiteReaders().withReader(async (reader) => {
      const read = await reader.readZip(zip);
      if (read.status !== "read") throw new Error(read.status);
      expect(read.name).toBe("Bakery");
      // As a sync folder may, or the person: another site's ZIP is in its place, then nothing.
      await zipAt(zip, "Salon");
      await read.build(made, read.name);
    });

    expect(nameIn(made)).toBe("Bakery");
  });

  it("builds from the version it read, though it's deleted meanwhile", async () => {
    const path = join(dir, "site.wforge");
    const id = siteWithVersion(path);
    const made = join(dir, "new.wforge");

    await inlineSiteReaders().withReader(async (reader) => {
      const read = await versionOf(reader, path, id);
      if (read.status !== "read") throw new Error(read.status);
      const store = ProjectStore.open(path);
      store.deleteVersion(id);
      store.close();
      await read.build(made, "Copy");
    });

    expect(nameIn(made)).toBe("Bakery");
  });

  it("says why a ZIP can't be read, as the open dialog says it", async () => {
    const photo = join(dir, "photo.zip");
    writeFileSync(photo, "not a zip");
    const whole = readFileSync(await zipAt(join(dir, "whole.zip"), "Bakery"));
    const cut = join(dir, "cut.zip");
    writeFileSync(cut, whole.subarray(0, whole.length / 2));
    const readZip = (path: string) =>
      inlineSiteReaders().withReader((reader) => reader.readZip(path));

    expect(await readZip(photo)).toEqual({ status: "failed", reason: "not-a-project" });
    expect((await readZip(cut)).status).toBe("failed");
    expect(await readZip(join(dir, "gone.zip"))).toEqual({ status: "failed", reason: "not-found" });
    // A folder can't be read as a file: nothing the person can be told more of, so the log has it.
    const error = vi.spyOn(log, "error");
    expect(await readZip(dir)).toEqual({ status: "failed", reason: "unknown" });
    expect(error).toHaveBeenCalledWith("Webforge could not read a site's ZIP", {
      code: expect.stringContaining("EISDIR"),
    });
  });

  it("refuses a ZIP too large by its size, without reading it", async () => {
    const jobs = createWriterJobs();
    const huge = join(dir, "huge.zip");
    writeFileSync(huge, "");
    // A sparse file: its size on the disk is next to nothing.
    truncateSync(huge, SITE_ZIP_MAX_BYTES + 1);

    expect(await jobs.readSiteZip(1, huge)).toEqual({ status: "refused", reason: "too-large" });
  });

  it("says a version has gone, or isn't one this Webforge can open", async () => {
    const path = join(dir, "site.wforge");
    const store = ProjectStore.create(path, { name: "Bakery" });
    store.commit([{ type: "put", id: "theme", kind: "theme", content: { preset: "light" } }]);
    const { id } = store.saveVersion("Damaged", "manual");
    store.close();
    const read = (version: string, at = path) =>
      inlineSiteReaders().withReader((reader) => versionOf(reader, at, version));

    expect(await read("gone")).toEqual({ status: "failed", reason: "not-found" });
    expect(await read(id)).toEqual({ status: "failed", reason: "corrupt" });
    expect(await read(id, join(dir, "gone.wforge"))).toEqual({
      status: "failed",
      reason: "unknown",
    });
  });

  it("throws the disk's error when the build fails, and leaves nothing behind", async () => {
    const zip = await zipAt(join(tempDir(), "site.zip"), "Bakery");
    const full = Object.assign(new Error("no space left"), { code: "ENOSPC" });
    const jobs = createWriterJobs(undefined, (step: CreateProjectStep, run) => {
      if (step === "flush the new file") throw full;
      return run();
    });
    const readers = inlineSiteReaders(() => inlineStorageWriter(jobs));

    await readers.withReader(async (reader) => {
      const read = await reader.readZip(zip);
      if (read.status !== "read") throw new Error(read.status);
      await expect(read.build(join(dir, "new.wforge"), "Bakery")).rejects.toMatchObject({
        code: "ENOSPC",
      });
    });

    expect(readdirSync(dir)).toEqual([]);
  });

  it("gives each opening a thread, stopped once it's over, however it ends", async () => {
    const zip = await zipAt(join(dir, "site.zip"), "Bakery");
    const stops: ReturnType<typeof vi.fn>[] = [];
    const readers = createSiteReaders(() => {
      const stop = vi.fn(async () => undefined);
      stops.push(stop);
      return { ask: inlineStorageWriter().ask, stop };
    });

    // Cancelled at the Save dialog, what was read is let go.
    await readers.withReader((reader) => reader.readZip(zip));
    await expect(readers.withReader(() => Promise.reject(new Error("lost")))).rejects.toThrow();
    await readers.withReader(async (reader) => {
      const read = await reader.readZip(zip);
      if (read.status !== "read") throw new Error(read.status);
      await read.build(join(dir, "new.wforge"), "Bakery");
      // At once, not when the opening ends: a question about unsaved changes may come between.
      expect(stops[2]).toHaveBeenCalledOnce();
    });

    expect(stops).toHaveLength(3);
    for (const stop of stops) expect(stop).toHaveBeenCalledOnce();
  });

  it("stops a version being read, not a ZIP, before the open site's last changes are saved", async () => {
    const version = heldThread("read-version");
    const zip = heldThread("read-site-zip");
    const threads = [version.thread, zip.thread];
    const readers = createSiteReaders(() => threads.shift() ?? inlineStorageWriter());
    const session = sessionForTest();
    const bakery = siteNamed("Bakery");
    const typed = structuredClone(bakery);
    typed.settings.general.name = "Typed meanwhile";
    await session.create(join(dir, "open.wforge"), newSiteOf("Bakery", bakery));
    const site = session.forSession(session.current()?.sessionId ?? "");

    const reading = readers.withReader((reader) => site.readVersionToOpen("v1", reader));
    const readingZip = readers.withReader((reader) => reader.readZip("site.zip"));
    await Promise.all([version.reached, zip.reached]);
    // What was typed meanwhile, saved as the window closes: it waits behind the read.
    let saved = false;
    const saving = session.commit(changedDocuments(bakery, typed)).then((result) => {
      saved = true;
      return result;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(saved).toBe(false);

    readers.stopReadingVersions();

    expect((await saving).status).toBe("saved");
    expect(await reading).toEqual({ status: "canceled" });
    expect(zip.stop).not.toHaveBeenCalled();
    await readers.closing();
    expect(await readingZip).toEqual({ status: "canceled" });
    await session.close();
  });

  it("holds saves back until the thread has let the file go, not only until it's told to stop", async () => {
    const { thread, reached } = heldThread("read-version");
    let end: () => void = () => undefined;
    const ended = new Promise<void>((resolve) => {
      end = resolve;
    });
    const readers = createSiteReaders(() => ({
      ask: thread.ask,
      // Its answers stop at once; the thread itself ends a moment later, its file still open.
      stop: async () => {
        await thread.stop();
        await ended;
      },
    }));
    let released = false;
    const reading = readers.withReader((reader) =>
      reader.readVersion("v1", async (read) => {
        const answer = await read(join(dir, "site.wforge"));
        released = true;
        return answer;
      }),
    );
    await reached;

    readers.stopReadingVersions();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(released).toBe(false);

    end();
    expect(await reading).toEqual({ status: "canceled" });
    expect(released).toBe(true);
  });

  it("never starts a read stopped while it waited for the gate", async () => {
    const { thread, ask } = heldThread("read-version");
    const readers = createSiteReaders(() => thread);
    let enter: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      enter = resolve;
    });

    const reading = readers.withReader((reader) =>
      reader.readVersion("v1", async (read) => {
        await gate;
        return read(join(dir, "site.wforge"));
      }),
    );
    readers.stopReadingVersions();
    enter();

    expect(await reading).toEqual({ status: "canceled" });
    expect(ask).not.toHaveBeenCalled();
  });

  it("removes the file a build was making when Webforge quits, and nothing else", async () => {
    const zip = await zipAt(join(tempDir(), "site.zip"), "Bakery");
    const held = heldThread("build-read-site");
    const readers = createSiteReaders(() => held.thread);
    const made = join(dir, "new.wforge");
    writeFileSync(made, "the site it would replace");
    writeFileSync(join(dir, ".new.wforge.0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d.tmp"), "half made");
    const building = readers.withReader(async (reader) => {
      const read = await reader.readZip(zip);
      if (read.status !== "read") throw new Error(read.status);
      await read.build(made, "Bakery");
    });
    const failed = expect(building).rejects.toThrow("couldn't be built");
    await held.reached;

    await readers.closing();

    await failed;
    expect(readdirSync(dir)).toEqual(["new.wforge"]);
    expect(readFileSync(made, "utf8")).toBe("the site it would replace");
  });

  it("waits for a thread stuck on the disk only so long, as Webforge quits", async () => {
    const waits: number[] = [];
    const readers = createSiteReaders(
      () => ({ ask: () => new Promise(() => undefined), stop: () => new Promise(() => undefined) }),
      {
        setTimeout: (callback, ms) => {
          waits.push(ms);
          callback();
        },
        clearTimeout: () => undefined,
      },
    );
    void readers.withReader((reader) => reader.readZip("site.zip"));

    await readers.closing();

    expect(waits).toEqual([2_000]);
  });
});
