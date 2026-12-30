// @vitest-environment happy-dom

import { Puck, useGetPuck } from "@puckeditor/core";
import puckCss from "@puckeditor/core/puck.css?raw";
import {
  DEFAULT_THEME,
  type PageDoc,
  PICTURE_PLACE_CLASS,
  PICTURE_ROW_CLASS,
  PICTURE_STRIP_CLASS,
  TURNED_CARD_CLASS,
  UNPUBLISHED_BADGE_CLASS,
} from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import {
  type ComponentLibrary,
  EDITOR_RENDER_CONTEXT,
  OPTIONAL_TEXT_FIELDS,
  textValue,
  withStoredComponents,
} from "@webforge/site-components";
import { act, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { CanvasEngine } from "../canvas-engine.js";
import {
  ACTION_BAR,
  ACTION_BAR_ACTION,
  ACTION_BAR_LABEL,
  ACTIONS,
  ACTIONS_OVERLAY,
  CANVAS,
  CANVAS_EVEN_SECTIONS,
  CANVAS_ROOT,
  CANVAS_SHOWN_CARD,
  COMPONENT,
  COMPONENT_ATTRIBUTE,
  COMPONENT_DROP_ZONE,
  canvasChild,
  componentSelector,
  DISABLED_ATTRIBUTE,
  DRAGGING,
  DRAWER_ITEM,
  DROP_PREVIEW,
  EMPTY_TABLE_BODY,
  ENABLED_DROP_ZONE,
  ENTRY,
  elementOf,
  HOVERED_COMPONENT,
  INLINE_TEXT,
  LAYOUT,
  OVERLAY,
  OVERLAY_PORTAL,
  type PuckPrivateApi,
  puckPrivateApi,
  RICH_TEXT,
  RICH_TEXT_MENU,
  ROOT_DROP_ZONE,
  SELECTED_COMPONENT,
  STACKED_SLIDE,
  TABLE_ROW_WRAPPER,
  UNPUBLISHED_WRAPPER_ATTRIBUTE,
} from "./puck-dom.js";
import { createPuckEngine } from "./puck-engine.js";

// Puck's DOM contract (R8): every selector and private API the engine uses, checked against Puck
// as it is installed. A Puck upgrade that renames one fails here, not in the E2E suite.

const library: ComponentLibrary = {
  components: {
    Heading: {
      label: "Heading",
      fields: { text: { kind: "text", label: "Text", inline: true } },
      defaults: { text: "Heading" },
      render: ({ values }) => <h2>{textValue(values.text)}</h2>,
    },
    Text: {
      label: "Text",
      fields: { body: { kind: "richtext", label: "Text", inline: true } },
      defaults: { body: "<p>Text</p>" },
      render: ({ values }) => <div>{values.body as ReactNode}</div>,
    },
  },
};

const page: PageDoc = {
  root: { props: {} },
  content: [
    { type: "Heading", props: { id: "a", text: "Welcome" } },
    { type: "Text", props: { id: "t", body: "<p>Tell visitors what you do.</p>" } },
  ],
};

/** Lets Puck's effects and deferred dispatches run. */
async function settle(ms = 30): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
}

