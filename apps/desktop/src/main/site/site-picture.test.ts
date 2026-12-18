import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { previewInternalChannels, type SitePictureContent } from "../../shared/ipc/preview.js";
import { fakeIpc } from "../fake-ipc.test-helper.js";
import { SITE_A, SITE_B } from "../preview/preview.test-helper.js";
import { siteContent } from "./site-content.test-helper.js";
import { ANSWER_TIMEOUT_MS, createSitePicture, type PicturedWindow } from "./site-picture.js";

const JPEG = new Uint8Array([0xff, 0xd8]);
const entry = previewInternalChannels.sitePictureContent;

/** The home page as the open site's renderer gives it. */
const HOME: SitePictureContent = {
  sessionId: SITE_A,
  content: siteContent("Bakery"),
  page: "index.html",
};

/**
 * A site picture over a fake window, whose renderer answers each request with `renderer`, and a
 * drawing that gives {@link JPEG}; `SITE_A` is the opening of the site open now.
 */
function setUp(
  renderer: (
    id: number,
    answer: (id: number, content: SitePictureContent | null) => Promise<unknown>,
    answerRaw: (...args: unknown[]) => Promise<unknown>,
  ) => void,
  window: { destroyed?: boolean; crashed?: boolean } = {},
) {
  const fake = fakeIpc();
  const pictureOf = vi.fn(
    async (_sessionId: string, _site: unknown, _page: string, _signal?: AbortSignal) => JPEG,
  );
  const pictures = createSitePicture({ pictureOf, isCurrent: (id) => id === SITE_A });
  pictures.register(fake.ipc, fake.trustedSender);
  const sent: unknown[][] = [];
  // The preload's answer, as the contract types it; and one outside it, which is refused.
  const answer = (id: number, content: SitePictureContent | null) =>
    fake.invoke(entry, id, content);
  const answerRaw = (...args: unknown[]) => fake.invokeRaw(entry, ...args);
  const shown: PicturedWindow = {
    isDestroyed: () => window.destroyed === true,
    webContents: {
      isCrashed: () => window.crashed === true,
      send: (...args: unknown[]) => {
        sent.push(args);
        const [, id] = args;
        if (typeof id === "number") renderer(id, answer, answerRaw);
      },
    },
  };
  return { pictures, window: shown, sent, pictureOf, fake };
}

describe("createSitePicture (#1175, #2129)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("asks the renderer for its home page, and draws what it gives off screen", async () => {
    const { pictures, window, sent, pictureOf } = setUp((id, answer) => void answer(id, HOME));
    const signal = new AbortController().signal;

    expect(await pictures.capture(window, signal)).toBe(JPEG);
    expect(sent).toEqual([["preview:site-picture", 1]]);
    expect(pictureOf).toHaveBeenCalledExactlyOnceWith(SITE_A, HOME.content, "index.html", signal);
  });

  it("draws nothing when the renderer gives nothing", async () => {
    const { pictures, window, pictureOf } = setUp((id, answer) => void answer(id, null));

    expect(await pictures.capture(window)).toBeUndefined();
    expect(pictureOf).not.toHaveBeenCalled();
  });

  it("draws nothing for an answer about another opening than the one open", async () => {
    const { pictures, window, pictureOf } = setUp(
      (id, answer) => void answer(id, { ...HOME, sessionId: SITE_B }),
    );

    expect(await pictures.capture(window)).toBeUndefined();
    expect(pictureOf).not.toHaveBeenCalled();
  });

  it("gives up on a renderer that doesn't answer in time, and drops its late answer", async () => {
    let late: (() => Promise<unknown>) | undefined;
    const { pictures, window, pictureOf } = setUp((id, answer) => {
      late = () => answer(id, HOME);
    });

    const picture = pictures.capture(window);
    await vi.advanceTimersByTimeAsync(ANSWER_TIMEOUT_MS);
    expect(await picture).toBeUndefined();

    await late?.();
    expect(pictureOf).not.toHaveBeenCalled();
  });

  it("refuses an answer outside the contract, which then gives no picture", async () => {
    const refused: unknown[] = [];
    const { pictures, window, pictureOf } = setUp((id, _answer, answerRaw) => {
      // A page that isn't one of the preview's, and a site without its snapshot.
      answerRaw(id, { ...HOME, page: "../secret.html" }).catch((error: unknown) =>
        refused.push(error),
      );
      answerRaw(id, { sessionId: SITE_A, page: "index.html" }).catch((error: unknown) =>
        refused.push(error),
      );
    });

    const picture = pictures.capture(window);
    await vi.advanceTimersByTimeAsync(ANSWER_TIMEOUT_MS);
    expect(await picture).toBeUndefined();
    expect(refused).toHaveLength(2);
    expect(pictureOf).not.toHaveBeenCalled();
  });

  it("draws nothing once given up on while the renderer answered", async () => {
    const stop = new AbortController();
    const { pictures, window, pictureOf } = setUp((id, answer) => {
      stop.abort();
      void answer(id, HOME);
    });

    expect(await pictures.capture(window, stop.signal)).toBeUndefined();
    expect(pictureOf).not.toHaveBeenCalled();
  });

  it("stops waiting for the renderer once given up on, and draws nothing", async () => {
    const stop = new AbortController();
    const { pictures, window, pictureOf } = setUp(() => stop.abort());

    // No time passes: given up, it doesn't wait out its 2 s for an answer that never comes.
    expect(await pictures.capture(window, stop.signal)).toBeUndefined();
    expect(pictureOf).not.toHaveBeenCalled();
  });

  it("asks nothing of a window that's gone or has crashed", async () => {
    for (const state of [{ destroyed: true }, { crashed: true }]) {
      const { pictures, window, sent } = setUp((id, answer) => void answer(id, HOME), state);
      expect(await pictures.capture(window)).toBeUndefined();
      expect(sent).toEqual([]);
    }
    const { pictures } = setUp(() => undefined);
    expect(await pictures.capture(undefined)).toBeUndefined();
  });

  it("refuses an answer from another frame than the app's (#1981)", async () => {
    const { pictures, window, pictureOf, fake } = setUp((id) => {
      void fake.invokeFrom("https://example.com/", entry, id, HOME).catch(() => undefined);
    });

    const picture = pictures.capture(window);
    await vi.advanceTimersByTimeAsync(ANSWER_TIMEOUT_MS);
    expect(await picture).toBeUndefined();
    expect(pictureOf).not.toHaveBeenCalled();
  });
});
