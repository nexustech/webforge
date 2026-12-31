import { createHash } from "node:crypto";
import { statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setFlagsFromString } from "node:v8";
import { Worker } from "node:worker_threads";
import { changedDocuments } from "@webforge/model";
import { pngHeader, testSite } from "@webforge/model/testing";
import { ProjectStore, writeSiteZip } from "@webforge/storage";
import { TEMPLATES_DIR } from "@webforge/templates/node";
import { heroPhoto, TYPESCRIPT_HOOK } from "@webforge/test-utils";
import { scaledTestTimeout, shortLimit, tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, beforeAll, describe, expect, expectTypeOf, it, vi } from "vitest";
import { MAX_MEDIA_BYTES } from "../shared/ipc/media.js";
import type { CleanUpOutcome, PrepareOutcome } from "../shared/storage-writer-protocol.js";
import { log } from "./log.js";
import { makeNewSite, shippedTemplateReader } from "./new-site.js";
import type { ProjectSession } from "./project-session.js";
import { scoped, sessionForTest } from "./project-session.test-helper.js";
import { createSiteReaders } from "./site/site-readers.js";
import type { SiteStore } from "./site/site-store.js";
import { createStorageWriter, type StorageWriter, type WriterThread } from "./storage-writer.js";
import { inlineStorageWriter } from "./storage-writer.test-helper.js";

// Timeouts (#1052): the real writer thread starts on TypeScript's sources and writes 50 and 120 MB
// files, seconds alone and far longer on a busy disk, so those tests set their own timeouts.

const tempDir = tempDirFactory("webforge-storage-writer-");

/** A thread that answers only when the test says, recording what it was sent. */
function fakeThread() {
  const listeners = new Map<string, (value: unknown) => void>();
  const sent: { message: unknown; transfer: readonly ArrayBuffer[] | undefined }[] = [];
  const thread: WriterThread = {
    postMessage: (message, transfer) => {
      sent.push({ message, transfer });
    },
    on: (event: string, listener: (value: never) => void) => {
      listeners.set(event, listener as (value: unknown) => void);
      return thread;
    },
    terminate: vi.fn(async () => {
      listeners.get("exit")?.(1);
      return 1;
    }),
  };
  return { thread, sent, emit: (event: string, value: unknown) => listeners.get(event)?.(value) };
}

const bytes = (...values: number[]) => ({ data: new Uint8Array(values) });

/** What the thread answers for a prepared JPEG. */
const preparedAnswer = (id: number) => ({
  id,
  outcome: {
    status: "prepared",
    token: id,
    hash: "a".repeat(64),
    size: 3,
    media: { kind: "image", mimeType: "image/jpeg", width: 4, height: 3 },
  },
});

const target = { sitePath: "site.wforge", mediaId: "photo", originalName: "a.jpg" };

