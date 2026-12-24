// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import { applyPageFootCss, pageFootCss } from "./page-foot.js";

afterEach(() => {
  document.head.innerHTML = "";
});

describe("pageFootCss (#2809)", () => {
  it("is nothing for a page with nothing to move", () => {
    expect(pageFootCss(undefined)).toBe("");
  });

  it("moves the section that takes the space down, or the Footer", () => {
    const band = pageFootCss({ section: "band", grows: false });
    expect(band).toContain('[data-puck-component="band"]');
    expect(band).toContain("margin-top: auto");
  });

  it("grows the section of a page of only coloured ones", () => {
    const css = pageFootCss({ section: "band", grows: true });
    expect(css).toContain("flex-grow: 1");
    expect(css).toContain("align-content: center");
    expect(css).not.toContain("margin-top");
  });

  it("never makes the page as tall as its own frame, which would keep growing", () => {
    const css = pageFootCss({ section: "footer", grows: false });
    expect(css).toContain("min-height: var(--wf-viewport-h, 100vh);");
    expect(css).toContain("min-height: calc(var(--wf-viewport-h, 100vh) + 320px);");
  });

  it("leaves room below what follows the Footer, for its + and grips", () => {
    const css = pageFootCss({ section: "footer", grows: false }, true);
    expect(css).toContain("min-height: calc(var(--wf-viewport-h, 100vh) - 128px);");
  });
});

describe("applyPageFootCss (#2809)", () => {
  it("keeps one style element, emptied when there is nothing to move", () => {
    applyPageFootCss(document, pageFootCss({ section: "footer", grows: false }));
    applyPageFootCss(document, "");
    const styles = document.head.querySelectorAll("style[data-webforge-page-foot]");
    expect(styles).toHaveLength(1);
    expect(styles[0]?.textContent).toBe("");
  });
});
