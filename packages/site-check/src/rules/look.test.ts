import {
  type NodeDoc,
  type PageId,
  SHARED_COPY_TYPE,
  type SharedSectionId,
  type ThemeTokens,
} from "@webforge/model";
import { teamComponent, testNode, testSite } from "@webforge/model/testing";
import {
  CATALOGUE,
  type CatalogueComponent,
  catalogueWith,
} from "@webforge/site-components/catalogue-data";
import {
  contrastRatio,
  hexOf,
  inverseColors,
  resolveColorRef,
  THEME_PRESETS,
  themePreset,
} from "@webforge/themes";
import { describe, expect, it } from "vitest";
import { findIn } from "../test-site.test-helper.js";
import { contrastRule, underlinedTextRule } from "./look.js";

/** A theme every pair of which passes AA, with Accent (`secondary`) light enough to fail as text. */
function themeWithLightAccent() {
  const theme = themePreset("high-contrast-rounded");
  if (theme === undefined) throw new Error("no high-contrast preset");
  return {
    passing: theme,
    light: { ...theme, colors: { ...theme.colors, secondary: { l: 0.9, c: 0.05, h: 90 } } },
  };
}

describe("contrast", () => {
  it("passes a theme whose pairs pass, with brand-coloured text", () => {
    const { passing } = themeWithLightAccent();
    const site = testSite(
      [testNode("Text", "brand", { text: '<p><span class="text-primary">Fresh</span></p>' })],
      {
        theme: passing,
      },
    );

    expect(findIn(contrastRule, site)).toEqual([]);
  });

  it("lists the item whose rich text is hard to read, and no other (#2942)", () => {
    const { passing, light } = themeWithLightAccent();
    const team = teamComponent();
    const bio = '<p><span class="text-secondary">Baker</span></p>';
    const node = testNode(team.type, "team", {
      members: [
        { id: "a", bio: "<p>Baker</p>" },
        { id: "b", bio },
      ],
    });
    const find = (theme: typeof passing) =>
      findIn(contrastRule, testSite([node], { theme }), {
        catalogue: catalogueWith([team]),
      }).filter(({ place }) => place.kind === "element");
    expect(find(light).map(({ place }) => place)).toEqual([
      expect.objectContaining({ item: { list: "members", index: 1, id: "b", field: "bio" } }),
    ]);
    expect(find(passing)).toEqual([]);
  });

  it("lists text coloured with one of the person's own colours that fails, not the colour itself (TC-1a)", () => {
    const { passing } = themeWithLightAccent();
    const pale = { id: "pale", name: "Pale", color: { l: 0.95, c: 0.03, h: 90 } };
    const theme = { ...passing, ownColors: [pale] };

    // A pale colour kept for backgrounds is hard to read on every surface, but no text is in it.
    const unused = testSite([testNode("Text", "text", { text: "<p>Fresh</p>" })], { theme });
    expect(findIn(contrastRule, unused)).toEqual([]);

    // Text in it is measured as any colour field's colour is (`resolveColorRef`), once.
    const used = testSite(
      [testNode("Text", "text", { text: "<p>Fresh</p>", lookColor: "own-pale" })],
      { theme },
    );
    expect(findIn(contrastRule, used)).toEqual([
      expect.objectContaining({
        place: expect.objectContaining({ kind: "element" }),
        values: expect.objectContaining({ foreground: "own-pale" }),
      }),
    ]);
  });

  it("lists the theme's failing pairs, and text coloured with a colour that fails as text", () => {
    const { light } = themeWithLightAccent();
    const site = testSite(
      [
        testNode("Text", "accent", {
          text: '<p><span class="text-secondary">Fresh</span> <span class="text-secondary">bread</span></p>',
        }),
        testNode("Text", "washed", { text: '<p><span class="bg-accent/30">Fresh</span></p>' }),
      ],
      { theme: light },
    );
    const found = findIn(contrastRule, site);

    expect(found.filter((finding) => finding.place.kind === "theme").length).toBeGreaterThan(0);
    expect(found.filter((finding) => finding.place.kind === "element")).toEqual([
      {
        key: `${site.homePageId}/accent/text/secondary`,
        place: { kind: "element", on: site.homePageId, nodeId: "accent" },
        values: { foreground: "secondary", ratio: expect.any(Number), required: 4.5 },
      },
    ]);
  });

  it("names the setting to change: the text's, or what it sits on where only that shows at once", () => {
    const { passing } = themeWithLightAccent();
    const pale = { l: 0.9, c: 0.02, h: 250 };
    const settings = (colors: Partial<typeof passing.colors>) =>
      findIn(
        contrastRule,
        testSite([], { theme: { ...passing, colors: { ...passing.colors, ...colors } } }),
      ).map(({ place }) => (place.kind === "theme" ? place.setting : place.kind));

    // Neither shows as the tab opens: the text's, in Every colour.
    expect(settings({ neutral: pale, "neutral-content": pale })).toContain(
      "colors.neutral-content",
    );
    // Brand does, and the text on it doesn't.
    expect(settings({ primary: pale, "primary-content": pale })).toContain("colors.primary");
    expect(settings({ primary: pale, "primary-content": pale })).not.toContain(
      "colors.primary-content",
    );
  });
});

