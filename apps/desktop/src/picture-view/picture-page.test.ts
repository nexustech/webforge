import { afterEach, describe, expect, it, vi } from "vitest";
import type { PictureJob } from "../shared/picture-view-protocol.js";
import { madeFrom, startPictures } from "./picture-page.js";

// What Chromium itself makes of a picture is the E2E tests' (`e2e/app/added-pictures.spec.ts`);
// here, what it's asked for, and what the page says when it can't.

const JOB: PictureJob = {
  id: "one",
  mimeType: "image/jpeg",
  width: 60,
  height: 40,
  orientation: 1,
  maxBytes: 100,
};

/** Chromium's canvas and decoder, recording what they're asked. */
function browser({ type = "image/jpeg", size = 3 } = {}) {
  const context = { setTransform: vi.fn(), drawImage: vi.fn() };
  const convertToBlob = vi.fn(
    async (_options: unknown) => new Blob([new Uint8Array(size)], { type }),
  );
  const getContext = vi.fn((_kind: string, _options: unknown): typeof context | null => context);
  const made = vi.fn();
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext = getContext;
      convertToBlob = convertToBlob;
      constructor(width: number, height: number) {
        made(width, height);
      }
    },
  );
  const decode = vi.fn(async (_picture: Blob, _options: unknown) => ({ close: vi.fn() }));
  vi.stubGlobal("createImageBitmap", decode);
  return { context, convertToBlob, getContext, made, decode };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("madeFrom (#2861)", () => {
  it("decodes at the size asked for, draws it, and saves it as the type asked for", async () => {
    const { decode, made, getContext, context, convertToBlob } = browser();
    const picture = new Blob(["x"]);
    expect((await madeFrom(picture, JOB)) as ArrayBuffer).toHaveProperty("byteLength", 3);
    expect(decode).toHaveBeenCalledWith(picture, {
      resizeWidth: 60,
      resizeHeight: 40,
      resizeQuality: "high",
    });
    expect(made).toHaveBeenCalledWith(60, 40);
    expect(getContext).toHaveBeenCalledWith("2d", { alpha: false, willReadFrequently: true });
    expect(context.setTransform).not.toHaveBeenCalled();
    expect(convertToBlob).toHaveBeenCalledWith({ type: "image/jpeg", quality: 0.95 });
  });

  it("turns one stored on its side, corner by corner", async () => {
    // Where the stored picture's corners go on a canvas 60 × 40, for each EXIF orientation.
    const corners = async (orientation: number) => {
      const { context, decode } = browser();
      await madeFrom(new Blob(), { ...JOB, orientation });
      const [a, b, c, d, e, f] = context.setTransform.mock.calls[0] ?? [1, 0, 0, 1, 0, 0];
      const [width, height] = orientation >= 5 ? [40, 60] : [60, 40];
      expect(decode.mock.calls[0]?.[1]).toMatchObject({
        resizeWidth: width,
        resizeHeight: height,
      });
      const at = (x: number, y: number) => [a * x + c * y + e, b * x + d * y + f];
      // Its top left, then its top right.
      return [at(0, 0), at(width, 0)];
    };
    expect(await corners(1)).toEqual([
      [0, 0],
      [60, 0],
    ]);
    expect(await corners(2)).toEqual([
      [60, 0],
      [0, 0],
    ]);
    expect(await corners(3)).toEqual([
      [60, 40],
      [0, 40],
    ]);
    expect(await corners(4)).toEqual([
      [0, 40],
      [60, 40],
    ]);
    expect(await corners(5)).toEqual([
      [0, 0],
      [0, 40],
    ]);
    expect(await corners(6)).toEqual([
      [60, 0],
      [60, 40],
    ]);
    expect(await corners(7)).toEqual([
      [60, 40],
      [60, 0],
    ]);
    expect(await corners(8)).toEqual([
      [0, 40],
      [0, 0],
    ]);
  });

  it("says why there's nothing: unreadable, or not drawn, saved or small enough", async () => {
    browser().decode.mockRejectedValue(new Error("no"));
    expect(await madeFrom(new Blob(), JOB)).toBe("unreadable");
    browser({ size: 101 });
    expect(await madeFrom(new Blob(), JOB)).toBe("not-converted");
    browser().getContext.mockReturnValue(null);
    expect(await madeFrom(new Blob(), JOB)).toBe("not-converted");
    browser().convertToBlob.mockRejectedValue(new Error("no memory"));
    expect(await madeFrom(new Blob(), JOB)).toBe("not-converted");
    // A type it can't save as is saved as another.
    browser({ type: "image/png" });
    expect(await madeFrom(new Blob(), JOB)).toBe("not-converted");
  });
});

describe("startPictures (#2861)", () => {
  it("asks for each picture, posts what came of it, and stops when main answers no more", async () => {
    browser();
    const jobs = [JOB, { ...JOB, id: "two", maxBytes: 1 }];
    const ask = vi.fn(async (path: string, _options?: RequestInit) => {
      if (path !== "/next") return new Response(path.startsWith("/picture/") ? "bytes" : null);
      const job = jobs.shift();
      if (job === undefined) throw new Error("The window is closed");
      return Response.json(job);
    });
    startPictures(ask as unknown as typeof fetch);
    await vi.waitFor(() => expect(ask).toHaveBeenCalledTimes(7));
    expect(ask.mock.calls.map(([path]) => path)).toEqual([
      "/next",
      "/picture/one",
      "/made/one",
      "/next",
      "/picture/two",
      "/failed/two",
      "/next",
    ]);
    expect(ask.mock.calls[2]?.[1]).toMatchObject({ method: "POST" });
    expect(ask.mock.calls[5]?.[1]).toEqual({ method: "POST", body: "not-converted" });
  });
});
