import { OWN_CODE_FIELDS } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { CATALOGUE } from "./catalogue-data.js";
import {
  businessShownBy,
  fieldValue,
  kindIn,
  lastDayOf,
  ownCodeOf,
  type ShowsBusiness,
  soldLinkOf,
} from "./component-facts.js";

// What a component declares, read by Site Check and the export instead of its name (#1995).

describe("fieldValue", () => {
  it("gives a field as it's set, else its default, never a prototype's", () => {
    expect(fieldValue({ a: 1 }, "a", { a: 2 })).toBe(1);
    expect(fieldValue({}, "a", { a: 2 })).toBe(2);
    expect(fieldValue({ a: undefined }, "a", { a: 2 })).toBe(2);
    expect(fieldValue({ a: false }, "a", { a: true })).toBe(false);
    expect(fieldValue({}, "constructor")).toBeUndefined();
  });
});

describe("kindIn", () => {
  it("finds a kind by its type, never a name every object has", () => {
    expect(kindIn(CATALOGUE, "CustomCode")).toBe(CATALOGUE.CustomCode);
    expect(kindIn(CATALOGUE, "constructor")).toBeUndefined();
    expect(kindIn(CATALOGUE, "Nowhere")).toBeUndefined();
  });
});

describe("ownCodeOf", () => {
  const kind = { ownCode: { field: "html" } };

  it("gives the code in the field the kind declares, and none for a kind without", () => {
    expect(ownCodeOf(kind, { html: "<b>Hi</b>" })).toBe("<b>Hi</b>");
    expect(ownCodeOf(kind, { html: 3 })).toBeUndefined();
    expect(ownCodeOf({}, { html: "<b>Hi</b>" })).toBeUndefined();
    expect(ownCodeOf(undefined, { html: "<b>Hi</b>" })).toBeUndefined();
  });

  it("is declared by Custom Code, in its code field", () => {
    expect(ownCodeOf(kindIn(CATALOGUE, "CustomCode"), { code: "<p>" })).toBe("<p>");
  });

  it("is declared by the kinds model's OWN_CODE_FIELDS names, in the same fields", () => {
    // The trust gate and the export's cleaning read `model`'s list, as main's start-up doesn't
    // load the catalogue: this keeps the two together (#1995).
    const declared = Object.fromEntries(
      Object.entries(CATALOGUE).flatMap(([type, kind]) =>
        kind.ownCode === undefined ? [] : [[type, kind.ownCode.field]],
      ),
    );
    expect(declared).toEqual(OWN_CODE_FIELDS);
  });
});

describe("soldLinkOf", () => {
  const kind = { sells: { linkField: "pay" } };

  it("gives the trimmed link a selling kind holds, empty when it holds none", () => {
    expect(soldLinkOf(kind, { pay: " https://pay.example/1 " })).toBe("https://pay.example/1");
    expect(soldLinkOf(kind, {})).toBe("");
    expect(soldLinkOf({}, { pay: "https://pay.example/1" })).toBeUndefined();
  });

  it("is declared by the Buy button, in its link field", () => {
    expect(soldLinkOf(kindIn(CATALOGUE, "BuyButton"), { link: "x" })).toBe("x");
  });
});

describe("lastDayOf", () => {
  const kind = { expires: { lastDayField: "until" } };

  it("gives the last day an expiring kind holds as text, and none otherwise", () => {
    expect(lastDayOf(kind, { until: "2026-12-31" })).toBe("2026-12-31");
    expect(lastDayOf(kind, { until: 31 })).toBeUndefined();
    expect(lastDayOf({}, { until: "2026-12-31" })).toBeUndefined();
  });

  it("is declared by the Announcement bar, in its last day", () => {
    expect(lastDayOf(kindIn(CATALOGUE, "AnnouncementBar"), { lastDay: "2026-01-02" })).toBe(
      "2026-01-02",
    );
  });
});

describe("businessShownBy", () => {
  const shows: ShowsBusiness = [
    { fact: "hours", off: "showHours" },
    { fact: "contact.phone", off: "call", ownField: "phone" },
  ];

  it("gives each fact while its switch is on and the component has no value of its own", () => {
    expect(businessShownBy(shows, {})).toEqual(["hours", "contact.phone"]);
    expect(businessShownBy(shows, { showHours: false })).toEqual(["contact.phone"]);
    expect(businessShownBy(shows, { call: false })).toEqual(["hours"]);
    expect(businessShownBy(shows, { phone: "0123 456" })).toEqual(["hours"]);
    // A blank number of its own still shows Site Settings'.
    expect(businessShownBy(shows, { phone: "  " })).toEqual(["hours", "contact.phone"]);
    expect(businessShownBy(undefined, {})).toEqual([]);
  });

  it("reads a field not set as the kind's default, so a toggle off by default hides it", () => {
    // A custom component whose phone is off until it's turned on (#1995).
    expect(businessShownBy(shows, {}, { call: false })).toEqual(["hours"]);
    expect(businessShownBy(shows, { call: true }, { call: false })).toEqual([
      "hours",
      "contact.phone",
    ]);
    // A number of its own by default shows that, not Site Settings'.
    expect(businessShownBy(shows, {}, { phone: "0123 456" })).toEqual(["hours"]);
  });

  it("is declared by Opening hours and contact, and Contact buttons", () => {
    const details = kindIn(CATALOGUE, "ContactDetails")?.showsBusiness;
    expect(businessShownBy(details, { showContact: false })).toEqual(["hours"]);
    const buttons = kindIn(CATALOGUE, "ContactButtons")?.showsBusiness;
    expect(businessShownBy(buttons, { emailAddress: "me@example.com" })).toEqual(["contact.phone"]);
  });
});

describe("the catalogue's other facts", () => {
  it("has the embeds from other sites, the price list and the menu of dishes", () => {
    const embeds = Object.keys(CATALOGUE).filter((type) => CATALOGUE[type]?.embedsThirdParty);
    expect(embeds.toSorted()).toEqual(["EmbedMap", "EmbedVideo", "Map", "Video"]);
    const prices = Object.keys(CATALOGUE).filter((type) => CATALOGUE[type]?.listsPrices);
    expect(prices).toEqual(["Pricing"]);
    const dishes = Object.keys(CATALOGUE).filter((type) => CATALOGUE[type]?.listsDishes);
    expect(dishes).toEqual(["Menu"]);
  });
});
