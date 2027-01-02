import type { NodeDoc } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { CATALOGUE } from "./catalogue-data.js";
import { siteNode as node } from "./component-test-kit.test-helper.js";
import { countedSections, isEvenSection } from "./counted-sections.js";
import { drawnOn, isMainMark, takesTint, textDownTo } from "./text-around.js";

// The one answer to what is behind a text and what colour it is there (#3026), as the Edit panel and
// Site Check ask it. That it's what a page draws, for every kind, is e2e/export/text-there.spec.ts's.

type Props = Readonly<Record<string, unknown>>;

/** The text in the last of `nodes`, by the catalogue; the first is an even section if `even`. */
const down = (nodes: readonly NodeDoc[], even = false) =>
  textDownTo(nodes, {
    componentOf: (type) => CATALOGUE[type],
    valuesOf: ({ props }) => props,
    even,
  });
const section = (props: Props = {}) => node("Section", props);
const text = (props: Props = {}) => node("Text", props);
const PAGE = { text: "base-content", on: "base-100", by: "frame" };
const BRAND = { lookBackground: "primary" };
const picture = (props: Props = {}) => ({ backgroundImage: { mediaId: "shop" }, ...props });

describe("textDownTo", () => {
  it("is the page's text on the page, in the page's colours or a Reversed section's", () => {
    expect(down([])).toMatchObject({ palette: "colors", rest: PAGE });
    expect(down([section(), text()])).toMatchObject({ palette: "colors", rest: PAGE });
    expect(down([section({ colors: "inverse" }), text()])).toMatchObject({
      palette: "inverse",
      rest: PAGE,
    });
  });

  it("is what the nearest Background and Text colour give, from the section down", () => {
    const onBrand = { text: "primary-content", on: "primary", by: "background" };
    expect(down([section(BRAND), text()]).rest).toEqual(onBrand);
    expect(down([section(), text(BRAND)]).rest).toEqual(onBrand);
    expect(down([section(BRAND), text({ lookBackground: "base-200" })]).rest).toEqual({
      text: "base-content",
      on: "base-200",
      by: "background",
    });
    expect(down([section({ ...BRAND, lookColor: "accent" }), text()]).rest.text).toBe("accent");
    expect(down([section({ lookBackground: "own-sky" }), text()]).rest.text).toBe("on-own-sky");
    // All that shows through a faint one.
    expect(down([section(BRAND), text({ lookBackground: "accent/20" })]).rest).toEqual({
      text: "on-accent-o20--from--primary-content--over--primary",
      on: "accent/20",
      from: "primary-content",
      behind: { on: "primary" },
      by: "background",
    });
  });

  it("is a layout's own band, with its text, until a Background covers it", () => {
    const banner = (props: Props = {}) =>
      down([node("CallToAction", { variant: "banner", colors: "page", ...props })]).rest;
    expect(banner()).toEqual({ text: "neutral-content", on: "neutral", by: "frame" });
    expect(banner(BRAND)).toMatchObject({ text: "primary-content", on: "primary" });
    expect(banner({ colors: "inverse" })).toEqual(PAGE);
    // Over a picture its text stays the band's, whatever the overlay's colour.
    expect(banner(picture({ overlayColor: "base" })).text).toBe("neutral-content");
  });

  it("is a picture under its overlay, as see-through as that is, and covers the Background", () => {
    const over = (props: Props) => down([section({ ...BRAND, ...picture(props) }), text()]).rest;
    expect(over({ overlay: "20", overlayColor: "base" })).toEqual({
      text: "base-content",
      on: "base-100/20",
      behind: "picture",
      by: "picture",
    });
    expect(over({ overlayColor: "neutral" })).toMatchObject({
      text: "neutral-content",
      on: "neutral/60",
    });
  });

  it("is a Hero's overlay over its own colours where the layout for a picture has none", () => {
    const hero = (props: Props) =>
      down([
        node("Hero", { variant: "background", overlay: "60", overlayColor: "neutral", ...props }),
      ]).rest;
    // Neutral over Neutral is Neutral.
    expect(hero({})).toEqual({ text: "neutral-content", on: "neutral", by: "picture" });
    // All that's seen is known, so the theme sees to the text (#3017).
    expect(hero(BRAND)).toEqual({
      text: "on-neutral-o60--from--neutral-content--over--primary",
      on: "neutral/60",
      from: "neutral-content",
      behind: { on: "primary" },
      by: "picture",
    });
    expect(hero({ ...BRAND, overlay: "0" })).toMatchObject({
      text: "on-primary--from--neutral-content",
      on: "primary",
    });
    expect(hero({ overlayColor: "base" })).toMatchObject({ text: "base-content" });
    // Over a gradient that only starts in its colour, it shows.
    const from = (lookGradientFrom: string, lookGradientTo: string, props: Props = {}) =>
      hero({ lookGradientDirection: "toRight", lookGradientFrom, lookGradientTo, ...props });
    expect(from("neutral", "base-100")).toMatchObject({
      text: "on-neutral-o60--from--neutral-content--over--neutral--base-100",
      behind: { on: "neutral", to: "base-100" },
    });
    expect(from("base-100", "neutral", { overlay: "80", overlayColor: "base" })).toMatchObject({
      text: "on-base-100-o80--from--base-content--over--base-100--neutral",
      behind: { on: "base-100", to: "neutral" },
    });
    // A chosen Text colour wins, and so does the overlay's text once there's a picture.
    expect(hero({ ...BRAND, lookColor: "accent" }).text).toBe("accent");
    expect(hero({ ...BRAND, image: { mediaId: "shop" } }).text).toBe("neutral-content");
    // Hovered, its Background is that one, still under the overlay.
    const hovered = down([node("Hero", { variant: "background", lookHoverColor: "accent" })]);
    expect(hovered.hovered.behind).toEqual({ on: "accent" });
    expect(hovered.rest.on).toBe("neutral");
    expect(hero({ ...BRAND, image: { mediaId: "shop" } })).toMatchObject({ behind: "picture" });
  });

  it("is a card or a question's box, in the page's text, but for a Text colour round it", () => {
    const card = (variant: string, props: Props = {}, even = false) =>
      down([node("Features", { variant, ...props }), node("Feature")], even).rest;
    const plain = { ...PAGE, surface: "card" };
    expect(card("cards")).toEqual(plain);
    expect(card("cards", BRAND)).toEqual(plain);
    expect(card("cards", { ...BRAND, lookColor: "accent" })).toEqual({ ...plain, text: "accent" });
    expect(card("list", BRAND)).toMatchObject({ text: "primary-content", on: "primary" });
    const question = down([section(BRAND), node("Accordion"), node("AccordionItem")]);
    expect(question.rest).toEqual(PAGE);
  });

  it("is an even section's stripe, unless it's Reversed or has a surface of its own", () => {
    const even = (props: Props) => down([section(props), text()], true).rest;
    expect(even({})).toEqual({ ...PAGE, surface: "stripe" });
    expect(even({ colors: "inverse" })).toEqual(PAGE);
    expect(even({ lookBackground: "base-200" })).not.toHaveProperty("surface");
    expect(down([node("Newsletter")], true).rest).not.toHaveProperty("surface");
    // An element's faint Background shows it.
    expect(down([section(), text({ lookBackground: "accent/20" })], true).rest.behind).toEqual({
      on: "base-100",
      surface: "stripe",
    });
    // A card in one, whatever the section's Background.
    const card = (props: Props) =>
      down([node("Features", { variant: "cards", ...props }), node("Feature")], true).rest;
    expect(card(BRAND)).toMatchObject({ surface: "stripedCard" });
    expect(card({ colors: "inverse" })).toMatchObject({ surface: "card" });
  });

  it("is the other palette's page on a plan drawn in it", () => {
    const plan = (props: Props) =>
      down([
        node("Pricing", { highlightStyle: "reversed", ...props }),
        node("PricingPlan", { featured: true }),
      ]);
    expect(plan(BRAND)).toMatchObject({ palette: "inverse", rest: PAGE });
    expect(plan({ colors: "inverse" })).toMatchObject({ palette: "colors", rest: PAGE });
  });

  it("leaves out the frame and Appearance of a section in a Footer column, which draws neither", () => {
    const inColumn = down([node("Footer"), node("FooterColumn"), node("Newsletter", BRAND)]);
    expect(inColumn.rest).toEqual({ ...PAGE, on: "base-200" });
  });
});