describe("Puck's DOM contract (R8)", () => {
  let element: HTMLDivElement;
  let engine: CanvasEngine;

  beforeEach(async () => {
    element = document.createElement("div");
    document.body.append(element);
    engine = createPuckEngine({ iframe: false });
    await act(async () => {
      engine.mount(element, { library, theme: { ...DEFAULT_THEME, preset: "test" } });
      engine.loadPage(page, { header: [], footer: [] });
    });
    await settle(50);
  });

  afterEach(async () => {
    engine.destroy();
    await settle();
    element.remove();
  });

  it("finds each element by its id, and every element's wrapper", () => {
    expect(element.querySelectorAll(COMPONENT)).toHaveLength(2);
    expect(element.querySelector(componentSelector("a"))?.getAttribute(COMPONENT_ATTRIBUTE)).toBe(
      "a",
    );
    expect(element.querySelector(componentSelector("a"))?.textContent).toContain("Welcome");
  });

  it("escapes a quote and a backslash in an id itself, so it builds a selector outside a page too (#1977)", () => {
    // As CSS reads a quoted value. Only the string is checked: happy-dom's selector parser can't
    // read an escaped quote, which browsers can, and a site's ids never hold one.
    expect(componentSelector('say "hi" \\ there')).toBe(
      `[${COMPONENT_ATTRIBUTE}="say \\"hi\\" \\\\ there"]`,
    );
  });

  it("finds the canvas root, the page's drop zone and the rich-text editor", () => {
    expect(element.querySelector(CANVAS)).not.toBeNull();
    expect(element.querySelector(CANVAS_ROOT)).not.toBeNull();
    expect(element.querySelector(ROOT_DROP_ZONE)).not.toBeNull();
    expect(element.querySelector(`${componentSelector("t")} ${RICH_TEXT}`)).not.toBeNull();
  });

  it("finds Puck's layout around the canvas: its rail, sidebars and their box (#274)", () => {
    for (const selector of Object.values(LAYOUT)) {
      expect(element.querySelector(selector), selector).not.toBeNull();
    }
  });

  it("finds the overlay of the selected element, and its action bar's box and layer", async () => {
    await act(async () => engine.select("a"));
    await settle();

    expect(element.querySelector(OVERLAY)).not.toBeNull();
    // LF-3 moves the bar's box; HOVERED_COMPONENT needs a real pointer: canvas-chrome.spec.ts.
    expect(element.querySelector(`${OVERLAY} ${ACTIONS_OVERLAY} ${ACTIONS}`)).not.toBeNull();
    expect(element.querySelector(`${SELECTED_COMPONENT} ${ACTIONS}`)).not.toBeNull();
    // Its action bar: the element's name, and its actions by their titles (A20).
    expect(element.querySelector(`${ACTIONS} ${ACTION_BAR}`)).not.toBeNull();
    expect(element.querySelector(`${ACTION_BAR} ${ACTION_BAR_LABEL}`)?.textContent).toMatch(
      /^Heading/,
    );
    expect(element.querySelector(`${ACTION_BAR} ${ACTION_BAR_ACTION}[title]`)).not.toBeNull();
  });

  it("draws the rich-text menu over a rich text being edited (A20)", async () => {
    await act(async () => engine.select("t"));
    await settle();
    // Over the canvas only: Puck's own fields, which had a menu of their own, aren't drawn (#1406).
    expect(element.querySelector(RICH_TEXT_MENU)).toBeNull();
    const editor = element.querySelector<HTMLElement>(`${componentSelector("t")} ${RICH_TEXT}`);
    await act(async () => {
      editor?.focus();
      editor?.dispatchEvent(new FocusEvent("focus"));
    });
    await settle();

    expect(element.querySelector(`${ACTION_BAR} ${RICH_TEXT_MENU}`)).not.toBeNull();
  });

  it("hovers an element with the pointer over its text, one element at a time (#399)", async () => {
    const heading = element.querySelector(componentSelector("a"));
    const text = element.querySelector(componentSelector("t"));
    const inline = heading?.querySelector(INLINE_TEXT);
    const editor = text?.querySelector(RICH_TEXT);
    if (heading == null || text == null || inline == null || editor == null) {
      throw new Error("the page isn't drawn as expected");
    }
    // Each hovered element's overlay, by the name its chip shows (SP-1).
    const hovered = () =>
      [...element.querySelectorAll(HOVERED_COMPONENT)].map((overlay) => overlay.textContent);
    const move = async (from: Element | null, to: Element) => {
      await act(async () => {
        from?.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: to }));
        to.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: from }));
      });
    };

    // Puck's text stops mouseover before it reaches the element (an overlay portal).
    await move(null, inline);
    expect(hovered()).toEqual([expect.stringMatching(/^Heading/)]);
    // From the Heading's text straight onto the Text's.
    await move(inline, editor);
    expect(hovered()).toEqual([expect.stringMatching(/^Text/)]);
  });

  it("keeps a hovered element hovered with the pointer on its +, until it leaves (#1129)", async () => {
    const heading = element.querySelector(componentSelector("a"));
    const text = element.querySelector(componentSelector("t"));
    // What the Heading draws, inside its wrapper, as a section's <section> fills the Section's.
    const drawn = heading?.querySelector("h2");
    if (heading == null || text == null || drawn == null) {
      throw new Error("the page isn't drawn as expected");
    }
    const hovered = () =>
      [...element.querySelectorAll(HOVERED_COMPONENT)].map((overlay) => overlay.textContent);
    const plus = () => element.querySelector('.wf-outline[data-wf-id="a"] .wf-add');
    const move = async (from: Element | null, to: Element) => {
      await act(async () => {
        from?.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: to }));
        to.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, relatedTarget: from }));
      });
      await settle();
    };
    // The mouseouts Puck's listener on the Heading's wrapper gets, each one ending its hover.
    let outs = 0;
    const count = () => {
      outs += 1;
    };
    heading.addEventListener("mouseout", count);

    await move(null, drawn);
    const add = plus();
    if (add === null) throw new Error("a hovered section has no +");
    // From inside the Heading onto its +, outside the wrapper, in Puck's overlay: the Heading
    // stays hovered, + and all.
    outs = 0;
    await move(drawn, add);
    expect(hovered()).toEqual([expect.stringMatching(/^Heading/)]);
    expect(plus()).toBe(add);
    expect(outs).toBe(0);
    // Back into the Heading: still hovered, with no hover ended and started again.
    await move(add, drawn);
    expect(outs).toBe(0);
    expect(plus()).toBe(add);
    // From the wrapper itself onto the +, and back onto the wrapper.
    await move(heading, add);
    await move(add, heading);
    expect(outs).toBe(0);
    expect(hovered()).toEqual([expect.stringMatching(/^Heading/)]);
    // Off the + onto the next element: that one alone is hovered, and the + goes.
    await move(drawn, add);
    await move(add, text);
    expect(outs).toBe(1);
    expect(hovered()).toEqual([expect.stringMatching(/^Text/)]);
    expect(plus()).toBeNull();
    heading.removeEventListener("mouseout", count);
  });

  it("draws a drag source as an item of Puck's drawer", async () => {
    const item = document.createElement("div");
    document.body.append(item);
    let remove = () => {};
    await act(async () => {
      remove = engine.addDragSource(item, "Heading");
    });
    await settle();

    expect(item.querySelector(DRAWER_ITEM)).not.toBeNull();
    await act(async () => remove());
    item.remove();
  });
});