describe("createStorageWriter", () => {
  it("starts its thread for the first import, and gives each step its own answer", async () => {
    const fake = fakeThread();
    const start = vi.fn(() => fake.thread);
    const writer = createStorageWriter(start);

    const first = writer.ask("prepare", { fileName: "a.jpg", source: bytes(1) });
    const second = writer.ask("prepare", { fileName: "b.txt", source: bytes(2) });
    fake.emit("message", { id: 2, outcome: { status: "rejected", reason: "not-text" } });
    fake.emit("message", preparedAnswer(1));
    // Settled already: ignored.
    fake.emit("message", { id: 1, outcome: { status: "skipped" } });

    const prepared = await first;
    expect(prepared).toMatchObject({ status: "prepared", token: 1, hash: "a".repeat(64) });
    expect(await second).toEqual({ status: "rejected", reason: "not-text" });
    if (prepared.status !== "prepared") return;
    const stored = writer.ask("store", { prepared: prepared.token, ...target });
    fake.emit("message", { id: 3, outcome: { status: "stored", hashes: ["a".repeat(64)] } });
    expect(await stored).toEqual({ status: "stored", hashes: ["a".repeat(64)] });
    expect(fake.sent.map(({ message }) => message)).toContainEqual({
      id: 3,
      type: "store",
      prepared: 1,
      ...target,
    });
    expect(start).toHaveBeenCalledTimes(1);
  });

  it("fails a step whose answer doesn't parse, or is another step's, rather than leaving it waiting", async () => {
    const fake = fakeThread();
    const writer = createStorageWriter(() => fake.thread);
    const preparing = writer.ask("prepare", { fileName: "a.jpg", source: bytes(1) });
    const storing = writer.ask("prepare", { fileName: "b.jpg", source: bytes(2) });

    fake.emit("message", "noise");
    fake.emit("message", { id: 1, outcome: { status: "prepared" } });
    fake.emit("message", { id: 2, outcome: { status: "stored" } });

    expect(await preparing).toEqual({ status: "failed" });
    expect(await storing).toEqual({ status: "failed" });
  });

  it("moves bytes with a buffer of their own to the thread, and copies a view of a larger one", () => {
    const fake = fakeThread();
    const writer = createStorageWriter(() => fake.thread);

    void writer.ask("prepare", { fileName: "a.jpg", source: { data: new Uint8Array([1, 2, 3]) } });
    void writer.ask("prepare", {
      fileName: "b.jpg",
      source: { data: new Uint8Array([9, 1, 2, 3]).subarray(1) },
    });
    void writer.ask("prepare", { fileName: "c.jpg", source: { path: "C:Photosc.jpg" } });

    expect(fake.sent.map(({ transfer }) => transfer?.length)).toEqual([1, 0, 0]);
  });

  it("copies pasted and downloaded bytes to the thread, which the caller may still use (#664)", async () => {
    const fake = fakeThread();
    const writer = createStorageWriter(() => fake.thread);
    const data = new Uint8Array([1, 2, 3]);

    const putting = writer.ask("put-blobs", {
      sitePath: "site.wforge",
      blobs: [{ data, mime: "image/png" }],
    });
    fake.emit("message", { id: 1, outcome: { status: "put", hashes: ["c".repeat(64)] } });

    expect(await putting).toEqual({ status: "put", hashes: ["c".repeat(64)] });
    expect(fake.sent[0]).toMatchObject({
      message: { type: "put-blobs", sitePath: "site.wforge" },
      transfer: [],
    });
    expect(data.byteLength).toBe(3);
    // Another kind's answer is no answer: failed. (A put's count of hashes is its caller's to
    // check, `site-media.ts`: the outcome can't know how many files were asked for.)
    const wrongKind = writer.ask("put-blobs", {
      sitePath: "site.wforge",
      blobs: [{ data, mime: "image/png" }],
    });
    fake.emit("message", { id: 2, outcome: { status: "stored", hashes: [] } });
    expect(await wrongKind).toEqual({ status: "failed" });
    const cleaning = writer.ask("clean-up", {
      sitePath: "site.wforge",
      keep: ["d".repeat(64)],
      vacuum: "always",
    });
    fake.emit("message", {
      id: 3,
      outcome: {
        status: "cleaned",
        blobs: 2,
        bytes: 9,
        assets: 1,
        vacuumed: true,
        freedBytes: 4096,
      },
    });
    expect(await cleaning).toEqual({
      status: "cleaned",
      blobs: 2,
      bytes: 9,
      assets: 1,
      vacuumed: true,
      freedBytes: 4096,
    });
    // What Version History's Clean up keeps, and how it VACUUMs (4.6).
    expect(fake.sent.at(-1)?.message).toMatchObject({
      type: "clean-up",
      keep: ["d".repeat(64)],
      vacuum: "always",
    });
    const wrong = writer.ask("clean-up", { sitePath: "site.wforge" });
    fake.emit("message", { id: 4, outcome: { status: "stored", hashes: [] } });
    expect(await wrong).toEqual({ status: "failed" });
  });

  it("builds a New Site file in one step, with its images by their tokens, in order (#2614)", async () => {
    const fake = fakeThread();
    const writer = createStorageWriter(() => fake.thread);
    const first = writer.ask("prepare", { fileName: "a.jpg", source: bytes(1) });
    const second = writer.ask("prepare", { fileName: "b.jpg", source: bytes(2) });
    fake.emit("message", preparedAnswer(1));
    fake.emit("message", preparedAnswer(2));
    const a = await first;
    const b = await second;
    if (a.status !== "prepared" || b.status !== "prepared") throw new Error("Not prepared");

    const site = testSite();
    const request = {
      sitePath: "site.wforge",
      name: "Bakery",
      site,
      items: [
        { prepared: b.token, mediaId: "oven", originalName: "b.jpg" },
        { prepared: a.token, mediaId: "shop", originalName: "a.jpg" },
      ],
    };
    const built = writer.ask("build-site", request);
    const steps = [{ step: "make the file", ms: 3.2, at: 1_000 }] as const;
    fake.emit("message", { id: 3, outcome: { status: "built", steps } });
    expect(await built).toEqual({ status: "built", steps });
    expect(fake.sent.at(-1)?.message).toEqual({
      id: 3,
      type: "build-site",
      sitePath: "site.wforge",
      name: "Bakery",
      site,
      items: [
        { prepared: 2, mediaId: "oven", originalName: "b.jpg" },
        { prepared: 1, mediaId: "shop", originalName: "a.jpg" },
      ],
    });

    // Another step's answer is no answer: failed, not built.
    const again = writer.ask("build-site", request);
    fake.emit("message", { id: 4, outcome: { status: "stored", hashes: [] } });
    expect(await again).toEqual({ status: "failed" });
    // Nor is a failure that names more than an error's code.
    const named = writer.ask("build-site", request);
    fake.emit("message", { id: 5, outcome: { status: "failed", code: "Error ENOSPC C:\\Sites" } });
    expect(await named).toEqual({ status: "failed" });
  });

  it("tells the thread to forget an import that goes no further", async () => {
    const fake = fakeThread();
    const writer = createStorageWriter(() => fake.thread);
    const preparing = writer.ask("prepare", { fileName: "a.jpg", source: bytes(1) });
    fake.emit("message", preparedAnswer(1));
    const prepared = await preparing;
    if (prepared.status !== "prepared") throw new Error("not prepared");

    writer.discard(prepared);

    expect(fake.sent.at(-1)?.message).toEqual({ id: 2, type: "discard", prepared: 1 });
  });

  it("fails what a thread was doing when it ends, and starts another for the next import", async () => {
    const threads = [fakeThread(), fakeThread()];
    const start = vi.fn(() => (threads[start.mock.calls.length - 1] ?? fakeThread()).thread);
    const writer = createStorageWriter(start);

    const lost = writer.ask("prepare", { fileName: "a.jpg", source: bytes(1) });
    threads[0]?.emit("exit", 1);
    expect(await lost).toEqual({ status: "failed" });

    const next = writer.ask("prepare", { fileName: "b.jpg", source: bytes(2) });
    threads[1]?.emit("message", { id: 2, outcome: { status: "skipped" } });
    expect(await next).toEqual({ status: "skipped" });
    expect(start).toHaveBeenCalledTimes(2);
  });

  it("stops its thread, failing what it was doing", async () => {
    const fake = fakeThread();
    const onCrash = vi.fn();
    const writer = createStorageWriter(() => fake.thread, onCrash);
    const preparing = writer.ask("prepare", { fileName: "a.jpg", source: bytes(1) });

    await writer.stop();

    expect(fake.thread.terminate).toHaveBeenCalled();
    expect(await preparing).toEqual({ status: "failed" });
    // Ended on purpose, with code 1 as `terminate` gives: not a crash.
    expect(onCrash).not.toHaveBeenCalled();
  });

  it("tells a thread's crash for its report once: an uncaught error, or an exit it didn't ask for (R3)", () => {
    const threads = [fakeThread(), fakeThread(), fakeThread()];
    const start = vi.fn(() => (threads[start.mock.calls.length - 1] ?? fakeThread()).thread);
    const onCrash = vi.fn();
    const writer = createStorageWriter(start, onCrash);
    const error = new RangeError("out of memory");

    writer.warm();
    threads[0]?.emit("error", error);
    // Node ends a thread with an exit after its error: the same crash.
    threads[0]?.emit("exit", 1);
    writer.warm();
    threads[1]?.emit("exit", 7);
    writer.warm();
    threads[2]?.emit("exit", 0);

    expect(onCrash.mock.calls).toEqual([[{ error }], [{ exitCode: 7 }]]);
  });
});

