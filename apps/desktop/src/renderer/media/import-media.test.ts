import type { MediaId, MediaMeta } from "@webforge/model";
import { describe, expect, it, vi } from "vitest";
import { MAX_MEDIA_BYTES } from "../../shared/ipc/media.js";
import type { MediaImportResult } from "../../shared/ipc-contract.js";
import { setFailureLog } from "../log.js";
import { PRICES as prices } from "../testing/fixtures.js";
import {
  type DroppedFileLike,
  importDrop,
  importDroppedFiles,
  importItems,
} from "./import-media.js";

/** A dropped file of `size` bytes that only says so; reading it gives a few bytes. */
function file(name: string, size: number): DroppedFileLike & { read: ReturnType<typeof vi.fn> } {
  const read = vi.fn(async () => new Uint8Array([1, 2, 3]).buffer);
  return { name, size, arrayBuffer: read, read };
}

const imported = (items: MediaMeta[] = []): MediaImportResult => ({
  status: "imported",
  items,
  rejected: [],
});

describe("importDroppedFiles", () => {
  it("sends files in requests of at most 100 MB, and doesn't read one over 50 MB", async () => {
    const half = MAX_MEDIA_BYTES / 2;
    const files = [
      file("a.jpg", MAX_MEDIA_BYTES),
      file("b.jpg", half),
      file("c.jpg", half + 1),
      file("huge.jpg", MAX_MEDIA_BYTES + 1),
      file("d.pdf", 10),
    ];
    const media = {
      import: vi.fn(async (_session: string, sent: readonly { fileName: string }[]) =>
        imported(sent.map((one) => ({ ...prices, id: one.fileName as MediaId }))),
      ),
    };

    // Part of a large drop, whose requests take many files each.
    const result = await importDroppedFiles(files, media, {}, { done: 0, total: 1000 });

    expect(media.import.mock.calls.map(([, sent]) => sent.map((one) => one.fileName))).toEqual([
      ["a.jpg", "b.jpg"],
      ["c.jpg", "d.pdf"],
    ]);
    expect(files[3]?.read).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      status: "imported",
      items: [{ id: "a.jpg" }, { id: "b.jpg" }, { id: "c.jpg" }, { id: "d.pdf" }],
      rejected: [{ fileName: "huge.jpg", reason: "too-large" }],
    });
  });

  it("sends at most 50 files at a time, and stops at a failed request", async () => {
    const files = Array.from({ length: 51 }, (_, index) => file(`${index}.png`, 1));
    const media = {
      import: vi
        .fn<() => Promise<MediaImportResult>>()
        .mockResolvedValueOnce({ status: "failed", reason: "read-only" }),
    };

    await expect(importDroppedFiles(files, media)).resolves.toEqual({
      status: "failed",
      reason: "read-only",
    });
    expect(media.import).toHaveBeenCalledTimes(1);
  });
});

describe("importDroppedFiles, unreadable entries", () => {
  it("lists a dropped folder as not added, and still imports the rest", async () => {
    const folder = file("Photos", 0);
    folder.read.mockRejectedValue(new Error("NotFoundError"));
    const media = { import: vi.fn(async () => imported([prices])) };

    await expect(importDroppedFiles([folder, file("prices.pdf", 10)], media)).resolves.toEqual({
      status: "imported",
      items: [prices],
      rejected: [{ fileName: "Photos", reason: "unsupported" }],
    });
    expect(media.import).toHaveBeenCalledWith(expect.any(String), [
      { fileName: "prices.pdf", data: new Uint8Array([1, 2, 3]) },
    ]);
    await expect(importDroppedFiles([folder], media)).resolves.toMatchObject({ items: [] });
    expect(media.import).toHaveBeenCalledTimes(1);
  });
});

describe("importItems", () => {
  it("returns what was imported and says what wasn't", async () => {
    const notify = vi.fn();

    const added = await importItems(
      async () => ({
        status: "imported",
        items: [prices],
        rejected: [
          { fileName: "logo.gif", reason: "unsupported" },
          { fileName: "poster.png", reason: "too-large" },
          { fileName: "notes.txt", reason: "not-text" },
        ],
      }),
      notify,
    );

    expect(added).toEqual([prices]);
    expect(notify.mock.calls).toEqual([
      ["logo.gif isn't an image or document Media takes, so it wasn't added."],
      ["poster.png is too large. Media takes files up to 50 MB and images up to 50 megapixels."],
      ["notes.txt isn't plain text, so it wasn't added. It may be another kind of file renamed."],
    ]);
  });

  it("says why nothing was imported, and stays quiet when the user cancels", async () => {
    const notify = vi.fn();

    await expect(
      importItems(async () => ({ status: "failed", reason: "read-only" }), notify),
    ).resolves.toEqual([]);
    await importItems(async () => {
      throw new Error("IPC gone");
    }, notify);
    await importItems(async () => ({ status: "canceled" }), notify);

    expect(notify.mock.calls).toEqual([
      ["This site is read-only, so nothing can be added to it."],
      ["Webforge couldn't add the files."],
    ]);
  });

  it("logs an import that failed by the error's code (R12)", async () => {
    const failures = vi.fn(async () => null);
    setFailureLog(failures);

    await importItems(async () => {
      throw new TypeError("Cannot read '/home/ana/photo.jpg'");
    }, vi.fn());

    expect(failures).toHaveBeenCalledExactlyOnceWith("media.import", "TypeError");
    setFailureLog(undefined);
  });
});

