import { mkdirSync, truncateSync, writeFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";
import { ProjectStore, SiteFileWriter } from "@webforge/storage";
import { heroPhoto } from "@webforge/test-utils";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it, vi } from "vitest";
import {
  MAX_MEDIA_BYTES,
  type MediaWanted,
  mediaChannels,
  mediaInternalChannels,
} from "../../shared/ipc/media.js";
import { readAtMost } from "../../shared/read-at-most.js";
import { createWriterJobs } from "../../worker/writer-jobs.js";
import { fakeIpc, trustedSender } from "../fake-ipc.test-helper.js";
import { createImports } from "../imports-under-way.js";
import { IPC_FAILED } from "../ipc.js";
import type { ProjectSession } from "../project-session.js";
import { sessionForTest } from "../project-session.test-helper.js";
import type { ImportFileOptions, ImportFileResult, ImportSource } from "../site/site-import.js";
import { mediaCallsFeature } from "./media-ipc.js";

const SESSION = "9b2f6c1e-4d3a-4f7b-8e21-5c6d7a8b9c0d";
/** The operation each `choose` here runs as (A14). */
const OP = "5f0c2b7a-1e3d-4c6b-9a8f-2d4e6f8a0b1c";
/** Files of both kinds, as many as the person chooses: *Add Images or Files…*. */
const ANY: MediaWanted = { files: "several", kind: "any" };
const tempDir = tempDirFactory("webforge-media-ipc-");
const pdf = new TextEncoder().encode("%PDF-1.7\nprice list");

/** PDFs by `names` in a folder of their own, by path. */
function pdfsNamed(...names: string[]): string[] {
  const dir = tempDir();
  return names.map((name) => {
    const path = join(dir, name);
    writeFileSync(path, pdf);
    return path;
  });
}

function setUp(chosen: readonly string[] | undefined, open = true) {
  const fake = fakeIpc();
  // Reads and checks as the storage writer does; stores nowhere.
  const jobs = createWriterJobs(() => ({
    putAll: (assets: readonly unknown[]) => assets.map(() => "a".repeat(64)),
    putBlobs: () => [],
    cleanUp: () => ({ blobs: 0, bytes: 0, assets: 0, vacuumed: false, freedBytes: 0 }),
    close: () => undefined,
  }));
  const session = {
    current: vi.fn(() => (open ? { name: "Bakery" } : null)),
    staleReason: vi.fn((sessionId: string) =>
      !open ? "no-site" : sessionId === SESSION ? undefined : "stale-session",
    ),
    importFile: vi.fn(
      async (
        _mediaId: string,
        fileName: string,
        source: ImportSource,
        { kind }: ImportFileOptions = {},
      ): Promise<ImportFileResult> => {
        const prepared = await jobs.prepare(1, fileName, source, kind);
        if (prepared.status === "failed") return { status: "failed", reason: "unknown" };
        if (prepared.status === "convert") return { status: "rejected", reason: "not-converted" };
        if (prepared.status !== "prepared") return prepared;
        const { status: _status, ...facts } = prepared;
        return { status: "stored", fileName, ...facts };
      },
    ),
  };
  // As the real session's, without a hand-off: the same site.
  const withSession = {
    ...session,
    forSession: vi.fn(() => session),
  } as unknown as Pick<ProjectSession, "staleReason" | "forSession">;
  const chooseMediaFiles = vi.fn(async (_wanted: MediaWanted) => chosen);
  const sendProgress = vi.fn();
  mediaCallsFeature({
    session: withSession,
    dialogs: { chooseMediaFiles },
    imports: createImports(sendProgress),
  }).register?.(fake.ipc, trustedSender);
  return {
    invoke: fake.invoke,
    invokeRaw: fake.invokeRaw,
    session,
    chooseMediaFiles,
    sendProgress,
  };
}