describe("what Puck marks only while a drag goes on (A20)", () => {
  it("is still named in Puck's stylesheet as installed", () => {
    // A pointer drag that happy-dom can't make sets them; the E2E drags use them (drag.ts).
    const names = [
      DRAGGING,
      DROP_PREVIEW,
      `[${DISABLED_ATTRIBUTE}]`,
      ENTRY,
      OVERLAY_PORTAL,
    ].flatMap((selector) => [...selector.matchAll(/\[([a-z-]+)\]/g)].map(([, name]) => name));

    expect(names).toEqual([
      "data-puck-entry",
      "data-puck-dragging",
      "data-dnd-placeholder",
      "data-puck-line-placeholder",
      "data-puck-disabled",
      // What the chrome's styles name (#1975).
      "data-puck-entry",
      "data-puck-overlay-portal",
    ]);
    for (const name of names) expect(puckCss, name).toContain(`[${name}]`);
    // And the class of the zone a drag would drop in.
    const enabled = /_DropZone--isEnabled_/.exec(ENABLED_DROP_ZONE)?.[0];
    expect(enabled).toBeDefined();
    expect(puckCss).toContain(enabled);
  });
});

describe("the canvas's every second section (2.13d, A19)", () => {
  it("is every second section a visitor sees, in Puck's wrappers, as a build has them: none hidden, nor one of the site's own with nothing to show", async () => {
    const bands: ComponentLibrary = {
      components: {
        Band: {
          label: "Band",
          place: "section",
          fields: { text: { kind: "text", label: "Text", inline: true } },
          defaults: { text: "Band" },
          render: ({ values }) => <section>{textValue(values.text)}</section>,
        },
      },
    };
    const band = (id: string, hidden = false) => ({
      type: "Band",
      props: { id, text: id, ...(hidden ? { hidden: true } : {}) },
    });
    // One of the site's own components: a notice at first, then a section too.
    const own = testComponent("pricecard0000000", { place: "section" });
    const library = withStoredComponents(bands, [own]);
    const element = document.createElement("div");
    document.body.append(element);
    const engine = createPuckEngine({ iframe: false });
    await act(async () => {
      engine.mount(element, { library, theme: { ...DEFAULT_THEME, preset: "test" } });
      engine.loadPage(
        {
          root: { props: {} },
          content: [
            band("a"),
            band("b", true),
            { type: own.type, props: { id: "own" } },
            band("c"),
            band("d"),
            band("e"),
          ],
        },
        { header: [], footer: [] },
      );
    });
    await settle(50);

    const striped = () =>
      [...element.querySelectorAll(CANVAS_EVEN_SECTIONS)].map((section) => section.textContent);

    // The second and fourth shown, c and e: b is hidden in Layers, which the export leaves out.
    expect(striped()).toEqual(["c", "e"]);
    const drawing = { html: "<p>Drawn</p>" };
    await act(async () => engine.setDrawings(() => drawing));
    expect(element.querySelector("section.wf-own")?.textContent).toBe("Drawn");
    // Drawn, it's a section of the page's as the others are (C5, #2163).
    expect(striped()).toEqual(["Drawn", "d"]);
    // With only a hint to show, a build leaves it out: a button with no link, a picture not chosen.
    await act(async () => {
      engine.setSettings({ ...EDITOR_RENDER_CONTEXT, elementHint: () => "Add a link" });
      engine.setImages(
        () => null,
        () => "No image yet",
      );
    });
    for (const html of [
      '<a data-wf-field="-" class="btn">Go</a>',
      '<img data-wf-field="-" class="w-full">',
    ]) {
      const hinted = { html };
      await act(async () => engine.setDrawings(() => hinted));
      expect(element.querySelector("section.wf-own")?.textContent, html).not.toBe("");
      expect(striped(), html).toEqual(["c", "e"]);
    }
    engine.destroy();
    await settle();
    element.remove();
  });
});

