import type { Breakpoint, NodeDoc } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { textAround } from "./box-text.js";
import { siteLibrary } from "./catalogue/index.js";
import { drawnPage as drawn, siteNode as node, pageOf } from "./component-test-kit.test-helper.js";
import { defineSection } from "./frame.js";
import { joinedHeaderOf } from "./joined-header.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import { renderNodesToHtml } from "./render-static.js";
import {
  givenText,
  onEveryDevice,
  type TextAround,
  type TextsAround,
  textInSection,
  textInside,
} from "./text-around.js";
import { itemClassGroups, textOnBackgroundClasses } from "./text-on-background.js";

// The text's colour on a Background someone chose (#2974). That it can be read, in every theme, is
// e2e/export/box-text.spec.ts's.

const FRAME = { text: "base-content", on: "base-100", by: "frame" } as const;
const around = (colour: TextAround["colour"], chosen = false) =>
  onEveryDevice({
    colour,
    chosen,
    under: { rest: "base-content", hovered: "base-content" },
    rest: FRAME,
    hovered: FRAME,
  });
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
    // See-through (#3017): the theme's CSS sees to it, from its pair at 70% and more, and from the
    // text around it under that. Not on the page's own surfaces, where the page's text can be read.
    ["primary/70", `text-(--wf-on-primary-o70--from--primary-content--over--base-100)!${LINKS}`],
    ["primary/60", "text-(--wf-on-primary-o60--from--base-content--over--base-100)!"],
    ["base-200/50", ""],
    // No pair: a shade, the page's text colour, one of the person's own, another colour.
    ["primary-300", `text-(--wf-on-primary-300)!${LINKS}`],
    ["base-content", `text-(--wf-on-base-content)!${LINKS}`],
    ["own-sky", `text-(--wf-on-own-sky)!${LINKS}`],
    ["[#1f6feb]", `text-(--wf-on-1f6feb)!${LINKS}`],
    ["[#1f6feb]/90", `text-(--wf-on-1f6feb-o90--from--base-content--over--base-100)!${LINKS}`],
    [
      "primary-300/70",
      `text-(--wf-on-primary-300-o70--from--base-content--over--base-100)!${LINKS}`,
    ],
    ["primary-300/60", "text-(--wf-on-primary-300-o60--from--base-content--over--base-100)!"],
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

  it("leaves the text of a see-through one over a picture as it is without a colour worked out", () => {
    const overlay = onEveryDevice(
      givenText({ text: "neutral-content", on: "neutral/60", behind: "picture", by: "picture" }),
    );
    const seeThrough = [
      { lookBackground: "secondary-800/70" },
      { lookBackground: "[#1f6feb]/80" },
      { lookHoverColor: "primary-100/90" },
    ];
    const shades = [{ lookBackground: "primary-900" }, GRADIENT];
    for (const values of seeThrough) {
      // Over a picture: the overlay's text, which it has without a class.
      expect(textOnBackgroundClasses(values, overlay)).toBe("");
      for (const shade of shades) {
        // On a solid shade, whose text was worked out for it alone: back to what's round the shade.
        // The shade covers the picture, so all that's seen is known: from the text round the shade.
        const state = "lookHoverColor" in values ? "hovered" : "rest";
        const [onPicture, onPage] = [overlay, PAGE].map(
          (round) => textInside(values, textInside(shade, round)).desktop[state],
        );
        expect(onPicture).toMatchObject({ from: "neutral-content" });
        expect(onPage).toMatchObject({ from: "base-content" });
        expect(onPicture?.text).toMatch(/^on-.*--from--neutral-content--over--/);
      }
    }
  });

  it("goes back to the text round a shade in each state apart, over a picture", () => {
    // The shade's colour when hovered is a page surface, which is no reason to lose the overlay's
    // light text at rest: 1.76 in Studio, where it was 10.91 (PR 3013's review).
    const overlay = onEveryDevice(
      givenText({ text: "neutral-content", on: "neutral/60", behind: "picture", by: "picture" }),
    );
    const shade = { lookBackground: "primary-900/90", lookHoverColor: "base-100" };
    const under = textInside(shade, overlay).desktop.under;
    expect(under).toEqual({ rest: "neutral-content", hovered: "base-content" });
    const solid = textInside({ ...shade, lookBackground: "primary-900" }, overlay);
    expect(solid.desktop.under.rest).toBe("neutral-content");
    expect(textInside({ lookBackground: "secondary-800/70" }, solid).desktop.rest).toMatchObject({
      from: "neutral-content",
    });
    // Hovered, from the text the page's surface has, not from the overlay's (#3017).
    expect(textInside({ lookHoverColor: "secondary-800/70" }, solid).desktop.hovered).toMatchObject(
      { from: "base-content" },
    );
  });

  it("has a text for each state where what's round it is hovered beside it (#3017)", () => {
    const hovered = textInside({ lookHoverColor: "primary" }, PAGE);
    const [atRest, whenHovered] = [
      "on-accent-o20--from--base-content--over--base-100",
      "on-accent-o20--from--primary-content--over--primary",
    ];
    const both = `text-(--wf-${atRest})! wf-round-hovered:text-(--wf-${whenHovered})!`;
    expect(textOnBackgroundClasses({ lookBackground: "accent/20" }, hovered)).toBe(both);
    const inside = textInside({ lookBackground: "accent/20" }, hovered).desktop;
    expect([inside.rest.text, inside.hovered.text]).toEqual([atRest, whenHovered]);
    // A colour of its own when hovered is over the same.
    expect(
      textOnBackgroundClasses(
        { lookBackground: "accent/20", lookHoverColor: "accent/20" },
        hovered,
      ),
    ).toBe(both);
    // One that hides what's round it has the one text, and one for a chosen Text colour has none.
    expect(textOnBackgroundClasses({ lookBackground: "secondary" }, hovered)).toBe(
      `text-secondary-content!${LINKS}`,
    );
    const chosen = textInside({ lookHoverColor: "primary", lookColor: "accent" }, PAGE);
    expect(textOnBackgroundClasses({ lookBackground: "accent/20" }, chosen)).toBe("");
  });

  it("goes by both ends of a gradient over the Background under it, unless it shows through", () => {
    const over = { ...GRADIENT, lookBackground: "primary" };
    expect(textOnBackgroundClasses(over)).toBe(`text-(--wf-on-primary--secondary)!${LINKS}`);
    // Over the Background under it, whichever end shows it.
    expect(textOnBackgroundClasses({ ...over, lookGradientFrom: "[#1f6feb]/80" })).toBe(
      `text-(--wf-on-1f6feb-o80--secondary--from--base-content--over--primary)!${LINKS}`,
    );
    expect(textOnBackgroundClasses({ ...over, lookGradientTo: "accent/90" })).toBe(
      `text-(--wf-on-primary--accent-o90--from--base-content--over--primary)!${LINKS}`,
    );
    // One too faint to decide leaves that to the Background.
    expect(textOnBackgroundClasses({ ...over, lookGradientTo: "accent/20" })).toBe(
      `text-(--wf-on-primary--accent-o20--from--primary-content--over--primary)!${LINKS}`,
    );
    expect(textOnBackgroundClasses({ ...GRADIENT, lookGradientTo: "accent/20" })).toBe(
      "text-(--wf-on-primary--accent-o20--from--base-content--over--base-100)!",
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
      "text-primary-content! wf-links-as-text hover:text-(--wf-on-accent-o20--from--base-content--over--base-100)!",
    );
    expect(hovered({ lookHoverColor: "accent/20" })).toBe(
      "hover:text-(--wf-on-accent-o20--from--base-content--over--base-100)!",
    );
    // On a faint page surface it's the page's text again.
    expect(hovered({ lookBackground: "primary", lookHoverColor: "base-200/20" })).toBe(
      "text-primary-content! wf-links-as-text hover:text-inherit!",
    );
    expect(hovered({ lookHoverColor: "base-200/20" })).toBe("");
  });
});

