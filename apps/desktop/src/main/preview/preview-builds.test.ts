import { PREVIEW_STYLESHEET } from "@webforge/pipeline/light";
import { afterEach, describe, expect, it } from "vitest";
import type { PreviewOutcome } from "../../shared/export-worker-protocol.js";
import { fakeWorker } from "../fake-worker.test-helper.js";
import { siteContent, withPicture } from "../site/site-content.test-helper.js";
import { fakePreview, SITE_A } from "./preview.test-helper.js";
import { createPreviewBuilder } from "./preview-builder.js";
import { createOpening } from "./preview-opening.js";
import { createPreviewServer, type PreviewBuild, type PreviewServer } from "./preview-server.js";
import {
  CSS,
  changing,
  events,
  FIRST,
  get,
  page,
  RELOAD,
  servedAt,
  text,
  toldOnConnect,
  versionIn,
} from "./preview-server.test-helper.js";

// The preview's server, opening and builder together, the worker's answers the test's own: what a
// browser is told as builds end, by when it asked and where the editor is.

const TOO_TALL: PreviewOutcome = {
  type: "preview-failed",
  detail: "image-too-tall",
  problem: { code: "image-too-tall", image: "menu" },
};
/** A failure that names nothing to fix. */
const UNNAMED: PreviewOutcome = { type: "preview-failed", detail: "worker-exit-1" };
const SHOW = (path: string) => ({ event: "show", data: { page: path } });
const STOPPED = { event: "stopped", data: {} };
const WORKS = { event: "works", data: {} };
const HOME = "index.html";
const ABOUT = "services/about.html";
const NEW = "new.html";

/** The build of a page just added, the menu of every other page changed with it. */
const ADDED: PreviewBuild = {
  type: "previewed",
  full: false,
  changed: [
    { path: HOME, data: page("Home, with a link") },
    { path: ABOUT, data: page("About, with a link") },
    { path: NEW, data: page("New") },
  ],
  removed: [],
};
const HOME_CHANGED = { event: "reload", data: { pages: [HOME], all: false } };

/** A site named `name`, with or without the picture that's too tall. */
const siteOf = (name: string, tall = false) =>
  tall ? withPicture(siteContent(name), "Menu.png") : siteContent(name);

let server: PreviewServer | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

/** The real server, opening and builder, over a worker answered by the test. */
function opened() {
  const made = fakeWorker();
  /** What reading a site's fonts and code waits for, or fails with. */
  let reading: Promise<void> = Promise.resolve();
  const fake = fakePreview();
  const opening = createOpening(
    {
      ...fake.deps,
      jobFor: async (...asked) => {
        await reading;
        return fake.deps.jobFor(...asked);
      },
      startServer: () => {
        server = createPreviewServer();
        return server;
      },
      startBuilder: (onBuilt, readMedia) =>
        createPreviewBuilder(() => made.worker, { onBuilt, readMedia }),
    },
    { stopping: () => undefined, phoneStopped: () => undefined },
  );
  const asked = (count: number) => expect.poll(() => made.jobs.length, { interval: 5 }).toBe(count);
  /** The build under way ends with `outcome`. */
  const finish = (outcome: PreviewOutcome) => made.answer({ id: made.jobs.at(-1)?.id, ...outcome });
  /** *Preview* pressed with `name`'s site. */
  const press = async (name: string, tall = false) => {
    await opening.take(SITE_A, siteOf(name, tall));
    const listening = await opening.listen(SITE_A, "local");
    if (listening === undefined) throw new Error("No server started");
    return { preview: listening.server, port: listening.port };
  };
  /** An edit, built at once only while a browser shows the preview. */
  const edit = (name: string, tall = false) => opening.take(SITE_A, siteOf(name, tall));
  /** An edit whose site isn't read until it's `read`, or fails to be. */
  const slowEdit = (name: string) => {
    const gate = Promise.withResolvers<void>();
    reading = gate.promise;
    const taken = edit(name);
    reading = Promise.resolve();
    return {
      read: async () => {
        gate.resolve();
        await taken;
      },
      fail: async () => {
        gate.reject(new Error("No fonts"));
        await expect(taken).rejects.toThrow("No fonts");
      },
    };
  };
  /** A preview built once, at the home page. */
  const built = async () => {
    const { preview, port } = await press("One");
    await asked(1);
    finish(FIRST);
    await expect.poll(async () => (await get(port, preview.base)).status).toBe(200);
    return { preview, port };
  };
  return { asked, finish, press, edit, slowEdit, built };
}

