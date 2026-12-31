import { ownDrawingKey, type SiteSnapshot } from "@webforge/model";
import { testComponent, testNode } from "@webforge/model/testing";
import { describe, expect, it, vi } from "vitest";
import type { DrawResult } from "../../shared/ipc/components.js";
import { siteContent } from "../site/site-content.test-helper.js";
import { type DrawOptions, type DrawOwn, drawOwnComponents } from "./site-drawings.js";

const card = testComponent("pricecard0000000");
const badge = testComponent("badge00000000000");
const SOURCES = { [card.id]: "card()", [badge.id]: "badge()" };

const own = (component: typeof card, id: string, text: string, props = {}) =>
  testNode(component.type, id, { text, ...props });

/** A site with `content` on its home page, and what drawing it for a build gives. */
function setUp(
  content: SiteSnapshot["pages"][number]["doc"]["content"],
  answer: (text: unknown, asked: number, afresh: boolean) => DrawResult = (text) => ({
    status: "drawn",
    html: `<p>${text}</p>`,
  }),
  layout: Partial<SiteSnapshot["layout"]> = {},
  shown = card,
) {
  const { snapshot } = siteContent("Bakery");
  const [home] = snapshot.pages;
  if (home === undefined) throw new Error("no home page");
  const site: SiteSnapshot = {
    ...snapshot,
    layout: { ...snapshot.layout, ...layout },
    components: { [card.id]: shown, [badge.id]: badge },
    pages: [{ ...home, doc: { ...home.doc, content } }],
  };
  let asked = 0;
  const draw = vi.fn<DrawOwn>(async (_component, props, { afresh }) => {
    asked += 1;
    return answer(props.text, asked, afresh);
  });
  const run = (options: Partial<DrawOptions> = {}, sources = SOURCES) =>
    drawOwnComponents(site, sources, { draw, ...options });
  const keyOf = (text: string, component = card) => ownDrawingKey(component, { text });
  return { draw, run, keyOf };
}

/** What names a "Cakes" card that couldn't be drawn. */
const cakes = { code: "not-drawn", item: "Own", page: "Home" };

const failed = (reason: Extract<DrawResult, { status: "failed" }>["reason"]): DrawResult => ({
  status: "failed",
  reason,
});