describe("the canvas's main heading, with a component of the site's own (C5, #2163)", () => {
  it("is the first section's title until the component draws one, and again once it doesn't", async () => {
    const titled: ComponentLibrary = {
      components: {
        Titled: {
          label: "Titled",
          place: "section",
          fields: { title: { kind: "text", label: "Title" } },
          defaults: { title: "" },
          titleField: "title",
          render: ({ id, values, context }) => (
            <section className="t-titled" data-level={context.pageHeading === id ? "h1" : "h2"}>
              {textValue(values.title)}
            </section>
          ),
        },
      },
    };
    const own = testComponent("pricecard0000000", { place: "section" });
    const element = document.createElement("div");
    document.body.append(element);
    const engine = createPuckEngine({ iframe: false });
    await act(async () => {
      engine.mount(element, {
        library: withStoredComponents(titled, [own]),
        theme: { ...DEFAULT_THEME, preset: "test" },
      });
      engine.loadPage(
        {
          root: { props: {} },
          content: [
            { type: "Titled", props: { id: "a", title: "Our story" } },
            { type: own.type, props: { id: "own" } },
          ],
        },
        { header: [], footer: [] },
      );
    });
    await settle(50);
    const level = () => element.querySelector<HTMLElement>(".t-titled")?.dataset.level;
    const draws = async (html: string) => {
      await act(async () => engine.setDrawings(() => ({ html })));
      await settle();
    };

    expect(level()).toBe("h1");
    await draws("<h1>Cakes</h1>");
    expect(level()).toBe("h2");
    await draws("<h2>Cakes</h2>");
    expect(level()).toBe("h1");
    engine.destroy();
    await settle();
    element.remove();
  });
});