/** Resolves once `preview` has `count` browsers showing it or waiting for a page. */
const watched = (preview: PreviewServer, count: number) =>
  expect.poll(() => preview.watching(), { interval: 5 }).toBe(count);

/** A page asked for that `preview` holds, and its answer once it comes. */
async function heldPage(preview: PreviewServer, port: number, path: string) {
  const before = preview.watching();
  const answer = get(port, `${preview.base}${path}`);
  await watched(preview, before + 1);
  return { answer };
}

/** A browser whose page `path`, served as `html`, is in `tab`: what its script is told. */
async function connected(
  preview: PreviewServer,
  port: number,
  { path, html, tab, back = false }: { path: string; html: string; tab: string; back?: boolean },
) {
  const query = `?page=${path}&v=${versionIn(html)}&tab=${tab}${back ? "&back=1" : ""}`;
  const stream = events(port, preview.base, query);
  const stop = await stream.opened;
  return { stop, told: stream.received, html };
}

/** A browser tab at `path`: what its page was, and what its script is told. */
async function tabAt(preview: PreviewServer, port: number, path: string, tab: string) {
  const served = await get(port, `${preview.base}${path}`);
  return { served, ...(await connected(preview, port, { path, html: served.body, tab })) };
}

describe("a preview whose build fails for something the person can fix (#2859)", () => {
  it("sends a browser opened while the build ran to what went wrong, not left on the old page", async () => {
    const { asked, finish, press } = opened();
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
    const { asked, finish, press, edit } = opened();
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
    const { asked, finish, press, edit } = opened();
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
    const { asked, finish, press, edit } = opened();
    const { preview, port } = await press("One", true);
    await asked(1);
    // It waits for its first page, so the crop is built for it, behind the build under way.
    const waiting = await heldPage(preview, port, "");
    await edit("Cropped", false);
    await asked(1);

    finish(TOO_TALL);
    await asked(2);
    finish(FIRST);
    expect(await waiting.answer).toMatchObject({
      status: 200,
      body: expect.stringContaining("Home"),
    });
  });
});

