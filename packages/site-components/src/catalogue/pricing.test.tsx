import { t } from "@webforge/i18n/components";
import { INVERSE_THEME, ONE_PLAN_CLASS, PAGE_PALETTE_CLASS, TICKS_CLASS } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { CARD_ROWS } from "../card-rows.js";
import { pageOf, renderComponent } from "../component-test-kit.test-helper.js";
import { EDITOR_RENDER_CONTEXT } from "../render-context.js";
import type { RenderContext, ResolvedImage } from "../schema.js";
import { siteLibrary } from "./index.js";

const photo: ResolvedImage = {
  src: "media/garden.jpg",
  sources: [{ type: "image/webp", srcset: "media/garden.webp 1200w" }],
  fallback: { type: "image/jpeg", srcset: "media/garden.jpg 1200w" },
  width: 1200,
  height: 800,
  alt: "A garden",
};

/** What the export gives, with one photo in Media. */
const context: RenderContext = {
  ...EDITOR_RENDER_CONTEXT,
  image: (id) => (id === "garden" ? photo : null),
};

/** The Pricing section with `props` over its defaults, as the export renders it. */
const render = (props: Record<string, unknown> = {}) => renderComponent("Pricing", props, context);

/** A plan with `props`. */
const plan = (id: string, props: Record<string, unknown> = {}) => ({
  type: "PricingPlan",
  props: {
    id,
    name: id,
    price: "£10",
    period: "a week",
    buttonLabel: "Book",
    link: "about",
    ...props,
  },
});

