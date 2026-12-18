import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { withAdvanced } from "./advanced.js";

describe("withAdvanced", () => {
  const html = (advanced: unknown) =>
    renderToStaticMarkup(withAdvanced(<h2 className="site-heading">Hi</h2>, advanced));

  it("adds the classes after the component's own, the attributes and the anchor as id", () => {
    expect(
      html({
        className: "shadow-lg",
        anchorId: "opening-times",
        attributes: { "data-track": "hero", tabindex: "0", role: "note" },
      }),
    ).toBe(
      '<h2 class="site-heading shadow-lg" data-track="hero" tabindex="0" role="note" id="opening-times">Hi</h2>',
    );
  });

  it("leaves the component's own attributes as it wrote them (#650)", () => {
    expect(
      renderToStaticMarkup(
        withAdvanced(<div data-interval="5000" tabIndex={-1} />, {
          attributes: { "data-interval": "1", tabindex: "0", "data-track": "hero" },
        }),
      ),
    ).toBe('<div data-interval="5000" tabindex="-1" data-track="hero"></div>');
  });

  it("leaves the output alone without options, with invalid ones, or without an element root", () => {
    expect(html(undefined)).toBe('<h2 class="site-heading">Hi</h2>');
    // Checked again here: an event handler never reaches a page, whatever the document holds.
    expect(html({ attributes: { onclick: "alert(1)" } })).toBe('<h2 class="site-heading">Hi</h2>');
    expect(html({ anchorId: "Not valid" })).toBe('<h2 class="site-heading">Hi</h2>');
    expect(renderToStaticMarkup(withAdvanced("text", { className: "x" }))).toBe("text");
  });
});
