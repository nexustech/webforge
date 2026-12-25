import { join } from "node:path";
import type { MediaId } from "@webforge/model";
import { pngHeader, webpOf, webpPicture } from "@webforge/model/testing";
import { ProjectStore } from "@webforge/storage";
import { heroPhoto } from "@webforge/test-utils";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectSession } from "../project-session.js";
import { scoped, sessionForTest } from "../project-session.test-helper.js";
import type { Pictures } from "../site/pictures.js";
import { importMediaFiles } from "./media-import.js";

const tempDir = tempDirFactory("webforge-media-import-");
const sessions: ProjectSession[] = [];
// Registered after tempDirFactory's hook, so it runs first: the files close before their folder goes.
afterEach(async () => {
  for (const session of sessions.splice(0)) await session.close();
});

async function openSession(): Promise<ProjectSession> {
  const session = sessionForTest();
  await session.create(join(tempDir(), "Bakery.wforge"));
  sessions.push(session);
  return session;
}

/** Ids in order, so the test can name them. */
function ids(...values: string[]) {
  const queue = [...values];
  return () => (queue.shift() ?? "spare") as MediaId;
}

const pdf = new TextEncoder().encode("%PDF-1.7\nprice list");

describe("importMediaFiles", () => {
  it("stores the originals byte for byte and describes them as Media items", async () => {
    const session = await openSession();
    const photo = heroPhoto();

    const result = await importMediaFiles(
      scoped(session),
      [
        { fileName: "Shop Front.JPG", data: photo },
        { fileName: "Prices.pdf", data: pdf },
      ],
      { createId: ids("photo", "prices") },
    );

    expect(result).toEqual({
      status: "imported",
      items: [
        {
          id: "photo",
          hash: expect.stringMatching(/^[0-9a-f]{64}$/),
          name: "shop-front",
          fileName: "Shop Front.JPG",
          kind: "image",
          mimeType: "image/jpeg",
          width: 1600,
          height: 1000,
          alt: "",
        },
        {
          id: "prices",
          hash: expect.stringMatching(/^[0-9a-f]{64}$/),
          name: "prices",
          fileName: "Prices.pdf",
          kind: "file",
          mimeType: "application/pdf",
          size: pdf.byteLength,
        },
      ],
      rejected: [],
    });
    if (result.status !== "imported") return;
    const [image, file] = result.items;
    expect(
      new Uint8Array((await scoped(session).readMedia(image?.hash ?? ""))?.data ?? []),
    ).toEqual(photo);
    expect(new Uint8Array((await scoped(session).readMedia(file?.hash ?? ""))?.data ?? [])).toEqual(
      pdf,
    );
  });

  it("gives files with the same name different names, and imports the same bytes twice", async () => {
    const session = await openSession();
    const photo = heroPhoto();

    const result = await importMediaFiles(
      scoped(session),
      [
        { fileName: "shop.jpg", data: photo },
        { fileName: "shop.jpg", data: photo },
      ],
      { createId: ids("one", "two") },
    );

    expect(
      result.status === "imported" && result.items.map((item) => [item.id, item.name]),
    ).toEqual([
      ["one", "shop"],
      ["two", "shop-2"],
    ]);
  });

  it("rejects files Media doesn't take and imports the rest", async () => {
    const session = await openSession();

    const result = await importMediaFiles(scoped(session), [
      { fileName: "logo.gif", data: new TextEncoder().encode("GIF89a") },
      { fileName: "photo.jpg", data: new TextEncoder().encode("not really a JPEG") },
      { fileName: "poster.png", data: undefined },
      { fileName: "huge.png", data: pngHeader(100_000, 100_000) },
      { fileName: "prices.pdf", data: pdf },
      // A program renamed as text: refused as not being text.
      { fileName: "notes.txt", data: new Uint8Array([0x4d, 0x5a, 0x90, 0x00]) },
    ]);

    expect(result).toMatchObject({
      status: "imported",
      items: [{ fileName: "prices.pdf" }],
      rejected: [
        { fileName: "logo.gif", reason: "unsupported" },
        { fileName: "photo.jpg", reason: "unsupported" },
        { fileName: "poster.png", reason: "too-large" },
        { fileName: "huge.png", reason: "too-large" },
        { fileName: "notes.txt", reason: "not-text" },
      ],
    });
  });

  it("tells how many files are done from 0, and a stop keeps what came in before it (#2748)", async () => {
    const session = await openSession();
    const photo = heroPhoto();
    const stop = new AbortController();
    const told: [number, number][] = [];

    const result = await importMediaFiles(
      scoped(session),
      [
        { fileName: "one.jpg", data: photo },
        { fileName: "two.pdf", data: pdf },
        { fileName: "three.pdf", data: pdf },
      ],
      {
        signal: stop.signal,
        onProgress: (done, total) => {
          told.push([done, total]);
          if (done === 2) stop.abort();
        },
      },
    );

    expect(told).toEqual([
      [0, 3],
      [1, 3],
      [2, 3],
    ]);
    expect(result).toMatchObject({
      status: "imported",
      items: [{ fileName: "one.jpg" }, { fileName: "two.pdf" }],
      rejected: [],
    });
  });

  it("counts only the files that came in, as a drop does (#2748)", async () => {
    const session = await openSession();
    const told: [number, number][] = [];

    const result = await importMediaFiles(
      scoped(session),
      [
        { fileName: "one.jpg", data: heroPhoto() },
        // Too large to read: left out, and not counted.
        { fileName: "big.pdf", data: undefined },
        { fileName: "two.pdf", data: pdf },
      ],
      { onProgress: (done, total) => told.push([done, total]) },
    );

    expect(told).toEqual([
      [0, 3],
      [1, 3],
      [1, 3],
      [2, 3],
    ]);
    expect(result).toMatchObject({
      status: "imported",
      items: [{ fileName: "one.jpg" }, { fileName: "two.pdf" }],
      rejected: [{ fileName: "big.pdf", reason: "too-large" }],
    });
  });

  it("says which pictures were made usable, and stops at a cancel while one is (#2861)", async () => {
    const stop = new AbortController();
    const webp = () => webpOf(webpPicture(800, 600));
    const session = sessionForTest(
      {},
      {
        pictures: {
          // The third is stopped, as Cancel closes the window.
          convert: vi
            .fn<Pictures["convert"]>()
            .mockResolvedValueOnce({ status: "failed", reason: "not-converted" })
            .mockResolvedValueOnce({ status: "made", data: new Uint8Array(pngHeader(524, 16_375)) })
            .mockImplementationOnce(async () => {
              stop.abort();
              return { status: "canceled" };
            }),
        },
      },
    );
    await session.create(join(tempDir(), "Bakery.wforge"));
    sessions.push(session);

    const result = await importMediaFiles(
      scoped(session),
      [
        { fileName: "banner.webp", data: webp() },
        { fileName: "page.png", data: pngHeader(640, 20_000) },
        { fileName: "stopped.webp", data: webp() },
        { fileName: "never.pdf", data: pdf },
      ],
      { createId: ids("banner", "page"), signal: stop.signal },
    );

    expect(result).toEqual({
      status: "imported",
      items: [expect.objectContaining({ id: "page", fileName: "page.png", width: 524 })],
      rejected: [{ fileName: "banner.webp", reason: "not-converted" }],
      changed: [{ id: "page", fileName: "page.png", size: "tall" }],
    });
  });

  it("fails without an open site", async () => {
    expect(
      await importMediaFiles(scoped(sessionForTest()), [{ fileName: "prices.pdf", data: pdf }]),
    ).toEqual({ status: "failed", reason: "no-site" });
  });
});

describe("ProjectSession.readMedia", () => {
  it("serves only Media files, never a site document or a missing blob", async () => {
    const path = join(tempDir(), "Documents.wforge");
    const writing = ProjectStore.create(path, { name: "Documents" });
    const hash = writing.putBlob(new TextEncoder().encode("{}"), "application/json");
    writing.close();
    const session = sessionForTest();
    sessions.push(session);
    await session.open(path);

    expect(await scoped(session).readMedia(hash)).toBeUndefined();
    expect(await scoped(session).readMedia("0".repeat(64))).toBeUndefined();
    expect(await scoped(sessionForTest()).readMedia("0".repeat(64))).toBeUndefined();
  });
});
