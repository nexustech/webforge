import type { NodeDoc, SiteCollection } from "@webforge/model";
import { DEFAULT_THEME } from "@webforge/model";
import { themeCss } from "@webforge/themes";
import { describe, expect, it } from "vitest";
import { siteLibrary } from "./catalogue/index.js";
import { drawnPage, type pageOf, siteNode } from "./component-test-kit.test-helper.js";

// Where lines break in titles and body text (#1923) is a few rules of the site's stylesheet, and a
// value passes down to everything inside what a rule reaches. So this reads the value each text
// ends up with, in every component, and not only which elements a rule names.

type Page = ReturnType<typeof pageOf>;
type Drawn = NonNullable<ReturnType<Page["querySelector"]>>;

/** The stylesheet's rules for where lines break, in its order: each selector and its value. */
const RULES = [
  ...themeCss(DEFAULT_THEME).matchAll(/^\s*([^{}\n]+) \{ text-wrap-style: (\w+); \}$/gm),
].map(([, selector = "", value = ""]) => ({ selector, value }));

/** The value a text in `element` ends up with: the nearest rule's, up from it. */
function breaksOf(element: Drawn | null): string {
  for (let at = element; at !== null; at = at.parentElement) {
    const own = RULES.filter(({ selector }) => at?.matches(selector)).at(-1);
    if (own !== undefined) return own.value;
  }
  return "auto";
}

/** What a slot that takes any element is filled with: every element but those that hold others. */
const ELEMENTS = Object.entries(siteLibrary.components)
  .filter(
    ([, { place, fields }]) =>
      (place ?? "element") === "element" &&
      !Object.values(fields).some((field) => field.kind === "slot" && field.allow === undefined),
  )
  .map(([type]) => type);

/** `type` in each of its layouts and styles, its slots filled with what each can hold. */
function drawings(type: string, held = true): NodeDoc[] {
  const def = siteLibrary.components[type];
  if (def === undefined) throw new Error(`No ${type}`);
  const filled: Record<string, unknown> = {};
  for (const [name, field] of Object.entries(def.fields)) {
    if (name.startsWith("look")) continue;
    if (field.kind === "link") filled[name] = { kind: "url", href: "https://example.com/" };
    if (field.kind === "toggle") filled[name] = true;
    if (field.kind === "text" && (def.defaults[name] ?? "") === "") filled[name] = "Words";
    if (field.kind === "slot" && held) {
      filled[name] = (field.allow ?? ELEMENTS).flatMap((kind) => drawings(kind, false));
    }
  }
  const choices = ["variant", "style"].flatMap((name) => {
    const field = def.fields[name];
    return field?.kind === "select" ? field.options.map(({ value }) => ({ [name]: value })) : [];
  });
  return (choices.length === 0 ? [{}] : choices).map((choice) =>
    siteNode(type, { ...filled, ...choice }),
  );
}

/** A Blog with one post, for Latest posts to draw. */
const BLOG: SiteCollection = {
  id: "blog",
  name: "Blog",
  folder: "blog",
  items: [
    {
      pageId: "post",
      path: "blog/post",
      values: {
        title: { kind: "text", text: "Our new ovens" },
        date: { kind: "date", date: "2026-11-10" },
        summary: { kind: "text", text: "Bread an hour earlier." },
      },
    },
  ],
};
const drawn = (nodes: readonly NodeDoc[]) => drawnPage(nodes, { posts: () => BLOG });
const everything = () =>
  drawn(Object.keys(siteLibrary.components).flatMap((type) => drawings(type)));

/** Each of `page`'s elements with words of its own that `selector` finds, or has round it. */
const wordsIn = (page: Page, selector: string): Drawn[] =>
  [...page.querySelectorAll("body *")].filter(
    (element) =>
      element.closest(selector) !== null &&
      [...element.childNodes].some(
        (node) => node.nodeType === 3 && (node.textContent ?? "").trim() !== "",
      ),
  );
const valuesOf = (elements: readonly Drawn[]) => [...new Set(elements.map(breaksOf))];