describe("underlined text (2.25)", () => {
  it("finds elements underlined by their kind's look, unless one sets its own (#670)", () => {
    const site = testSite([
      testNode("Text", "looked", { text: "<p>Open late</p>" }),
      testNode("Text", "own", { text: "<p>Open late</p>", lookUnderline: false }),
    ]);
    const on = site.homePageId;
    const looked = { ...site, theme: { ...site.theme, looks: { Text: { lookUnderline: true } } } };

    expect(findIn(underlinedTextRule, looked)).toEqual([
      { key: `${on}/looked`, place: { kind: "element", on, nodeId: "looked" } },
    ]);
    expect(findIn(underlinedTextRule, site)).toEqual([]);
  });

  it("finds underlined rich text and elements underlined in their Appearance, but not links", () => {
    const site = testSite([
      testNode("Text", "marked", { text: "<p><u>Open late</u></p>" }),
      testNode("Heading", "styled", {
        text: "Hours",
        lookUnderline: { $responsive: { desktop: false, mobile: true } },
      }),
      testNode("Text", "both", { text: "<p><u>Both</u></p>", lookUnderline: true }),
      testNode("Button", "button", { label: "Menu", lookUnderline: true }),
      testNode("Heading", "plain", { text: "Hours", lookUnderline: false }),
      testNode("Text", "hidden", { text: "<p><u>Gone</u></p>", hidden: true }),
    ]);
    const on = site.homePageId;

    expect(findIn(underlinedTextRule, site)).toEqual([
      { key: `${on}/marked`, place: { kind: "element", on, nodeId: "marked" } },
      { key: `${on}/both`, place: { kind: "element", on, nodeId: "both" } },
      { key: `${on}/styled`, place: { kind: "element", on, nodeId: "styled" } },
    ]);
  });
});

describe("an underlined picture's caption (#1541)", () => {
  it("is found on an Image with no link, and not on one that is a link", () => {
    const site = testSite([
      testNode("Image", "plain", { caption: "Shop", lookUnderline: true }),
      testNode("Image", "linked", {
        caption: "Shop",
        lookUnderline: true,
        link: { kind: "page", pageId: "about" },
      }),
    ]);
    const on = site.homePageId;

    expect(findIn(underlinedTextRule, site)).toEqual([
      { key: `${on}/plain`, place: { kind: "element", on, nodeId: "plain" } },
    ]);
  });
});

