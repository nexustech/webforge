import {
  expandSharedCopies,
  type NodeDoc,
  SHARED_COPY_TYPE,
  type SharedSectionId,
} from "@webforge/model";
import { GROUNDS } from "@webforge/model/testing";
import { describe, expect, it } from "vitest";
import { boxPxRules } from "../box-classes.js";
import { fieldsHiddenBy } from "../component-def.js";
import { pageOf, renderComponent } from "../component-test-kit.test-helper.js";
import { hiddenFieldsOf } from "../hidden-fields.js";
import { EDITOR_RENDER_CONTEXT } from "../render-context.js";
import { behavioursUsedBy, renderNodesToHtml } from "../render-static.js";
import type { RenderContext, ResolvedImage } from "../schema.js";
import { heroImageFit } from "./hero.js";
import { siteLibrary } from "./index.js";

// How a Hero's image fits (#1587, #1588): beside the text, its own shape or filling its half;
// behind it, edge to edge or inset.

const photo: ResolvedImage = {
  sources: [],
  src: "photo.jpg",
  fallback: { type: "image/jpeg", srcset: "photo.jpg 1500w" },
  width: 1500,
  height: 1000,
  alt: "",
  objectPosition: "20% 30%",
};
const drawing = (image: ResolvedImage | null): RenderContext => ({
  ...EDITOR_RENDER_CONTEXT,
  image: () => image,
});
const image = { mediaId: "photo" };

const html = (props: Record<string, unknown>, shown: ResolvedImage | null = photo) =>
  renderComponent("Hero", { image, ...props }, drawing(shown));
const drawn = (props: Record<string, unknown>, shown?: ResolvedImage | null) =>
  pageOf(html(props, shown));
const sizesOf = (props: Record<string, unknown>, shown?: ResolvedImage) =>
  drawn(props, shown).querySelector("img")?.getAttribute("sizes");

const hero = siteLibrary.components.Hero;
if (hero === undefined) throw new Error("No Hero");

describe("heroImageFit", () => {
  it("is the layout's own first choice, whatever is kept from another layout", () => {
    expect(heroImageFit({ variant: "split", image })).toBe("own");
    expect(heroImageFit({ variant: "split", image, imageFit: "half" })).toBe("half");
    expect(heroImageFit({ variant: "split", image, imageFit: "inset" })).toBe("own");
    expect(heroImageFit({ variant: "background", image, imageFit: "own" })).toBe("edge");
    expect(heroImageFit({ variant: "background", image, imageFit: "inset" })).toBe("inset");
  });

  it("is none in a layout that decides, or without an image", () => {
    expect(heroImageFit({ variant: "centred", image, imageFit: "half" })).toBeUndefined();
    expect(heroImageFit({ variant: "minimal", image, imageFit: "half" })).toBeUndefined();
    expect(heroImageFit({ variant: "split", imageFit: "half" })).toBeUndefined();
  });
});

describe("Image fit in the Edit panel", () => {
  const shown = (values: Record<string, unknown>) =>
    !fieldsHiddenBy(hero, { ...hero.defaults, ...values }).has("imageFit");

  it("shows in the two layouts with a choice, once there is an image", () => {
    expect(shown({ variant: "split", image })).toBe(true);
    expect(shown({ variant: "background", image })).toBe(true);
    expect(shown({ variant: "split" })).toBe(false);
    expect(shown({ variant: "centred", image })).toBe(false);
    expect(shown({ variant: "minimal", image })).toBe(false);
  });

  it("offers each layout its own two", () => {
    const field = hero.fields.imageFit;
    const offered = (variant: string) =>
      field?.kind === "select" ? field.offered?.({ variant }) : undefined;
    expect(offered("split")).toEqual(["own", "half"]);
    expect(offered("background")).toEqual(["edge", "inset"]);
  });
});

describe("a Hero saved before Image fit", () => {
  it("draws as it did, in every layout, and with a choice of another layout kept", () => {
    for (const variant of ["split", "centred", "background", "minimal"]) {
      const before = html({ variant, imageFit: undefined });
      expect(html({ variant }), variant).toBe(before);
      const other = variant === "split" ? "inset" : "half";
      expect(html({ variant, imageFit: other }), variant).toBe(before);
    }
  });
});

