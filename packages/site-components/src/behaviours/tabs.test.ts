import type { NodeDoc } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "../catalogue/index.js";
import { openWindow, runBehaviour } from "../component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "../render-context.js";
import { renderNodesToHtml } from "../render-static.js";

// The "tabs" behaviour (2.11, WAI-ARIA tabs) on Tabs as the export renders them.

const tab = (id: string, label: string, content: NodeDoc[] = []): NodeDoc => ({
  type: "Tab",
  props: { id, label, content },
});
const text = (id: string, words: string): NodeDoc => ({
  type: "Text",
  props: { id, text: `<p>${words}</p>` },
});

/**
 * A page of its own with Tabs of `tabs`, and `tabs.js` run on it unless `script` is false; opened
 * at `hash` if given.
 */
function page(tabs: NodeDoc[], { script = true, hash = "" } = {}) {
  const happy = openWindow({ url: `https://example.com/page.html${hash}` });
  const window = happy as unknown as typeof globalThis;
  const { document } = window;
  document.body.innerHTML = renderNodesToHtml(
    [{ type: "Tabs", props: { id: "menu", tabs } }],
    siteLibrary,
    EDITOR_RENDER_CONTEXT,
  );
  if (script) {
    runBehaviour("tabs", window);
  }
  const buttons = () => [...document.querySelectorAll("[role=tab]")] as HTMLElement[];
  const panels = () => [...document.querySelectorAll("[data-wf-tab]")] as HTMLElement[];
  const shown = () =>
    panels()
      .filter((panel) => !panel.hidden)
      .map((panel) => panel.id);
  const press = (key: string, options: KeyboardEventInit = {}) => {
    const event = new window.KeyboardEvent("keydown", { key, bubbles: true, ...options });
    document.activeElement?.dispatchEvent(event);
  };
  return { window, document, buttons, panels, shown, press };
}

const MENU = [
  tab("a", "Breakfast", [text("a1", "Eggs and toast")]),
  tab("b", "Lunch", [text("b1", "Soup")]),
  tab("c", "Cakes", [text("c1", "Lemon drizzle")]),
];

