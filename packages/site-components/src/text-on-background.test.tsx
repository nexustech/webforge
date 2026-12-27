import type { Breakpoint, NodeDoc } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { headerTextKey, textAround, textsOf } from "./box-text.js";
import { siteLibrary } from "./catalogue/index.js";
import { pageOf } from "./component-test-kit.test-helper.js";
import { defineSection } from "./frame.js";
import { joinedHeaderOf } from "./joined-header.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml } from "./render-static.js";
import {
  givenText,
  inheritedTextColour,
  itemClassGroups,
  onEveryDevice,
  type TextAround,
  type TextsAround,
  textInside,
  textOnBackgroundClasses,
} from "./text-on-background.js";

// The text's colour on a Background someone chose (#2974). That it can be read, in every theme, is
// e2e/export/box-text.spec.ts's.

const FRAME = { text: "base-content", on: "base-100", by: "frame" } as const;
const around = (colour: TextAround["colour"], chosen = false) =>
  onEveryDevice({ colour, chosen, under: "base-content", rest: FRAME, hovered: FRAME });
const PAGE = around("page");
const SET = around("set");
const BACKGROUND = around("background");

/** A value of `desktop`'s, with others on smaller devices. */
const perDevice = (values: Partial<Record<Breakpoint, string>> & { desktop: string }) => ({
  $responsive: values,
});

const GRADIENT = { lookGradientDirection: "toRight" };