describe("textDownTo in boxes that each have a colour for when they're hovered (#3078)", () => {
  const hovers = (lookHoverColor: string) => node("Columns", { lookHoverColor });
  const shop = section({ lookHoverColor: "primary" });
  /** What's behind a text in `nodes` while the first is hovered, then the first two. */
  const partly = (...nodes: NodeDoc[]) => down([...nodes, text()]).partly?.map(({ on }) => on.on);

  it("is each box's own colour while those further in are at rest", () => {
    expect(partly(shop)).toBeUndefined();
    expect(partly(shop, hovers("accent"))).toEqual(["primary"]);
    expect(partly(shop, hovers("accent"), hovers("neutral"))).toEqual(["primary", "accent"]);
  });

  it("counts one hovered on another device alone, as the stylesheet does (#3031)", () => {
    const onPhones = (mobile: string) => ({ $responsive: { desktop: "theme", mobile } });
    const box = node("Columns", { lookHoverColor: onPhones("accent/20") });
    expect(partly(shop, box)).toEqual(["primary"]);
    expect(partly(shop, box, hovers("neutral"))).toEqual(["primary", "primary"]);
    expect(partly(section({ lookHoverColor: onPhones("primary") }), hovers("accent"))).toEqual([
      "base-100",
    ]);
    // So a text on a see-through Background in it has the class for the section alone hovered.
    const { rest } = drawnOn({ lookBackground: "secondary/20" }, down([shop, box]), "desktop");
    expect(rest).toContain("wf-partly-hovered-1:");
  });

  it("counts what's hovered round something that covers it", () => {
    // A question's box, whatever its section's colour: what's in it changes with the boxes there alone.
    const nodes = [
      shop,
      node("Accordion"),
      node("AccordionItem"),
      hovers("accent"),
      hovers("neutral"),
    ];
    expect(partly(...nodes)).toEqual(["base-100", "accent"]);
  });

  it("keeps a main mark and a List's tint off a colour that only such a state has", () => {
    const around = down([shop, hovers("base-200")]);
    expect([around.rest.on, around.hovered.on]).toEqual(["base-100", "base-200"]);
    expect(isMainMark({}, around, "desktop")).toEqual({ rest: false, hovered: false });
    expect(takesTint(around)).toBe(false);
    const onPage = down([section({ lookHoverColor: "base-200" }), hovers("base-100")]);
    expect(isMainMark({}, onPage, "desktop")).toEqual({ rest: true, hovered: true });
    expect(takesTint(onPage)).toBe(true);
  });
});