describe("an image that fills its half (#1587)", () => {
  const half = { variant: "split", imageFit: "half" };

  it("asks for a file as wide as it shows, cropped to the half's height", () => {
    // 3:2, so 150% of the window's height wide at Whole screen, and 9/8 of a phone's width at 4:3.
    expect(sizesOf({ ...half, height: "screen" })).toBe(
      "(min-width: 768px) max(50vw, 150vh), 113vw",
    );
    expect(sizesOf({ ...half, height: "tall" })).toBe("(min-width: 768px) max(50vw, 105vh), 113vw");
    expect(sizesOf(half)).toBe("(min-width: 768px) max(50vw, 960px), 113vw");
    // A portrait photo is cut from top to bottom on a phone, never wider than the window.
    expect(sizesOf(half, { ...photo, width: 1000, height: 1500 })).toBe(
      "(min-width: 768px) max(50vw, 427px), 100vw",
    );
  });

  it("keeps the focal point, and a crop's shape doesn't outrank the half's", () => {
    const style = drawn(half, { ...photo, objectViewBox: "inset(0% 37.5% 0% 0%)" })
      .querySelector("img")
      ?.getAttribute("style");
    expect(style).toContain("object-position:20% 30%");
    expect(style).not.toMatch(/aspect-ratio|object-fit/);
  });

  it("puts the section's padding round the text, and the image first in the page", () => {
    const section = drawn({ ...half, padding: { top: 24 } }).querySelector("section");
    expect(section?.className).not.toMatch(/\bp[tby]-/);
    expect(section?.firstElementChild?.tagName).toBe("PICTURE");
    expect(section?.lastElementChild?.className).toContain("pt-[24px]");
  });

  it("keeps the text off the image where the left Space inside is wider (#1587)", () => {
    const text = (padding: unknown) =>
      drawn({ ...half, padding }).querySelector("h1")?.parentElement?.parentElement?.className;
    expect(text(undefined)).toContain("md:w-1/2 md:pr-[40px]");
    expect(text({ right: 200 })).toContain("md:w-1/2 md:pr-[40px]");
    // Half of what the left has over the right's 16 px, besides the gap of 40.
    expect(text({ left: 200 })).toContain("md:w-1/2 md:pr-[132px]");
    expect(text({ left: "xl", right: "none" })).toContain("md:pr-[104px]");
    expect(text({ $responsive: { desktop: { left: 300 }, tablet: { left: "s" } } })).toContain(
      "md:pr-[48px] lg:pr-[182px]",
    );
  });

  it("says every class its gap is drawn with, each one the canvas can lay over its CSS at once", () => {
    const { Hero } = siteLibrary.components;
    const follows = (padding: unknown, values: Record<string, unknown> = half) =>
      Hero?.followsPadding?.({ ...Hero.defaults, image: { mediaId: "photo" }, ...values, padding });
    // Even, wider on the left as a handle takes it there, a value per device, and back again.
    for (const padding of [
      undefined,
      {},
      { left: "xl", right: "xl" },
      { left: "xl", right: "none" },
      { left: 17 },
      { left: 200 },
      { right: 200 },
      { $responsive: { desktop: { left: 300 }, tablet: { left: "s" } } },
      { $responsive: { desktop: {}, tablet: { left: 200 } } },
    ]) {
      const text = drawn({ ...half, padding }).querySelector("h1")?.parentElement?.parentElement;
      const gap = [...(text?.classList ?? [])].filter((each) => /(^|:)p[rx]-/.test(each));
      expect(gap.length, JSON.stringify(padding)).toBeGreaterThan(0);
      expect(follows(padding)).toEqual(gap);
      for (const each of gap) {
        expect(boxPxRules([each]), each).toContain("padding-right: ");
      }
    }
    expect(follows({ left: 200 }, { variant: "split", imageFit: "own" })).toEqual([]);
    expect(follows({ left: 200 }, { ...half, image: null })).toEqual([]);
  });

  it("gives the text the whole width once its image has gone from Media", () => {
    expect(html(half, null)).not.toContain("md:w-1/2");
    expect(html(half)).toContain("md:w-1/2");
  });
});

describe("an inset image (#1588)", () => {
  const inset = { variant: "background", imageFit: "inset" };

  it("draws the image, its gradient, its overlay and the text in one card on the page's colour", () => {
    const section = drawn({ ...inset, lookGradientDirection: "toBottom" }).querySelector("section");
    const card = section?.firstElementChild;
    expect(section?.children).toHaveLength(1);
    expect(section?.classList.contains("bg-base-100")).toBe(true);
    expect(card?.classList.contains("rounded-box")).toBe(true);
    expect(card?.classList.contains("overflow-hidden")).toBe(true);
    expect([...(card?.children ?? [])].map((each) => each.tagName)).toEqual([
      "PICTURE",
      "DIV",
      "DIV",
      "DIV",
    ]);
    expect(card?.querySelector("h1")).not.toBeNull();
  });

  it("asks for the window less its margins", () => {
    expect(sizesOf(inset)).toBe("(min-width: 1024px) calc(100vw - 48px), calc(100vw - 32px)");
    expect(sizesOf({ variant: "background" })).toBe("100vw");
  });

  it("keeps the text at the bottom of the card when asked", () => {
    const card = drawn({ ...inset, textPlace: "bottom" }).querySelector("section > div");
    expect(card?.classList.contains("items-end")).toBe(true);
  });
});