describe("textOnBackgroundClasses", () => {
  const LINKS = " wf-links-as-text";
  it.each([
    // The pair the theme has for it.
    ["primary", `text-primary-content!${LINKS}`],
    ["secondary", `text-secondary-content!${LINKS}`],
    ["accent", `text-accent-content!${LINKS}`],
    ["neutral", `text-neutral-content!${LINKS}`],
    ["error", `text-error-content!${LINKS}`],
    // A surface of the page's: its text, and its links as they are.
    ["base-100", "text-base-content!"],
    ["base-300", "text-base-content!"],
    // From 70%, as measured; under it, what's behind decides.
    ["primary/70", `text-primary-content!${LINKS}`],
    ["primary/60", ""],
    ["base-200/50", ""],
    // No pair: a shade, the page's text colour, one of the person's own, another colour.
    ["primary-300", `text-(--wf-on-primary-300)!${LINKS}`],
    ["base-content", `text-(--wf-on-base-content)!${LINKS}`],
    ["own-sky", `text-(--wf-on-own-sky)!${LINKS}`],
    ["[#1f6feb]", `text-(--wf-on-1f6feb)!${LINKS}`],
    // See-through: what shows through could be anything, so its text stays.
    ["[#1f6feb]/90", ""],
    ["primary-300/70", ""],
    ["primary-300/60", ""],
    ["default", ""],
    ["no such colour", ""],
  ])("on %s gives '%s'", (lookBackground, classes) => {
    expect(textOnBackgroundClasses({ lookBackground }, SET)).toBe(classes);
  });

  it("gives none with a Text colour, chosen on the item or round it, but its links follow", () => {
    const lookBackground = "primary";
    expect(textOnBackgroundClasses({ lookBackground, lookColor: "accent" })).toBe(
      "wf-links-as-text",
    );
    // A Heading's own Colour.
    expect(textOnBackgroundClasses({ lookBackground, color: "accent" })).toBe("wf-links-as-text");
    expect(textOnBackgroundClasses({ lookBackground }, around("page", true))).toBe(
      "wf-links-as-text",
    );
    expect(textOnBackgroundClasses({ lookBackground, lookColor: "default" })).toContain(
      "text-primary-content!",
    );
  });

  it("follows each device's own Background and Text colour", () => {
    expect(
      textOnBackgroundClasses({
        lookBackground: perDevice({ mobile: "default", desktop: "primary" }),
      }),
    ).toBe("md:text-primary-content! md:wf-links-as-text");
    expect(
      textOnBackgroundClasses({
        lookBackground: "neutral",
        lookColor: perDevice({ mobile: "accent", desktop: "default" }),
      }),
    ).toBe("md:text-neutral-content! wf-links-as-text");
  });

  it("follows one with no pair whatever the text round it is, unless that was chosen", () => {
    for (const text of [PAGE, SET, BACKGROUND]) {
      expect(textOnBackgroundClasses({ lookBackground: "primary-100" }, text)).toBe(
        `text-(--wf-on-primary-100)!${LINKS}`,
      );
    }
    expect(textOnBackgroundClasses({ lookBackground: "primary-100" }, around("set", true))).toBe(
      "wf-links-as-text",
    );
  });

  it("leaves the text of a see-through one as it is without a colour worked out, wherever it sits", () => {
    const overlay = { text: "neutral-content", on: "neutral", by: "picture" } as const;
    const seeThrough = [
      { lookBackground: "secondary-800/70" },
      { lookBackground: "[#1f6feb]/80" },
      { ...GRADIENT, lookGradientFrom: "primary-700/70", lookBackground: "neutral" },
      { lookHoverColor: "primary-100/90" },
    ];
    const shades = [{ lookBackground: "primary-900" }, GRADIENT];
    for (const values of seeThrough) {
      // Over a picture: the overlay's text, which it has without a class.
      expect(textOnBackgroundClasses(values, givenText(overlay))).toBe("");
      for (const shade of shades) {
        // On a solid shade, whose text was worked out for it alone: back to what's round the shade.
        const [onPicture, onPage] = [givenText(overlay), PAGE].map((round) =>
          textInside(values, textInside(shade, round)),
        );
        const state = "lookHoverColor" in values ? "hovered" : "rest";
        expect(onPicture?.desktop[state].text).toBe("neutral-content");
        expect(onPage?.desktop[state].text).toBe("base-content");
        expect(textOnBackgroundClasses(values, textInside(shade, givenText(overlay)))).toBe(
          `${state === "hovered" ? "hover:" : ""}text-neutral-content!`,
        );
      }
      // On one the theme pairs: the page's, as before.
      const onBrand = textInside(values, textInside({ lookBackground: "primary" }, PAGE));
      expect(onBrand.desktop.hovered.text).toBe("base-content");
    }
  });

  it("goes by both ends of a gradient over the Background under it, unless it shows through", () => {
    const over = { ...GRADIENT, lookBackground: "primary" };
    expect(textOnBackgroundClasses(over)).toBe(`text-(--wf-on-primary--secondary)!${LINKS}`);
    // Over the Background under it, whichever end shows it.
    expect(textOnBackgroundClasses({ ...over, lookGradientFrom: "[#1f6feb]/80" })).toBe("");
    expect(textOnBackgroundClasses({ ...over, lookGradientTo: "accent/90" })).toBe("");
    expect(textOnBackgroundClasses({ ...over, lookGradientTo: "accent/20" })).toContain(
      "text-primary-content!",
    );
  });

  it("follows the colour when hovered, and goes back where that lets what's behind show", () => {
    const hovered = (values: Record<string, unknown>, text = PAGE) =>
      textOnBackgroundClasses(values, text);
    expect(hovered({ lookHoverColor: "primary" })).toBe(
      "hover:text-primary-content! hover:wf-links-as-text",
    );
    expect(hovered({ lookHoverColor: "primary", lookColor: "accent" })).toBe(
      "hover:wf-links-as-text",
    );
    expect(hovered({ lookHoverColor: "base-200" }, BACKGROUND)).toBe("hover:text-base-content!");
    expect(hovered({ lookHoverColor: "primary-100" })).toBe(
      "hover:text-(--wf-on-primary-100)! hover:wf-links-as-text",
    );
    expect(hovered({ lookBackground: "primary", lookHoverColor: "accent/20" })).toBe(
      "text-primary-content! wf-links-as-text hover:text-inherit!",
    );
    expect(hovered({ lookHoverColor: "accent/20" })).toBe("");
  });
});