describe("contrast on what the text is drawn on (#670)", () => {
  it("measures a mark in a Reversed section against the inverse palette", () => {
    const { passing } = themeWithLightAccent();
    const inverse = inverseColors(passing);
    // Brand on the reversed band is the band's own colour: unreadable there, fine on the page.
    const theme = { ...passing, inverse: { ...inverse, primary: inverse["base-100"] } };
    const marked = (id: string) =>
      testNode("Text", id, { text: '<p><span class="text-primary">Fresh</span></p>' });
    const site = testSite(
      [
        testNode("Section", "band", { colors: "inverse", content: [marked("reversed")] }),
        testNode("Section", "plain", { colors: "page", content: [marked("onPage")] }),
      ],
      { theme },
    );

    const onElements = findIn(contrastRule, site).filter(({ place }) => place.kind === "element");
    expect(onElements).toEqual([
      expect.objectContaining({
        place: { kind: "element", on: site.homePageId, nodeId: "reversed" },
      }),
    ]);
  });

  it("lists text colours below what text of their size needs: 3:1 for a heading, 4.5:1 for text", () => {
    const { passing } = themeWithLightAccent();
    // Accent at about 4:1 on the page: enough for a large heading, not for body text.
    const mid = { ...passing, colors: { ...passing.colors, secondary: { l: 0.6, c: 0, h: 0 } } };
    const midSite = testSite(
      [
        testNode("Heading", "heading", { text: "Hours", size: "large", color: "secondary" }),
        testNode("Text", "text", { text: "<p>Open late</p>", lookColor: "secondary" }),
      ],
      { theme: mid },
    );
    expect(
      findIn(contrastRule, midSite)
        .filter(({ place }) => place.kind === "element")
        .map(({ key, values }) => ({ key, required: values?.required })),
    ).toEqual([{ key: `${midSite.homePageId}/text/lookColor`, required: 4.5 }]);

    // Accent too light even for a heading: below 3:1.
    const { light } = themeWithLightAccent();
    const lightSite = testSite(
      [testNode("Heading", "heading", { text: "Hours", size: "large", color: "secondary" })],
      { theme: light },
    );
    expect(findIn(contrastRule, lightSite).filter(({ place }) => place.kind === "element")).toEqual(
      [
        expect.objectContaining({
          key: `${lightSite.homePageId}/heading/color`,
          values: expect.objectContaining({ required: 3 }),
        }),
      ],
    );
  });

  it("holds an Icon's or Social links' colour to graphics' 3:1, by its kind, not text's 4.5:1", () => {
    const { passing } = themeWithLightAccent();
    const accent = (l: number) => ({
      ...passing,
      colors: { ...passing.colors, secondary: { l, c: 0, h: 0 } },
    });
    const icons = [
      testNode("Icon", "icon", { icon: "phone", color: "secondary" }),
      testNode("SocialLinks", "social", { color: "secondary" }),
    ];
    // About 3.6:1 on the page: enough for a graphic, though not for text.
    const enough = testSite(icons, { theme: accent(0.62) });
    expect(findIn(contrastRule, enough).filter(({ place }) => place.kind === "element")).toEqual(
      [],
    );

    // About 2.5:1: too faint even for a graphic, and said to be one.
    const faint = testSite(icons, { theme: accent(0.72) });
    const on = faint.homePageId;
    expect(
      findIn(contrastRule, faint)
        .filter(({ place }) => place.kind === "element")
        .map(({ key, values }) => ({ key, values })),
    ).toEqual([
      {
        key: `${on}/icon/color`,
        values: { foreground: "secondary", ratio: 2.48, required: 3, drawn: "graphic" },
      },
      {
        key: `${on}/social/color`,
        values: { foreground: "secondary", ratio: 2.48, required: 3, drawn: "graphic" },
      },
    ]);
  });

  it("measures nothing over a section's background picture, but what's boxed on it", () => {
    const { light } = themeWithLightAccent();
    const faint = (id: string, props: Record<string, unknown> = {}) =>
      testNode("Text", id, {
        text: '<p><span class="text-secondary">Fresh</span></p>',
        lookColor: "secondary",
        ...props,
      });
    const site = testSite(
      [
        testNode("Section", "photo", {
          backgroundImage: { mediaId: "loaves" },
          content: [faint("onPhoto"), faint("boxed", { lookBackground: "base-100" })],
        }),
      ],
      { theme: light },
    );

    // Its colours can't be known: white text on a dark photo is no warning, nor dark on light.
    expect(
      findIn(contrastRule, site)
        .filter(({ place }) => place.kind === "element")
        .map(({ key }) => key),
    ).toEqual([`${site.homePageId}/boxed/lookColor`, `${site.homePageId}/boxed/text/secondary`]);
  });

  it("measures nothing on a Hero's picture in its background layout, but in its split one", () => {
    const { light } = themeWithLightAccent();
    const hero = (id: string, variant: string) =>
      testNode("Hero", id, { variant, image: { mediaId: "loaves" }, lookTitleColor: "secondary" });
    const site = testSite([hero("behind", "background"), hero("beside", "split")], {
      theme: light,
    });

    // Its title on the picture can't be measured; beside it, it's on the section's colour.
    expect(
      findIn(contrastRule, site)
        .filter(({ place }) => place.kind === "element")
        .map(({ key }) => key),
    ).toEqual([`${site.homePageId}/beside/lookTitleColor`]);
  });

  it("holds a Hero's second button to the main colour on the page, and measures nothing of it on the picture (HH-5)", () => {
    const { passing } = themeWithLightAccent();
    // A main colour too light to read on the page: an outlined button's label in it (2.13a).
    const pale = {
      ...passing,
      colors: { ...passing.colors, primary: { l: 0.9, c: 0.05, h: 250 } },
    };
    const hero = (id: string, variant: string) =>
      testNode("Hero", id, {
        variant,
        image: { mediaId: "loaves" },
        buttonLabel: "See the menu",
        buttonLink: { kind: "url", href: "https://example.com/menu" },
        secondButtonLabel: "Book a table",
        secondButtonLink: { kind: "url", href: "https://example.com/book" },
      });
    const site = testSite([hero("beside", "split"), hero("behind", "background")], {
      theme: pale,
    });
    const found = findIn(contrastRule, site);

    // Beside the picture, the second button's label is the main colour on the page: the theme's
    // pair says so, once, as for any outlined button.
    expect(found).toContainEqual(
      expect.objectContaining({
        place: { kind: "theme", setting: "colors.primary" },
        values: expect.objectContaining({ background: "base-100", foreground: "primary" }),
      }),
    );
    // On the picture, it takes the Hero's text colour, which the overlay's warning measures (HH-3):
    // nothing here for either Hero's elements.
    expect(found.filter(({ place }) => place.kind === "element")).toEqual([]);
  });

  it("measures one of the person's colours in a Reversed section fitted as text, as chosen behind it (#2946)", () => {
    const { passing } = themeWithLightAccent();
    // On reversed sections' dark surface this can't be read as it is.
    const navy = { id: "navy", name: "Navy", color: { l: 0.3, c: 0.12, h: 260 } };
    const theme = { ...passing, ownColors: [navy] };
    const inBand = (props: Record<string, unknown>) =>
      findIn(
        contrastRule,
        testSite(
          [
            testNode("Section", "band", {
              colors: "inverse",
              content: [testNode("Heading", "h", { text: "Fresh", size: "large", ...props })],
            }),
          ],
          { theme },
        ),
      );
    expect(inBand({ color: "own-navy" })).toEqual([]);
    // Pale blue reads on it as chosen, and wouldn't on the lighter one text has there.
    const pale = { size: "small", color: "[#9aa5c4]" };
    expect(inBand({ ...pale, lookBackground: "own-navy" })).toEqual([]);
    const lighter = resolveColorRef(theme, "own-navy", "mark", "inverse")?.color ?? navy.color;
    expect(inBand({ ...pale, lookBackground: `[${hexOf(lighter)}]` })).toHaveLength(1);
  });

  it("measures an element's text on its own Appearance background", () => {
    const { passing } = themeWithLightAccent();
    const site = testSite(
      [
        testNode("Text", "same", {
          text: "<p>Hi</p>",
          lookColor: "primary",
          lookBackground: "primary",
        }),
      ],
      { theme: passing },
    );

    expect(findIn(contrastRule, site).filter(({ place }) => place.kind === "element")).toEqual([
      expect.objectContaining({ key: `${site.homePageId}/same/lookColor` }),
    ]);
  });
});

