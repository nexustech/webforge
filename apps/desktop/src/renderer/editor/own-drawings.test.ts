import {
  copiedNodeId,
  type NodeDoc,
  type OwnDrawing,
  ownDrawingKey,
  type SharedSectionId,
  type SiteDoc,
  type StoredComponent,
} from "@webforge/model";
import { testComponent, testImage, testNode } from "@webforge/model/testing";
import { OWN_DRAWING_CLASSES, OWN_DRAWING_MAX } from "@webforge/site-components";
import { kindIn, leftOutBy } from "@webforge/site-components/catalogue-data";
import { createFakeEngine } from "@webforge/test-utils/renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComponentsApi, DrawResult } from "../../shared/ipc/components.js";
import { starterSite } from "../../shared/starter-site.js";
import { sessionWith } from "../testing/fixtures.js";
import {
  CLASSES_MAX,
  createOwnDrawings,
  DRAW_AGAIN_MS,
  UNSTYLED_MS,
  VARIANT_CLASSES_MAX,
} from "./own-drawings.js";

const card = testComponent("pricecard0000000", {
  label: "Price card",
  place: "section",
  fields: { title: { kind: "text", label: "Title" } },
  defaults: { title: "Our price" },
});
/** One with a place for a picture, a link and rich text. */
const placed = testComponent("placed0000000000", {
  label: "Placed",
  place: "section",
  fields: {
    photo: { kind: "media", label: "Photo" },
    more: { kind: "link", label: "More" },
    blurb: { kind: "richtext", label: "Blurb" },
  },
  defaults: {},
});
const badge = testComponent("badge00000000000", { label: "Badge", place: "section" });

const of = (component: StoredComponent, id: string, props: Record<string, unknown> = {}) =>
  testNode(component.type, id, props);

const contentOf = (site: SiteDoc, pageId = site.homePageId): NodeDoc[] => {
  const page = site.pages[pageId];
  if (page === undefined) throw new Error("No such page");
  return page.doc.content;
};

const drawn = (html: string): DrawResult => ({ status: "drawn", html });
const failed = (reason: Extract<DrawResult, { status: "failed" }>["reason"]): DrawResult => ({
  status: "failed",
  reason,
});

/**
 * The canvas of a site whose home page ends with `nodes`, with every draw it asks for: each waits
 * for `answer`. Its CSS has a drawing's classes at once, unless `noCss`.
 */
function setUp(nodes: readonly NodeDoc[], { unstyled = false, noCss = false } = {}) {
  const site = structuredClone(starterSite());
  site.components = { [card.id]: card, [badge.id]: badge, [placed.id]: placed };
  contentOf(site).push(...nodes);
  const session = sessionWith(site);
  const engine = createFakeEngine({ unstyled });
  const asks: { props: unknown; type: string; answer: (result: DrawResult) => Promise<void> }[] =
    [];
  const draw = vi.fn<ComponentsApi["draw"]>(
    (_session, component, props) =>
      new Promise((resolve) => {
        asks.push({
          props,
          type: component.descriptor.label,
          answer: async (result) => {
            resolve(result);
            await vi.advanceTimersByTimeAsync(0);
          },
        });
      }),
  );
  let trusted: () => void = () => undefined;
  let spoiled: () => void = () => undefined;
  const drawings = createOwnDrawings({
    draw,
    session,
    sessionId: () => "session",
    onTrusted: (listener) => {
      trusted = listener;
      return () => undefined;
    },
    onSpoiled: (listener) => {
      spoiled = listener;
      return () => undefined;
    },
  });
  if (!noCss) {
    drawings.classes.subscribe((classes) => drawings.styledWith(new Set(classes)));
  }
  const stop = drawings.connect(engine);
  /** What the canvas has for element `id`. */
  const shown = (id: string): OwnDrawing | undefined =>
    vi.mocked(engine.setDrawings).mock.lastCall?.[0]?.(id);
  const edit = (recipe: (content: NodeDoc[], site: SiteDoc) => void) =>
    session.history.run("Edited", (draft) => recipe(contentOf(draft), draft));
  const setTitle = (id: string, title: string) =>
    edit((content) => {
      const node = content.find((each) => each.props.id === id);
      if (node !== undefined) (node.props as Record<string, unknown>).title = title;
    });
  return {
    session,
    engine,
    asks,
    draw,
    drawings,
    stop,
    shown,
    edit,
    setTitle,
    trust: () => trusted(),
    spoil: () => spoiled(),
  };
}