describe("textInside", () => {
  const inside = (values: Record<string, unknown>, text = PAGE) => textInside(values, text).desktop;

  it("is the Background's pair, the page's on a surface, and what's round it on a faint one", () => {
    expect(inside({ lookBackground: "primary" })).toMatchObject({
      colour: "background",
      chosen: false,
    });
    expect(inside({ lookBackground: "base-200" }, BACKGROUND).colour).toBe("page");
    expect(inside({ lookBackground: "primary/20" }, SET).colour).toBe("set");
    expect(inside({ lookBackground: "[#ffffff]" }).colour).toBe("background");
    expect(inside({}, SET).colour).toBe("set");
  });

  it("allows for the colour when hovered, whichever of the two isn't the page's", () => {
    expect(inside({ lookHoverColor: "primary" }).colour).toBe("background");
    expect(inside({ lookBackground: "primary", lookHoverColor: "base-100" }).colour).toBe(
      "background",
    );
    expect(inside({ lookBackground: "base-100", lookHoverColor: "accent/20" }, SET).colour).toBe(
      "set",
    );
  });

  it("remembers a Text colour chosen on it or round it, over the colour beneath", () => {
    expect(inside({ lookBackground: "primary", lookColor: "accent" })).toMatchObject({
      colour: "background",
      chosen: true,
    });
    expect(inside({}, around("set", true))).toMatchObject({ colour: "set", chosen: true });
  });
});

describe("the colour of text with none of its own (#2974)", () => {
  it("is what its section's and its own Background, and a Text colour round it, give", () => {
    const brand = { lookBackground: "primary" };
    expect(inheritedTextColour([{}, {}])).toBe("base-content");
    expect(inheritedTextColour([brand, {}])).toBe("primary-content");
    expect(inheritedTextColour([{}, brand])).toBe("primary-content");
    expect(inheritedTextColour([brand, { lookBackground: "base-200" }])).toBe("base-content");
    expect(inheritedTextColour([{ lookBackground: "own-sky" }, {}])).toBe("on-own-sky");
    expect(inheritedTextColour([{ ...brand, lookColor: "accent" }, {}])).toBe("accent");
    // Its own is another field's, and a Reversed section inside starts from its own page.
    expect(inheritedTextColour([brand, { lookColor: "accent" }])).toBe("primary-content");
    expect(inheritedTextColour([brand, { colors: "inverse" }, {}])).toBe("base-content");
  });
});

