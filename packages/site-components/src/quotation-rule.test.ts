import { CUSTOM_CODE_CLASS, DEFAULT_THEME, type OwnDrawing } from "@webforge/model";
import { themeCss } from "@webforge/themes";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { drawnPage, pageOf, siteNode } from "./component-test-kit.test-helper.js";
import { filledDrawing, ownDrawingElement } from "./own-drawing.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";

// The line beside a quotation in a text (#3143) is one rule of the site's stylesheet, not classes on
// every text. What it reaches, and what it leaves as it was drawn.

const RULE = /@layer components \{\s*([^{}]*blockquote[^{}]*)\{([^}]*)\}/.exec(
  themeCss(DEFAULT_THEME),
);
const [, SELECTOR = "", BODY = ""] = (RULE ?? []).map((part) => part.replace(/\s+/g, " ").trim());

const SAID = "<p>One</p><blockquote><p>Two</p></blockquote>";
/** A person's own HTML that has the names the rule goes by. */
const THEIRS =
  '<blockquote>Bare</blockquote><div class="text-body"><blockquote>Inside</blockquote></div>';

type Page = Pick<ReturnType<typeof pageOf>, "querySelectorAll">;
/** The rule's selector: what it reaches, but for what's `[class]` or in one of the classes named. */
const [, REACHES = "", NOT = ""] = /^(.*):not\((.*)\)$/.exec(SELECTOR) ?? [];
const LEFT_OUT = NOT.split(",").map((part) => part.trim());
/**
 * Whether the rule reaches each quotation of `page`. Its `:not()` is read here, a part at a time, as
 * happy-dom takes no `.name *` in one; `quote.spec.ts` in e2e/export has the browsers read it.
 */
const reached = (page: Page) =>
  [...page.querySelectorAll("blockquote")].map(
    (quotation) =>
      quotation.matches(REACHES) &&
      !LEFT_OUT.some((part) =>
        part.endsWith(" *")
          ? quotation.parentElement?.closest(part.slice(0, -2)) != null
          : quotation.matches(part),
      ),
  );

describe("a quotation's line in a text (#3143)", () => {
  it.each([
    ["a Text", siteNode("Text", { text: SAID })],
    ["the Text section", siteNode("TextSection", { text: SAID })],
    ["a section's text", siteNode("Features", { text: SAID, items: [] })],
    ["an FAQ's answer", siteNode("Faq", { items: [siteNode("FaqItem", { answer: SAID })] })],
    [
      "an Accordion's answer",
      siteNode("Accordion", { items: [siteNode("AccordionItem", { text: SAID })] }),
    ],
  ])("is beside one in %s", (_, node) => {
    expect(reached(drawnPage([node]))).toEqual([true]);
  });

  it.each(["cards", "large", "photos", "single", "wall"])(
    "isn't beside a testimonial's quote: %s",
    (variant) => {
      const found = reached(drawnPage([siteNode("Testimonials", { variant })]));
      expect(found).toEqual([false, false, false]);
    },
  );

  it.each(["line", "mark"])("isn't added to a Quote's own: %s", (style) => {
    expect(reached(drawnPage([siteNode("Quote", { style })]))).toEqual([false]);
  });

  it("leaves Custom Code as it's written, whatever names it uses, in a Text's classes or not", () => {
    const page = drawnPage([siteNode("CustomCode", { code: THEIRS })], { rawCustomCode: true });
    expect(page.querySelector(`.${CUSTOM_CODE_CLASS}`)).not.toBeNull();
    expect(reached(page)).toEqual([false, false]);
  });

  it("leaves what a component of the site's own draws as it's written", () => {
    const drawing: OwnDrawing = { html: THEIRS };
    const shown = filledDrawing(
      { place: "element", fields: {}, defaults: {} },
      { id: "e", values: {}, context: { ...EDITOR_RENDER_CONTEXT, drawing: () => drawing } },
    );
    const page = pageOf(renderToStaticMarkup(ownDrawingElement(shown, false)));
    expect(reached(page)).toEqual([false, false]);
  });

  it("is as wide as a Quote's line, and as far from the words", () => {
    const figure = drawnPage([siteNode("Quote")]).querySelector("figure");
    const [, line] = /\bborder-s-(\d+)\b/.exec(figure?.className ?? "") ?? [];
    const [, indent] = /\bps-(\d+)\b/.exec(figure?.className ?? "") ?? [];
    expect(BODY).toBe(
      `margin-block: calc(var(--spacing) * 4); border-inline-start: ${line}px solid; padding-inline-start: calc(var(--spacing) * ${indent});`,
    );
  });
});