describe("the canvas's cards that take turns (#1641)", () => {
  /** A card drawn by a view of its own, as Webforge's are: its root takes no attribute of Puck's. */
  function CardView({ text }: { readonly text: ReactNode }) {
    // A row with a picture is told as a card that takes a turn is (#1635): "d" has a place for one.
    const picture = text === "d" ? PICTURE_PLACE_CLASS : PICTURE_ROW_CLASS;
    const turns = `card ${TURNED_CARD_CLASS} ${picture}`;
    return <div className={text === "featured" ? "card" : turns}>{text}</div>;
  }

  it("are Puck's wrappers of the cards that take one, the hidden and the others left out", async () => {
    const rows: ComponentLibrary = {
      components: {
        Row: {
          label: "Row",
          place: "section",
          fields: { items: { kind: "slot", label: "Cards", allow: ["Card"] } },
          defaults: { items: [] },
          render: ({ slots }) => {
            const Items = slots.items;
            return <section>{Items === undefined ? null : <Items className="row" />}</section>;
          },
        },
        Card: {
          label: "Card",
          place: "child",
          fields: { text: { kind: "text", label: "Text" } },
          defaults: { text: "" },
          render: ({ values }) => <CardView text={textValue(values.text)} />,
        },
      },
    };
    const card = (text: string, more: Readonly<Record<string, unknown>> = {}) => ({
      type: "Card",
      props: { id: text, text, ...more },
    });
    /** A page of one row, with its second card set to Don't Publish while `hidden`. */
    const rowOf = (hidden: boolean) => ({
      root: { props: {} },
      content: [
        {
          type: "Row",
          props: {
            id: "row",
            items: [
              card("a"),
              card("unpublished", hidden ? { hidden } : {}),
              card("b"),
              card("featured"),
              card("c"),
              card("d"),
            ],
          },
        },
      ],
    });
    const element = document.createElement("div");
    document.body.append(element);
    const engine = createPuckEngine({ iframe: false });
    await act(async () => {
      engine.mount(element, { library: rows, theme: { ...DEFAULT_THEME, preset: "test" } });
      engine.loadPage(rowOf(true), { header: [], footer: [] });
    });
    await settle(50);

    const turn = (n: number) =>
      [
        ...element.querySelectorAll(
          `.row > :nth-child(3n + ${n} of ${canvasChild(TURNED_CARD_CLASS)})`,
        ),
      ].map((wrapper) => wrapper.querySelector(".card")?.textContent);
    // The unpublished card is told by its badge, in its wrapper beside the card: without that hook
    // (renamed, moved, or not drawn) the colours after it would shift, with nothing else to say so.
    const badges = [...element.querySelectorAll(`.row > * > .${UNPUBLISHED_BADGE_CLASS}`)];
    expect(badges.map((badge) => badge.parentElement?.querySelector(".card")?.textContent)).toEqual(
      ["unpublished"],
    );
    // As the site counts them: the unpublished and the featured shift no other card's colour.
    const turns = () => [turn(1), turn(2), turn(3)];
    expect(turns()).toEqual([["a", "d"], ["b"], ["c"]]);
    // While "b" is dragged, dnd-kit keeps a copy of it beside it, which moves no other's colour.
    const [held] = element.querySelectorAll(
      `.row > :nth-child(3n + 2 of ${canvasChild(TURNED_CARD_CLASS)})`,
    );
    const place = held?.cloneNode(true) as Element;
    place.setAttribute("data-dnd-placeholder", "");
    held?.after(place);
    expect(turns()).toEqual([["a", "d"], ["b"], ["c"]]);
    // Rows with a picture, and with a place for one, each counted by themselves (#1635).
    expect(
      [PICTURE_ROW_CLASS, PICTURE_PLACE_CLASS].map((name) =>
        [...element.querySelectorAll(`.row > ${canvasChild(name)}`)].map(
          (wrapper) => wrapper.querySelector(".card")?.textContent,
        ),
      ),
    ).toEqual([["a", "b", "c"], ["d"]]);
    // Those a visitor sees, for a row that draws a single one differently (#1589): neither the
    // unpublished one nor the copy, which left in would make two of one.
    expect(
      [...element.querySelectorAll(`.row > ${CANVAS_SHOWN_CARD}`)].map(
        (wrapper) => wrapper.querySelector(".card")?.textContent,
      ),
    ).toEqual(["a", "b", "featured", "c", "d"]);
    // A wall counts them inside `:has()` (#1601), where CSS takes no other: the unpublished one is
    // told on its wrapper itself, and no longer once it's published.
    expect(CANVAS_SHOWN_CARD).not.toContain(":has(");
    const marked = () => [...element.querySelectorAll(`[${UNPUBLISHED_WRAPPER_ATTRIBUTE}]`)];
    expect(marked().map((wrapper) => wrapper.getAttribute(COMPONENT_ATTRIBUTE))).toEqual([
      "unpublished",
    ]);
    place.remove();
    await act(async () => engine.loadPage(rowOf(false), { header: [], footer: [] }));
    await settle(50);
    expect(marked()).toEqual([]);
    expect(element.querySelectorAll(`.row > ${CANVAS_SHOWN_CARD}`)).toHaveLength(6);
    engine.destroy();
    await settle();
    element.remove();
  });
});