describe("what the text is on, for what draws by it (#2979)", () => {
  const on = (values: Record<string, unknown>, text: TextsAround = PAGE) => {
    const { rest, hovered } = textInside(values, text).desktop;
    return { rest, hovered };
  };
  const PRIMARY = { text: "primary-content", on: "primary", by: "background" };

  it("is the Background and the text on it, one state apart from the other", () => {
    expect(on({ lookBackground: "primary" })).toEqual({ rest: PRIMARY, hovered: PRIMARY });
    expect(on({ lookHoverColor: "primary" })).toEqual({ rest: FRAME, hovered: PRIMARY });
    expect(on({})).toEqual({ rest: FRAME, hovered: FRAME });
  });

  it("is a see-through one too, with the text of what's round it", () => {
    expect(on({ lookBackground: "primary/50" }).rest).toEqual({
      ...FRAME,
      on: "primary/50",
      behind: { on: "base-100" },
      by: "background",
    });
    const brand = textInside({ lookBackground: "primary" }, PAGE);
    expect(on({ lookBackground: "accent", lookHoverColor: "accent/20" }, brand).hovered).toEqual({
      text: "primary-content",
      on: "accent/20",
      behind: { on: "primary" },
      by: "background",
    });
  });

  it("says all that shows through a see-through one, down to the first solid", () => {
    const tint = textInside({ lookBackground: "accent/80" }, PAGE);
    expect(on({ lookBackground: "base-200/50" }, tint).rest).toMatchObject({
      on: "base-200/50",
      behind: { on: "accent/80", behind: { on: "base-100" } },
    });
    // A gradient is over the item's own Background, else what's round it; a hover replaces both.
    const fade = { ...GRADIENT, lookGradientFrom: "primary/20" };
    expect(
      on({ ...fade, lookBackground: "accent/80", lookHoverColor: "neutral/20" }),
    ).toMatchObject({
      rest: {
        on: "primary/20",
        to: "secondary",
        behind: { on: "accent/80", behind: { on: "base-100" } },
      },
      hovered: { on: "neutral/20", behind: { on: "base-100" } },
    });
    expect(on(fade, tint).rest.behind).toEqual({ on: "accent/80", behind: { on: "base-100" } });
  });

  it("is both ends of a gradient", () => {
    expect(on({ ...GRADIENT, lookGradientFrom: "accent-200" }).rest).toEqual({
      text: "on-accent-200--secondary",
      on: "accent-200",
      to: "secondary",
      by: "background",
    });
  });

  it("has the Text colour chosen on it, or round it, in both states", () => {
    const chosen = textInside({ lookColor: "accent", color: "error" }, PAGE);
    expect(chosen.desktop.rest.text).toBe("accent");
    expect(on({ lookBackground: "primary", lookHoverColor: "neutral" }, chosen)).toEqual({
      rest: { ...PRIMARY, text: "accent" },
      hovered: { text: "accent", on: "neutral", by: "background" },
    });
  });

  it("tells a frame's own band, and a picture's overlay, from a Background", () => {
    /** What a section of `type` tells what's in it, on a computer. */
    const told = (type: string, props: Readonly<Record<string, unknown>>) => {
      let heard: TextAround | undefined;
      const Reader = () => {
        heard = textAround().desktop;
        return null;
      };
      const def = defineSection({
        label: type,
        icon: "star",
        name: "band",
        fields: {},
        defaults: { contentWidth: "wide" },
        frame: () => "bg-neutral text-neutral-content",
        render: () => <Reader />,
      });
      renderNodesToHtml(
        [{ type, props: { id: "s", ...props } }],
        { components: { [type]: def } },
        EDITOR_RENDER_CONTEXT,
      );
      return heard?.rest;
    };
    const band = { text: "neutral-content", on: "neutral" };
    expect(told("Band", {})).toEqual({ ...band, by: "frame" });
    expect(told("Band", BRAND)).toEqual(PRIMARY);
    expect(told("Band", { ...BRAND, ...NEUTRAL })).toEqual({
      ...band,
      behind: "picture",
      by: "picture",
    });
  });

  it("has the page behind a section's own Background, not its band, or a Reversed one's colours", () => {
    const faint = { lookBackground: "base-200/80" };
    const band = { text: "neutral-content", on: "neutral", by: "frame" } as const;
    const told = (values: Readonly<Record<string, unknown>>) =>
      textsOf(headerTextKey(band, values)).desktop.rest.behind;
    expect(told(faint)).toEqual({ on: "base-100" });
    expect(told({ ...faint, colors: "inverse" })).toBe("otherPalette");
    // Its gradient alone is over the band.
    expect(told({ ...GRADIENT, lookGradientTo: "primary/50" })).toEqual({ on: "neutral" });
  });
});

const node = (type: string, props: Readonly<Record<string, unknown>> = {}): NodeDoc => ({
  type,
  props: { ...siteLibrary.components[type]?.defaults, id: type, ...props },
});
const drawn = (nodes: readonly NodeDoc[]) =>
  pageOf(renderNodesToHtml(nodes, siteLibrary, EDITOR_RENDER_CONTEXT));
const section = (props: Readonly<Record<string, unknown>>, ...content: NodeDoc[]) =>
  drawn([node("Section", { ...props, content })]);
/** Whether the first element `selector` finds has the class `name`. */
const has = (page: ReturnType<typeof drawn>, selector: string, name: string) => {
  const found = page.querySelector(selector);
  if (found === null) throw new Error(`Nothing is ${selector}`);
  return found.classList.contains(name);
};

/** A background image under a Neutral overlay, which gives the section Neutral's text colour. */
const NEUTRAL = { backgroundImage: { mediaId: "shop" }, overlayColor: "neutral" };
const BRAND = { lookBackground: "primary" };

