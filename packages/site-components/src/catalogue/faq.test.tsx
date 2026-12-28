import { t } from "@webforge/i18n/components";
import type { NodeDoc } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { fieldsHiddenBy } from "../component-def.js";
import {
  definitionOf,
  drawnPage,
  pageOf,
  renderComponent,
} from "../component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "../render-context.js";
import type { RenderContext } from "../schema.js";

const LINK = { kind: "url", href: "https://example.com/" };

const question = (id: string, props: Readonly<Record<string, unknown>> = {}): NodeDoc => ({
  type: "FaqItem",
  props: { id, question: `Question ${id}`, answer: `<p>Answer ${id}</p>`, ...props },
});
const item = (id: string, props: Readonly<Record<string, unknown>> = {}): NodeDoc => ({
  type: "AccordionItem",
  props: { id, title: `Item ${id}`, text: `<p>Text ${id}</p>`, ...props },
});
const THREE = [question("a"), question("b"), question("c")];

/** What the export gives: a link goes where it says. */
const context: RenderContext = {
  ...EDITOR_RENDER_CONTEXT,
  link: () => LINK.href,
  href: () => LINK.href,
};

/** The FAQ with `props` over its defaults and three questions, as the export draws it. */
const faq = (props: Readonly<Record<string, unknown>> = {}) =>
  pageOf(renderComponent("Faq", { items: THREE, ...props }, context));
type Drawn = ReturnType<typeof faq>;

/** Whether each item that opens starts open, in order. */
const openIn = (doc: Drawn) =>
  [...doc.querySelectorAll("details")].map((details) => details.hasAttribute("open"));
const classOf = (doc: Drawn, selector: string) => doc.querySelector(selector)?.className ?? "none";

/** The two lists of what opens, each drawn with `props` and `items` of its own kind. */
const LISTS = [
  ["Faq", question],
  ["Accordion", item],
] as const;

describe.each(LISTS)("what opens in %s (#1542)", (type, child) => {
  const draw = (props: Readonly<Record<string, unknown>>, items = [child("a"), child("b")]) =>
    pageOf(renderComponent(type, { items, ...props }));

  it("starts with none open, or its first", () => {
    expect(openIn(draw({}))).toEqual([false, false]);
    expect(openIn(draw({ openFirst: "none" }))).toEqual([false, false]);
    expect(openIn(draw({ openFirst: "first" }))).toEqual([true, false]);
  });

  it("opens the first a visitor sees, past one that isn't published", () => {
    const items = [child("a", { hidden: true }), child("b"), child("c")];
    expect(openIn(draw({ openFirst: "first" }, items))).toEqual([true, false]);
  });

  it("shows an arrow, or a plus and a minus screen readers don't hear", () => {
    const arrow = draw({});
    expect(classOf(arrow, "details")).toContain("collapse-arrow");
    expect(arrow.querySelector("details svg")).toBeNull();

    const plus = draw({ icon: "plus" });
    expect(classOf(plus, "details")).not.toContain("collapse-arrow");
    const [closed, opened] = plus.querySelectorAll("details:first-of-type summary svg");
    expect(closed?.parentElement?.className).toBe("group-open/disclosure:hidden");
    expect(opened?.parentElement?.className).toBe("hidden group-open/disclosure:block");
    for (const icon of [closed, opened]) expect(icon?.getAttribute("aria-hidden")).toBe("true");
    expect(plus.querySelector("summary")?.textContent).toMatch(/^(Question|Item) a$/);
  });

  it("puts either icon before the title, and the text in line with the title", () => {
    for (const icon of ["arrow", "plus"]) {
      const after = draw({ icon });
      const before = draw({ icon, iconSide: "before" });
      expect(classOf(after, "summary"), icon).not.toContain("ps-12");
      expect(classOf(before, "summary"), icon).toContain("ps-12");
      expect(classOf(before, "summary + div"), icon).toContain("ps-12");
    }
    expect(classOf(draw({ iconSide: "before" }), "summary")).toContain("after:start-");
    expect(classOf(draw({ icon: "plus", iconSide: "before" }), "summary > span")).toContain(
      "start-4",
    );
  });
});

