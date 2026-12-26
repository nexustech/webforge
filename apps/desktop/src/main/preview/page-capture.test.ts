import { describe, expect, it, vi } from "vitest";
import { SITE_PICTURE } from "../../shared/site-picture.js";
import {
  CaptureTimeout,
  type CaptureWindow,
  createPageCapture,
  MAX_IMAGE_HEIGHT,
  mayCaptureLoad,
  WINDOW_HEIGHT,
} from "./page-capture.js";

/** A step of drawing a page that a fake window can hang at, as one once did on Windows (#1508). */
type HangAt = "open" | "load" | "ready" | "print" | "picture";

/** A drawing nobody gives up on. */
const GOING = new AbortController().signal;

/** Never settles. */
const never = () => new Promise<never>(() => undefined);

/**
 * A window whose page is `height` tall, recording what it was asked, in order; `hang` never
 * answers there (`true`: every load).
 */
function windowOf(height: number, options: { readonly hang?: boolean | HangAt } = {}) {
  const asked: string[] = [];
  const params = new Map<string, unknown>();
  const window = {
    destroyed: false,
    webContents: {
      debugger: {
        attach: vi.fn(() => {
          asked.push("attach");
        }),
        detach: vi.fn(() => {
          asked.push("detach");
        }),
        sendCommand: vi.fn(async (method: string, sent?: object) => {
          asked.push(method);
          params.set(method, sent);
          if (method === "Runtime.evaluate") {
            if (options.hang === "ready") await never();
            return { result: { value: height } };
          }
          if (method === "Page.captureScreenshot") {
            if (options.hang === "picture") await never();
            return { data: Buffer.from([137, 80, 78, 71]).toString("base64") };
          }
          return {};
        }),
      },
      loadURL: vi.fn(async (url: string) => {
        asked.push("load");
        const blank = url === "about:blank";
        if (
          options.hang === true ||
          (options.hang === "open" && blank) ||
          (options.hang === "load" && !blank)
        ) {
          await never();
        }
      }),
      printToPDF: vi.fn(async () => {
        asked.push("print");
        if (options.hang === "print") await never();
        return Buffer.from("%PDF-1.7");
      }),
    },
    destroy: vi.fn(() => {
      window.destroyed = true;
      asked.push("destroy");
    }),
    isDestroyed: () => window.destroyed,
  };
  return { window, asked, params };
}

