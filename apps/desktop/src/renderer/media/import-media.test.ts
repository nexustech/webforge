import { t } from "@webforge/i18n";
import type { MediaId, MediaMeta } from "@webforge/model";
import { describe, expect, it, vi } from "vitest";
import { type ChangedImage, MAX_MEDIA_BYTES } from "../../shared/ipc/media.js";
import type { MediaImportResult } from "../../shared/ipc-contract.js";
import { setFailureLog } from "../log.js";
import { PRICES as prices } from "../testing/fixtures.js";
import { chooseAndImport } from "./choose-media.js";
import {
  changedMessage,
  type DroppedFileLike,
  importDrop,
  importDroppedFiles,
  importOutcome,
  quarterly,
  tellImport,
} from "./import-media.js";

/** A dropped file of `size` bytes that only says so; reading it gives a few bytes. */
function file(name: string, size: number): DroppedFileLike & { read: ReturnType<typeof vi.fn> } {
  const read = vi.fn(async () => new Uint8Array([1, 2, 3]).buffer);
  return { name, size, arrayBuffer: read, read };
}

const imported = (items: MediaMeta[] = [], changed?: ChangedImage[]): MediaImportResult => ({
  status: "imported",
  items,
  rejected: [],
  ...(changed === undefined ? {} : { changed }),
});

/** A picture changed `how` as it was added. */
const change = (fileName: string, how: Partial<ChangedImage>): ChangedImage => ({
  id: fileName,
  fileName,
  ...how,
});

/** Files as the drop gives them; the test only reads their names. */
const dropped = (...names: string[]) => names.map((name) => file(name, 1) as unknown as File);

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
      import: vi.fn(
        async (_session: string, _operation: string, sent: readonly { fileName: string }[]) =>
          imported(sent.map((one) => ({ ...prices, id: one.fileName as MediaId }))),
      ),
    };

    // Part of a large drop, whose requests take many files each.
    const result = await importDroppedFiles(files, media, {}, { done: 0, total: 1000 });

    expect(media.import.mock.calls.map(([, , sent]) => sent.map((one) => one.fileName))).toEqual([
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
    expect(media.import).toHaveBeenCalledWith(expect.any(String), expect.any(String), [
      { fileName: "prices.pdf", data: new Uint8Array([1, 2, 3]) },
    ]);
    await expect(importDroppedFiles([folder], media)).resolves.toMatchObject({ items: [] });
    expect(media.import).toHaveBeenCalledTimes(1);
  });
});

describe("importOutcome", () => {
  it("returns what was imported and says what wasn't", async () => {
    const notify = vi.fn();

    const { items: added } = await importOutcome(
      async () => ({
        status: "imported",
        items: [prices],
        rejected: [
          { fileName: "logo.gif", reason: "unsupported" },
          { fileName: "poster.png", reason: "too-large" },
          { fileName: "notes.txt", reason: "not-text" },
          { fileName: "menu.pdf", reason: "not-image" },
          { fileName: "shop.jpg", reason: "not-file" },
        ],
      }),
      notify,
    );

    expect(added).toEqual([prices]);
    expect(notify.mock.calls.map(([message]) => message)).toEqual([
      "“logo.gif” isn't an image or file Media takes, so it wasn't added. Save it as JPEG, PNG, WebP, PDF or an Office file, then add it again.",
      "“poster.png” is too large. Media takes files up to 50 MB and images up to 200 megapixels. Make it smaller or crop it, then add it again.",
      "“notes.txt” isn't plain text, so it wasn't added. It may be another kind of file renamed. Open it in the program that made it, and save it as plain text.",
      "“menu.pdf” isn't an image, so it wasn't added. Choose a JPEG, PNG or WebP image.",
      "“shop.jpg” is an image, so it can't replace this file. Choose a PDF, an Office file or a text file.",
    ]);
    // Long enough to read what to do about each.
    expect(new Set(notify.mock.calls.map(([, options]) => options?.duration))).toEqual(
      new Set([10_000]),
    );
  });

  it("says why nothing was imported, and stays quiet when the user cancels", async () => {
    const notify = vi.fn();

    await expect(
      importOutcome(async () => ({ status: "failed", reason: "read-only" }), notify),
    ).resolves.toEqual({ items: [], changed: [], complete: false });
    await importOutcome(async () => {
      throw new Error("IPC gone");
    }, notify);
    await importOutcome(async () => ({ status: "canceled" }), notify);

    expect(notify.mock.calls.map(([message]) => message)).toEqual([
      "This site is read-only, so nothing can be added to it: update Webforge, then open the site again.",
      "Webforge couldn't add the files. Try again, or add them one at a time.",
    ]);
  });

  it("logs an import that failed by the error's code (R12)", async () => {
    const failures = vi.fn(async () => null);
    setFailureLog(failures);

    await importOutcome(async () => {
      throw new TypeError("Cannot read '/home/ana/photo.jpg'");
    }, vi.fn());

    expect(failures).toHaveBeenCalledExactlyOnceWith("media.import", "TypeError");
    setFailureLog(undefined);
  });
});