describe("which colours are measured (#2945)", () => {
  /** What the rule finds on the elements of a page of `nodes`, in the passing theme. */
  const foundOn = (nodes: Parameters<typeof testSite>[0], theme = themeWithLightAccent().passing) =>
    findIn(contrastRule, testSite(nodes, { theme }))
      .filter(({ place }) => place.kind === "element")
      .map(({ key, values }) => ({
        field: key.split("/").at(-1),
        required: values?.required,
      }));

  it("finds a section's subtitle that's hard to read, by the size it's given", () => {
    const { passing } = themeWithLightAccent();
    // Accent at about 4:1 on the page: enough for large text only.
    const mid = { ...passing, colors: { ...passing.colors, secondary: { l: 0.6, c: 0, h: 0 } } };
    const story = (props: Record<string, unknown>) => [
      testNode("TextSection", "story", { lookSubtitleColor: "secondary", ...props }),
    ];
    expect(foundOn(story({}), mid)).toEqual([{ field: "lookSubtitleColor", required: 4.5 }]);
    expect(foundOn(story({ lookSubtitleSize: "h1" }), mid)).toEqual([]);
    // An FAQ draws no subtitle: a colour stored for one is no text.
    expect(foundOn([testNode("Faq", "faq", { lookSubtitleColor: "secondary" })], mid)).toEqual([]);
  });

  it("holds a title to what the size it's given needs", () => {
    const { passing } = themeWithLightAccent();
    const mid = { ...passing, colors: { ...passing.colors, secondary: { l: 0.6, c: 0, h: 0 } } };
    const story = (props: Record<string, unknown>) => [
      testNode("TextSection", "story", { lookTitleColor: "secondary", ...props }),
    ];
    expect(foundOn(story({}), mid)).toEqual([]);
    expect(foundOn(story({ lookSize: "body" }), mid)).toEqual([
      { field: "lookTitleColor", required: 4.5 },
    ]);
  });

  it("says nothing of a background, a gradient's ends, a border or a hover colour", () => {
    expect(
      foundOn([
        testNode("TextSection", "story", {
          lookBackground: "base-200",
          lookGradientDirection: "toRight",
          lookGradientFrom: "base-100",
          lookGradientTo: "base-300",
          lookBorder: "thin",
          lookBorderColor: "base-300",
          lookHoverColor: "base-200",
        }),
      ]),
    ).toEqual([]);
  });
});

describe("contrast on a gradient (CT-13)", () => {
  it("measures text on the end it's hardest to read on", () => {
    const { passing } = themeWithLightAccent();
    // Text in Brand on a Text section whose gradient runs from the page colour to Brand: it reads
    // at one end, not at the other.
    const site = testSite(
      [
        testNode("TextSection", "story", {
          lookGradientDirection: "toRight",
          lookGradientFrom: "base-100",
          lookGradientTo: "primary",
          lookColor: "primary",
        }),
      ],
      { theme: passing },
    );

    const [finding] = findIn(contrastRule, site).filter(({ place }) => place.kind === "element");
    expect(finding).toEqual(
      expect.objectContaining({
        key: `${site.homePageId}/story/lookColor`,
        values: expect.objectContaining({ on: "gradient", ratio: 1 }),
      }),
    );
    // From the page colour to dark Brand, no theme text colour reads at both ends.
    expect(finding?.values).not.toHaveProperty("suggested");

    // The same colour on the page alone reads: the gradient made it hard to read.
    const plain = testSite([testNode("TextSection", "story", { lookColor: "primary" })], {
      theme: passing,
    });
    expect(findIn(contrastRule, plain).filter(({ place }) => place.kind === "element")).toEqual([]);
  });

  it("suggests a theme text colour that reads on both ends", () => {
    const { light } = themeWithLightAccent();
    // Light Accent text on a gradient between two light surfaces: Text reads on both.
    const site = testSite(
      [
        testNode("TextSection", "story", {
          lookGradientDirection: "toRight",
          lookGradientFrom: "base-100",
          lookGradientTo: "base-200",
          lookColor: "secondary",
        }),
      ],
      { theme: light },
    );

    expect(
      findIn(contrastRule, site)
        .filter(({ place }) => place.kind === "element")
        .map(({ values }) => ({ on: values?.on, suggested: values?.suggested })),
    ).toEqual([{ on: "gradient", suggested: "base-content" }]);
  });

  it("measures a direction alone on Brand to Accent, as it draws (CT-10)", () => {
    const { passing } = themeWithLightAccent();
    const site = testSite(
      [
        testNode("TextSection", "story", {
          lookGradientDirection: "toBottom",
          lookColor: "secondary",
        }),
      ],
      { theme: passing },
    );

    expect(
      findIn(contrastRule, site)
        .filter(({ place }) => place.kind === "element")
        .map(({ values }) => values?.on),
    ).toEqual(["gradient"]);
  });
});