describe("createPageCapture (5.22)", () => {
  it("draws the whole page at the device width, with none of the site's scripts run", async () => {
    const { window, asked, params } = windowOf(3200);
    const create = vi.fn(() => window as unknown as CaptureWindow);

    const drawn = await createPageCapture(create)(
      "http://127.0.0.1:5001/x/index.html",
      375,
      "png",
      GOING,
    );

    // Its window loads from the page's own origin only.
    expect(create).toHaveBeenCalledWith(375, WINDOW_HEIGHT, "http://127.0.0.1:5001");
    expect(Buffer.from(drawn.data).subarray(1, 4).toString()).toBe("PNG");
    expect(drawn.cut).toBe(false);
    // An empty page first, which the debugger needs; scripts off and motion reduced before the
    // page loads; the window gone once it's drawn.
    expect(window.webContents.loadURL.mock.calls.map(([url]) => url)).toEqual([
      "about:blank",
      "http://127.0.0.1:5001/x/index.html",
    ]);
    expect(asked.indexOf("attach")).toBeGreaterThan(asked.indexOf("load"));
    expect(asked.indexOf("Emulation.setScriptExecutionDisabled")).toBeLessThan(
      asked.lastIndexOf("load"),
    );
    expect(asked.indexOf("Emulation.setEmulatedMedia")).toBeLessThan(asked.lastIndexOf("load"));
    expect(params.get("Emulation.setDeviceMetricsOverride")).toMatchObject({
      width: 375,
      deviceScaleFactor: 1,
    });
    expect(params.get("Page.captureScreenshot")).toEqual({
      format: "png",
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: 375, height: 3200, scale: 1 },
    });
    expect(asked.slice(-2)).toEqual(["detach", "destroy"]);
  });

  it("stops a picture short of a page longer than one can hold, and says so", async () => {
    const { window, params } = windowOf(MAX_IMAGE_HEIGHT + 500);
    const drawn = await createPageCapture(() => window as unknown as CaptureWindow)(
      "http://x/",
      1280,
      "png",
      GOING,
    );
    expect(drawn.cut).toBe(true);
    expect(params.get("Page.captureScreenshot")).toMatchObject({
      clip: { height: MAX_IMAGE_HEIGHT },
    });
  });

  it("draws a version's picture as the top of the page, a JPEG at the saved width (#1561)", async () => {
    const tall = windowOf(3200);
    const create = vi.fn(() => tall.window as unknown as CaptureWindow);
    const drawn = await createPageCapture(create)(
      "http://x/",
      SITE_PICTURE.width,
      "thumbnail",
      GOING,
    );
    expect(drawn.cut).toBe(false);
    // Laid out in a view as tall as the picture, as a browser that size shows it (#2129): a short
    // page's Footer at the picture's foot, not under its edge.
    expect(create).toHaveBeenCalledWith(SITE_PICTURE.width, SITE_PICTURE.height, "http://x");
    expect(tall.params.get("Emulation.setDeviceMetricsOverride")).toMatchObject({
      width: SITE_PICTURE.width,
      height: SITE_PICTURE.height,
    });
    // It waits only for the images that start in that view, not a gallery's further down.
    expect(tall.params.get("Runtime.evaluate")).toMatchObject({
      expression: expect.stringContaining(`getBoundingClientRect().top < ${SITE_PICTURE.height}`),
    });
    expect(tall.params.get("Page.captureScreenshot")).toEqual({
      format: "jpeg",
      quality: SITE_PICTURE.quality,
      clip: {
        x: 0,
        y: 0,
        width: SITE_PICTURE.width,
        height: SITE_PICTURE.height,
        scale: SITE_PICTURE.savedWidth / SITE_PICTURE.width,
      },
    });
    // A page shorter than the picture: all of it.
    const short = windowOf(500);
    await createPageCapture(() => short.window as unknown as CaptureWindow)(
      "http://x/",
      SITE_PICTURE.width,
      "thumbnail",
      GOING,
    );
    expect(short.params.get("Page.captureScreenshot")).toMatchObject({ clip: { height: 500 } });
  });

  it("prints a PDF as wide as the device, with its backgrounds and no margins", async () => {
    const { window } = windowOf(1920);
    const drawn = await createPageCapture(() => window as unknown as CaptureWindow)(
      "http://x/",
      768,
      "pdf",
      GOING,
    );
    expect(Buffer.from(drawn.data).toString()).toBe("%PDF-1.7");
    expect(window.webContents.printToPDF).toHaveBeenCalledWith({
      printBackground: true,
      pageSize: { width: 8, height: 20 },
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
    });
  });

  it("closes the window when the page fails, or takes too long", async () => {
    const failing = windowOf(100);
    failing.window.webContents.loadURL.mockRejectedValueOnce(new Error("ERR_CONNECTION_REFUSED"));
    await expect(
      createPageCapture(() => failing.window as unknown as CaptureWindow)(
        "http://x/",
        375,
        "png",
        GOING,
      ),
    ).rejects.toThrow("ERR_CONNECTION_REFUSED");
    expect(failing.window.destroy).toHaveBeenCalledOnce();

    // A connection refused isn't tried again: only a step that ran out of time is.
    expect(failing.window.destroy).toHaveBeenCalledOnce();
  });

  it("gives each step its own time, then tries once more in a fresh window (#1508)", async () => {
    for (const [step, kind] of [
      ["open", "pdf"],
      ["load", "pdf"],
      ["ready", "png"],
      ["print", "pdf"],
      ["picture", "png"],
    ] as const) {
      // Hangs the first time, draws the second: the save gets its file.
      const hanging = windowOf(100, { hang: step });
      const fine = windowOf(100);
      const windows = [hanging.window, fine.window];
      const create = vi.fn(() => windows.shift() as unknown as CaptureWindow);
      const drawn = await createPageCapture(create, 10)("http://x/", 375, kind, GOING);
      expect(drawn.data.length, step).toBeGreaterThan(0);
      expect(create, step).toHaveBeenCalledTimes(2);
      expect(hanging.window.destroy, step).toHaveBeenCalledOnce();
      expect(fine.window.destroy, step).toHaveBeenCalledOnce();

      // Hangs both times: it fails, naming the step, for the log.
      const first = windowOf(100, { hang: step });
      const second = windowOf(100, { hang: step });
      const both = [first.window, second.window];
      const failing = createPageCapture(() => both.shift() as unknown as CaptureWindow, 10)(
        "http://x/",
        375,
        kind,
        GOING,
      );
      await expect(failing, step).rejects.toBeInstanceOf(CaptureTimeout);
      await expect(failing, step).rejects.toMatchObject({ step, code: `timeout-${step}` });
      expect(first.window.destroy, step).toHaveBeenCalledOnce();
      expect(second.window.destroy, step).toHaveBeenCalledOnce();
    }
  });
});

