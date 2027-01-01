import { describe, expect, it } from "vitest";
import {
  detailKeysOf,
  factDetailsIn,
  factKeysIn,
  givenKeysIn,
  holdsMadeUp,
  settingsFactKeys,
  siteFactKeys,
} from "./facts.js";
import { testNode, testSite } from "./testing.js";

/** The amounts a price field's `text` is compared by, as numbers. */
const amounts = (text: string) =>
  detailKeysOf(text, true)
    .flat()
    .flatMap((key) => (key.startsWith("amount:") ? [Number(key.slice("amount:".length))] : []));

/** Whether `text` holds a detail that isn't in `known`, on a site in `language`. */
const isMadeUp = (text: string, price: boolean, known: ReadonlySet<string>, language = "en-GB") =>
  holdsMadeUp(text, price, { has: (key) => known.has(key), language });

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
    expect(detailKeysOf("4.50", true)).toEqual([["amount:4.50"]]);
    expect(detailKeysOf("£9 before 5.30pm", true)).toEqual([["time:17:30"], ["amount:9.00"]]);
    // In any other field it's either, so what was given as one or the other gives it (#3123).
    expect(detailKeysOf("4.50", false)).toEqual([["time:04:50", "amount:4.50"]]);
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

/** The prices read before any other currency was (#3069): a sign or a code, and figures. */
const FIRST_PRICES = /[£$€]\s?\d[\d,]*(?:\.\d{1,2})?|\b\d[\d,]*(?:\.\d{1,2})?\s?(?:GBP|USD|EUR)\b/g;
/** The details `main` found in `text` then. */
const firstDetails = (text: string) => [
  ...Array.from(text.matchAll(FIRST_PRICES), ([price]) => ({
    kind: "price",
    key: `price:${Number(price.replace(/[^\d.]/g, "")).toFixed(2)}`,
  })),
  ...factDetailsIn(text.replace(FIRST_PRICES, " ")).filter(({ kind }) => kind !== "price"),
];

/** Whether `main` marked `written` when the person's words were `given`: every field, one rule. */
const wasMarked = (written: string, given: string) => {
  const known = new Set(firstDetails(given).map(({ key }) => key));
  return firstDetails(written).some(({ key }) => !known.has(key));
};
const isMarked = (written: string, given: string, price: boolean) =>
  isMadeUp(written, price, givenKeysIn([given]));
/** Whether a text's amount had a sign `main` knew. */
const signed = (text: string) => firstDetails(text).some(({ kind }) => kind === "price");

/** The forms of {@link FORMS} a text that isn't a price field is now asked about. */
const NEWLY_READ = ["1.200,00", "1200 kr", "CHF 1200", "10,50", "10.50 kr"];

describe("a sentence's numbers that aren't prices (#3069)", () => {
  /** What a sentence is asked about beyond what `main` finds in it. */
  const asked = (text: string) =>
    detailKeysOf(text, false)
      .filter((keys) => keys.every((key) => key.startsWith("amount:")))
      .flat();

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
      const marked = asked(text).length > 0;
      expect(marked, text).toBe(gives);
    }
  });
});