describe("the small lines round a Hero's text (#1585, #1586)", () => {
  const LAYOUTS = ["split", "centred", "background", "minimal"];
  const lines = { eyebrow: "Family bakery since 1982", buttonNote: "We reply within a day" };

  it("draws the line above the title and the note under the buttons, in every layout", () => {
    for (const variant of LAYOUTS) {
      for (const imageFit of ["own", "half", "inset"]) {
        const page = drawn({ variant, imageFit, ...lines, buttonLink: "https://example.com" });
        const copy = page.querySelector("h1")?.parentElement;
        const texts = [...(copy?.children ?? [])].map((each) => each.textContent);
        expect(texts[0], variant).toBe(lines.eyebrow);
        expect(texts.at(-1), variant).toBe(lines.buttonNote);
        // Never a heading, so the page's outline is as it was.
        expect(copy?.firstElementChild?.tagName).toBe("P");
      }
    }
  });

  it("is in the overlay's text colour over an image, never the main colour or faded", () => {
    for (const imageFit of ["edge", "inset"]) {
      const copy = drawn({ variant: "background", imageFit, ...lines }).querySelector(
        "h1",
      )?.parentElement;
      expect(copy?.firstElementChild?.className).not.toContain("text-primary");
      expect(copy?.lastElementChild?.className).not.toContain("opacity");
    }
    expect(html({ variant: "split", ...lines })).toContain("text-primary");
  });

  it("shows the note with no button drawn, under the text", () => {
    const note = (buttonLabel: string, buttonLink = "https://example.com") =>
      drawn({
        variant: "minimal",
        buttonLabel,
        buttonLink,
        buttonNote: lines.buttonNote,
      }).querySelector("h1")?.parentElement?.lastElementChild;
    expect(note("")?.textContent).toBe(lines.buttonNote);
    // The text has its own space below it; a button hasn't.
    expect(note("")?.classList.contains("mt-4")).toBe(false);
    expect(note("Book")?.classList.contains("mt-4")).toBe(true);
    // One with no link isn't in the export either.
    expect(note("Book", "")?.classList.contains("mt-4")).toBe(false);
  });
});