describe("textInside", () => {
  const inside = (values: Record<string, unknown>, text = PAGE) => textInside(values, text).desktop;

  it("is the Background's pair, the page's on a surface, and worked out on a faint one", () => {
    expect(inside({ lookBackground: "primary" })).toMatchObject({
      colour: "background",
      chosen: false,
    });
    expect(inside({ lookBackground: "base-200" }, BACKGROUND).colour).toBe("page");
    expect(inside({ lookBackground: "primary/20" }, SET).colour).toBe("background");
    expect(inside({ lookBackground: "base-200/20" }, SET).colour).toBe("set");
    expect(inside({ lookBackground: "[#ffffff]" }).colour).toBe("background");
    expect(inside({}, SET).colour).toBe("set");
  });

  it("allows for the colour when hovered, whichever of the two isn't the page's", () => {
    expect(inside({ lookHoverColor: "primary" }).colour).toBe("background");
    expect(inside({ lookBackground: "primary", lookHoverColor: "base-100" }).colour).toBe(
      "background",
    );
    expect(inside({ lookBackground: "base-100", lookHoverColor: "base-200/20" }, SET).colour).toBe(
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

  it("is a see-through one too, with the text worked out from what's round it", () => {
    expect(on({ lookBackground: "primary/50" }).rest).toEqual({
      text: "on-primary-o50--from--base-content--over--base-100",
      from: "base-content",
      on: "primary/50",
      behind: { on: "base-100" },
      by: "background",
    });
    const brand = textInside({ lookBackground: "primary" }, PAGE);
    expect(on({ lookBackground: "accent", lookHoverColor: "accent/20" }, brand).hovered).toEqual({
      text: "on-accent-o20--from--primary-content--over--primary",
      from: "primary-content",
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
    expect(on(fade, tint).rest.behind).toMatchObject({
      on: "accent/80",
      behind: { on: "base-100" },
    });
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
    // As see-through as it is, over a picture whose colours can't be known.
    expect(told("Band", { ...BRAND, ...NEUTRAL })).toEqual({
      text: "neutral-content",
      on: "neutral/60",
      behind: "picture",
      by: "picture",
    });
  });

  it("has the page behind a section's own Background, not its band, or a Reversed one's colours", () => {
    const faint = { lookBackground: "base-200/80" };
    const band = { text: "neutral-content", ground: "neutral" };
    const told = (values: Readonly<Record<string, unknown>>) =>
      textInSection({}, values, band, "desktop").rest.behind;
    expect(told(faint)).toEqual({ on: "base-100" });
    expect(told({ ...faint, colors: "inverse" })).toBe("otherPalette");
    // Its gradient alone is over the band.
    expect(told({ ...GRADIENT, lookGradientTo: "primary/50" })).toEqual({ on: "neutral" });
  });
});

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

  it("works a Button's text out from the page's, whatever Text colour is round it (#3017)", () => {
    // A name can hold no other: the stylesheet would have no such variable, or be invalid.
    for (const lookColor of ["primary-600", "[#ffffff]", "accent"]) {
      const button = node("Button", {
        label: "Book",
        link: "about",
        lookBackground: "[#111111]/60",
        lookHoverColor: "[#111111]/90",
      });
      const page = section({ lookColor }, button);
      for (const [before, opacity] of [
        ["", 60],
        ["hover:", 90],
      ]) {
        const name = `on-111111-o${opacity}--from--base-content--over--section`;
        expect(has(page, ".site-button a", `${before}text-(--wf-${name})!`), lookColor).toBe(true);
      }
    }
  });

  it("leaves what's round an item with no colour of its own just as it is", () => {
    const hovered = textInside({ lookHoverColor: "primary" }, PAGE);
    expect(textInside({ lookPadding: "large" }, hovered).desktop).toBe(hovered.desktop);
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
    // Over a picture it isn't red even with the page's colour as the overlay, which may be faint.
    for (const ground of [NEUTRAL, { ...NEUTRAL, overlayColor: "base" }, BRAND]) {
      expect(section(ground, FORM).querySelector(STAR)?.className).toBe("print:text-error");
    }
    // Nor on a faint Background, a section's or the form's own (#3017).
    const faint = { lookBackground: "primary/20" };
    expect(has(section(faint, FORM), STAR, "text-error")).toBe(false);
    const own = { ...FORM, props: { ...FORM.props, ...faint } };
    expect(has(section({ ...NEUTRAL, overlayColor: "base" }, own), STAR, "text-error")).toBe(false);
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
    // A faint one's text is the page's unless that can't be read (#3017), so it's faded as there.
    const faint = { lookBackground: "primary/20" };
    for (const props of [{}, NEUTRAL, { lookBackground: "base-200" }, faint]) {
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
    expect(date({ lookBackground: "primary/20" })).toBe("text-small opacity-75");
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
  const facts = {
    componentOf: (type: string) => siteLibrary.components[type],
    valuesOf: ({ props }: NodeDoc) => props,
  };
  /** The classes listed for a Heading with `own` in a section with `props`, by field. */
  const listed = (props: Record<string, unknown>, own: Record<string, unknown>) =>
    itemClassGroups([node("TextSection", props), node("Heading", own)], facts);

  it("lists the text's classes under the field they follow, apart from the field's own", () => {
    expect(listed({}, { lookBackground: "primary", lookHoverColor: "accent" })).toEqual([
      { field: "lookBackground", classes: "bg-primary!" },
      { field: "lookHoverColor", classes: "hover:bg-accent!" },
      { field: "lookBackground", classes: "text-primary-content!", byPlace: true },
      { field: "lookBackground", classes: "wf-links-as-text", byPlace: true },
      { field: "lookHoverColor", classes: "hover:text-accent-content!", byPlace: true },
      { field: "lookHoverColor", classes: "hover:wf-links-as-text", byPlace: true },
    ]);
    expect(itemClassGroups([], facts)).toEqual([]);
  });

  it.each<[string, Record<string, unknown>, string]>([
    ["on the page", {}, "section"],
    ["in a Reversed section", { colors: "inverse" }, "base-100"],
    ["on its section's Background", { lookBackground: "accent" }, "accent"],
  ])("lists the text's class as it's drawn %s", (_, props, over) => {
    const name = `text-(--wf-on-primary-100-o80--from--base-content--over--${over})!`;
    const classes = listed(props, { lookBackground: "primary-100/80" }).flatMap((group) =>
      group.classes.split(" "),
    );
    expect(classes.filter((each) => each.startsWith("text-"))).toEqual([name]);
  });
});