describe("a section's text with a switch (#2966)", () => {
  it("draws no editor while it's off or was never set, and its own as it's turned on and off", async () => {
    const library: ComponentLibrary = {
      components: {
        Intro: {
          label: "Intro",
          place: "section",
          fields: OPTIONAL_TEXT_FIELDS,
          defaults: { showText: false, text: "<p>Starter</p>" },
          render: ({ id, values }) => (
            <section data-id={id}>
              {values.showText === true ? (values.text as ReactNode) : null}
            </section>
          ),
        },
      },
    };
    const element = document.createElement("div");
    document.body.append(element);
    const engine = createPuckEngine({ iframe: false });
    const load = async (switched: boolean) => {
      const props = { showText: switched, text: "<p>Baked each morning.</p>" };
      await act(async () => {
        engine.loadPage(
          {
            root: { props: {} },
            content: [
              { type: "Intro", props: { id: "stored" } },
              { type: "Intro", props: { id: "switched", ...props } },
            ],
          },
          { header: [], footer: [] },
        );
      });
      await settle(50);
    };
    const editors = () =>
      [...element.querySelectorAll(`section ${RICH_TEXT}`)].map((text) => [
        text.closest("section")?.getAttribute("data-id"),
        text.textContent,
      ]);
    await act(async () => {
      engine.mount(element, { library, theme: { ...DEFAULT_THEME, preset: "test" } });
    });
    for (const switched of [false, true, false, true]) {
      await load(switched);
      expect(editors()).toEqual(switched ? [["switched", "Baked each morning."]] : []);
    }
    engine.destroy();
    await settle();
    element.remove();
  });
});

describe("a slot drawn as a list (#1134)", () => {
  it("is Puck's drop zone as the <ol> the component asks for, its items in their wrappers", async () => {
    const steps: ComponentLibrary = {
      components: {
        Steps: {
          label: "Steps",
          place: "section",
          fields: { items: { kind: "slot", label: "Steps", allow: ["Step"] } },
          defaults: { items: [] },
          render: ({ slots }) => {
            const Items = slots.items;
            return (
              <section>{Items === undefined ? null : <Items as="ol" className="grid" />}</section>
            );
          },
        },
        Step: {
          label: "Step",
          place: "child",
          fields: { title: { kind: "text", label: "Title", inline: true } },
          defaults: { title: "Step" },
          render: ({ values }) => <li className="site-step">{textValue(values.title)}</li>,
        },
      },
    };
    const step = (id: string) => ({ type: "Step", props: { id, title: id } });
    const element = document.createElement("div");
    document.body.append(element);
    const engine = createPuckEngine({ iframe: false });
    await act(async () => {
      engine.mount(element, { library: steps, theme: { ...DEFAULT_THEME, preset: "test" } });
      engine.loadPage(
        {
          root: { props: {} },
          content: [{ type: "Steps", props: { id: "s", items: [step("one"), step("two")] } }],
        },
        { header: [], footer: [] },
      );
    });
    await settle(50);

    const list = element.querySelector("section > ol.grid");
    // Each step in its wrapper, in the list: a layout on the list itself (a grid) lays them out.
    expect(
      [...(list?.children ?? [])].map((wrapper) => [
        wrapper.matches(COMPONENT),
        wrapper.querySelector("li.site-step")?.textContent,
      ]),
    ).toEqual([
      [true, "one"],
      [true, "two"],
    ]);
    engine.destroy();
    await settle();
    element.remove();
  });
});