describe("StorageWriter.ask's types (#1989)", () => {
  it("takes only its job's request, and is typed as that job's outcome", () => {
    // Never run: what matters is how these lines typecheck.
    const typed = (writer: StorageWriter, site: SiteStore) => {
      const prepare = { fileName: "a.jpg", source: { path: "a.jpg" } };
      expectTypeOf(writer.ask("prepare", prepare)).resolves.toEqualTypeOf<PrepareOutcome>();
      expectTypeOf(
        writer.ask("clean-up", { sitePath: "site.wforge" }),
      ).resolves.toEqualTypeOf<CleanUpOutcome>();
      // @ts-expect-error prepare's request, whole and valid, to put-blobs
      void writer.ask("put-blobs", prepare);
      // @ts-expect-error a job the writer doesn't take
      void writer.ask("discard", { prepared: 1 });
      // @ts-expect-error a field the request doesn't have
      void writer.ask("clean-up", { sitePath: "site.wforge", vacuum: "always", keep: [], at: 1 });
      // @ts-expect-error a store outside the writer's turn: only prepare needs no gate
      void site.writer.ask("store", {
        prepared: 1,
        sitePath: "s",
        mediaId: "m",
        originalName: "a",
      });
    };

    expect(typed).toBeTypeOf("function");
  });
});

