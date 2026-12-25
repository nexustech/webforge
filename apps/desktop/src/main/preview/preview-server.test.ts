import { request } from "node:http";
import { connect } from "node:net";
import { PREVIEW_STYLESHEET } from "@webforge/pipeline/light";
import { THEME_VALUES_MARKER } from "@webforge/themes";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PreviewOutcome } from "../../shared/export-worker-protocol.js";
import { fakeWorker } from "../fake-worker.test-helper.js";
import { refuseFirstPort } from "../refused-port.test-helper.js";
import { siteContent } from "../site/site-content.test-helper.js";
import { fakePreview, SITE_A } from "./preview.test-helper.js";
import { createPreviewBuilder } from "./preview-builder.js";
import { createOpening } from "./preview-opening.js";
import {
  CAPTURE_PATH,
  changedValues,
  createPreviewServer,
  type PreviewBuild,
  type PreviewServer,
  VERSION_PATH,
} from "./preview-server.js";

const text = new TextEncoder();
const page = (body: string) => text.encode(`<!doctype html><html><body>${body}</body></html>`);

/** A first build of a home page, an About page in a folder, a stylesheet and an image. */
const FIRST: PreviewBuild = {
  type: "previewed",
  full: true,
  changed: [
    { path: "index.html", data: page("Home") },
    { path: "services/about.html", data: page("About") },
    { path: PREVIEW_STYLESHEET, data: text.encode("body{color:red}") },
    { path: "assets/img/cake-640.webp", data: new Uint8Array([1, 2, 3]) },
  ],
  removed: [],
};

let server: PreviewServer | undefined;
afterEach(async () => {
  vi.useRealTimers();
  await server?.close();
  server = undefined;
});

async function started() {
  server = createPreviewServer();
  const port = await server.listen("local");
  return { server, port };
}

/**
 * Resolves once `preview` holds a page asked for before its first build: its watchers are told in
 * the same step, so the page is waiting then, however long the request took to arrive (#565).
 */
function held(preview: PreviewServer): Promise<void> {
  return new Promise((resolve) =>
    preview.onWatch(() => {
      resolve();
      return false;
    }),
  );
}