describe("textDownTo, remembering what's in each node for one check (#3017)", () => {
  const SEE_THROUGH = { lookBackground: "[#eeeeee]/60" };
  const faint = section({ lookBackground: "primary/20" });
  const columns = node("Columns", SEE_THROUGH);
  const plain = section();
  const perDevice = section({
    lookBackground: { $responsive: { mobile: "primary", desktop: "primary/20" } },
  });
  const asked = [
    [plain, text(SEE_THROUGH)],
    [perDevice, text(SEE_THROUGH)],
    [faint, text()],
    [faint, text(SEE_THROUGH)],
    [faint, columns, text(SEE_THROUGH)],
    [faint, columns, text()],
    [faint, columns],
    [faint],
  ];
  const facts = {
    componentOf: (type: string) => CATALOGUE[type],
    valuesOf: ({ props }: NodeDoc) => props,
  };

  const kept = () => ({ mobile: new WeakMap(), tablet: new WeakMap(), desktop: new WeakMap() });

  it("answers as it does without, in a striped place and one that isn't, on each device", () => {
    const known = { even: kept(), odd: kept() };
    for (const even of [false, true, false]) {
      for (const nodes of asked) {
        for (const device of ["desktop", "mobile"] as const) {
          expect(textDownTo(nodes, { ...facts, even, known }, device)).toEqual(
            textDownTo(nodes, { ...facts, even }, device),
          );
        }
      }
    }
  });

  it("asks each node that holds others for its values once", () => {
    const known = { even: kept(), odd: kept() };
    const read: string[] = [];
    const valuesOf = (each: NodeDoc) => {
      read.push(each.type);
      return each.props;
    };
    for (let at = 0; at < 5; at++) {
      textDownTo([faint, columns, text()], { ...facts, valuesOf, known });
    }
    const count = (type: string) => read.filter((each) => each === type).length;
    expect(count("Text")).toBeGreaterThanOrEqual(5);
    expect([count("Section"), count("Columns")].every((times) => times < 5)).toBe(true);
  });
});

describe("the sections that count for the theme's stripes", () => {
  it("are those a page has: not one set to Don't publish, nor one this version can't draw", () => {
    const nodes = [
      section({ id: "one" }),
      section({ id: "hidden", hidden: true }),
      { type: "FromANewerVersion", props: { id: "unknown" } },
      section({ id: "two" }),
      section({ id: "three" }),
    ];
    const counted = countedSections(nodes, CATALOGUE);
    expect(counted.map(({ props }) => props.id)).toEqual(["one", "two", "three"]);
    expect(nodes.map((each) => isEvenSection(each, nodes, CATALOGUE))).toEqual([
      false,
      false,
      false,
      true,
      false,
    ]);
  });
});