describe("what a site's own components draw for a build (C5, #2163)", () => {
  it("draws a picture gone from Media as none", async () => {
    const photo = testComponent("photo00000000000", {
      fields: { photo: { kind: "media", label: "Photo" } },
      defaults: {},
    });
    const { snapshot } = siteContent("Bakery");
    const [home] = snapshot.pages;
    if (home === undefined) throw new Error("no home page");
    const content = [testNode(photo.type, "a", { photo: { mediaId: "gone" } })];
    const site = {
      ...snapshot,
      components: { [photo.id]: photo },
      pages: [{ ...home, doc: { ...home.doc, content } }],
    };
    const draw = vi.fn<DrawOwn>(async () => ({ status: "drawn", html: "<p>None</p>" }));

    const drawn = await drawOwnComponents(site, { [photo.id]: "photo()" }, { draw });

    expect(draw.mock.calls[0]?.[1].photo).toBeUndefined();
    expect(drawn).toMatchObject({
      drawings: { [ownDrawingKey(photo, {})]: { html: "<p>None</p>" } },
    });
  });

  it("draws those alike once, on the page and in the Header and Footer, and none hidden", async () => {
    const holder = testNode("Columns", "columns", {
      column1: [own(card, "c", "Buns"), own(card, "d", "Hidden", { hidden: true })],
    });
    const { draw, run, keyOf } = setUp(
      [own(card, "a", "Cakes"), own(card, "b", "Cakes"), holder],
      undefined,
      { header: [own(badge, "e", "New")], footer: [own(badge, "f", "Open")] },
    );
    const onProgress = vi.fn();

    expect(await run({ onProgress })).toEqual({
      status: "drawn",
      drawings: {
        [keyOf("Cakes")]: { html: "<p>Cakes</p>" },
        [keyOf("Buns")]: { html: "<p>Buns</p>" },
        [keyOf("New", badge)]: { html: "<p>New</p>" },
        [keyOf("Open", badge)]: { html: "<p>Open</p>" },
      },
    });
    expect(new Set(draw.mock.calls.map(([, props]) => props.text)).size).toBe(4);
    expect(onProgress.mock.calls.map(([progress]) => progress)).toEqual(
      [0, 1, 2, 3].map((done) => ({ stage: "components", done, total: 4 })),
    );
  });

  it("asks for each with its own source, and never for one without", async () => {
    const { draw, run, keyOf } = setUp([own(card, "a", "Cakes"), own(badge, "b", "New")]);

    const drawn = await run({}, { [card.id]: "card()", [badge.id]: " " });

    expect(new Set(draw.mock.calls.map(([, props]) => props.text))).toEqual(new Set(["Cakes"]));
    expect(draw.mock.calls[0]?.[0]).toMatchObject({ source: "card()" });
    expect(drawn).toMatchObject({ drawings: { [keyOf("New", badge)]: { problem: "untrusted" } } });
  });

  it("goes on with one that's the component's own fault, saying which", async () => {
    const { run, keyOf } = setUp([own(card, "a", "Cakes")], () => failed("threw"));
    expect(await run()).toEqual({
      status: "drawn",
      drawings: { [keyOf("Cakes")]: { problem: "values" } },
    });
  });

  it("tries one Webforge couldn't draw just then once more", async () => {
    const once = setUp([own(card, "a", "Cakes")], (_text, asked) =>
      asked === 1 ? failed("start") : { status: "drawn", html: "<p>Cakes</p>" },
    );
    expect(await once.run()).toMatchObject({ status: "drawn" });

    const never = setUp([own(card, "a", "Cakes")], () => failed("start"));
    expect(await never.run()).toEqual({ status: "not-drawn", problem: cakes });
    // The second in a new view, or it would be refused one for a minute.
    expect(never.draw.mock.calls.map(([, , { afresh }]) => afresh)).toEqual([false, true]);
  });

  it("names one it can't draw by where it is, the first of those alike", async () => {
    const inHeader = setUp([own(badge, "b", "New")], () => failed("start"), {
      header: [own(badge, "a", "New")],
    });
    expect(await inHeader.run()).toMatchObject({ problem: { item: "Own", place: "header" } });
    const inFooter = setUp([], () => failed("start"), { footer: [own(badge, "a", "New")] });
    expect(await inFooter.run()).toMatchObject({ problem: { item: "Own", place: "footer" } });
  });

  it("tries a component that hung or crashed once more, after all the rest", async () => {
    const { draw, run, keyOf } = setUp(
      [own(card, "a", "Cakes"), own(card, "b", "Buns"), own(badge, "c", "New")],
      (text, _asked, afresh) => {
        mended ||= afresh;
        return text === "New" || mended
          ? { status: "drawn", html: `<p>${text}</p>` }
          : failed("failing");
      },
    );
    let mended = false;
    const onProgress = vi.fn();

    expect(await run({ onProgress })).toEqual({
      status: "drawn",
      drawings: {
        [keyOf("Cakes")]: { html: "<p>Cakes</p>" },
        [keyOf("Buns")]: { html: "<p>Buns</p>" },
        [keyOf("New", badge)]: { html: "<p>New</p>" },
      },
    });
    expect(
      draw.mock.calls.slice(0, 5).map(([, { text }, { afresh }]) => `${text} ${afresh}`),
    ).toEqual(["Cakes false", "Buns false", "New false", "Cakes true", "Buns false"]);
    // Never back, nor past the last.
    expect(onProgress.mock.calls.map(([{ done }]) => done)).toEqual([0, 0, 0, 1, 2]);
  });

  it("leaves out one that hangs then too, with no more tries of its component", async () => {
    const { draw, run, keyOf } = setUp([own(card, "a", "Cakes"), own(card, "b", "Buns")], () =>
      failed("failing"),
    );
    expect(await run()).toEqual({
      status: "drawn",
      drawings: { [keyOf("Cakes")]: { problem: "code" }, [keyOf("Buns")]: { problem: "code" } },
    });
    expect(draw.mock.calls.filter(([, , { afresh }]) => afresh)).toHaveLength(1);
  });

  it("goes on at once without one that hung in a preview", async () => {
    const { draw, run, keyOf } = setUp([own(card, "a", "Cakes")], () => failed("failing"));
    expect(await run({ goesOn: true })).toMatchObject({
      drawings: { [keyOf("Cakes")]: { problem: "code" } },
    });
    expect(draw.mock.calls.some(([, , { afresh }]) => afresh)).toBe(false);
  });

  it("gives one that hung, or couldn't be drawn, its one more try where it says so (#2937)", async () => {
    const hung = setUp([own(card, "a", "Cakes")], (_text, asked) =>
      asked === 1 ? failed("failing") : { status: "drawn", html: "<p>Cakes</p>" },
    );
    const how = { goesOn: true, triesAgain: true };
    expect(await hung.run(how)).toEqual({
      status: "drawn",
      drawings: { [hung.keyOf("Cakes")]: { html: "<p>Cakes</p>" } },
    });
    expect(hung.draw.mock.calls.filter(([, , { afresh }]) => afresh)).toHaveLength(1);
    // A passing fault twice over is no drawing, and stops nothing.
    const stopped = setUp([own(card, "a", "Cakes")], () => failed("stopped"));
    expect(await stopped.run(how)).toEqual({ status: "drawn", drawings: {} });
    expect(stopped.draw.mock.calls.some(([, , { afresh }]) => afresh)).toBe(true);
  });

  it("keeps a component's good drawings in a preview that couldn't draw another of its", async () => {
    const { run, keyOf } = setUp([own(card, "a", "Cakes"), own(card, "b", "Buns")], (text) =>
      text === "Buns" ? failed("stopped") : { status: "drawn", html: "<p>Cakes</p>" },
    );
    expect(await run({ goesOn: true })).toEqual({
      status: "drawn",
      drawings: { [keyOf("Cakes")]: { html: "<p>Cakes</p>" } },
    });
  });

  it("stops at once as it's cancelled, without waiting for the draw under way", async () => {
    const stop = new AbortController();
    const { draw, run } = setUp([own(card, "a", "Cakes")]);
    draw.mockImplementation(() => new Promise(() => undefined));
    const drawn = run({ signal: stop.signal });
    await vi.waitFor(() => expect(draw).toHaveBeenCalled());
    stop.abort();
    expect(await drawn).toEqual({ status: "cancelled" });
  });

  it("asks for all of them again until none has changed, as one may have broken another's", async () => {
    // "Buns" is drawn in the view "Cakes" broke, which only the draw after it shows.
    const { draw, run, keyOf } = setUp(
      [own(card, "a", "Buns"), own(badge, "b", "Cakes")],
      (text, asked) => ({ status: "drawn", html: text === "Buns" && asked === 1 ? "" : `${text}` }),
    );
    const onProgress = vi.fn();
    expect(await run({ onProgress })).toEqual({
      status: "drawn",
      drawings: { [keyOf("Buns")]: { html: "Buns" }, [keyOf("Cakes", badge)]: { html: "Cakes" } },
    });
    expect(draw).toHaveBeenCalledTimes(6);
    // How far it has come is told once: it never goes back.
    expect(onProgress).toHaveBeenCalledTimes(2);
  });

  it("stops a build whose drawings never settle, and a preview goes on", async () => {
    const never = () =>
      setUp([own(card, "a", "Cakes")], (_text, asked) => ({ status: "drawn", html: `${asked}` }));
    expect(await never().run()).toEqual({ status: "not-drawn", problem: cakes });
    expect(await never().run({ goesOn: true })).toMatchObject({ status: "drawn" });
  });

  it.each([
    ["\u202E Price\ncard", "Price card"],
    ["\u200B", "Untitled section"],
  ])("names one as it's shown everywhere: %j", async (label, item) => {
    const named = { ...card, descriptor: { ...card.descriptor, label, place: "section" as const } };
    const { run } = setUp([own(named, "a", "Cakes")], () => failed("start"), {}, named);
    expect(await run()).toEqual({ status: "not-drawn", problem: { ...cakes, item } });
  });

  it("goes on without it in a preview, and asks for that component no more", async () => {
    const { draw, run, keyOf } = setUp(
      [own(card, "a", "Cakes"), own(card, "b", "Buns"), own(badge, "c", "New")],
      (text) => (text === "New" ? { status: "drawn", html: "<p>New</p>" } : failed("stopped")),
    );
    expect(await run({ goesOn: true })).toEqual({
      status: "drawn",
      drawings: { [keyOf("New", badge)]: { html: "<p>New</p>" } },
    });
    expect(draw.mock.calls.filter(([, props]) => props.text === "Buns")).toEqual([]);
  });

  it("stops as it's cancelled, and when the site closes", async () => {
    const stop = new AbortController();
    const { draw, run } = setUp([own(card, "a", "Cakes"), own(card, "b", "Buns")], () => {
      stop.abort();
      return { status: "drawn", html: "<p>Cakes</p>" };
    });
    expect(await run({ signal: stop.signal })).toEqual({ status: "cancelled" });
    expect(draw).toHaveBeenCalledOnce();

    const closed = setUp([own(card, "a", "Cakes")], () => failed("closed"));
    expect(await closed.run({ goesOn: true })).toEqual({ status: "cancelled" });
    expect(closed.draw).toHaveBeenCalledOnce();
  });
});
