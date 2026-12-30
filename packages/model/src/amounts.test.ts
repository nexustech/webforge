import { describe, expect, it } from "vitest";
import {
  detailKeysOf,
  factDetailsIn,
  factKeysIn,
  givenKeysIn,
  settingsFactKeys,
  siteFactKeys,
} from "./facts.js";
import { testNode, testSite } from "./testing.js";

/** The amounts a price field's `text` is compared by, as numbers. */
const amounts = (text: string) =>
  detailKeysOf(text, true).flatMap((key) =>
    key.startsWith("amount:") ? [Number(key.slice("amount:".length))] : [],
  );

/** The amounts someone's own words `text` give. */
const gives = (text: string) =>
  [...givenKeysIn([text])].flatMap((key) =>
    key.startsWith("amount:") ? [Number(key.slice("amount:".length))] : [],
  );

describe("the amount in a price field (#3069)", () => {
  it.each<[string, readonly number[]]>([
    ["850", [850]],
    ["£850", [850]],
    ["850.00", [850]],
    ["from 850", [850]],
    ["40 kr", [40]],
    ["CHF 40", [40]],
    ["1,200", [1200]],
    ["1200", [1200]],
    ["1 200", [1200]],
    ["1.200", [1200]],
    ["1'200", [1200]],
    ["1.200,00 €", [1200]],
    ["£1,200.00", [1200]],
    ["€45,50", [45.5]],
    ["45.50", [45.5]],
    ["£2k", [2000]],
    ["85p", [0.85]],
    ["£45–60", [45, 60]],
    ["850 to 1,200", [850, 1200]],
    ["€1.250.000", [1250000]],
    // Only what's beside a currency, once there is one.
    ["£24, serves 10", [24]],
    ["£100.00 - 250.00", [100, 250]],
    // Two prices with one sign between them, but not a price and what it's for.
    ["3.50 / 4.50 €", [3.5, 4.5]],
    ["£3.50 or 4.50", [3.5, 4.5]],
    ["£45/60 mins", [45]],
    ["£3.50 or 3 for £10", [3.5, 10]],
    ["85 pence", [0.85]],
    // What it's for: a time or a count, with a currency beside the price or none.
    ["£85 – 60 mins", [85]],
    ["85 for 60 minutes", [85]],
    ["£40 - 2 hrs", [40]],
    ["12 for 10 people", [12]],
    // An amount is read before a phone number beside it, or a list of them that looks like one.
    ["Service is £850. 0113 496 0071", [850]],
    ["£45. 07700 900123", [45]],
    ["Prices: 45 - 60 - 85 - 120", [45, 60, 85, 120]],
    ["Prices 1200 1500 1800", [1200, 1500, 1800]],
    // No number, nothing to compare.
    ["Free", []],
    ["Ask us", []],
  ])("%s comes to %j", (text, expected) => {
    expect(amounts(text)).toEqual(expected);
  });

  it("takes a number with a dot for an amount, and a time only when it says it's one", () => {
    expect(detailKeysOf("4.50", true)).toEqual(["amount:4.50"]);
    expect(detailKeysOf("£9 before 5.30pm", true)).toEqual(["time:17:30", "amount:9.00"]);
    // Any other field as before.
    expect(detailKeysOf("4.50", false)).toEqual(["time:04:50"]);
    expect(detailKeysOf("850", false)).toEqual([]);
  });
});