describe("inlineStorageWriter (#1989)", () => {
  it("refuses a request past the protocol's limits, as the thread does", async () => {
    const writer = inlineStorageWriter();
    const blob = { data: new Uint8Array([1]), mime: "image/png" };

    const tooMany = { sitePath: "site.wforge", blobs: Array.from({ length: 1001 }, () => blob) };
    expect(await writer.ask("put-blobs", tooMany)).toEqual({ status: "failed" });
    const noType = { sitePath: "site.wforge", blobs: [{ ...blob, mime: "" }] };
    expect(await writer.ask("put-blobs", noType)).toEqual({ status: "failed" });
  });

  it("prepares under a token of its own, and forgets what it's told to", async () => {
    const writer = inlineStorageWriter();
    const prepare = { fileName: "a.jpg", source: { data: heroPhoto() } };

    const first = await writer.ask("prepare", prepare);
    const second = await writer.ask("prepare", prepare);
    if (first.status !== "prepared" || second.status !== "prepared")
      throw new Error("Not prepared");
    expect(first.token).not.toBe(second.token);
    writer.discard(first);
    const sitePath = join(tempDir(), "Discard.wforge");
    ProjectStore.create(sitePath, { name: "Discard" }).close();
    const target = { sitePath, mediaId: "photo", originalName: "a.jpg" };

    expect(await writer.ask("store", { prepared: first.token, ...target })).toEqual({
      status: "failed",
    });
    expect(await writer.ask("store", { prepared: second.token, ...target })).toEqual({
      status: "stored",
      hashes: [second.hash],
    });
  });
});