describe("mediaCallsFeature", () => {
  it("imports dropped files from their bytes", async () => {
    const { invoke, session } = setUp(undefined);

    const result = await invoke(mediaChannels.import, SESSION, OP, [
      { fileName: "prices.pdf", data: pdf },
    ]);

    expect(result).toMatchObject({ status: "imported", items: [{ fileName: "prices.pdf" }] });
    expect(session.importFile).toHaveBeenCalledWith(
      expect.any(String),
      "prices.pdf",
      { data: pdf },
      {
        signal: expect.any(AbortSignal),
      },
    );
  });

  it("imports nothing for a renderer loaded for a site another one has replaced (R6)", async () => {
    const { invoke, session } = setUp(undefined);

    await expect(
      invoke(mediaChannels.import, "3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f", OP, [
        { fileName: "prices.pdf", data: pdf },
      ]),
    ).resolves.toEqual({ status: "failed", reason: "stale-session" });
    expect(session.importFile).not.toHaveBeenCalled();
  });

  it("refuses a drop with a path for a name or more than 50 MB of bytes", async () => {
    const { invoke } = setUp(undefined);

    await expect(
      invoke(mediaChannels.import, SESSION, OP, [{ fileName: "../prices.pdf", data: pdf }]),
    ).rejects.toThrow(IPC_FAILED);
    await expect(
      invoke(mediaChannels.import, SESSION, OP, [
        { fileName: "big.pdf", data: new Uint8Array(MAX_MEDIA_BYTES + 1) },
      ]),
    ).rejects.toThrow(IPC_FAILED);
  });

  it("refuses one request carrying more than 100 MB in all", async () => {
    const { invoke, session } = setUp(undefined);
    const full = new Uint8Array(MAX_MEDIA_BYTES);

    await expect(
      invoke(mediaChannels.import, SESSION, OP, [
        { fileName: "a.pdf", data: full },
        { fileName: "b.pdf", data: full },
        { fileName: "c.pdf", data: pdf },
      ]),
    ).rejects.toThrow(IPC_FAILED);
    expect(session.importFile).not.toHaveBeenCalled();
  });

  it("stores each chosen file before reading the next, and stops when storing fails", async () => {
    const paths = pdfsNamed("One.pdf", "Two.pdf");
    const { invoke, session } = setUp(paths);
    vi.mocked(session.importFile).mockResolvedValueOnce({ status: "failed", reason: "read-only" });

    await expect(invoke(mediaChannels.choose, SESSION, OP, ANY)).resolves.toEqual({
      status: "failed",
      reason: "read-only",
    });
    expect(session.importFile).toHaveBeenCalledTimes(1);
  });

  it("reads the chosen files, and doesn't read one that is too large", async () => {
    const dir = tempDir();
    const prices = join(dir, "Prices.pdf");
    writeFileSync(prices, pdf);
    const big = join(dir, "Big.pdf");
    writeFileSync(big, "");
    truncateSync(big, MAX_MEDIA_BYTES + 1);
    const { invoke } = setUp([prices, big]);

    await expect(invoke(mediaChannels.choose, SESSION, OP, ANY)).resolves.toMatchObject({
      status: "imported",
      items: [{ fileName: "Prices.pdf", kind: "file" }],
      rejected: [{ fileName: "Big.pdf", reason: "too-large" }],
    });
  });

  it("imports one file only where one is wanted, whatever the dialog gives (#2752)", async () => {
    const paths = pdfsNamed("One.pdf", "Two.pdf", "Three.pdf");
    const { invoke, session, chooseMediaFiles, sendProgress } = setUp(paths);

    await expect(
      invoke(mediaChannels.choose, SESSION, OP, { files: "one", kind: "file" }),
    ).resolves.toMatchObject({
      status: "imported",
      items: [{ fileName: "One.pdf" }],
      rejected: [],
    });
    expect(chooseMediaFiles).toHaveBeenCalledWith({ files: "one", kind: "file" });
    // The others are never read, so never stored.
    expect(session.importFile).toHaveBeenCalledTimes(1);
    expect(sendProgress).toHaveBeenLastCalledWith(OP, { done: 1, total: 1 });
  });

  it("refuses by name a file of the kind that isn't wanted, importing the rest (#2752)", async () => {
    const [prices = ""] = pdfsNamed("Prices.pdf");
    const photo = join(tempDir(), "Shop.jpg");
    writeFileSync(photo, heroPhoto());
    const { invoke } = setUp([prices, photo]);

    await expect(
      invoke(mediaChannels.choose, SESSION, OP, { files: "several", kind: "image" }),
    ).resolves.toMatchObject({
      status: "imported",
      items: [{ fileName: "Shop.jpg", kind: "image" }],
      rejected: [{ fileName: "Prices.pdf", reason: "not-image" }],
    });
    await expect(
      invoke(mediaChannels.choose, SESSION, OP, { files: "several", kind: "file" }),
    ).resolves.toMatchObject({
      status: "imported",
      items: [{ fileName: "Prices.pdf", kind: "file" }],
      rejected: [{ fileName: "Shop.jpg", reason: "not-file" }],
    });
  });

  it("tells the window how far the chosen files have come, from 0 once they're chosen (#2748)", async () => {
    const paths = pdfsNamed("One.pdf", "Two.pdf");
    const { invoke, sendProgress } = setUp(paths);

    await expect(invoke(mediaChannels.choose, SESSION, OP, ANY)).resolves.toMatchObject({
      status: "imported",
      items: [{ fileName: "One.pdf" }, { fileName: "Two.pdf" }],
    });
    expect(sendProgress.mock.calls).toEqual([
      [OP, { done: 0, total: 2 }],
      [OP, { done: 1, total: 2 }],
      [OP, { done: 2, total: 2 }],
    ]);
  });

  it("stops adding the chosen files at a cancel, and answers with those that came in (#2748)", async () => {
    const paths = pdfsNamed("One.pdf", "Two.pdf", "Three.pdf");
    const { invoke, session, sendProgress } = setUp(paths);
    // Cancelled as the first file is told done, as the notice's Cancel would be.
    sendProgress.mockImplementation((_id: string, progress: { done: number }) => {
      if (progress.done === 1) void invoke(mediaChannels.cancelImport, OP);
    });

    await expect(invoke(mediaChannels.choose, SESSION, OP, ANY)).resolves.toMatchObject({
      status: "imported",
      items: [{ fileName: "One.pdf" }],
      rejected: [],
    });
    expect(session.importFile).toHaveBeenCalledTimes(1);
  });

  it("stops nothing at another operation's cancel (A14)", async () => {
    const paths = pdfsNamed("One.pdf", "Two.pdf");
    const { invoke, sendProgress } = setUp(paths);
    sendProgress.mockImplementation((_id: string, progress: { done: number }) => {
      if (progress.done === 1) {
        void invoke(mediaChannels.cancelImport, "0d9e8f7a-6b5c-4d3e-8f2a-1b0c9d8e7f6a");
      }
    });

    await expect(invoke(mediaChannels.choose, SESSION, OP, ANY)).resolves.toMatchObject({
      status: "imported",
      items: [{ fileName: "One.pdf" }, { fileName: "Two.pdf" }],
    });
  });

  it("refuses a second choose under an id already under way, opening no second dialog", async () => {
    const { invoke, chooseMediaFiles } = setUp(undefined);
    let answer: (paths: readonly string[] | undefined) => void = () => undefined;
    chooseMediaFiles.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );

    const first = invoke(mediaChannels.choose, SESSION, OP, ANY);
    await expect(invoke(mediaChannels.choose, SESSION, OP, ANY)).resolves.toEqual({
      status: "canceled",
    });
    expect(chooseMediaFiles).toHaveBeenCalledTimes(1);
    answer(undefined);
    await expect(first).resolves.toEqual({ status: "canceled" });
  });

  it("imports dropped files by the paths the preload found, absolute ones only (R13b)", async () => {
    const dir = tempDir();
    const prices = join(dir, "Prices.pdf");
    writeFileSync(prices, pdf);
    const { invoke, session } = setUp(undefined);

    await expect(
      invoke(mediaInternalChannels.importPaths, SESSION, OP, [prices]),
    ).resolves.toMatchObject({
      status: "imported",
      items: [{ fileName: "Prices.pdf", kind: "file" }],
    });
    expect(session.importFile).toHaveBeenCalledWith(
      expect.any(String),
      "Prices.pdf",
      { path: prices },
      {
        signal: expect.any(AbortSignal),
      },
    );
    // Refused whole, and answered as a failure: nothing read.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    session.importFile.mockClear();
    await expect(
      invoke(mediaInternalChannels.importPaths, SESSION, OP, ["Prices.pdf"]),
    ).resolves.toEqual({
      status: "failed",
      reason: "unknown",
    });
    expect(session.importFile).not.toHaveBeenCalled();
    await expect(
      invoke(mediaInternalChannels.importPaths, "3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f", OP, [
        prices,
      ]),
    ).resolves.toEqual({ status: "failed", reason: "stale-session" });
  });

  it("does nothing when the user cancels, or without a site", async () => {
    const canceled = setUp(undefined);
    await expect(canceled.invoke(mediaChannels.choose, SESSION, OP, ANY)).resolves.toEqual({
      status: "canceled",
    });
    // Nothing was chosen: the window is told nothing, so shows nothing (#2748).
    expect(canceled.sendProgress).not.toHaveBeenCalled();
    await expect(setUp([]).invoke(mediaChannels.choose, SESSION, OP, ANY)).resolves.toEqual({
      status: "canceled",
    });

    const closed = setUp(["/nowhere.pdf"], false);
    await expect(closed.invoke(mediaChannels.choose, SESSION, OP, ANY)).resolves.toEqual({
      status: "failed",
      reason: "no-site",
    });
    expect(closed.chooseMediaFiles).not.toHaveBeenCalled();
  });

  it("lists a folder or a file that is gone as not taken, importing the rest, logging nothing", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const dir = tempDir();
    const prices = join(dir, "Prices.pdf");
    writeFileSync(prices, pdf);
    const folder = join(dir, "Photos");
    mkdirSync(folder);

    await expect(
      setUp([folder, join(dir, "Secret plans.pdf"), prices]).invoke(
        mediaChannels.choose,
        SESSION,
        OP,
        ANY,
      ),
    ).resolves.toMatchObject({
      status: "imported",
      items: [{ fileName: "Prices.pdf" }],
      rejected: [
        { fileName: "Photos", reason: "unsupported" },
        { fileName: "Secret plans.pdf", reason: "unsupported" },
      ],
    });
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });
});