describe("the amounts someone's words give (#3069)", () => {
  it.each<[string, readonly number[]]>([
    ["The full service is 850", [850]],
    ["Dry cut 45, colour 70.", [45, 70]],
    ["Flat white 4.50", [4.5]],
    ["Open 10.30 to 4", [10.3, 4]],
    // In doubt, it counts: a price the person gave is never marked.
    ["12 kinds of bread", [12]],
    // There for another reason.
    ["Ring 01632 960 123 or 020 7946 0000", []],
    ["+44 1632 960123, (0113) 496 0071, 07700900123 or (212) 555-0123", []],
    // But a price beside one, or a list of prices, isn't part of it.
    ["Service is £850. 0113 496 0071", [850]],
    ["£45. 07700 900123", [45]],
    ["Prices: 45 - 60 - 85 - 120", [45, 60, 85, 120]],
    ["Prices 1200 1500 1800", [1200, 1500, 1800]],
    ["A facial is £85 for 60 minutes", [85]],
    ["60 mins, 2 hrs", []],
    ["1.25 litres, 2.50 m, 0.75l, 3.20 kg and 4.85 stars", []],
    ["1080p video", []],
    ["hello45@example.com, www.rosas45.co.uk/850", []],
    ["Leeds LS1 4AB", []],
    ["Open 10:30 to 4pm, or 10.30am", []],
    ["Baking since 1998, © 2026", []],
    ["12 years, 20% off, 200+ customers, a 30-minute visit", []],
    ["On 2026-12-30, 30/12/2026, 30 December 2026 and Dec 30", []],
    ["The 2nd of our A4 prints", []],
    // A currency settles it.
    ["£12 people love", [12]],
  ])("%s gives %j", (text, expected) => {
    expect(gives(text)).toEqual(expected);
  });

  it("are looked for on the site in any price, and in a text only where one's written as a price", () => {
    const text = { kind: "text" };
    const components = {
      Plan: { fields: { price: text, name: text }, prices: ["price"] },
      Grid: { fields: { columns: { kind: "select" }, title: text, alt: { kind: "image" } } },
      Faq: { fields: { items: { kind: "list", fields: { answer: { kind: "richtext" } } } } },
    };
    const site = testSite([
      testNode("Plan", "a", { price: "from 850", name: "Repair" }),
      testNode("Plan", "b", { price: "£99", examples: { price: true } }),
      testNode("Grid", "c", { columns: "4", title: "Dry cut 45, or £46", alt: "Only £47" }),
      testNode("Faq", "d", {
        items: [
          { id: "x", answer: "<p>Visits are 60, tea is 4.50</p>" },
          { id: "y", answer: "<p>Visits are £61</p>" },
        ],
        examples: { "items.y.answer": true },
      }),
    ]);
    const page = site.pages[site.homePageId];
    if (page !== undefined) page.title = "Haircuts from 38, or £39";
    if (page !== undefined) page.settings.description = "Ring 0113 496 0000";
    site.settings.contact.address = "7 Mill Lane, off the A65";
    site.settings.contact.openingHoursNote = "Late visits are £40";
    const known = siteFactKeys(site, components);
    const has = (amount: string) => known.has(`amount:${amount}`);
    expect(["850.00", "46.00", "4.50"].filter((amount) => !has(amount))).toEqual([]);
    // No mark can go on a title, a description or Site Settings, so no amount counts there.
    expect(["39.00", "40.00"].filter(has)).toEqual([]);
    expect(known.has("phone:01134960000")).toBe(true);
    // A bare whole number counts something as often as not, and a marked text gives nothing.
    expect(["45.00", "60.00", "38.00"].filter(has)).toEqual([]);
    expect(["99.00", "4.00", "47.00", "61.00", "7.00", "65.00"].filter(has)).toEqual([]);
  });

  it("count in Site Settings and a name only with a currency", () => {
    const { settings } = testSite();
    settings.contact.address = "850 High Street";
    settings.general.description = "Services from £40";
    const known = settingsFactKeys(settings);
    expect(known.has("amount:850.00")).toBe(false);
    expect(known.has("amount:40.00")).toBe(true);
    expect(factKeysIn(["Studio 45"]).size).toBe(0);
  });
});

/** Each way of writing 1,200 and 10.50, currency or not. */
const FORMS = {
  1200: [
    "£1,200",
    "£1200",
    "£1,200.00",
    "€1.200",
    "£1.2k",
    "from £1,200",
    "1,200 GBP",
    "1,200",
    "1200",
    "1 200",
    "1'200",
    "1.200,00",
    "1200 kr",
    "CHF 1200",
  ],
  10.5: ["£10.50", "€10,50", "10.50 EUR", "from £10.50", "10.50", "10,50", "10.50 kr"],
} as const;

