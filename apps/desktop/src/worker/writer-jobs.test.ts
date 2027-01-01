import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, truncateSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import {
  heicHeader,
  heifBrands,
  pngHeader,
  testSite,
  webpExtended,
  webpOf,
  webpPicture,
} from "@webforge/model/testing";
import { fileIdentity, ProjectStore, VacuumFailedError } from "@webforge/storage";
import { heroPhoto } from "@webforge/test-utils";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { describe, expect, it, vi } from "vitest";
import { MAX_MEDIA_BYTES } from "../shared/ipc/media.js";
import { createWriterJobs, type WriterHandlers, writerHandlers } from "./writer-jobs.js";

// The storage writer's two steps (R13b): preparing reads, checks and hashes a file without
// touching the site; storing writes what was prepared.

const tempDir = tempDirFactory("webforge-writer-jobs-");

/** A New Site's site, as `build-site` is sent it. */
const site = testSite();

/** A writer that records what it is asked to store. */
function recordingWriter() {
  const putAll = vi.fn((assets: readonly { readonly hash?: string }[]) =>
    assets.map(({ hash }) => hash ?? ""),
  );
  const putBlobs = vi.fn((blobs: readonly unknown[]) => blobs.map(() => "b".repeat(64)));
  const cleanUp = vi.fn(() => ({ blobs: 1, bytes: 10, assets: 0, vacuumed: false, freedBytes: 0 }));
  const close = vi.fn();
  return {
    putAll,
    putBlobs,
    cleanUp,
    close,
    open: vi.fn(() => ({ putAll, putBlobs, cleanUp, close })),
  };
}

/** A file over Media's size limit, which starts with `start`. */
const large = (name: string, start: Uint8Array) => {
  const path = join(tempDir(), name);
  writeFileSync(path, start);
  truncateSync(path, MAX_MEDIA_BYTES + 1);
  return { path };
};

