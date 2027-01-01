// @vitest-environment happy-dom

import { siteTextFor } from "@webforge/i18n/site-text";
import {
  copiedNodeId,
  DEFAULT_THEME,
  type NodeDoc,
  type PageDoc,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SharedSectionsDoc,
} from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import {
  boundText,
  type ComponentLibrary,
  textValue,
  withStoredComponents,
} from "@webforge/site-components";
import { act, Component, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CanvasEngine, CanvasSize, EngineEdit, Unsubscribe } from "../canvas-engine.js";
import { pageActions } from "./page-actions.js";
import { CANVAS_INNER, CANVAS_ROOT } from "./puck-dom.js";
import { createPuckEngine } from "./puck-engine.js";
import { RENDER_CONTEXT_SOURCES } from "./render-context-sources.js";
import { settle } from "./settle.test-helper.js";

/** The site's labels in English, as Site Settings give them for an English site. */
const english = siteTextFor("en");

vi.mock("./page-actions.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./page-actions.js")>();
  return { ...actual, pageActions: vi.fn(actual.pageActions) };
});

/** Told of each key that types on the canvas, which ends the wait for a used rewrite (#3122). */
const typed = vi.hoisted(() => vi.fn());
vi.mock("./used-rewrites.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./used-rewrites.js")>();
  return {
    ...actual,
    usedRewrites: () => {
      const rewrites = actual.usedRewrites();
      const { typed: end } = rewrites;
      return {
        ...rewrites,
        typed: () => {
          typed();
          end();
        },
      };
    },
  };
});

/** The elements the canvas was asked to bring into view. */
const reveals = vi.hoisted(() => vi.fn());
/** Those it was asked to show in the boxes scrolling around them, once moved. */
const movedReveals = vi.hoisted(() => vi.fn());
vi.mock("./canvas-scroll.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./canvas-scroll.js")>();
  return {
    ...actual,
    createCanvasScroll: (...args: Parameters<typeof actual.createCanvasScroll>) => {
      const scroll = actual.createCanvasScroll(...args);
      return {
        ...scroll,
        reveal: (...at: Parameters<typeof scroll.reveal>) => {
          reveals(...at);
          scroll.reveal(...at);
        },
        revealMoved: (id: string) => {
          movedReveals(id);
          scroll.revealMoved(id);
        },
      };
    },
  };
});

/** How often each counted component was drawn (#727). */
const drawn = { counted: 0, photo: 0 };

const library: ComponentLibrary = {
  components: {
    Counted: {
      label: "Counted",
      fields: {},
      defaults: {},
      // Reads nothing of the render context.
      render: () => {
        drawn.counted += 1;
        return <p className="t-counted" />;
      },
    },
    Photo: {
      label: "Photo",
      fields: {},
      defaults: {},
      render: ({ context }) => {
        drawn.photo += 1;
        return <p className="t-photo">{context.image("m1")?.src ?? "none"}</p>;
      },
    },
    Heading: {
      label: "Heading",
      fields: { text: { kind: "text", label: "Text", inline: true } },
      defaults: { text: "Heading" },
      render: ({ values }) => <p className="t-heading">{textValue(values.text)}</p>,
    },
    // A price and words that may hold one, for #3068.
    Dish: {
      label: "Dish",
      fields: {
        price: { kind: "text", label: "Price", inline: true },
        text: { kind: "text", label: "Text", inline: true },
      },
      defaults: { price: "", text: "" },
      prices: ["price"],
      render: ({ values }) => (
        <p className="t-dish">
          {textValue(values.price)} {textValue(values.text)}
        </p>
      ),
    },
    Bound: {
      label: "Bound",
      fields: {
        text: { kind: "text", label: "Text", inline: true, bindable: ["contact.phone"] },
      },
      defaults: { text: "Bound" },
      render: ({ values, context }) => (
        <p className="t-heading">{boundText(values, "text", context)}</p>
      ),
    },
    Nav: {
      label: "Nav",
      fields: {},
      defaults: {},
      render: ({ context }) => (
        <ul className="t-nav">
          {context.navigation.map((item) => (
            <li key={item.label}>{item.label}</li>
          ))}
        </ul>
      ),
    },
    Menu: {
      label: "Menu",
      fields: {},
      defaults: {},
      render: ({ context }) => (
        <details className="t-menu" open={context.previews?.mobileMenu === true}>
          <summary>Menu</summary>
        </details>
      ),
    },
    Keys: {
      label: "Keys",
      fields: {},
      defaults: {},
      // Which parts of the render context it was drawn with.
      render: ({ context }) => (
        <p className="t-keys">
          {Object.keys(context)
            .filter((key) => context[key as keyof typeof context] !== undefined)
            .sort()
            .join(" ")}
        </p>
      ),
    },
    Pic: {
      label: "Pic",
      fields: {},
      defaults: {},
      render: ({ context }) => <p className="t-pic">{context.emptyImage?.() ?? "none"}</p>,
    },
    Titled: {
      label: "Titled",
      fields: { title: { kind: "text", label: "Title" } },
      defaults: { title: "" },
      titleField: "title",
      // As a section's title is drawn: the page's main heading where the canvas says so (#1173).
      render: ({ id, values, context }) => (
        <p className="t-titled" data-level={context.pageHeading === id ? "h1" : "h2"}>
          {textValue(values.title)}
        </p>
      ),
    },
    Banner: {
      label: "Banner",
      fields: { title: { kind: "text", label: "Title" } },
      defaults: { title: "" },
      // A main heading of its own, as a Hero's title is.
      mainHeading: { field: "title" },
      render: ({ values }) => <p className="t-banner">{textValue(values.title)}</p>,
    },
    // A section on the theme's second surface, which a joined Header sits on (HH-1).
    Band: {
      label: "Band",
      fields: {},
      defaults: {},
      sectionGround: () => "base-200",
      render: ({ id }) => <p className="t-band">{id}</p>,
    },
    // The Header, which joins the page's first section with its Background (HH-1).
    Header: {
      label: "Header",
      fields: {},
      defaults: { background: "own" },
      render: ({ context }) => (
        <p className="t-joined" data-around={context.joinedHeader?.around}>
          {context.joinedHeader?.section ?? "none"}
        </p>
      ),
    },
    Hours: {
      label: "Hours",
      fields: {},
      defaults: {},
      render: ({ context }) => (
        <ul className="t-hours">
          {(context.openingHours ?? []).map((hours) => (
            <li key={hours.opens}>{`${hours.days.join(" ")} ${hours.opens}`}</li>
          ))}
        </ul>
      ),
    },
  },
};

const page: PageDoc = {
  root: { props: {} },
  content: [
    { type: "Heading", props: { id: "a", text: "First" } },
    { type: "Heading", props: { id: "b", text: "Second" } },
  ],
};
const NO_LAYOUT = { header: [], footer: [] };