describe("text on a chosen Background, as a page draws it", () => {
  it("is on the section's and the element's root, and gives the page's to a box in either", () => {
    const inSection = section(BRAND, node("Accordion"));
    expect(has(inSection, "section", "text-primary-content!")).toBe(true);
    expect(has(inSection, "section", "wf-links-as-text")).toBe(true);
    expect(has(inSection, ".site-accordion-item", "text-base-content")).toBe(true);

    const onElement = section({}, node("Accordion", BRAND));
    expect(has(onElement, "section", "text-primary-content!")).toBe(false);
    expect(has(onElement, ".site-accordion", "text-primary-content!")).toBe(true);
    expect(has(onElement, ".site-accordion-item", "text-base-content")).toBe(true);
  });

  it("lets a Text colour chosen two levels out win, on an element with a Background", () => {
    const columns = (lookColor?: string) =>
      section(
        { lookColor },
        node("Columns", {
          columns: [{ type: "Column", props: { id: "one", content: [node("Accordion", BRAND)] } }],
        }),
      );
    expect(has(columns(), ".site-accordion", "text-primary-content!")).toBe(true);
    expect(has(columns("accent"), ".site-accordion", "text-primary-content!")).toBe(false);
    expect(has(columns("accent"), ".site-accordion-item", "text-base-content")).toBe(false);
  });

  it("isn't drawn where a picture covers the Background, nor in the Hero's layout for one", () => {
    expect(has(section({ ...BRAND, ...NEUTRAL }), "section", "text-primary-content!")).toBe(false);
    const hero = (variant: string) =>
      has(drawn([node("Hero", { ...BRAND, variant })]), "section", "text-primary-content!");
    expect(hero("background")).toBe(false);
    expect(hero("image-right")).toBe(true);
  });

  it("is on a Button's button whatever Text colour is round it, as that doesn't reach it", () => {
    const button = node("Button", { label: "Book", link: "about", ...BRAND });
    const page = section({ lookColor: "accent" }, button);
    expect(has(page, ".site-button a", "text-primary-content!")).toBe(true);
    // It has no links in its text.
    expect(has(page, ".site-button a", "wf-links-as-text")).toBe(false);
    const own = section({}, { ...button, props: { ...button.props, lookColor: "accent" } });
    expect(has(own, ".site-button a", "text-primary-content!")).toBe(false);
  });

  it("changes nothing for an item without one", () => {
    const html = (props: Readonly<Record<string, unknown>>) =>
      renderNodesToHtml(
        [node("Section", { ...props, content: [node("Tabs"), node("Form"), node("Carousel")] })],
        siteLibrary,
        EDITOR_RENDER_CONTEXT,
      );
    expect(html({})).not.toMatch(/-content!|wf-links-as-text|btn-rest-fg|text-inherit/);
    expect(html({ lookBackground: "default" })).toBe(html({}));
  });
});

describe("what draws in a colour of the page's own (#2974)", () => {
  const FORM = node("Form", {
    fields: [
      { type: "FormField", props: { id: "agree", kind: "checkbox", label: "Yes", required: true } },
    ],
  });
  const TICK = "input[type=checkbox]";
  const STAR = "label span[aria-hidden=true], .site-form [aria-hidden=true]";

  it("fills a tick box off the page's surfaces, a Text colour chosen or not", () => {
    for (const ground of [NEUTRAL, BRAND, { ...NEUTRAL, lookColor: "base-100" }]) {
      expect(has(section(ground, FORM), TICK, "bg-base-100")).toBe(true);
    }
    for (const ground of [{}, { lookColor: "accent" }, { lookBackground: "base-200" }]) {
      expect(has(section(ground, FORM), TICK, "bg-base-100")).toBe(false);
    }
    const phone = section(
      { lookBackground: perDevice({ mobile: "primary", desktop: "default" }) },
      FORM,
    );
    expect(has(phone, TICK, "max-md:bg-base-100")).toBe(true);
  });

  it("draws a required field's mark red on the page's surfaces only", () => {
    expect(has(section({}, FORM), STAR, "text-error")).toBe(true);
    for (const ground of [NEUTRAL, BRAND]) {
      expect(section(ground, FORM).querySelector(STAR)?.className).toBe("");
    }
  });

  it("gives a tab's label the colour of the text around it, or the page's at full strength", () => {
    const label = (props: Readonly<Record<string, unknown>>, own = {}) => {
      const template = section(props, node("Tabs", own)).querySelector("template");
      return /class="([^"]*)"/.exec(template?.innerHTML ?? "")?.[1];
    };
    expect(label({})).toBe("tab tab-active text-base-content");
    for (const props of [NEUTRAL, BRAND, { lookColor: "accent" }]) {
      expect(label(props)).toBe("tab tab-active text-inherit");
    }
    expect(label({}, BRAND)).toBe("tab tab-active text-inherit");
    expect(label(BRAND, { lookBackground: "base-100" })).toBe("tab tab-active text-base-content");
  });

  it("fades a lesser line anywhere but on a Background the text follows", () => {
    const label = (props: Readonly<Record<string, unknown>>) =>
      drawn([node("Stats", props)]).querySelector(".site-stat span + span")?.className;
    for (const props of [{}, NEUTRAL, { lookBackground: "base-200" }]) {
      expect(label(props)).toBe("opacity-80");
    }
    expect(label(BRAND)).toBe("");
    expect(label({ lookBackground: perDevice({ mobile: "primary", desktop: "default" }) })).toBe(
      "md:opacity-80",
    );
  });

  it("fades a post's date anywhere but on a Background the text follows", () => {
    const date = (props: Readonly<Record<string, unknown>>) =>
      pageOf(
        renderNodesToHtml([node("LatestPosts", { showDate: true, ...props })], siteLibrary, {
          ...EDITOR_RENDER_CONTEXT,
          posts: () => ({
            id: "blog",
            name: "Blog",
            folder: "blog",
            items: [
              {
                pageId: "p1",
                path: "blog/opening",
                values: {
                  title: { kind: "text", text: "Opening day" },
                  date: { kind: "date", date: "2026-12-01" },
                },
              },
            ],
          }),
        }),
      ).querySelector("time")?.className;
    expect(date({})).toBe("text-small opacity-75");
    expect(date(BRAND)).toBe("text-small");
  });

  it("draws a Carousel's arrows, and an Announcement bar's Close, in the text's colour", () => {
    const REST = "[--btn-rest-fg:currentColor]";
    const arrow = "[data-wf-carousel-next]";
    expect(has(section(BRAND, node("Carousel")), arrow, REST)).toBe(true);
    expect(has(section({}, node("Carousel")), arrow, REST)).toBe(false);
    const close = (colors: string) =>
      has(drawn([node("AnnouncementBar", { colors })]), "[data-wf-announcement-close]", REST);
    expect(close("page")).toBe(true);
    expect(close("inverse")).toBe(false);
  });
});

