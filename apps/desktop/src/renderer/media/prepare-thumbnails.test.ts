import type { MediaId, MediaMeta } from "@webforge/model";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_PREPARED_THUMBNAILS } from "../../shared/ipc/media.js";
import { siteSession } from "../storage/index.js";
import {
  AFTER_DRAWN_MS,
  CANVAS_STYLED_MARK,
  prepareThumbnailsOnceDrawn,
  resetThumbnailsAskedForTest,
  type ThumbnailTiming,
  thumbnailOrder,
} from "./prepare-thumbnails.js";

const image = (id: string, hash: string): MediaMeta => ({
  id: id as MediaId,
  hash,
  name: id,
  fileName: `${id}.jpg`,
  kind: "image",
  mimeType: "image/jpeg",
  width: 800,
  height: 600,
  alt: "",
});
const media = (...items: MediaMeta[]) =>
  Object.fromEntries(items.map((item) => [item.id, item])) as Record<MediaId, MediaMeta>;

const OLD = "a".repeat(64);
const NEW = "b".repeat(64);
const site = media(
  image("old", OLD),
  {
    id: "prices" as MediaId,
    hash: "c".repeat(64),
    name: "prices",
    fileName: "prices.pdf",
    kind: "file",
    mimeType: "application/pdf",
  },
  image("new", NEW),
  // The same picture twice: one thumbnail.
  image("again", NEW),
);

/** A timeline the test moves on: the mark, then the window's idle time. */
function timing() {
  const waiting: { mark?: () => void; after?: () => void; idle?: () => void } = {};
  const stopped = { mark: vi.fn(), after: vi.fn(), idle: vi.fn() };
  const fake: ThumbnailTiming = {
    afterMark: (mark, then) => {
      expect(mark).toBe(CANVAS_STYLED_MARK);
      waiting.mark = then;
      return stopped.mark;
    },
    after: (ms, work) => {
      expect(ms).toBe(AFTER_DRAWN_MS);
      waiting.after = work;
      return stopped.after;
    },
    whenIdle: (work) => {
      waiting.idle = work;
      return stopped.idle;
    },
  };
  return {
    fake,
    // The canvas draws the site; a moment later, the window is idle.
    mark: () => waiting.mark?.(),
    idle: () => {
      waiting.after?.();
      waiting.idle?.();
    },
    stopped,
  };
}

afterEach(() => resetThumbnailsAskedForTest());

describe("thumbnailOrder (#1682)", () => {
  it("lists the images' hashes, newest first, once each", () => {
    expect(thumbnailOrder(site)).toEqual([NEW, OLD]);
  });

  it("lists no more than main keeps", () => {
    const many = media(
      ...Array.from({ length: MAX_PREPARED_THUMBNAILS + 5 }, (_, at) =>
        image(`i${at}`, at.toString(16).padStart(64, "0")),
      ),
    );
    expect(thumbnailOrder(many)).toHaveLength(MAX_PREPARED_THUMBNAILS);
  });
});

describe("prepareThumbnailsOnceDrawn (#1682)", () => {
  it("asks once the canvas has drawn the site and the window is idle, never before", async () => {
    const api = { prepareThumbnails: vi.fn(async () => null) };
    const { fake, mark, idle } = timing();

    prepareThumbnailsOnceDrawn(() => site, api, fake);
    expect(api.prepareThumbnails).not.toHaveBeenCalled();
    mark();
    expect(api.prepareThumbnails).not.toHaveBeenCalled();
    idle();

    expect(api.prepareThumbnails).toHaveBeenCalledExactlyOnceWith(siteSession(), [NEW, OLD]);
  });

  it("asks once per window, however often the editor registers again", () => {
    const api = { prepareThumbnails: vi.fn(async () => null) };
    const first = timing();
    prepareThumbnailsOnceDrawn(() => site, api, first.fake);
    first.mark();
    first.idle();
    const second = timing();

    prepareThumbnailsOnceDrawn(() => site, api, second.fake);
    second.mark();
    second.idle();

    expect(api.prepareThumbnails).toHaveBeenCalledTimes(1);
  });

  it("stops waiting when the editor unmounts first, and asks for nothing without images", () => {
    const api = { prepareThumbnails: vi.fn(async () => null) };
    const unmounted = timing();
    const stop = prepareThumbnailsOnceDrawn(() => site, api, unmounted.fake);
    unmounted.mark();
    stop();
    expect(unmounted.stopped.mark).toHaveBeenCalled();
    // Waiting for the moment after the canvas drew, not yet for idle time.
    expect(unmounted.stopped.after).toHaveBeenCalled();
    expect(unmounted.stopped.idle).not.toHaveBeenCalled();

    const empty = timing();
    prepareThumbnailsOnceDrawn(() => media(), api, empty.fake);
    empty.mark();
    empty.idle();
    expect(api.prepareThumbnails).not.toHaveBeenCalled();
  });
});
