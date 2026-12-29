import type { NodeDoc } from "@webforge/model";
import { EDGE_CLASS, ON_GROUND_CLASS } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { textAroundKey } from "./box-text.js";
import { siteLibrary } from "./catalogue/index.js";
import { drawnPage as drawn, siteNode } from "./component-test-kit.test-helper.js";
import { joinedHeaderOf } from "./joined-header.js";
import { joinedButtonClasses } from "./on-ground.js";
import type { RenderContext } from "./schema.js";
import { onEveryDevice } from "./text-around.js";

// Buttons and marks on a Background someone chose (#2979). That each can be read, at rest and
// hovered, in every kind of theme, is e2e/export/box-text.spec.ts's.

type Props = Readonly<Record<string, unknown>>;
let made = 0;
const LINK = { kind: "url", href: "https://example.com/" };
const node = (type: string, props: Props = {}): NodeDoc => {
  made += 1;
  return siteNode(type, { ...props, id: `n${made}` });
};
const section = (props: Props, ...content: NodeDoc[]) =>
  drawn([node("Section", { ...props, content })]);

const BRAND = { lookBackground: "primary" } as const;
const NEUTRAL_PICTURE = {
  backgroundImage: { mediaId: "photo" },
  overlay: "60",
  overlayColor: "neutral",
} as const;
const perDevice = (values: Props) => ({ $responsive: values });

const button = (props: Props = {}) => node("Button", { label: "Book", link: LINK, ...props });
const list = () => node("List", { icon: "check" });

/** A page drawn, or a part of one. */
type Queried = {
  readonly querySelector: (selector: string) => { readonly className: string } | null;
};

/** An SVG's class too, which some DOMs give as an object. */
const classOf = (found: { readonly className: string } | null) => String(found?.className ?? "");