/** A request to the server; resolves its status, headers and body. */
function get(port: number, path: string, method = "GET", headers: Record<string, string> = {}) {
  return new Promise<{ status: number; type: string; etag: string; cache: string; body: string }>(
    (resolve, reject) => {
      const sent = request({ host: "127.0.0.1", port, path, method, headers }, (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () =>
          resolve({
            status: response.statusCode ?? 0,
            type: String(response.headers["content-type"] ?? ""),
            etag: String(response.headers.etag ?? ""),
            cache: String(response.headers["cache-control"] ?? ""),
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      });
      sent.on("error", reject);
      sent.end();
    },
  );
}

/**
 * Resolves once nothing listens on `port` any more: a listener's close is done. Polls on
 * `setImmediate`, which tests don't fake, so it never moves a fake clock on.
 */
async function closed(port: number): Promise<void> {
  for (;;) {
    const refused = await new Promise<boolean>((resolve) => {
      const socket = connect({ host: "127.0.0.1", port });
      socket.once("connect", () => {
        socket.destroy();
        resolve(false);
      });
      socket.once("error", () => resolve(true));
    });
    if (refused) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/** The server's event stream, collecting each event as it comes; `query` is what a page sends. */
function events(port: number, base: string, query = "") {
  const received: { event: string; data: unknown }[] = [];
  let buffer = "";
  const opened = new Promise<() => void>((resolve, reject) => {
    const sent = request(
      { host: "127.0.0.1", port, path: `${base}__webforge/events${query}` },
      (response) => {
        response.on("data", (chunk: Buffer) => {
          buffer += chunk.toString("utf8");
          let end = buffer.indexOf("\n\n");
          while (end !== -1) {
            const block = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            const event = /^event: (.*)$/m.exec(block)?.[1];
            const data = /^data: (.*)$/m.exec(block)?.[1];
            if (event !== undefined && data !== undefined) {
              received.push({ event, data: JSON.parse(data) });
            }
            end = buffer.indexOf("\n\n");
          }
        });
        resolve(() => sent.destroy());
      },
    );
    sent.on("error", reject);
    sent.end();
  });
  return { received, opened };
}

/** The version a served page's live reload script says it was served at (#2521). */
function versionIn(html: string): number {
  const stamp = /data-version="(\d+)"/.exec(html)?.[1];
  if (stamp === undefined) throw new Error("The page has no live reload version");
  return Number(stamp);
}

/** A build that changes `path` alone (`data`), or removes it (no `data`). */
const changing = (path: string, data?: Uint8Array): PreviewBuild => ({
  type: "previewed",
  full: false,
  changed: data === undefined ? [] : [{ path, data }],
  removed: data === undefined ? [path] : [],
});

/**
 * All that a stream opened with `query` is sent as it connects: what it gets before a `show` sent
 * after it opened, which marks the end of it.
 */
async function toldOnConnect(preview: PreviewServer, port: number, query: string) {
  const stream = events(port, preview.base, query);
  const stop = await stream.opened;
  preview.show("marker.html");
  await expect
    .poll(() => stream.received.at(-1), { interval: 5 })
    .toEqual({ event: "show", data: { page: "marker.html" } });
  stop();
  return stream.received.slice(0, -1);
}

/**
 * What a page just asked for is told as it connects with `query` (#2521): asked for again first, so
 * an earlier marker is never a move it missed (#2531).
 */
async function onConnect(preview: PreviewServer, port: number, query: string) {
  await get(port, `${preview.base}${new URLSearchParams(query).get("page") ?? ""}`);
  return toldOnConnect(preview, port, query);
}

const RELOAD = { event: "reload", data: { pages: [], all: true } };
const CSS = { event: "css", data: { href: PREVIEW_STYLESHEET } };

/** The version `path` is served at now (#2521). */
async function servedAt(preview: PreviewServer, port: number, path = "index.html") {
  return versionIn((await get(port, `${preview.base}${path}`)).body);
}

/** What the home page's script sends as it connects, served now: up to date (#2521). */
async function homeNow(preview: PreviewServer, port: number) {
  return `?page=index.html&v=${await servedAt(preview, port)}`;
}

describe("the preview server (3.2)", () => {
  it("listens on this computer only until a phone is asked for", async () => {
    const { server: preview, port } = await started();
    expect(port).toBeGreaterThan(0);
    // The same port again for the same scope.
    expect(await preview.listen("local")).toBe(port);
  });

  it("never listens on a port browsers refuse, which the system may give it (#1492)", async () => {
    refuseFirstPort();
    try {
      const { port } = await started();
      expect(port).not.toBe(6000);
      // Listening there: a request without the build's base is answered, and refused.
      expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(404);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("listens for a phone on the one address given, and stops that listener alone", async () => {
    const { server: preview, port } = await started();
    preview.update(FIRST);
    await expect(preview.listen("network")).rejects.toThrow();
    // Here the loopback stands in for the Wi-Fi's address: the listener is on that address only.
    const phonePort = await preview.listen("network", "127.0.0.1");
    expect(phonePort).not.toBe(port);
    const phoneBase = preview.phoneBase() ?? "";
    expect((await get(phonePort, phoneBase)).status).toBe(200);
    // Each listener has its own secret (S9): this computer's opens nothing on the phone's.
    expect(phoneBase).not.toBe(preview.base);
    expect((await get(phonePort, preview.base)).status).toBe(404);
    expect((await get(port, phoneBase)).status).toBe(404);

    await preview.stop("network");

    expect(preview.phoneBase()).toBe(undefined);
    await expect(get(phonePort, phoneBase)).rejects.toThrow();
    // The desktop preview goes on.
    expect((await get(port, preview.base)).status).toBe(200);
  });

  it("serves the build's pages under its secret base, with the live reload script", async () => {
    const { server: preview, port } = await started();
    preview.update(FIRST);

    const home = await get(port, preview.base);
    expect(home.status).toBe(200);
    expect(home.type).toBe("text/html; charset=utf-8");
    // Kept by this browser only, and checked each time.
    expect(home.cache).toBe("private, no-cache");
    expect(home.body).toContain("Home");
    expect(home.body).toContain(
      `<script src="${preview.base}__webforge/live.js" data-base="${preview.base}" data-version="${versionIn(home.body)}" defer></script></body>`,
    );
    const about = await get(port, `${preview.base}services/about.html`);
    expect(about.body).toContain("About");

    const css = await get(port, `${preview.base}${PREVIEW_STYLESHEET}`);
    expect(css).toMatchObject({ status: 200, type: "text/css; charset=utf-8" });
    expect(css.body).toBe("body{color:red}");
    expect((await get(port, `${preview.base}assets/img/cake-640.webp`)).type).toBe("image/webp");

    const script = await get(port, `${preview.base}__webforge/live.js`);
    expect(script.type).toBe("text/javascript; charset=utf-8");
    expect(script.body).toContain("EventSource");
    // HEAD answers with no body.
    expect(await get(port, preview.base, "HEAD")).toMatchObject({ status: 200, body: "" });
  });

  it("loads the live reload script again for the next request when it couldn't (#892)", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const loadScript = vi
      .fn(async () => "the script")
      .mockRejectedValueOnce(Object.assign(new Error("busy"), { code: "EBUSY" }));
    server = createPreviewServer({ loadScript });
    const port = await server.listen("local");
    const path = `${server.base}__webforge/live.js`;

    // Dropped, so the browser never takes an empty script for the real one.
    await expect(get(port, path)).rejects.toThrow();
    expect(JSON.stringify(error.mock.calls)).toContain("EBUSY");
    expect(await get(port, path)).toMatchObject({ status: 200, body: "the script" });
    error.mockRestore();
  });

  it("serves a version's build apart, as it is, on this computer only (4.6)", async () => {
    const { server: preview, port } = await started();
    preview.update(FIRST);
    preview.showVersion({
      type: "previewed",
      full: true,
      changed: [{ path: "index.html", data: page("Home as it was") }],
      removed: [],
    });

    const version = await get(port, `${preview.base}${VERSION_PATH}`);
    expect(version).toMatchObject({ status: 200, type: "text/html; charset=utf-8" });
    expect(version.body).toContain("Home as it was");
    // Never followed by the editor: no live reload script.
    expect(version.body).not.toContain("live.js");
    expect((await get(port, `${preview.base}${VERSION_PATH}services/about.html`)).status).toBe(404);
    // The live preview goes on as it was.
    expect((await get(port, preview.base)).body).toContain("Home");
    expect((await get(port, preview.base)).body).not.toContain("as it was");
  });

  it("serves the page drawn as a picture apart, as it is, on this computer only, until taken away (5.22)", async () => {
    const { server: preview, port } = await started();
    preview.update(FIRST);
    preview.showCapture({
      type: "previewed",
      full: true,
      changed: [{ path: "index.html", data: page("Home as it is now") }],
      removed: [],
    });

    const drawn = await get(port, `${preview.base}${CAPTURE_PATH}index.html`);
    expect(drawn).toMatchObject({ status: 200, type: "text/html; charset=utf-8" });
    expect(drawn.body).toContain("Home as it is now");
    expect(drawn.body).not.toContain("live.js");

    preview.showCapture(undefined);
    expect((await get(port, `${preview.base}${CAPTURE_PATH}index.html`)).status).toBe(404);
  });

  it("serves nothing but the build's files, and nothing without its base", async () => {
    const { server: preview, port } = await started();
    preview.update(FIRST);

    for (const path of [
      "/index.html",
      "/",
      `/${"0".repeat(32)}/index.html`,
      `${preview.base}missing.html`,
      `${preview.base}..%2f..%2fpackage.json`,
      `${preview.base}%2e%2e/index.html`,
      // The editor's own protocols are never the preview's files.
      `${preview.base}webforge-media://original/${"a".repeat(64)}`,
      `${preview.base}%ZZ`,
    ]) {
      expect((await get(port, path)).status, path).toBe(404);
    }
    expect((await get(port, preview.base, "POST")).status).toBe(405);
  });

  it("holds a page asked for before the first build, and answers it once it's built", async () => {
    const { server: preview, port } = await started();
    let watched = 0;
    preview.onWatch(() => {
      watched++;
      return true;
    });
    const asked = held(preview);

    const waiting = get(port, preview.base);
    await asked;
    expect(watched).toBe(1);
    preview.update(FIRST);

    expect((await waiting).body).toContain("Home");
  });

  it("tells a page waiting for the first build at once when the build failed", async () => {
    const { server: preview, port } = await started();
    const asked = held(preview);
    const waiting = get(port, preview.base);
    await asked;

    preview.failed();

    expect(await waiting).toMatchObject({
      status: 503,
      body: "The preview isn't ready yet. Reload this page in a moment.",
    });
  });

  describe("after a build failed for something the person can fix (#2859)", () => {
    // A name can hold anything the person typed: it's text, never markup.
    const PROBLEM = "The image “<b>Menu</b>.png” is too tall.";
    const told = {
      status: 503,
      type: "text/plain; charset=utf-8",
      cache: "no-store",
      body: PROBLEM,
    };

    it("says what, at once, before the first build and to every page asked for after", async () => {
      const { server: preview, port } = await started();
      const asked = held(preview);
      const waiting = get(port, preview.base);
      await asked;
      preview.failed(PROBLEM);

      expect(await waiting).toMatchObject(told);
      expect(await get(port, preview.base)).toMatchObject(told);
      expect(await get(port, `${preview.base}services/about.html`)).toMatchObject(told);
    });

    it("says it in place of a page the browser has kept, which is current again once fixed", async () => {
      const { server: preview, port } = await started();
      preview.update(FIRST);
      const { etag } = await get(port, preview.base);
      const reload = () => get(port, preview.base, "GET", { "If-None-Match": etag });
      expect((await reload()).status).toBe(304);

      preview.failed(PROBLEM);
      expect(await reload()).toMatchObject(told);
      // What a page already open shows is still there.
      expect((await get(port, `${preview.base}${PREVIEW_STYLESHEET}`)).status).toBe(200);

      preview.update({ type: "previewed", full: false, changed: [], removed: [] });
      expect((await reload()).status).toBe(304);
    });

    it("holds a page asked for while an edit is built, for that build's answer", async () => {
      const { server: preview, port } = await started();
      preview.update(FIRST);
      preview.failed(PROBLEM);
      let ask = Promise.withResolvers<void>();
      preview.onWatch(() => {
        ask.resolve();
        return true;
      });
      const asking = () => {
        ask = Promise.withResolvers();
        return { asked: ask.promise, page: get(port, preview.base) };
      };

      const still = asking();
      await still.asked;
      preview.failed("Another problem.");
      expect(await still.page).toMatchObject({ status: 503, body: "Another problem." });

      // The build failed with nothing to name: the last good page, not that it isn't ready.
      const unnamed = asking();
      await unnamed.asked;
      preview.failed();
      expect((await unnamed.page).body).toContain("Home");
      preview.failed(PROBLEM);

      const fixed = asking();
      await fixed.asked;
      preview.update({
        type: "previewed",
        full: false,
        changed: [{ path: "index.html", data: page("Fixed") }],
        removed: [],
      });
      expect(await fixed.page).toMatchObject({ status: 200 });
      expect((await fixed.page).body).toContain("Fixed");
    });

    it("serves the last good build again after a failure that names nothing", async () => {
      const { server: preview, port } = await started();
      preview.update(FIRST);
      preview.failed();
      expect((await get(port, preview.base)).body).toContain("Home");

      preview.failed(PROBLEM);
      preview.failed();
      expect((await get(port, preview.base)).body).toContain("Home");
    });

    it("says it on a phone too", async () => {
      const { server: preview } = await started();
      const phone = await preview.listen("network", "127.0.0.1");
      preview.failed(PROBLEM);

      expect(await get(phone, preview.phoneBase() ?? "")).toMatchObject(told);
    });
  });

  it("tells the browsers what changed: the stylesheet alone, pages, anything else", async () => {
    const { server: preview, port } = await started();
    preview.update(FIRST);
    const stream = events(port, preview.base, await homeNow(preview, port));
    const stop = await stream.opened;
    expect(preview.watching()).toBe(1);
    const next = (count: number) => expect.poll(() => stream.received.length).toBe(count);

    preview.update({
      type: "previewed",
      full: false,
      changed: [{ path: PREVIEW_STYLESHEET, data: text.encode("body{color:blue}") }],
      removed: [],
    });
    await next(1);
    preview.update({
      type: "previewed",
      full: false,
      changed: [{ path: "services/about.html", data: page("About us") }],
      removed: [],
    });
    await next(2);
    preview.update({
      type: "previewed",
      full: false,
      changed: [{ path: "assets/img/cake-1280.webp", data: new Uint8Array([4]) }],
      removed: ["assets/img/cake-640.webp"],
    });
    await next(3);
    // Nothing changed: nothing to tell.
    preview.update({ type: "previewed", full: false, changed: [], removed: [] });
    preview.show("services/about.html");
    await next(4);

    expect(stream.received).toEqual([
      CSS,
      { event: "reload", data: { pages: ["services/about.html"], all: false } },
      RELOAD,
      { event: "show", data: { page: "services/about.html" } },
    ]);
    // The new files are served, the removed one isn't.
    expect((await get(port, `${preview.base}${PREVIEW_STYLESHEET}`)).body).toBe("body{color:blue}");
    expect((await get(port, `${preview.base}assets/img/cake-640.webp`)).status).toBe(404);

    stop();
    await expect.poll(() => preview.watching()).toBe(0);
  });

  it("sends the theme's values alone when nothing else in the stylesheet changed", async () => {
    const { server: preview, port } = await started();
    const sheet = (rules: string, values: string) =>
      text.encode(`${rules}
${THEME_VALUES_MARKER}
:root { ${values} }
`);
    preview.update({
      ...FIRST,
      changed: [
        ...FIRST.changed.filter((file) => file.path !== PREVIEW_STYLESHEET),
        { path: PREVIEW_STYLESHEET, data: sheet(".a{}", "--color-primary: red;") },
      ],
    });
    const stream = events(port, preview.base, await homeNow(preview, port));
    const stop = await stream.opened;

    preview.update(changing(PREVIEW_STYLESHEET, sheet(".a{}", "--color-primary: blue;")));
    preview.update(changing(PREVIEW_STYLESHEET, sheet(".a{} .b{}", "--color-primary: blue;")));
    await expect.poll(() => stream.received.length).toBe(2);

    expect(stream.received).toEqual([
      {
        event: "values",
        data: {
          css: `${THEME_VALUES_MARKER}
:root { --color-primary: blue; }
`,
        },
      },
      // A new class too: the whole stylesheet, swapped in place.
      CSS,
    ]);
    stop();
  });

  it("sends the stylesheet to the pages that don't reload when it changed with some pages", async () => {
    const { server: preview, port } = await started();
    preview.update(FIRST);
    const stream = events(port, preview.base, await homeNow(preview, port));
    const stop = await stream.opened;

    // A colour change and a text edit in one build: the home page keeps the old colour without it.
    preview.update({
      type: "previewed",
      full: false,
      changed: [
        { path: PREVIEW_STYLESHEET, data: text.encode("body{color:blue}") },
        { path: "services/about.html", data: page("About us") },
      ],
      removed: [],
    });
    // With an image too, every page reloads: nothing to swap.
    preview.update({
      type: "previewed",
      full: false,
      changed: [
        { path: PREVIEW_STYLESHEET, data: text.encode("body{color:red}") },
        { path: "assets/img/cake-640.webp", data: new Uint8Array([9]) },
      ],
      removed: [],
    });
    await expect.poll(() => stream.received.length).toBe(3);

    expect(stream.received).toEqual([
      { event: "reload", data: { pages: ["services/about.html"], all: false } },
      CSS,
      RELOAD,
    ]);
    stop();
  });

  it("replaces every file with a full build, as a new worker's first", async () => {
    const { server: preview, port } = await started();
    preview.update(FIRST);
    preview.update({
      type: "previewed",
      full: true,
      changed: [{ path: "index.html", data: page("Again") }],
      removed: [],
    });

    expect((await get(port, preview.base)).body).toContain("Again");
    expect((await get(port, `${preview.base}services/about.html`)).status).toBe(404);
  });

  it("tells a page that connects behind what is built to reload, and one up to date nothing (#2521)", async () => {
    const { server: preview, port } = await started();
    preview.update(FIRST);
    const before = await servedAt(preview, port);
    // The next build lands while the page reloads: nothing was listening for its reload.
    preview.update(changing("index.html", page("Home, changed")));
    const now = await servedAt(preview, port);
    expect(now).toBeGreaterThan(before);

    expect(await onConnect(preview, port, `?page=index.html&v=${before}`)).toEqual([RELOAD]);
    expect(await onConnect(preview, port, `?page=index.html&v=${now}`)).toEqual([]);
  });

  it("tells a page what it missed: a reload for what reloads it, the stylesheet for the theme (#2521)", async () => {
    const { server: preview, port } = await started();
    preview.update(FIRST);
    const missedAfter = async (build: PreviewBuild, path = "index.html") => {
      const stamp = await servedAt(preview, port, path);
      preview.update(build);
      return onConnect(preview, port, `?page=${path}&v=${stamp}`);
    };

    // Another page changing reloads only that page.
    expect(await missedAfter(changing("services/about.html", page("About us")))).toEqual([]);
    // The stylesheet alone is taken in place, as it would have been: a drag never reloads a page.
    expect(
      await missedAfter(changing(PREVIEW_STYLESHEET, text.encode("body{color:blue}"))),
    ).toEqual([CSS]);
    // Behind the stylesheet and its own change both: the reload takes both.
    const stamp = await servedAt(preview, port);
    preview.update(changing(PREVIEW_STYLESHEET, text.encode("body{color:red}")));
    preview.update(changing("index.html", page("Home, changed")));
    expect(await onConnect(preview, port, `?page=index.html&v=${stamp}`)).toEqual([RELOAD]);
    // An image, and a full build that changes neither the page nor the stylesheet, reload it.
    expect(await missedAfter(changing("assets/img/cake-640.webp", new Uint8Array([9])))).toEqual([
      RELOAD,
    ]);
    const fullOfAbout = FIRST.changed.filter((file) => file.path === "services/about.html");
    expect(await missedAfter({ ...FIRST, full: true, changed: fullOfAbout })).toEqual([RELOAD]);
    // The page itself removed: it reloads, to the page saying it's gone.
    expect(await missedAfter(changing("services/about.html"), "services/about.html")).toEqual([
      RELOAD,
    ]);
  });

  describe("a browser that missed the editor's move to another page (#2531)", () => {
    const ABOUT = { event: "show", data: { page: "services/about.html" } };
    it("goes there as it connects, and is told nothing else", async () => {
      const { server: preview, port } = await started();
      preview.update(FIRST);
      const v = await servedAt(preview, port);
      preview.show("services/about.html");
      // Its own page changed too: it's leaving, so there's nothing to reload.
      preview.update(changing("index.html", page("Changed")));

      expect(await toldOnConnect(preview, port, `?page=index.html&v=${v}`)).toEqual([ABOUT]);
    });

    it("goes there from a page held for the first build", async () => {
      const { server: preview, port } = await started();
      const asked = held(preview);
      const waiting = get(port, preview.base);
      await asked;
      preview.show("services/about.html");
      preview.update(FIRST);
      const v = versionIn((await waiting).body);

      expect(await toldOnConnect(preview, port, `?page=index.html&v=${v}`)).toEqual([ABOUT]);
    });

    it("goes there from a page the browser had kept", async () => {
      const { server: preview, port } = await started();
      preview.update(FIRST);
      const { etag, body } = await get(port, preview.base);
      preview.show("index.html");
      expect((await get(port, preview.base, "GET", { "If-None-Match": etag })).status).toBe(304);
      preview.show("services/about.html");

      expect(await toldOnConnect(preview, port, `?page=index.html&v=${versionIn(body)}`)).toEqual([
        ABOUT,
      ]);
    });

    it("stays on a page asked for since, though a HEAD request doesn't ask for one", async () => {
      const { server: preview, port } = await started();
      preview.update(FIRST);
      const v = await servedAt(preview, port);
      const query = `?page=index.html&v=${v}`;
      preview.show("services/about.html");
      await get(port, preview.base, "HEAD");
      expect(await toldOnConnect(preview, port, query)).toEqual([ABOUT]);

      // A link followed back to it, its content older than the move; then its stream drops and
      // comes back with nothing shown since.
      await get(port, preview.base);
      const first = events(port, preview.base, query);
      (await first.opened)();
      expect(await toldOnConnect(preview, port, query)).toEqual([]);
      expect(first.received).toEqual([]);
    });

    it("stays where the person went Back to, and is told only what changed there", async () => {
      const { server: preview, port } = await started();
      preview.update(FIRST);
      const v = await servedAt(preview, port);
      preview.show("services/about.html");
      expect(await toldOnConnect(preview, port, `?page=index.html&v=${v}&back=1`)).toEqual([]);

      preview.update(changing("index.html", page("Changed")));
      expect(await toldOnConnect(preview, port, `?page=index.html&v=${v}&back=1`)).toEqual([
        RELOAD,
      ]);
    });

    it("tells a page the server never served nothing", async () => {
      const { server: preview, port } = await started();
      preview.update(FIRST);
      const v = await servedAt(preview, port);
      preview.show("services/about.html");
      expect(await toldOnConnect(preview, port, `?page=gone.html&v=${v}`)).toEqual([]);
    });
  });

  it("reads a page's version strictly: anything but a whole number reloads it once (#2521)", async () => {
    const { server: preview, port } = await started();
    preview.update(FIRST);
    const now = await servedAt(preview, port);

    for (const v of ["", "abc", "-1", "1.5", "1e3", "9".repeat(16)]) {
      expect(await onConnect(preview, port, `?page=index.html&v=${encodeURIComponent(v)}`)).toEqual(
        [RELOAD],
      );
    }
    expect(await onConnect(preview, port, "?page=index.html")).toEqual([RELOAD]);
    // A whole number is read as it is.
    expect(await onConnect(preview, port, `?page=index.html&v=${now}`)).toEqual([]);
    // A stream that names no page is checked as a page the server doesn't know.
    expect(await onConnect(preview, port, "")).toEqual([CSS]);
  });

  it("checks a page it doesn't know against the stylesheet and every page's reloads alone (#2521)", async () => {
    const { server: preview, port } = await started();
    preview.update(FIRST);
    const sheet = await servedAt(preview, port);
    // A page changing has no bearing on one the server doesn't know.
    preview.update(changing("index.html", page("Home, changed")));
    expect(await onConnect(preview, port, `?page=nowhere.html&v=${sheet}`)).toEqual([]);
    preview.update(changing(PREVIEW_STYLESHEET, text.encode("body{color:blue}")));
    expect(await onConnect(preview, port, `?page=nowhere.html&v=${sheet}`)).toEqual([CSS]);
    preview.update(changing("assets/img/cake-640.webp", new Uint8Array([9])));
    expect(await onConnect(preview, port, `?page=nowhere.html&v=${sheet}`)).toEqual([RELOAD]);
  });

  it("serves a page behind the stylesheet afresh, so once reloaded it's told nothing more (#2521)", async () => {
    const { server: preview, port } = await started();
    preview.update(FIRST);
    const first = await get(port, preview.base);
    const before = versionIn(first.body);
    expect(first.etag).toBe(`"${before}"`);
    // Swapped in place: the page isn't reloaded, so its version is behind the stylesheet's.
    preview.update(changing(PREVIEW_STYLESHEET, text.encode("body{color:blue}")));

    // Its stream comes back by itself: the stylesheet is sent again, never a reload.
    expect(await onConnect(preview, port, `?page=index.html&v=${before}`)).toEqual([CSS]);
    // A reload (by hand, or for a page's change) checks its copy, and is served afresh at the
    // latest, never the old version, which would be sent the stylesheet on every connect.
    const reloaded = await get(port, preview.base, "GET", { "If-None-Match": first.etag });
    expect(reloaded.status).toBe(200);
    const after = versionIn(reloaded.body);
    expect(after).toBeGreaterThan(before);
    expect(reloaded.etag).toBe(`"${after}"`);
    // So it connects up to date: told nothing, and kept from then on.
    expect(await onConnect(preview, port, `?page=index.html&v=${after}`)).toEqual([]);
    expect(await get(port, preview.base, "GET", { "If-None-Match": reloaded.etag })).toMatchObject({
      status: 304,
      body: "",
    });
  });

  it("lets the browser keep a file until it changes: a reload fetches only what did", async () => {
    const { server: preview, port } = await started();
    preview.update(FIRST);
    const css = `${preview.base}${PREVIEW_STYLESHEET}`;
    const { etag } = await get(port, css);
    expect(etag).toMatch(/^"\d+"$/);

    expect(await get(port, css, "GET", { "If-None-Match": etag })).toMatchObject({
      status: 304,
      body: "",
    });
    preview.update({
      type: "previewed",
      full: false,
      changed: [{ path: PREVIEW_STYLESHEET, data: text.encode("body{color:blue}") }],
      removed: [],
    });
    expect(await get(port, css, "GET", { "If-None-Match": etag })).toMatchObject({
      status: 200,
      body: "body{color:blue}",
    });
  });

  it("gives each phone preview a new secret: an address given out before opens nothing (S9)", async () => {
    const { server: preview } = await started();
    preview.update(FIRST);
    const first = await preview.listen("network", "127.0.0.1");
    const before = preview.phoneBase() ?? "";
    // Asked again while it's on: the same address.
    expect(await preview.listen("network", "127.0.0.1")).toBe(first);
    expect(preview.phoneBase()).toBe(before);

    await preview.stop("network");
    const second = await preview.listen("network", "127.0.0.1");
    expect(preview.phoneBase()).not.toBe(before);
    expect((await get(second, before)).status).toBe(404);
    expect((await get(second, preview.phoneBase() ?? "")).status).toBe(200);
  });

  it("stops the phone's listener once unused, but not while a page is open on it (S9)", async () => {
    // Its idle timer on the test's clock (#1280): a real 150 ms could run out between the listener
    // starting and the page's stream reaching it on a busy machine, stopping the listener with no
    // page open yet, so the stream's request was reset (ECONNRESET). The clock moves only here.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    server = createPreviewServer({ phoneIdleMs: 150 });
    const preview = server;
    preview.update(FIRST);
    const stopped = vi.fn();
    preview.onPhoneStopped(stopped);
    const phonePort = await preview.listen("network", "127.0.0.1");
    const phoneBase = preview.phoneBase() ?? "";

    // A page open on the phone keeps it on, past its idle time and more.
    const stream = events(phonePort, phoneBase);
    const close = await stream.opened;
    await expect.poll(() => preview.watching()).toBe(1);
    vi.advanceTimersByTime(400);
    expect(stopped).not.toHaveBeenCalled();
    expect((await get(phonePort, phoneBase)).status).toBe(200);

    // Closed, then unused for its idle time: it stops, and says so.
    close();
    await expect.poll(() => preview.watching()).toBe(0);
    vi.advanceTimersByTime(150);
    expect(stopped).toHaveBeenCalledOnce();
    expect(preview.phoneBase()).toBe(undefined);
    await closed(phonePort);
    await expect(get(phonePort, phoneBase)).rejects.toThrow();
  });

  it("says the phone's listener stopped before it closes, so one started then stays on (S9)", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    server = createPreviewServer({ phoneIdleMs: 150 });
    const preview = server;
    preview.update(FIRST);
    const stopped = vi.fn();
    preview.onPhoneStopped(stopped);
    const firstPort = await preview.listen("network", "127.0.0.1");

    // Unused: everyone is told in the same moment it goes, before its close is done.
    vi.advanceTimersByTime(150);
    expect(stopped).toHaveBeenCalledOnce();
    expect(preview.phoneBase()).toBe(undefined);

    // So a phone listener started straight after is never taken for the one that stopped, and the
    // old one's close, once done, leaves it on. Its own idle timer stays on the test's clock: a real
    // 150 ms could run out before the request under load, closing it mid-request (#757).
    const phonePort = await preview.listen("network", "127.0.0.1");
    const phoneBase = preview.phoneBase() ?? "";
    expect(phoneBase).not.toBe("");
    // The new listener may be given the old one's port: then the old one is already gone, and the
    // port answers again.
    if (phonePort !== firstPort) await closed(firstPort);
    expect((await get(phonePort, phoneBase)).status).toBe(200);
    expect(stopped).toHaveBeenCalledOnce();
  });

  it("answers only requests naming its own address, before looking at the base (S24)", async () => {
    const { server: preview, port } = await started();
    preview.update(FIRST);
    expect((await get(port, preview.base, "GET", { Host: `localhost:${port}` })).status).toBe(200);
    for (const host of [`attacker.example:${port}`, `127.0.0.1:${port + 1}`, "127.0.0.1"]) {
      expect((await get(port, preview.base, "GET", { Host: host })).status).toBe(421);
    }
    // A phone's listener answers its own address only, not this computer's names.
    const phonePort = await preview.listen("network", "127.0.0.1");
    const phoneBase = preview.phoneBase() ?? "";
    expect((await get(phonePort, phoneBase)).status).toBe(200);
    const misnamed = { Host: `localhost:${phonePort}` };
    expect((await get(phonePort, phoneBase, "GET", misnamed)).status).toBe(421);
  });

  it("stops listening when closed", async () => {
    const { server: preview, port } = await started();
    preview.update(FIRST);
    await preview.close();
    server = undefined;

    await expect(get(port, preview.base)).rejects.toThrow();
  });
});

describe("a preview whose build fails for something the person can fix (#2859)", () => {
  const TOO_TALL: PreviewOutcome = {
    type: "preview-failed",
    detail: "image-too-tall",
    problem: { code: "image-too-tall", image: "menu" },
  };
  const SHOW = (path: string) => ({ event: "show", data: { page: path } });
  const STOPPED = { event: "stopped", data: {} };
  const WORKS = { event: "works", data: {} };

  /** A site named `name`, with or without the picture that's too tall. */
  const siteOf = (name: string, tall: boolean) => ({
    ...siteContent(name),
    media: tall
      ? [
          {
            id: "menu",
            name: "menu",
            fileName: "Menu.png",
            mimeType: "image/png" as const,
            hash: "a".repeat(64),
            alt: "",
          },
        ]
      : [],
  });

  /** The real server, opening and builder, over a worker answered by the test. */
  async function opened() {
    const made = fakeWorker();
    const opening = createOpening(
      {
        ...fakePreview().deps,
        startServer: () => {
          server = createPreviewServer();
          return server;
        },
        startBuilder: (onBuilt, readMedia) =>
          createPreviewBuilder(() => made.worker, { onBuilt, readMedia }),
      },
      { stopping: () => undefined, phoneStopped: () => undefined },
    );
    const asked = (count: number) =>
      expect.poll(() => made.jobs.length, { interval: 5 }).toBe(count);
    /** The build under way ends with `outcome`. */
    const finish = (outcome: PreviewOutcome) =>
      made.answer({ id: made.jobs.at(-1)?.id, ...outcome });
    /** *Preview* pressed with `name`'s site. */
    const press = async (name: string, tall: boolean) => {
      await opening.take(siteOf(name, tall));
      const { port } = await opening.listen(SITE_A, "local");
      if (server === undefined) throw new Error("No server started");
      return { preview: server, port };
    };
    /** An edit, built at once only while a browser shows the preview, as `preview-ipc.ts` does. */
    const edit = async (name: string, tall: boolean) => {
      await opening.take(siteOf(name, tall));
      if ((server?.watching() ?? 0) > 0) opening.build();
    };
    return { asked, finish, press, edit };
  }

  /** A browser tab at `path`: what its page was, and what its script is told. */
  async function tabAt(preview: PreviewServer, port: number, path: string, tab: string) {
    const served = await get(port, `${preview.base}${path}`);
    const stream = events(
      port,
      preview.base,
      `?page=${path}&v=${versionIn(served.body)}&tab=${tab}`,
    );
    const stop = await stream.opened;
    return { served, stop, told: stream.received };
  }

  it("sends a browser opened while the build ran to what went wrong, not left on the old page", async () => {
    const { asked, finish, press } = await opened();
    const { preview, port } = await press("One", false);
    await asked(1);
    finish(FIRST);
    await expect.poll(async () => (await get(port, preview.base)).status).toBe(200);
    // It worked, and its tab was closed.
    const closed = await tabAt(preview, port, "index.html", "closed");
    closed.stop();
    await expect.poll(() => preview.watching()).toBe(0);

    // A picture too tall is added, and Preview pressed: the browser gets the page there is.
    await press("Two", true);
    await asked(2);
    const early = await tabAt(preview, port, "index.html", "early");
    expect(early.served.status).toBe(200);
    // Another's page is there, its script not yet connected.
    const late = await servedAt(preview, port);
    finish(TOO_TALL);

    await expect.poll(() => early.told).toEqual([RELOAD]);
    expect(await toldOnConnect(preview, port, `?page=index.html&v=${late}&tab=late`)).toEqual([
      RELOAD,
    ]);
    expect(await get(port, preview.base)).toMatchObject({
      status: 503,
      body: expect.stringContaining("Menu.png"),
    });
  });

  it("keeps a page already open, though the editor moves, until a build works", async () => {
    const { asked, finish, press, edit } = await opened();
    const { preview, port } = await press("One", false);
    await asked(1);
    finish(FIRST);
    const home = await tabAt(preview, port, "index.html", "open");

    await edit("Two", true);
    await asked(2);
    // Moved while that build runs: the page there is, in a tab that was open before it.
    home.stop();
    preview.show("services/about.html");
    const about = await tabAt(preview, port, "services/about.html", "open");
    finish(TOO_TALL);
    await expect.poll(() => about.told).toEqual([STOPPED]);

    // Moved again: its script goes there once told that the preview works.
    preview.show("index.html");
    await edit("Fixed", false);
    await asked(3);
    finish(changing("index.html", page("Fixed")));
    await expect
      .poll(() => about.told)
      .toEqual([
        STOPPED,
        SHOW("index.html"),
        { event: "reload", data: { pages: ["index.html"], all: false } },
        WORKS,
      ]);
    expect((await get(port, preview.base)).body).toContain("Fixed");
  });

  it("tells a stream that dropped where things stand as it comes back", async () => {
    const { asked, finish, press, edit } = await opened();
    const { preview, port } = await press("One", false);
    await asked(1);
    finish(FIRST);
    const home = await tabAt(preview, port, "index.html", "open");
    const query = `?page=index.html&v=${versionIn(home.served.body)}&tab=open`;
    await edit("Two", true);
    await asked(2);
    finish(TOO_TALL);
    await expect.poll(() => home.told).toEqual([STOPPED]);

    home.stop();
    preview.show("services/about.html");
    expect(await toldOnConnect(preview, port, query)).toEqual([
      STOPPED,
      SHOW("services/about.html"),
    ]);
    await edit("Fixed", false);
    // Nothing shows the preview, so it's the page asked for that has it built.
    const fixed = get(port, preview.base);
    await asked(3);
    finish(changing("services/about.html", page("Fixed")));
    expect((await fixed).status).toBe(200);
    expect(await toldOnConnect(preview, port, query)).toEqual([WORKS]);
  });

  it("builds again for a browser still waiting when an edit has changed the site since", async () => {
    const { asked, finish, press, edit } = await opened();
    const { preview, port } = await press("One", true);
    await asked(1);
    const asking = held(preview);
    const waiting = get(port, preview.base);
    await asking;
    // The browser waits for its first page, so nothing shows the preview yet: the crop isn't built.
    expect(preview.watching()).toBe(0);
    await edit("Cropped", false);
    await asked(1);

    finish(TOO_TALL);
    await asked(2);
    finish(FIRST);
    expect(await waiting).toMatchObject({ status: 200, body: expect.stringContaining("Home") });
  });
});

describe("changedValues (3.2)", () => {
  const values = (colour: string) =>
    `${THEME_VALUES_MARKER}\n:root { --color-primary: ${colour}; }`;

  it("is the theme's values when they are all that changed", () => {
    expect(changedValues(`.a{}\n${values("red")}`, `.a{}\n${values("blue")}`)).toBe(values("blue"));
  });

  it("is none when anything before them changed, or a stylesheet has none", () => {
    expect(changedValues(`.a{}\n${values("red")}`, `.b{}\n${values("red")}`)).toBeUndefined();
    expect(changedValues(".a{}", `.a{}\n${values("red")}`)).toBeUndefined();
    expect(changedValues(`.a{}\n${values("red")}`, ".a{}")).toBeUndefined();
  });
});
