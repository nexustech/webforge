import { t } from "@webforge/i18n/components";
import type { NodeDoc } from "@webforge/model";
import { describe, expect, it } from "vitest";
import {
  definitionOf,
  drawnPage,
  pageOf,
  renderComponent,
  siteNode,
} from "../component-test-kit.test-helper.js";
import { LARGE_QUOTE_CLASSES } from "../quote.js";

type Props = Readonly<Record<string, unknown>>;
const SAID = { quote: "<p>Best bread in town.</p>", name: "Sam", source: "The Leeds Post" };
const drawn = (props: Props = {}) => pageOf(renderComponent("Quote", { ...SAID, ...props }));

/** A Quote's figure in a Section with `around`, with `own` over its values. */
const figureIn = (around: Props, own: Props = {}) => {
  const quote: NodeDoc = siteNode("Quote", { ...SAID, ...own });
  const figure = drawnPage([siteNode("Section", { ...around, content: [quote] })]).querySelector(
    ".site-quote figure",
  );
  if (figure === null) throw new Error("No figure");
  return figure;
};
/** The classes of `element` that give it the main colour. */
const mainIn = (element: { getAttribute(name: string): string | null } | null) =>
  (element?.getAttribute("class") ?? "").split(" ").filter((name) => name.includes("primary"));

describe("the Quote (#1533)", () => {
  it("starts with words to replace and a line at its side, as the Add panel places it", () => {
    const page = pageOf(renderComponent("Quote"));
    expect(page.querySelector(".site-quote > figure > blockquote")?.textContent).toBe(
      t("starter.quoteText"),
    );
    expect(page.querySelector("figcaption")?.textContent).toBe(t("starter.quoteName"));
    expect(page.querySelector("figure")?.classList.contains("border-s-4")).toBe(true);
    expect(page.querySelector("svg")).toBeNull();
  });

  it("shows who said it over where it's from, and neither line while it's empty", () => {
    const caption = (props: Props) =>
      [...(drawn(props).querySelector("figcaption")?.children ?? [])].map(
        (line) => line.textContent,
      );
    expect(caption({})).toEqual(["Sam", "The Leeds Post"]);
    expect(caption({ source: " " })).toEqual(["Sam"]);
    expect(caption({ name: "" })).toEqual(["The Leeds Post"]);
    expect(drawn({ name: "", source: "" }).querySelector("figcaption")).toBeNull();
  });

  it("has a large quotation mark in place of the line, hidden from screen readers", () => {
    const page = drawn({ style: "mark" });
    expect(page.querySelector("figure")?.className).not.toContain("border");
    expect(page.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    // On its root, so the Appearance group's text settings change them.
    expect(page.querySelector(".site-quote")?.className).toContain(LARGE_QUOTE_CLASSES);
    expect(page.querySelector("figcaption")?.className).toContain("not-italic");
  });

  it("draws both in the main colour on the page's surfaces, whatever its Text colour", () => {
    for (const around of [{}, { colors: "inverse" }, { lookBackground: "base-200" }]) {
      for (const own of [{}, { lookColor: "accent" }]) {
        expect(mainIn(figureIn(around, own))).toEqual(["border-primary"]);
        const mark = figureIn(around, { ...own, style: "mark" }).querySelector("svg");
        expect(mainIn(mark)).toEqual(["text-primary"]);
      }
    }
  });

  it("draws both in the text's colour on a Background, its own too, but not on paper", () => {
    const brand = { lookBackground: "primary" };
    for (const [around, own] of [
      [brand, {}],
      [{}, brand],
    ] as const) {
      expect(mainIn(figureIn(around, own))).toEqual(["print:border-primary"]);
      const mark = figureIn(around, { ...own, style: "mark" }).querySelector("svg");
      expect(mainIn(mark)).toEqual(["print:text-primary"]);
    }
  });

  it("tells AI apps to use it for what somebody said, and not a quotation in a Text", () => {
    // A quotation in a Text isn't marked as an example (#3143), and a Quote's words always are.
    expect(definitionOf("Quote").fields.quote?.help).toContain(
      "Use a Quote for anything somebody said about the business, never a quotation in a Text element",
    );
  });
});
