import { describe, expect, it } from "vitest";
import { CATALOGUE } from "./catalogue-data.js";
import { isPriceMark, onlyPricesMarked } from "./price-marks.js";

/** Whether prices are all that's marked on an element of `type` with `texts`, all of them marked. */
const only = (type: string, texts: Readonly<Record<string, string>>, language = "en-GB") =>
  onlyPricesMarked(
    type,
    CATALOGUE[type],
    Object.fromEntries(Object.keys(texts).map((field) => [field, true as const])),
    (field) => texts[field],
    language,
  );

describe("onlyPricesMarked (#3068)", () => {
  it("takes whatever a price field says, in any currency or none", () => {
    for (const type of ["PricingPlan", "MenuItem", "BuyButton"]) {
      for (const price of ["£850", "850", "40 kr", "CHF 40", "from £85"]) {
        expect(only(type, { price }), `${type}: ${price}`).toBe(true);
      }
    }
  });

  it("takes a priced element's other text only when it's a price alone, never with words by it", () => {
    const description = "£1 each";
    expect(only("MenuItem", { price: "£4.50", description })).toBe(true);
    // Its price edited, and the other left.
    expect(only("MenuItem", { description })).toBe(true);
    for (const claim of [
      "£1 off before 9am",
      "Add an egg for £1",
      "Voted best breakfast in Kendal 2025. Add bacon for £3.",
    ]) {
      expect(only("MenuItem", { price: "£4.50", description: claim }), claim).toBe(false);
      expect(isPriceMark("MenuItem", CATALOGUE.MenuItem, "description", claim, "en"), claim).toBe(
        false,
      );
      expect(isPriceMark("MenuItem", CATALOGUE.MenuItem, "price", "£4.50", "en")).toBe(true);
    }
    expect(only("PricingPlan", { price: "£450", details: "<p>A half-day review</p>" })).toBe(false);
  });

  it("takes a Table's row whose marked cells are each a price alone", () => {
    for (const cell4 of ["£30", "from £30", "Up to £45", "about £20 each"]) {
      expect(only("TableRow", { cell4 }), cell4).toBe(true);
    }
    for (const cell4 of ["£2m raised", "£200 saved", "850", "Gel manicure"]) {
      expect(only("TableRow", { cell4 }), cell4).toBe(false);
    }
    expect(only("TableRow", { cell1: "Gel manicure", cell4: "£30" })).toBe(false);
  });

  it("takes a price in another currency, or in words as the site's language reads them (#3117)", () => {
    for (const cell4 of ["40 kr", "from 850 €", "two hundred pounds each", "£45–60"]) {
      expect(only("TableRow", { cell4 }), cell4).toBe(true);
    }
    expect(only("TableRow", { cell4: "two hundred pounds" }, "en-US")).toBe(false);
    expect(only("PricingPlan", { price: "two hundred pounds" }, "en-US")).toBe(true);
  });

  it("takes no other element, however its text reads, nor one with nothing marked", () => {
    expect(only("Text", { text: "<p>We've saved local families £200 a year</p>" })).toBe(false);
    expect(only("Text", { text: "<p>£45</p>" })).toBe(false);
    expect(only("Testimonial", { quote: "Only £45, and worth it" })).toBe(false);
    expect(only("PricingPlan", {})).toBe(false);
    expect(onlyPricesMarked("Gone", undefined, { price: true }, () => "£45", "en")).toBe(false);
  });
});
