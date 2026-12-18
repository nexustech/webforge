// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TooltipProvider } from "@webforge/editor-ui";
import {
  copiedNodeId,
  type NodeDoc,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type SiteDoc,
} from "@webforge/model";
import { siteLibrary } from "@webforge/site-components";
import { createFakeEngine } from "@webforge/test-utils/renderer";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { starterSite } from "../../shared/starter-site.js";
import { sessionWith } from "../testing/fixtures.js";
import { selectionPath } from "./breadcrumbs.js";
import { BreadcrumbSteps, CanvasBreadcrumbs } from "./CanvasBreadcrumbs.js";

const HOURS = "shared-hours" as SharedSectionId;

const heading = (id: string, extra: Record<string, unknown> = {}): NodeDoc => ({
  type: "Heading",
  props: { id, text: id, ...extra },
});

/**
 * A home page "Home" with a Section holding a named Heading, then a linked copy of "Opening hours";
 * a Header region with a Section holding a Heading.
 */
function site(): SiteDoc {
  const base = starterSite();
  const home = base.pages[base.homePageId];
  if (home === undefined) throw new Error("no home page");
  return {
    ...base,
    pages: {
      ...base.pages,
      [home.id]: {
        ...home,
        title: "Home",
        doc: {
          root: { props: {} },
          content: [
            {
              type: "Section",
              props: { id: "s1", content: [heading("a", { layerName: "Intro" })] },
            },
            { type: SHARED_COPY_TYPE, props: { id: "c1", sharedSectionId: HOURS } },
          ],
        },
      },
    },
    layout: {
      ...base.layout,
      header: [{ type: "Section", props: { id: "top", content: [heading("logo")] } }],
    },
    sharedSections: {
      [HOURS]: {
        id: HOURS,
        name: "Opening hours",
        section: { type: "Section", props: { id: "s", content: [heading("t")] } },
      },
    },
  };
}

describe("selectionPath (1.30, UX-9)", () => {
  const path = (nodeId: string | null) => {
    const doc = site();
    return selectionPath(doc, doc.homePageId, nodeId, siteLibrary).map(({ id, label }) => [
      id,
      label,
    ]);
  };

  it("goes from the page down to the selected element, by Layers' names", () => {
    expect(path(null)).toEqual([[null, "Home"]]);
    expect(path("a")).toEqual([
      [null, "Home"],
      ["s1", "Section"],
      ["a", "Intro"],
    ]);
    // An element the page doesn't have: just the page.
    expect(path("gone")).toEqual([[null, "Home"]]);
    // A page with no title yet.
    const untitled = site();
    const home = untitled.pages[untitled.homePageId];
    if (home !== undefined) home.title = " ";
    expect(selectionPath(untitled, untitled.homePageId, null, siteLibrary)[0]?.label).toBe("Page");
  });

  it("names the shared Header, and a linked copy by its section, under the canvas's ids", () => {
    expect(path("logo")).toEqual([
      [null, "Home"],
      ["top", "Header"],
      ["logo", "Heading"],
    ]);
    expect(path(copiedNodeId("c1", "t"))).toEqual([
      [null, "Home"],
      [copiedNodeId("c1", "s"), "Opening hours"],
      [copiedNodeId("c1", "t"), "Heading"],
    ]);
  });
});

