// @vitest-environment happy-dom

import type { NodeDoc } from "@webforge/model";
import { testComponent } from "@webforge/model/testing";
import {
  EDITOR_RENDER_CONTEXT,
  siteLibrary,
  withStoredComponents,
} from "@webforge/site-components";
import { afterEach, describe, expect, it } from "vitest";
import { applyPageFootCss, pageFootCss, pageFootOf } from "./page-foot.js";
import { splitRenderContext } from "./render-context-sources.js";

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

describe("pageFootOf (#2809)", () => {
  const node = (type: string, id: string, props: Record<string, unknown> = {}): NodeDoc => ({
    type,
    props: { id, ...props },
  });
  const text = (id: string, props: Record<string, unknown> = {}) =>
    node("TextSection", id, { title: "Our story", ...props });
  const band = text("band", { colors: "inverse" });
  const header = [node("Header", "header")];
  const footer = [node("Footer", "footer")];
  const { parts } = splitRenderContext(EDITOR_RENDER_CONTEXT);
  const css = (content: NodeDoc[], more: { ownMargins?: boolean; footer?: NodeDoc[] } = {}) => {
    const layout = { header, footer: more.footer ?? footer };
    return pageFootOf([...header, ...content, ...layout.footer], layout, siteLibrary, {
      ...parts,
      ownMargins: more.ownMargins ?? false,
    });
  };

  it("moves the coloured section a page ends in, or the Footer below the page's own colour", () => {
    expect(css([text("a"), band])).toBe(pageFootCss({ section: "band", grows: false }));
    expect(css([text("a")])).toBe(pageFootCss({ section: "footer", grows: false }));
  });

  it("leaves a page with no sections as it falls", () => {
    expect(css([])).toBe("");
  });

  it("leaves a page as it falls where margins merge, or the site's own code sets them", () => {
    const spaced = { margin: { top: "l", bottom: "l" } };
    expect(css([text("a", spaced), text("b", spaced), band])).toBe("");
    expect(css([text("a"), band], { ownMargins: true })).toBe("");
    expect(css([text("a")], { ownMargins: true })).toBe("");
  });

  it("moves a Blog design's coloured section on a post with nothing in it yet", () => {
    // The design's sections are in the layout, before the Footer (6.10a).
    expect(css([], { footer: [text("intro"), band, ...footer] })).toBe(
      pageFootCss({ section: "band", grows: false }),
    );
  });

  it("leaves room below Contact buttons shown after the Footer", () => {
    const buttons = (props = {}) => [...footer, node("ContactButtons", "buttons", props)];
    const moved = { section: "band", grows: false };
    expect(css([text("a"), band], { footer: buttons() })).toBe(pageFootCss(moved, true));
    expect(css([text("a"), band], { footer: buttons({ hidden: true }) })).toBe(pageFootCss(moved));
  });

  it("passes over one of the site's own sections with nothing to show, as a build does (#2163)", () => {
    const own = testComponent("banner0000000000", { place: "section" });
    const library = withStoredComponents(siteLibrary, [own]);
    const layout = { header, footer };
    const content = [...header, text("a"), node(own.type, "own"), ...footer];
    const shown = (html: string) =>
      pageFootOf(content, layout, library, { ...parts, drawing: () => ({ html }) });

    expect(shown("<p>Hi</p>")).toBe(pageFootCss({ section: "own", grows: false }));
    expect(shown("<p></p>")).toBe(pageFootCss({ section: "footer", grows: false }));
  });
});