describe("a price written its own way each time (PR 3107's review)", () => {
  const isMade = (text: string, told: string, price: boolean) =>
    isMadeUp(text, price, givenKeysIn([told]));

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
      expect.arrayContaining([["time:17:00"], ["amount:9.00"]]),
    );
    expect(detailKeysOf("Open until 9 pm", true)).toEqual([["time:21:00"]]);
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
    const made = (written: string) => isMadeUp(written, false, known);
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
        // One they gave is never marked, "10.50" by itself included, which may be a time (#3123).
        if (same) expect(marked, pair).toBe(false);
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

/** The amounts a sentence on a site in `language` is asked about. */
const sentence = (text: string, language = "en-GB") =>
  detailKeysOf(text, false, language)
    .filter((keys) => keys.every((key) => key.startsWith("amount:")))
    .map(([key = ""]) => Number(key.slice("amount:".length)));

describe("a number beside a price (#3123)", () => {
  it.each<[string, readonly number[]]>([
    ["Ring 0113 496 0071 £45 callout", [45]],
    ["Service 2026 £95", [95]],
    ["Pack of 6 £12", [12]],
    // The currency between two amounts is the first's when a space follows it.
    ["Coffee 45 kr and cake", [45]],
    ["Doors 9pm CHF 15", [15]],
    ["Doors 9:30 CHF 15", [15]],
    ["£9 pm", [9]],
    ["CHF 45 pm", [45]],
  ])("%s: asked about %j", (text, expected) => {
    expect(new Set(sentence(text))).toEqual(new Set(expected));
  });

  it("leaves the time before a price a time", () => {
    expect(detailKeysOf("Doors 9pm CHF 15", false)).toContainEqual(["time:21:00"]);
    expect(isMadeUp("Doors 9pm CHF 15", false, givenKeysIn(["9pm, CHF 15"]))).toBe(false);
    expect(isMadeUp("Doors 9pm CHF 15", false, givenKeysIn(["9, CHF 15"]))).toBe(true);
  });

  it("takes 4.50 by itself as given by the price or by the time", () => {
    const isMade = (given: string) => isMadeUp("Flat white 4.50", false, givenKeysIn([given]));
    expect(["£4.50", "Flat white 4.50", "4:50am"].map(isMade)).toEqual([false, false, false]);
    expect(isMade("£4.60")).toBe(true);
  });
});

describe("a number joined to a price, which isn't another price (#3117, #3123)", () => {
  it.each<[string, string, readonly string[]]>([
    // In words beside one in figures.
    ["Afternoon tea for two – £45", "en-GB", ["£45"]],
    ["Dinner for two – $80", "en", ["$80"]],
    ["Package one – £45; Phase two – £45", "en-GB", ["£45"]],
    ["£10 to one person", "en-GB", ["£10"]],
    ["Manicure £30 – two coats", "en-GB", ["£30"]],
    // The sign before the second is its own.
    ["Service 2026 – £45", "en-GB", ["£45"]],
    ["Lunch for 2 – £45", "en-GB", ["£45"]],
    // What's round it says what it is.
    ["40 Euro – 30 Minuten", "de", ["40 Euro"]],
    ["30 Euro – 45 Minuten", "de", ["30 Euro"]],
    ["£30 to 45 guests", "en-GB", ["£30"]],
    ["Dinner for two – ninety pounds", "en-GB", ["ninety pounds"]],
    ["Package ten – forty pounds each", "en-GB", ["forty pounds"]],
    ["Menu 2 – 45 €", "de", ["45 €"]],
    ["Kurs 2 – 45 €", "de", ["45 €"]],
    ["We gave £10 to thirty in need", "en-GB", ["£10"]],
    ["60 € – 30 Min.", "de", ["60 €"]],
    // But a range is one, however it's joined and whatever's after it.
    ["£45–60 visits", "en-GB", ["£45–60"]],
    ["£45 – 60 a visit", "en-GB", ["£45 – 60"]],
    ["45 – 60 Euro je Schnitt", "de", ["45 – 60 Euro"]],
    ["850 to 1,200 euros", "en-GB", ["850 to 1,200 euros"]],
    ["twenty to thirty pounds a head", "en-GB", ["twenty to thirty pounds"]],
    // Before any word that isn't known to be counted, or a new paragraph's, as one missed is
    // published unseen (PR 3238's review).
    ["Weddings £450 to 600 Book now", "en-GB", ["£450 to 600"]],
    ["Weddings £450 – 600 Book now", "en-GB", ["£450 – 600"]],
    ["£45 to 60 this month", "en-GB", ["£45 to 60"]],
    ["£45 to 60 subject to survey", "en-GB", ["£45 to 60"]],
    ["$30 to 45 long hair", "en-US", ["$30 to 45"]],
    ["Hochzeiten 450 € – 600 Anzahlung", "de", ["450 € – 600"]],
    ["Repairs £50 – 300", "en-GB", ["£50 – 300"]],
    ["für 45 – 60 €", "de", ["45 – 60 €"]],
    ["£60 – 45 for members", "en-GB", ["£60 – 45"]],
    ["Preis: 5 – 60 €", "de", ["5 – 60 €"]],
    ["Yoga-Kurs 80 – 120 €", "de", ["80 – 120 €"]],
    ["Menü 25 – 35 € pro Person", "de", ["25 – 35 €"]],
    ["Package 150 – 250 GBP", "en-GB", ["150 – 250 GBP"]],
    // A capital starts the next sentence, but for German's nouns.
    ["Treatments £45 – 60 Appointments only", "en-GB", ["£45 – 60"]],
    ["Party packages £150 to 250 Children welcome", "en-GB", ["£150 to 250"]],
    ["Pizza $12 to 18 Slices $3", "en-US", ["$12 to 18", "$3"]],
  ])("%s, in %s: the prices are %j", (text, language, expected) => {
    const prices = factDetailsIn(text, language).filter(({ kind }) => kind === "price");
    expect([...new Set(prices.map(({ text: named }) => named))]).toEqual(expected);
  });
});

describe("a price in words, or beside a currency's word (#3117)", () => {
  it.each<[string, readonly number[]]>([
    ["Our full service is two hundred pounds", [200]],
    ["A hundred pounds, or a hundred thousand pounds", [100, 100_000]],
    ["Eight hundred and fifty pounds", [850]],
    ["Twelve hundred dollars", [1200]],
    ["One thousand two hundred and fifty pounds", [1250]],
    ["Twenty-five pounds", [25]],
    ["Four pounds fifty", [4.5]],
    ["Four pounds five pence", [4.05]],
    ["One pound fifty", [1.5]],
    ["Ninety-nine pence", [0.99]],
    ["Fifty p", [0.5]],
    ["99 cents", [0.99]],
    ["Fifty quid", [50]],
    ["Eight hundred to nine hundred pounds", [800, 900]],
    ["200 pounds", [200]],
    ["850 euros, or 45 to 60 euros", [850, 45, 60]],
    ["200 Franken", [200]],
    ["£\u0664\u0665", [45]],
    ["\u20b9\u096a\u096b\u0966", [450]],
    ["£\u0661\u066c\u0662\u0660\u0660\u066b\u0665\u0660", [1200.5]],
    // A word for a payment after it, or "one" before it: the singular is a price.
    ["A fifty pound deposit", [50]],
    ["A 20 pound call-out fee", [20]],
    ["A fifty-pound gift voucher", [50]],
    ["Only one pound", [1]],
    // The minutes and the guests are no pence.
    ["Ten pounds thirty minutes", [10]],
    ["Ten pounds twenty guests", [10]],
    ["Ten pounds twenty pounds", [10, 20]],
    ["Nine pounds fifty a head", [9.5]],
    ["Three pounds fifty today", [3.5]],
    ["Nine pounds fifty this week", [9.5]],
    ["Ten pounds fifty Book now", [10.5]],
    ["Twelve dollars fifty here", [12.5]],
    ["Four pounds and five pence", [4.05]],
    // Two prices joined by "and" are two.
    ["Between twenty pounds and thirty pounds", [20, 30]],
    ["Between twenty pounds and thirty", [20]],
    ["Between one hundred and two hundred pounds", [200]],
    ["Between one hundred and two thousand pounds", [2000]],
    ["One hundred and two thousand pounds", [102_000]],
    // What a range is counted in, said once for both ends.
    ["Weddings from two to three hundred pounds", [200, 300]],
    ["Five to six thousand pounds", [5000, 6000]],
    ["Fifty to two hundred pounds", [50, 200]],
    ["Dinner for two – three hundred pounds", [300]],
    // Other ways a number's written.
    ["Two-hundred pounds", [200]],
    ["One hundred & fifty pounds", [150]],
    ["One thousand, two hundred pounds", [1200]],
    ["Two hundred and fifty thousand pounds", [250_000]],
    // No currency, or a weight, or another thing that's described.
    ["Two for one, three courses, and our two chairs", []],
    ["One of our hundred years of baking", []],
    ["Ten pounds of flour, 12 pounds of brisket", []],
    ["5 pounds heavier", []],
    ["A 20 pound sack and a ten dollar note", []],
    ["20 pesos, 2 Kronen and a crown", []],
  ])("%s: asked about %j", (text, expected) => {
    expect(sentence(text)).toEqual(expected);
  });

  it.each<[string, readonly string[]]>([
    // Pounds are a weight in American and Canadian English, and in English of no country.
    ["Dogs under 30 pounds", ["en-GB", "en-IE", "en-AU", "en-NZ", "en-ZA"]],
    ["From two hundred pounds", ["en-GB", "en-IE", "en-AU", "en-NZ", "en-ZA"]],
    ["A fifty pound deposit", ["en-GB", "en-IE", "en-AU", "en-NZ", "en-ZA"]],
    ["A 100 dollar voucher", ["en", "en-US", "en-CA", "en-GB", "en-IE", "en-AU", "en-NZ", "en-ZA"]],
    // The singular is how German, Dutch and Italian write a price.
    ["850 Euro", ["de", "fr", "es"]],
    [
      "850 euros",
      ["en", "en-US", "en-CA", "en-GB", "en-IE", "en-AU", "en-NZ", "en-ZA", "de", "fr", "es"],
    ],
  ])("%s is a price on a site in %j", (text, expected) => {
    const all = ["en", "en-US", "en-CA", "en-GB", "en-IE", "en-AU", "en-NZ", "en-ZA"];
    const languages = [...all, "de", "fr", "es"].filter((each) => sentence(text, each).length > 0);
    expect(languages.toSorted()).toEqual([...expected].toSorted());
  });

  it("is a price in a price field whatever the language, and with no currency by itself", () => {
    const none = new Set<string>();
    for (const language of ["en", "en-GB", "de"]) {
      expect(isMadeUp("Two hundred pounds", true, none, language), language).toBe(true);
    }
    expect(isMadeUp("Two hundred pounds", false, none, "en")).toBe(false);
    expect(amounts("From two hundred")).toEqual([200]);
    expect(amounts("Two hundred each")).toEqual([200]);
    expect(amounts("Two hundred to three hundred a day")).toEqual([200, 300]);
    expect(amounts("One price for all")).toEqual([]);
    expect(amounts("Two for one")).toEqual([]);
  });

  it("is given by someone's words beside a currency, or from twenty up without one", () => {
    expect(gives("The full service is eight hundred and fifty")).toEqual([850]);
    expect(gives("A tea is five pounds")).toEqual([5]);
    expect(gives("Our two chairs, twenty percent off, a hundred years")).toEqual([]);
    // Either way it's written, once it's given.
    const isMade = (text: string, told: string) => isMadeUp(text, false, givenKeysIn([told]));
    expect(isMade("It's two hundred pounds", "The service is £200")).toBe(false);
    expect(isMade("It's £200", "The service is two hundred")).toBe(false);
    expect(isMade("It's two hundred pounds", "The service is £250")).toBe(true);
  });

  it("is given by the site's text only as the site's language reads it", () => {
    const given = (language: string) => {
      const site = testSite([testNode("Words", "a", { text: "Cuts are forty pounds" })]);
      site.settings.general.language = language;
      return siteFactKeys(site, { Words: { fields: { text: { kind: "text" } } } });
    };
    expect(given("en-GB").has("amount:40.00")).toBe(true);
    expect(given("en").has("amount:40.00")).toBe(false);
  });

  it.each([
    ["Our service is two hundred pounds.", ["two hundred pounds"]],
    ["£45–60 a visit", ["£45–60"]],
    ["from 850 €", ["850 €"]],
    ["Stickers, 85p", ["85p"]],
    ["Four pounds fifty", ["Four pounds fifty"]],
    ["Haircuts are 40 kr.", ["40 kr"]],
    ["45 CHF 60 CHF", ["45 CHF", "60 CHF"]],
    ["45 to 60 euros", ["45 to 60 euros"]],
    ["£45 to £60", ["£45", "£60"]],
    ["Espresso £3 250ml", ["£3"]],
    ["£1 200 a month", ["£1 200"]],
  ])("%s is named whole, as %j", (text, expected) => {
    const prices = factDetailsIn(text, "en-GB").filter(({ kind }) => kind === "price");
    expect(prices.map(({ text: named }) => named)).toEqual(expected);
  });
});
