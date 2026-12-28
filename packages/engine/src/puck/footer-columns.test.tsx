// @vitest-environment happy-dom

import { DEFAULT_THEME, type LayoutDoc, type NodeDoc, type PageDoc } from "@webforge/model";
import { type ComponentLibrary, type RenderContext, siteLibrary } from "@webforge/site-components";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CanvasEngine } from "../canvas-engine.js";
import { COMPONENT } from "./puck-dom.js";
import { createPuckEngine } from "./puck-engine.js";

// The Footer on the canvas with nothing in its columns (#2983): Puck gives it a place to drop into,
// not what the place holds, so the engine finds whether the site would show any of it.

/** What the Footer was told each time it was drawn. */
const told: RenderContext["footerColumns"][] = [];

const real = siteLibrary.components.Footer;
if (real === undefined) throw new Error("no Footer");
const library: ComponentLibrary = {
  ...siteLibrary,
  components: {
    ...siteLibrary.components,
    Footer: {
      ...real,
      render: (props) => {
        told.push(props.context.footerColumns);
        return real.render(props);
      },
    },
  },
};
const { Text: _text, ...withoutText } = library.components;

const page: PageDoc = { root: { props: {} }, content: [] };
const text = (props = {}): NodeDoc => ({
  type: "Text",
  props: { id: "hours", text: "<p>Open daily</p>", ...props },
});
const menu: NodeDoc = { type: "MenuLinks", props: { id: "menu" } };
/** The Footer with one column holding `content`, or none. */
const layout = (content?: readonly NodeDoc[]): LayoutDoc => ({
  header: [],
  footer: [
    {
      type: "Footer",
      props: {
        id: "footer",
        text: "© Rosa's Bakery",
        variant: "columns",
        columns:
          content === undefined ? [] : [{ type: "FooterColumn", props: { id: "column", content } }],
      },
    },
  ],
});

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
}

describe("a Footer's columns on the canvas (#2983)", () => {
  let element: HTMLDivElement;
  let engine: CanvasEngine;

  const mount = (withLibrary = library) =>
    engine.mount(element, { library: withLibrary, theme: { ...DEFAULT_THEME, preset: "test" } });

  beforeEach(() => {
    told.length = 0;
    element = document.createElement("div");
    document.body.append(element);
    engine = createPuckEngine({ iframe: false });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    engine.destroy();
    await settle();
    element.remove();
  });

  const start = async (content?: readonly NodeDoc[], withLibrary = library) => {
    await act(async () => {
      mount(withLibrary);
      engine.loadPage(page, layout(content));
    });
    await settle();
  };
  const show = async (content?: readonly NodeDoc[]) => {
    await act(async () => engine.applyChange({ page, layout: layout(content) }));
    await settle();
  };
  /** Which form the Footer is drawn in: over a ruled line, or as the site draws one without columns. */
  const form = () => {
    const footer = element.querySelector(".site-footer");
    if (footer?.querySelector(".site-footer-columns") == null) return "no Footer with columns";
    const line = footer.querySelector(".site-footer-line p") !== null;
    const plain = footer.querySelector(".sm\\:footer-horizontal > aside > p") !== null;
    return line === plain ? "neither" : line ? "ruled" : "plain";
  };
  const place = () => element.querySelector(".site-footer-columns");

  it("changes the form as its columns show something, or nothing, in the same place", async () => {
    await start();
    expect(form()).toBe("plain");
    const before = place();

    await show([]);
    expect(form()).toBe("plain");
    await show([text()]);
    expect(form()).toBe("ruled");
    await show([text({ hidden: true })]);
    expect(form()).toBe("plain");
    // A drop into the place lands in the element it began over.
    expect(place()).toBe(before);
  });

  it.each(["before", "after"])(
    "is never drawn over a ruled line first, its page loaded %s the mount",
    async (when) => {
      // In a turn of its own, where the engine has no list of components to ask yet.
      if (when === "before") await act(async () => engine.loadPage(page, layout()));
      await act(async () => {
        mount();
        if (when === "after") engine.loadPage(page, layout());
      });
      await settle();

      expect(form()).toBe("plain");
      expect(new Set(told)).toEqual(new Set(["none"]));
    },
  );

  it("follows the menu, for a column of its links alone", async () => {
    await start([menu]);
    expect(form()).toBe("plain");

    await act(async () => engine.setNavigation([{ label: "Home", href: "#", current: true }]));
    await settle();
    expect(form()).toBe("ruled");

    await act(async () => engine.setNavigation([]));
    await settle();
    expect(form()).toBe("plain");
  });

  it("follows the list of components, as a build leaves out what it lacks", async () => {
    await start([text()], { ...library, components: withoutText });
    expect(form()).toBe("plain");

    await act(async () => engine.setLibrary?.(library));
    await settle();
    expect(form()).toBe("ruled");
  });

  /** Puts the focus in the text at `selector`, as typing in it does. */
  const typeIn = async (selector: string) => {
    const field = element.querySelector<HTMLElement>(selector);
    if (field === null) throw new Error(`no ${selector}`);
    field.contentEditable = "true";
    field.tabIndex = 0;
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    await act(async () => field.focus());
    expect(document.activeElement).toBe(field);
    return field;
  };

  it("waits while the Footer's own text is typed in, which the other form mounts again", async () => {
    await start([text()]);
    const field = await typeIn(".site-footer-line p > *");

    await show([]);
    expect(form()).toBe("ruled");
    expect(field.isConnected).toBe(true);
    expect(document.activeElement).toBe(field);

    await act(async () => field.blur());
    await settle();
    expect(form()).toBe("plain");
  });

  it("doesn't wait for text in a column, which an Undo can take away", async () => {
    await start([text()]);
    const field = await typeIn(`.site-footer-column ${COMPONENT} [contenteditable]`);
    expect(field.closest(".site-footer-line")).toBeNull();

    await show([]);
    expect(form()).toBe("plain");
  });
});