describe("slides on the canvas (#1597, #1667)", () => {
  it("are apart where they're one under another, not in a Gallery's row of pictures", () => {
    const strip = document.createElement("div");
    const slides = `<p ${COMPONENT_ATTRIBUTE}="a"></p><p ${COMPONENT_ATTRIBUTE}="b"></p>`;
    const zone = COMPONENT_DROP_ZONE.slice(1, -1);
    strip.innerHTML = [
      `<div data-wf-carousel-track><div ${zone}="stacked">${slides}</div></div>`,
      `<div data-wf-carousel-track><div ${zone}="row" class="${PICTURE_STRIP_CLASS}">${slides}</div></div>`,
    ].join("");

    const apart = [...strip.querySelectorAll(STACKED_SLIDE)];

    expect(
      apart.map((slide) => [
        slide.parentElement?.getAttribute(zone),
        slide.getAttribute(COMPONENT_ATTRIBUTE),
      ]),
    ).toEqual([["stacked", "b"]]);
  });
});

describe("a table's rows on the canvas (6.16c)", () => {
  // A table whose rows are elements in its slot, as a Table's are. Happy-dom lays nothing out, so
  // what the rows look like (their boxes, the outline, the hover size, the menu's place and the
  // drag's placeholder) is checked in a real canvas, by e2e/app/table.spec.ts; here, that the
  // canvas styles' selectors find Puck's markup around them as installed.
  const tables: ComponentLibrary = {
    components: {
      Rows: {
        label: "Rows",
        fields: { rows: { kind: "slot", label: "Rows", allow: ["Row"] } },
        defaults: { rows: [] },
        render: ({ slots }) => {
          const Rows = slots.rows;
          return <table>{Rows === undefined ? null : <Rows as="tbody" />}</table>;
        },
      },
      Row: {
        label: "Row",
        place: "child",
        fields: { cell: { kind: "text", label: "Cell", inline: true } },
        defaults: { cell: "Cell" },
        render: ({ values }) => (
          <tr>
            <td>{textValue(values.cell)}</td>
          </tr>
        ),
      },
    },
  };
  const row = (id: string) => ({ type: "Row", props: { id, cell: id } });

  let element: HTMLDivElement;
  let engine: CanvasEngine;

  beforeEach(async () => {
    element = document.createElement("div");
    document.body.append(element);
    engine = createPuckEngine({ iframe: false });
    await act(async () => {
      engine.mount(element, { library: tables, theme: { ...DEFAULT_THEME, preset: "test" } });
      engine.loadPage(
        {
          root: { props: {} },
          content: [{ type: "Rows", props: { id: "table", rows: [row("r1"), row("r2")] } }],
        },
        { header: [], footer: [] },
      );
    });
    await settle(50);
  });

  afterEach(async () => {
    engine.destroy();
    await settle();
    element.remove();
  });

  it("draws the slot as the table's body, each row in a wrapper of its own, the row its child", () => {
    const wrappers = [...element.querySelectorAll(TABLE_ROW_WRAPPER)];

    expect(wrappers.map((wrapper) => wrapper.getAttribute(COMPONENT_ATTRIBUTE))).toEqual([
      "r1",
      "r2",
    ]);
    expect(wrappers.map((wrapper) => wrapper.firstElementChild?.tagName)).toEqual(["TR", "TR"]);
    // The body is Puck's drop zone, so a drag finds its box; the table's own wrapper isn't a row's.
    expect(element.querySelector("table > tbody")?.matches(COMPONENT_DROP_ZONE)).toBe(true);
    expect(element.querySelector(componentSelector("table"))?.matches(TABLE_ROW_WRAPPER)).toBe(
      false,
    );
  });

  it("knows a table's body with no rows by Puck's class, not by what's in it (#1338)", async () => {
    const body = () => element.querySelector("table > tbody");
    expect(body()?.matches(EMPTY_TABLE_BODY)).toBe(false);
    await act(async () => {
      engine.loadPage(
        { root: { props: {} }, content: [{ type: "Rows", props: { id: "table", rows: [] } }] },
        { header: [], footer: [] },
      );
    });
    await settle(50);
    expect(body()?.matches(EMPTY_TABLE_BODY)).toBe(true);
  });

  it("measures a row by its wrapper while the row has no box of its own, other elements by theirs", () => {
    const tr = element.querySelector(`${componentSelector("r1")} > tr`) as HTMLElement | null;
    if (tr === null) throw new Error("no row");
    // As the canvas styles draw it, its wrapper the row. Set here by hand: happy-dom doesn't apply
    // the canvas's rule, which the Table's E2E (e2e/app/table.spec.ts) checks in Electron.
    tr.style.display = "contents";

    // What the hover size, the keyboard's menu and the spacing view measure.
    expect(elementOf(document, "r1")).toBe(tr.parentElement);
    expect(elementOf(document, "table")?.tagName).toBe("TABLE");
  });

  it("holds a dragged row's places between a cell and the table's wrapper (#1144)", () => {
    const td = element.querySelector(`${componentSelector("r1")} > tr > td`);
    const table = element.querySelector(componentSelector("table"));
    if (td === null || table === null) throw new Error("no cell");
    // Chromium's hit test lists a cell and then the table's wrapper, nothing between. Our Puck
    // patch (ADR 0007, item 10; patch-contract.test.tsx) walks up from the cell to find what's
    // between: the row's wrapper, which the drag library knows as the row (`data-puck-dnd`), and
    // the table's body, the rows' zone. Both must still be there, and below the table's wrapper.
    const between: Element[] = [];
    for (let at = td.parentElement; at !== null && at !== table; at = at.parentElement) {
      between.push(at);
    }

    expect(
      between.find((each) => each.hasAttribute("data-puck-dnd"))?.getAttribute("data-puck-dnd"),
    ).toBe("r1");
    expect(between.find((each) => each.matches(COMPONENT_DROP_ZONE))?.tagName).toBe("TBODY");
  });

  it("edits a cell where it is, and outlines a selected row with Puck's overlay", async () => {
    expect(
      element.querySelector(`${componentSelector("r1")} > tr td ${INLINE_TEXT}`),
    ).not.toBeNull();

    await act(async () => engine.select("r2"));
    await settle();

    expect(element.querySelector(OVERLAY)).not.toBeNull();
    expect(element.querySelector(`${ACTION_BAR} ${ACTION_BAR_LABEL}`)?.textContent).toMatch(/^Row/);
  });
});

describe("Puck's private API (R8)", () => {
  it("has what our Puck patch adds: the canvas zoom, and sending held-back rich text", async () => {
    let api: PuckPrivateApi | undefined;
    function Probe({ children }: { readonly children: ReactNode }) {
      api = puckPrivateApi(useGetPuck()());
      return <>{children}</>;
    }
    const element = document.createElement("div");
    document.body.append(element);
    const root = createRoot(element);
    await act(async () => {
      root.render(
        <Puck
          config={{ components: {} }}
          data={{ root: { props: {} }, content: [] }}
          overrides={{ puck: Probe }}
          iframe={{ enabled: false }}
        />,
      );
    });
    await settle();

    expect(api).toBeDefined();
    expect(typeof api?.getZoomConfig().zoom).toBe("number");
    // Nothing is being typed: nothing to send.
    expect(api?.flushRichText()).toBe(false);
    await act(async () => root.unmount());
    element.remove();
  });

  it("reports a missing private API as missing, not as a broken one", () => {
    expect(puckPrivateApi({})).toBeUndefined();
    expect(puckPrivateApi({ __private: { getZoomConfig: () => ({}) } })).toBeUndefined();
    expect(puckPrivateApi(null)).toBeUndefined();
  });
});