describe("a Header joined to the page's first section (HH-1)", () => {
  it("takes the colour from the Background of that section, at rest", () => {
    const joined = (props: Readonly<Record<string, unknown>>) =>
      joinedHeaderOf(
        {
          header: [node("Header", { background: "section" })],
          content: [node("TextSection", props)],
        },
        siteLibrary,
      )?.text;
    expect(joined({ ...BRAND, lookHoverColor: "accent" })).toBe("text-primary-content!");
    expect(joined({ lookBackground: "primary-300" })).toBe("text-(--wf-on-primary-300)!");
    expect(joined({ ...BRAND, lookColor: "accent" })).toBe("text-accent!");
    expect(joined({ ...BRAND, ...NEUTRAL })).toBe("text-neutral-content");
  });
});

describe("itemClassGroups", () => {
  it("lists the text's classes under the field they follow, apart from the field's own", () => {
    expect(itemClassGroups({ lookBackground: "primary", lookHoverColor: "accent" })).toEqual([
      { field: "lookBackground", classes: "bg-primary!" },
      { field: "lookHoverColor", classes: "hover:bg-accent!" },
      { field: "lookBackground", classes: "text-primary-content!", byPlace: true },
      { field: "lookBackground", classes: "wf-links-as-text", byPlace: true },
      { field: "lookHoverColor", classes: "hover:text-accent-content!", byPlace: true },
      { field: "lookHoverColor", classes: "hover:wf-links-as-text", byPlace: true },
    ]);
  });

  it("lists every colour class an item is drawn with, whatever Background is round it", () => {
    for (const lookBackground of [
      "primary-100",
      "base-200",
      "accent",
      "[#1f6feb]",
      "primary/20",
      "primary-100/80",
    ]) {
      const listed = new Set(
        itemClassGroups({ lookBackground }).flatMap(({ classes }) => classes.split(" ")),
      );
      for (const text of [PAGE, SET, BACKGROUND]) {
        const drawnWith = textOnBackgroundClasses({ lookBackground }, text).split(" ");
        for (const name of drawnWith.filter((each) => each !== "")) {
          expect(listed, lookBackground).toContain(name);
        }
      }
    }
  });
});