describe("createPuckEngine", () => {
  let element: HTMLDivElement;
  let engine: CanvasEngine;

  beforeEach(async () => {
    element = document.createElement("div");
    document.body.append(element);
    engine = createPuckEngine({ iframe: false });
    await act(async () => {
      engine.mount(element, { library, theme: { ...DEFAULT_THEME, preset: "test" } });
      engine.loadPage(page, NO_LAYOUT);
    });
    await settle();
  });

  afterEach(async () => {
    engine.destroy();
    await settle();
    element.remove();
  });

  const headings = () => [...element.querySelectorAll(".t-heading")].map((h) => h.textContent);

  it("shows the loaded page", () => {
    expect(headings()).toEqual(["First", "Second"]);
  });

  it("runs an action waiting for held rich text at once when no editor holds any (#2430)", () => {
    const action = vi.fn();

    engine.whenTextSent(action);

    // Not up to RICH_TEXT_FLUSH_TIMEOUT_MS later: a save waits on this.
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("refuses to mount twice", () => {
    expect(() =>
      engine.mount(element, { library, theme: { ...DEFAULT_THEME, preset: "test" } }),
    ).toThrow(/already/);
  });

  it("shows changes made outside the engine, without reporting them as edits", async () => {
    const edits = vi.fn();
    engine.onUserEdit(edits);

    await act(async () => {
      engine.applyChange({
        page: { ...page, content: [{ type: "Heading", props: { id: "b", text: "Only" } }] },
      });
    });
    await settle();

    expect(headings()).toEqual(["Only"]);
    expect(edits).not.toHaveBeenCalled();
  });

  it("ignores a change to the page it already shows", async () => {
    // The page as drawn, not all of Puck: Puck's own timers change its frame's classes, as when a
    // busy machine let its loader's delay pass during the change (#1052).
    const shown = () => element.querySelector("#preview-frame")?.innerHTML;
    const before = shown();
    expect(before).toContain("First");

    await act(async () => engine.applyChange({ page }));

    expect(shown()).toBe(before);
  });

  it("sends Puck nothing for a page with the same content", async () => {
    vi.mocked(pageActions).mockClear();

    await act(async () => engine.applyChange({ page: structuredClone(page) }));
    await settle();

    // Translated into no actions at all, rather than a whole-page setData.
    expect(vi.mocked(pageActions).mock.results).toEqual([{ type: "return", value: [] }]);
    expect(headings()).toEqual(["First", "Second"]);
  });

  it("sends an undo step to Puck as the changed element only", async () => {
    const [first, second] = page.content;
    if (first === undefined || second === undefined) throw new Error("unexpected page");
    vi.mocked(pageActions).mockClear();

    await act(async () =>
      engine.applyChange({
        page: {
          ...page,
          content: [{ ...first, props: { ...first.props, text: "Undone" } }, second],
        },
      }),
    );
    await settle();

    expect(headings()).toEqual(["Undone", "Second"]);
    expect(vi.mocked(pageActions).mock.results).toEqual([
      {
        type: "return",
        value: [expect.objectContaining({ type: "replace", destinationIndex: 0 })],
      },
    ]);
  });

  it("shows a page given before Puck was ready once it is", async () => {
    const late = createPuckEngine({ iframe: false });
    const host = document.createElement("div");
    document.body.append(host);
    const other: PageDoc = {
      root: { props: {} },
      content: [{ type: "Heading", props: { id: "z", text: "Later" } }],
    };

    await act(async () => {
      late.mount(host, { library, theme: { ...DEFAULT_THEME, preset: "test" } });
      late.applyChange({ page: other });
    });
    await settle();

    expect(host.querySelector(".t-heading")?.textContent).toBe("Later");
    late.destroy();
    await settle();
    host.remove();
  });

  it("selects by id and keeps the element selected when it moves", async () => {
    const selections = vi.fn();
    engine.onSelectionChange(selections);

    await act(async () => engine.select("b"));
    await settle();
    await act(async () =>
      engine.applyChange({ page: { ...page, content: [...page.content].reverse() } }),
    );
    await settle();

    // Puck selects by position; the engine re-selects "b" at its new position silently.
    expect(selections).not.toHaveBeenCalled();
    expect(element.querySelector("[data-puck-component='b']")).not.toBeNull();
  });

  it("shows the selected element in the box around it once it has moved, not once it's edited (#1667)", async () => {
    await act(async () => engine.select("b"));
    await settle();
    movedReveals.mockClear();
    const [first, second] = page.content;
    if (first === undefined || second === undefined) throw new Error("No content");
    const edited = { ...second, props: { ...second.props, text: "Edited" } };

    await act(async () => engine.applyChange({ page: { ...page, content: [first, edited] } }));
    await settle();
    expect(headings()).toEqual(["First", "Edited"]);
    expect(movedReveals).not.toHaveBeenCalled();

    await act(async () => engine.applyChange({ page: { ...page, content: [edited, first] } }));
    await settle();
    expect(movedReveals.mock.calls).toEqual([["b"]]);
  });

  it("draws with another list of components, keeping the page and the selection (#2158)", async () => {
    const selections = vi.fn();
    engine.onSelectionChange(selections);
    await act(async () => engine.select("b"));
    await settle();
    const heading = library.components.Heading;
    if (heading === undefined) throw new Error("No Heading");
    const another: ComponentLibrary = {
      components: {
        ...library.components,
        Heading: {
          ...heading,
          render: ({ values }) => <p className="t-heading">Own {textValue(values.text)}</p>,
        },
      },
    };

    await act(async () => engine.setLibrary(another));
    await settle();

    expect(headings()).toEqual(["Own First", "Own Second"]);
    expect(element.querySelectorAll('.wf-outline[data-state="selected"]')).toHaveLength(1);
    expect(selections).not.toHaveBeenCalled();
  });

  it("draws nothing again for the list it has", async () => {
    drawn.counted = 0;
    await act(async () =>
      engine.loadPage({ ...page, content: [{ type: "Counted", props: { id: "c" } }] }, NO_LAYOUT),
    );
    await settle();
    const before = drawn.counted;

    await act(async () => engine.setLibrary(library));
    await settle();

    expect(drawn.counted).toBe(before);
  });

  it("clears the selection when the selected element disappears", async () => {
    const selections = vi.fn();
    engine.onSelectionChange(selections);
    await act(async () => engine.select("a"));
    await settle();

    await act(async () =>
      engine.applyChange({ page: { ...page, content: page.content.slice(1) } }),
    );
    await settle();

    expect(selections).toHaveBeenCalledWith(null, false);
  });

  it("reports inline text edits as text edits", async () => {
    const edits: EngineEdit[] = [];
    engine.onUserEdit((edit) => edits.push(edit));
    const field = element.querySelector<HTMLElement>(".t-heading [data-puck-overlay-portal]");
    expect(field).not.toBeNull();

    await act(async () => {
      if (field === null) return;
      field.textContent = "Changed";
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle();

    expect(edits).toHaveLength(1);
    expect(edits[0]).toMatchObject({
      kind: "text",
      nodeId: "a",
      field: "text",
      patch: { nodeId: "a", field: "text", value: "Changed" },
    });
    expect(edits[0]?.page.content[0]?.props.text).toBe("Changed");
  });

  it("takes back its own edit from the app without re-rendering it", async () => {
    engine.onUserEdit((edit) => engine.applyChange({ page: structuredClone(edit.page) }));
    const field = element.querySelector<HTMLElement>(".t-heading [data-puck-overlay-portal]");

    await act(async () => {
      if (field === null) return;
      field.textContent = "Typed";
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle();

    expect(headings()).toEqual(["Typed", "Second"]);
  });

  it("throws, in a test build, when the app takes its edit over changed, naming no content (A24)", async () => {
    const thrown: unknown[] = [];
    const handBack = (next: PageDoc) => {
      try {
        engine.applyChange({ page: next });
      } catch (error) {
        thrown.push(error);
      }
    };
    const type = async (text: string) => {
      const field = element.querySelector<HTMLElement>(".t-heading [data-puck-overlay-portal]");
      await act(async () => {
        if (field === null) return;
        field.textContent = text;
        field.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await settle();
    };
    const stop = engine.onUserEdit((edit) => handBack(structuredClone(edit.page)));
    await type("Same");
    // The same content as other objects is the edit unchanged.
    expect(thrown).toEqual([]);
    stop();

    engine.onUserEdit((edit) => handBack({ ...edit.page, content: edit.page.content.slice(1) }));
    await type("Typed");

    expect(thrown).toHaveLength(1);
    expect(String(thrown[0])).toContain("changed an edit as it took it over (page)");
    expect(String(thrown[0])).not.toContain("Typed");
  });

  describe("selection chrome (1.12)", () => {
    const action = (title: string) =>
      element.querySelector<HTMLButtonElement>(`[title="${title}"]`);
    const selectA = async () => {
      await act(async () => engine.select("a"));
      await settle();
    };

    it("outlines the selected element", async () => {
      await selectA();

      expect(element.querySelectorAll('.wf-outline[data-state="selected"]')).toHaveLength(1);
      expect(document.head.querySelector("style[data-webforge-chrome]")).toBeNull();
    });

    it("moves the selected element with Move down, as one move that keeps it selected", async () => {
      const edits: EngineEdit[] = [];
      engine.onUserEdit((edit) => edits.push(edit));
      await selectA();
      expect(action("Move up")?.disabled).toBe(true);
      // Its tooltip says why; the one that's on has nothing to say (#2801).
      expect(action("Move up")?.getAttribute("data-wf-why")).toBe("Already first.");
      expect(action("Move down")?.hasAttribute("data-wf-why")).toBe(false);

      await act(async () => action("Move down")?.click());
      await settle();

      expect(edits).toHaveLength(1);
      expect(edits[0]).toMatchObject({ kind: "move", nodeId: "a", selection: "a" });
      expect(headings()).toEqual(["Second", "First"]);
      expect(action("Move down")?.disabled).toBe(true);
      expect(action("Move down")?.getAttribute("data-wf-why")).toBe("Already last.");
    });

    it("moves the actions to the bar of the element selected next", async () => {
      await selectA();
      await act(async () => engine.select("b"));
      await settle();

      // The second of two: it can move up, not down. A bar that kept what it found for the first
      // selection would still say otherwise (R2).
      expect(element.querySelectorAll('[title="Move up"]')).toHaveLength(1);
      expect(action("Move up")?.disabled).toBe(false);
      expect(action("Move down")?.disabled).toBe(true);
    });

    it("duplicates and deletes with Puck's own actions, one edit each", async () => {
      const kinds: string[] = [];
      engine.onUserEdit((edit) => kinds.push(edit.kind));
      await selectA();

      await act(async () => action("Duplicate")?.click());
      await settle();
      await act(async () => action("Delete")?.click());
      await settle();

      expect(kinds).toEqual(["duplicate", "remove"]);
    });

    it("does keyboard actions on the selected element, one edit each", async () => {
      const edits: EngineEdit[] = [];
      engine.onUserEdit((edit) => edits.push(edit));
      const selections: (string | null)[] = [];
      engine.onSelectionChange((id) => selections.push(id));

      await act(async () => {
        expect(engine.perform("selectNext")).toBe(true);
      });
      await settle();
      expect(selections.at(-1)).toBe("a");
      expect(engine.perform("moveUp")).toBe(false);

      await act(async () => {
        expect(engine.perform("moveDown")).toBe(true);
      });
      await settle();
      expect(headings()).toEqual(["Second", "First"]);
      await act(async () => {
        expect(engine.perform("selectPrevious")).toBe(true);
      });
      await settle();
      expect(selections.at(-1)).toBe("b");
      await act(async () => {
        expect(engine.perform("duplicate")).toBe(true);
      });
      await settle();
      await act(async () => {
        expect(engine.perform("delete")).toBe(true);
      });
      await settle();

      expect(edits.map((edit) => edit.kind)).toEqual(["move", "duplicate", "remove"]);
      expect(headings()).toEqual(["Second", "First"]);
    });

    it("adds a section after a top-level element with the floating +", async () => {
      const requests: unknown[] = [];
      engine.onAddRequest((at) => requests.push(at));
      await selectA();

      await act(async () => element.querySelector<HTMLButtonElement>(".wf-add")?.click());

      expect(requests).toEqual([{ index: 1 }]);
    });

    it("offers no move in Content mode, where the layout is locked", async () => {
      await act(async () => engine.setMode("content"));
      await selectA();

      expect(action("Move down")).toBeNull();
      expect(action("Duplicate")).toBeNull();
      expect(element.querySelector(".wf-add")).toBeNull();
      expect(engine.perform("moveDown")).toBe(false);
      expect(engine.perform("duplicate")).toBe(false);
      expect(engine.perform("delete")).toBe(false);
    });

    it("unlocks the layout again back in Design mode (1.26)", async () => {
      await act(async () => engine.setMode("content"));
      await act(async () => engine.setMode("design"));
      await settle();
      await selectA();

      expect(action("Duplicate")).not.toBeNull();
      expect(engine.perform("moveDown")).toBe(true);
    });
  });

  it("clears the selection when another page is loaded", async () => {
    const selections = vi.fn();
    engine.onSelectionChange(selections);
    await act(async () => engine.select("a"));
    await settle();

    await act(async () => engine.loadPage(page, NO_LAYOUT));

    expect(selections).toHaveBeenCalledWith(null, false);
  });

  it("forwards history commands only from the canvas iframe", () => {
    const commands = vi.fn();
    const unsubscribe = engine.onHistoryCommand(commands);

    // Without an iframe the app's own window handler is in charge; the engine reports nothing.
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "z", ctrlKey: true }));
    unsubscribe();

    expect(commands).not.toHaveBeenCalled();
  });

  it("switches between design and content mode", async () => {
    await act(async () => engine.setMode("content"));
    await act(async () => engine.setMode("design"));

    expect(headings()).toEqual(["First", "Second"]);
  });

  it("changes the canvas width", async () => {
    await act(async () => {
      engine.setViewport("mobile");
      engine.setViewport(500);
    });

    expect(headings()).toEqual(["First", "Second"]);
  });

  it("leaves the device view to the app: no buttons of Puck's own, nothing reported back", async () => {
    // Puck shows its device buttons only around an iframe canvas; the canvas toolbar replaces them.
    const framed = createPuckEngine();
    const host = document.createElement("div");
    document.body.append(host);
    await act(async () =>
      framed.mount(host, { library, theme: { ...DEFAULT_THEME, preset: "test" } }),
    );
    await settle();
    const views: unknown[] = [];
    framed.onViewportChange((viewport) => views.push(viewport));

    await act(async () => framed.setViewport("tablet"));
    await act(async () => framed.setMode("content"));
    await settle();

    expect(host.querySelector('button[title="Show the Mobile view"]')).toBeNull();
    expect(views).toEqual([]);
    framed.destroy();
    await settle();
    host.remove();
  });

  it("gives the canvas's Undo to every handler when one throws, its error reported after (#2461)", async () => {
    const framed = createPuckEngine();
    const host = document.createElement("div");
    document.body.append(host);
    await act(async () =>
      framed.mount(host, { library, theme: { ...DEFAULT_THEME, preset: "test" } }),
    );
    await settle();
    const failure = new Error("the first handler failed");
    framed.onHistoryCommand(() => {
      throw failure;
    });
    const second = vi.fn(() => true);
    framed.onHistoryCommand(second);
    // The canvas's own window, whose KeyboardEvent its listener takes.
    const frame = host.querySelector("iframe")?.contentWindow as
      | (Window & typeof globalThis)
      | null
      | undefined;
    if (frame === null || frame === undefined) throw new Error("no canvas frame");
    // The error's report, on a tick of its own: caught here, as the window's error reporting would.
    const later: (() => void)[] = [];
    const timers = vi.spyOn(globalThis, "setTimeout").mockImplementation(((run: () => void) => {
      later.push(run);
      return 0;
    }) as typeof setTimeout);
    const undo = new frame.KeyboardEvent("keydown", { key: "z", ctrlKey: true, cancelable: true });
    try {
      frame.dispatchEvent(undo);
    } finally {
      timers.mockRestore();
    }

    expect(second).toHaveBeenCalledWith("undo");
    expect(undo.defaultPrevented).toBe(true);
    expect(later).toHaveLength(1);
    expect(() => later[0]?.()).toThrow(failure);
    // Undo types nothing; a letter does, and a used rewrite waits no more (#3122).
    expect(typed).not.toHaveBeenCalled();
    frame.dispatchEvent(new frame.KeyboardEvent("keydown", { key: "a" }));
    expect(typed).toHaveBeenCalledOnce();
    framed.destroy();
    await settle();
    host.remove();
  });

  it("marks a hidden element for dimming, keeping it selectable (F-ED-12)", async () => {
    const [first, second] = page.content;
    if (first === undefined || second === undefined) throw new Error("unexpected page");
    await act(async () =>
      engine.applyChange({
        page: { ...page, content: [{ ...first, props: { ...first.props, hidden: true } }, second] },
      }),
    );
    await settle();

    const marked = [...element.querySelectorAll(".t-heading")].map((heading) =>
      heading.hasAttribute("data-webforge-hidden"),
    );
    expect(marked).toEqual([true, false]);

    await act(async () => engine.select("a"));
    await settle();
    expect(element.querySelectorAll('.wf-outline[data-state="selected"]')).toHaveLength(1);
  });

  it("leaves out an element hidden while editing, and draws it again when shown (UX-23)", async () => {
    const [first, second] = page.content;
    if (first === undefined || second === undefined) throw new Error("unexpected page");
    const before = headings();
    const withFirst = (props: Record<string, unknown>) =>
      engine.applyChange({
        page: { ...page, content: [{ ...first, props: { ...first.props, ...props } }, second] },
      });

    await act(async () => withFirst({ editorHidden: true }));
    await settle();
    expect(headings()).toEqual(before.slice(1));

    await act(async () => withFirst({}));
    await settle();
    expect(headings()).toEqual(before);
  });

  it("outlines an element with a note, and draws it as it is otherwise (UX-17)", async () => {
    const [first, second] = page.content;
    if (first === undefined || second === undefined) throw new Error("unexpected page");
    const before = headings();
    await act(async () =>
      engine.applyChange({
        page: {
          ...page,
          content: [{ ...first, props: { ...first.props, note: "Check the date" } }, second],
        },
      }),
    );
    await settle();

    const marked = [...element.querySelectorAll(".t-heading")].map((heading) =>
      heading.hasAttribute("data-webforge-note"),
    );
    expect(marked).toEqual([true, false]);
    expect(headings()).toEqual(before);
    expect(element.textContent).not.toContain("Check the date");
  });

  it("outlines an element with a text marked as an example, and draws it as it is otherwise (#1228)", async () => {
    const [first, second] = page.content;
    if (first === undefined || second === undefined) throw new Error("unexpected page");
    const before = headings();
    await act(async () =>
      engine.applyChange({
        page: {
          ...page,
          content: [first, { ...second, props: { ...second.props, examples: { text: true } } }],
        },
      }),
    );
    await settle();

    const marked = [...element.querySelectorAll(".t-heading")].map((heading) =>
      heading.hasAttribute("data-webforge-example"),
    );
    expect(marked).toEqual([false, true]);
    expect(headings()).toEqual(before);
  });

  it("doesn't outline an element whose examples are its prices alone (#3068)", async () => {
    const dish = (id: string, text: string, examples: Record<string, true>) => ({
      type: "Dish",
      props: { id, price: "£4.50", text, examples },
    });
    await act(async () => {
      engine.setSettings({ siteText: english, setting: () => undefined, language: "en-GB" });
      engine.applyChange({
        page: {
          ...page,
          content: [
            dish("tea", "Loose leaf", { price: true }),
            dish("roll", "£1 each", { price: true, text: true }),
            dish("egg", "Voted best in Kendal. Add an egg for £1", { price: true, text: true }),
            dish("cake", "Baked by Nell at 9am", { price: true, text: true }),
            dish("pie", "45–60 € each", { price: true, text: true }),
            // A price on a British site, by its language (#3117).
            dish("stew", "Forty pounds each", { price: true, text: true }),
          ],
        },
      });
    });
    await settle();

    const marked = [...element.querySelectorAll(".t-dish")].map((each) =>
      each.hasAttribute("data-webforge-example"),
    );
    expect(marked).toEqual([false, false, true, true, false, false]);
  });

  it("shows a bound element's Site Settings value, or the hint, as they change (1.17)", async () => {
    const bound = (bindings?: Record<string, string>): PageDoc => ({
      ...page,
      content: [{ type: "Bound", props: { id: "b", text: "Own", ...(bindings && { bindings }) } }],
    });
    await act(async () => {
      engine.setSettings({
        siteText: english,
        setting: () => undefined,
        emptySetting: (key) => `Add ${key}`,
      });
      engine.applyChange({ page: bound() });
    });
    await settle();
    expect(headings()).toEqual(["Own"]);

    // Binding it is a change of its props only, which Puck must not take for the inline text.
    await act(async () => engine.applyChange({ page: bound({ text: "contact.phone" }) }));
    await settle();
    expect(headings()).toEqual(["Add contact.phone"]);

    await act(async () =>
      engine.setSettings({
        siteText: english,
        setting: (key) => (key === "contact.phone" ? "0123" : undefined),
      }),
    );
    await settle();
    expect(headings()).toEqual(["0123"]);
  });

  it("shows what an element without its image shows, as the app says (2.9)", async () => {
    const pic = () => element.querySelector(".t-pic")?.textContent;
    await act(async () => {
      engine.setImages(
        () => null,
        () => "Choose one",
      );
      engine.applyChange({ page: { ...page, content: [{ type: "Pic", props: { id: "p" } }] } });
    });
    await settle();
    expect(pic()).toBe("Choose one");

    await act(async () => engine.setImages(() => null));
    await settle();
    expect(pic()).toBe("none");
  });

  it("shows the site's opening hours, drawing the page again when they change (2.8)", async () => {
    const hours = () =>
      [...element.querySelectorAll(".t-hours li")].map((item) => item.textContent);
    await act(async () =>
      engine.applyChange({ page: { ...page, content: [{ type: "Hours", props: { id: "h" } }] } }),
    );
    await settle();
    expect(hours()).toEqual([]);

    await act(async () =>
      engine.setSettings({
        siteText: english,
        setting: () => undefined,
        openingHours: [{ days: ["sat", "sun"], opens: "08:00", closes: "13:00" }],
      }),
    );
    await settle();
    expect(hours()).toEqual(["sat sun 08:00"]);

    // Settings without hours leave none from before.
    await act(async () => engine.setSettings({ siteText: english, setting: () => undefined }));
    await settle();
    expect(hours()).toEqual([]);
  });

  it("shows the edit-only previews, drawing the page again when they change (UX-26)", async () => {
    const open = () => element.querySelector<HTMLDetailsElement>(".t-menu")?.open;
    await act(async () =>
      engine.applyChange({ page: { ...page, content: [{ type: "Menu", props: { id: "m" } }] } }),
    );
    await settle();
    expect(open()).toBe(false);

    await act(async () => engine.setPreviews({ mobileMenu: true }));
    await settle();
    expect(open()).toBe(true);

    await act(async () => engine.setPreviews({}));
    await settle();
    expect(open()).toBe(false);
  });

  it("shows what the site's own components drew as it arrives, and keeps it with another list (C4)", async () => {
    const card = testComponent("pricecard0000000", { label: "Price card", place: "section" });
    const own = () =>
      [...element.querySelectorAll(".wf-own, .wf-not-ready")].map((e) => e.innerHTML);
    const at = (id: string) => ({ type: card.type, props: { id } });
    await act(async () => {
      engine.setLibrary(withStoredComponents(library, [card]));
      engine.applyChange({ page: { ...page, content: [at("one"), at("two")] } });
    });
    await settle();
    const waiting = "“Price card” isn’t ready to show yet.";
    expect(own()).toEqual([waiting, waiting]);

    const drawings = new Map([["two", { html: "<p>Two</p>" }]]);
    await act(async () => engine.setDrawings((id) => drawings.get(id)));
    await settle();
    expect(own()).toEqual([waiting, "<p>Two</p>"]);

    // Another list draws every element anew; what they drew is the app's to give, not Puck's.
    await act(async () => engine.setLibrary(withStoredComponents(library, [card])));
    await settle();
    expect(own()).toEqual([waiting, "<p>Two</p>"]);
  });

  it("draws again only the elements that read what changed, with Puck's config as it was (#727)", async () => {
    await act(async () =>
      engine.applyChange({
        page: {
          ...page,
          content: [
            { type: "Counted", props: { id: "c" } },
            { type: "Photo", props: { id: "p" } },
          ],
        },
      }),
    );
    await settle();
    const counted = drawn.counted;
    const photo = drawn.photo;

    // A new config would draw every element again: one that reads nothing never draws again.
    await act(async () => engine.setLooks({ Heading: { lookItalic: true } }));
    // The theme's dark colours (HH-2), set again the same, then none: only the Header reads them.
    await act(async () => engine.setDarkGrounds({ colors: ["neutral"], inverse: [] }));
    await act(async () => engine.setDarkGrounds({ colors: ["neutral"], inverse: [] }));
    await act(async () => engine.setDarkGrounds(undefined));
    await act(async () => engine.setPreviews({ mobileMenu: true }));
    await act(async () =>
      engine.setSettings({ siteText: english, setting: () => "Rosa's Bakery" }),
    );
    await settle();
    expect([drawn.counted, drawn.photo]).toEqual([counted, photo]);

    await act(async () =>
      engine.setImages((id) =>
        id === "m1"
          ? {
              sources: [],
              src: "webforge-media://m1",
              fallback: { type: "image/jpeg", srcset: "" },
              width: 10,
              height: 10,
              alt: "",
            }
          : null,
      ),
    );
    await settle();
    expect(element.querySelector(".t-photo")?.textContent).toBe("webforge-media://m1");
    expect(drawn.counted).toBe(counted);
    expect(drawn.photo).toBeGreaterThan(photo);
  });

  it("still draws an Image's hint after Site Settings change (#367)", async () => {
    // The keys test below sees that the hint is kept; this sees the Image draw it.
    const pic = () => element.querySelector(".t-pic")?.textContent;
    await act(async () => {
      engine.setImages(
        () => null,
        () => "Choose one",
      );
      engine.applyChange({ page: { ...page, content: [{ type: "Pic", props: { id: "p" } }] } });
    });
    await settle();

    // As when the editor opens, and on every change of Site Settings.
    await act(async () =>
      engine.setSettings({ siteText: english, setting: () => "Rosa's Bakery" }),
    );
    await settle();

    expect(pic()).toBe("Choose one");
  });

  it("keeps every part of the render context not from Site Settings when they change (#367)", async () => {
    const keys = () => element.querySelector(".t-keys")?.textContent?.split(" ") ?? [];
    // Every part the canvas has: not Site Settings', nor one only the export sets, nor the page's
    // main heading, which only a page with a titled section has (the test after this one).
    const notSettings = Object.entries(RENDER_CONTEXT_SOURCES)
      .filter(([, source]) => source !== "setSettings" && source !== "export" && source !== "page")
      .map(([key]) => key);
    // Every part from somewhere else than Site Settings, set.
    await act(async () => {
      engine.setImages(
        () => null,
        () => "Choose one",
      );
      engine.setPreviews({ mobileMenu: true });
      engine.setNavigation(
        [{ label: "Home", href: "#", current: true }],
        [{ pageId: "home", label: "Home", href: "#", current: true }],
      );
      engine.setLooks({ Button: { lookCorners: "full" } });
      engine.setDarkGrounds({ colors: ["neutral"], inverse: [] });
      engine.setStriped(true);
      engine.setOwnMargins(true);
      engine.setItem({
        item: () => undefined,
        emptyItem: () => "Add it",
        pageAddress: "https://rosasbakery.co.uk/blog/spring.html",
      });
      engine.setPosts(() => undefined);
      engine.setDrawings(() => undefined);
      engine.applyChange({ page: { ...page, content: [{ type: "Keys", props: { id: "k" } }] } });
    });
    await settle();
    expect(keys()).toEqual(expect.arrayContaining(notSettings));

    await act(async () =>
      engine.setSettings({
        siteText: english,
        setting: () => undefined,
        emptySetting: () => "Add it",
        openingHours: [],
        language: "en-GB",
      }),
    );
    await settle();
    expect(keys().sort()).toEqual(
      [...notSettings, "siteText", "setting", "emptySetting", "openingHours", "language"].sort(),
    );

    // Settings without some bindings leave none of them from before, and nothing else goes.
    await act(async () => engine.setSettings({ siteText: english, setting: () => undefined }));
    await settle();
    expect(keys().sort()).toEqual([...notSettings, "siteText", "setting"].sort());
  });

  it("draws the first section title as the page's main heading where it has none of its own (#1173)", async () => {
    const levels = () =>
      [...element.querySelectorAll(".t-titled")].map(
        (each) => `${each.textContent ?? ""}: ${each.getAttribute("data-level") ?? ""}`,
      );
    const titled = (id: string, title: string) => ({ type: "Titled", props: { id, title } });
    await act(async () =>
      engine.applyChange({
        page: {
          ...page,
          content: [titled("t1", ""), titled("t2", "Our story"), titled("t3", "Menu")],
        },
      }),
    );
    await settle();
    // The first with a title, as the export finds it.
    expect(levels()).toEqual([": h2", "Our story: h1", "Menu: h2"]);

    // A main heading of its own added: no title is one any more.
    await act(async () =>
      engine.applyChange({
        page: {
          ...page,
          content: [
            { type: "Banner", props: { id: "b", title: "Rosa's" } },
            titled("t2", "Our story"),
          ],
        },
      }),
    );
    await settle();
    expect(levels()).toEqual(["Our story: h2"]);
  });

  it("draws a joined Header again when only what its buttons are on has changed (#2979)", async () => {
    const show = (props: Readonly<Record<string, unknown>>) =>
      act(async () =>
        engine.applyChange({
          page: { ...page, content: [{ type: "Band", props: { id: "first", ...props } }] },
          layout: {
            header: [{ type: "Header", props: { id: "h", background: "section" } }],
            footer: [],
          },
        }),
      );
    const around = () => element.querySelector(".t-joined")?.getAttribute("data-around");
    await show({});
    await settle();
    expect(around()).toContain('"on":"base-200"');
    // Too faint for the text to follow, so that stays as it was.
    await show({ lookBackground: "primary/20" });
    await settle();
    expect(around()).toContain('"on":"primary/20"');
  });

  it("joins the Header to the page's first section as the export does, following it (HH-1)", async () => {
    const joined = () => element.querySelector(".t-joined")?.textContent;
    const header = (background: string) => ({
      header: [{ type: "Header", props: { id: "h", background } }],
      footer: [],
    });
    const heading = (id: string) => ({ type: "Band", props: { id } });
    await act(async () =>
      engine.applyChange({
        page: { ...page, content: [heading("first"), heading("second")] },
        layout: header("section"),
      }),
    );
    await settle();
    expect(joined()).toBe("first");

    // Another section moved to the top: the Header follows it.
    await act(async () =>
      engine.applyChange({ page: { ...page, content: [heading("second"), heading("first")] } }),
    );
    await settle();
    expect(joined()).toBe("second");

    // Its own background again: joined to none.
    await act(async () =>
      engine.applyChange({
        page: { ...page, content: [heading("second"), heading("first")] },
        layout: header("own"),
      }),
    );
    await settle();
    expect(joined()).toBe("none");
  });

  it("moves the page's main heading only once text on the canvas loses the focus (#1173)", async () => {
    const levels = () =>
      [...element.querySelectorAll(".t-titled")].map(
        (each) => `${each.textContent ?? ""}: ${each.getAttribute("data-level") ?? ""}`,
      );
    const titled = (id: string, title: string) => ({ type: "Titled", props: { id, title } });
    await act(async () =>
      engine.applyChange({
        page: { ...page, content: [titled("t1", "Our story"), titled("t2", "Menu")] },
      }),
    );
    await settle();
    expect(levels()).toEqual(["Our story: h1", "Menu: h2"]);

    // Its title emptied while it is typed in: changing its tag would remount the text.
    const text = document.createElement("span");
    text.contentEditable = "true";
    element.append(text);
    text.focus();
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    await act(async () =>
      engine.applyChange({
        page: { ...page, content: [titled("t1", ""), titled("t2", "Menu")] },
      }),
    );
    await settle();
    expect(levels()).toEqual([": h1", "Menu: h2"]);

    text.blur();
    await settle();
    expect(levels()).toEqual([": h2", "Menu: h1"]);
    text.remove();
    vi.restoreAllMocks();
  });

  it("shows the site's navigation, drawing the page again when it changes (1.21)", async () => {
    const nav = () => [...element.querySelectorAll(".t-nav li")].map((item) => item.textContent);
    await act(async () =>
      engine.applyChange({ page: { ...page, content: [{ type: "Nav", props: { id: "n" } }] } }),
    );
    await settle();
    expect(nav()).toEqual([]);

    await act(async () =>
      engine.setNavigation([
        { label: "Home", href: "#", current: true },
        { label: "More", current: false, children: [{ label: "Blog", href: "#", current: false }] },
      ]),
    );
    await settle();

    expect(nav()).toEqual(["Home", "More"]);
  });

  it("makes an element outside the canvas a drag source for a new element, until removed (1.13)", async () => {
    const item = document.createElement("button");
    item.style.position = "relative";
    document.body.append(item);
    const clicks = vi.fn();
    item.addEventListener("click", clicks);

    let remove: Unsubscribe = () => undefined;
    await act(async () => {
      remove = engine.addDragSource(item, "Heading");
    });
    const handle = item.querySelector<HTMLElement>(".wf-drag-source [data-puck-drawer-item]");
    expect(handle).not.toBeNull();
    // The name shows only on the chip that follows the pointer while dragging.
    expect(item.querySelector(".wf-drag-source__label")?.textContent).toBe("Heading");
    handle?.click();
    expect(clicks).toHaveBeenCalledTimes(1);
    // Not a second tab stop or a button inside the app's button (#158): the item keeps the keys.
    for (const drawerItem of item.querySelectorAll("[data-puck-drawer-item]")) {
      expect(drawerItem.getAttribute("tabindex")).toBe("-1");
      expect(drawerItem.getAttribute("aria-hidden")).toBe("true");
      expect(drawerItem.getAttribute("role")).toBe("presentation");
    }
    // One copy of the styles, in the app's document.
    expect(document.querySelectorAll("style[data-webforge-drag-sources]")).toHaveLength(1);

    await act(async () => remove());
    expect(item.querySelector(".wf-drag-source")).toBeNull();
    item.remove();
  });
});

describe("createPuckEngine canvas size and zoom (1.15)", () => {
  let host: HTMLDivElement;
  let framed: CanvasEngine;
  /**
   * `offsetWidth` of Puck's scroll container (the canvas's own box, scrollbars included), and of
   * the frame inside it, which a scrollbar makes narrower.
   */
  let canvasWidth = 640;
  let frameWidth = 640;
  /** What Puck's ResizeObservers would hear; happy-dom has no layout to resize. */
  const resizeCallbacks: (() => void)[] = [];
  const resize = () => {
    for (const callback of resizeCallbacks) callback();
  };

  beforeEach(async () => {
    // happy-dom has no layout: give every element a 640 × 480 box, so Puck fits Desktop (its
    // 1024 px least, PH2-18) at 0.625 and leaves the 375 px Mobile view at 1.
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ width: 640, height: 480 }),
    );
    canvasWidth = 640;
    frameWidth = 640;
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.className.includes("PuckCanvas-inner") ? frameWidth : canvasWidth;
    });
    resizeCallbacks.length = 0;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resizeCallbacks.push(callback);
        }
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    framed = createPuckEngine();
    host = document.createElement("div");
    document.body.append(host);
    await act(async () =>
      framed.mount(host, { library, theme: { ...DEFAULT_THEME, preset: "test" } }),
    );
    await settle();
  });

  afterEach(async () => {
    framed.destroy();
    await settle();
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const run = async (change: () => void) => {
    await act(async () => change());
    await settle();
  };

  /** The canvas's size changes, as a window or a column resize makes it (#134). */
  const canvasResized = async (width: number) => {
    canvasWidth = width;
    frameWidth = width;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ width, height: 480 }),
    );
    await run(resize);
  };

  it("keeps a chosen zoom through a scrollbar and a real resize; only Fit fits again (#134, #1817)", async () => {
    const zooms: number[] = [];
    framed.onCanvasSize((size) => zooms.push(size.zoom));
    // A ResizeObserver reports once when it starts observing.
    await run(resize);

    await run(() => framed.setZoom(1));
    // The page now overflows: the canvas's scrollbar takes room from the frame inside it, but the
    // canvas itself keeps its size.
    frameWidth = 625;
    await run(resize);
    // The window or a column changes the canvas's size: the chosen zoom stays (#1817). Wider than
    // 1024 px, Desktop takes the room, a new width for Puck: the zoom stays then too.
    await canvasResized(900);
    await canvasResized(1400);
    await canvasResized(900);
    // Reported at Desktop's two new widths, the zoom unchanged.
    expect(zooms).toEqual([0.625, 1, 1, 1]);

    // Fit fits the canvas as it is now, and follows it as it changes size.
    await run(() => framed.setZoom("fit"));
    await canvasResized(640);
    expect(zooms).toEqual([0.625, 1, 1, 1, 900 / 1024, 0.625]);
  });

  it("keeps a chosen zoom equal to Fit's as the person's, not Fit (#1817)", async () => {
    const zooms: number[] = [];
    framed.onCanvasSize((size) => zooms.push(size.zoom));
    await run(resize);

    // The zoom Fit shows now, chosen: nothing to draw, but marked as chosen.
    await run(() => framed.setZoom(0.625));
    await canvasResized(900);
    expect(zooms).toEqual([0.625]);
  });

  it("fits again on a device view change, a chosen zoom too (#1817)", async () => {
    const zooms: number[] = [];
    framed.onCanvasSize((size) => zooms.push(size.zoom));
    await run(resize);

    await run(() => framed.setZoom(2));
    await run(() => framed.setViewport("mobile"));
    // Mobile fits at 1 in 640 px; a resize then refits it, as it's Fit again.
    await canvasResized(300);
    expect(zooms).toEqual([0.625, 2, 1, 0.8]);
  });

  it("starts a page wider than the canvas at its left edge, and centres one that fits (#1829)", async () => {
    await run(resize);
    const root = () => host.querySelector<HTMLElement>(CANVAS_ROOT)?.style;
    const anchoring = () => [root()?.left ?? "", root()?.transformOrigin ?? ""];
    // Fit: 1024 px at 0.625 is the canvas's 640 px. Puck's own CSS centres it.
    expect(anchoring()).toEqual(["", ""]);

    // 1024 px at 2 is wider than the canvas: from its left edge, growing to the right. With no
    // transition, whether motion is on or not: Puck animates only its own zoom controls, which the
    // editor doesn't show, so the page is drawn in its place at once.
    await run(() => framed.setZoom(2));
    expect(anchoring()).toEqual(["0px", "left top"]);
    expect(root()?.transition).toBe("");
    // Mobile at 1 (375 px) fits again: centred.
    await run(() => framed.setViewport("mobile"));
    expect(anchoring()).toEqual(["", ""]);
    // Mobile at 2 (750 px) doesn't.
    await run(() => framed.setZoom(2));
    expect(anchoring()).toEqual(["0px", "left top"]);
  });

  it("starts fitted and reports the size and zoom at once", () => {
    const sizes: CanvasSize[] = [];
    framed.onCanvasSize((size) => sizes.push(size));

    expect(sizes).toEqual([{ width: 1024, height: 768, zoom: 0.625 }]);
  });

  it("zooms as asked, fits again on a view change or when asked, reporting each change", async () => {
    const sizes: CanvasSize[] = [];
    framed.onCanvasSize((size) => sizes.push(size));

    await run(() => framed.setZoom(0.25));
    await run(() => framed.setViewport("mobile"));
    await run(() => framed.setZoom(2));
    await run(() => framed.setZoom("fit"));

    // One report per change, with the height that goes with the zoom: the 480 px in view.
    expect(sizes.map(({ width, height, zoom }) => [width, height, zoom])).toEqual([
      [1024, 768, 0.625],
      [1024, 1920, 0.25],
      [375, 480, 1],
      [375, 240, 2],
      [375, 480, 1],
    ]);
  });

  it("ignores zooms that aren't one, and reports nothing that didn't change", async () => {
    const sizes: CanvasSize[] = [];
    framed.onCanvasSize((size) => sizes.push(size));

    await run(() => framed.setZoom(0));
    await run(() => framed.setZoom(Number.NaN));
    // The zoom Fit already shows.
    await run(() => framed.setZoom(0.625));

    expect(sizes).toHaveLength(1);
  });
});