describe("the Pricing section", () => {
  it("renders with three plans, the middle one highlighted, as the Add panel places it", () => {
    const doc = pageOf(render());

    expect(doc.querySelector(".site-pricing h2")?.textContent).toBe(t("starter.pricingTitle"));
    const plans = [...doc.querySelectorAll(".site-pricing-plan")];
    expect(plans.map((each) => each.querySelector("h3")?.textContent)).toEqual([
      t("starter.planNameBasic"),
      `${t("starter.planNameStandard")} ${t("starter.planBadge")}`,
      t("starter.planNamePremium"),
    ]);
    expect(plans.map((each) => each.hasAttribute("data-featured"))).toEqual([false, true, false]);
    expect(plans[1]?.textContent).toContain(t("starter.planPriceStandard"));
    expect(plans[1]?.textContent).toContain(t("starter.planPeriod"));
  });

  it("highlights each plan set to it, in either layout, with a primary button; the others an outline one", () => {
    const items = [plan("one", { featured: true }), plan("two"), plan("three", { featured: true })];
    for (const variant of ["cards", "list"]) {
      const doc = pageOf(render({ variant, items }));
      const plans = [...doc.querySelectorAll(".site-pricing-plan")];

      expect(
        plans.map((each) => each.hasAttribute("data-featured")),
        variant,
      ).toEqual([true, false, true]);
      expect(plans[0]?.className, variant).toContain("border-primary");
      expect(plans[0]?.querySelector("a")?.className, variant).not.toContain("btn-outline");
      expect(plans[1]?.className, variant).not.toContain("border-primary");
      expect(plans[1]?.querySelector("a")?.className, variant).toContain("btn-outline");
    }
  });

  it("lays its plans out as cards or as a price list", () => {
    const cards = pageOf(render({ variant: "cards", items: [plan("one")] }));
    const list = pageOf(render({ variant: "list", items: [plan("one")] }));

    // One plan centred, a column wide, as with three (#1372).
    expect(cards.querySelector(".flex-wrap")?.className).toBe(CARD_ROWS.threeGap6);
    expect(cards.querySelector(".site-pricing-plan .text-4xl")?.textContent).toBe("£10");
    expect(list.querySelector(".grid")?.className).toContain("max-w-3xl");
    expect(list.querySelector(".site-pricing-plan")?.className).toContain("sm:flex-row");
    expect(list.querySelector(".site-pricing-plan a")?.className).toContain("btn-sm");
  });

  it("says a highlighted plan is recommended in its heading, in either layout, as worded", () => {
    // Not colour alone (WCAG 1.4.1): a screen reader says it with the plan's name.
    const items = [
      plan("one", { featured: true, badge: "Most popular" }),
      plan("two", { badge: "Most popular" }),
      plan("three", { featured: true, badge: " " }),
    ];
    for (const variant of ["cards", "list"]) {
      const headings = [
        ...pageOf(render({ variant, items })).querySelectorAll(".site-pricing-plan h3"),
      ];

      expect(
        headings.map((each) => each.textContent),
        variant,
      ).toEqual(["one Most popular", "two", "three"]);
      expect(headings[0]?.querySelector(".badge")?.textContent, variant).toBe("Most popular");
    }
  });

  it("offers its badge only on a highlighted plan, saying why in the Edit panel", () => {
    const badge = siteLibrary.components.PricingPlan?.fields.badge;

    expect(badge?.unavailable?.({ featured: true })).toBeUndefined();
    expect(badge?.unavailable?.({ featured: false })).toBe(t("field.planBadge.unavailable"));
  });

  it("draws a highlighted plan in the other palette when it's Reversed, on the page and in a Reversed section (#1592)", () => {
    const items = [plan("one", { featured: true, badge: "Popular" }), plan("two")];
    for (const variant of ["cards", "list"]) {
      const drawn = (colors: string) =>
        [
          ...pageOf(
            render({ variant, colors, items, highlightStyle: "reversed", lookColor: "accent" }),
          ).querySelectorAll(".site-pricing-plan"),
        ].map((each) => ({
          theme: each.getAttribute("data-theme"),
          // Its background and its text together: the section's Text colour stops at it.
          classes: each.className
            .split(" ")
            .filter((name) => /^(bg|text)-|palette|primary|ring|border-current/.test(name)),
          button: each.querySelector("a")?.className,
        }));
      const other = { theme: null, classes: [], button: expect.stringContaining("btn-outline") };
      expect(drawn("page"), variant).toEqual([
        {
          theme: INVERSE_THEME,
          // Its edge in its own text's colour, or it would be lost on a Background as dark as it is.
          classes: ["border-current/30", "bg-base-100", "text-base-content"],
          button: expect.not.stringContaining("btn-outline"),
        },
        other,
      ]);
      // Nor does the text's colour on a Background reach into it (#2974).
      const onBrand = pageOf(
        render({ variant, items, highlightStyle: "reversed", lookBackground: "primary" }),
      ).querySelector(".site-pricing-plan");
      expect(onBrand?.className).toContain("bg-base-100 text-base-content");
      expect(onBrand?.className).not.toContain("primary-content");
      expect(drawn("inverse"), variant).toEqual([
        {
          theme: null,
          classes: ["border-current/30", "bg-base-100", "text-base-content", PAGE_PALETTE_CLASS],
          button: expect.not.stringContaining("btn-outline"),
        },
        other,
      ]);
    }
  });

  it("offers Highlighted plan once a plan is highlighted, saying why in the Edit panel (#1592)", () => {
    const style = siteLibrary.components.Pricing?.fields.highlightStyle;

    expect(style?.unavailable?.({ items: [plan("one"), plan("two", { featured: true })] })).toBe(
      undefined,
    );
    expect(style?.unavailable?.({ items: [plan("one")] })).toBe(
      t("field.highlightStyle.unavailable"),
    );
    expect(style?.unavailable?.({})).toBe(t("field.highlightStyle.unavailable"));
  });

  it("marks the plans' lists with ticks, in the brand colour only where it can be sure to show (#1589)", () => {
    const items = [plan("one", { featured: true }), plan("two")];
    const BRAND = "[--wf-tick:var(--color-primary)]";
    /** Whether each plan has ticks, and whether they're in the brand colour. */
    const ticks = (props: Record<string, unknown>) =>
      [
        ...pageOf(render({ items, listStyle: "ticks", ...props })).querySelectorAll(
          ".site-pricing-plan .text-body",
        ),
      ].map((each) => [each.classList.contains(TICKS_CLASS), each.classList.contains(BRAND)]);

    for (const variant of ["cards", "list"]) {
      expect(ticks({ variant, listStyle: "bullets" }), variant).toEqual([
        [false, false],
        [false, false],
      ]);
      for (const colors of ["page", "inverse"]) {
        expect(ticks({ variant, colors }), `${variant}, ${colors}`).toEqual([
          [true, true],
          [true, true],
        ]);
      }
      // On a Background that isn't one of the page's surfaces, a brand tick could be lost; but not
      // in a highlighted plan, which is filled with one (#2979).
      for (const own of [
        { lookBackground: "primary" },
        { lookBackground: "secondary" },
        { lookBackground: "neutral" },
        // Hovered, the section's text goes with that colour (#2974), and a tick with the text.
        { lookHoverColor: "primary" },
        { backgroundImage: { mediaId: "photo" }, overlayColor: "neutral" },
        // The picture shows through the page's colour too (#3026).
        { backgroundImage: { mediaId: "photo" }, overlayColor: "base" },
      ]) {
        for (const highlightStyle of ["outlined", "reversed"]) {
          const drawn = ticks({ variant, highlightStyle, ...own });
          expect(drawn, `${highlightStyle}, ${JSON.stringify(own)}`).toEqual([
            [true, true],
            [true, false],
          ]);
        }
      }
      // It keeps Brand where the text's colour is the person's.
      for (const own of [{ lookColor: "accent" }, { lookBackground: "base-200" }]) {
        expect(ticks({ variant, ...own }), JSON.stringify(own)).toEqual([
          [true, true],
          [true, true],
        ]);
      }
    }
  });

  it("draws a single plan as wide as the section in Cards, when it says so (#1589)", () => {
    const wide = (props: Record<string, unknown>) => {
      const doc = pageOf(render({ items: [plan("one")], onePlanWide: true, ...props }));
      return [
        doc.querySelector(`.${ONE_PLAN_CLASS} > .site-pricing-plan`) !== null,
        doc.querySelector(".site-pricing-plan > .site-pricing-details") !== null,
      ];
    };
    expect(wide({})).toEqual([true, true]);
    expect(wide({ onePlanWide: false })).toEqual([false, false]);
    expect(wide({ variant: "list" })).toEqual([false, false]);
  });

  it("offers Full width for one plan in Cards with one published plan, saying why not (#1589)", () => {
    const field = siteLibrary.components.Pricing?.fields.onePlanWide;
    const why = t("field.onePlanWide.unavailable");

    expect(field?.unavailable?.({ items: [plan("one")] })).toBeUndefined();
    expect(field?.unavailable?.({ items: [plan("one"), plan("two")] })).toBe(why);
    expect(
      field?.unavailable?.({ items: [plan("one"), plan("two", { hidden: true })] }),
    ).toBeUndefined();
    const site = {} as Parameters<NonNullable<NonNullable<typeof field>["shownWhen"]>>[1];
    expect(field?.shownWhen?.({ variant: "cards" }, site)).toBe(true);
    expect(field?.shownWhen?.({ variant: "list" }, site)).toBe(false);
  });

  it("starts a new plan with a list, so List style has something to change (#1589)", () => {
    const [item, ...more] = pageOf(render()).querySelectorAll(".site-pricing-plan:first-child li");

    expect(item?.textContent).toBe(t("starter.planLineOne"));
    expect(more).toHaveLength(2);
  });

  it("draws a plan's icon, or its image when it has one, above its name in a card and beside it in a list (#1593)", () => {
    const image = { mediaId: "garden" };
    const items = [
      plan("icon", { icon: "sprout" }),
      plan("image", { image }),
      plan("both", { icon: "sprout", image }),
      plan("neither"),
      plan("lost", { icon: "sprout", image: { mediaId: "deleted" } }),
      plan("unknown", { icon: "no-such-icon" }),
    ];
    for (const variant of ["cards", "list"]) {
      const plans = [...pageOf(render({ variant, items })).querySelectorAll(".site-pricing-plan")];

      expect(
        plans.map((each) => [
          each.querySelectorAll("svg").length,
          each.querySelectorAll("img").length,
        ]),
        variant,
      ).toEqual([
        [1, 0],
        [0, 1],
        [0, 1],
        [0, 0],
        [1, 0],
        [0, 0],
      ]);
      for (const each of plans.slice(0, 3)) {
        const [mark, name] = [each.querySelector("svg, picture"), each.querySelector("h3")];
        if (mark === null || name === null) throw new Error("No mark or no name");
        expect(mark.compareDocumentPosition(name) & 4, "before the name").toBe(4);
      }
      expect(plans[1]?.querySelector("source")?.type, variant).toBe("image/webp");
      expect(plans[1]?.querySelector("img")?.alt, variant).toBe("A garden");
      expect(plans[1]?.querySelector("img")?.className, variant).toContain(
        variant === "cards" ? "aspect-4/3" : "size-16",
      );
      // In the main colour on the page, and in the text's on a Background, as ticks are.
      const icon = (props: Record<string, unknown>) =>
        pageOf(render({ variant, items, ...props }))
          .querySelector(".site-pricing-plan svg")
          ?.classList.contains("text-primary");
      expect(icon({}), variant).toBe(true);
      expect(icon({ lookBackground: "primary" }), variant).toBe(false);
    }
  });

  it("offers a plan's icon while it has no image, saying why not, and its image always (#1593)", () => {
    const fields = siteLibrary.components.PricingPlan?.fields;

    expect(fields?.icon?.unavailable?.({})).toBeUndefined();
    expect(fields?.icon?.unavailable?.({ image: { mediaId: "garden" } })).toBe(
      t("field.planIcon.unavailable"),
    );
    expect(fields?.image?.unavailable).toBeUndefined();
  });

  it("shows a plan's description under its price in a card and under its name in a list, and none when empty (#1590)", () => {
    const items = [
      plan("one", { description: "For small gardens", details: "<p>Mowing</p>" }),
      plan("two", { description: " " }),
      plan("three"),
    ];
    for (const [variant, above, below] of [
      ["cards", "£10", "Mowing"],
      ["list", "one", "Mowing"],
    ] as const) {
      const [first, ...others] = pageOf(render({ variant, items })).querySelectorAll(
        ".site-pricing-plan",
      );
      const line = first?.querySelector("p.text-small");

      expect(line?.textContent, variant).toBe("For small gardens");
      expect(line?.previousElementSibling?.textContent, variant).toContain(above);
      expect(line?.nextElementSibling?.textContent, variant).toBe(below);
      expect(
        others.map((each) => each.querySelector("p.text-small")),
        variant,
      ).toEqual([null, null]);
    }
  });

  it("draws a plan's icon in the text's colour in a section with a colour when hovered (#2974)", () => {
    const icon = (props: Record<string, unknown>) =>
      pageOf(render({ items: [plan("one", { icon: "cake" })], ...props }))
        .querySelector(".site-pricing-plan svg")
        ?.classList.contains("text-primary");

    expect(icon({})).toBe(true);
    expect(icon({ lookHoverColor: "primary" })).toBe(false);
  });

  it("shows a note under the plans in either layout, and none when empty (#1591)", () => {
    for (const variant of ["cards", "list"]) {
      const items = [plan("one"), plan("two")];
      const last = (planNote: string | undefined) =>
        pageOf(render({ variant, items, planNote })).querySelector(".site-pricing > div")
          ?.lastElementChild;

      expect(last("Prices include VAT.")?.tagName, variant).toBe("P");
      expect(last("Prices include VAT.")?.textContent, variant).toBe("Prices include VAT.");
      expect(last(" ")?.querySelectorAll(".site-pricing-plan"), variant).toHaveLength(2);
      expect(last(undefined)?.querySelectorAll(".site-pricing-plan"), variant).toHaveLength(2);
    }
  });

  it("leaves the button out when its text is empty", () => {
    const doc = pageOf(render({ items: [plan("menu", { buttonLabel: "  " })] }));

    expect(doc.querySelector(".site-pricing-plan a")).toBeNull();
    expect(doc.querySelector(".site-pricing-plan")?.textContent).toContain("£10");
  });

  it("casts a shadow under every plan when the section says so, and none unless it does", () => {
    const plain = pageOf(render({ items: [plan("one")] }));
    const shadowed = pageOf(render({ hover: "shadow" }));

    expect(plain.querySelector(".site-pricing-plan")?.className).not.toContain("hover:");
    for (const each of shadowed.querySelectorAll(".site-pricing-plan")) {
      expect(each.className).toContain("hover:shadow-(--wf-hover-shadow)");
    }
  });
});
