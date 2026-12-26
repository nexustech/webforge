import type { PageId } from "@webforge/model";
import { testSite } from "@webforge/model/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sessionWith } from "../testing/fixtures.js";
import { createErrorRetry, MIN_WAIT_MS } from "./error-retry.js";

const ABOUT = "page-about" as PageId;

beforeEach(() => {
  vi.useFakeTimers();
  busy = 0;
  const now = performance.now.bind(performance);
  vi.spyOn(performance, "now").mockImplementation(() => now() + busy);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

/** Time the window was busy drawing, which no timer sees. */
let busy = 0;

/**
 * The message of `part` over a site. Each try fails after `took` ms of drawing, or works while
 * `works` is set; `tries` counts them.
 */
function showing(part: "canvas" | "panel", took = 0) {
  const site = testSite([
    { type: "Heading", props: { id: "a", text: "A" } },
    { type: "Heading", props: { id: "b", text: "B" } },
  ]);
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("No home page");
  site.pages[ABOUT] = { ...structuredClone(home), id: ABOUT, slug: "about", title: "About" };
  site.pageOrder.push(ABOUT);
  const session = sessionWith(site);
  const retry = createErrorRetry(session, part);
  const count = { tries: 0, works: false };
  let stop = () => {};
  /** As React does: the message goes, and is back once the try has failed. */
  const show = () => {
    retry.shown();
    stop = retry.follow(() => {
      count.tries += 1;
      // Drawn once the change is over. A panel fails in one go, its message never leaving.
      if (part === "panel" && !count.works) {
        queueMicrotask(retry.shown);
        return;
      }
      queueMicrotask(() => {
        stop();
        busy += took;
        if (!count.works) setTimeout(show);
      });
    });
  };
  show();
  let text = 0;
  const edit = () =>
    session.edit("props", "Edited", (draft) => {
      draft.settings.general.name = `Name ${text++}`;
    });
  return { session, retry, count, edit, show, stop: () => stop() };
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe("createErrorRetry (#2841, #2870)", () => {
  it("tries the first change after a failure at once, whenever it comes", async () => {
    const { count, edit } = showing("panel");
    edit();
    expect(count.tries).toBe(1);
    await pass(MIN_WAIT_MS);
    edit();
    expect(count.tries).toBe(2);
  });

  it("makes two tries for a burst of changes: at the first, and once they stop", async () => {
    const { count, edit } = showing("panel");
    for (let key = 0; key < 10; key += 1) {
      edit();
      await pass(100);
    }
    expect(count.tries).toBe(1);
    await pass(MIN_WAIT_MS);
    expect(count.tries).toBe(2);
    await pass(60_000);
    expect(count.tries).toBe(2);
  });

  it("waits as long as a slow try took, from its end, while keys keep coming", async () => {
    const { count, edit } = showing("canvas", 2_800);
    edit();
    await pass(1);
    for (let key = 0; key < 10; key += 1) {
      edit();
      await pass(600);
    }
    expect(count.tries).toBe(1);
    await pass(2_199);
    expect(count.tries).toBe(1);
    await pass(1);
    expect(count.tries).toBe(2);
  });

  it("tries an Undo, a Redo, a jump and another page at once, soon after a slow failure", async () => {
    const { session, count, edit } = showing("canvas", 2_800);
    edit();
    await pass(1);
    edit();
    expect(count.tries).toBe(1);
    for (const change of [
      () => session.history.undo(),
      () => session.history.redo(),
      () => session.history.jumpTo(null),
      () => session.showPage(ABOUT),
    ]) {
      const before = count.tries;
      change();
      expect(count.tries).toBe(before + 1);
      await pass(1);
    }
    // The wait the edit began went with the first of them.
    const { tries } = count;
    await pass(60_000);
    expect(count.tries).toBe(tries);
  });

  it("tries once for an Undo, though the document, the page and the history each say so", async () => {
    const { session, count, edit } = showing("panel");
    session.showPage(ABOUT);
    await pass(1_000);
    edit();
    await pass(1_000);
    session.showPage(session.history.document.getState().homePageId);
    await pass(1_000);
    const { tries } = count;
    session.history.undo();
    expect(session.ui.getState().pageId).toBe(ABOUT);
    await pass(1_000);
    expect(count.tries).toBe(tries + 1);
  });

  it("follows the selection and the device view for a panel, never for the canvas", async () => {
    for (const part of ["panel", "canvas"] as const) {
      const { session, count } = showing(part);
      session.select("a");
      await pass(1_000);
      session.setViewport("mobile");
      await pass(1_000);
      expect(count.tries).toBe(part === "panel" ? 2 : 0);
    }
  });

  it("makes two tries for an arrow key held down in Layers", async () => {
    const { session, count } = showing("panel");
    for (let row = 0; row < 20; row += 1) {
      session.select(row % 2 === 0 ? "a" : "b");
      await pass(30);
    }
    await pass(MIN_WAIT_MS);
    expect(count.tries).toBe(2);
  });

  it("takes the button's press for a try, so a key straight after its failure waits", async () => {
    const { retry, count, edit } = showing("panel");
    retry.pressed();
    retry.shown();
    edit();
    expect(count.tries).toBe(0);
    await pass(MIN_WAIT_MS);
    expect(count.tries).toBe(1);
  });

  it("takes a failure after a try that worked for a new one, tried at the next change", async () => {
    for (const [part, up] of [
      ["panel", 0],
      ["canvas", 1_100],
    ] as const) {
      const { count, edit, show } = showing(part, 2_800);
      count.works = true;
      edit();
      await pass(up);
      count.works = false;
      show();
      edit();
      expect(count.tries).toBe(2);
    }
  });

  it("tries nothing once the message has gone, a try waiting or not", async () => {
    const { session, count, edit, stop } = showing("panel");
    edit();
    await pass(0);
    edit();
    stop();
    session.history.undo();
    session.select("a");
    await pass(60_000);
    expect(count.tries).toBe(1);
  });
});
