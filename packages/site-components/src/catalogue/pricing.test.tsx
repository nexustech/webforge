import { t } from "@webforge/i18n/components";
import { INVERSE_THEME, ONE_PLAN_CLASS, PAGE_PALETTE_CLASS, TICKS_CLASS } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { CARD_ROWS } from "../card-rows.js";
import { pageOf, renderComponent } from "../component-test-kit.test-helper.js";
import { siteLibrary } from "./index.js";

/** The Pricing section with `props` over its defaults, as the export renders it. */
const render = (props: Record<string, unknown> = {}) => renderComponent("Pricing", props);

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
            .filter((name) => /^(bg|text)-|palette|primary|ring/.test(name)),
          button: each.querySelector("a")?.className,
        }));
      const other = { theme: null, classes: [], button: expect.stringContaining("btn-outline") };
      expect(drawn("page"), variant).toEqual([
        {
          theme: INVERSE_THEME,
          classes: ["bg-base-100", "text-base-content"],
          button: expect.not.stringContaining("btn-outline"),
        },
        other,
      ]);
      expect(drawn("inverse"), variant).toEqual([
        {
          theme: null,
          classes: ["bg-base-100", "text-base-content", PAGE_PALETTE_CLASS],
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
      // On a Background or a Text colour of the section's own, a brand tick could be lost; but
      // not on a reversed plan, which has a ground of its own.
      for (const own of [
        { lookBackground: "primary" },
        { lookBackground: "secondary" },
        { lookBackground: "neutral" },
        { lookColor: "accent" },
        { backgroundImage: { mediaId: "photo" } },
      ]) {
        expect(ticks({ variant, ...own }), JSON.stringify(own)).toEqual([
          [true, false],
          [true, false],
        ]);
        expect(ticks({ variant, highlightStyle: "reversed", ...own }), "reversed").toEqual([
          [true, true],
          [true, false],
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