describe("what was open when a build that fails was asked for (#2881)", () => {
  it("tells the tabs opened since the first build still waiting, whichever edit replaced it", async () => {
    const { asked, finish, edit, built } = opened();
    const { preview, port } = await built();
    const before = await tabAt(preview, port, HOME, "before");
    await edit("Two");
    await asked(2);
    await edit("Three", true);
    const after = await tabAt(preview, port, HOME, "after");
    await edit("Four", true);
    const last = await tabAt(preview, port, HOME, "last");

    // A good build, of an image no page shows: nobody has been told of the one behind it.
    finish(changing("assets/img/old.webp", new Uint8Array([1])));
    await asked(3);
    finish(TOO_TALL);

    await expect.poll(() => before.told).toEqual([RELOAD, STOPPED]);
    await expect.poll(() => after.told).toEqual([RELOAD, RELOAD]);
    await expect.poll(() => last.told).toEqual([RELOAD, RELOAD]);
  });

  it("tells a tab opened before a failure that wasn't said, once the next one is", async () => {
    const { asked, finish, edit, built } = opened();
    const { preview, port } = await built();
    const before = await tabAt(preview, port, HOME, "before");
    await edit("Two", true);
    await asked(2);
    const since = await tabAt(preview, port, HOME, "since");
    await edit("Three", true);

    finish(TOO_TALL);
    await asked(3);
    expect(since.told).toEqual([]);
    finish(TOO_TALL);

    await expect.poll(() => since.told).toEqual([RELOAD]);
    await expect.poll(() => before.told).toEqual([STOPPED]);
  });

  it("keeps a tab that was open before the build that failed, after an earlier failure", async () => {
    const { asked, finish, edit, built } = opened();
    const { preview, port } = await built();
    const first = await tabAt(preview, port, HOME, "first");
    await edit("Two", true);
    await asked(2);
    await edit("Three");
    finish(TOO_TALL);
    await asked(3);
    const open = await tabAt(preview, port, HOME, "open");
    await edit("Four", true);
    finish(changing(HOME, page("Three")));
    await asked(4);
    finish(TOO_TALL);
    // It was given the good build before this one was asked for, so it's kept as the first tab is.
    await expect.poll(() => open.told).toEqual([HOME_CHANGED, STOPPED]);
    await expect.poll(() => first.told).toEqual([HOME_CHANGED, STOPPED]);
  });

  it("asks for the latest build as a page is asked for, so its tab counts as opened since", async () => {
    const { asked, finish, edit, built } = opened();
    const { preview, port } = await built();
    // Nothing shows the preview, so it isn't built until a page is asked for.
    await edit("Two", true);
    const early = await get(port, preview.base);
    expect(early.status).toBe(200);
    await asked(2);

    const tab = await connected(preview, port, { path: HOME, html: early.body, tab: "early" });
    finish(TOO_TALL);
    await expect.poll(() => tab.told).toEqual([RELOAD]);
  });
});