describe("readAtMost", () => {
  it("reads a file to its end, but never past the limit", async () => {
    const path = join(tempDir(), "ten.bin");
    writeFileSync(path, new Uint8Array(10).fill(7));
    for (const [max, expected] of [
      [10, 10],
      [9, undefined],
    ] as const) {
      const handle = await open(path, "r");
      try {
        expect((await readAtMost(handle, max))?.byteLength).toBe(expected);
      } finally {
        await handle.close();
      }
    }
  });

  it("stops reading a file that keeps growing after its size was checked", async () => {
    // A file that never ends: each read fills the whole chunk.
    const read = vi.fn(async (buffer: Uint8Array) => ({ bytesRead: buffer.length, buffer }));

    expect(await readAtMost({ read } as never, 3 * 1024 * 1024)).toBeUndefined();
    // Three 1 MB chunks, then one more byte: never more than the limit plus one.
    expect(read.mock.calls.reduce((total, [buffer]) => total + buffer.length, 0)).toBe(
      3 * 1024 * 1024 + 1,
    );
  });
});

describe("mediaCallsFeature and a hand-off (R6)", () => {
  it("stores nothing in a site a hand-off opened while the Choose dialog was open", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const dir = tempDir();
    const prices = join(dir, "Prices.pdf");
    writeFileSync(prices, pdf);
    const project = sessionForTest();
    const opened = await project.create(join(dir, "Bakery.wforge"));
    if (opened.status !== "opened") throw new Error("not opened");
    // The dialog answers only once the hand-off below has opened another site.
    let choose: (paths: readonly string[]) => void = () => undefined;
    const chooseMediaFiles = () =>
      new Promise<readonly string[]>((resolve) => {
        choose = resolve;
      });
    const fake = fakeIpc();
    mediaCallsFeature({
      session: project,
      dialogs: { chooseMediaFiles },
      imports: createImports(() => undefined),
    }).register?.(fake.ipc, trustedSender);
    // Nothing reaches the file, whichever way the bytes would be stored.
    const store = vi.spyOn(ProjectStore.prototype, "putAsset");
    const write = vi.spyOn(SiteFileWriter.prototype, "putAll");
    const writeBlobs = vi.spyOn(SiteFileWriter.prototype, "putBlobs");

    const chosen = fake.invoke(mediaChannels.choose, opened.project.sessionId, OP, ANY);
    await project.create(join(dir, "Florist.wforge"));
    choose([prices]);

    await expect(chosen).resolves.toEqual({ status: "failed", reason: "stale-session" });
    expect(store).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    expect(writeBlobs).not.toHaveBeenCalled();
    await project.close();
    vi.restoreAllMocks();
  });
});
