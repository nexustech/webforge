import type { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { siteLibrary, starterLayout } from "./catalogue/index.js";
import {
  openWindow,
  pageOf,
  renderComponent,
  runBehaviour,
} from "./component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "./library.js";
import { renderNodesToHtml } from "./render-static.js";

// The site components' test kit (#1982).

describe("the site components' test kit", () => {
  let earlier: Window | undefined;

  it("opens a window of its own for each page", () => {
    earlier = openWindow();
    const page = pageOf('<p class="greeting">Hello</p>');

    expect(page.querySelector(".greeting")?.textContent).toBe("Hello");
    expect(page).not.toBe(earlier.document);
    expect(earlier.closed).toBe(false);
  });

  it("closes a test's windows after it", () => {
    expect(earlier?.closed).toBe(true);
  });

  it("renders a component over its defaults, with its type as its id unless given one", () => {
    const defaults = siteLibrary.components.Stats?.defaults;

    expect(renderComponent("Stats")).toBe(
      renderNodesToHtml(
        [{ type: "Stats", props: { ...defaults, id: "stats" } }],
        siteLibrary,
        EDITOR_RENDER_CONTEXT,
      ),
    );
    expect(renderComponent("Stats", { id: "numbers", title: "In numbers" })).toBe(
      renderNodesToHtml(
        [{ type: "Stats", props: { ...defaults, id: "numbers", title: "In numbers" } }],
        siteLibrary,
        EDITOR_RENDER_CONTEXT,
      ),
    );
    expect(
      pageOf(renderComponent("Stats", { title: "In numbers" })).querySelector("h2")?.textContent,
    ).toBe("In numbers");
  });

  it("runs a behaviour with the window's names, and a test's own in their place", () => {
    const [header] = starterLayout("Bakery").header;
    if (header === undefined) throw new Error("No Header");
    const html = renderNodesToHtml(
      [{ ...header, props: { ...header.props, sticky: true } }],
      siteLibrary,
      EDITOR_RENDER_CONTEXT,
    );
    const watched: unknown[] = [];
    class Watch {
      observe(target: unknown) {
        watched.push(target);
      }
    }
    const happy = openWindow();
    happy.document.body.innerHTML = html;

    runBehaviour("sticky", happy, { ResizeObserver: Watch });

    expect(watched).toEqual([happy.document.querySelector("[data-wf-sticky]")]);
  });
});