describe("a page asked for that isn't in the last build (#2881)", () => {
  const NOT_THERE = {
    status: 404,
    body: expect.stringContaining("This page isn't in the preview"),
  };
  const NOT_READY = { status: 503, body: expect.stringContaining("isn't ready yet") };
  const IS_NEW = { status: 200, body: expect.stringContaining("New") };

  it("waits for the build that has it", async () => {
    const { asked, finish, press, built } = opened();
    const { preview, port } = await built();
    await press("Two");
    await asked(2);
    const { answer } = await heldPage(preview, port, NEW);
    finish(ADDED);
    expect(await answer).toMatchObject(IS_NEW);
  });

  it("goes on waiting when the first build to end hasn't got it, and another is coming", async () => {
    const { asked, finish, press, built } = opened();
    const { preview, port } = await built();
    await press("Two");
    await press("Three");
    const { answer } = await heldPage(preview, port, NEW);
    finish(changing(HOME, page("Two")));
    await asked(3);
    await watched(preview, 1);
    finish(ADDED);
    expect(await answer).toMatchObject(IS_NEW);
  });

  it("waits while the site is still being read, which it's then built for", async () => {
    const { asked, finish, slowEdit, built } = opened();
    const { preview, port } = await built();
    const slow = slowEdit("Two");
    const { answer } = await heldPage(preview, port, NEW);
    await slow.read();
    await asked(2);
    finish(ADDED);
    expect(await answer).toMatchObject(IS_NEW);
  });

  it("has an edit nothing was watching built, and waits for it", async () => {
    const { asked, finish, edit, built } = opened();
    const { preview, port } = await built();
    await edit("Two");
    const { answer } = await heldPage(preview, port, NEW);
    await asked(2);
    finish(ADDED);
    expect(await answer).toMatchObject(IS_NEW);
  });

  it("isn't there: said at once with nothing coming, or after the last build", async () => {
    const { asked, finish, press, built } = opened();
    const { preview, port } = await built();
    expect(await get(port, `${preview.base}${NEW}`)).toMatchObject(NOT_THERE);

    await press("Two");
    await asked(2);
    const { answer } = await heldPage(preview, port, NEW);
    finish(changing(HOME, page("Two")));
    expect(await answer).toMatchObject(NOT_THERE);
  });

  it("is only a page: an image that isn't there is said so at once, a build under way or not", async () => {
    const { asked, press, built } = opened();
    const { preview, port } = await built();
    await press("Two");
    await asked(2);
    for (const path of ["assets/img/gone.webp", "assets/gone.css", "favicon.ico"]) {
      expect((await get(port, `${preview.base}${path}`)).status, path).toBe(404);
    }
  });

  it("is told what stopped the build, or that the preview isn't ready when nothing says", async () => {
    const { asked, finish, press, built } = opened();
    const { preview, port } = await built();
    await press("Two");
    await asked(2);
    const unnamed = await heldPage(preview, port, NEW);
    finish(UNNAMED);
    expect(await unnamed.answer).toMatchObject(NOT_READY);

    await press("Three", true);
    await asked(3);
    const named = await heldPage(preview, port, NEW);
    finish(TOO_TALL);
    expect(await named.answer).toMatchObject({
      status: 503,
      body: expect.stringContaining("Menu.png"),
    });
  });

  it("isn't left waiting for a site that couldn't be read", async () => {
    const { slowEdit, built } = opened();
    const { preview, port } = await built();
    const slow = slowEdit("Two");
    const { answer } = await heldPage(preview, port, NEW);
    await slow.fail();
    expect(await answer).toMatchObject(NOT_READY);
  });

  it("goes on waiting past a site that couldn't be read when another is coming, or a build", async () => {
    const { asked, finish, slowEdit, built } = opened();
    const { preview, port } = await built();
    const first = slowEdit("Two");
    const second = slowEdit("Three");
    const { answer } = await heldPage(preview, port, NEW);
    await first.fail();
    await watched(preview, 1);
    await second.read();
    await asked(2);
    const third = slowEdit("Four");
    await third.fail();
    await watched(preview, 1);
    finish(ADDED);
    expect(await answer).toMatchObject(IS_NEW);
  });

  it("goes on waiting past a build that hasn't got it while a newer site is being read", async () => {
    const { asked, finish, press, slowEdit, built } = opened();
    const { preview, port } = await built();
    await press("Two");
    await asked(2);
    const { answer } = await heldPage(preview, port, NEW);
    const slow = slowEdit("Three");
    finish(changing(HOME, page("Two")));
    await slow.read();
    await asked(3);
    finish(ADDED);
    expect(await answer).toMatchObject(IS_NEW);
  });

  it("goes on waiting past a build that failed while a newer site is being read", async () => {
    const { asked, finish, press, slowEdit, built } = opened();
    const { preview, port } = await built();
    await press("Two");
    await asked(2);
    const { answer } = await heldPage(preview, port, NEW);
    const slow = slowEdit("Three");
    finish(UNNAMED);
    await watched(preview, 1);
    await slow.read();
    await asked(3);
    finish(ADDED);
    expect(await answer).toMatchObject(IS_NEW);
  });

  it("leaves a problem as it is when the next site can't be read", async () => {
    const { asked, finish, edit, slowEdit, built } = opened();
    const { preview, port } = await built();
    const open = await tabAt(preview, port, HOME, "open");
    await edit("Two", true);
    await asked(2);
    finish(TOO_TALL);
    await expect.poll(() => open.told).toEqual([STOPPED]);

    const slow = slowEdit("Three");
    const { answer } = await heldPage(preview, port, HOME);
    await slow.fail();
    expect(await answer).toMatchObject({ status: 503, body: expect.stringContaining("Menu.png") });
    // Nothing told it that the preview works.
    preview.show(ABOUT);
    await expect.poll(() => open.told).toEqual([STOPPED, SHOW(ABOUT)]);
  });
});