describe("CanvasBreadcrumbs", () => {
  afterEach(cleanup);

  it("follows the selection, selects on click and outlines on hover", async () => {
    const session = sessionWith(site());
    const engine = createFakeEngine();
    render(<CanvasBreadcrumbs session={session} engine={engine} />);
    const crumbs = () => screen.getAllByRole("button").map((button) => button.textContent);

    expect(screen.getByRole("navigation", { name: "Where the selection is" })).toBeDefined();
    expect(crumbs()).toEqual(["Home"]);
    act(() => session.select("a"));
    expect(crumbs()).toEqual(["Home", "Section", "Intro"]);
    expect(screen.getByRole("button", { name: "Intro" }).getAttribute("aria-current")).toBe(
      "location",
    );

    await userEvent.hover(screen.getByRole("button", { name: "Section" }));
    expect(engine.outline).toHaveBeenLastCalledWith("s1");
    await userEvent.click(screen.getByRole("button", { name: "Section" }));
    expect(session.ui.getState().nodeId).toBe("s1");
    await userEvent.unhover(screen.getByRole("button", { name: "Section" }));
    expect(engine.outline).toHaveBeenLastCalledWith(null);

    // The page: nothing selected.
    await userEvent.click(screen.getByRole("button", { name: "Home" }));
    expect(session.ui.getState().nodeId).toBeNull();
  });

  it("has the selected element's toolbar at its end, after the steps (UI5b, #1458)", () => {
    const session = sessionWith(site());
    render(
      <CanvasBreadcrumbs
        session={session}
        engine={null}
        end={<div role="toolbar" aria-label="Selected element" />}
      />,
    );
    const line = screen.getByRole("navigation", { name: "Where the selection is" }).parentElement;
    expect(line?.lastElementChild?.getAttribute("aria-label")).toBe("Selected element");
  });

  it("keeps the focus on a step chosen with the keyboard, as the trail changes (#1458)", async () => {
    const session = sessionWith(site());
    session.select("a");
    render(<CanvasBreadcrumbs session={session} engine={null} />);
    screen.getByRole("button", { name: "Section" }).focus();

    await userEvent.keyboard("{Enter}");

    expect(session.ui.getState().nodeId).toBe("s1");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Section" }));
  });

  it("folds the steps between the page and the element into a menu when short of room (#1458)", async () => {
    // The steps' list 300 px wide, its content 600 however many fold: all that can, fold.
    for (const [key, value] of [
      ["clientWidth", 300],
      ["scrollWidth", 600],
    ] as const) {
      Object.defineProperty(HTMLElement.prototype, key, {
        configurable: true,
        get(this: HTMLElement) {
          return this.tagName === "OL" ? value : 0;
        },
      });
      onTestFinished(() => {
        Reflect.deleteProperty(HTMLElement.prototype, key);
      });
    }
    const session = sessionWith(site());
    session.select("a");
    render(
      <TooltipProvider>
        <CanvasBreadcrumbs session={session} engine={null} />
      </TooltipProvider>,
    );
    const nav = screen.getByRole("navigation", { name: "Where the selection is" });

    // The page and the element stay; Section is folded, still read in the list.
    const more = screen.getByRole("button", { name: "More steps" });
    expect(screen.getByRole("button", { name: "Home" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Intro" })).toBeDefined();
    expect(screen.queryByRole("button", { name: "Section" })).toBeNull();
    expect(nav.textContent).toContain("Section");

    // Still short of room with every step folded: squeezed, with less padding (#1890), and "…"
    // still 24 px wide at least.
    expect(screen.getByRole("button", { name: "Home" }).className).toContain("px-0.5");
    expect(screen.getByRole("button", { name: "Intro" }).className).toContain("px-0.5");
    expect(more.className).toContain("min-w-7");

    await userEvent.click(more);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Section" }));
    expect(session.ui.getState().nodeId).toBe("s1");
  });

  it("folds in the render a step is renamed longer, before any resize is told of (#2488)", () => {
    // The steps' list 300 px wide; its content as wide as the test says.
    const widths = { clientWidth: 300, scrollWidth: 200 };
    for (const key of ["clientWidth", "scrollWidth"] as const) {
      Object.defineProperty(HTMLElement.prototype, key, {
        configurable: true,
        get(this: HTMLElement) {
          return this.tagName === "OL" ? widths[key] : 0;
        },
      });
      onTestFinished(() => {
        Reflect.deleteProperty(HTMLElement.prototype, key);
      });
    }
    const steps = (element: string) => (
      <TooltipProvider>
        <BreadcrumbSteps
          crumbs={[
            { id: null, label: "Home" },
            { id: "s1", label: "Section" },
            { id: "a", label: element },
          ]}
          onSelect={() => undefined}
          onOutline={() => undefined}
        />
      </TooltipProvider>
    );
    const { rerender } = render(steps("Intro"));
    expect(screen.getByRole("button", { name: "Section" })).toBeDefined();
    // Renamed: the same steps, one wider than the line now has room for.
    widths.scrollWidth = 600;

    act(() => rerender(steps("Our opening hours and where to find us")));

    // happy-dom's ResizeObserver never reports: only the render's own fit can have folded it.
    expect(screen.queryByRole("button", { name: "Section" })).toBeNull();
  });

  it("keeps the steps whole, with their padding, while the line has room (#1890)", () => {
    const session = sessionWith(site());
    session.select("a");
    render(<CanvasBreadcrumbs session={session} engine={null} />);

    for (const name of ["Home", "Section", "Intro"]) {
      const step = screen.getByRole("button", { name });
      expect(step.className).toContain("px-1.5");
      expect(step.closest("li")?.className).toContain("shrink-0");
    }
  });

  it("takes the outline away when the step under the pointer goes, or the bar (#253 review)", async () => {
    const session = sessionWith(site());
    const engine = createFakeEngine();
    session.select("a");
    const { unmount } = render(<CanvasBreadcrumbs session={session} engine={engine} />);

    await userEvent.hover(screen.getByRole("button", { name: "Intro" }));
    expect(engine.outline).toHaveBeenLastCalledWith("a");
    // Esc or Delete while the pointer is on it: the step goes, and the pointer never leaves it.
    act(() => session.select(null));
    expect(engine.outline).toHaveBeenLastCalledWith(null);

    act(() => session.select("a"));
    await userEvent.hover(screen.getByRole("button", { name: "Section" }));
    vi.mocked(engine.outline).mockClear();
    unmount();
    expect(engine.outline).toHaveBeenCalledWith(null);
  });
});

describe("a step cut short (#1731)", () => {
  it("shows its whole name in a tooltip, on pointing at it and on the keyboard's focus", async () => {
    const page = "Boiler Servicing, Repairs and Emergency Callouts Across Town";
    const user = userEvent.setup();
    render(
      <TooltipProvider delayDuration={0}>
        <BreadcrumbSteps
          crumbs={[
            { id: null, label: page },
            { id: "section-1", label: "Section" },
          ]}
          onSelect={() => undefined}
          onOutline={() => undefined}
        />
      </TooltipProvider>,
    );
    // A test's page lays nothing out: cut the page's step short by hand.
    const step = screen.getByRole("button", { name: page });
    Object.defineProperty(step, "scrollWidth", { configurable: true, value: 400 });
    Object.defineProperty(step, "clientWidth", { configurable: true, value: 180 });

    await user.hover(step);
    expect((await screen.findByRole("tooltip")).textContent).toBe(page);
    await user.unhover(step);
    await user.keyboard("{Escape}");
    await user.tab();
    expect(document.activeElement).toBe(step);
    expect((await screen.findByRole("tooltip")).textContent).toBe(page);

    // One that fits has none.
    await user.hover(screen.getByRole("button", { name: "Section" }));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryAllByRole("tooltip").map((tip) => tip.textContent)).not.toContain("Section");
  });
});