describe("createPuckEngine with a shared Header and Footer (F-ED-7)", () => {
  let element: HTMLDivElement;
  let engine: CanvasEngine;
  const layout = {
    header: [{ type: "Heading", props: { id: "h", text: "Shop" } }],
    footer: [{ type: "Heading", props: { id: "f", text: "Thanks" } }],
  };

  beforeEach(async () => {
    element = document.createElement("div");
    document.body.append(element);
    engine = createPuckEngine({ iframe: false });
    await act(async () => {
      engine.mount(element, { library, theme: { ...DEFAULT_THEME, preset: "test" } });
      engine.loadPage(page, layout);
    });
    await settle();
  });

  afterEach(async () => {
    engine.destroy();
    await settle();
    element.remove();
  });

  const headings = () => [...element.querySelectorAll(".t-heading")].map((h) => h.textContent);
  /** Types into the inline text of the heading at `index` on the canvas. */
  const typeInto = async (index: number, text: string) => {
    const field = element.querySelectorAll<HTMLElement>(".t-heading [data-puck-overlay-portal]")[
      index
    ];
    await act(async () => {
      if (field === undefined) return;
      field.textContent = text;
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle();
  };

  it("shows the Header, the page and the Footer", () => {
    expect(headings()).toEqual(["Shop", "First", "Second", "Thanks"]);
  });

  it("reports an edit in the Footer as shared, with the layout, and leaves the page alone", async () => {
    const edits: EngineEdit[] = [];
    engine.onUserEdit((edit) => edits.push(edit));

    await typeInto(3, "Thank you");

    expect(edits).toHaveLength(1);
    expect(edits[0]).toMatchObject({ kind: "text", nodeId: "f", shared: true });
    expect(edits[0]?.layout?.footer[0]?.props.text).toBe("Thank you");
    expect(edits[0]?.page.content.map((node) => node.props.id)).toEqual(["a", "b"]);
  });

  it("reports a page edit with the page's own content only", async () => {
    const edits: EngineEdit[] = [];
    engine.onUserEdit((edit) => edits.push(edit));

    await typeInto(1, "Changed");

    expect(edits[0]?.shared).toBeUndefined();
    expect(edits[0]?.page.content.map((node) => node.props.text)).toEqual(["Changed", "Second"]);
  });

  it("lets go of a mark the app cleared as its text was typed over, and never gives it back (#3062)", async () => {
    const [first, second] = page.content;
    if (first === undefined || second === undefined) throw new Error("unexpected page");
    const marked: NodeDoc = { ...first, props: { ...first.props, examples: { text: true } } };
    await act(async () => engine.applyChange({ page: { ...page, content: [marked, second] } }));
    await settle();
    const outlined = () =>
      [...element.querySelectorAll(".t-heading")].map((heading) =>
        heading.hasAttribute("data-webforge-example"),
      );
    expect(outlined()).toEqual([false, true, false, false]);
    // As the app takes an edit over: the edited text's mark goes with it.
    const edits: EngineEdit[] = [];
    engine.onUserEdit((edit) => {
      edits.push(edit);
      const content = edit.page.content.map((node) => {
        const { examples: _cleared, ...props } = node.props;
        return node.props.id === edit.nodeId ? { ...node, props } : node;
      });
      engine.applyChange({ page: { ...edit.page, content } });
    });

    await typeInto(1, "Mine");

    expect(edits[0]).toMatchObject({ nodeId: "a", field: "text" });
    expect(headings()).toEqual(["Shop", "Mine", "Second", "Thanks"]);
    expect(outlined()).toEqual([false, false, false, false]);
    // The next edit's page, which the app may record whole, hasn't got it either.
    await typeInto(2, "Next");
    expect(edits[1]?.page.content[0]?.props.examples).toBeUndefined();
  });

  it("doesn't let the Footer itself be deleted, and keeps showing it", async () => {
    const edits: EngineEdit[] = [];
    engine.onUserEdit((edit) => edits.push(edit));
    await act(async () => engine.select("f"));
    await settle();

    await act(async () => {
      engine.perform("delete");
    });
    await settle();

    expect(edits).toEqual([]);
    expect(headings()).toEqual(["Shop", "First", "Second", "Thanks"]);
  });

  it("shows a layout change from outside, such as an undo", async () => {
    await act(async () =>
      engine.applyChange({
        page,
        layout: { ...layout, footer: [{ type: "Heading", props: { id: "f", text: "Bye" } }] },
      }),
    );
    await settle();

    expect(headings()).toEqual(["Shop", "First", "Second", "Bye"]);
  });

  it("adds a section within the page's own content with the floating +", async () => {
    const requests: unknown[] = [];
    engine.onAddRequest((at) => requests.push(at));

    for (const id of ["h", "b", "f"]) {
      await act(async () => engine.select(id));
      await settle();
      await act(async () => element.querySelector<HTMLButtonElement>(".wf-add")?.click());
    }

    // After the Header: the page's start; after the Footer: the page's end.
    expect(requests).toEqual([{ index: 0 }, { index: 2 }, { index: 2 }]);
  });

  it("shows a Site Settings value bound in the shared Header, and keeps the binding (1.17)", async () => {
    const edits: EngineEdit[] = [];
    engine.onUserEdit((edit) => edits.push(edit));
    const bound = {
      type: "Bound",
      props: { id: "hb", text: "Own", bindings: { text: "contact.phone" } },
    };
    await act(async () => {
      engine.setSettings({
        siteText: english,
        setting: (key) => (key === "contact.phone" ? "0123" : undefined),
      });
      engine.loadPage(page, { ...layout, header: [bound] });
    });
    await settle();

    expect(headings()).toEqual(["0123", "First", "Second", "Thanks"]);

    // A page edit leaves the shared Header and its binding alone. Bound text isn't edited in
    // place, so the first inline text is the page's.
    await typeInto(0, "Changed");
    expect(edits[0]?.shared).toBeUndefined();
    expect(headings()).toEqual(["0123", "Changed", "Second", "Thanks"]);
  });

  it("offers no move, duplicate or delete on the Header or Footer itself", async () => {
    await act(async () => engine.select("f"));
    await settle();

    // Puck's own Layers list has its own Delete buttons; the quick actions are the action bar's.
    expect(element.querySelector('[class*="ActionBarAction"][title="Delete"]')).toBeNull();
    expect(element.querySelector('[title="Move up"]')).toBeNull();
  });
});

describe("createPuckEngine with linked copies of a shared section (F-ED-23)", () => {
  let element: HTMLDivElement;
  let engine: CanvasEngine;
  const HOURS = "shared-hours" as SharedSectionId;
  const shared: SharedSectionsDoc = {
    [HOURS]: {
      id: HOURS,
      name: "Opening hours",
      section: { type: "Heading", props: { id: "hours", text: "Hours" } },
    },
  };
  const withCopies: PageDoc = {
    root: { props: {} },
    content: [
      { type: "Heading", props: { id: "a", text: "First" } },
      { type: SHARED_COPY_TYPE, props: { id: "c1", sharedSectionId: HOURS } },
      { type: SHARED_COPY_TYPE, props: { id: "c2", sharedSectionId: HOURS, anchorSuffix: "2" } },
    ],
  };

  beforeEach(async () => {
    element = document.createElement("div");
    document.body.append(element);
    engine = createPuckEngine({ iframe: false });
    await act(async () => {
      engine.mount(element, { library, theme: { ...DEFAULT_THEME, preset: "test" } });
      engine.loadPage(withCopies, NO_LAYOUT, shared);
    });
    await settle();
  });

  afterEach(async () => {
    engine.destroy();
    await settle();
    element.remove();
  });

  it("joins the Header to a linked copy that opens the page, as drawn, past a hidden one (HH-1)", async () => {
    const BAND = "shared-band" as SharedSectionId;
    const bands: SharedSectionsDoc = {
      ...shared,
      [BAND]: { id: BAND, name: "Band", section: { type: "Band", props: { id: "band" } } },
    };
    await act(async () =>
      engine.applyChange({
        page: {
          root: { props: {} },
          content: [
            { type: SHARED_COPY_TYPE, props: { id: "c0", sharedSectionId: BAND, hidden: true } },
            { type: SHARED_COPY_TYPE, props: { id: "c1", sharedSectionId: BAND } },
            { type: SHARED_COPY_TYPE, props: { id: "c2", sharedSectionId: HOURS } },
          ],
        },
        layout: {
          header: [{ type: "Header", props: { id: "h", background: "section" } }],
          footer: [],
        },
        shared: bands,
      }),
    );
    await settle();
    expect(element.querySelector(".t-joined")?.textContent).toBe(copiedNodeId("c1", "band"));
  });

  const headings = () => [...element.querySelectorAll(".t-heading")].map((h) => h.textContent);
  const typeInto = async (index: number, text: string) => {
    const field = element.querySelectorAll<HTMLElement>(".t-heading [data-puck-overlay-portal]")[
      index
    ];
    await act(async () => {
      if (field === undefined) return;
      field.textContent = text;
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle();
  };

  it("shows each copy as its shared section", () => {
    expect(headings()).toEqual(["First", "Hours", "Hours"]);
  });

  it("reports an edit in a copy as one to its shared section, and shows it in every copy", async () => {
    const edits: EngineEdit[] = [];
    engine.onUserEdit((edit) => edits.push(edit));

    await typeInto(2, "Open daily");

    expect(edits).toHaveLength(1);
    expect(edits[0]?.sharedSection).toEqual({
      id: HOURS,
      section: { type: "Heading", props: { id: "hours", text: "Open daily" } },
    });
    // The page itself is as it was: still two copies.
    expect(edits[0]?.page).toBe(withCopies);
    expect(edits[0]?.patch).toBeUndefined();
    expect(headings()).toEqual(["First", "Open daily", "Open daily"]);
  });

  it("reports an edit outside the copies as the page's own, its copies kept as copies", async () => {
    const edits: EngineEdit[] = [];
    engine.onUserEdit((edit) => edits.push(edit));

    await typeInto(0, "Welcome");

    expect(edits[0]?.sharedSection).toBeUndefined();
    expect(edits[0]?.page.content.map((node) => node.type)).toEqual([
      "Heading",
      SHARED_COPY_TYPE,
      SHARED_COPY_TYPE,
    ]);
    expect(edits[0]?.page.content[1]).toBe(withCopies.content[1]);
  });

  it("deletes a copy as a whole, from the page only", async () => {
    const edits: EngineEdit[] = [];
    engine.onUserEdit((edit) => edits.push(edit));
    await act(async () => engine.select(copiedNodeId("c1", "hours")));
    await settle();

    await act(async () => {
      engine.perform("delete");
    });
    await settle();

    expect(edits[0]?.kind).toBe("remove");
    expect(edits[0]?.sharedSection).toBeUndefined();
    expect(edits[0]?.page.content.map((node) => node.props.id)).toEqual(["a", "c2"]);
  });

  it("duplicates a copy as another linked copy, with anchors of its own", async () => {
    const edits: EngineEdit[] = [];
    engine.onUserEdit((edit) => edits.push(edit));
    await act(async () => engine.select(copiedNodeId("c1", "hours")));
    await settle();

    await act(async () => {
      engine.perform("duplicate");
    });
    await settle();

    const content = edits[0]?.page.content ?? [];
    expect(content.map((node) => node.type)).toEqual([
      "Heading",
      SHARED_COPY_TYPE,
      SHARED_COPY_TYPE,
      SHARED_COPY_TYPE,
    ]);
    expect(content[2]?.props).toMatchObject({ sharedSectionId: HOURS, anchorSuffix: "3" });
    // Selected as the canvas shows it.
    expect(edits[0]?.selection).toBe(copiedNodeId(String(content[2]?.props.id), "hours"));
    expect(headings()).toEqual(["First", "Hours", "Hours", "Hours"]);
  });

  it("shows a change to the shared section from outside, such as an undo, in every copy", async () => {
    await act(async () =>
      engine.applyChange({
        page: withCopies,
        shared: {
          [HOURS]: {
            id: HOURS,
            name: "Opening hours",
            section: { type: "Heading", props: { id: "hours", text: "Closed" } },
          },
        },
      }),
    );
    await settle();

    expect(headings()).toEqual(["First", "Closed", "Closed"]);
  });
});

describe("createPuckEngine before mount", () => {
  it("accepts calls that need Puck before Puck is ready", () => {
    const engine = createPuckEngine();

    expect(() => {
      engine.loadPage(page, NO_LAYOUT);
      engine.applyChange({ page });
      engine.select("a");
      engine.setViewport("tablet");
      engine.setZoom(0.5);
      engine.setMode("content");
      expect(engine.perform("delete")).toBe(false);
      engine.destroy();
    }).not.toThrow();
  });

  it("runs an action waiting for held rich text at once, with no editor yet (#2430)", () => {
    const engine = createPuckEngine();
    const action = vi.fn();

    engine.whenTextSent(action);

    expect(action).toHaveBeenCalledTimes(1);
    engine.destroy();
  });
});

describe("createPuckEngine's error boundary (R3)", () => {
  let tryAgain: () => void = () => {};
  class Boundary extends Component<{ readonly children: ReactNode }, { failed: boolean }> {
    override state = { failed: false };
    static getDerivedStateFromError() {
      return { failed: true };
    }
    override render(): ReactNode {
      if (!this.state.failed) return this.props.children;
      tryAgain = () => this.setState({ failed: false });
      return <p className="t-fallback">Something went wrong</p>;
    }
  }

  it("shows the boundary's fallback when an element throws, tells onError, and recovers", async () => {
    let broken = true;
    const throwing: ComponentLibrary = {
      components: {
        ...library.components,
        Broken: {
          label: "Broken",
          fields: {},
          defaults: {},
          render: () => {
            if (broken) throw new Error("Rosa's Bakery");
            return <p className="t-heading">Mended</p>;
          },
        },
      },
    };
    const onError = vi.fn();
    const element = document.createElement("div");
    document.body.append(element);
    const engine = createPuckEngine({ iframe: false });
    await act(async () => {
      engine.mount(element, {
        library: throwing,
        theme: { ...DEFAULT_THEME, preset: "test" },
        errorBoundary: Boundary,
        onError,
      });
      engine.loadPage(
        { ...page, content: [...page.content, { type: "Broken", props: { id: "x" } }] },
        NO_LAYOUT,
      );
    });
    await settle();

    expect(element.querySelector(".t-fallback")?.textContent).toBe("Something went wrong");
    expect(onError).toHaveBeenCalledWith(expect.any(Error), true);

    broken = false;
    await act(async () => tryAgain());
    await settle();
    expect([...element.querySelectorAll(".t-heading")].map((h) => h.textContent)).toEqual([
      "First",
      "Second",
      "Mended",
    ]);

    engine.destroy();
    await settle();
    element.remove();
  });

  it("keeps the selection as it recovers, and still reports one let go or gone (#2841)", async () => {
    const throwing: ComponentLibrary = {
      components: {
        ...library.components,
        Broken: {
          label: "Broken",
          fields: {},
          defaults: {},
          render: () => {
            throw new Error("A broken element");
          },
        },
      },
    };
    const element = document.createElement("div");
    document.body.append(element);
    const engine = createPuckEngine({ iframe: false });
    const selections = vi.fn();
    const [first] = page.content;
    if (first === undefined) throw new Error("No first heading");
    const second = { type: "Broken", props: { id: "x" } };
    const failThenRecover = async () => {
      await act(async () => engine.applyChange({ page: { ...page, content: [first, second] } }));
      await settle();
      expect(element.querySelector(".t-fallback")).not.toBeNull();
      // A try that fails keeps it too.
      await act(async () => tryAgain());
      await settle();
      expect(element.querySelector(".t-fallback")).not.toBeNull();
      await act(async () => {
        engine.applyChange({ page });
        tryAgain();
      });
      await settle();
      expect(element.querySelector(".t-fallback")).toBeNull();
    };
    await act(async () => {
      engine.mount(element, {
        library: throwing,
        theme: { ...DEFAULT_THEME, preset: "test" },
        errorBoundary: Boundary,
        onError: () => undefined,
      });
      engine.loadPage(page, NO_LAYOUT);
      engine.select("a");
    });
    await settle();
    engine.onSelectionChange(selections);
    const selected = () => element.querySelectorAll('.wf-outline[data-state="selected"]').length;
    expect(selected()).toBe(1);

    await failThenRecover();
    expect(selections).not.toHaveBeenCalled();
    expect(selected()).toBe(1);

    // A click on the page's empty part lets go of it.
    await act(async () => element.querySelector<HTMLElement>(CANVAS_INNER)?.click());
    await settle();
    expect(selections.mock.calls).toEqual([[null, false]]);
    expect(selected()).toBe(0);

    // Gone while the message showed.
    await act(async () => engine.select("a"));
    await settle();
    selections.mockClear();
    await act(async () => engine.applyChange({ page: { ...page, content: [first, second] } }));
    await settle();
    await act(async () =>
      engine.applyChange({ page: { ...page, content: page.content.slice(1) } }),
    );
    await act(async () => tryAgain());
    await settle();
    expect(selections.mock.calls).toEqual([[null, false]]);

    engine.destroy();
    await settle();
    element.remove();
  });

  it("brings the selected element into view in the canvas's new frame, and nothing without one (#2841)", async () => {
    const element = document.createElement("div");
    document.body.append(element);
    const engine = createPuckEngine();
    const throwing: ComponentLibrary = {
      components: {
        ...library.components,
        Broken: {
          label: "Broken",
          fields: {},
          defaults: {},
          render: () => {
            throw new Error("A broken element");
          },
        },
      },
    };
    const broken = { ...page, content: [...page.content, { type: "Broken", props: { id: "x" } }] };
    await act(async () => {
      engine.mount(element, {
        library: throwing,
        theme: { ...DEFAULT_THEME, preset: "test" },
        errorBoundary: Boundary,
        onError: () => undefined,
      });
      engine.loadPage(page, NO_LAYOUT);
      engine.select("b");
    });
    await settle();
    const failThenRecover = async () => {
      const frame = element.querySelector("iframe");
      expect(frame).not.toBeNull();
      await act(async () => engine.applyChange({ page: broken }));
      await settle();
      expect(element.querySelector(".t-fallback")).not.toBeNull();
      reveals.mockClear();
      await act(async () => {
        engine.applyChange({ page });
        tryAgain();
      });
      await settle();
      expect(element.querySelector("iframe")).not.toBe(frame);
    };

    await failThenRecover();
    expect(reveals.mock.calls).toEqual([["b"]]);

    await act(async () => engine.select(null));
    await failThenRecover();
    expect(reveals).not.toHaveBeenCalled();

    engine.destroy();
    await settle();
    element.remove();
  });
});

describe("createPuckEngine on a page with no sections (#1012)", () => {
  it("offers the first section where the page's would go, and asks to add it at the top", async () => {
    const element = document.createElement("div");
    document.body.append(element);
    const engine = createPuckEngine({ iframe: false });
    const asked: { index: number }[] = [];
    engine.onAddRequest((at) => asked.push(at));
    await act(async () => {
      engine.mount(element, { library, theme: { ...DEFAULT_THEME, preset: "test" } });
      engine.loadPage({ root: { props: {} }, content: [] }, NO_LAYOUT);
    });
    await settle();
    const add = () =>
      [...element.querySelectorAll("button")].find(
        (button) => button.textContent === "Add Your First Section…",
      );

    await act(async () => add()?.click());
    expect(asked).toEqual([{ index: 0 }]);

    // Once it has a section, the button goes.
    await act(async () => engine.applyChange({ page }));
    await settle();
    expect(add()).toBeUndefined();

    engine.destroy();
    await settle();
    element.remove();
  });
});