describe("tabs on the exported page (2.11, WCAG 2.1 AA)", () => {
  it("shows every panel under its label without the script, nothing hidden", () => {
    const { document, buttons, panels, shown } = page(MENU, { script: false });

    expect(buttons()).toHaveLength(0);
    expect(document.querySelector("[role=tablist]")?.hasAttribute("hidden")).toBe(true);
    expect(shown()).toEqual(["tab-a", "tab-b", "tab-c"]);
    expect(panels().map((panel) => panel.querySelector("h3")?.textContent)).toEqual([
      "Breakfast",
      "Lunch",
      "Cakes",
    ]);
  });

  it("makes a tab of each panel's label, the first selected and its panel alone shown", () => {
    const { document, buttons, panels, shown } = page(MENU);
    const list = document.querySelector("[role=tablist]");

    expect(list?.hasAttribute("hidden")).toBe(false);
    expect(buttons().map((button) => button.textContent)).toEqual(["Breakfast", "Lunch", "Cakes"]);
    expect(buttons().map((button) => button.getAttribute("aria-selected"))).toEqual([
      "true",
      "false",
      "false",
    ]);
    // One tab in the Tab order; each panel labelled by its tab, its heading left to the tab.
    expect(buttons().map((button) => button.tabIndex)).toEqual([0, -1, -1]);
    const [first] = panels();
    expect(first?.getAttribute("role")).toBe("tabpanel");
    expect(first?.getAttribute("aria-labelledby")).toBe(buttons()[0]?.id);
    expect(buttons()[0]?.getAttribute("aria-controls")).toBe("tab-a");
    expect(first?.querySelector("h3")?.hidden).toBe(true);
    expect(shown()).toEqual(["tab-a"]);
  });

  it("moves with the arrow keys round past either end, Home and End, showing at once", () => {
    const { document, buttons, shown, press } = page(MENU);
    buttons()[0]?.focus();

    press("ArrowLeft");
    expect(shown()).toEqual(["tab-c"]);
    expect(document.activeElement).toBe(buttons()[2]);
    press("ArrowRight");
    expect(shown()).toEqual(["tab-a"]);
    press("End");
    expect(shown()).toEqual(["tab-c"]);
    press("Home");
    expect(shown()).toEqual(["tab-a"]);
    // With a modifier the keys are the browser's.
    press("ArrowRight", { altKey: true });
    expect(shown()).toEqual(["tab-a"]);
  });

  it("moves the way the arrow keys point where text runs from right to left (#2984)", () => {
    const { document, buttons, shown, press } = page(MENU);
    const list = document.querySelector<HTMLElement>("[role=tablist]");
    if (list !== null) list.style.direction = "rtl";
    buttons()[0]?.focus();

    // The second tab is on the left.
    press("ArrowLeft");
    expect(shown()).toEqual(["tab-b"]);
    press("ArrowRight");
    press("ArrowRight");
    expect(shown()).toEqual(["tab-c"]);
    press("ArrowLeft");
    expect(shown()).toEqual(["tab-a"]);
    // The first and the last stay so.
    press("End");
    expect(shown()).toEqual(["tab-c"]);
  });

  it("shows a tab's panel when it is clicked", () => {
    const { buttons, shown } = page(MENU);

    buttons()[1]?.click();

    expect(shown()).toEqual(["tab-b"]);
    expect(buttons()[1]?.getAttribute("aria-selected")).toBe("true");
    expect(buttons()[1]?.classList.contains("tab-active")).toBe(true);
    expect(buttons()[0]?.classList.contains("tab-active")).toBe(false);
  });

  it("hides a panel not chosen until found, and chooses its tab when it is (#395 review)", () => {
    const { window, panels, shown } = page(MENU);

    expect(panels()[1]?.getAttribute("hidden")).toBe("until-found");
    panels()[2]?.dispatchEvent(new window.Event("beforematch"));

    expect(shown()).toEqual(["tab-c"]);
    expect(panels()[0]?.getAttribute("hidden")).toBe("until-found");
  });

  it("chooses the tab holding the page's #anchor, as it opens and as the anchor changes", () => {
    const opened = page(MENU, { hash: "#tab-b" });
    expect(opened.shown()).toEqual(["tab-b"]);

    const { window, shown } = page(MENU);
    window.location.hash = "#tab-c";
    window.dispatchEvent(new window.Event("hashchange"));
    expect(shown()).toEqual(["tab-c"]);
    // An anchor outside the tabs leaves them as they are.
    window.location.hash = "#elsewhere";
    window.dispatchEvent(new window.Event("hashchange"));
    expect(shown()).toEqual(["tab-c"]);
  });

  it("shows a link's tab again when the same link is followed again (#2984)", () => {
    const { window, buttons, shown } = page(MENU, { hash: "#tab-b" });
    buttons()[0]?.click();
    expect(shown()).toEqual(["tab-a"]);

    window.dispatchEvent(new window.Event("wf-same-link"));
    expect(shown()).toEqual(["tab-b"]);
  });

  it("names a Tab's panel by its Advanced anchor, which its tab controls and a link reaches (#709)", () => {
    const lunch = tab("b", "Lunch", [text("b1", "Soup")]);
    const anchored = [
      tab("a", "Breakfast"),
      { ...lunch, props: { ...lunch.props, advanced: { anchorId: "lunch" } } },
      tab("c", "Cakes"),
    ];

    // As exported: the anchor is the panel's id, the only one it has.
    const exported = page(anchored, { script: false });
    expect(exported.panels().map((panel) => panel.id)).toEqual(["tab-a", "lunch", "tab-c"]);

    const { window, buttons, panels, shown } = page(anchored);
    expect(buttons()[1]?.getAttribute("aria-controls")).toBe("lunch");
    expect(panels()[1]?.getAttribute("aria-labelledby")).toBe(buttons()[1]?.id);
    buttons()[1]?.click();
    expect(shown()).toEqual(["lunch"]);
    buttons()[2]?.click();
    expect(shown()).toEqual(["tab-c"]);
    // A link to the anchor chooses its tab, as the page opens and as the anchor changes.
    window.location.hash = "#lunch";
    window.dispatchEvent(new window.Event("hashchange"));
    expect(shown()).toEqual(["lunch"]);
    expect(page(anchored, { hash: "#lunch" }).shown()).toEqual(["lunch"]);
  });

  it("sets up every Tabs and follows the anchor at an #anchor not encoded right (#397 review)", () => {
    const inner: NodeDoc = {
      type: "Tabs",
      props: { id: "inner", tabs: [tab("x", "Hot"), tab("y", "Cold")] },
    };
    // Opened at "#100%", which decodeURIComponent can't decode.
    const { window, document, shown } = page([tab("a", "Drinks", [inner]), tab("b", "Food")], {
      hash: "#100%",
    });
    const errors: unknown[] = [];
    window.addEventListener("error", (event) => errors.push(event));

    const lists = [...document.querySelectorAll("[role=tablist]")];
    expect(lists.map((list) => list.querySelectorAll("[role=tab]").length)).toEqual([2, 2]);
    expect(shown()).toEqual(["tab-a", "tab-x"]);

    window.location.hash = "#50%off";
    window.dispatchEvent(new window.Event("hashchange"));
    expect(errors).toEqual([]);
    expect(shown()).toEqual(["tab-a", "tab-x"]);
  });

  it("leaves tabs inside a panel to themselves", () => {
    const inner: NodeDoc = {
      type: "Tabs",
      props: { id: "inner", tabs: [tab("x", "Hot"), tab("y", "Cold")] },
    };
    const { document } = page([tab("a", "Drinks", [inner]), tab("b", "Food")]);

    const lists = [...document.querySelectorAll("[role=tablist]")];
    expect(lists.map((list) => list.querySelectorAll("[role=tab]").length)).toEqual([2, 2]);
    expect(lists[0]?.textContent).toBe("DrinksFood");
    expect(lists[1]?.textContent).toBe("HotCold");
  });
});