describe("a Hero's email sign-up (#1637)", () => {
  const signUp = { under: "signup", action: "https://example.com/join", emailName: "EMAIL" };
  const buttons = {
    buttonLabel: "Book a table",
    buttonLink: "https://example.com",
    secondButtonLabel: "See the menu",
    secondButtonLink: "https://example.com",
    buttonNote: "We reply within a day",
  };

  it("draws the Newsletter's form in place of the buttons and their note, in every layout", () => {
    for (const variant of ["split", "centred", "background", "minimal"]) {
      const page = drawn({ variant, ...buttons, ...signUp, consent: "One email a month" });
      const form = page.querySelector("form");
      expect(form?.getAttribute("action"), variant).toBe("https://example.com/join");
      expect(form?.querySelector('input[type="email"]')?.getAttribute("name")).toBe("EMAIL");
      expect(form?.querySelector('input[name="_gotcha"]')).not.toBeNull();
      expect(form?.querySelector("button")?.textContent).toBe("Sign up");
      const words = page.querySelector("section")?.textContent;
      expect(words).toContain("One email a month");
      expect(page.querySelector("a")).toBeNull();
      expect(words).not.toContain("We reply within a day");
    }
  });

  it("has its box beside its button, no wider than it needs, in a centred Hero's middle", () => {
    const form = (values: Record<string, unknown>) =>
      drawn({ variant: "minimal", textWidth: "wide", ...signUp, ...values }).querySelector("form");
    for (const alignment of ["left", "centre"]) {
      const classes = form({ alignment })?.classList;
      expect(classes?.contains("sm:flex-row"), alignment).toBe(true);
      expect(classes?.contains("max-w-xl"), alignment).toBe(true);
      expect(classes?.contains("mx-auto"), alignment).toBe(alignment === "centre");
      // Its label is at the start of its box, whatever the alignment of the text.
      expect(classes?.contains("[&>.site-form-field]:text-left"), alignment).toBe(true);
    }
  });

  it("has a line of its own for its consent, its status and what the canvas says to do", () => {
    const context = { ...drawing(photo), formHint: () => "Add an address" };
    const lines = (values: Record<string, unknown>) => {
      const props = { variant: "minimal", ...signUp, consent: "Monthly", ...values };
      const page = pageOf(renderComponent("Hero", props, context));
      // One rule on the form gives each of its own paragraphs a whole line.
      expect(page.querySelector("form")?.classList.contains("sm:[&>p]:basis-full")).toBe(true);
      return [...page.querySelectorAll("form > p")].map((line) => line.textContent);
    };
    expect(lines({})).toEqual(["Monthly", ""]);
    expect(lines({ action: "" })).toEqual(["Add an address", "Monthly"]);
  });

  it("centres a button on a line of its own only where the Hero's text is centred", () => {
    const centred = (alignment: string) =>
      pageOf(renderComponent("Hero", { variant: "minimal", ...signUp, alignment }))
        .querySelector("form")
        ?.classList.contains("justify-center");
    expect(centred("center")).toBe(true);
    expect(centred("left")).toBe(false);
  });

  it("draws the buttons as before while they are chosen, whatever the sign-up keeps", () => {
    const kept = { ...signUp, under: "buttons", consent: "One email a month" };
    expect(html({ ...buttons, ...kept })).toBe(html(buttons));
  });

  it("shows its own fields only, and says so as data, so Site Check knows it too", () => {
    const hidden = (values: Record<string, unknown>) =>
      hiddenFieldsOf(hero, { ...hero.defaults, ...values });
    const under = {
      buttons: ["buttonLabel", "buttonLink", "secondButtonLabel", "secondButtonLink", "buttonNote"],
      signup: ["signUpLabel", "askName", "action", "emailName", "consent"],
    };
    for (const name of under.buttons) {
      expect(hidden({ under: "signup" }).has(name), name).toBe(true);
      expect(hidden({}).has(name), name).toBe(false);
    }
    for (const name of under.signup) {
      expect(hidden({ under: "signup" }).has(name), name).toBe(false);
      expect(hidden({}).has(name), name).toBe(true);
    }
  });

  it("ships the forms' script only with a sign-up", () => {
    const behaviours = (values: Record<string, unknown>) =>
      behavioursUsedBy([{ type: "Hero", props: { id: "hero", ...values } }], siteLibrary);
    expect(behaviours({ under: "signup" })).toContain("form");
    expect(behaviours({})).not.toContain("form");
  });

  it("sets what is typed on an inset image in the page's text colour, over Neutral", () => {
    const typed = (values: Record<string, unknown>) =>
      drawn({ variant: "background", imageFit: "inset", ...signUp, ...values }).querySelector(
        'input[type="email"]',
      )?.className;
    expect(typed({ overlayColor: "neutral" })).toContain("text-base-content");
    expect(typed({ overlayColor: "base" })).not.toContain("text-base-content");
  });

  it("marks its email box as needed in the label's colour over an image, whatever the overlay", () => {
    const mark = (values: Record<string, unknown>) =>
      drawn({ ...signUp, ...values }).querySelector(
        "label [aria-hidden=true], form [aria-hidden=true]",
      )?.className;
    for (const imageFit of ["edge", "inset"]) {
      for (const overlayColor of ["base", "neutral"]) {
        const over = { variant: "background", imageFit, overlayColor };
        expect(mark(over), `${imageFit} ${overlayColor}`).toBe("print:text-error");
      }
    }
    expect(mark({ variant: "minimal" })).toBe("text-error");
  });
});