describe("where lines break in titles and body text (#1923)", () => {
  it("evens out the lines of every title", () => {
    const page = everything();
    // By element as well as by size, so a title in a look of its own is seen.
    const headings = [...page.querySelectorAll("h1, h2, h3, h4, h5, h6")].filter(
      (title) => title.querySelector(".badge") === null,
    );
    expect(
      headings.filter((title) => breaksOf(title) !== "balance").map((title) => title.outerHTML),
    ).toEqual([]);
    expect(headings.map((title) => title.textContent)).toContain("Our new ovens");
    for (const size of ["h1", "h2", "h3"]) {
      const titles = [...page.querySelectorAll(`.text-${size}`)].filter(
        (title) => title.querySelector(".badge") === null,
      );
      expect(titles.length, size).toBeGreaterThan(0);
      expect(valuesOf(titles), size).toEqual(["balance"]);
    }
  });

  it.each([
    ["an FAQ's questions, all of them open", siteNode("Faq", { variant: "open" }), "h3"],
    ["a post on a card", siteNode("LatestPosts", { title: "" }), "h3"],
    ["a post in a list", siteNode("LatestPosts", { title: "", variant: "list" }), "h3"],
    ["a post on the Blog's own page", siteNode("LatestPosts", { page: 1 }), "li h2"],
    [
      "a post in a list on the Blog's own page",
      siteNode("LatestPosts", { page: 1, variant: "list" }),
      "li h2",
    ],
  ])("evens out the lines of %s", (_, node, selector) => {
    const titles = [...drawn([node]).querySelectorAll(selector)];
    expect(titles.length).toBeGreaterThan(0);
    expect(valuesOf(titles)).toEqual(["balance"]);
  });

  it.each([
    ["a Text", siteNode("Text"), ".site-text p"],
    ["a section's intro", siteNode("Features"), "section > div p"],
    ["a Hero's lead", siteNode("Hero", { text: "Words" }), "p.text-body"],
    ["a card's text", siteNode("Feature"), "p"],
    ["a List", siteNode("List"), "li"],
    ["an FAQ's answer", siteNode("FaqItem"), ".collapse-content p"],
    ["an Accordion's text", siteNode("AccordionItem"), ".collapse-content p"],
    ["a post's summary on a card", siteNode("LatestPosts"), ".site-post-card p"],
    [
      "a post's summary in a list",
      siteNode("LatestPosts", { variant: "list" }),
      ".site-post-row p",
    ],
    ["a Quote beside a line", siteNode("Quote", { style: "line" }), "blockquote p"],
    ["a Quote under a mark", siteNode("Quote", { style: "mark" }), "blockquote p"],
    ...["cards", "large", "photos", "single", "wall"].map(
      (variant) =>
        [
          `a testimonial, ${variant}`,
          siteNode("Testimonials", { variant }),
          "blockquote p",
        ] as const,
    ),
  ] as const)("keeps a word from ending %s alone", (_, node, selector) => {
    const texts = [...drawn([node]).querySelectorAll(selector)];
    expect(texts.length).toBeGreaterThan(0);
    expect(valuesOf(texts)).toEqual(["pretty"]);
  });

  it.each([
    ["buttons", ".btn, button"],
    ["a form's labels and fields", "label, legend"],
    ["table cells", "td, th"],
    ["menus", "nav a"],
    ["a plan's name beside its badge, and the badge", "h3:has(.badge)"],
    ["tags", ".site-list-item.rounded-selector, .badge"],
    ["captions", "figcaption"],
    ["an FAQ's questions that open and close", "summary"],
  ])("leaves %s as they were", (_, selector) => {
    const words = wordsIn(everything(), selector);
    expect(words.length).toBeGreaterThan(0);
    expect(valuesOf(words)).toEqual(["auto"]);
  });

  it("never says whether a line wraps, so nowrap round a title still holds", () => {
    expect(RULES.length).toBeGreaterThan(0);
    expect(themeCss(DEFAULT_THEME)).not.toMatch(/text-wrap(?!-style)/);
  });
});
