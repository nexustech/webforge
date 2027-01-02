import type { ImageMeta } from "@webforge/model";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PHOTO, PRICES as prices, sessionWith } from "../testing/fixtures.js";
import { canvasImage, connectCanvasImages } from "./canvas-images.js";
import { addMedia, cropMedia, setFocalPoint } from "./media-commands.js";

const photo: ImageMeta = { ...PHOTO, alt: "Our shop" };

describe("canvasImage", () => {
  it("shows the original through the media scheme, at its size, with its alt text", () => {
    expect(canvasImage(photo)).toEqual({
      sources: [],
      src: `webforge-media://original/${photo.hash}`,
      fallback: { type: "image/jpeg", srcset: `webforge-media://original/${photo.hash} 1600w` },
      width: 1600,
      height: 1000,
      alt: "Our shop",
    });
  });

  it("keeps the focal point in view", () => {
    expect(canvasImage({ ...photo, focal: { x: 0.25, y: 0.6 } })).toMatchObject({
      objectPosition: "25% 60%",
    });
  });

  it("shows a crop alone, with its own size and the focal point inside it (#3230)", () => {
    expect(
      canvasImage({
        ...photo,
        focal: { x: 0.25, y: 0.6 },
        crop: { x: 0.125, y: 0.2, width: 0.5, height: 0.5 },
      }),
    ).toEqual({
      sources: [],
      src: `webforge-media://original/${photo.hash}`,
      // The crop's width: the browser works out the picture's own size from it.
      fallback: { type: "image/jpeg", srcset: `webforge-media://original/${photo.hash} 800w` },
      width: 800,
      height: 500,
      alt: "Our shop",
      objectViewBox: "inset(20% 37.5% 30.000000000000004% 12.5%)",
      objectPosition: "25% 80%",
    });
  });

  /**
   * The part of an original `width` × `height` that shows, in its pixels, once its crop is cut
   * to `ratio`: what `object-view-box`, `object-fit: cover` and `object-position` draw.
   */
  const shownIn = (item: ImageMeta, ratio: number) => {
    const { objectViewBox, objectPosition } = canvasImage(item);
    const edges = [...(objectViewBox?.matchAll(/[\d.]+(?=%)/g) ?? [])].map(Number);
    const [top = 0, right = 0, bottom = 0, left = 0] = edges.map((edge) => edge / 100);
    const crop = {
      width: item.width * (1 - left - right),
      height: item.height * (1 - top - bottom),
    };
    const width = Math.min(crop.width, crop.height * ratio);
    const height = Math.min(crop.height, crop.width / ratio);
    const [across = 0, down = 0] = (objectPosition ?? "50% 0%")
      .split(" ")
      .map((part) => Number.parseFloat(part) / 100);
    return [
      item.width * left + across * (crop.width - width),
      item.height * top + down * (crop.height - height),
      width,
      height,
    ].map(Math.round);
  };

  // The parts the site shows of a file cut to the crop (PR 3029's merge review). The first four
  // trim the side that limits the frame's cut: moving the uncut original can't draw those.
  const PHONE = 9 / 19.5;
  it.each([
    [1170, 2532, 1, PHONE, [315, 681, 540, 1170]],
    [1170, 2532, 3 / 4, PHONE, [225, 486, 720, 1560]],
    [1200, 1600, 1, PHONE, [323, 200, 554, 1200]],
    [2000, 1000, 3 / 4, 1, [625, 0, 750, 750]],
    [1600, 900, 1, PHONE, [592, 0, 415, 900]],
    [1000, 4000, 3 / 4, 1, [0, 1333, 1000, 1000]],
  ])(
    "shows what the site does of %d × %d cropped to %d in a frame of %d (#1636)",
    (width, height, shape, ratio, part) => {
      const across = Math.min(1, (height * shape) / width);
      const down = Math.min(1, width / shape / height);
      const crop = { x: (1 - across) / 2, y: (1 - down) / 2, width: across, height: down };
      expect(shownIn({ ...photo, width, height, crop }, ratio)).toEqual(part);
    },
  );

  it("cuts a crop again at the focal point inside it, and only a crop (#1636)", () => {
    // Its left half, the focal point 80% across it.
    const half = {
      ...photo,
      width: 2000,
      height: 1000,
      crop: { x: 0, y: 0, width: 0.5, height: 1 },
      focal: { x: 0.4, y: 0.5 },
    };
    expect(canvasImage(half).objectPosition).toBe("80% 50%");
    expect(shownIn(half, PHONE)).toEqual([431, 0, 462, 1000]);
    expect(canvasImage(photo).objectViewBox).toBeUndefined();
  });
});

describe("connectCanvasImages", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives the canvas the site's images, again once Media has changed and settled", () => {
    vi.useFakeTimers();
    const session = sessionWith();
    const engine = { setImages: vi.fn() };
    const stop = connectCanvasImages(engine, session);

    expect(engine.setImages).toHaveBeenCalledTimes(1);
    // An Image element without its image says where to choose one (2.9).
    expect(engine.setImages.mock.calls[0]?.[1]?.()).toBe(
      "No image yet: choose one in the Edit panel",
    );
    expect(engine.setImages.mock.calls[0]?.[0]("photo")).toMatchObject({
      alt: "Image deleted from Media",
    });

    addMedia(session, [photo, prices]);
    expect(engine.setImages).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(150);
    expect(engine.setImages).toHaveBeenCalledTimes(2);
    const resolve = engine.setImages.mock.calls[1]?.[0];
    expect(resolve("photo")).toMatchObject({ alt: "Our shop" });
    // A file isn't an image; an image no longer in Media shows a placeholder.
    expect(resolve("prices")).toBeNull();
    expect(resolve("missing")).toMatchObject({
      src: expect.stringMatching(/^data:image\/svg\+xml,/),
      alt: "Image deleted from Media",
    });

    // Changes in quick succession draw the page once.
    setFocalPoint(session, photo.id, { x: 0.2, y: 0.5 });
    vi.advanceTimersByTime(100);
    cropMedia(session, photo.id, "square");
    vi.advanceTimersByTime(150);
    expect(engine.setImages).toHaveBeenCalledTimes(3);

    // A change elsewhere in the site doesn't draw the page again.
    session.edit("page", "Renamed site", (draft) => {
      draft.settings.general.name = "Rosa's";
    });
    vi.advanceTimersByTime(150);
    expect(engine.setImages).toHaveBeenCalledTimes(3);

    cropMedia(session, photo.id, "original");
    stop();
    vi.advanceTimersByTime(150);
    expect(engine.setImages).toHaveBeenCalledTimes(3);
  });
});