/** What `useOnGround` gave the first `selector`: its classes about the ground, in order. */
const ground = (page: Queried, selector = ".btn") => {
  const found = page.querySelector(selector);
  if (found === null) throw new Error(`Nothing is ${selector}`);
  return found.className
    .split(" ")
    .filter((name) => /wf-(?:on-ground|ink|paper)|outline-color/.test(name));
};
/** The names of the first `selector`'s edge, a filled button's, in each state (#3015). */
const edge = (page: Queried, selector = ".btn") => {
  const names = classOf(page.querySelector(selector)).split(" ");
  const named = names.filter((name) => name.includes("[--wf-edge:"));
  const marks = names.filter((name) => name.endsWith(EDGE_CLASS));
  // On the same devices.
  const onDevice = (name: string) =>
    name.replace(/(?:wf-round-hovered:|hover:)?(?:\[.*|wf-edge)$/, "");
  expect(new Set(marks.map(onDevice))).toEqual(new Set(named.map(onDevice)));
  return named;
};
const icon = (page: Queried, selector = "li svg") =>
  classOf(page.querySelector(selector))
    .split(" ")
    .filter((name) => name.includes("primary"));

const ON_BRAND = [
  ON_GROUND_CLASS,
  "[--wf-ink:var(--color-primary-content)]",
  "[--wf-paper:var(--color-primary)]",
];

describe("a button and a mark straight on a section", () => {
  it("take the text's colour on a Background, and keep Brand on the page's surfaces", () => {
    const on = section(BRAND, button(), list());
    expect(ground(on)).toEqual(ON_BRAND);
    expect(icon(on)).toEqual(["print:text-primary"]);
    for (const own of [
      {},
      { lookBackground: "base-200" },
      { lookBackground: "base-300/50" },
      { lookBackground: "base-200/80" },
      {
        lookGradientDirection: "toRight",
        lookGradientFrom: "base-100",
        lookGradientTo: "base-300",
      },
      { lookColor: "accent" },
    ]) {
      const page = section(own, button(), list());
      expect(ground(page), JSON.stringify(own)).toEqual([]);
      expect(icon(page), JSON.stringify(own)).toEqual(["text-primary"]);
    }
  });

  it("do over a picture with a Neutral overlay, which covers its Background", () => {
    const page = section({ ...NEUTRAL_PICTURE, ...BRAND }, button(), list());
    expect(ground(page)).toEqual([
      ON_GROUND_CLASS,
      "[--wf-ink:var(--color-neutral-content)]",
      "[--wf-paper:var(--color-neutral)]",
    ]);
    expect(icon(page)).toEqual(["print:text-primary"]);
  });

  it("do over a picture with a Page overlay too, whatever shows through it (#3026)", () => {
    for (const overlay of ["0", "20", "80"]) {
      const page = section({ ...NEUTRAL_PICTURE, overlay, overlayColor: "base" }, button(), list());
      expect(ground(page), overlay).toEqual([
        ON_GROUND_CLASS,
        "[--wf-ink:var(--color-base-content)]",
        "[--wf-paper:var(--color-base-100)]",
      ]);
      expect(icon(page), overlay).toEqual(["print:text-primary"]);
    }
  });

  it("have a label in the overlay's colour over a picture, in a Text colour chosen there (#3026)", () => {
    const page = section({ ...NEUTRAL_PICTURE, overlay: "60", lookColor: "accent" }, button());
    expect(ground(page)).toContain("[--wf-paper:var(--color-neutral)]");
  });

  it("do on a see-through one, where Brand fails long before the text does", () => {
    const page = section({ lookBackground: "primary/10" }, button(), list());
    expect(ground(page).slice(1)).toEqual([
      "[--wf-ink:var(--wf-on-primary-o10--from--base-content--over--base-100)]",
      // What reads on that, which only the theme knows (#3017).
      "[--wf-paper:var(--wf-label-on-primary-o10--from--base-content--over--base-100)]",
    ]);
    expect(icon(page)).toEqual(["print:text-primary"]);
  });

  it("do on each device that has one alone", () => {
    const lookBackground = perDevice({ mobile: "primary", desktop: "default" });
    const page = section({ lookBackground }, button(), list());
    expect(ground(page)).toEqual(ON_BRAND.map((name) => `max-md:${name}`));
    expect(icon(page)).toEqual(["md:text-primary", "print:text-primary"]);
  });

  it("allow for a Background when hovered, whose colours a button takes with the pointer on it", () => {
    const page = section({ lookHoverColor: "primary" }, button(), list());
    expect(ground(page)).toEqual([
      ON_GROUND_CLASS,
      "[--wf-ink:var(--color-base-content)]",
      "[--wf-paper:var(--color-base-100)]",
      "hover:[--wf-ink:var(--color-primary-content)]",
      "hover:[--wf-paper:var(--color-primary)]",
    ]);
    expect(icon(page)).toEqual(["print:text-primary"]);
  });

  it("has a device's prefix on its hovered colours where it has one on those at rest", () => {
    // So they're only where the Background they go with is, as the ones at rest are.
    const lookBackground = perDevice({ mobile: "default", desktop: "accent" });
    const page = section({ lookBackground, lookHoverColor: "primary" }, button());
    const added = ground(page);
    expect(added).toContain("md:[--wf-ink:var(--color-accent-content)]");
    expect(added).toContain("md:hover:[--wf-ink:var(--color-primary-content)]");
    expect(added.filter((name) => !/^(?:max-)?md:/.test(name))).toEqual([]);
  });

  it("follow a Text colour chosen there, whatever kind of colour it is", () => {
    const inks: Readonly<Record<string, string>> = {
      accent: "var(--color-accent)",
      "accent-300/80": "var(--wf-color-accent-300)",
      "own-sky": "var(--wf-color-own-sky)",
      "[#ffee00]": "#ffee00",
    };
    for (const [lookColor, ink] of Object.entries(inks)) {
      const page = section({ ...BRAND, lookColor }, button());
      expect(ground(page).slice(1), lookColor).toEqual([
        `[--wf-ink:${ink}]`,
        "[--wf-paper:var(--color-primary)]",
      ]);
    }
    // On a colour of the person's own, a label in it is that colour as it's drawn there.
    const own = section({ lookBackground: "own-sky", lookColor: "[#000000]" }, button());
    expect(ground(own)[2]).toBe("[--wf-paper:var(--wf-ground-own-sky)]");
    const faint = section({ lookBackground: "primary/20", lookColor: "[#000000]" }, button());
    expect(ground(faint)[2]).toBe("[--wf-paper:var(--color-base-100)]");
  });

  it("have a label in what shows through a faint Background, where the text goes with that", () => {
    // The page's surface can be the text's own colour there, and the hovered label couldn't be seen.
    const labelOver = (behind: Props, lookBackground = "base-200/20") =>
      ground(section(behind, node("Form", { lookBackground })), "button.btn")[2];
    expect(labelOver({ lookBackground: "primary-300" })).toBe(
      "[--wf-paper:var(--wf-label-on-base-200-o20--over--primary-300)]",
    );
    expect(
      labelOver({
        lookGradientDirection: "toRight",
        lookGradientFrom: "primary-200",
        lookGradientTo: "accent-200",
      }),
    ).toBe("[--wf-paper:var(--wf-label-on-base-200-o20--over--primary-200--accent-200)]");
    expect(labelOver({ ...BRAND, lookColor: "[#ffffff]" })).toBe(
      "[--wf-paper:var(--color-primary)]",
    );
  });

  it("follow a text colour worked out for a Background the theme has none for (#2974)", () => {
    const joined = (text: string, on: string) => {
      const texts = { text, on, by: "background" } as const;
      const around = onEveryDevice({
        colour: "background",
        chosen: false,
        under: { rest: "base-content", hovered: "base-content" },
        rest: texts,
        hovered: texts,
      });
      return joinedButtonClasses({ around: textAroundKey(around) })
        .replaceAll("not-in-data-scrolled:", "")
        .split(" ")
        .slice(1, 3);
    };
    expect(joined("on-primary-300", "primary-300")).toEqual([
      "[--wf-ink:var(--wf-on-primary-300)]",
      "[--wf-paper:var(--wf-color-primary-300)]",
    ]);
    // Its name ends as a theme's pair does, but it isn't one.
    expect(joined("on-base-content", "base-content")).toEqual([
      "[--wf-ink:var(--wf-on-base-content)]",
      "[--wf-paper:var(--color-base-content)]",
    ]);
  });

  it("go by the nearest Background, of an element's own or its section's", () => {
    const inside = (lookBackground: string) =>
      icon(section(BRAND, node("List", { icon: "check", lookBackground })));
    expect(inside("base-100")).toEqual(["text-primary"]);
    // The section's shows through these.
    expect(inside("base-100/20")).toEqual(["print:text-primary"]);
    expect(inside("base-100/80")).toEqual(["print:text-primary"]);
  });

  it("are Brand on a see-through surface only where the page's own is all that's behind it", () => {
    const own = (props: Props, lookBackground: string) =>
      icon(section(props, node("List", { icon: "check", lookBackground })));
    const gradient = { lookGradientDirection: "toRight" };
    for (const surface of ["base-200/80", "base-200/20"]) {
      for (const behind of [
        BRAND,
        NEUTRAL_PICTURE,
        gradient,
        { lookBackground: "accent/80" },
        { colors: "inverse", lookBackground: "base-300/80" },
      ]) {
        expect(own(behind, surface), `${surface} on ${JSON.stringify(behind)}`).toEqual([
          "print:text-primary",
        ]);
      }
      for (const behind of [{}, { colors: "inverse" }, { lookBackground: "base-300/80" }]) {
        expect(own(behind, surface), `${surface} on ${JSON.stringify(behind)}`).toEqual([
          "text-primary",
        ]);
      }
      // A Reversed section's own shows the page, in its own colours, through it.
      const reversed = section({ colors: "inverse", lookBackground: surface }, button(), list());
      const name = surface.replace("/", "-o");
      expect(ground(reversed), surface).toEqual([
        ON_GROUND_CLASS,
        `[--wf-ink:var(--wf-on-${name}--from--base-content--over--other)]`,
        `[--wf-paper:var(--wf-label-on-${name}--from--base-content--over--other)]`,
      ]);
      expect(icon(reversed), surface).toEqual(["print:text-primary"]);
    }
  });

  it("go by both ends of a gradient, and by one too faint for the text to follow", () => {
    const ends = (from: string, to: string) => ({
      lookGradientDirection: "toRight",
      lookGradientFrom: from,
      lookGradientTo: to,
    });
    const page = section(ends("base-100", "primary-300"), button(), list());
    expect(ground(page)).toEqual([
      ON_GROUND_CLASS,
      "[--wf-ink:var(--wf-on-base-100--primary-300)]",
      "[--wf-paper:var(--color-base-100)]",
    ]);
    expect(icon(page)).toEqual(["print:text-primary"]);
    expect(icon(section(ends("primary/20", "base-100/20"), list()))).toEqual([
      "print:text-primary",
    ]);
  });

  it("leave a Button's own colours alone, but for its focus ring", () => {
    for (const own of [{ lookBackground: "accent" }, { lookColor: "accent" }]) {
      const page = section(BRAND, button({ style: "outline", ...own }));
      expect(ground(page)).toEqual(["[outline-color:var(--color-primary-content)]!"]);
    }
  });

  it("leave them alone over a picture with a Page overlay too, at every strength (#3026)", () => {
    for (const overlay of ["0", "20", "60", "80"]) {
      const over = { ...NEUTRAL_PICTURE, overlay, overlayColor: "base" };
      for (const own of [{ lookBackground: "accent" }, { lookColor: "accent" }]) {
        const page = section(over, button({ style: "outline", ...own }));
        expect(ground(page), overlay).toEqual(["[outline-color:var(--color-base-content)]!"]);
      }
    }
  });

  it("leave a filled button its look over a picture with a Page overlay (#3026)", () => {
    // `wf-on-ground` draws outlined buttons alone: a theme's own, or one someone set so. A filled
    // one has it for its focus ring, and none of the classes that would fill or colour it.
    const page = section(
      { ...NEUTRAL_PICTURE, overlayColor: "base" },
      button({ style: "primary" }),
    );
    const classes = page.querySelector(".btn")?.classList;
    expect(classes?.contains("wf-filled")).toBe(true);
    expect(classes?.contains("btn-outline")).toBe(false);
    expect(
      [...(classes ?? [])].filter((name) => /^(?:hover:)?(?:bg|text|border)-/.test(name)),
    ).toEqual([]);
  });
});

describe("an Icon (#3009)", () => {
  /** Its drawing's classes but for its size: its colour, and its own Background's. */
  const drawnIn = (around: Props, own: Props = {}) =>
    classOf(section(around, node("Icon", own)).querySelector("svg")).replace("size-8 ", "");
  const ON_SECTION = "--from--base-content--over--section";

  it("starts as Same as theme: Brand on the page's surfaces, and the text's colour elsewhere", () => {
    for (const around of [{}, { lookBackground: "base-200" }, { lookColor: "accent" }]) {
      expect(drawnIn(around), JSON.stringify(around)).toBe("text-primary");
    }
    for (const around of [BRAND, NEUTRAL_PICTURE, { lookHoverColor: "primary" }]) {
      expect(drawnIn(around), JSON.stringify(around)).toBe("print:text-primary");
    }
    const lookBackground = perDevice({ mobile: "primary", desktop: "default" });
    expect(drawnIn({ lookBackground })).toBe("md:text-primary print:text-primary");
  });

  it("keeps the colour stored on one before, on any Background", () => {
    const colours = {
      primary: "text-primary",
      default: "",
      accent: "text-accent",
      "primary-300/80": "text-primary-300/80",
      "own-sky": "text-own-sky",
      "[#1f6feb]": "text-[#1f6feb]",
    };
    for (const [color, own] of Object.entries(colours)) {
      for (const around of [{}, BRAND, NEUTRAL_PICTURE, { lookHoverColor: "primary" }]) {
        const given = drawnIn(around, { color }).replace("size-8", "");
        expect(given, `${color} on ${JSON.stringify(around)}`).toBe(own);
      }
      // On its own Background, Text alone takes the colour that goes with that.
      expect(drawnIn({}, { color, lookBackground: "accent" }), color).toBe(
        color === "default" ? "bg-accent! text-accent-content!" : `${own} bg-accent!`,
      );
    }
  });

  it("goes by its own Background, with one colour on it and not two", () => {
    const on = (own: Props, around: Props = {}) => drawnIn(around, own);
    expect(on({ lookBackground: "base-200" })).toBe("text-primary bg-base-200!");
    expect(on({ lookBackground: "base-200" }, BRAND)).toBe("text-primary bg-base-200!");
    expect(on(BRAND)).toBe("text-primary-content print:text-primary bg-primary!");
    // The text's colour round it already.
    expect(on(BRAND, BRAND)).toBe("print:text-primary bg-primary!");
    expect(on({ lookBackground: "accent-300" })).toBe(
      "text-(--wf-on-accent-300) print:text-primary bg-accent-300!",
    );
    expect(on({ lookBackground: "primary/20" })).toBe(
      `text-(--wf-on-primary-o20${ON_SECTION}) print:text-primary bg-primary/20!`,
    );
    const phone = perDevice({ mobile: "accent", desktop: "default" });
    expect(on({ lookBackground: phone })).toBe(
      "max-md:text-accent-content md:text-primary print:text-primary max-md:bg-accent!",
    );
  });

  it("goes by one that shows when it's hovered, in Brand until then", () => {
    const on = (own: Props, around: Props = {}) =>
      drawnIn(around, own)
        .split(" ")
        .filter((name) => !name.includes("bg-") && !name.startsWith("print:"));
    expect(on({ lookHoverColor: "accent" })).toEqual(["text-primary", "hover:text-accent-content"]);
    expect(on({ lookBackground: "accent", lookHoverColor: "base-100" })).toEqual([
      "text-accent-content",
      "hover:text-primary",
    ]);
    // The text's colour round it again.
    expect(on({ lookBackground: "accent", lookHoverColor: "primary" }, BRAND)).toEqual([
      "text-accent-content",
      "hover:text-inherit",
    ]);
  });

  it("follows what shows through its Background while its section is hovered", () => {
    const on = (lookBackground: string) =>
      drawnIn({ lookHoverColor: "primary" }, { lookBackground }).split(" ");
    const OVER_BRAND = "--from--primary-content--over--primary)";
    // On the page's surface at rest, but not once Brand shows through.
    expect(on("base-200/50").slice(0, 1)).toEqual([
      `wf-round-hovered:text-(--wf-on-base-200-o50${OVER_BRAND}`,
    ]);
    expect(on("primary/20").slice(0, 2)).toEqual([
      `text-(--wf-on-primary-o20${ON_SECTION})`,
      `wf-round-hovered:text-(--wf-on-primary-o20${OVER_BRAND}`,
    ]);
    expect(on("base-200")).toEqual(["text-primary", "bg-base-200!"]);
  });

  it("takes a Text colour chosen for it, or round it where Brand gives way", () => {
    expect(drawnIn(BRAND, { lookColor: "accent" })).toContain("text-accent!");
    expect(drawnIn({ ...BRAND, lookColor: "accent" })).toBe("print:text-primary");
    expect(drawnIn({ lookColor: "accent" }, BRAND)).toBe("print:text-primary bg-primary!");
  });
});

describe("a Call to action's banner", () => {
  const banner = (props: Props) =>
    ground(drawn([node("CallToAction", { buttonLink: LINK, variant: "banner", ...props })]));

  it("keeps the theme's colours for its dark band, and follows a Background over it", () => {
    expect(banner({})).toEqual([]);
    expect(banner(NEUTRAL_PICTURE)).toEqual([]);
    expect(banner(BRAND)).toEqual(ON_BRAND);
    // The theme's rule goes by the band, which a surface covers too.
    expect(banner({ lookBackground: "base-200" }).slice(1)).toEqual([
      "[--wf-ink:var(--color-base-content)]",
      "[--wf-paper:var(--color-base-100)]",
    ]);
  });

  it("says its own edge wherever a Background covers the band, for the theme's rule to give way (#3015)", () => {
    const marks = (props: Props) => {
      const page = drawn([node("CallToAction", { buttonLink: LINK, variant: "banner", ...props })]);
      return classOf(page.querySelector(".btn"))
        .split(" ")
        .filter((name) => name.endsWith(EDGE_CLASS));
    };
    const onPhone = (mobile: string) => ({
      lookBackground: perDevice({ mobile, desktop: "default" }),
    });
    expect(marks({})).toEqual([]);
    expect(marks(onPhone("accent"))).toEqual([`max-md:${EDGE_CLASS}`]);
    // A page surface, which its buttons can be told from, has none to name.
    expect(marks(onPhone("base-200"))).toEqual([`max-md:${EDGE_CLASS}`]);
    expect(marks({ lookBackground: "base-200" })).toEqual([EDGE_CLASS]);
  });

  it("does with a note under its button too (#1585)", () => {
    expect(banner({ buttonNote: "Open every day" })).toEqual([]);
    expect(banner({ buttonNote: "Open every day", ...BRAND })).toEqual(ON_BRAND);
  });

  it("does under a Page overlay too, where a small note is under the button (#3026)", () => {
    for (const overlay of ["0", "20", "60", "80"]) {
      const over = { ...NEUTRAL_PICTURE, overlayColor: "base", overlay };
      for (const variant of ["banner", "split"]) {
        const noted = banner({ ...over, variant, buttonNote: "Open every day" });
        expect(noted, `${variant} at ${overlay}`).toEqual(banner({ ...over, variant }));
      }
      expect(banner({ ...over, variant: "split", buttonNote: "Open every day" })).toEqual([
        ON_GROUND_CLASS,
        "[--wf-ink:var(--color-base-content)]",
        "[--wf-paper:var(--color-base-100)]",
      ]);
    }
  });

  it("has no such band in Reversed colours", () => {
    expect(banner({ colors: "inverse" })).toEqual([]);
    expect(banner({ colors: "inverse", ...NEUTRAL_PICTURE })[0]).toBe(ON_GROUND_CLASS);
  });
});

describe("a Pricing plan", () => {
  const plans = (props: Props) =>
    drawn([
      node("Pricing", {
        ...props,
        items: [true, false].map((featured) =>
          node("PricingPlan", { featured, icon: "check", link: LINK }),
        ),
      }),
    ]);
  const parts = (props: Props) => {
    const [featured, plain] = plans(props).querySelectorAll(".site-pricing-plan");
    if (featured === undefined || plain === undefined) throw new Error("No plans");
    return { featured, plain };
  };

  it("keeps Brand in a highlighted one, a box, and follows in the others", () => {
    for (const highlightStyle of ["outlined", "reversed"]) {
      const { featured, plain } = parts({ ...BRAND, highlightStyle });
      expect(ground(featured), highlightStyle).toEqual([]);
      expect(icon(featured, "svg"), highlightStyle).toEqual(["text-primary"]);
      expect(ground(plain), highlightStyle).toEqual(ON_BRAND);
      expect(icon(plain, "svg"), highlightStyle).toEqual(["print:text-primary"]);
    }
  });

  it("fades a reversed one's lesser line, as it's on a surface of its own", () => {
    const period = (props: Props) => parts(props).featured.querySelector("p span.text-sm");
    expect(period({ ...BRAND, highlightStyle: "reversed" })?.className).toContain("opacity-80");
  });
});

describe("the Header's button joined to a section (HH-1)", () => {
  const header = node("Header", { background: "section", button: true, buttonLink: LINK });
  const joinedTo = (props: Props) => {
    const joined = joinedHeaderOf(
      { header: [header], content: [node("Section", { ...props, content: [] })] },
      siteLibrary,
    );
    if (joined === undefined) throw new Error("The Header isn't joined");
    const page = drawn([header], {
      joinedHeader: joined,
      navigation: [
        { label: "Book", href: "#", current: false, button: true },
        {
          label: "More",
          current: false,
          children: [{ label: "Call", href: "#", current: false, button: true }],
        },
      ],
    });
    return { joined, page };
  };

  it("follows until the page scrolls, and is Brand in the phone menu and a dropdown", () => {
    const { joined, page } = joinedTo(BRAND);
    const scrolling = ON_BRAND.map((name) => `not-in-data-scrolled:${name}`);
    const row = page.querySelector(".menu-horizontal");
    const menu = page.querySelector(".site-menu");
    if (row === null || menu === null) throw new Error("No menu");
    expect(ground(page, "header > .btn, .site-header-bar > .btn")).toEqual(scrolling);
    expect(ground(row, ":scope > li > .btn")).toEqual(scrolling);
    expect(ground(row, "details .btn")).toEqual([]);
    for (const each of menu.querySelectorAll("ul .btn")) {
      expect(each.className).not.toContain(ON_GROUND_CLASS);
    }
    // The canvas compiles these with the section, as it collects the Header alone.
    expect(joinedButtonClasses(joined).split(" ")).toEqual([
      ...scrolling,
      `not-in-data-scrolled:${EDGE_CLASS}`,
      "not-in-data-scrolled:[--wf-edge:var(--wf-edge-main--at--primary)]",
    ]);
    expect(edge(page, "header > .btn, .site-header-bar > .btn")).toEqual([
      "not-in-data-scrolled:[--wf-edge:var(--wf-edge-main--at--primary)]",
    ]);
  });

  it("isn't hovered with the section", () => {
    const { joined } = joinedTo({ colors: "inverse", lookHoverColor: "primary" });
    expect(joinedButtonClasses(joined)).toBe("");
  });
});

const post: Partial<RenderContext> = {
  item: () => ({ kind: "text", text: "Post" }),
  pageAddress: "https://example.com/post",
};

describe("a button in an element with a Background of its own", () => {
  const PAY = { link: "https://example.com/pay" };

  it.each([
    ["BuyButton", PAY],
    ["ShareButtons", {}],
    ["Newsletter", {}],
  ])("in %s goes by that one, not the section's", (type, props) => {
    const own = (values: Props, around: Props) =>
      ground(
        drawn(
          [node("Section", { ...around, content: [node(type, { ...props, ...values })] })],
          post,
        ),
      );
    expect(own(BRAND, {})).toEqual(ON_BRAND);
    expect(own({ lookBackground: "base-200" }, BRAND)).toEqual([]);
    expect(own({ lookBackground: "accent" }, BRAND)).toContain(
      "[--wf-ink:var(--color-accent-content)]",
    );
  });
});

describe("a Hero's buttons over its own picture", () => {
  const hero = (props: Props) =>
    drawn([
      node("Hero", {
        variant: "background",
        image: { mediaId: "photo" },
        buttonLink: LINK,
        secondButtonLabel: "More",
        secondButtonLink: LINK,
        ...props,
      }),
    ]);
  const buttonsOf = (page: ReturnType<typeof hero>) =>
    [...page.querySelectorAll(".btn")].map(({ className }) => className.split(" "));
  const IN_TEXT = [
    ON_GROUND_CLASS,
    "[--wf-ink:var(--color-base-content)]",
    "[--wf-paper:var(--color-base-100)]",
  ];
  const SIGN_UP = { under: "signup" };

  it("take a Neutral overlay's colours, whatever its Background, a sign-up's too (#1637, #3015)", () => {
    const onNeutral = [
      ON_GROUND_CLASS,
      "[--wf-ink:var(--color-neutral-content)]",
      "[--wf-paper:var(--color-neutral)]",
    ];
    for (const around of [{}, BRAND]) {
      const page = buttonsOf(hero({ overlayColor: "neutral", ...around }));
      expect(page).toHaveLength(2);
      for (const classes of page) expect(classes).toEqual(expect.arrayContaining(onNeutral));
      const signUp = hero({ overlayColor: "neutral", ...SIGN_UP, ...around });
      expect(ground(signUp)).toEqual(onNeutral);
      // Told from Neutral, whatever the picture shows through it.
      expect(edge(signUp)).toEqual(["[--wf-edge:var(--wf-edge-main--at--neutral)]"]);
    }
  });

  it.each(["0", "20", "60", "70", "80"])(
    "take the text's colour under a Page overlay of strength %s, a sign-up's too (#3026)",
    (overlay) => {
      // At 70, the Restaurant template's Hero: the page's colours, and two buttons (#1558).
      for (const colors of ["page", "inverse"]) {
        const over = { overlayColor: "base", overlay, colors };
        const both = buttonsOf(hero(over));
        expect(both).toHaveLength(2);
        for (const classes of both) expect(classes).toEqual(expect.arrayContaining(IN_TEXT));
        expect(ground(hero({ ...over, ...SIGN_UP }))).toEqual(IN_TEXT);
      }
    },
  );

  it.each(["neutral", "base"])(
    "leave a sign-up's required mark in its label's colour, under the %s overlay (#1637)",
    (overlayColor) => {
      for (const overlay of ["0", "20", "60", "70", "80"]) {
        const page = hero({ overlayColor, overlay, ...SIGN_UP });
        expect(page.querySelector("label")).not.toBe(null);
        expect(page.querySelector(".text-error"), overlay).toBe(null);
      }
    },
  );

  it("are on its Background beside the picture", () => {
    expect(ground(hero({ variant: "split", ...SIGN_UP, ...BRAND }))).toEqual(ON_BRAND);
  });
});

describe("a filled button's edge (#3015)", () => {
  const nameOf = (name: string) => `[--wf-edge:var(--wf-edge-${name})]`;
  const on = (around: Props, own: Props = {}) => edge(section(around, button(own)));

  it("is named by its fill and what it's on, on any Background but the page's surfaces", () => {
    expect(on(BRAND)).toEqual([nameOf("main--at--primary")]);
    expect(on(BRAND, { style: "primary" })).toEqual([nameOf("primary--at--primary")]);
    expect(on(BRAND, { style: "secondary" })).toEqual([nameOf("secondary--at--primary")]);
    expect(on(BRAND, { style: "outline" })).toEqual([]);
    expect(on({ lookBackground: "primary-300" })).toEqual([nameOf("main--at--primary-300")]);
    expect(
      on({
        lookGradientDirection: "toRight",
        lookGradientFrom: "primary",
        lookGradientTo: "accent-200",
      }),
    ).toEqual([nameOf("main--at--primary--accent-200")]);
    expect(on({ lookBackground: "primary/80" })).toEqual([
      nameOf("main--at--primary-o80--over--base-100"),
    ]);
    for (const around of [{}, { lookBackground: "base-200" }, { colors: "inverse" }]) {
      expect(on(around), JSON.stringify(around)).toEqual([]);
    }
  });

  it("is told from an overlay's colour over a picture, but not known through another Background", () => {
    expect(on(NEUTRAL_PICTURE)).toEqual([nameOf("main--at--neutral")]);
    expect(on({ ...NEUTRAL_PICTURE, overlayColor: "base" })).toEqual([
      nameOf("main--at--base-100"),
    ]);
    const inside = node("Form", { lookBackground: "primary/80" });
    expect(edge(section(NEUTRAL_PICTURE, inside), "button.btn")).toEqual([]);
  });

  it("goes by each device's own Background", () => {
    const lookBackground = perDevice({ mobile: "primary", tablet: "accent", desktop: "default" });
    expect(on({ lookBackground })).toEqual([
      `max-md:${nameOf("main--at--primary")}`,
      `md:max-lg:${nameOf("main--at--accent")}`,
    ]);
  });

  it("follows a section whose Background changes when hovered, both ways", () => {
    expect(on({ lookHoverColor: "primary" })).toEqual([
      `wf-round-hovered:${nameOf("main--at--primary")}`,
    ]);
    expect(on({ ...BRAND, lookHoverColor: "base-200" })).toEqual([
      nameOf("main--at--primary"),
      "wf-round-hovered:[--wf-edge:initial]",
    ]);
    expect(on({ ...BRAND, lookHoverColor: "accent" })).toEqual([
      nameOf("main--at--primary"),
      `wf-round-hovered:${nameOf("main--at--accent")}`,
    ]);
    // On a tablet and up only.
    const lookHoverColor = perDevice({ mobile: "default", desktop: "accent" });
    expect(on({ ...BRAND, lookHoverColor })).toEqual([
      `max-md:${nameOf("main--at--primary")}`,
      `md:${nameOf("main--at--primary")}`,
      `md:wf-round-hovered:${nameOf("main--at--accent")}`,
    ]);
  });

  it("stays as it is on a Background of its own that doesn't change, in a section that does", () => {
    const form = node("Form", { lookBackground: "primary" });
    const page = section({ lookBackground: "accent", lookHoverColor: "neutral" }, form);
    expect(edge(page, "button.btn")).toEqual([nameOf("main--at--primary")]);
  });

  it("goes by a Button's own Background, gradient or colour when hovered, in place of its style's", () => {
    expect(on(BRAND, { lookBackground: "accent" })).toEqual([nameOf("accent--at--primary")]);
    expect(on(BRAND, { lookBackground: "accent", style: "outline" })).toEqual([
      nameOf("accent--at--primary"),
    ]);
    expect(on(BRAND, { lookBackground: "primary/50" })).toEqual([
      nameOf("primary-o50--over--primary--at--primary"),
    ]);
    expect(
      on(BRAND, {
        lookGradientDirection: "toRight",
        lookGradientFrom: "accent",
        lookGradientTo: "primary",
      }),
    ).toEqual([nameOf("accent--primary--at--primary")]);
    // A see-through gradient alone lies over the fill its style gives it, not over the section's.
    const faint = {
      lookGradientDirection: "toRight",
      lookGradientFrom: "base-100/10",
      lookGradientTo: "base-100/20",
    };
    const over = (fill: string) => nameOf(`base-100-o10--base-100-o20--over--${fill}--at--accent`);
    const accent = { lookBackground: "accent" };
    expect(on(accent, faint)).toEqual([over("primary")]);
    expect(on(accent, { ...faint, style: "secondary" })).toEqual([over("secondary")]);
    // An outlined one has none, and its own Background is under it.
    expect(on(accent, { ...faint, style: "outline" })).toEqual([over("accent")]);
    expect(on(accent, { ...faint, lookBackground: "neutral" })).toEqual([over("neutral")]);
    // It stays as its section is hovered.
    expect(on({ lookHoverColor: "accent" }, faint)).toEqual([
      `wf-round-hovered:${over("primary")}`,
    ]);
    // With the pointer on it.
    expect(on(BRAND, { lookHoverColor: "accent" })).toEqual([
      nameOf("main--at--primary"),
      `hover:${nameOf("accent--at--primary")}`,
    ]);
    // A Text colour alone leaves its fill.
    expect(on(BRAND, { lookColor: "accent" })).toEqual([nameOf("main--at--primary")]);
    // What's round it hovered shows through it, and it's no fill until the pointer is on it.
    expect(
      on({ ...BRAND, lookHoverColor: "accent" }, { style: "outline", lookHoverColor: "neutral" }),
    ).toEqual([`hover:${nameOf("neutral--at--accent")}`]);
  });

  it("is never in place of a border of its own, on the devices that has", () => {
    for (const border of [
      { lookBorder: "none" },
      { lookBorder: "thick" },
      { lookBorderColor: "accent" },
      { lookBorderTop: "thin" },
      { lookBorderStyle: "dashed" },
    ]) {
      expect(on(BRAND, border), JSON.stringify(border)).toEqual([]);
    }
    const none = { lookBorder: "default", lookBorderColor: "theme" };
    expect(on(BRAND, none)).toEqual([nameOf("main--at--primary")]);
    const onPhone = perDevice({ mobile: "thin", desktop: "default" });
    expect(on(BRAND, { lookBorder: onPhone })).toEqual([`md:${nameOf("main--at--primary")}`]);
  });
});

describe("a Button with a colour of its own when hovered", () => {
  const LABEL_AS_INK = "hover:[--wf-paper:var(--wf-ink)]";
  const hovered = (lookHoverColor: unknown, around: Props = BRAND) =>
    ground(section(around, button({ style: "outline", lookHoverColor })));

  it("keeps its label in the text's colour then, as that isn't the fill", () => {
    for (const colour of ["accent/20", "accent-300/80", "own-sky/80", "accent"]) {
      expect(hovered(colour), colour).toEqual([...ON_BRAND, LABEL_AS_INK]);
    }
    expect(hovered("accent/20", { lookHoverColor: "secondary" })).toEqual([
      ON_GROUND_CLASS,
      "[--wf-ink:var(--color-base-content)]",
      "[--wf-paper:var(--color-base-100)]",
      "hover:[--wf-ink:var(--color-secondary-content)]",
      LABEL_AS_INK,
    ]);
  });

  it("has a label for that colour over what's round the button, whatever was chosen there (#3017)", () => {
    const label = (around: Props, own: Props = { lookHoverColor: "accent/20" }) =>
      section(around, button({ style: "outline", ...own }))
        .querySelector(".btn")
        ?.className.match(/\S*text-\(--wf-on-\S+/)?.[0];
    expect(label({})).toBe("hover:text-(--wf-on-accent-o20--from--base-content--over--section)!");
    const onBrand = "text-(--wf-on-accent-o20--from--primary-content--over--primary)!";
    expect(label(BRAND)).toBe(`hover:${onBrand}`);
    expect(label(BRAND, { lookBackground: "accent/20" })).toBe(onBrand);
    // A Text colour chosen round it isn't its label's, so its own Background still sees to that.
    expect(label({ ...BRAND, lookColor: "accent" }, { lookBackground: "secondary/90" })).toBe(
      "text-(--wf-on-secondary-o90--from--secondary-content--over--primary)!",
    );
  });

  it("does on the devices that have one alone, and not on a page's surface", () => {
    const lookHoverColor = perDevice({ mobile: "accent/20", desktop: "default" });
    const phone = hovered(lookHoverColor);
    expect(phone).toContain(`max-md:${LABEL_AS_INK}`);
    expect(phone).not.toContain(`md:${LABEL_AS_INK}`);
    expect(phone).not.toContain(LABEL_AS_INK);
    expect(hovered("accent/20", {})).toEqual([]);
  });
});

describe("every component with a button or a mark", () => {
  /** What a kind needs before it draws them. */
  const EXTRAS: Readonly<Record<string, Props>> = {
    Button: { link: LINK },
    BuyButton: { link: "https://example.com/pay" },
    CallToAction: { buttonLink: LINK },
    // With lines, as its icons and numbers are in boxes otherwise.
    Faq: {
      buttonLabel: "Ask us",
      buttonLink: LINK,
      numbered: true,
      questionStyle: "lines",
      items: [node("FaqItem")],
    },
    Hero: { buttonLink: LINK, secondButtonLabel: "More", secondButtonLink: LINK },
    List: { icon: "check" },
    Pricing: {
      listStyle: "ticks",
      items: [node("PricingPlan", { icon: "check", link: LINK })],
    },
  };
  /** Contact buttons float over the whole page. */
  const LEFT_ALONE = ["ContactButtons"];
  /** The kinds with one straight on a Background: a new kind that has one joins them here. */
  const KNOWN = [
    "Button",
    "BuyButton",
    "CallToAction",
    "ContactForm",
    "Faq",
    "Features",
    "Form",
    "Hero",
    "Icon",
    "List",
    "Newsletter",
    "Pricing",
    "ShareButtons",
    "Steps",
    "Testimonials",
  ];

  const placed = Object.entries(siteLibrary.components).filter(
    ([type, def]) =>
      def.stored === undefined &&
      !LEFT_ALONE.includes(type) &&
      ["section", "element"].includes(def.place ?? "element"),
  );
  const frame = Object.keys(siteLibrary.components.Section?.fields ?? {});
  const found: string[] = [];

  it.each(placed)("%s draws none in Brand on Brand, but in a box or filled", (type, def) => {
    const choices = Object.entries(def.fields).flatMap(([name, field]) =>
      field.kind === "select" && !name.startsWith("look") && !frame.includes(name)
        ? field.options.map(({ value }) => ({ [name]: value }))
        : [],
    );
    const inSection = def.place === "section";
    const nodes = [{}, ...choices].flatMap((choice) => {
      const props = { ...EXTRAS[type], ...choice };
      if (inSection) return [node(type, { ...props, ...BRAND })];
      const within = node("Section", { ...BRAND, content: [node(type, props)] });
      // A Button's own Background is the button's, which has its own colours then.
      if (type === "Button") return [within];
      return [within, node("Section", { content: [node(type, { ...props, ...BRAND })] })];
    });
    for (const each of drawn(nodes, post).querySelectorAll(
      ".btn-outline, .btn-primary, svg, .wf-ticks, .site-step, .site-faq-number",
    )) {
      // In a box or on a disc of Brand, the section's own frame apart, which its Background covers;
      // or over the Hero's own picture, which covers that.
      const box = each.closest("[class*='bg-base-'], .bg-primary, .modal-box, section");
      if (box === null || box.localName !== "section") continue;
      const isHeros = box.matches(".site-hero.bg-neutral");
      const isButton = each.classList.contains("btn");
      if (!isButton && each.closest(".btn") !== null) continue;
      if (!found.includes(type)) found.push(type);
      const what = each.outerHTML.slice(0, 200);
      if (isButton) {
        expect([...each.classList], what).toContain(ON_GROUND_CLASS);
        const filled = !each.classList.contains("btn-outline");
        expect(each.classList.contains(EDGE_CLASS), what).toBe(filled);
      }
      if (isHeros) continue;
      // A mark can have its colour from what it's in, as a rating's stars do.
      const classes: string[] = [];
      for (let at: typeof each | null = each; at !== null && at !== box; at = at.parentElement) {
        classes.push(...at.classList);
      }
      const brand = classes.filter(
        (name) => !name.startsWith("print:") && /text-primary$|bg-primary$|--wf-tick/.test(name),
      );
      expect(brand, what).toEqual([]);
      // Nor does a mark take it from what's round it, as an FAQ's icon would.
      expect(each.closest(".text-primary"), what).toBeNull();
    }
  });

  it("is one of the kinds this looks at", () => {
    expect(found.sort()).toEqual(KNOWN);
  });
});
