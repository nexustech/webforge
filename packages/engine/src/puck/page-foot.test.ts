// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import { applyPageFootCss, pageFootCss } from "./page-foot.js";

afterEach(() => {
  document.head.innerHTML = "";
});

describe("pageFootCss (#2809)", () => {
  it("is nothing for a page with nothing to move", () => {
    expect(pageFootCss(undefined, undefined)).toBe("");
  });

  it("moves the section that takes the space down, else the Footer", () => {
    const band = pageFootCss({ section: "band", grows: false }, "footer");
    expect(band).toContain('[data-puck-component="band"]');
    expect(band).not.toContain("footer");
    expect(band).toContain("margin-top: auto");
    expect(pageFootCss(undefined, "footer")).toContain('[data-puck-component="footer"]');
  });

  it("grows the section of a page of only coloured ones", () => {
    const css = pageFootCss({ section: "band", grows: true }, "footer");
    expect(css).toContain("flex-grow: 1");
    expect(css).not.toContain("margin-top");
  });

  it("never makes the page as tall as its own frame, which would keep growing", () => {
    const css = pageFootCss(undefined, "footer");
    expect(css).toContain("min-height: var(--wf-viewport-h, 100vh);");
    expect(css).toContain("min-height: calc(var(--wf-viewport-h, 100vh) + 320px);");
  });
});

describe("applyPageFootCss (#2809)", () => {
  it("keeps one style element, emptied when there is nothing to move", () => {
    applyPageFootCss(document, pageFootCss(undefined, "footer"));
    applyPageFootCss(document, "");
    const styles = document.head.querySelectorAll("style[data-webforge-page-foot]");
    expect(styles).toHaveLength(1);
    expect(styles[0]?.textContent).toBe("");
  });
});