describe("contrast on what a card draws itself on (#1641)", () => {
  // Features, as if its cards took turns, as `card-colours.example.tsx`'s do: no section of
  // Webforge's has such cards yet, and the rule knows components as data only.
  const ownSurface: NonNullable<CatalogueComponent["ownSurface"]> = [
    { draws: "flipped", when: { featured: true } },
    { draws: "turns", whenParent: { variant: "cards" } },
  ];
  const { Feature } = CATALOGUE;
  if (Feature === undefined) throw new Error("No Feature in the catalogue");
  const catalogue = { ...CATALOGUE, Feature: { ...Feature, ownSurface } };
  /** What the rule finds of the words in `cards`, each with a mark in a theme colour, in one row. */
  function foundOn(
    cards: readonly (readonly [id: string, props?: Readonly<Record<string, unknown>>])[],
    row: Readonly<Record<string, unknown>> = {},
  ) {
    const { passing } = themeWithLightAccent();
    const site = testSite(
      [
        testNode("Features", "row", {
          ...row,
          items: cards.map(([id, props = {}]) =>
            testNode("Feature", id, {
              text: '<p><span class="text-primary">Fresh</span></p>',
              ...props,
            }),
          ),
        }),
      ],
      { theme: passing },
    );
    return Object.fromEntries(
      findIn(contrastRule, site, { catalogue }).flatMap(({ place, values }) =>
        place.kind === "element" ? [[place.nodeId, values?.ratio]] : [],
      ),
    );
  }

  it("measures words in Brand on each card's own colour, by its turn", () => {
    const { passing } = themeWithLightAccent();
    const found = foundOn([["a"], ["b"], ["c"], ["d"]]);
    // On Brand they can't be seen; on the others, by the theme's colours.
    expect(found).toMatchObject({ a: 1, d: 1 });
    expect(found.b).not.toBe(1);
    expect(found.b).toBeCloseTo(
      Math.floor(contrastRatio(passing.colors.primary, passing.colors.secondary) * 100) / 100,
    );
    // In a layout whose cards take no turn, they're on the page's colours, where Brand reads.
    expect(foundOn([["a"], ["b"]], { variant: "list" })).toEqual({});
  });

  it("gives a card the turn it has on the site, past an unpublished or a featured one", () => {
    const [first, second] = [foundOn([["a"]]).a, foundOn([["x"], ["a"]]).a];
    expect(first).not.toBe(second);
    expect(foundOn([["x", { hidden: true }], ["a"]]).a).toBe(first);
    expect(foundOn([["x", { featured: true }], ["a"]]).a).toBe(first);
  });

  it("measures a card in the other palette on that one, on the page and in a Reversed section", () => {
    const { passing } = themeWithLightAccent();
    const inverse = inverseColors(passing);
    const same = { ...passing, inverse: { ...inverse, primary: inverse["base-100"] } };
    const card = testNode("Feature", "plan", {
      featured: true,
      text: '<p><span class="text-primary">Fresh</span></p>',
    });
    const found = (colors: string) =>
      findIn(
        contrastRule,
        testSite([testNode("Features", "row", { colors, items: [card] })], { theme: same }),
        { catalogue },
      ).filter(({ place }) => place.kind === "element");
    // Brand is the reversed page's own colour here: unseen on the page's flipped card, and read on
    // a Reversed section's, which is in the page's colours.
    expect(found("page")).toHaveLength(1);
    expect(found("inverse")).toEqual([]);
  });
});

describe("contrast on a ground a section's layout draws (#2935)", () => {
  /** The fields the rule finds on `nodes`, in a theme whose every pair passes. */
  const found = (...nodes: ReturnType<typeof testNode>[]) =>
    findIn(contrastRule, testSite(nodes, { theme: themeWithLightAccent().passing }))
      .filter(({ place }) => place.kind === "element")
      .map(({ key }) => key.split("/").slice(1).join("/"));
  const banner = (id: string, props: Record<string, unknown>) =>
    testNode("CallToAction", id, { variant: "banner", ...props });

  it("measures a banner's title on its dark band, not the page", () => {
    expect(
      found(
        // The colour it draws in without one, and the band's own.
        banner("light", { lookTitleColor: "neutral-content" }),
        banner("dark", { lookTitleColor: "neutral" }),
      ),
    ).toEqual(["dark/lookTitleColor"]);
  });

  it("measures a Reversed banner, or one with a background of its own, on that", () => {
    expect(
      found(
        // On the page's colour, as it was: light on light.
        banner("filled", { lookTitleColor: "neutral-content", lookBackground: "base-100" }),
        banner("filled dark", { lookTitleColor: "neutral", lookBackground: "base-100" }),
        banner("reversed", { lookTitleColor: "base-content", colors: "inverse" }),
        banner("reversed light", { lookTitleColor: "base-100", colors: "inverse" }),
      ),
    ).toEqual(["filled/lookTitleColor", "reversed light/lookTitleColor"]);
  });

  it("measures an Announcement bar's text on its band, and nothing over a Hero's picture", () => {
    expect(
      found(
        testNode("AnnouncementBar", "bar", { lookColor: "base-content" }),
        testNode("AnnouncementBar", "light bar", { lookColor: "neutral-content" }),
        testNode("Hero", "waiting", { variant: "background", lookTitleColor: "neutral" }),
        testNode("Hero", "pictured", {
          variant: "background",
          image: { mediaId: "loaves" },
          lookTitleColor: "neutral",
        }),
      ),
    ).toEqual(["bar/lookColor", "waiting/lookTitleColor"]);
  });

  it("measures a Hero's Text colour on its overlay's own colour, but not over a picture (#3076)", () => {
    const hero = (id: string, props: object = {}) =>
      testNode("Hero", id, { variant: "background", lookColor: "neutral", ...props });
    expect(
      found(
        hero("waiting"),
        hero("read", { lookColor: "neutral-content" }),
        hero("pictured", { image: { mediaId: "loaves" } }),
      ),
    ).toEqual(["waiting/lookColor"]);
  });

  it("measures text in a Footer column on the Footer's surface", () => {
    const { passing } = themeWithLightAccent();
    // The second surface as dark as text on the page: only what's on it can't be read.
    const theme = {
      ...passing,
      colors: { ...passing.colors, "base-200": passing.colors["base-content"] },
    };
    const site = testSite([], { theme });
    site.layout.footer = [
      testNode("Footer", "footer", {
        columns: [
          testNode("FooterColumn", "column", {
            content: [testNode("Text", "text", { lookColor: "base-content" })],
          }),
        ],
      }),
    ];
    expect(
      findIn(contrastRule, site).flatMap(({ place }) =>
        place.kind === "element" ? [place.nodeId] : [],
      ),
    ).toEqual(["text"]);
  });
});

