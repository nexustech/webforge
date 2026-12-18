import { describe, expect, it, onTestFinished } from "vitest";
import { siteLibrary, starterLayout } from "./catalogue/index.js";
import {
  openWindow,
  pageOf,
  renderComponent,
  runBehaviour,
} from "./component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml } from "./render-static.js";

// The site components' test kit (#1982).

describe("the site components' test kit", () => {
  it("opens a window of its own for each page, and closes them after the test", () => {
    const happy = openWindow();
    const page = pageOf('<p class="greeting">Hello</p>');
    // Runs after the test's after-hooks, the kit's included, which close its windows.
    onTestFinished(() => {
      expect(happy.closed).toBe(true);
      expect(page.defaultView).toBeNull();
    });

    expect(page.querySelector(".greeting")?.textContent).toBe("Hello");
    expect(page).not.toBe(happy.document);
    expect(happy.closed).toBe(false);
  });

  it("names a component by its type in kebab case unless given an id", () => {
    // A Contact form draws its id into its fields' ids, so its HTML shows which it was given.
    expect(renderComponent("ContactForm")).toBe(
      renderComponent("ContactForm", { id: "contact-form" }),
    );
    expect(renderComponent("ContactForm")).not.toBe(
      renderComponent("ContactForm", { id: "contactform" }),
    );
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
