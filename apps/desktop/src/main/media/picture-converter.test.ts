import type { ImageConversion } from "@webforge/model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_MEDIA_BYTES } from "../../shared/ipc/media.js";
import type { PictureJob } from "../../shared/picture-view-protocol.js";
import type { SealedWindow } from "../sealed-windows.js";
import { createPictureConverter, type PictureConverterDeps } from "./picture-converter.js";

const PHOTO: ImageConversion = {
  mimeType: "image/jpeg",
  width: 6000,
  height: 4000,
  orientation: 1,
  why: { type: false, size: "large" },
};
const PICTURE = new Uint8Array([1, 2, 3]);

/** A window with no page: a test asks and answers as its page would, or as it never does. */
function fakeWindow(origin: string, respond: (request: Request) => Promise<Response>) {
  let gone: (exitCode?: number) => void = () => undefined;
  const window: SealedWindow & { destroyed: boolean } = {
    destroyed: false,
    processId: () => 7,
    onGone: (listener) => {
      gone = listener;
    },
    destroy: () => {
      window.destroyed = true;
    },
  };
  const get = (path: string) => respond(new Request(`${origin}${path}`));
  const post = (path: string, body: Uint8Array<ArrayBuffer> | string) =>
    respond(new Request(`${origin}${path}`, { method: "POST", body }));
  return {
    window,
    get,
    post,
    /** Asks for the next picture: it answers once there is one. */
    next: async () => (await get("/next")).json() as Promise<PictureJob>,
    crash: (exitCode = 5) => gone(exitCode),
    close: () => gone(),
  };
}