describe("importDrop (R13b)", () => {
  /** Files as the drop gives them; the test only reads their names. */
  const dropped = (...names: string[]) => names.map((name) => file(name, 1) as unknown as File);

  it("imports files with paths in the main process, and sends only the rest as bytes", async () => {
    const files = dropped("a.jpg", "from-page.png", "b.pdf");
    const media = {
      // A file from a web page has no path.
      importFiles: vi.fn(async (_session: string, sent: readonly File[]) =>
        sent[0]?.name === "from-page.png"
          ? { result: imported(), withoutPath: [0] }
          : { result: imported([{ ...prices, id: sent[0]?.name as MediaId }]), withoutPath: [] },
      ),
      import: vi.fn(async (_session: string, _sent: readonly { fileName: string }[]) =>
        imported([{ ...prices, id: "page" as MediaId }]),
      ),
    };

    const result = await importDrop(files, media);

    // A small drop goes a file at a time, so its count moves with each (#1745).
    expect(media.importFiles.mock.calls.map(([, sent]) => sent)).toEqual([
      [files[0]],
      [files[1]],
      [files[2]],
    ]);
    expect(media.import.mock.calls.map(([, sent]) => sent.map((one) => one.fileName))).toEqual([
      ["from-page.png"],
    ]);
    expect(result).toMatchObject({
      status: "imported",
      items: [{ id: "a.jpg" }, { id: "b.pdf" }, { id: "page" }],
    });
  });

  it("sends nothing as bytes when every file has a path, and stops at a failed import", async () => {
    const media = {
      importFiles: vi.fn(async () => ({ result: imported(), withoutPath: [] })),
      import: vi.fn(async () => imported()),
    };
    await importDrop(dropped("a.jpg"), media);
    expect(media.import).not.toHaveBeenCalled();

    media.importFiles.mockResolvedValueOnce({
      result: { status: "failed", reason: "read-only" },
      withoutPath: [],
    });
    await expect(importDrop(dropped("a.jpg"), media)).resolves.toEqual({
      status: "failed",
      reason: "read-only",
    });
  });

  it("asks about a drop in some 20 requests, at most 50 files each (#1745)", async () => {
    const media = {
      importFiles: vi.fn(async (_session: string, _sent: readonly File[]) => ({
        result: imported(),
        withoutPath: [] as number[],
      })),
      import: vi.fn(async () => imported()),
    };

    const many = (count: number) =>
      dropped(...Array.from({ length: count }, (_, index) => `${index}.png`));
    const sizes = () => media.importFiles.mock.calls.map(([, sent]) => sent.length);

    await importDrop(many(200), media);
    expect(sizes()).toEqual(Array.from({ length: 20 }, () => 10));
    media.importFiles.mockClear();
    await importDrop(many(1001), media);
    expect(sizes()).toEqual([...Array.from({ length: 20 }, () => 50), 1]);
  });

  it("counts the files in as it goes, those sent as bytes too (#1745)", async () => {
    const files = dropped("a.jpg", "from-page.png", "b.pdf");
    const media = {
      importFiles: vi.fn(async (_session: string, sent: readonly File[]) => ({
        result: imported(),
        withoutPath: sent[0]?.name === "from-page.png" ? [0] : [],
      })),
      import: vi.fn(async () => imported()),
    };
    const onProgress = vi.fn();

    await importDrop(files, media, { onProgress });

    // The one from a web page counts once it's sent, last.
    expect(onProgress.mock.calls.map(([progress]) => progress)).toEqual([
      { done: 1, total: 3 },
      { done: 1, total: 3 },
      { done: 2, total: 3 },
      { done: 3, total: 3 },
    ]);
  });

  it("stops before the next request once asked, keeping what came in (#1745)", async () => {
    const stop = new AbortController();
    const files = dropped("a.jpg", "b.jpg", "c.jpg");
    const media = {
      importFiles: vi.fn(async (_session: string, sent: readonly File[]) => {
        // Cancel pressed while the first is going in.
        stop.abort();
        return { result: imported([{ ...prices, id: sent[0]?.name as MediaId }]), withoutPath: [] };
      }),
      import: vi.fn(async () => imported()),
    };

    const result = await importDrop(files, media, { signal: stop.signal });

    expect(media.importFiles).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ status: "imported", items: [{ id: "a.jpg" }] });
  });
});