/** Whether `main` marked `written` when the person's words were `given`: every field, one rule. */
const wasMarked = (written: string, given: string) => {
  const known = new Set(factDetailsIn(given).map(({ key }) => key));
  return factDetailsIn(written).some(({ key }) => !known.has(key));
};
const isMarked = (written: string, given: string, price: boolean) => {
  const known = givenKeysIn([given]);
  return detailKeysOf(written, price).some((key) => !known.has(key));
};
/** Whether a text's amount had a sign `main` knew. */
const signed = (text: string) => factDetailsIn(text).some(({ kind }) => kind === "price");

/** An amount that may be a time where it isn't a price field. */
const BY_ITSELF = /^10\.50$/;
/** The forms of {@link FORMS} a text that isn't a price field is now asked about. */
const NEWLY_READ = ["1.200,00", "1200 kr", "CHF 1200", "10,50", "10.50 kr"];

describe("a sentence's numbers that aren't prices (#3069)", () => {
  /** What a sentence is asked about beyond what `main` finds in it. */
  const asked = (text: string) =>
    detailKeysOf(text, false).filter((key) => key.startsWith("amount:"));

  it.each([
    "A 1.25 litre jug, 2.50 m of oak, 3.75 kg of flour and 12.50 cm tiles",
    "Rated 4.85 stars",
    "3 CAD drawings, 3 CAD animations, and size 10 R",
    "2.75 tons of gravel",
    "Mo–Fr 9–17",
    "A 1080p video",
    "Open 10.30 to 4",
    "We have 12 tables and 45 kinds of cake",
  ])("%s: none is asked about", (text) => {
    expect(asked(text)).toEqual([]);
  });

  it.each([
    ["Haircuts are 40 kr", "40.00"],
    ["Yours for 45.50", "45.50"],
    ["CAD 40, or 40 CAD each", "40.00"],
    ["40 CAD full service", "40.00"],
  ])("%s: it's a price", (text, amount) => {
    expect(new Set(asked(text))).toEqual(new Set([`amount:${amount}`]));
  });

  it("are asked about for the same amounts a site's text gives", () => {
    for (const text of ["40 kr", "45.50", "3 CAD drawings", "1.25 litres", "£45", "Dry cut 45"]) {
      const site = testSite([testNode("Words", "a", { text })]);
      const given = siteFactKeys(site, { Words: { fields: { text: { kind: "text" } } } });
      const gives = [...given].some((key) => key.startsWith("amount:"));
      const marked = detailKeysOf(text, false).some((key) => key.startsWith("amount:"));
      expect(marked, text).toBe(gives);
    }
  });
});

describe("a price written its own way each time (PR 3107's review)", () => {
  const isMade = (text: string, told: string, price: boolean) => {
    const known = givenKeysIn([told]);
    return detailKeysOf(text, price).some((key) => !known.has(key));
  };

  it.each([
    // A number with a currency beside it is never a time.
    ["£45 pm", "£45 a month"],
    ["£45 a month", "£45 pm"],
    ["£45pm", "45 pm"],
    ["£45 p.m.", "£45"],
    ["£12.50pm", "£12.50 a month"],
    ["CHF 45 pm", "CHF 45 a month"],
    ["£9 pm", "£9"],
    ["£850", "Make the full service 850"],
    ["€45", "45 euros"],
    ["from £60", "£45-60"],
    ["£30,000", "£30k"],
    ["£250 day rate", "250 day rate"],
    ["£85", "It's 85pp, or 90ph"],
    ["£45", "45quid"],
  ])("%s is given by %s, and made up without it", (text, told) => {
    for (const price of [true, false]) {
      expect(isMade(text, told, price), `price field: ${price}`).toBe(false);
      expect(isMade(text, "Open 9am to 5pm", price), `price field: ${price}`).toBe(true);
    }
  });

  it.each(["250 day rate", "85 night", "30 hour", "45 people", "45 pm", "85pp"])(
    "%s in a price field nobody gave it for is marked",
    (text) => {
      expect(isMade(text, "Open 9am to 5pm", true)).toBe(true);
    },
  );

  it("leaves a time a time beside a price", () => {
    expect(detailKeysOf("£9 before 5pm", false)).toEqual(
      expect.arrayContaining(["time:17:00", "amount:9.00"]),
    );
    expect(detailKeysOf("Open until 9 pm", true)).toEqual(["time:21:00"]);
  });

  it("is given in a sentence by a price field on the site, never by a picture's alt text", () => {
    const text = { kind: "text" };
    const site = testSite([
      testNode("Plan", "a", { price: "850" }),
      testNode("Pic", "b", { image: { alt: "Cuts are £47", mediaId: "m" } }),
    ]);
    const known = siteFactKeys(site, {
      Plan: { fields: { price: text }, prices: ["price"] },
      Pic: { fields: { image: { kind: "image" } } },
    });
    const made = (written: string) => detailKeysOf(written, false).some((key) => !known.has(key));
    expect([made("Ours is £850"), made("Cuts are £47")]).toEqual([false, true]);
  });
});

