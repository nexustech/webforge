// @vitest-environment happy-dom
// Security review S8 (docs/reviews/2026-10-30-security-review.md), restored by #652 as a documented
// exception: Puck's canvas is a same-origin srcdoc frame, which the engine reaches into, so it can't
// be sandboxed. ADR 0023 draws the boundary instead: no script of the site's or the person's ever
// runs in it, only in a separate view with no preload. A sandbox here would mean that ADR changes.

import { DEFAULT_THEME, type PageDoc } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import { type ComponentLibrary, textValue, withStoredComponents } from "@webforge/site-components";
import { act } from "react";
import { describe, expect, it } from "vitest";
import { createPuckEngine } from "./puck-engine.js";

const library: ComponentLibrary = {
  components: {
    Heading: {
      label: "Heading",
      fields: { text: { kind: "text", label: "Text", inline: true } },
      defaults: { text: "Heading" },
      render: ({ values }) => <p className="t-heading">{textValue(values.text)}</p>,
    },
  },
};
const page: PageDoc = {
  root: { props: {} },
  content: [{ type: "Heading", props: { id: "a", text: "First" } }],
};

describe("security review customcode-2: canvas iframe isolation (spec 01 §9, ADR 0023)", () => {
  it("renders the canvas in a same-origin srcdoc iframe, the exception ADR 0023 documents", async () => {
    const element = document.createElement("div");
    document.body.append(element);
    // Default options: the iframe is on, as in the editor.
    const engine = createPuckEngine();
    await act(async () => {
      engine.mount(element, { library, theme: { ...DEFAULT_THEME, preset: "test" } });
      engine.loadPage(page, { header: [], footer: [] });
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    const iframe = element.querySelector("iframe");
    try {
      expect(iframe).not.toBeNull();
      expect(iframe?.hasAttribute("srcdoc")).toBe(true);
      // Not sandboxed: the engine reaches into the frame (S8). So nothing may run in it (ADR 0023).
      expect(iframe?.hasAttribute("sandbox")).toBe(false);
    } finally {
      // Inside act(), so React's work after the unmount ends here, not after the environment goes.
      await act(async () => engine.destroy());
      element.remove();
    }
  });
});

describe("what a site's own component drew, on the canvas (C4, ADR 0028 point 7)", () => {
  it("is cleaned by the canvas itself, whatever it's handed", async () => {
    const element = document.createElement("div");
    document.body.append(element);
    // Without the iframe, so the canvas is in this document.
    const engine = createPuckEngine({ iframe: false });
    const card = testComponent("pricecard0000000", { label: "Price card", place: "section" });
    const html = [
      '<p class="t-kept" onclick="steal()">Kept</p>',
      "<script>steal()</script>",
      '<img src="x" onerror="steal()">',
      '<img src="https://example.com/seen.png">',
      '<a class="t-link" href="javascript:steal()">Link</a>',
      '<iframe src="https://example.com"></iframe>',
      '<form action="https://example.com"><input name="x"></form>',
      '<div class="t-styled" style="background: url(https://example.com/seen.png)">Styled</div>',
    ].join("");
    try {
      await act(async () => {
        engine.mount(element, {
          library: withStoredComponents(library, [card]),
          theme: { ...DEFAULT_THEME, preset: "test" },
        });
        engine.loadPage(
          { root: { props: {} }, content: [{ type: card.type, props: { id: "p" } }] },
          { header: [], footer: [] },
        );
        engine.setDrawings(() => ({ html }));
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
      const drawn = element.querySelector(".wf-own");
      expect(drawn?.querySelector(".t-kept")?.textContent).toBe("Kept");
      expect(drawn?.querySelectorAll("script, iframe, form, input")).toHaveLength(0);
      expect(drawn?.querySelector(".t-link")?.hasAttribute("href")).toBe(false);
      const attributes = [...(drawn?.querySelectorAll("*") ?? [])].flatMap((each) =>
        [...each.attributes].map(({ name, value }) => `${name}=${value}`),
      );
      expect(attributes.filter((each) => /^on|javascript:|https?:/.test(each))).toEqual([]);
    } finally {
      await act(async () => engine.destroy());
      element.remove();
    }
  });
});