describe("contrast on a stripe, a card and what shows through (#3026)", () => {
  /** A theme whose second surface is dark, where Text can't be read, in the rhythm and card style. */
  function dark(
    rhythm: ThemeTokens["sections"]["rhythm"],
    style: ThemeTokens["cards"]["style"] = "flat",
  ): ThemeTokens {
    const { passing } = themeWithLightAccent();
    return {
      ...passing,
      sections: { rhythm },
      cards: { ...passing.cards, style },
      colors: { ...passing.colors, "base-200": passing.colors["base-content"] },
    };
  }
  const TITLE = { lookTitleColor: "base-content" };
  const story = (id: string, props: Readonly<Record<string, unknown>> = {}) =>
    testNode("TextSection", id, { ...TITLE, ...props });
  const idsIn = (site: ReturnType<typeof testSite>) => [
    ...new Set(
      findIn(contrastRule, site).flatMap(({ place }) =>
        place.kind === "element" ? [place.nodeId] : [],
      ),
    ),
  ];
  const found = (theme: ThemeTokens, ...nodes: NodeDoc[]) => idsIn(testSite(nodes, { theme }));

  it("measures every second section on the theme's stripe, counting those a visitor sees", () => {
    const page = () => [
      story("one"),
      story("off", { hidden: true }),
      story("two"),
      story("three"),
      story("own", { lookBackground: "base-100" }),
    ];
    expect(found(dark("alternating"), ...page())).toEqual(["two"]);
    expect(found(dark("plain"), ...page())).toEqual([]);
  });

  it("measures a shared section where it's hardest to read, of all the pages that have it", () => {
    const copy = (id: string) => testNode(SHARED_COPY_TYPE, id, { sharedSectionId: "hours" });
    const first = (id: string) => testNode("Section", id);
    const withShared = (home: NodeDoc[], about: NodeDoc[] = []) => {
      const site = testSite(home, { theme: dark("alternating") });
      const page = site.pages[site.homePageId];
      if (page === undefined) throw new Error("No home page");
      const id = "about" as PageId;
      return {
        ...site,
        pages: { ...site.pages, [id]: { ...page, id, doc: { ...page.doc, content: about } } },
        sharedSections: {
          hours: { id: "hours" as SharedSectionId, name: "Hours", section: story("shared") },
        },
      };
    };
    expect(idsIn(withShared([copy("a")]))).toEqual([]);
    expect(idsIn(withShared([first("one"), copy("a")]))).toEqual(["shared"]);
    // Twice on one page, each on another colour.
    expect(idsIn(withShared([copy("a"), copy("b")]))).toEqual(["shared"]);
    // On a stripe on one page alone, whichever comes first.
    expect(idsIn(withShared([first("one"), copy("a")], [copy("b")]))).toEqual(["shared"]);
    expect(idsIn(withShared([copy("a")], [first("one"), copy("b")]))).toEqual(["shared"]);
  });

  it("measures a plain card's text on the card, whatever the section's Background", () => {
    const row = (props: Readonly<Record<string, unknown>> = {}) =>
      testNode("Features", "row", {
        ...props,
        items: [
          testNode("Feature", "card", { text: '<p><span class="text-primary">Fresh</span></p>' }),
        ],
      });
    expect(found(dark("plain"), row())).toEqual(["card"]);
    expect(found(dark("plain"), row({ lookBackground: "base-100" }))).toEqual(["card"]);
    // Outlined, a card shows the page; in the list layout, there is none.
    expect(found(dark("plain", "outlined"), row())).toEqual([]);
    expect(found(dark("plain"), row({ variant: "list" }))).toEqual([]);
  });

  it("measures text on what shows through a see-through Background", () => {
    const { passing } = themeWithLightAccent();
    const faint = { lookBackground: "[#000000]/10" };
    // The page shows through, which its text reads on, not the black it was measured on.
    expect(found(passing, story("faint", faint))).toEqual([]);
    expect(found(passing, story("strong", { lookBackground: "[#000000]/90" }))).toEqual(["strong"]);
    const on = (lookBackground: string) =>
      testNode("Section", "on", {
        lookBackground,
        content: [testNode("Text", "text", { ...faint, lookColor: "base-content" })],
      });
    expect(found(passing, on("base-100"))).toEqual([]);
    expect(found(passing, on("[#000000]"))).toEqual(["text"]);
  });
});