describe("a Text colour chosen on a Hero over its overlay (#3076)", () => {
  const LINK = { kind: "url", href: "https://example.com/" };
  const over = {
    variant: "background",
    overlayColor: "neutral",
    title: "Fresh bread",
    text: "Daily",
    buttonNote: "No booking needed",
    buttonLink: LINK,
    secondButtonLabel: "More",
    secondButtonLink: LINK,
  };
  const classesOf = (
    props: Record<string, unknown>,
    selector: string,
    shown: ResolvedImage | null = photo,
  ) => {
    const found = drawn({ ...over, ...props }, shown).querySelector(selector);
    if (found === null) throw new Error(`Nothing is ${selector}`);
    return found.className.split(" ");
  };
  const words = (props: Record<string, unknown>) =>
    classesOf(props, ".hero-content").filter((name) => /text-.*-content/.test(name));

  it("is its words', on each device it's chosen for, and the overlay's stays where none is", () => {
    expect(words({})).toEqual(["text-neutral-content"]);
    expect(words({ overlayColor: "base" })).toEqual(["text-base-content"]);
    for (const imageFit of ["edge", "inset"]) {
      expect(words({ imageFit, lookColor: "accent" })).toEqual([]);
      expect(classesOf({ imageFit, lookColor: "accent" }, "section")).toContain("text-accent!");
    }
    const onPhone = { $responsive: { mobile: "accent", desktop: "default" } };
    expect(words({ lookColor: onPhone })).toEqual(["md:text-neutral-content"]);
  });

  it("gives way to the title's and the subtitle's own", () => {
    const own = { lookColor: "accent", lookTitleColor: "secondary", lookSubtitleColor: "primary" };
    expect(classesOf(own, "h1")).toContain("text-secondary!");
    expect(classesOf(own, "p.py-6")).toContain("text-primary!");
    expect(classesOf({ lookColor: "accent" }, "h1").join(" ")).not.toMatch(/text-\w+(-content)?!/);
  });

  it("leaves the buttons in the overlay's, at rest and hovered", () => {
    for (const [overlayColor, text, fill] of [
      ["neutral", "neutral-content", "neutral"],
      ["base", "base-content", "base-100"],
    ]) {
      for (const lookColor of [undefined, "accent"]) {
        const second = classesOf({ overlayColor, lookColor }, ".btn-outline");
        expect(second).toContain(`[--wf-ink:var(--color-${text})]`);
        expect(second).toContain(`[--wf-paper:var(--color-${fill})]`);
        // At rest one takes the colour of the text round it, which isn't its own any more.
        const rest = second.filter((name) => name.includes("--wf-rest"));
        expect(rest).toEqual(lookColor === undefined ? [] : ["[--wf-rest:var(--wf-ink)]"]);
      }
    }
  });

  it("leaves them as they were without one, on every overlay and Background, with no picture", () => {
    const grounds = [
      ...Object.values(GROUNDS),
      { lookBackground: "neutral" },
      { lookBackground: "primary-200" },
      { lookBackground: "primary-200", lookHoverColor: "neutral" },
      { lookHoverColor: "accent" },
    ];
    let workedOut = 0;
    const isRest = (name: string) => name.includes("--wf-rest");
    for (const overlayColor of ["neutral", "base"]) {
      for (const overlay of ["0", "20", "40", "60", "80"]) {
        for (const ground of grounds) {
          for (const selector of [".btn-primary", ".btn-outline"]) {
            const props = { overlayColor, overlay, ...ground, image: undefined };
            const where = `${selector} ${JSON.stringify(props)}`;
            const without = classesOf(props, selector, null);
            const chosen = classesOf({ ...props, lookColor: "accent" }, selector, null);
            expect(
              chosen.filter((name) => !isRest(name)),
              where,
            ).toEqual(without);
            const ink = without.find((name) => name.startsWith("[--wf-ink:"));
            if (ink === undefined) continue;
            if (ink.includes("--wf-on-")) workedOut += 1;
            // Its section hovered, where that has another, it's in that, as its text would be.
            const pointed = without.find((name) => name.startsWith("hover:[--wf-ink:"));
            const hovered = pointed?.replace("hover:[--wf-ink:", "wf-round-hovered:[--wf-rest:");
            expect(chosen.filter(isRest), where).toEqual([
              "[--wf-rest:var(--wf-ink)]",
              ...(hovered === undefined ? [] : [hovered]),
            ]);
          }
        }
      }
    }
    expect(workedOut).toBeGreaterThan(50);
  });

  it("holds at rest and hovered on one whose Background changes then, shared or not", () => {
    const props = {
      ...hero.defaults,
      ...over,
      id: "hero",
      lookBackground: "primary-100",
      lookHoverColor: "primary",
      lookColor: "accent",
    };
    const id = "shared-hero" as SharedSectionId;
    const node: NodeDoc = { type: "Hero", props };
    const copy: NodeDoc = { type: SHARED_COPY_TYPE, props: { id: "copy", sharedSectionId: id } };
    const shared = expandSharedCopies([copy], { [id]: { id, name: "Top", section: node } });
    for (const nodes of [[node], shared]) {
      const page = pageOf(renderNodesToHtml(nodes, siteLibrary, drawing(null)));
      const section = page.querySelector("section")?.className.split(" ") ?? [];
      const copyClasses = page.querySelector(".hero-content")?.className ?? "";
      // One text colour, the chosen one, with none for when it's hovered.
      expect(section.filter((name) => /text-(?:\(|\w+(?:-content)?!)/.test(name))).toEqual([
        "text-accent!",
      ]);
      expect(copyClasses).not.toMatch(/text-\S*-content(?:\s|$)|--wf-on/);
    }
  });
});
