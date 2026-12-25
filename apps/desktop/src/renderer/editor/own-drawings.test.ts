import {
  copiedNodeId,
  type NodeDoc,
  type SharedSectionId,
  type SiteDoc,
  type StoredComponent,
} from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import type { OwnDrawing } from "@webforge/site-components";
import { createFakeEngine } from "@webforge/test-utils/renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canvasChannels } from "../../shared/ipc/canvas.js";
import type { ComponentsApi, DrawResult } from "../../shared/ipc/components.js";
import { starterSite } from "../../shared/starter-site.js";
import { sessionWith } from "../testing/fixtures.js";
import { CLASSES_MAX, createOwnDrawings, DRAW_AGAIN_MS } from "./own-drawings.js";

const card = testComponent("pricecard0000000", {
  label: "Price card",
  place: "section",
  fields: { title: { kind: "text", label: "Title" } },
  defaults: { title: "Our price" },
});
const badge = testComponent("badge00000000000", { label: "Badge", place: "section" });

const of = (component: StoredComponent, id: string, props: Record<string, unknown> = {}) =>
  ({ type: component.type, props: { id, ...props } }) as NodeDoc;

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
 * for `answer`.
 */
function setUp(nodes: readonly NodeDoc[], { unstyled = false } = {}) {
  const site = structuredClone(starterSite());
  site.components = { [card.id]: card, [badge.id]: badge };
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
  const drawings = createOwnDrawings({
    draw,
    session,
    sessionId: () => "session",
    onTrusted: (listener) => {
      trusted = listener;
      return () => undefined;
    },
  });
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

  it("leaves out classes a compile of the canvas's CSS refuses, which would cost the page all of it", async () => {
    const { asks, drawings, session } = setUp([of(card, "a"), of(badge, "b")]);
    const long = `bg-[${"x".repeat(250)}]`;
    await asks[0]?.answer(drawn(`<p class="p-8 ${long}">Cakes</p>`));
    expect(drawings.classes.getState()).toContain("p-8");
    expect(drawings.classes.getState()).not.toContain(long);

    const many = Array.from({ length: 24_000 }, (_, n) => n.toString(36)).join(" ");
    await asks[1]?.answer(drawn(`<p class="${many} ">Badge</p>`));
    const candidates = drawings.classes.getState();
    expect(candidates).toHaveLength(CLASSES_MAX);
    const { theme } = session.history.document.getState();
    expect(canvasChannels.compileCss.request.safeParse([{ theme, candidates }]).success).toBe(true);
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
    edit((content) => content.unshift({ type: "Hero", props: { id: "hero" } } as NodeDoc));
    expect(asks).toHaveLength(2);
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
      setTitle("a", "3");
      await asks[3]?.answer(drawn("<p>3</p>"));
      expect(shown("a")).toEqual({ html: "<p>3</p>" });
    },
  );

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

  it("does nothing for a site with none of its own", () => {
    const { engine, draw, edit } = setUp([]);
    edit((_, site) => {
      site.components = {};
    });
    edit((content) => content.push({ type: "Hero", props: { id: "hero" } } as NodeDoc));
    expect(draw).not.toHaveBeenCalled();
    expect(engine.setDrawings).not.toHaveBeenCalled();
  });
});