describe("text on a colour someone chose (#2980)", () => {
  const studio = themePreset("studio");
  if (studio === undefined) throw new Error("no studio preset");
  /** The rows for `nodes`, without the theme's own pairs. */
  const rows = (nodes: NodeDoc[], theme: ThemeTokens = studio) =>
    findIn(contrastRule, testSite(nodes, { theme })).filter(({ place }) => place.kind !== "theme");
  const section = (props: Readonly<Record<string, unknown>>, ...content: NodeDoc[]) =>
    testNode("Section", "section", { ...props, content });
  const text = (id: string, props: Readonly<Record<string, unknown>> = {}) =>
    testNode("Text", id, { text: "<p>Fresh every morning</p>", ...props });
  const FAR_APART = {
    lookGradientDirection: "toRight",
    lookGradientFrom: "[#000000]",
    lookGradientTo: "[#ffffff]",
  };

  it("has one row for a gradient no text reads on, however many texts are on it", () => {
    const heading = testNode("Heading", "heading", { text: "Our bread" });
    expect(rows([section(FAR_APART, heading, text("one"), text("two"))])).toEqual([
      {
        key: expect.stringMatching(/\/section\/lookGradientTo\/behind$/),
        place: expect.objectContaining({ kind: "element", nodeId: "section" }),
        values: expect.objectContaining({ how: "behind", on: "gradient", required: 4.5 }),
      },
    ]);
    // Nothing without text on it, in a hidden element, or on a gradient that reads.
    expect(rows([section(FAR_APART)])).toEqual([]);
    expect(rows([section(FAR_APART, text("one", { hidden: true }))])).toEqual([]);
    const near = { ...FAR_APART, lookGradientTo: "[#222222]" };
    expect(rows([section(near, text("one"))])).toEqual([]);
  });

  it("holds an Icon that follows it to what a drawing needs, and says it's one (#3009)", () => {
    const white = { lookBackground: "[#000000]", lookColor: "[#ffffff]" };
    const icon = (lookBackground: string) => testNode("Icon", "icon", { lookBackground });
    // White on it is 3.45:1.
    expect(rows([section(white, icon("[#8a8a8a]"))])).toEqual([]);
    const [row, ...more] = rows([section(white, icon("[#bbbbbb]"))]);
    expect(more).toEqual([]);
    expect(row).toMatchObject({
      place: { nodeId: "icon" },
      values: { how: "behind", required: 3, drawn: "graphic" },
    });
    // On a surface of the page it's in Brand, which reads there, whatever the text's colour is.
    expect(rows([section(white, icon("base-100"))])).toEqual([]);
  });

  it("measures a gradient that the look of every item of its kind has", () => {
    const [row, ...more] = rows([section({}, text("one"))], {
      ...studio,
      looks: { Section: FAR_APART },
    });
    expect(more).toEqual([]);
    expect(row).toMatchObject({ place: { nodeId: "section" }, values: { on: "gradient" } });
  });

  it("has one row for a chosen Text colour that a Background further in makes hard to read", () => {
    const white = { lookBackground: "[#000000]", lookColor: "[#ffffff]" };
    const [row, ...more] = rows([section(white, text("pale", { lookBackground: "[#eeeeee]" }))]);
    expect(more).toEqual([]);
    expect(row).toMatchObject({ place: { nodeId: "pale" }, values: { how: "behind" } });
    expect(row?.values).not.toHaveProperty("on");
  });

  it("measures a chosen Text colour on the colour when hovered, which it never did", () => {
    const white = { lookBackground: "[#000000]", lookColor: "[#ffffff]" };
    expect(rows([section({ ...white, lookHoverColor: "[#eeeeee]" }, text("one"))])).toEqual([
      expect.objectContaining({ values: expect.objectContaining({ how: "hovered" }) }),
    ]);
    expect(rows([section({ ...white, lookHoverColor: "[#222222]" }, text("one"))])).toEqual([]);
  });

  it("measures it on the stripe a section is on, where that shows through (#3017)", () => {
    const theme = {
      ...studio,
      sections: { rhythm: "alternating" as const },
      colors: { ...studio.colors, "base-200": { l: 0.2, c: 0, h: 0 } },
    };
    const own = {
      lookBackground: "[#000000]",
      lookColor: "[#ffffff]",
      lookHoverColor: "primary/10",
    };
    const faint = (id: string) =>
      testNode("Section", `${id}-section`, { content: [text(id, own)] });
    // White, hovered: lost on the page's own white, and read on the second section's dark stripe.
    expect(rows([faint("one"), faint("two")], theme).map(({ place }) => place)).toEqual([
      expect.objectContaining({ nodeId: "one" }),
    ]);
  });

  it("measures a shared section in its even places and its odd ones, whichever comes first (#3017)", () => {
    const theme = {
      ...studio,
      sections: { rhythm: "alternating" as const },
      colors: { ...studio.colors, "base-200": { l: 0.2, c: 0, h: 0 } },
    };
    const white = { lookColor: "[#ffffff]", lookHoverColor: "primary/10" };
    const shared = testNode("Section", "shared", {
      content: [
        testNode("Columns", "columns", {
          columns: [
            testNode("Column", "column", {
              content: [text("one", { ...white, lookBackground: "[#000000]" })],
            }),
          ],
        }),
      ],
    });
    const hours = "hours" as SharedSectionId;
    const copy = testNode(SHARED_COPY_TYPE, "copy", { sharedSectionId: hours });
    const pages = { odd: [copy], even: [testNode("Section", "first"), copy] };
    const found = (...contents: NodeDoc[][]) => {
      const [home = [], about = []] = contents;
      const site = testSite(home, { theme });
      const page = site.pages[site.homePageId];
      if (page === undefined) throw new Error("No home page");
      const id = "about" as PageId;
      return findIn(contrastRule, {
        ...site,
        pages: { ...site.pages, [id]: { ...page, id, doc: { ...page.doc, content: about } } },
        sharedSections: {
          [hours]: { id: hours, name: "Hours", section: shared },
        },
      }).filter(({ place }) => place.kind !== "theme").length;
    };
    // White, hovered: read on the dark stripe, and lost on the page's own white.
    expect(found(pages.even, pages.even)).toBe(0);
    expect(found(pages.odd, pages.odd)).toBe(1);
    expect(found(pages.even, pages.odd)).toBe(1);
    expect(found(pages.odd, pages.even)).toBe(1);
  });

  it("keeps nothing from one check to the next: what's round an element may change (#3017)", () => {
    // The Columns and what's in them are the same objects each time, as an edit leaves them.
    const inside = testNode("Columns", "columns", {
      columns: [
        testNode("Column", "column", {
          content: [text("one", { lookColor: "[#ffffff]", lookBackground: "secondary/10" })],
        }),
      ],
    });
    const on = (lookBackground: string) => rows([section({ lookBackground }, inside)]).length;
    expect([on("[#000000]"), on("[#ffffff]"), on("[#000000]")]).toEqual([0, 1, 0]);
    // Nor of the theme's colours.
    const dark = { ...studio, colors: { ...studio.colors, "base-100": { l: 0.1, c: 0, h: 0 } } };
    const nodes = [testNode("Section", "plain", { content: [inside] })];
    expect([rows(nodes, dark).length, rows(nodes).length, rows(nodes, dark).length]).toEqual([
      0, 1, 0,
    ]);
  });

  it("suggests a theme colour that reads on a whole gradient, where one does", () => {
    const white = { lookBackground: "[#000000]", lookColor: "[#ffffff]" };
    const pale = { ...FAR_APART, lookGradientFrom: "[#eeeeee]", lookGradientTo: "[#dddddd]" };
    const suggested = (props: Readonly<Record<string, unknown>>) =>
      rows([section(white, text("one", props))]).map(({ values }) => values?.suggested);
    expect(suggested(pale)).toEqual(["base-content"]);
    expect(suggested(FAR_APART)).toEqual([undefined]);
  });

  it("says once of a section that its Text colour can't be read in its boxes", () => {
    const item = (id: string) =>
      testNode("AccordionItem", id, { title: "When?", text: "<p>Now.</p>" });
    const questions = testNode("Accordion", "questions", { items: [item("a"), item("b")] });
    const on = (lookBackground: string) =>
      rows([section({ lookBackground, lookColor: "[#ffffff]" }, questions)]);
    expect(on("[#000000]")).toEqual([
      expect.objectContaining({
        place: expect.objectContaining({ nodeId: "section" }),
        values: expect.objectContaining({ how: "inBox" }),
      }),
    ]);
    // Where it can't be read on the section either, that's the one row.
    const [row, ...more] = on("[#eeeeee]");
    expect(more).toEqual([]);
    expect(row?.values).toHaveProperty("foreground", "[#ffffff]");
  });

  it("names the Background that's nearer the text, where one behind it changes when hovered (#3017)", () => {
    const hovered = { lookHoverColor: "primary/10" };
    const seeThrough = {
      ...FAR_APART,
      lookGradientFrom: "[#000000]/90",
      lookGradientTo: "[#ffffff]/90",
    };
    // Another colour for the section when it's hovered wouldn't help.
    expect(rows([section(hovered, text("one", seeThrough))])).toEqual([
      expect.objectContaining({
        place: expect.objectContaining({ nodeId: "one" }),
        values: expect.objectContaining({ how: "behind" }),
      }),
    ]);
    // It would where the text reads until then: a chosen one, on the element's own faint Background.
    const chosen = text("one", { lookColor: "[#000000]", lookBackground: "[#ffffff]/20" });
    const [row, ...more] = rows([section({ lookHoverColor: "[#111111]" }, chosen)]);
    expect(more).toEqual([]);
    expect(row).toMatchObject({ place: { nodeId: "section" }, values: { how: "hovered" } });
  });

  it("finds nothing on a Background whose text the theme sees to, in any theme (#3017)", () => {
    const BACKGROUNDS = [
      ...["primary/50", "accent-300/80", "[#777777]", "neutral/20"],
      // Whose text just reads as a screen draws it, and just doesn't by the theme's own figures.
      ...["accent-400/80", "accent-950/60", "error/70", "secondary/70", "primary-950/50"],
    ];
    for (const { preset } of THEME_PRESETS) {
      const theme = themePreset(preset);
      if (theme === undefined) throw new Error(`no ${preset} preset`);
      const nodes = ["colors", "inverse"].flatMap((colors) =>
        BACKGROUNDS.map((lookBackground, at) =>
          testNode("Section", `${colors}-${at}`, {
            colors: colors === "colors" ? "page" : "inverse",
            lookBackground,
            content: [text(`${colors}-text-${at}`), text(`${colors}-on-${at}`, { lookBackground })],
          }),
        ),
      );
      expect(rows(nodes, theme), preset).toEqual([]);
    }
  });
});