it("opens an item drawn alone, outside its list, closed (#1542)", () => {
  for (const node of [question("a", { openFirst: "first" }), item("a")]) {
    const doc = drawnPage([node]);
    expect(openIn(doc)).toEqual([false]);
  }
});

it("keeps one open at a time in an Accordion whose first item starts open (#1542)", () => {
  const props = { id: "acc", oneOpen: true, openFirst: "first", items: [item("a"), item("b")] };
  const doc = pageOf(renderComponent("Accordion", props));
  expect(openIn(doc)).toEqual([true, false]);
  const names = [...doc.querySelectorAll("details")].map((details) => details.getAttribute("name"));
  expect(names).toEqual(["accordion-acc", "accordion-acc"]);
});

describe("the FAQ's question style (#1606)", () => {
  it("divides its questions with lines its list draws, with no box round each", () => {
    for (const variant of ["accordion", "columns", "open"]) {
      const doc = faq({ variant, questionStyle: "lines" });
      const items = [...doc.querySelectorAll(".site-faq-item")];
      expect(items, variant).toHaveLength(3);
      const list = items[0]?.parentElement?.className ?? "";
      expect(list, variant).toContain("*:border-b *:border-current/20 *:first:border-t");
      // Two columns have two questions at the top.
      expect(list.includes("md:*:nth-2:border-t"), variant).toBe(variant === "columns");
      for (const each of items) {
        expect(each.className, variant).not.toMatch(/\bbg-|\bborder\b/);
        // A question to open takes the focus, and its ring is on the section's own Background.
        expect(each.classList.contains("outline-current"), variant).toBe(variant !== "open");
      }
    }
  });

  it("lines the question up with the title, whichever side its icon is on", () => {
    const lines = { questionStyle: "lines" };
    expect(classOf(faq(lines), "summary")).toContain("ps-0");
    expect(classOf(faq({ ...lines, iconSide: "before" }), "summary")).toContain("ps-8");
    expect(classOf(faq({ ...lines, icon: "plus" }), "summary > span")).toContain("end-0");
  });
});

describe("the FAQ's text and button (#1608, #1609)", () => {
  it("draws its text under the title only while the switch is on", () => {
    const text = "<p>Not answered here? <a href='https://example.com/'>Write to us</a>.</p>";
    for (const variant of ["accordion", "columns", "open"]) {
      expect(renderComponent("Faq", { variant, text }), variant).toBe(
        renderComponent("Faq", { variant }),
      );
      const header = faq({ variant, text, showText: true }).querySelector("h2")?.parentElement;
      expect(header?.textContent, variant).toContain("Write to us");
      expect(header?.querySelector("a"), variant).not.toBeNull();
    }
  });

  it("draws the line and the button after the questions, each only once it has text", () => {
    const button = { buttonLabel: "Call us", buttonLink: LINK };
    const both = faq({ buttonLine: "Still have a question?", ...button });
    const section = both.querySelector(".site-faq > div");
    expect(section?.lastElementChild?.textContent).toBe("Still have a question?Call us");
    expect(both.querySelector("a.btn")?.getAttribute("href")).toBe(LINK.href);

    const last = (props: Readonly<Record<string, unknown>>) =>
      faq(props).querySelector(".site-faq > div")?.lastElementChild;
    expect(last(button)?.textContent).toBe("Call us");
    expect(last({ buttonLine: "Ring the bell." })?.textContent).toBe("Ring the bell.");
    // Nothing set, only a space, or a button with no link, which the site leaves out: the questions
    // come last.
    for (const props of [{}, { buttonLine: " " }, { buttonLabel: "Call us" }]) {
      expect(last(props)?.querySelectorAll("details")).toHaveLength(3);
    }
  });
});