describe("the site's own components drawn for the canvas (C4)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("asks with the component as stored and its own fields' values, and shows what comes", async () => {
    const { asks, draw, shown, drawings } = setUp([
      of(card, "a", { title: "Cakes", note: "Check", hidden: true }),
    ]);
    const { source, contract, descriptor } = card;
    expect(draw.mock.calls).toEqual([
      ["session", { source, contract, descriptor }, { title: "Cakes" }],
    ]);
    expect(shown("a")).toBeUndefined();

    await asks[0]?.answer(drawn('<p class="p-8 text-xl">Cakes</p>'));
    expect(shown("a")).toEqual({ html: '<p class="p-8 text-xl">Cakes</p>' });
    expect(drawings.classes.getState()).toEqual(expect.arrayContaining(["p-8", "text-xl"]));
  });

  it("says what it has of a page's drawings, as a build is given them (3.14)", async () => {
    const { asks, drawings, session, setTitle } = setUp([
      of(card, "a", { title: "Cakes" }),
      of(card, "b", { title: "Tarts" }),
    ]);
    const drawnOn = () => {
      const site = session.history.document.getState();
      return drawings.drawnOn(site, site.homePageId);
    };
    expect(drawnOn()).toEqual({});

    const before = drawings.count.getState();
    await asks[0]?.answer(drawn("<p>Cakes</p>"));
    expect(drawings.count.getState()).toBeGreaterThan(before);
    expect(drawnOn()).toEqual({
      [ownDrawingKey(card, { title: "Cakes" })]: { html: "<p>Cakes</p>" },
    });

    // Never one drawn from other values.
    setTitle("a", "Buns");
    expect(drawnOn()).toEqual({});
  });

  it("tells Site Check what's left out, by what the canvas drew and what main did (#2163)", async () => {
    const { asks, drawings, edit, setTitle, spoil } = setUp([of(card, "a", { title: "Cakes" })]);
    edit((_, site) => {
      const other = site.pageOrder.find((id) => id !== site.homePageId);
      contentOf(site, other).push(of(card, "b", { title: "Buns" }));
    });
    const reason = (title: string) => leftOutBy(drawings.catalogue(), of(card, "any", { title }));
    const reasons = () => ["Cakes", "Buns"].map(reason);
    // Nothing is said of one not drawn yet, and the same is the same object.
    expect(reasons()).toEqual([undefined, undefined]);
    const same = drawings.catalogue();
    edit((content) => content.push(testNode("Heading", "h", { text: "Hello" })));
    expect(drawings.catalogue()).toBe(same);

    await asks[0]?.answer(failed("threw"));
    expect(reasons()).toEqual(["values", undefined]);

    // The other page's, which only main has drawn, and more than the canvas finds in the first.
    const before = drawings.count.getState();
    const told = (title: string, problem: "values" | "loose-in-table") => ({
      [ownDrawingKey(card, { title })]: { problem },
    });
    drawings.told({ ...told("Cakes", "loose-in-table"), ...told("Buns", "values") });
    expect(drawings.count.getState()).toBeGreaterThan(before);
    expect(reasons()).toEqual(["loose-in-table", "values"]);

    // The same again, as each opening of Publish has it, is no news (#2937); fewer is.
    const known = [drawings.count.getState(), drawings.catalogue()];
    drawings.told({ ...told("Cakes", "loose-in-table"), ...told("Buns", "values") });
    expect([drawings.count.getState(), drawings.catalogue()]).toEqual(known);
    expect(drawings.catalogue()).toBe(known[1]);
    drawings.told(told("Cakes", "loose-in-table"));
    expect(reason("Buns")).toBeUndefined();
    drawings.told({ ...told("Cakes", "loose-in-table"), ...told("Buns", "values") });

    // Not of other values, nor once what main drew no longer holds.
    setTitle("a", "Pies");
    expect(reason("Pies")).toBeUndefined();
    spoil();
    expect(reason("Buns")).toBeUndefined();
  });

  it("forgets a time-out or a crash on main's word, and never stops a publish for one (#2163)", async () => {
    const { asks, drawings, shown, spoil } = setUp([of(card, "a", { title: "Cakes" })]);
    const leftOut = (catalogue = drawings.catalogueForPublish()) =>
      leftOutBy(catalogue, of(card, "any", { title: "Cakes" }));
    await asks[0]?.answer(failed("failing"));
    expect(shown("a")).toEqual({ problem: "code" });
    // Not known, as a build tries it once more.
    expect([leftOut(), leftOut(drawings.catalogue())]).toEqual([undefined, undefined]);

    // A publish found it at fault too: Site Check lists that, and the next publish tries it again.
    drawings.told({ [ownDrawingKey(card, { title: "Cakes" })]: { problem: "code" } });
    expect([leftOut(), leftOut(drawings.catalogue())]).toEqual([undefined, "code"]);

    // That one drew it, and main says so.
    spoil();
    expect(asks).toHaveLength(2);
    await asks[1]?.answer(drawn("<p>Cakes</p>"));
    expect(shown("a")).toEqual({ html: "<p>Cakes</p>" });
    expect(leftOut(drawings.catalogue())).toBeUndefined();
  });

  it("goes on showing what it drew when its component hangs with other values (#2163)", async () => {
    const { asks, drawings, shown } = setUp([
      of(card, "a", { title: "Cakes" }),
      of(card, "b", { title: "Buns" }),
    ]);
    await asks[0]?.answer(drawn("<p>Cakes</p>"));
    await asks[1]?.answer(failed("failing"));
    expect([shown("a"), shown("b")]).toEqual([{ html: "<p>Cakes</p>" }, { problem: "code" }]);
    expect(leftOutBy(drawings.catalogue(), of(card, "any", { title: "Buns" }))).toBeUndefined();
  });

  it("knows a draft's own components, and what was drawn of those it left alone (#2169)", async () => {
    const { drawings, asks, session } = setUp([of(card, "a")]);
    await vi.advanceTimersByTimeAsync(0);
    await asks[0]?.answer(failed("threw"));
    const site = session.history.document.getState();
    const made = testComponent("madehere00000000", { label: "Made here", place: "section" });
    const other = { ...badge, source: `${badge.source} // changed` };
    const draft: SiteDoc = {
      ...site,
      components: { ...site.components, [made.id]: made, [badge.id]: other },
    };
    const catalogue = drawings.catalogueOf(draft);
    expect(leftOutBy(catalogue, of(made, "m"))).toBeUndefined();
    expect(leftOutBy(catalogue, of(card, "any"))).toBe("values");
    // One it changed is known by its new code, not by what was drawn of the old (#3142).
    expect(leftOutBy(catalogue, of(other, "b"))).toBeUndefined();
    expect(kindIn(catalogue, other.type)).toBeDefined();
    expect(kindIn(drawings.catalogue(), made.type)).toBeUndefined();
    // The open site's own is the one kept.
    expect(drawings.catalogueOf(site)).toBe(drawings.catalogue());
    // So has the site before or after a step that changed neither its components nor its Media.
    expect(drawings.catalogueOf({ ...site, name: "Other" } as SiteDoc)).toBe(drawings.catalogue());
    expect(drawings.catalogueOf({ ...site, media: { ...site.media } })).not.toBe(
      drawings.catalogue(),
    );
  });

  it("stops a publish for a component that can't be compiled, or that main can't fit (#2163)", async () => {
    const { asks, drawings, spoil } = setUp([of(card, "a", { title: "Cakes" })]);
    const leftOut = (title: string) =>
      leftOutBy(drawings.catalogueForPublish(), of(card, "any", { title }));
    drawings.told({ [ownDrawingKey(card, { title: "Cakes" })]: { problem: "loose-in-table" } });
    expect(leftOut("Cakes")).toBe("loose-in-table");
    await asks[0]?.answer(failed("compile"));
    spoil();
    expect(leftOut("Cakes")).toBe("code");
    expect(asks).toHaveLength(1);
  });

  /** `count` cards' drawings, each with `each` classes that `name` gives, all different. */
  const drawnCards = async (count: number, each: number, name: (n: number) => string) => {
    const ids = Array.from({ length: count }, (_, at) => `c${at}`);
    const { asks, drawings } = setUp(ids.map((id) => of(card, id, { title: id })));
    const names = ids.map((_, at) => Array.from({ length: each }, (_e, n) => name(at * each + n)));
    for (const [at, list] of names.entries()) {
      await asks[at]?.answer(drawn(`<p class="${list.join(" ")}">Card</p>`));
    }
    return { classes: new Set(drawings.classes.getState()), names };
  };

  it("styles a page of twenty modest components, none with a class of another's (#2163)", async () => {
    const { classes, names } = await drawnCards(20, 60, (n) => `${n % 3 === 0 ? "md:" : ""}p-${n}`);
    expect(names.flat().filter((name) => !classes.has(name))).toEqual([]);
  });

  it.each([
    ["a variant", VARIANT_CLASSES_MAX, (n: number) => `max-[${n}px]:select`],
    ["none", CLASSES_MAX, (n: number) => `p-${n}`],
  ])(
    "keeps no more classes with %s than one compile takes, each drawing's or none",
    async (_, max, name) => {
      const { classes, names } = await drawnCards(10, 390, name);
      const has = names.map((list) => list.filter((each) => classes.has(each)).length);
      expect(has.every((count) => count === 0 || count === 390)).toBe(true);
      // The latest drawn, as it's the one being edited.
      expect(has.at(-1)).toBe(390);
      const kept = names.flat().filter((each) => classes.has(each)).length;
      expect(kept).toBeLessThanOrEqual(max);
      expect(kept).toBeGreaterThan(max - 2 * 390);
    },
  );

  it("says which on the page go without some of their styles, only past what the canvas takes", async () => {
    const ids = ["a", "b", "c"];
    const { asks, drawings, setTitle } = setUp(ids.map((id) => of(card, id, { title: id })));
    const lacking = () => [...drawings.unstyled.getState()];
    const always = OWN_DRAWING_CLASSES.filter((name) => name.includes(":")).length;
    const second = 400;
    const first = VARIANT_CLASSES_MAX - always - second;
    const html = (from: number, count: number) =>
      drawn(`<p class="${Array.from({ length: count }, (_, n) => `md:p-${from + n}`).join(" ")}">`);
    await asks[0]?.answer(html(0, first));
    await asks[1]?.answer(html(first, second));
    // At the very most, none does.
    expect(drawings.classes.getState()).toContain(`md:p-${first + second - 1}`);
    expect(lacking()).toEqual([]);

    // One more: the first that no longer fits beside the one that's edited goes without.
    await asks[2]?.answer(html(first + second, 1));
    expect(lacking()).toEqual(["b"]);
    expect(drawings.classes.getState()).not.toContain(`md:p-${first}`);

    // Back within it, all are styled again.
    setTitle("c", "Less");
    await asks[3]?.answer(drawn("<p>Less</p>"));
    expect(lacking()).toEqual([]);
    expect(drawings.classes.getState()).toContain(`md:p-${first}`);
  });

  it("stops saying so of one that has none of them now, and of all once the canvas has gone", async () => {
    const ids = ["a", "b", "c"];
    const { asks, drawings, setTitle, stop } = setUp(ids.map((id) => of(card, id, { title: id })));
    const lacking = () => [...drawings.unstyled.getState()];
    // No two of them fit together.
    const count = Math.ceil(VARIANT_CLASSES_MAX / 2);
    for (const [at, id] of ids.entries()) {
      const classes = Array.from({ length: count }, (_, n) => `md:${id}-${n}`);
      await asks[at]?.answer(drawn(`<p class="${classes.join(" ")}">`));
    }
    expect(lacking()).toEqual(["a", "b"]);
    setTitle("b", "Plain");
    await asks[3]?.answer(drawn("<p>Plain</p>"));
    expect(lacking()).toEqual(["a"]);
    stop();
    expect(lacking()).toEqual([]);
  });

  it("keeps nothing of a drawing too long to show", async () => {
    const { asks, shown } = setUp([of(card, "a")]);
    await asks[0]?.answer(drawn(`<p>${"x".repeat(OWN_DRAWING_MAX)}</p>`));
    expect(shown("a")).toEqual({ problem: "values" });
  });

  it("asks for nothing until the canvas has shown the site (S42)", () => {
    const { engine, asks, setTitle } = setUp([of(card, "a"), of(badge, "b")], { unstyled: true });
    setTitle("a", "Changed");
    vi.advanceTimersByTime(10 * DRAW_AGAIN_MS);
    expect(asks).toHaveLength(0);
    engine.showStyled();
    expect(asks.map(({ type }) => type)).toEqual(["Price card", "Badge"]);
  });

  it("asks once at a time for each component, with the latest values, the last drawing staying", async () => {
    const { asks, shown, setTitle } = setUp([of(card, "a", { title: "1" }), of(badge, "b")]);
    await asks[0]?.answer(drawn("<p>1</p>"));
    for (const title of ["12", "123", "1234"]) setTitle("a", title);
    // The badge's, still under way, holds up nothing of the card's.
    expect(asks.map(({ props }) => props)).toEqual([{ title: "1" }, {}, { title: "12" }]);
    expect(shown("a")).toEqual({ html: "<p>1</p>" });

    await asks[2]?.answer(drawn("<p>12</p>"));
    // What's being typed is followed, and the next ask skips to the latest.
    expect(shown("a")).toEqual({ html: "<p>12</p>" });
    expect(asks[3]?.props).toEqual({ title: "1234" });
    await asks[3]?.answer(drawn("<p>1234</p>"));
    expect(shown("a")).toEqual({ html: "<p>1234</p>" });
    expect(asks).toHaveLength(4);
  });

  it("asks for nothing it has: a duplicate, an undo, a page shown again, another element changed", async () => {
    const { session, asks, shown, edit, setTitle } = setUp([of(card, "a", { title: "1" })]);
    await asks[0]?.answer(drawn("<p>1</p>"));
    edit((content) => content.push(of(card, "copy", { title: "1" })));
    expect(shown("copy")).toBe(shown("a"));
    setTitle("a", "2");
    await asks[1]?.answer(drawn("<p>2</p>"));
    session.history.undo();
    expect(shown("a")).toEqual({ html: "<p>1</p>" });

    const home = session.ui.getState().pageId;
    const other = Object.values(session.history.document.getState().pages).find(
      ({ id }) => id !== home,
    );
    if (other === undefined) throw new Error("No other page");
    session.showPage(other.id);
    expect(shown("a")).toBeUndefined();
    session.showPage(home);
    expect(shown("a")).toEqual({ html: "<p>1</p>" });
    edit((content) => content.unshift(testNode("Hero", "hero")));
    expect(asks).toHaveLength(2);
  });

  it("asks for nothing as a picture, a link or a text changes for another, but as one comes or goes", async () => {
    const { asks, shown, edit } = setUp([
      of(placed, "a", {
        photo: { mediaId: "cake", alt: "A" },
        more: { kind: "url", href: "https://a.example" },
        blurb: "<p>A</p>",
      }),
    ]);
    const set = (props: Record<string, unknown>) =>
      edit((content) => {
        const node = content.find((each) => each.props.id === "a");
        if (node !== undefined) Object.assign(node.props, props);
      });
    await asks[0]?.answer(drawn("<p>Hi</p>"));
    const drawing = shown("a");
    expect(drawing).toEqual({ html: "<p>Hi</p>" });

    for (const alt of ["A c", "A ca", "A cake"]) set({ photo: { mediaId: "cake", alt } });
    set({ photo: { mediaId: "bun" } });
    set({ more: { kind: "url", href: "https://b.example" } });
    set({ blurb: "<p>Another</p>" });
    expect(asks).toHaveLength(1);
    expect(shown("a")).toBe(drawing);

    set({ blurb: "<p></p>" });
    expect(asks).toHaveLength(2);
  });

  it("draws a picture gone from Media as none, and again once an Undo brings it back (#2163)", async () => {
    const cake = testImage("cake");
    const { asks, drawings, edit, session, shown } = setUp([
      of(placed, "a", { photo: { mediaId: "cake" } }),
    ]);
    expect(asks.map((ask) => ask.props)).toEqual([{}]);
    await asks[0]?.answer(drawn("<p></p>"));
    const reason = () =>
      leftOutBy(drawings.catalogue(), of(placed, "any", { photo: { mediaId: "cake" } }));
    expect(reason()).toBe("empty");

    edit((_, site) => {
      site.media[cake.id] = cake;
    });
    expect(asks.at(-1)?.props).toEqual({ photo: { mediaId: "cake" } });
    await asks.at(-1)?.answer(drawn('<img data-wf-field="photo">'));
    expect(reason()).toBeUndefined();
    session.history.undo();
    expect(shown("a")).toEqual({ html: "<p></p>" });
    expect(reason()).toBe("empty");
  });

  it("draws one in the Header, and in a copy of a shared section, by the id the canvas has", async () => {
    const { asks, shown, edit } = setUp([]);
    const shared = "shared-1" as SharedSectionId;
    edit((content, site) => {
      site.sharedSections[shared] = { id: shared, name: "Prices", section: of(card, "kept") };
      content.push({
        type: "SharedSectionCopy",
        props: { id: "copy", sharedSectionId: shared },
      } as NodeDoc);
      site.layout.header.push(of(badge, "top"));
    });
    for (const { answer, type } of [...asks]) await answer(drawn(`<p>${type}</p>`));
    expect(shown("top")).toEqual({ html: "<p>Badge</p>" });
    expect(shown(copiedNodeId("copy", "kept"))).toEqual({ html: "<p>Price card</p>" });
  });

  it.each(["threw", "too-large"] as const)(
    "says %s of the values alone, and asks again as they change",
    async (reason) => {
      const { asks, shown, setTitle } = setUp([
        of(card, "a", { title: "1" }),
        of(card, "b", { title: "2" }),
      ]);
      await asks[0]?.answer(failed(reason));
      await asks[1]?.answer(drawn("<p>2</p>"));
      expect(shown("a")).toEqual({ problem: "values" });
      expect(shown("b")).toEqual({ html: "<p>2</p>" });
      setTitle("a", "3");
      await asks[2]?.answer(drawn("<p>3</p>"));
      expect(shown("a")).toEqual({ html: "<p>3</p>" });
      // And back: what's wrong with those values is known.
      setTitle("a", "1");
      expect(shown("a")).toEqual({ problem: "values" });
      expect(asks).toHaveLength(3);
    },
  );

  it("says nothing of values already typed past", async () => {
    const { asks, shown, setTitle } = setUp([of(card, "a", { title: "1" })]);
    await asks[0]?.answer(drawn("<p>1</p>"));
    setTitle("a", "1.");
    setTitle("a", "1.5");
    await asks[1]?.answer(failed("threw"));
    expect(shown("a")).toEqual({ html: "<p>1</p>" });
    await asks[2]?.answer(drawn("<p>1.5</p>"));
    expect(shown("a")).toEqual({ html: "<p>1.5</p>" });
  });

  it.each([
    ["failing", "code"],
    ["compile", "code"],
    ["load", "code"],
    ["not-a-component", "code"],
    ["definition", "code"],
    ["newer", "newer"],
  ] as const)(
    "says %s of every element of the component, until its source changes",
    async (reason, problem) => {
      const { asks, shown, edit, setTitle } = setUp([of(card, "a"), of(card, "b", { title: "2" })]);
      await asks[0]?.answer(failed(reason));
      expect([shown("a"), shown("b")]).toEqual([{ problem }, { problem }]);
      setTitle("b", "3");
      expect(asks).toHaveLength(1);

      edit((_, site) => {
        site.components[card.id] = { ...card, source: "export default 2;" };
      });
      await asks[1]?.answer(drawn("<p>a</p>"));
      await asks[2]?.answer(drawn("<p>b</p>"));
      expect([shown("a"), shown("b")]).toEqual([{ html: "<p>a</p>" }, { html: "<p>b</p>" }]);
    },
  );

  it("asks again for code that wasn't trusted once some is, even while it was being asked", async () => {
    const { asks, shown, trust } = setUp([of(card, "a")]);
    await asks[0]?.answer({ status: "untrusted" });
    expect(shown("a")).toEqual({ problem: "untrusted" });
    trust();
    trust();
    expect(asks).toHaveLength(2);
    await asks[1]?.answer({ status: "untrusted" });
    await asks[2]?.answer(drawn("<p>a</p>"));
    expect(shown("a")).toEqual({ html: "<p>a</p>" });
  });

  it.each(["start", "stopped", "unknown", "closed", "stale-session"] as const)(
    "keeps what it shows on %s, and asks once more after a minute, then as the page changes",
    async (reason) => {
      const { asks, shown, setTitle } = setUp([of(card, "a", { title: "1" })]);
      await asks[0]?.answer(drawn("<p>1</p>"));
      setTitle("a", "2");
      await asks[1]?.answer(failed(reason));
      expect(shown("a")).toEqual({ html: "<p>1</p>" });
      await vi.advanceTimersByTimeAsync(DRAW_AGAIN_MS);
      expect(asks).toHaveLength(3);
      await asks[2]?.answer(failed(reason));
      await vi.advanceTimersByTimeAsync(10 * DRAW_AGAIN_MS);
      expect(asks).toHaveLength(3);
      // The page changed, so it may be asked once more again.
      setTitle("a", "3");
      await asks[3]?.answer(failed(reason));
      await vi.advanceTimersByTimeAsync(DRAW_AGAIN_MS);
      await asks[4]?.answer(drawn("<p>3</p>"));
      expect(shown("a")).toEqual({ html: "<p>3</p>" });
    },
  );

  it("says it shows an older drawing once drawing it again has failed twice, until it's drawn (#3213)", async () => {
    const { asks, drawings, setTitle, session } = setUp([of(card, "a", { title: "1" })]);
    const { outdated } = drawings;
    await asks[0]?.answer(drawn("<p>1</p>"));
    setTitle("a", "2");
    await asks[1]?.answer(failed("stopped"));
    expect(outdated.getState()).toBe(false);
    await vi.advanceTimersByTimeAsync(DRAW_AGAIN_MS);
    await asks[2]?.answer(failed("stopped"));
    expect(outdated.getState()).toBe(true);

    // Try Again: asked for at once, and said again at once if it fails.
    drawings.retry();
    expect(outdated.getState()).toBe(false);
    await asks[3]?.answer(failed("stopped"));
    expect(outdated.getState()).toBe(true);
    drawings.retry();
    await asks[4]?.answer(drawn("<p>2</p>"));
    expect(outdated.getState()).toBe(false);

    // An Undo to what's shown leaves nothing older.
    setTitle("a", "3");
    await asks[5]?.answer(failed("stopped"));
    await vi.advanceTimersByTimeAsync(DRAW_AGAIN_MS);
    await asks[6]?.answer(failed("stopped"));
    expect(outdated.getState()).toBe(true);
    session.history.undo();
    expect(outdated.getState()).toBe(false);
  });

  it("says so a minute after the first failure, however often the page changes meanwhile (#3213)", async () => {
    const { asks, drawings, setTitle } = setUp([of(card, "a", { title: "1" })]);
    const { outdated } = drawings;
    const told = vi.fn();
    outdated.subscribe(told);
    await asks[0]?.answer(drawn("<p>1</p>"));
    for (const title of ["2", "3", "4"]) {
      setTitle("a", title);
      await asks.at(-1)?.answer(failed("stopped"));
      expect(outdated.getState()).toBe(false);
      await vi.advanceTimersByTimeAsync(DRAW_AGAIN_MS / 3);
    }
    // Asked for once more at the first one's minute, not the last one's.
    expect(asks).toHaveLength(5);
    await asks[4]?.answer(failed("stopped"));
    expect(outdated.getState()).toBe(true);

    // Said once: no change to the page says it again, for a person who has closed the notice.
    for (const title of ["5", "6"]) {
      setTitle("a", title);
      await asks.at(-1)?.answer(failed("stopped"));
      await vi.advanceTimersByTimeAsync(DRAW_AGAIN_MS);
      await asks.at(-1)?.answer(failed("stopped"));
    }
    expect(told).toHaveBeenCalledOnce();

    setTitle("a", "7");
    await asks.at(-1)?.answer(drawn("<p>7</p>"));
    expect(outdated.getState()).toBe(false);
  });

  it("gives an element its whole minute again once it's drawn, also from older values (#3213)", async () => {
    const { asks, drawings, setTitle, shown } = setUp([of(card, "a", { title: "1" })]);
    const { outdated } = drawings;
    await asks[0]?.answer(drawn("<p>1</p>"));
    setTitle("a", "2");
    await asks[1]?.answer(failed("stopped"));
    await vi.advanceTimersByTimeAsync(DRAW_AGAIN_MS - 1_000);
    setTitle("a", "3");
    // Typed on while it was drawn: what came is shown, and the newest asked for.
    setTitle("a", "4");
    await asks[2]?.answer(drawn("<p>3</p>"));
    expect(shown("a")).toEqual({ html: "<p>3</p>" });
    await vi.advanceTimersByTimeAsync(2_000);
    await asks[3]?.answer(failed("stopped"));
    expect(outdated.getState()).toBe(false);

    await vi.advanceTimersByTimeAsync(DRAW_AGAIN_MS);
    await asks[4]?.answer(failed("stopped"));
    expect(outdated.getState()).toBe(true);
  });

  it("gives it its whole minute again after an Undo to what's drawn (#3213)", async () => {
    const { asks, drawings, setTitle, session } = setUp([of(card, "a", { title: "1" })]);
    await asks[0]?.answer(drawn("<p>1</p>"));
    setTitle("a", "2");
    await asks[1]?.answer(failed("stopped"));
    session.history.undo();
    await vi.advanceTimersByTimeAsync(2 * DRAW_AGAIN_MS);
    setTitle("a", "3");
    await asks[2]?.answer(failed("stopped"));
    expect(asks).toHaveLength(3);
    expect(drawings.outdated.getState()).toBe(false);
  });

  it("doesn't ask again at once for one whose first minute ends while it's being drawn (#3213)", async () => {
    const { asks, drawings, setTitle } = setUp([of(card, "a", { title: "1" })]);
    await asks[0]?.answer(drawn("<p>1</p>"));
    setTitle("a", "2");
    await asks[1]?.answer(failed("stopped"));
    await vi.advanceTimersByTimeAsync(DRAW_AGAIN_MS / 2);
    setTitle("a", "3");
    await vi.advanceTimersByTimeAsync(DRAW_AGAIN_MS);
    await asks[2]?.answer(failed("stopped"));
    expect(drawings.outdated.getState()).toBe(true);
    expect(asks).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(DRAW_AGAIN_MS);
    expect(asks).toHaveLength(4);
  });

  it("counts each element's minute by itself (#3213)", async () => {
    const { asks, drawings, setTitle } = setUp([
      of(card, "a", { title: "1" }),
      of(card, "b", { title: "2" }),
    ]);
    await asks[0]?.answer(drawn("<p>1</p>"));
    await asks[1]?.answer(drawn("<p>2</p>"));
    setTitle("a", "3");
    await asks[2]?.answer(failed("stopped"));
    await vi.advanceTimersByTimeAsync(DRAW_AGAIN_MS / 2);
    setTitle("b", "4");
    await asks[3]?.answer(failed("stopped"));
    await asks[4]?.answer(failed("stopped"));
    // The first one's minute: drawn, so only the second is left, with half of its own to go.
    await vi.advanceTimersByTimeAsync(DRAW_AGAIN_MS / 2);
    await asks[5]?.answer(drawn("<p>3</p>"));
    await asks[6]?.answer(failed("stopped"));
    expect(drawings.outdated.getState()).toBe(false);
    await vi.advanceTimersByTimeAsync(DRAW_AGAIN_MS / 2);
    await asks[7]?.answer(failed("stopped"));
    expect(drawings.outdated.getState()).toBe(true);
  });

  it("says so at once when Try Again fails, also once the page has changed (#3213)", async () => {
    const { asks, drawings, setTitle } = setUp([of(card, "a", { title: "1" })]);
    await asks[0]?.answer(drawn("<p>1</p>"));
    setTitle("a", "2");
    await asks[1]?.answer(failed("stopped"));
    await vi.advanceTimersByTimeAsync(DRAW_AGAIN_MS);
    await asks[2]?.answer(failed("stopped"));
    setTitle("a", "3");
    await asks[3]?.answer(failed("stopped"));
    expect(drawings.outdated.getState()).toBe(true);

    drawings.retry();
    await asks[4]?.answer(failed("stopped"));
    expect(drawings.outdated.getState()).toBe(true);
  });

  it("stops saying so as the newer drawing comes, though that waits for its CSS (#3213)", async () => {
    const { asks, drawings, setTitle, shown } = setUp([of(card, "a", { title: "1" })], {
      noCss: true,
    });
    await asks[0]?.answer(drawn("<p>1</p>"));
    setTitle("a", "2");
    await asks[1]?.answer(failed("stopped"));
    await vi.advanceTimersByTimeAsync(DRAW_AGAIN_MS);
    await asks[2]?.answer(failed("stopped"));
    expect(drawings.outdated.getState()).toBe(true);

    drawings.retry();
    await asks[3]?.answer(failed("stopped"));
    setTitle("a", "3");
    expect(drawings.outdated.getState()).toBe(true);
    await asks[4]?.answer(drawn('<p class="p-4">3</p>'));
    expect(shown("a")).toEqual({ html: "<p>1</p>" });
    expect(drawings.outdated.getState()).toBe(false);
  });

  it("says nothing of one never drawn, one drawn from the same values, or once it has gone (#3213)", async () => {
    const { asks, drawings, setTitle, edit, spoil, stop } = setUp([of(card, "a", { title: "1" })]);
    const { outdated } = drawings;
    const failTwice = async (from: number) => {
      await asks[from]?.answer(failed("stopped"));
      await vi.advanceTimersByTimeAsync(DRAW_AGAIN_MS);
      await asks[from + 1]?.answer(failed("stopped"));
    };
    await failTwice(0);
    expect(asks).toHaveLength(2);
    expect(outdated.getState()).toBe(false);

    setTitle("a", "2");
    await asks[2]?.answer(drawn("<p>2</p>"));
    spoil();
    await failTwice(3);
    expect(asks).toHaveLength(5);
    expect(outdated.getState()).toBe(false);

    setTitle("a", "3");
    await failTwice(5);
    expect(outdated.getState()).toBe(true);
    edit((content) => void content.pop());
    expect(outdated.getState()).toBe(false);

    edit((content) => void content.push(of(card, "c", { title: "4" })));
    await asks[7]?.answer(drawn("<p>4</p>"));
    setTitle("c", "5");
    await failTwice(8);
    expect(outdated.getState()).toBe(true);
    stop();
    expect(outdated.getState()).toBe(false);
  });

  it("asks again for one of several elements that couldn't be drawn just then, once the next is", async () => {
    // Main answers a component's first slow compile so, for the element that asked: its second is
    // asked for by the next, and draws both.
    const { asks, shown } = setUp([of(card, "a", { title: "1" }), of(card, "b", { title: "2" })]);
    await asks[0]?.answer(failed("stopped"));
    expect(asks.map(({ props }) => props)).toEqual([{ title: "1" }, { title: "2" }]);
    await asks[1]?.answer(drawn("<p>2</p>"));
    expect([shown("a"), shown("b")]).toEqual([undefined, { html: "<p>2</p>" }]);
    await vi.advanceTimersByTimeAsync(DRAW_AGAIN_MS);
    await asks[2]?.answer(drawn("<p>1</p>"));
    expect(shown("a")).toEqual({ html: "<p>1</p>" });
    expect(asks).toHaveLength(3);
  });

  it("asks again for what main says no longer holds, what's shown staying meanwhile", async () => {
    const { asks, shown, setTitle, session, spoil } = setUp([of(card, "a", { title: "1" })]);
    await asks[0]?.answer(drawn("<p>spoiled</p>"));
    setTitle("a", "2");
    await asks[1]?.answer(drawn("<p>2</p>"));
    spoil();
    expect(shown("a")).toEqual({ html: "<p>2</p>" });
    expect(asks).toHaveLength(3);
    await asks[2]?.answer(drawn("<p>two</p>"));
    expect(shown("a")).toEqual({ html: "<p>two</p>" });
    // Nor is an older one kept, for an undo.
    session.history.undo();
    expect(asks[3]?.props).toEqual({ title: "1" });
    await asks[3]?.answer(drawn("<p>1</p>"));
    expect(shown("a")).toEqual({ html: "<p>1</p>" });
  });

  it("never asks on and on for two that break each other's view", async () => {
    const { asks, spoil, setTitle } = setUp([of(card, "a", { title: "1" })]);
    await asks[0]?.answer(drawn("<p>1</p>"));
    for (let round = 0; round < 5; round += 1) {
      spoil();
      await asks.at(-1)?.answer(drawn("<p>1</p>"));
    }
    expect(asks).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(DRAW_AGAIN_MS);
    await asks[2]?.answer(drawn("<p>1</p>"));
    spoil();
    await vi.advanceTimersByTimeAsync(10 * DRAW_AGAIN_MS);
    expect(asks).toHaveLength(3);
    // The page changed, so it's at once again.
    setTitle("a", "2");
    await asks[3]?.answer(drawn("<p>2</p>"));
    spoil();
    expect(asks).toHaveLength(5);
  });

  it("shows nothing that comes for an element deleted, a source changed, or a canvas gone", async () => {
    const { engine, asks, shown, edit, stop } = setUp([of(card, "a"), of(badge, "b")]);
    edit((content) =>
      content.splice(
        content.findIndex(({ props }) => props.id === "b"),
        1,
      ),
    );
    await asks[1]?.answer(drawn("<p>gone</p>"));
    expect(shown("b")).toBeUndefined();
    edit((_, site) => {
      site.components[card.id] = { ...card, source: "export default 2;" };
    });
    await asks[0]?.answer(drawn("<p>old</p>"));
    expect(shown("a")).toBeUndefined();
    const told = vi.mocked(engine.setDrawings).mock.calls.length;
    stop();
    await asks[2]?.answer(drawn("<p>new</p>"));
    expect(vi.mocked(engine.setDrawings).mock.calls).toHaveLength(told);
  });

  it("shows a drawing once the canvas has the CSS it needs, what was there staying meanwhile", async () => {
    const { asks, shown, setTitle, drawings } = setUp([of(card, "a", { title: "1" })], {
      noCss: true,
    });
    await asks[0]?.answer(drawn('<p class="p-8">1</p>'));
    expect(shown("a")).toBeUndefined();
    drawings.styledWith(new Set(OWN_DRAWING_CLASSES));
    expect(shown("a")).toBeUndefined();
    drawings.styledWith(new Set(drawings.classes.getState()));
    expect(shown("a")).toEqual({ html: '<p class="p-8">1</p>' });

    // One with the same classes shows at once, and one with another waits, a second at the most,
    // however many come after it.
    setTitle("a", "2");
    await asks[1]?.answer(drawn('<p class="p-8">2</p>'));
    expect(shown("a")).toEqual({ html: '<p class="p-8">2</p>' });
    setTitle("a", "3");
    await asks[2]?.answer(drawn('<p class="p-9">3</p>'));
    await vi.advanceTimersByTimeAsync(UNSTYLED_MS - 1);
    setTitle("a", "4");
    await asks[3]?.answer(drawn('<p class="p-10">4</p>'));
    expect(shown("a")).toEqual({ html: '<p class="p-8">2</p>' });
    await vi.advanceTimersByTimeAsync(1);
    expect(shown("a")).toEqual({ html: '<p class="p-10">4</p>' });
    // One with a class too long for any compile waits for the others alone, which it has.
    setTitle("a", "long");
    const long = `<p class="p-8 bg-[${"x".repeat(250)}]">long</p>`;
    drawings.styledWith(new Set([...OWN_DRAWING_CLASSES, "p-8"]));
    await asks[4]?.answer(drawn(long));
    expect(shown("a")).toEqual({ html: long });
    // A notice needs none of the site's CSS.
    setTitle("a", "5");
    await asks[5]?.answer(failed("threw"));
    expect(shown("a")).toEqual({ problem: "values" });
  });

  it("gives a drawing a second of its own to wait, once those before it no longer do", async () => {
    const { session, asks, shown, setTitle, drawings } = setUp([of(card, "a", { title: "1" })], {
      noCss: true,
    });
    drawings.styledWith(new Set(OWN_DRAWING_CLASSES));
    await asks[0]?.answer(drawn("<p>1</p>"));
    setTitle("a", "2");
    await asks[1]?.answer(drawn('<p class="p-8">2</p>'));
    await vi.advanceTimersByTimeAsync(UNSTYLED_MS / 2);
    // Undone, so nothing waits any more.
    session.history.undo();
    setTitle("a", "3");
    await asks[2]?.answer(drawn('<p class="p-9">3</p>'));
    await vi.advanceTimersByTimeAsync(UNSTYLED_MS - 1);
    expect(shown("a")).toEqual({ html: "<p>1</p>" });
    await vi.advanceTimersByTimeAsync(1);
    expect(shown("a")).toEqual({ html: '<p class="p-9">3</p>' });
  });

  it("gives each element a second of its own to wait", async () => {
    const { asks, shown } = setUp([of(card, "a"), of(badge, "b")], { noCss: true });
    await asks[0]?.answer(drawn('<p class="p-8">a</p>'));
    await vi.advanceTimersByTimeAsync(UNSTYLED_MS / 2);
    await asks[1]?.answer(drawn('<p class="p-9">b</p>'));
    await vi.advanceTimersByTimeAsync(UNSTYLED_MS / 2);
    expect(shown("a")).toEqual({ html: '<p class="p-8">a</p>' });
    await vi.advanceTimersByTimeAsync(UNSTYLED_MS / 2 - 1);
    expect(shown("b")).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(shown("b")).toEqual({ html: '<p class="p-9">b</p>' });
  });

  it("asks for the CSS of a drawing already styled too, as what it's there for may go", async () => {
    const { asks, shown, drawings } = setUp([of(card, "a")], { noCss: true });
    drawings.styledWith(new Set([...OWN_DRAWING_CLASSES, "btn"]));
    await asks[0]?.answer(drawn('<p class="btn">Buy</p>'));
    expect(shown("a")).toEqual({ html: '<p class="btn">Buy</p>' });
    expect(drawings.classes.getState()).toContain("btn");
  });

  it("asks for the CSS of what Webforge draws round a carousel's slides too (#2164)", async () => {
    const { asks, drawings } = setUp([of(card, "a")], { noCss: true });
    const slide = '<div data-wf-behaviour="slide" class="p-7">One</div>';
    const html = `<div data-wf-behaviour="carousel" aria-label="A">${slide}</div>`;
    await asks[0]?.answer(drawn(html));
    expect(drawings.classes.getState()).toEqual(
      expect.arrayContaining(["p-7", "grid-cols-[minmax(0,1fr)]"]),
    );
  });

  it("asks for the CSS that hides a larger picture's link where the picture is (#2164)", async () => {
    const { asks, drawings } = setUp([of(card, "a")], { noCss: true });
    const html = '<img data-wf-field="p" data-wf-behaviour="lightbox" class="hidden md:block">';
    await asks[0]?.answer(drawn(html));
    expect(drawings.classes.getState()).toEqual(
      expect.arrayContaining(["hidden", "md:block", "md:inline"]),
    );
  });

  it("never shows a drawing that waited for its CSS once it no longer holds, or its source changed", async () => {
    const { asks, shown, setTitle, edit, spoil, drawings } = setUp(
      [of(card, "a", { title: "1" })],
      { noCss: true },
    );
    drawings.styledWith(new Set(OWN_DRAWING_CLASSES));
    await asks[0]?.answer(drawn("<p>1</p>"));
    setTitle("a", "2");
    await asks[1]?.answer(drawn('<p class="p-8">spoiled</p>'));
    spoil();
    drawings.styledWith(new Set(drawings.classes.getState()));
    await vi.advanceTimersByTimeAsync(UNSTYLED_MS);
    expect(shown("a")).toEqual({ html: "<p>1</p>" });
    await asks[2]?.answer(drawn('<p class="p-8">2</p>'));
    expect(shown("a")).toEqual({ html: '<p class="p-8">2</p>' });

    setTitle("a", "3");
    await asks[3]?.answer(drawn('<p class="p-9">3</p>'));
    edit((_, site) => {
      site.components[card.id] = { ...card, source: `${card.source}\n` };
    });
    drawings.styledWith(new Set(drawings.classes.getState()));
    await vi.advanceTimersByTimeAsync(UNSTYLED_MS);
    expect(shown("a")).toEqual({ html: '<p class="p-8">2</p>' });
  });

  it("never brings back what an Undo took away, once what's shown no longer holds", async () => {
    const { asks, shown, setTitle, session, spoil } = setUp([of(card, "a", { title: "1" })]);
    await asks[0]?.answer(drawn("<p>1</p>"));
    setTitle("a", "2");
    session.history.undo();
    spoil();
    await asks[1]?.answer(drawn("<p>2</p>"));
    expect(shown("a")).toEqual({ html: "<p>1</p>" });
    expect(asks[2]?.props).toEqual({ title: "1" });
    await asks[2]?.answer(drawn("<p>one</p>"));
    expect(shown("a")).toEqual({ html: "<p>one</p>" });
  });

  it("never shows a drawing that waited for its CSS once an Undo brought back what's shown", async () => {
    const { asks, shown, setTitle, session, spoil, drawings } = setUp(
      [of(card, "a", { title: "1" })],
      { noCss: true },
    );
    drawings.styledWith(new Set(OWN_DRAWING_CLASSES));
    await asks[0]?.answer(drawn("<p>1</p>"));
    setTitle("a", "2");
    // So the first isn't kept, and the Undo has nothing to show in its place at once.
    spoil();
    await asks[1]?.answer(drawn('<p class="p-8">2</p>'));
    session.history.undo();
    await vi.advanceTimersByTimeAsync(UNSTYLED_MS);
    expect(shown("a")).toEqual({ html: "<p>1</p>" });
  });

  it("asks again for one with nothing shown yet, however often what waited no longer holds", async () => {
    const { asks, shown, spoil } = setUp([of(card, "a", { title: "1" })], { noCss: true });
    const answer = () => asks.at(-1)?.answer(drawn('<p class="p-8">1</p>'));
    await answer();
    spoil();
    await answer();
    for (let round = 0; round < 3; round += 1) {
      spoil();
      const before = asks.length;
      await vi.advanceTimersByTimeAsync(DRAW_AGAIN_MS);
      expect(asks).toHaveLength(before + 1);
      await answer();
    }
    await vi.advanceTimersByTimeAsync(UNSTYLED_MS);
    expect(shown("a")).toEqual({ html: '<p class="p-8">1</p>' });
  });

  it("never shows a drawing that waited for its CSS once its element, or the canvas, has gone", async () => {
    const { engine, asks, edit, stop, drawings } = setUp([of(card, "a"), of(badge, "b")], {
      noCss: true,
    });
    await asks[0]?.answer(drawn("<p>a</p>"));
    edit((content) =>
      content.splice(
        content.findIndex(({ props }) => props.id === "a"),
        1,
      ),
    );
    await asks[1]?.answer(drawn("<p>b</p>"));
    stop();
    drawings.styledWith(new Set(drawings.classes.getState()));
    await vi.advanceTimersByTimeAsync(10 * UNSTYLED_MS);
    expect(engine.setDrawings).not.toHaveBeenCalled();
  });

  it("does nothing for a site with none of its own", () => {
    const { engine, draw, edit } = setUp([]);
    edit((_, site) => {
      site.components = {};
    });
    edit((content) => content.push(testNode("Hero", "hero")));
    expect(draw).not.toHaveBeenCalled();
    expect(engine.setDrawings).not.toHaveBeenCalled();
  });
});
