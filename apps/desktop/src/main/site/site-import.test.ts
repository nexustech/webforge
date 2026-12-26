import { join } from "node:path";
import { changedDocuments } from "@webforge/model";
import { pngHeader, testSite, webpOf, webpPicture } from "@webforge/model/testing";
import { tempDirFactory } from "@webforge/test-utils/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectSession } from "../project-session.js";
import { scoped, sessionForTest } from "../project-session.test-helper.js";
import type { Pictures } from "./pictures.js";

const tempDir = tempDirFactory("webforge-site-media-");
const WEBP = webpOf(webpPicture(800, 600));
const TALL = pngHeader(640, 20_000);
const sessions: ProjectSession[] = [];

afterEach(async () => {
  for (const session of sessions.splice(0)) await session.close();
});

/** An open site whose pictures `convert` makes usable. */
async function siteWith(convert: Pictures["convert"]) {
  const converting = vi.fn(convert);
  const dir = tempDir();
  const session = sessionForTest({}, { pictures: { convert: converting } });
  sessions.push(session);
  await session.create(join(dir, "Bakery.wforge"));
  return { session, site: scoped(session), converting, dir };
}

/** What the window would make of a picture: here a PNG header of the size asked for. */
const asAsked: Pictures["convert"] = async (_picture, { width, height }) => ({
  status: "made",
  data: new Uint8Array(pngHeader(width, height)),
});

describe("importing a picture a site can't use (#2861)", () => {
  it("stores what it was made into, by a name that says what it is now", async () => {
    const { site, converting } = await siteWith(asAsked);
    const logo = webpOf(webpPicture(300, 200, { lossless: true }));

    const stored = await site.importFile("logo", "Our Logo.WEBP", { data: new Uint8Array(logo) });

    expect(converting).toHaveBeenCalledExactlyOnceWith(
      logo,
      expect.objectContaining({ mimeType: "image/png", width: 300, height: 200 }),
      undefined,
    );
    expect(stored).toMatchObject({
      status: "stored",
      fileName: "Our Logo.png",
      media: { kind: "image", mimeType: "image/png", width: 300, height: 200 },
      conversion: { why: { type: true } },
    });
    const hash = stored.status === "stored" ? stored.hash : "";
    expect(new Uint8Array((await site.readMedia(hash))?.data ?? [])).toEqual(pngHeader(300, 200));

    // One a web page named as another type has one ending, the right one.
    for (const [given, named] of [
      ["Saved.jpg", "Saved.png"],
      ["Saved.webp.PNG", "Saved.webp.PNG"],
      [".webp", "image.png"],
    ] as const) {
      expect(await site.importFile(given, given, { data: new Uint8Array(logo) })).toMatchObject({
        status: "stored",
        fileName: named,
      });
    }

    // One of the same type keeps its name, whatever it is.
    expect(await site.importFile("page", "page.webp.png", { data: TALL })).toMatchObject({
      status: "stored",
      fileName: "page.webp.png",
      media: { width: 524, height: 16_375 },
    });
  });

  it("stores any other file byte for byte, converting nothing", async () => {
    const { site, converting } = await siteWith(asAsked);
    const photo = pngHeader(4000, 3000, 64);

    const stored = await site.importFile("shop", "shop.png", { data: new Uint8Array(photo) });

    expect(stored).toMatchObject({ status: "stored", fileName: "shop.png" });
    expect(stored).not.toHaveProperty("conversion");
    const hash = stored.status === "stored" ? stored.hash : "";
    expect(new Uint8Array((await site.readMedia(hash))?.data ?? [])).toEqual(photo);
    expect(converting).not.toHaveBeenCalled();
  });

  it("says why nothing was made of it, and stores nothing", async () => {
    for (const reason of ["unreadable", "not-converted"] as const) {
      const { site } = await siteWith(async () => ({ status: "failed", reason }));
      expect(await site.importFile("a", "a.webp", { data: new Uint8Array(WEBP) })).toEqual({
        status: "rejected",
        reason,
      });
    }
  });

  it("makes one whose file comes out over 50 MB smaller, once", async () => {
    // A lossless photo of 24 megapixels: a PNG of one can pass 50 MB.
    const photo = webpOf(webpPicture(6000, 4000, { lossless: true }));
    const heavy = { status: "failed", reason: "too-heavy" } as const;
    const { site, converting } = await siteWith(async (_picture, { width, height }) =>
      width === 6000 ? heavy : { status: "made", data: new Uint8Array(pngHeader(width, height)) },
    );

    const { signal } = new AbortController();

    expect(await site.importFile("a", "a.webp", { data: photo }, { signal })).toMatchObject({
      status: "stored",
      media: { width: 4242, height: 2828 },
      conversion: { why: { type: true, size: "large" } },
    });
    expect(converting).toHaveBeenCalledTimes(2);
    // Cancel stops the second try too.
    expect(converting).toHaveBeenLastCalledWith(
      photo,
      expect.objectContaining({ mimeType: "image/png", width: 4242, height: 2828 }),
      signal,
    );

    // Too heavy at that size too: it says so, as adding it again can't help.
    const { site: another, converting: tried } = await siteWith(async () => heavy);
    expect(await another.importFile("b", "b.webp", { data: photo })).toEqual({
      status: "rejected",
      reason: "too-heavy",
    });
    expect(tried).toHaveBeenCalledTimes(2);
  });

  it("takes nothing but what it asked for: never a second conversion, nor another size", async () => {
    for (const data of [TALL, pngHeader(10, 10), new Uint8Array([1, 2, 3])]) {
      const { site, converting } = await siteWith(async () => ({
        status: "made",
        data: new Uint8Array(data),
      }));
      const lossless = webpOf(webpPicture(300, 200, { lossless: true }));
      expect(await site.importFile("a", "a.webp", { data: lossless })).toEqual({
        status: "rejected",
        reason: "not-converted",
      });
      expect(converting).toHaveBeenCalledOnce();
    }
  });

  it("lets a save and another import through while one is converted, and stops at a cancel", async () => {
    let finish: (made: Awaited<ReturnType<Pictures["convert"]>>) => void = () => undefined;
    const {
      session,
      site,
      converting: convert,
    } = await siteWith(
      (_picture, _to, signal) =>
        new Promise((resolve) => {
          finish = resolve;
          signal?.addEventListener("abort", () => resolve({ status: "canceled" }));
        }),
    );
    const stop = new AbortController();
    const converting = site.importFile(
      "a",
      "a.png",
      { data: new Uint8Array(TALL) },
      { signal: stop.signal },
    );

    expect(await site.importFile("b", "b.png", { data: pngHeader(8, 6) })).toMatchObject({
      status: "stored",
    });
    expect(await session.commit(changedDocuments(undefined, testSite()))).toEqual({
      status: "saved",
    });
    stop.abort();
    expect(await converting).toEqual({ status: "canceled" });

    // And stores nothing in a site that closed meanwhile.
    const late = site.importFile("c", "c.png", { data: new Uint8Array(TALL) });
    await vi.waitFor(() => expect(convert).toHaveBeenCalledTimes(2));
    await session.close();
    finish({ status: "made", data: new Uint8Array(pngHeader(524, 16_375)) });
    expect(await late).toMatchObject({ status: "failed" });
  });
});