describe("chooseAndImport", () => {
  it.each([
    [
      "any",
      "“photo.jpg” isn't an image or file Media takes, so it wasn't added. Save it as JPEG, PNG, WebP, PDF or an Office file, then add it again.",
    ],
    [
      "image",
      "“photo.jpg” isn't an image Media takes, so it wasn't added. Save it as JPEG, PNG or WebP, then add it again.",
    ],
    [
      "file",
      "“photo.jpg” isn't a file Media takes, so it wasn't added. Save it as PDF or an Office file, then add it again.",
    ],
  ] as const)("names only what the dialog for %s takes (#2752)", async (kind, message) => {
    const notify = vi.fn();
    const media = {
      choose: async (): Promise<MediaImportResult> => ({
        status: "imported",
        items: [],
        rejected: [{ fileName: "photo.jpg", reason: "unsupported" }],
      }),
      cancelImport: async () => null,
      onImportProgress: () => () => undefined,
    };

    await chooseAndImport(media, notify, { files: "one", kind });

    expect(notify.mock.calls).toEqual([[message, { duration: 10_000 }]]);
  });
});

describe("importDrop (R13b)", () => {
  it("imports files with paths in the main process, and sends only the rest as bytes", async () => {
    const files = dropped("a.jpg", "from-page.png", "b.pdf");
    const media = {
      // A file from a web page has no path.
      importFiles: vi.fn(async (_session: string, _operation: string, sent: readonly File[]) =>
        sent[0]?.name === "from-page.png"
          ? { result: imported(), withoutPath: [0] }
          : { result: imported([{ ...prices, id: sent[0]?.name as MediaId }]), withoutPath: [] },
      ),
      import: vi.fn(
        async (_session: string, _operation: string, _sent: readonly { fileName: string }[]) =>
          imported([{ ...prices, id: "page" as MediaId }]),
      ),
    };

    const result = await importDrop(files, media);

    // A small drop goes a file at a time, so its count moves with each (#1745).
    expect(media.importFiles.mock.calls.map(([, , sent]) => sent)).toEqual([
      [files[0]],
      [files[1]],
      [files[2]],
    ]);
    expect(media.import.mock.calls.map(([, , sent]) => sent.map((one) => one.fileName))).toEqual([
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
      importFiles: vi.fn(async (_session: string, _operation: string, _sent: readonly File[]) => ({
        result: imported(),
        withoutPath: [] as number[],
      })),
      import: vi.fn(async () => imported()),
    };

    const many = (count: number) =>
      dropped(...Array.from({ length: count }, (_, index) => `${index}.png`));
    const sizes = () => media.importFiles.mock.calls.map(([, , sent]) => sent.length);

    await importDrop(many(200), media);
    expect(sizes()).toEqual(Array.from({ length: 20 }, () => 10));
    media.importFiles.mockClear();
    await importDrop(many(1001), media);
    expect(sizes()).toEqual([...Array.from({ length: 20 }, () => 50), 1]);
  });

  it("counts only the files that came in, those sent as bytes too (#1745)", async () => {
    const files = dropped("a.jpg", "from-page.png", "notes.html", "b.pdf");
    const media = {
      importFiles: vi.fn(async (_session: string, _operation: string, sent: readonly File[]) => {
        const name = sent[0]?.name ?? "";
        if (name === "from-page.png") return { result: imported(), withoutPath: [0] };
        if (name === "notes.html") {
          return {
            result: {
              status: "imported" as const,
              items: [],
              rejected: [{ fileName: name, reason: "unsupported" as const }],
            },
            withoutPath: [],
          };
        }
        return { result: imported([{ ...prices, id: name as MediaId }]), withoutPath: [] };
      }),
      import: vi.fn(async () => imported([{ ...prices, id: "page" as MediaId }])),
    };
    const onProgress = vi.fn();

    const result = await importDrop(files, media, { onProgress });

    // The one refused never counts, so the count ends where the result does: 3 of 4.
    expect(onProgress.mock.calls.map(([progress]) => progress)).toEqual([
      { done: 1, total: 4 },
      { done: 1, total: 4 },
      { done: 1, total: 4 },
      { done: 2, total: 4 },
      { done: 3, total: 4 },
    ]);
    expect(result).toMatchObject({ status: "imported", items: [{}, {}, {}] });
  });

  it("keeps what came in when a later request can't be made at all (#3138)", async () => {
    const files = dropped("a.jpg", "b.jpg");
    const media = {
      importFiles: vi
        .fn(async (): Promise<never> => Promise.reject(new Error("IPC failed")))
        .mockImplementationOnce(
          async () =>
            ({
              result: imported([{ ...prices, id: "a.jpg" as MediaId }]),
              withoutPath: [],
            }) as never,
        ),
      import: vi.fn(async () => imported()),
    };
    await expect(importDrop(files, media)).resolves.toEqual({
      status: "partly",
      items: [{ ...prices, id: "a.jpg" }],
      rejected: [],
      reason: "unknown",
    });
  });

  it("keeps what came in when a later request fails, and says why the rest didn't (#1745)", async () => {
    const files = dropped("a.jpg", "b.jpg", "c.jpg");
    const media = {
      importFiles: vi
        .fn(async (_session: string, _operation: string, sent: readonly File[]) => ({
          result: imported([{ ...prices, id: sent[0]?.name as MediaId }]),
          withoutPath: [] as number[],
        }))
        .mockImplementationOnce(async (_session, _operation, sent) => ({
          result: imported([{ ...prices, id: sent[0]?.name as MediaId }]),
          withoutPath: [],
        }))
        .mockImplementationOnce(async () => ({
          result: { status: "failed" as const, reason: "unknown" as const },
          withoutPath: [],
        })),
      import: vi.fn(async () => imported()),
    };

    const result = await importDrop(files, media);

    expect(result).toEqual({
      status: "partly",
      items: [{ ...prices, id: "a.jpg" }],
      rejected: [],
      reason: "unknown",
    });
    const notify = vi.fn();
    await expect(importOutcome(async () => result, notify)).resolves.toEqual({
      items: [{ ...prices, id: "a.jpg" }],
      changed: [],
      complete: false,
    });
    expect(notify).toHaveBeenCalledWith(
      "Webforge couldn't add the files. Try again, or add them one at a time.",
      { duration: 10_000 },
    );
  });

  it("stops before the next request once asked, keeping what came in (#1745)", async () => {
    const stop = new AbortController();
    const files = dropped("a.jpg", "b.jpg", "c.jpg");
    const media = {
      importFiles: vi.fn(async (_session: string, _operation: string, sent: readonly File[]) => {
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

describe("importDroppedFiles, stopped (#1745)", () => {
  it("says nothing of a file too large that it never reached", async () => {
    const stop = new AbortController();
    const files = [file("a.jpg", 1), file("b.jpg", 1), file("huge.jpg", MAX_MEDIA_BYTES + 1)];
    const media = {
      import: vi.fn(
        async (_session: string, _operation: string, sent: readonly { fileName: string }[]) => {
          stop.abort();
          return imported(
            sent.map((one) => ({ ...prices, id: one.fileName as MediaId, fileName: one.fileName })),
          );
        },
      ),
    };

    const result = await importDroppedFiles(files, media, { signal: stop.signal });

    expect(media.import).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ status: "imported", items: [{ id: "a.jpg" }], rejected: [] });
  });

  it("sends nothing once stopped while a file was being read (#2861)", async () => {
    const stop = new AbortController();
    const read = Promise.withResolvers<ArrayBuffer>();
    const slow = { name: "a.webp", size: 1, arrayBuffer: () => read.promise };
    const media = { import: vi.fn(async () => imported()) };

    const importing = importDroppedFiles([slow], media, { signal: stop.signal });
    stop.abort();
    read.resolve(new ArrayBuffer(1));

    expect(await importing).toEqual({ status: "imported", items: [], rejected: [] });
    expect(media.import).not.toHaveBeenCalled();
  });

  it("knows where it stopped by each file's place, not its name, when two share one (#1788)", async () => {
    const stop = new AbortController();
    // The first photo.jpg goes, then it stops: the large file after it was never reached, even
    // though a later file has the same name as the one that went.
    const files = [
      file("photo.jpg", 1),
      file("huge.jpg", MAX_MEDIA_BYTES + 1),
      file("photo.jpg", 1),
    ];
    const media = {
      import: vi.fn(
        async (_session: string, _operation: string, sent: readonly { fileName: string }[]) => {
          stop.abort();
          return imported(
            sent.map((one) => ({ ...prices, id: one.fileName as MediaId, fileName: one.fileName })),
          );
        },
      ),
    };

    const result = await importDroppedFiles(files, media, { signal: stop.signal });

    expect(media.import).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ status: "imported", rejected: [] });
  });
});

describe("importDroppedFiles, two files with one name (#1788)", () => {
  it("says each too-large file on its own, though they share a name", async () => {
    const files = [
      file("video.mp4", MAX_MEDIA_BYTES + 1),
      file("notes.txt", 1),
      file("video.mp4", MAX_MEDIA_BYTES + 2),
    ];
    const media = { import: vi.fn(async () => imported()) };

    const result = await importDroppedFiles(files, media);

    expect(result).toMatchObject({
      status: "imported",
      rejected: [
        { fileName: "video.mp4", reason: "too-large" },
        { fileName: "video.mp4", reason: "too-large" },
      ],
    });
    expect(files[0]?.read).not.toHaveBeenCalled();
    expect(files[2]?.read).not.toHaveBeenCalled();
  });
});

describe("quarterly (#1745)", () => {
  it("says the count as it passes each quarter, or after two quiet seconds", () => {
    let now = 0;
    const report = vi.fn();
    const say = quarterly(report, () => now);

    for (const done of [1, 2, 3, 4, 5, 6]) say({ done, total: 20 });
    expect(report.mock.calls.map(([progress]) => progress.done)).toEqual([5]);
    now = 2_000;
    say({ done: 7, total: 20 });
    expect(report.mock.calls.map(([progress]) => progress.done)).toEqual([5, 7]);
    say({ done: 20, total: 20 });
    expect(report.mock.calls.map(([progress]) => progress.done)).toEqual([5, 7, 20]);
  });
});

describe("changedMessage (#2861)", () => {
  const type = "image/jpeg";

  it("says what became of one picture, and how to do better with a tall one", () => {
    expect(changedMessage(undefined)).toBeUndefined();
    expect(changedMessage([])).toBeUndefined();
    const says = (how: Partial<ChangedImage>) => changedMessage([change("shop.webp", how)]);
    expect(says({ size: "large" })).toBe("“shop.webp” was very large, so it was made smaller.");
    expect(says({ size: "tall" })).toBe(
      "“shop.webp” was too tall for a website, so it was made smaller. To keep it sharper, crop it in another program, then add it again.",
    );
    expect(says({ type })).toBe("“shop.webp” was converted to a JPEG.");
    expect(says({ type: "image/png" })).toBe("“shop.webp” was converted to a PNG.");
    expect(says({ type, size: "large" })).toBe(
      "“shop.webp” was converted to a JPEG and made smaller.",
    );
  });

  it("says several in one message, naming five of each at most", () => {
    expect(
      changedMessage([
        change("shop.jpg", { size: "large" }),
        change("page.png", { size: "tall" }),
        change("banner.webp", { type }),
        change("logo.webp", { type }),
      ]),
    ).toBe(
      "4 images were changed so your site can use them. Made smaller: “shop.jpg” and “page.png”. Converted: “banner.webp” and “logo.webp”. To keep a very tall one sharper, crop it in another program, then add it again.",
    );
    const eight = Array.from({ length: 8 }, (_, index) => change(`${index}.webp`, { type }));
    expect(changedMessage(eight)).toBe(
      "8 images were changed so your site can use them. Converted: “0.webp”, “1.webp”, “2.webp”, “3.webp”, “4.webp” and 3 more.",
    );
  });

  it("is said once for a whole drop, for ten seconds, its requests one operation", async () => {
    const operationId = "5f0c2b7a-1e3d-4c6b-9a8f-2d4e6f8a0b1c";
    const media = {
      importFiles: vi.fn(async (_session: string, _operation: string, sent: readonly File[]) => {
        const name = sent[0]?.name ?? "";
        return name === "from-page.webp"
          ? { result: imported(), withoutPath: [0] }
          : { result: imported([prices], [change(name, { type })]), withoutPath: [] };
      }),
      import: vi.fn(async () => imported([prices], [change("from-page.webp", { type })])),
    };
    const notify = vi.fn();

    const { changed } = await importOutcome(
      () => importDrop(dropped("a.webp", "from-page.webp", "b.webp"), media, { operationId }),
      notify,
    );

    expect(notify).toHaveBeenCalledExactlyOnceWith(
      "3 images were changed so your site can use them. Converted: “a.webp”, “b.webp” and “from-page.webp”.",
      { duration: 10_000 },
    );
    expect(changed).toHaveLength(3);
    expect(media.importFiles.mock.calls.map(([, id]) => id)).toEqual(Array(3).fill(operationId));
    expect(media.import).toHaveBeenCalledWith(expect.any(String), operationId, expect.any(Array));
  });

  it("lies behind what the same import left out, and stays once that has gone", async () => {
    const notify = vi.fn();
    const mixed = {
      ...imported([prices], [change("banner.webp", { type })]),
      rejected: [{ fileName: "party.webp", reason: "animated" as const }],
    };

    await importOutcome(async () => mixed, notify);

    // The last shown is in front.
    expect(notify.mock.calls).toEqual([
      ["“banner.webp” was converted to a JPEG.", { duration: 20_000 }],
      [
        "“party.webp” is an animated image, and Media takes still ones. Save it as a JPEG or PNG, then add it again.",
        { duration: 10_000 },
      ],
    ]);
  });
});

describe("tellImport, HEIC photos (#2964)", () => {
  const heic = (fileName: string) => ({ fileName, reason: "heic" as const });
  const options = {
    duration: 10_000,
    action: { label: "Show Me How", help: "media.heic" },
  };

  it("names one, says what to do, and offers Help", () => {
    const notify = vi.fn();

    tellImport({ status: "imported", items: [], rejected: [heic("IMG_1234.heic")] }, notify);

    expect(notify.mock.calls).toEqual([
      [
        "“IMG_1234.heic” is a HEIC photo, and Media can't use it. Save it as a JPEG, then add that.",
        options,
      ],
    ]);
  });

  /** What an import that left out ten HEIC photos, or did more, says: each message, and how long. */
  const told = (more: {
    readonly others?: boolean;
    readonly heic?: boolean;
    readonly changed?: boolean;
    readonly failed?: boolean;
  }) => {
    const notify = vi.fn();
    const photos = Array.from({ length: 10 }, (_, index) => heic(`IMG_${index}.heic`));
    const others = [
      { fileName: "party.webp", reason: "animated" as const },
      { fileName: "menu.txt", reason: "not-text" as const },
    ];
    const brought = {
      items: [prices],
      rejected: [
        ...(more.heic ? photos.slice(0, 5) : []),
        ...(more.others ? others : []),
        ...(more.heic ? photos.slice(5) : []),
      ],
      ...(more.changed ? { changed: [change("banner.webp", { type: "image/jpeg" })] } : {}),
    };
    tellImport(
      more.failed
        ? { status: "partly", ...brought, reason: "unknown" }
        : { status: "imported", ...brought },
      notify,
    );
    return notify.mock.calls;
  };
  const CHANGED = "“banner.webp” was converted to a JPEG.";
  const ANIMATED = expect.stringContaining("“party.webp” is an animated image");
  const NOT_TEXT = expect.stringContaining("“menu.txt” isn't plain text");
  const TEN =
    "10 HEIC photos weren't added, as Media can't use them. Save them as JPEGs, then add those.";
  const FAILED = t("site.media.failed.unknown");
  const { action } = options;

  it("says ten in one message, which alone has the button", () => {
    expect(told({ heic: true })).toEqual([[TEN, options]]);
  });

  // The last is in front, and only that one can be read: each stays 10 s after the one before it goes.
  it("keeps each notice up for as long again as what lies in front of it", () => {
    expect(told({ failed: true })).toEqual([[FAILED, { duration: 10_000 }]]);
    expect(told({ heic: true, failed: true })).toEqual([
      [TEN, { duration: 20_000, action }],
      [FAILED, { duration: 10_000 }],
    ]);
    expect(told({ others: true, heic: true })).toEqual([
      [ANIMATED, { duration: 20_000 }],
      [NOT_TEXT, { duration: 20_000 }],
      [TEN, options],
    ]);
    expect(told({ changed: true, heic: true })).toEqual([
      [CHANGED, { duration: 20_000 }],
      [TEN, options],
    ]);
    expect(told({ changed: true, others: true, heic: true, failed: true })).toEqual([
      [CHANGED, { duration: 40_000 }],
      [ANIMATED, { duration: 30_000 }],
      [NOT_TEXT, { duration: 30_000 }],
      [TEN, { duration: 20_000, action }],
      [FAILED, { duration: 10_000 }],
    ]);
  });
});