function setUp(changes: Partial<PictureConverterDeps> = {}) {
  const windows: ReturnType<typeof fakeWindow>[] = [];
  const onStartCrash = vi.fn();
  const converter = createPictureConverter({
    open: (origin, respond) => {
      const made = fakeWindow(origin, respond);
      windows.push(made);
      return made.window;
    },
    script: async () => "the page's script",
    mayStart: () => true,
    onStartCrash,
    ...changes,
  });
  /** The window opened `index`th, once it is. */
  const opened = async (index = 0) => {
    await vi.advanceTimersByTimeAsync(0);
    const found = windows[index];
    if (found === undefined) throw new Error(`No window ${index}`);
    return found;
  };
  return { converter, windows, opened, onStartCrash };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("createPictureConverter (#2861)", () => {
  it("opens a window for the first picture, gives its page the job and takes its bytes", async () => {
    const { converter, windows, opened } = setUp();
    expect(windows).toHaveLength(0);
    const converted = converter.convert(PICTURE, PHOTO);
    const page = await opened();
    expect(await (await page.get("/")).text()).toContain('src="/page.js"');
    expect(await (await page.get("/page.js")).text()).toBe("the page's script");

    const job = await page.next();
    // Nothing of the picture's name or its site.
    expect(job).toEqual({
      id: expect.any(String),
      mimeType: "image/jpeg",
      width: 6000,
      height: 4000,
      orientation: 1,
      maxBytes: MAX_MEDIA_BYTES,
    });
    expect(await (await page.get(`/picture/${job.id}`)).bytes()).toEqual(PICTURE);
    expect((await page.post(`/made/${job.id}`, new Uint8Array([9, 8]))).status).toBe(204);
    expect(await converted).toEqual({ status: "made", data: new Uint8Array([9, 8]) });
  });

  it("makes one at a time in the same window, and closes it after five seconds with none", async () => {
    const { converter, windows, opened } = setUp();
    const first = converter.convert(PICTURE, PHOTO);
    const second = converter.convert(PICTURE, { ...PHOTO, width: 10 });
    const page = await opened();
    const job = await page.next();
    const waiting = page.next();
    await page.post(`/made/${job.id}`, new Uint8Array([1]));
    await first;
    await vi.advanceTimersByTimeAsync(0);
    const other = await waiting;
    expect(other.width).toBe(10);
    // The first picture's is gone, and can't be asked for or answered again.
    expect((await page.get(`/picture/${job.id}`)).status).toBe(404);
    expect((await page.post(`/made/${job.id}`, new Uint8Array([7]))).status).toBe(404);
    await page.post(`/made/${other.id}`, new Uint8Array([2]));
    expect(await second).toEqual({ status: "made", data: new Uint8Array([2]) });

    await vi.advanceTimersByTimeAsync(4_900);
    expect(page.window.destroyed).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(page.window.destroyed).toBe(true);
    void converter.convert(PICTURE, PHOTO);
    await opened(1);
    expect(windows).toHaveLength(2);
  });

  it("says why the page made nothing, and goes on in the same window", async () => {
    const { converter, windows, opened } = setUp();
    for (const reason of ["unreadable", "too-large", "not-converted"] as const) {
      const converted = converter.convert(PICTURE, PHOTO);
      const page = await opened();
      const job = await page.next();
      await page.post(`/failed/${job.id}`, reason);
      expect(await converted).toEqual({ status: "failed", reason });
    }
    expect(windows).toHaveLength(1);
  });

  it("tries once more in a fresh window when its page crashes, then gives up", async () => {
    const { converter, windows, opened, onStartCrash } = setUp();
    const converted = converter.convert(PICTURE, PHOTO);
    for (const index of [0, 1]) {
      const page = await opened(index);
      await page.next();
      page.crash();
    }
    expect(await converted).toEqual({ status: "failed", reason: "not-converted" });
    expect(windows).toHaveLength(2);
    // The picture did it, so it's no crash of Webforge's.
    expect(onStartCrash).not.toHaveBeenCalled();

    // A later picture is still tried.
    const later = converter.convert(PICTURE, PHOTO);
    const page = await opened(2);
    const job = await page.next();
    await page.post(`/made/${job.id}`, new Uint8Array([3]));
    expect(await later).toEqual({ status: "made", data: new Uint8Array([3]) });
  });

  it("reports a crash before it had a picture, and works in the next window", async () => {
    const { converter, opened, onStartCrash } = setUp();
    const converted = converter.convert(PICTURE, PHOTO);
    (await opened()).crash(11);
    expect(onStartCrash).toHaveBeenCalledExactlyOnceWith(11);
    const page = await opened(1);
    const job = await page.next();
    await page.post(`/made/${job.id}`, new Uint8Array([3]));
    expect(await converted).toMatchObject({ status: "made" });
  });

  it("gives a picture a minute, once, and a window a quarter of one to start, twice", async () => {
    const { converter, windows, opened } = setUp();
    const slow = converter.convert(PICTURE, PHOTO);
    const page = await opened();
    await page.next();
    await vi.advanceTimersByTimeAsync(59_000);
    expect(page.window.destroyed).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await slow).toEqual({ status: "failed", reason: "not-converted" });
    expect(windows).toHaveLength(1);

    const never = converter.convert(PICTURE, PHOTO);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await never).toEqual({ status: "failed", reason: "not-converted" });
    expect(windows).toHaveLength(3);
  });

  it("stops at once at a cancel: the picture under way, and one still waiting", async () => {
    const { converter, windows, opened } = setUp();
    const stop = new AbortController();
    const other = new AbortController();
    const running = converter.convert(PICTURE, PHOTO, stop.signal);
    const waiting = converter.convert(PICTURE, PHOTO, other.signal);
    const last = converter.convert(PICTURE, PHOTO);
    const page = await opened();
    await page.next();

    other.abort();
    expect(await waiting).toEqual({ status: "canceled" });
    expect(page.window.destroyed).toBe(false);
    stop.abort();
    expect(await running).toEqual({ status: "canceled" });
    expect(page.window.destroyed).toBe(true);
    // Another import's picture isn't stopped with it.
    const fresh = await opened(1);
    const job = await fresh.next();
    await fresh.post(`/made/${job.id}`, new Uint8Array([4]));
    expect(await last).toEqual({ status: "made", data: new Uint8Array([4]) });
    expect(windows).toHaveLength(2);
    // One cancelled before it was asked for opens nothing.
    expect(await converter.convert(PICTURE, PHOTO, stop.signal)).toEqual({ status: "canceled" });
  });

  it("stops them all as it closes, and takes pictures again after", async () => {
    const { converter, opened } = setUp();
    const pictures = [converter.convert(PICTURE, PHOTO), converter.convert(PICTURE, PHOTO)];
    const page = await opened();
    await page.next();
    converter.close();
    expect(await Promise.all(pictures)).toEqual([{ status: "canceled" }, { status: "canceled" }]);
    expect(page.window.destroyed).toBe(true);
    void converter.convert(PICTURE, PHOTO);
    await opened(1);
  });

  it("opens no window when none may open: as Webforge quits, or has no editor window", async () => {
    const { converter, windows } = setUp({ mayStart: () => false });
    expect(await converter.convert(PICTURE, PHOTO)).toEqual({
      status: "failed",
      reason: "not-converted",
    });
    expect(windows).toHaveLength(0);
    // Nor when its place is taken.
    const taken = setUp({ open: () => undefined });
    expect(await taken.converter.convert(PICTURE, PHOTO)).toMatchObject({ status: "failed" });
  });

  it("ends a page that asks or answers as its own never does", async () => {
    const { converter, opened } = setUp();
    const wrong: ((page: Awaited<ReturnType<typeof opened>>, id: string) => Promise<unknown>)[] = [
      (page, id) => page.post(`/failed/${id}`, "because"),
      (page, id) => page.post(`/failed/${id}`, "x".repeat(200)),
      (page, id) => page.post(`/made/${id}`, new Uint8Array(MAX_MEDIA_BYTES + 1)),
      (page) => Promise.all(Array.from({ length: 25 }, () => page.get("/anything"))),
    ];
    let index = 0;
    for (const does of wrong) {
      const converted = converter.convert(PICTURE, PHOTO);
      for (const _try of [1, 2]) {
        const page = await opened(index);
        const job = await page.next();
        await does(page, job.id);
        expect(page.window.destroyed).toBe(true);
        // It answers nothing more.
        expect((await page.get("/")).status).toBe(404);
        index += 1;
      }
      expect(await converted).toEqual({ status: "failed", reason: "not-converted" });
    }
    // Asked for something else, it's refused and goes on.
    const last = converter.convert(PICTURE, PHOTO);
    const page = await opened(index);
    const job = await page.next();
    expect((await page.post("/next", "x")).status).toBe(404);
    expect((await page.get("/picture/another")).status).toBe(404);
    expect((await page.post("/made/another", "x")).status).toBe(404);
    await page.post(`/made/${job.id}`, new Uint8Array([1]));
    expect(await last).toMatchObject({ status: "made" });
  });
});