describe("createWriterJobs", () => {
  it("prepares without opening the site, then stores the prepared bytes with their hash", async () => {
    const writer = recordingWriter();
    const jobs = createWriterJobs(writer.open);
    const photo = join(tempDir(), "shop.jpg");
    writeFileSync(photo, heroPhoto());

    const prepared = await jobs.prepare(7, "shop.jpg", { path: photo });

    expect(prepared).toMatchObject({ status: "prepared", token: 7, media: { kind: "image" } });
    expect(writer.open).not.toHaveBeenCalled();
    const target = { sitePath: "site.wforge", mediaId: "shop", originalName: "shop.jpg" };
    const hash = prepared.status === "prepared" ? prepared.hash : "";
    expect(jobs.store(7, target)).toEqual({ status: "stored", hashes: [hash] });
    expect(writer.open).toHaveBeenCalledWith("site.wforge");
    expect(writer.putAll).toHaveBeenCalledWith([
      {
        asset: expect.objectContaining({
          mediaId: "shop",
          mime: "image/jpeg",
          originalName: "shop.jpg",
        }),
        hash: prepared.status === "prepared" ? prepared.hash : "",
      },
    ]);
    // Stored once: the bytes are gone.
    expect(jobs.store(7, target)).toEqual({ status: "failed" });
  });

  it("builds a New Site file whole, its images in their order, and answers its steps (#2614)", async () => {
    const jobs = createWriterJobs(recordingWriter().open);
    const shop = await jobs.prepare(1, "shop.jpg", { data: heroPhoto() });
    await jobs.prepare(2, "oven.jpg", { data: heroPhoto() });
    const hash = shop.status === "prepared" ? shop.hash : "";
    const sitePath = join(tempDir(), "Bakery.wforge");
    const items = [
      { prepared: 2, mediaId: "oven", originalName: "oven.jpg" },
      { prepared: 1, mediaId: "shop", originalName: "shop.jpg" },
    ];

    const built = jobs.buildSite({ sitePath, name: "Bakery", site, items });

    expect(built).toEqual({
      status: "built",
      steps: [
        "make the file",
        "store the images",
        "save the site",
        "flush the new file",
        "move into place",
      ].map((step) => ({ step, ms: expect.any(Number), at: expect.any(Number) })),
      // Taken before it was moved into place, which leaves it as it was, on every system (#3162).
      file: fileIdentity(sitePath),
    });
    expect(fileIdentity(sitePath)).toBeDefined();
    const store = ProjectStore.open(sitePath);
    try {
      expect(store.info.name).toBe("Bakery");
      expect(store.readSite()).toEqual(site);
      expect(store.listAssets().map((asset) => [asset.mediaId, asset.hash])).toEqual([
        ["oven", hash],
        ["shop", hash],
      ]);
    } finally {
      store.close();
    }
    // Used up: built once.
    const again = join(tempDir(), "Again.wforge");
    expect(jobs.buildSite({ sitePath: again, name: "Bakery", site, items })).toEqual({
      status: "failed",
    });
    expect(existsSync(again)).toBe(false);
  });

  it("builds nothing when an image wasn't prepared, using the rest up (#2614)", async () => {
    const jobs = createWriterJobs(recordingWriter().open);
    await jobs.prepare(1, "shop.jpg", { data: heroPhoto() });
    const dir = tempDir();
    const sitePath = join(dir, "Bakery.wforge");
    const missing = [
      { prepared: 1, mediaId: "shop", originalName: "shop.jpg" },
      { prepared: 9, mediaId: "oven", originalName: "oven.jpg" },
    ];

    expect(jobs.buildSite({ sitePath, name: "Bakery", site, items: missing })).toEqual({
      status: "failed",
    });
    expect(readdirSync(dir)).toEqual([]);
    // The one that was prepared is gone too: nothing waits on it.
    expect(jobs.store(1, { sitePath, mediaId: "shop", originalName: "shop.jpg" })).toEqual({
      status: "failed",
    });
  });

  it("answers a build that fails with its error's code only, and leaves no file (#2614)", () => {
    const full = Object.assign(new Error(`ENOSPC: no space left on device, write 'C:\\Sites'`), {
      code: "ENOSPC",
    });
    const jobs = createWriterJobs(recordingWriter().open, (step, run) => {
      if (step === "flush the new file") throw full;
      return run();
    });
    const dir = tempDir();

    expect(
      jobs.buildSite({ sitePath: join(dir, "Bakery.wforge"), name: "Bakery", site, items: [] }),
    ).toEqual({ status: "failed", code: "Error ENOSPC" });
    expect(readdirSync(dir)).toEqual([]);
  });

  it("stores none of a store's bytes when the writer fails, and closes it", async () => {
    const writer = recordingWriter();
    const jobs = createWriterJobs(writer.open);
    await jobs.prepare(3, "shop.jpg", { data: heroPhoto() });
    writer.putAll.mockImplementationOnce(() => {
      throw new Error("disk full");
    });
    expect(
      jobs.store(3, { sitePath: "site.wforge", mediaId: "shop", originalName: "shop.jpg" }),
    ).toEqual({ status: "failed" });
    expect(writer.close).toHaveBeenCalledOnce();
  });

  it("forgets what it discards, and stores nothing it didn't prepare", async () => {
    const writer = recordingWriter();
    const jobs = createWriterJobs(writer.open);
    await jobs.prepare(1, "shop.jpg", { data: heroPhoto() });

    jobs.discard(1);

    const target = { sitePath: "site.wforge", mediaId: "shop", originalName: "shop.jpg" };
    expect(jobs.store(1, target)).toEqual({ status: "failed" });
    expect(jobs.store(2, target)).toEqual({ status: "failed" });
    expect(writer.open).not.toHaveBeenCalled();
  });

  it("stores files and cleans up through a writer it closes, and says when that fails (#664)", () => {
    const writer = recordingWriter();
    const jobs = createWriterJobs(writer.open);
    const blobs = [{ data: new Uint8Array([1]), mime: "image/png" }];
    const asset = { mediaId: "pasted", originalName: "a.png" };

    expect(jobs.putBlobs("site.wforge", blobs, asset)).toEqual({
      status: "put",
      hashes: ["b".repeat(64)],
    });
    expect(writer.putBlobs).toHaveBeenCalledWith(blobs, asset);
    expect(jobs.cleanUp("site.wforge")).toEqual({
      status: "cleaned",
      blobs: 1,
      bytes: 10,
      assets: 0,
      vacuumed: false,
      freedBytes: 0,
    });
    jobs.cleanUp("site.wforge", { keep: ["e".repeat(64)], vacuum: "always" });
    expect(writer.cleanUp).toHaveBeenLastCalledWith({ keep: ["e".repeat(64)], vacuum: "always" });
    expect(writer.close).toHaveBeenCalledTimes(3);

    writer.cleanUp.mockImplementationOnce(() => {
      throw new Error("disk full");
    });
    expect(jobs.cleanUp("site.wforge")).toEqual({ status: "failed" });
    expect(writer.close).toHaveBeenCalledTimes(4);
    // A VACUUM that failed after the collection committed says the collection did (#2255).
    writer.cleanUp.mockImplementationOnce(() => {
      throw new VacuumFailedError({ cause: new Error("disk full") });
    });
    expect(jobs.cleanUp("site.wforge")).toEqual({ status: "failed", collected: true });
    expect(writer.close).toHaveBeenCalledTimes(5);
    const unopenable = createWriterJobs(() => {
      throw new Error("gone");
    });
    expect(unopenable.putBlobs("site.wforge", blobs)).toEqual({ status: "failed" });
  });

  it("refuses what isn't text for being no image, where only an image will do (#2752)", async () => {
    const jobs = createWriterJobs(recordingWriter().open);
    const data = new Uint8Array([0x4d, 0x5a, 0, 1, 2, 3]);

    expect(await jobs.prepare(1, "notes.txt", { data }, "image")).toEqual({
      status: "rejected",
      reason: "not-image",
    });
    // Saving it as plain text helps where a file is wanted, or either.
    for (const kind of ["file", undefined] as const) {
      expect(await jobs.prepare(2, "notes.txt", { data }, kind)).toEqual({
        status: "rejected",
        reason: "not-text",
      });
    }
  });

  it("gives a picture a site can't use back to be converted, and refuses what can't be (#2861)", async () => {
    const jobs = createWriterJobs(recordingWriter().open);
    const prepare = (data: Uint8Array, kind?: "image" | "file") =>
      jobs.prepare(1, "banner.webp", { data }, kind);
    const webp = webpOf(webpPicture(800, 600));

    expect(await prepare(webp)).toEqual({
      status: "convert",
      data: webp,
      to: {
        mimeType: "image/jpeg",
        width: 800,
        height: 600,
        orientation: 1,
        why: { type: true },
      },
    });
    expect(await prepare(webp, "image")).toMatchObject({ status: "convert" });
    // Where only a document will do, nothing is converted for it first.
    expect(await prepare(webp, "file")).toEqual({ status: "rejected", reason: "not-file" });
    expect(await prepare(pngHeader(640, 20_000))).toMatchObject({
      status: "convert",
      to: { mimeType: "image/png", width: 524, height: 16_375 },
    });
    expect(await prepare(pngHeader(20_000, 10_001))).toEqual({
      status: "rejected",
      reason: "too-large",
    });
    expect(await prepare(webpOf(webpExtended(80, 60, 0x02)))).toEqual({
      status: "rejected",
      reason: "animated",
    });
    expect(await prepare(webpOf())).toEqual({ status: "rejected", reason: "unreadable" });
  });

  it("says a file over the size limit is of the other kind, when it is (#2861)", async () => {
    const jobs = createWriterJobs(recordingWriter().open);
    const photo = large("shop.jpg", heroPhoto());
    const prices = large("prices.pdf", new TextEncoder().encode("%PDF-1.7"));
    const reasonFor = async (source: { path: string }, kind?: "image" | "file") => {
      const answer = await jobs.prepare(1, basename(source.path), source, kind);
      return answer.status === "rejected" ? answer.reason : answer.status;
    };

    expect(await reasonFor(prices, "image")).toBe("not-image");
    expect(await reasonFor(photo, "file")).toBe("not-file");
    // Of the kind wanted, or where either can go, made smaller it would do.
    expect(await reasonFor(photo, "image")).toBe("too-large");
    expect(await reasonFor(prices, "file")).toBe("too-large");
    expect(await reasonFor(photo)).toBe("too-large");
    expect(await reasonFor(prices)).toBe("too-large");
  });

  it("refuses a HEIC as one, by its bytes and not its name (#2964)", async () => {
    const jobs = createWriterJobs(recordingWriter().open);
    const reasonFor = async (name: string, data: Uint8Array, kind?: "image" | "file") => {
      const answer = await jobs.prepare(1, name, { data }, kind);
      return answer.status === "rejected" ? answer.reason : answer.status;
    };

    expect(await reasonFor("IMG_1234.heic", heicHeader())).toBe("heic");
    expect(await reasonFor("IMG_1234.heic", heicHeader(), "image")).toBe("heic");
    // Saved as a JPEG, it still couldn't take a document's place.
    expect(await reasonFor("IMG_1234.heic", heicHeader(), "file")).toBe("not-file");
    expect(await reasonFor("IMG_1234.jpg", heicHeader())).toBe("heic");
    expect(await reasonFor("IMG_1234.heic", heroPhoto())).toBe("prepared");
    expect(await reasonFor("notes.heic", new TextEncoder().encode("Ring the baker"))).toBe(
      "unsupported",
    );
  });

  it("says a HEIC over the size limit is one, from its start alone (#2964)", async () => {
    const jobs = createWriterJobs(recordingWriter().open);
    const reasonFor = async (start: Uint8Array, kind?: "image" | "file") => {
      const answer = await jobs.prepare(1, "IMG_1234.heic", large("IMG_1234.heic", start), kind);
      return answer.status === "rejected" ? answer.reason : answer.status;
    };

    // Smaller, it would only be refused again for what it is.
    expect(await reasonFor(heicHeader())).toBe("heic");
    expect(await reasonFor(heicHeader(), "image")).toBe("heic");
    expect(await reasonFor(heicHeader(), "file")).toBe("not-file");
    // Its last brand in what's read says so, in a first box that goes on past it.
    const others = Array.from({ length: 11 }, () => "miaf");
    expect(await reasonFor(heifBrands("mif1", ...others, "heic", ...others))).toBe("heic");
  });

  it("skips a folder, and a file that is gone", async () => {
    const jobs = createWriterJobs(recordingWriter().open);
    const folder = join(tempDir(), "Photos");
    mkdirSync(folder);

    expect(await jobs.prepare(1, "Photos", { path: folder })).toEqual({ status: "skipped" });
    expect(await jobs.prepare(2, "gone.jpg", { path: join(folder, "gone.jpg") })).toEqual({
      status: "skipped",
    });
  });

  it.skipIf(process.platform === "win32")(
    "skips a pipe without waiting for something to write to it",
    async () => {
      const pipe = join(tempDir(), "photo.jpg");
      execFileSync("mkfifo", [pipe]);
      const jobs = createWriterJobs(recordingWriter().open);

      // Opening it to read would wait for a writer that never comes.
      expect(await jobs.prepare(1, "photo.jpg", { path: pipe })).toEqual({ status: "skipped" });
    },
  );

  it("does each job of the protocol through its handler, by kind (#1989)", async () => {
    const writer = recordingWriter();
    const handlers = writerHandlers(createWriterJobs(writer.open));

    const prepared = await handlers.prepare(
      { fileName: "shop.jpg", source: { data: heroPhoto() } },
      4,
    );
    expect(prepared).toMatchObject({ status: "prepared", token: 4 });
    const target = { sitePath: "site.wforge", mediaId: "shop", originalName: "shop.jpg" };
    expect(handlers.store({ prepared: 4, ...target }, 5)).toMatchObject({ status: "stored" });
    const blobs = [{ data: new Uint8Array([1]), mime: "image/png" }];
    expect(handlers["put-blobs"]({ sitePath: "site.wforge", blobs }, 6)).toEqual({
      status: "put",
      hashes: ["b".repeat(64)],
    });
    // Its options as the request gives them, with nothing in between.
    handlers["clean-up"]({ sitePath: "site.wforge", vacuum: "always" }, 7);
    expect(writer.cleanUp).toHaveBeenLastCalledWith({ vacuum: "always" });
    const sitePath = join(tempDir(), "Bakery.wforge");
    expect(handlers["build-site"]({ sitePath, name: "Bakery", site, items: [] }, 8)).toMatchObject({
      status: "built",
    });
  });

  it("takes for each kind only a handler that answers its outcome (#1989)", () => {
    // Never run: what matters is that these lines don't typecheck.
    const misuse = (): Partial<WriterHandlers> => ({
      // @ts-expect-error a put's answer to a store
      store: () => ({ status: "put", hashes: [] }),
      // @ts-expect-error a clean-up's answer to a prepare
      prepare: async () => ({
        status: "cleaned",
        blobs: 0,
        bytes: 0,
        assets: 0,
        vacuumed: false,
        freedBytes: 0,
      }),
      // @ts-expect-error a prepared import's answer to put-blobs
      "put-blobs": () => ({ status: "skipped" }),
    });

    expect(misuse).toBeTypeOf("function");
  });
});