describe("the FAQ's title beside its questions (#1607)", () => {
  const beside = { titlePlace: "beside", contentWidth: "wide" };
  const isBeside = (props: Readonly<Record<string, unknown>>) =>
    classOf(faq(props), ".site-faq > div").includes("lg:grid-cols-3");

  it("puts it beside them in a wide section, and above them in any other or in two columns", () => {
    expect(isBeside(beside)).toBe(true);
    expect(isBeside({ ...beside, contentWidth: "full" })).toBe(true);
    expect(isBeside({ ...beside, variant: "open" })).toBe(true);
    expect(isBeside({ contentWidth: "wide" })).toBe(false);
    for (const contentWidth of ["narrow", "medium"]) {
      expect(isBeside({ ...beside, contentWidth }), contentWidth).toBe(false);
    }
    expect(isBeside({ ...beside, variant: "columns" })).toBe(false);
  });

  it("keeps the page's order: the title and its text, the questions, then the button", () => {
    const doc = faq({ ...beside, showText: true, buttonLabel: "Call us", buttonLink: LINK });
    const parts = [...(doc.querySelector(".site-faq > div")?.children ?? [])];
    expect(parts.map((part) => part.querySelector("h2, details, a.btn")?.tagName)).toEqual([
      "H2",
      "DETAILS",
      "A",
    ]);
  });

  it("says why it can't be chosen in a narrower section", () => {
    const { fields, defaults } = definitionOf("Faq");
    const reason = (contentWidth: string) =>
      fields.titlePlace?.unavailable?.({ ...defaults, contentWidth });
    expect(reason("narrow")).toBe(t("field.titlePlace.unavailable"));
    expect(reason("medium")).toBe(t("field.titlePlace.unavailable"));
    expect(reason("wide")).toBeUndefined();
    expect(reason("full")).toBeUndefined();
  });
});

describe("the FAQ's numbered questions (#1610)", () => {
  it("has a number for the page to count before each question, which nobody hears", () => {
    expect(faq().querySelector(".site-faq-number")).toBeNull();
    for (const variant of ["accordion", "columns", "open"]) {
      for (const questionStyle of ["boxes", "lines"]) {
        const doc = faq({ variant, questionStyle, numbered: true });
        const numbers = [...doc.querySelectorAll(".site-faq-item .site-faq-number")];
        expect(numbers, variant).toHaveLength(3);
        for (const number of numbers) {
          expect(number.getAttribute("aria-hidden")).toBe("true");
          expect(number.textContent).toBe("");
          expect(number.className).toContain("[counter-increment:question]");
          expect(number.nextElementSibling?.textContent).toMatch(/^Question [abc]$/);
        }
        const list = doc.querySelector(".site-faq-item")?.parentElement;
        expect(list?.className).toContain("[counter-reset:question]");
      }
    }
  });

  it("fades them, but not on a Background, where only the text's own colour reads", () => {
    const number = (props: Readonly<Record<string, unknown>>) =>
      classOf(faq({ numbered: true, questionStyle: "lines", ...props }), ".site-faq-number");
    expect(number({})).toContain("opacity-80");
    expect(number({ lookBackground: "primary" })).not.toContain("opacity-80");
  });
});

it("offers each of the FAQ's settings only in the layouts it does something in", () => {
  const def = definitionOf("Faq");
  const OPENING = ["openFirst", "icon", "iconSide"];
  const hidden = (variant: string) => {
    const names = fieldsHiddenBy(def, { ...def.defaults, variant });
    return [...OPENING, "titlePlace", "questionStyle", "numbered"].filter((name) =>
      names.has(name),
    );
  };
  expect(hidden("accordion")).toEqual([]);
  expect(hidden("columns")).toEqual(["titlePlace"]);
  expect(hidden("open")).toEqual(OPENING);
});