describe("a page's drawing given up on (#2577)", () => {
  it("closes its window at once, whatever step it's at, and opens no other", async () => {
    vi.useFakeTimers();
    try {
      for (const [step, kind] of [
        ["open", "pdf"],
        ["load", "pdf"],
        ["ready", "png"],
        ["print", "pdf"],
        ["picture", "png"],
      ] as const) {
        const { window } = windowOf(100, { hang: step });
        const create = vi.fn(() => window as unknown as CaptureWindow);
        const given = new AbortController();
        const ended = vi.fn();
        void createPageCapture(create)("http://x/", 375, kind, given.signal).catch(ended);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(window.destroy, step).not.toHaveBeenCalled();

        given.abort();
        await vi.advanceTimersByTimeAsync(0);
        expect(window.destroy, step).toHaveBeenCalledOnce();
        expect(ended, step).toHaveBeenCalledOnce();
        // Nor once the step's own time is up, twice over.
        await vi.advanceTimersByTimeAsync(60_000);
        expect(create, step).toHaveBeenCalledOnce();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("isn't tried again when its step ran out of time just before", async () => {
    vi.useFakeTimers();
    try {
      const { window } = windowOf(100, { hang: "load" });
      const given = new AbortController();
      // Given up on as its window closes, its step's time over.
      window.destroy.mockImplementation(() => given.abort());
      const create = vi.fn(() => window as unknown as CaptureWindow);
      const ended = vi.fn();
      void createPageCapture(create)("http://x/", 375, "png", given.signal).catch(ended);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(ended).toHaveBeenCalledOnce();
      expect(create).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens no window when it was given up on before", async () => {
    const create = vi.fn(() => windowOf(100).window as unknown as CaptureWindow);
    await expect(
      createPageCapture(create)("http://x/", 375, "png", AbortSignal.abort()),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(create).not.toHaveBeenCalled();
  });
});

describe("mayCaptureLoad (5.22)", () => {
  it("loads from the preview server's own origin, and what a page makes, nothing else", () => {
    const origin = "http://127.0.0.1:5001";
    for (const url of [
      "http://127.0.0.1:5001/0123/__webforge/capture/index.html",
      "about:blank",
      "data:image/png;base64,AA==",
      "blob:http://127.0.0.1:5001/3f2a",
    ]) {
      expect(mayCaptureLoad(url, origin)).toBe(true);
    }
    for (const url of [
      "https://cdn.example.com/script.js",
      // Another server on this computer: a site's code can't reach it through a picture.
      "http://127.0.0.1:8080/admin/delete",
      "blob:http://127.0.0.1:8080/3f2a",
      "http://192.168.1.23:5002/x/index.html",
      "http://localhost:5001/x/",
      "file:///C:/Users/sam/secret.txt",
      "webforge-app://editor/index.html",
      "not a url",
    ]) {
      expect(mayCaptureLoad(url, origin)).toBe(false);
    }
  });
});