describe("a browser already open, and a page that isn't in the last build (#2881)", () => {
  /** A browser at the home page, an edit being built and the editor gone to the page it adds. */
  async function movedToNew() {
    const rig = opened();
    const { preview, port } = await rig.built();
    const home = await tabAt(preview, port, HOME, "open");
    await rig.edit("Two");
    await rig.asked(2);
    preview.show(NEW);
    return { ...rig, preview, port, home };
  }
  /** What it's told as the move waits: to stay, whatever move it still had to make. */
  const STAY = SHOW(HOME);

  it("goes there once it's built, and isn't told to reload the page it leaves", async () => {
    const { finish, home } = await movedToNew();
    finish(ADDED);
    await expect.poll(() => home.told).toEqual([STAY, SHOW(NEW)]);
  });

  it("goes there when the editor moved while the site was still being read", async () => {
    const { asked, finish, slowEdit, built } = opened();
    const { preview, port } = await built();
    const home = await tabAt(preview, port, HOME, "open");
    const slow = slowEdit("Two");
    preview.show(NEW);
    await slow.read();
    await asked(2);
    finish(ADDED);
    await expect.poll(() => home.told).toEqual([STAY, SHOW(NEW)]);
  });

  it("goes there when it was still loading as the editor moved", async () => {
    const { asked, finish, press, built } = opened();
    const { preview, port } = await built();
    await press("Two");
    await asked(2);
    const { body } = await get(port, `${preview.base}${HOME}`);
    preview.show(NEW);
    const home = await connected(preview, port, { path: HOME, html: body, tab: "loading" });
    finish(ADDED);
    await expect.poll(() => home.told).toEqual([STAY, SHOW(NEW)]);
  });

  it("goes there after a build that hasn't got the page, which it isn't told of", async () => {
    const { asked, finish, edit, home } = await movedToNew();
    await edit("Three");
    finish(changing(HOME, page("Two")));
    await asked(3);
    finish(ADDED);
    await expect.poll(() => home.told).toEqual([STAY, SHOW(NEW)]);
  });

  it("goes there to be told it isn't in the preview, when the last build hasn't got it", async () => {
    const { finish, home } = await movedToNew();
    finish(changing(HOME, page("Two")));
    await expect.poll(() => home.told).toEqual([STAY, SHOW(NEW)]);
  });

  it("goes at once to a page that's there, or that nothing is building", async () => {
    const { finish, preview, home } = await movedToNew();
    preview.show(ABOUT);
    await expect.poll(() => home.told).toEqual([STAY, SHOW(ABOUT)]);
    finish(changing(ABOUT, page("Two")));
    preview.show("gone.html");
    await expect.poll(() => home.told.at(-1)).toEqual(SHOW("gone.html"));
  });

  it.each([
    ["reloads", changing(HOME, page("Two")), RELOAD],
    ["takes the stylesheet", changing(PREVIEW_STYLESHEET, text.encode("body{}")), CSS],
  ])("stays when the page is undone, and %s for what it missed", async (_what, build, missed) => {
    const { asked, finish, edit, preview, home } = await movedToNew();
    await edit("Undone");
    finish(build);
    await asked(3);
    preview.show(HOME);
    await expect.poll(() => home.told).toEqual([STAY, SHOW(HOME), missed]);
  });

  it.each([
    ["its own page", []],
    ["another page, then its own", [ABOUT]],
  ])(
    "catches up when the editor goes on to %s before it has gone (it's hidden)",
    async (_what, before) => {
      const { finish, preview, home } = await movedToNew();
      // Its page changes with the build, which it isn't told, as it's to go to the new one.
      finish(ADDED);
      await expect.poll(() => home.told).toEqual([STAY, SHOW(NEW)]);
      for (const path of [...before, HOME]) preview.show(path);
      await expect
        .poll(() => home.told)
        .toEqual([STAY, SHOW(NEW), ...before.map(SHOW), SHOW(HOME), RELOAD]);
    },
  );

  it("can go back to its page by its address, once told the new one isn't in the preview", async () => {
    const { asked, finish, edit, preview, port, home } = await movedToNew();
    finish(changing(HOME, page("Two")));
    await expect.poll(() => home.told).toEqual([STAY, SHOW(NEW)]);
    home.stop();
    const typed = await tabAt(preview, port, HOME, "open");
    // The same for one whose page reloads as the move waits, with no build left to wait for.
    preview.show("gone.html");
    await expect.poll(() => typed.told).toEqual([SHOW("gone.html")]);
    await edit("Three");
    await asked(3);
    preview.show(NEW);
    await expect.poll(() => typed.told.at(-1)).toEqual(STAY);
    typed.stop();
    await watched(preview, 0);
    finish(changing(ABOUT, page("Three")));
    await expect.poll(async () => (await get(port, `${preview.base}${NEW}`)).status).toBe(404);
    const taken = await tabAt(preview, port, HOME, "open");
    await expect.poll(() => taken.told).toEqual([SHOW(NEW)]);
    taken.stop();
    const again = await tabAt(preview, port, HOME, "open");
    preview.update(changing(HOME, page("Four")));
    await expect.poll(() => again.told).toEqual([HOME_CHANGED]);
  });

  it("stays where the person has gone since by a link, and takes the build's changes", async () => {
    const { finish, preview, port, home } = await movedToNew();
    home.stop();
    const about = await tabAt(preview, port, ABOUT, "open");
    // And back home by another link: chosen too.
    about.stop();
    const again = await tabAt(preview, port, HOME, "open");
    finish(ADDED);
    await expect
      .poll(() => again.told)
      .toEqual([{ event: "reload", data: { pages: [HOME, ABOUT, NEW], all: false } }]);
  });

  it("stays where the person has gone by Back", async () => {
    const { finish, preview, port, home } = await movedToNew();
    home.stop();
    const back = await connected(preview, port, {
      path: HOME,
      html: home.html,
      tab: "open",
      back: true,
    });
    finish(ADDED);
    await expect
      .poll(() => back.told)
      .toEqual([{ event: "reload", data: { pages: [HOME, ABOUT, NEW], all: false } }]);
  });

  it("still goes there when its stream drops and comes back, or its page reloads, meanwhile", async () => {
    const { asked, finish, edit, preview, port, home } = await movedToNew();
    home.stop();
    // By itself, as a browser does: its page isn't asked for again. It changes meanwhile.
    await edit("Three");
    finish(changing(HOME, page("Two")));
    await asked(3);
    const back = await connected(preview, port, { path: HOME, html: home.html, tab: "open" });
    await expect.poll(() => back.told).toEqual([STAY]);
    // A reload kept while the browser was hidden is made as it's shown.
    back.stop();
    const reloaded = await tabAt(preview, port, HOME, "open");
    finish(ADDED);
    await expect.poll(() => reloaded.told).toEqual([STAY, SHOW(NEW)]);
    // It has been taken there, so the page it was on is one the person chooses from now on.
    reloaded.stop();
    (await tabAt(preview, port, NEW, "open")).stop();
    const chosen = await tabAt(preview, port, HOME, "open");
    preview.update(changing(HOME, page("Four")));
    await expect.poll(() => chosen.told).toEqual([HOME_CHANGED]);
  });

  it("still goes there when the build ends just as its page reloads", async () => {
    const { finish, preview, port, home } = await movedToNew();
    // Its page is asked for again, and the build ends before its old stream is seen to close.
    const { body } = await get(port, `${preview.base}${HOME}`);
    finish(ADDED);
    await expect.poll(() => home.told).toEqual([STAY, SHOW(NEW)]);
    home.stop();
    const reloaded = await connected(preview, port, { path: HOME, html: body, tab: "open" });
    await expect.poll(() => reloaded.told).toEqual([SHOW(NEW)]);
  });

  it("goes there once a build works, after one that failed or a site that couldn't be read", async () => {
    const { asked, finish, edit, slowEdit, home } = await movedToNew();
    finish(UNNAMED);
    const slow = slowEdit("Unread");
    await slow.fail();
    await edit("Three", true);
    await asked(3);
    finish(TOO_TALL);
    await expect.poll(() => home.told).toEqual([STAY, STOPPED]);
    await edit("Four");
    await asked(4);
    finish(ADDED);
    await expect.poll(() => home.told).toEqual([STAY, STOPPED, SHOW(NEW), WORKS]);
  });
});