describe("the storage writer thread (R13b)", () => {
  // Node 24's V8 can abort this file's process, now and then, as a thread that ran WebAssembly
  // ends: "Check failed: jit_page_->allocations_.erase(addr) == 1" (nodejs/node#66366, #1656). The
  // thread below loads TypeScript, which Node's type stripping (amaro) compiles with WebAssembly.
  // Upstream's workaround is to leave wasm code uncollected, in this process only. Remove it once
  // Node 24 ships the backport nodejs/node#66376 (#2062).
  beforeAll(() => {
    setFlagsFromString("--no-wasm-code-gc");
  });

  const threads: Worker[] = [];
  afterEach(async () => {
    for (const thread of threads.splice(0)) await thread.terminate();
  });

  /** The real thread, running the TypeScript sources, or another thread's file with its data. */
  const startThread = (
    script = new URL("../worker/storage-writer.ts", import.meta.url),
    workerData?: unknown,
  ) => {
    const thread = new Worker(script, {
      execArgv: ["--disable-warning=ExperimentalWarning", "--import", TYPESCRIPT_HOOK],
      workerData,
    });
    threads.push(thread);
    return thread;
  };
  /** {@link startThread}, keeping each message the main thread posts to the writer in `posted`. */
  const recordedThread = (posted: unknown[]) => () => {
    const thread = startThread();
    const post = thread.postMessage.bind(thread);
    return Object.assign(thread, {
      postMessage: (message: unknown, transfer?: readonly ArrayBuffer[]) => {
        posted.push(message);
        post(message, transfer);
      },
    });
  };

  /** A 50 MB PNG: a real header claiming 2000 × 1500, then filler. */
  function bigPng(): Uint8Array {
    const bytes = pngHeader(2000, 1500, MAX_MEDIA_BYTES);
    for (let at = 33; at < bytes.length; at += 4096) bytes[at] = at % 251;
    return bytes;
  }

  it("answers a job it can't read as failed, so the store gate is let go (#664)", async () => {
    const writer = createStorageWriter(startThread);
    const blob = { data: new Uint8Array([1]), mime: "image/png" };

    // Past the protocol's limit of 1000 files, which the thread checks as it reads the message.
    const tooMany = { sitePath: "site.wforge", blobs: Array.from({ length: 1001 }, () => blob) };
    expect(await writer.ask("put-blobs", tooMany)).toEqual({ status: "failed" });
    const noType = { sitePath: "site.wforge", blobs: [{ ...blob, mime: "" }] };
    expect(await writer.ask("put-blobs", noType)).toEqual({ status: "failed" });
    await writer.stop();
  });

  it(
    "imports a 50 MB image by sending the writer its path, never its bytes, nor hashing it here",
    async ({ annotate }) => {
      const dir = tempDir();
      const sitePath = join(dir, "Large.wforge");
      ProjectStore.create(sitePath, { name: "Large" }).close();
      const photo = join(dir, "poster.png");
      const png = bigPng();
      writeFileSync(photo, png);
      const posted: unknown[] = [];
      const session = sessionForTest({}, { writer: createStorageWriter(recordedThread(posted)) });
      // Opening the site starts the writer thread, before the import.
      await session.open(sitePath);
      try {
        const { hashing, busy } = await expectQuickImport(session, photo, png, posted);
        await annotate(
          `The import took ${busy} ms of this thread; hashing the image ${hashing} ms.`,
        );
      } finally {
        await session.close();
      }
    },
    scaledTestTimeout(60_000),
  );

  /**
   * A site's file holding 120 MB that nothing names any more, as undone imports leave behind: its
   * close collects the garbage, then VACUUMs the file. Its path, and its size before.
   */
  function clutteredSite(): { readonly sitePath: string; readonly before: number } {
    const sitePath = join(tempDir(), "Cluttered.wforge");
    const store = ProjectStore.create(sitePath, { name: "Cluttered" });
    // One buffer, filled afresh for each: 120 MB of garbage left on this thread would be collected
    // while the close is measured.
    const blob = new Uint8Array(10 * 1024 * 1024);
    for (let index = 0; index < 12; index += 1) {
      store.putBlob(blob.fill(index + 1), "image/png");
    }
    store.close();
    return { sitePath, before: statSync(sitePath).size };
  }

  /**
   * A session on the storage writer thread whose clean-up may take a minute (#2244). On a busy
   * machine it takes longer than the app's 5 s, which would stop it and leave the file for the next
   * close. These tests check what the clean-up does, not how fast: the close ends as soon as it
   * answers, so a long wait costs nothing when it passes, and it stays well inside each test's
   * timeout.
   */
  const threadSession = (cleanUpWaitMs = scaledTestTimeout(60_000)) =>
    sessionForTest({}, { writer: createStorageWriter(startThread), cleanUpWaitMs });

  /** The stall the slowed writer holds its build's flush for, as a disk stalled on writes would. */
  const STALL_MS = 5_000;

  // Making the Café through a writer thread whose flush stalls (#2614, #2605): main's thread
  // waits on a promise, so its timers keep running. A stall held on main shows as one gap of the
  // whole stall, so any shorter gap passes: a Windows runner's pauses of whole seconds don't fail
  // it (ADR 0014).
  const stalledThread = (step: string) => () =>
    startThread(new URL("../worker/stalled-storage-writer.test-helper.ts", import.meta.url), {
      step,
      ms: STALL_MS,
    });

  /**
   * Runs `work`, which waits out a thread's stall, and checks this thread stayed free all through
   * it, and wrote no site's file itself.
   */
  async function staysFree(work: () => Promise<void>): Promise<void> {
    // Nothing that writes the site's file runs on this thread.
    const writes = [
      vi.spyOn(ProjectStore, "create"),
      vi.spyOn(ProjectStore.prototype, "saveSite"),
      vi.spyOn(ProjectStore.prototype, "commit"),
      vi.spyOn(ProjectStore.prototype, "putAsset"),
      vi.spyOn(ProjectStore.prototype, "putBlob"),
    ];
    let longestGap = 0;
    let last = performance.now();
    const heartbeat = setInterval(() => {
      const now = performance.now();
      longestGap = Math.max(longestGap, now - last);
      last = now;
    }, 10);
    try {
      const began = performance.now();
      await work();
      // The stall happened, inside the time measured.
      expect(performance.now() - began).toBeGreaterThanOrEqual(STALL_MS);
      expect(longestGap).toBeLessThan(
        shortLimit(STALL_MS, "the writer's stall, which this thread mustn't wait for"),
      );
      for (const write of writes) expect(write).not.toHaveBeenCalled();
    } finally {
      clearInterval(heartbeat);
      for (const write of writes) write.mockRestore();
    }
  }

  it(
    "makes a site from a template while main's thread stays free, its build held 5 s (#2614)",
    async () => {
      const writer = createStorageWriter(stalledThread("flush the new file"));
      const session = sessionForTest({}, { writer });
      const sitePath = join(tempDir(), "Rosa's Bakery.wforge");
      try {
        await staysFree(async () => {
          const made = await session.create(sitePath, {
            name: "Rosa's Bakery",
            build: (into, at) =>
              makeNewSite(
                into,
                at,
                { name: "Rosa's Bakery", theme: "atelier", template: "cafe" },
                shippedTemplateReader(TEMPLATES_DIR),
                "US",
              ),
            beforeOpen: async () => "go",
          });
          expect(made.status).toBe("opened");
        });
      } finally {
        await session.close();
      }
      const store = ProjectStore.open(sitePath);
      try {
        expect(store.readSite().settings.general.name).toBe("Rosa's Bakery");
        expect(store.listAssets().length).toBeGreaterThan(0);
      } finally {
        store.close();
      }
    },
    scaledTestTimeout(60_000),
  );

  /** One site, for these tests: `testSite` makes new ids each time. */
  const bakery = testSite();

  /** A site at `path` with a version of it, named "First", whose id is given back. */
  function siteWithVersion(path: string): string {
    const store = ProjectStore.create(path, { name: "Bakery" });
    store.saveSite(bakery);
    const { id } = store.saveVersion("First", "manual");
    store.close();
    return id;
  }

  // The same for a site's ZIP and a version (#2751), each held as it's read and as it's built.
  it.each([
    ["a site's ZIP", "read-site-zip"],
    ["a site's ZIP", "flush the new file"],
    ["a version", "read-version"],
    ["a version", "flush the new file"],
  ])(
    "opens %s as a new site while main's thread stays free, held 5 s at %s (#2751)",
    async (what, step) => {
      const dir = tempDir();
      const open = join(dir, "Bakery.wforge");
      const id = siteWithVersion(open);
      const zip = join(dir, "Bakery.zip");
      const store = ProjectStore.open(open);
      await writeSiteZip(store, zip);
      store.close();
      const session = sessionForTest();
      await session.open(open);
      const readers = createSiteReaders(() => createStorageWriter(stalledThread(step)));
      try {
        await staysFree(() =>
          readers.withReader(async (reader) => {
            const read = await (what === "a version"
              ? session.forSession(session.current()?.sessionId ?? "").readVersionToOpen(id, reader)
              : reader.readZip(zip));
            if (read.status !== "read") throw new Error(read.status);
            const made = await session.create(join(dir, "New.wforge"), {
              name: "New",
              build: (_writer, at) => read.build(at, "New"),
              beforeOpen: async () => "go",
            });
            expect(made).toMatchObject({ status: "opened", project: { name: "New" } });
          }),
        );
      } finally {
        await session.close();
      }
      const made = ProjectStore.open(join(dir, "New.wforge"));
      try {
        expect(made.readSite()).toEqual(bakery);
        expect(made.listVersions()).toHaveLength(what === "a version" ? 0 : 1);
      } finally {
        made.close();
      }
    },
    scaledTestTimeout(60_000),
  );

  it(
    "saves what was typed while a version is read, once Webforge closes and stops the read (#2751)",
    async () => {
      const open = join(tempDir(), "Bakery.wforge");
      const id = siteWithVersion(open);
      const session = sessionForTest();
      await session.open(open);
      const readers = createSiteReaders(() => createStorageWriter(stalledThread("read-version")));
      const opening = session.forSession(session.current()?.sessionId ?? "");
      const reading = readers.withReader((reader) => opening.readVersionToOpen(id, reader));
      // Well inside the read's hold.
      await new Promise((resolve) => setTimeout(resolve, 500));

      const typed = structuredClone(bakery);
      typed.settings.general.name = "Typed as it was read";
      const began = performance.now();
      const saving = session.commit(changedDocuments(bakery, typed));
      readers.stopReadingVersions();

      expect((await saving).status).toBe("saved");
      // Not once the read's hold was over: the close waits 5 s for the save, then gives it up.
      expect(performance.now() - began).toBeLessThan(
        shortLimit(STALL_MS, "the read's stall, which the last save mustn't wait for"),
      );
      expect(await reading).toEqual({ status: "canceled" });
      await session.close();
      const store = ProjectStore.open(open);
      try {
        expect(store.readSite()).toEqual(typed);
      } finally {
        store.close();
      }
    },
    scaledTestTimeout(60_000),
  );

  it(
    "cleans a closing site's file up without keeping the main thread busy (#664)",
    async () => {
      const { sitePath, before } = clutteredSite();
      const session = threadSession();
      await session.open(sitePath);

      const cpu = process.threadCpuUsage();
      await session.close();
      const { user, system } = process.threadCpuUsage(cpu);

      // As for an import: this thread's CPU time, which an IPC call would wait behind. Scaled to the
      // run's workers as a timeout is (ADR 0014): a busy machine's switching costs this thread CPU time
      // too, and a full local run read 109 ms once (#1147). A VACUUM here would still take seconds.
      expect((user + system) / 1000).toBeLessThan(scaledTestTimeout(MAIN_THREAD_BUDGET_MS));
      expect(statSync(sitePath).size).toBeLessThan(before / 10);
      ProjectStore.open(sitePath).close();
    },
    scaledTestTimeout(120_000),
  );

  it(
    "leaves a site's file as it was when its clean-up runs out of time, for the next close (#2244)",
    async () => {
      const { sitePath, before } = clutteredSite();
      const error = vi.spyOn(log, "error");
      try {
        // Too short for any clean-up: the writer is stopped before it starts.
        const hurried = threadSession(1);
        await hurried.open(sitePath);
        await hurried.close();
        expect(error).toHaveBeenCalledWith(
          "Webforge stopped the storage writer: cleaning up a site file took too long",
        );
        expect(statSync(sitePath).size).toBe(before);
      } finally {
        error.mockRestore();
      }

      // The next close, with time enough, cleans it up from the start.
      const session = threadSession();
      await session.open(sitePath);
      await session.close();
      expect(statSync(sitePath).size).toBeLessThan(before / 10);
      ProjectStore.open(sitePath).close();
    },
    scaledTestTimeout(120_000),
  );

  /**
   * The most CPU time this thread may spend on a close (#664, #1052). Windows counts a thread's CPU
   * time in ticks of 15.6 ms, so a quiet run reads 0, 16, 31 or 47 ms, and a busy one a tick more:
   * 50 ms failed under load. A VACUUM of the file here instead takes seconds. An import's check
   * is of its messages, and of its time against hashing the image here, with this as its floor
   * (#2458).
   */
  const MAIN_THREAD_BUDGET_MS = 100;

  /** Whether `value` holds bytes anywhere: a typed array, a buffer, or either array buffer. */
  const holdsBytes = (value: unknown): boolean =>
    value instanceof ArrayBuffer ||
    value instanceof SharedArrayBuffer ||
    ArrayBuffer.isView(value) ||
    (typeof value === "object" && value !== null && Object.values(value).some(holdsBytes));

  /** What `work` gives, and this thread's CPU time, in ms, that it takes. */
  const timed = async <T>(work: () => T | Promise<T>): Promise<{ value: T; ms: number }> => {
    const before = process.threadCpuUsage();
    const value = await work();
    const { user, system } = process.threadCpuUsage(before);
    return { value, ms: (user + system) / 1000 };
  };

  /**
   * Imports `photo`, whose bytes are `png`, checking the main thread sends the writer thread its
   * path and never its bytes, and spends less of its own CPU time than hashing them takes, where
   * that's slow. `posted` is what the main thread has sent the writer thread so far. Gives the
   * import's CPU time and the hash's, in ms.
   */
  async function expectQuickImport(
    session: ProjectSession,
    photo: string,
    png: Uint8Array,
    posted: unknown[],
  ): Promise<{ readonly hashing: number; readonly busy: number }> {
    // The writer thread reads, checks and hashes the file (#2458). Two checks hold what this thread
    // doesn't do. No message to the writer carries the bytes, so this thread never sends them. And
    // the import costs this thread less than three quarters of what hashing the image does, timed
    // just before it on the bytes already in memory, so no garbage of its own is collected during
    // the import. Load stretches the hash and the import alike, so that's no fixed bound to flake
    // on. On a CPU without SHA extensions the hash takes 204–407 ms, the more under load, and
    // this catches a thread that hashes the image for its own use, as a lookup of a file already
    // stored might. With SHA extensions, as CI's runners have, the hash takes a few tens of ms,
    // and the bound is the close's {@link MAIN_THREAD_BUDGET_MS} instead, unscaled: a hash here
    // is caught wherever hashing costs more than about 100 ms. A bare read costs far less than a
    // hash, so it isn't caught. CPU time rather than wall or event-loop time: an import read
    // 0–47 ms on Windows, whose CPU time counts in ticks of 15.6 ms, and 109 ms once in a full
    // local run.
    const hashing = await timed(() => createHash("sha256").update(png).digest());
    const sentBefore = posted.length;
    const { value: result, ms: busy } = await timed(() =>
      scoped(session).importFile("poster", "poster.png", { path: photo }),
    );
    const sent = posted.slice(sentBefore);

    expect(result).toMatchObject({
      status: "stored",
      size: MAX_MEDIA_BYTES,
      media: { kind: "image", mimeType: "image/png", width: 2000, height: 1500 },
    });
    expect(sent).toContainEqual(
      expect.objectContaining({ type: "prepare", source: { path: photo } }),
    );
    expect(sent.filter(holdsBytes)).toEqual([]);
    expect(busy).toBeLessThan(Math.max(hashing.ms * 0.75, MAIN_THREAD_BUDGET_MS));
    const blob = await scoped(session).readMedia(result.status === "stored" ? result.hash : "");
    // `png` stays referenced until here, so its 50 MB isn't collected during the import.
    expect(blob?.data.byteLength).toBe(png.byteLength);
    return { hashing: hashing.ms, busy };
  }
});