describe("every form of an amount against every other (#3069)", () => {
  const all = Object.entries(FORMS).flatMap(([amount, forms]) =>
    forms.map((text) => ({ amount, text })),
  );

  it("differs from before only in these ways, in a field that isn't a price", () => {
    /** Written with a currency `main` didn't know, or with two decimals it took for nothing. */
    const newlyRead = (text: string) =>
      !wasMarked(text, "Nothing said") && isMarked(text, "Nothing said", false);
    expect(all.filter(({ text }) => newlyRead(text)).map(({ text }) => text)).toEqual(NEWLY_READ);
    const reasons = new Set<string>();
    for (const written of all) {
      for (const given of [...all, { amount: "none", text: "Nothing said" }]) {
        const marked = isMarked(written.text, given.text, false);
        const same = written.amount === given.amount;
        const pair = `${written.text} / ${given.text}`;
        // One they gave is never marked, but "10.50" by itself, which may be a time.
        if (same && !BY_ITSELF.test(written.text)) expect(marked, pair).toBe(false);
        if (marked === wasMarked(written.text, given.text)) continue;
        // Now marked: a price `main` didn't read, which nobody gave. Not any more: they gave it.
        expect(marked, pair).toBe(!same);
        if (marked) expect(newlyRead(written.text), pair).toBe(true);
        reasons.add(marked ? "a price nobody gave" : "given in another form");
      }
    }
    expect([...reasons].toSorted()).toEqual(["a price nobody gave", "given in another form"]);
  });

  it("marks a price nobody gave, and never one they gave, however either is written", () => {
    for (const written of all) {
      expect(isMarked(written.text, "Nothing said", true), written.text).toBe(true);
      for (const given of all) {
        expect(isMarked(written.text, given.text, true), `${written.text} / ${given.text}`).toBe(
          written.amount !== given.amount,
        );
      }
    }
  });

  it("differs from before only in these ways, in a price field", () => {
    /** Why a pair's answer changed, by what it's made of: one with no reason fails. */
    const why = (written: string, given: string, same: boolean, marked: boolean) => {
      // Now marked: nobody gave it, and it has no sign `main` knew.
      if (marked) return !same && !signed(written) ? "a bare price nobody gave" : undefined;
      // Not marked any more: the person gave the same amount.
      if (!same) return undefined;
      if (/^\d+\.\d\d$|\d\.\d\d kr/.test(written)) return "10.50 taken for a time";
      return written === given ? undefined : "given in another form";
    };
    const reasons = new Set<string | undefined>();
    for (const written of all) {
      for (const given of [...all, { amount: "none", text: "Nothing said" }]) {
        const marked = isMarked(written.text, given.text, true);
        if (marked === wasMarked(written.text, given.text)) continue;
        const reason = why(written.text, given.text, written.amount === given.amount, marked);
        expect(reason, `${written.text} / ${given.text}`).toBeDefined();
        reasons.add(reason);
      }
    }
    // Each reason still happens: one that doesn't comes out of the list above.
    expect([...reasons].toSorted()).toEqual([
      "10.50 taken for a time",
      "a bare price nobody gave",
      "given in another form",
    ]);
  });
});
