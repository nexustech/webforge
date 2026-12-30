import type { SiteTextKey } from "@webforge/i18n/site-text";
import { CONSENT_MESSAGE_LABEL, defaultSiteSettings } from "@webforge/model";
import { describe, expect, it } from "vitest";
import { SITE_LANGUAGES } from "../../shared/site-languages.js";
import { type SettingsForm, toSettingsForm } from "./settings-form.js";
import {
  contactDetailFields,
  keptAddressClashes,
  labelIssues,
  type SettingsPage,
  siteSettingsSpec,
} from "./settings-sections.js";
import { CHANGEABLE_LABELS, labelOptions, labelPlace } from "./site-labels.js";
import { languageOptions } from "./site-languages.js";

/** The Forms section's choice of service, for a site with a Netlify destination or not. */
function serviceChoices(onNetlify: boolean, formService: SettingsForm["formService"] = "") {
  const settings = defaultSiteSettings("Rosa's Bakery", "en");
  const spec = siteSettingsSpec(settings, { images: [], imageUrl: () => "", onNetlify });
  const values = { ...toSettingsForm(settings), formService };
  const fields = typeof spec.fields === "function" ? spec.fields(values) : spec.fields;
  const field = fields.find((each) => each.name === "formService");
  return field?.kind === "select" ? field.options.map((option) => option.value) : [];
}

describe("Site Settings' form services (4.2)", () => {
  it("offers Netlify Forms only once the site has a Netlify destination", () => {
    expect(serviceChoices(false)).not.toContain("netlify");
    expect(serviceChoices(true)).toEqual([
      "",
      "formspree",
      "web3forms",
      "formsubmit",
      "netlify",
      "custom",
    ]);
  });

  it("keeps Netlify Forms listed while it's the service chosen, destination or not", () => {
    expect(serviceChoices(false, "netlify")).toContain("netlify");
  });
});

describe("Site Settings' opening hours (#2578)", () => {
  it("offers the days of the week in order, each labelled by its short name", () => {
    const list = contactDetailFields().find((each) => each.name === "openingHours");
    if (list?.kind !== "list") throw new Error("no opening hours");
    const days = list.itemFields.find((each) => each.name === "days");

    expect(days?.kind === "multiChoice" && days.options).toEqual([
      { label: "Mon", value: "mon" },
      { label: "Tue", value: "tue" },
      { label: "Wed", value: "wed" },
      { label: "Thu", value: "thu" },
      { label: "Fri", value: "fri" },
      { label: "Sat", value: "sat" },
      { label: "Sun", value: "sun" },
    ]);
  });
});

describe("Site Settings' old addresses (#862)", () => {
  const pages: SettingsPage[] = [
    { id: "home", title: "Home", file: "index.html", target: true },
    { id: "about", title: "About", file: "about.html", target: true },
    { id: "lost", title: "Page not found", file: "404.html", target: false },
  ];
  const settings = defaultSiteSettings("Rosa's Bakery", "en");

  it("lists them under Search engines, each going to a page other than 'Page not found'", () => {
    const spec = siteSettingsSpec(settings, { images: [], imageUrl: () => "", pages });
    const values = toSettingsForm(settings);
    const fields = typeof spec.fields === "function" ? spec.fields(values) : spec.fields;
    const list = fields.find((each) => each.name === "keptAddresses");

    expect(list).toMatchObject({ kind: "list", group: "search", path: "search.keptAddresses" });
    if (list?.kind !== "list") throw new Error("no list");
    const page = list.itemFields.find((each) => each.name === "page");
    expect(page?.kind === "select" && page.options.map((option) => option.label)).toEqual([
      "Home (index.html)",
      "About (about.html)",
    ]);
    expect(list.newItem?.()).toEqual({ from: "", page: "home" });
  });

  it("says when a page has an old address now", () => {
    const values: SettingsForm = {
      ...toSettingsForm(settings),
      keptAddresses: [
        { id: "a", from: "old.html", page: "about" },
        { id: "b", from: "/about", page: "home" },
        // In any case: a folder on Windows or macOS would write it over the page (#862).
        { id: "c", from: "About.html", page: "home" },
      ],
    };

    expect(keptAddressClashes(values, pages)).toEqual([
      { path: ["search", "keptAddresses", 1, "from"], message: expect.any(String) },
      { path: ["search", "keptAddresses", 2, "from"], message: expect.any(String) },
    ]);
  });
});

describe("Site Settings' language, by name (6.12, CC-1)", () => {
  it("lists the languages by name, alphabetically, each storing its code", () => {
    const options = languageOptions("en-GB");
    expect(options).toHaveLength(SITE_LANGUAGES.length);
    expect(options).toContainEqual({ label: "German (Austria)", value: "de-AT" });
    expect(options).toContainEqual({ label: "English (United Kingdom)", value: "en-GB" });
    const names = options.map((option) => option.label);
    expect(names).toEqual(names.toSorted((a, b) => a.localeCompare(b, "en")));
  });

  it("keeps a language not on the list, shown as its code, so opening the dialog changes nothing", () => {
    expect(languageOptions("gd-GB")[0]).toEqual({ label: "gd-GB", value: "gd-GB" });
    expect(languageOptions("de")).not.toContainEqual({ label: "de", value: "de" });
  });

  it("is a choice in General, as the site's language", () => {
    const settings = defaultSiteSettings("Rosa's Bakery", "fr-CA");
    const spec = siteSettingsSpec(settings, { images: [], imageUrl: () => "" });
    const values = toSettingsForm(settings);
    const fields = typeof spec.fields === "function" ? spec.fields(values) : spec.fields;
    expect(fields.find((each) => each.name === "language")).toMatchObject({
      kind: "select",
      group: "general",
      path: "general.language",
    });
  });
});

describe("Site Settings' Labels on your site (6.12, CC-1)", () => {
  const settings = defaultSiteSettings("Rosa's Bakery", "de");

  it("offers every label but the cookie banner's text, by where it shows, in the site's language", () => {
    expect(CHANGEABLE_LABELS).not.toContain(CONSENT_MESSAGE_LABEL);
    expect(CHANGEABLE_LABELS.filter((key) => labelPlace(key) === undefined)).toEqual([]);
    // The contact buttons' (6.16) are with the other contact details.
    expect(labelPlace("siteText.contactButtons.call" as SiteTextKey)).toBe("contact");
    const options = labelOptions("de");
    expect(options.map((option) => option.value).toSorted()).toEqual(
      [...CHANGEABLE_LABELS].toSorted(),
    );
    expect(options).toContainEqual({ label: "Header and Footer: Menü", value: "siteText.menu" });
    expect(options).toContainEqual({ label: "Forms: Name", value: "siteText.form.name" });
    // Its placeholders in, as the label is.
    expect(options).toContainEqual({
      label: "Carousel: {n} von {total}",
      value: "siteText.slideOf",
    });
    // Made once per language, then again for another.
    expect(labelOptions("de")).toBe(options);
    expect(labelOptions("fr")).toContainEqual({
      label: "Header and Footer: Menu",
      value: "siteText.menu",
    });
    expect(labelOptions("fr")).not.toBe(options);
  });

  it("is a list in General, a new row the first label, without wording yet", () => {
    const spec = siteSettingsSpec(settings, { images: [], imageUrl: () => "" });
    const fields = typeof spec.fields === "function" ? spec.fields(toSettingsForm(settings)) : [];
    const list = fields.find((each) => each.name === "labels");
    expect(list).toMatchObject({ kind: "list", group: "general", path: "general.labels" });
    if (list?.kind !== "list") throw new Error("no list");
    expect(list.newItem?.()).toEqual({ key: labelOptions("de")[0]?.value, text: "" });
  });

  it("asks for a row's wording, and says when a label is changed twice", () => {
    const values: SettingsForm = {
      ...toSettingsForm(settings),
      labels: [
        { id: "a", key: "siteText.menu", text: "Speisekarte" },
        { id: "b", key: "siteText.close", text: "  " },
        { id: "c", key: "siteText.menu", text: "Karte" },
      ],
    };
    expect(labelIssues(values)).toEqual([
      { path: ["general", "labels", 1, "text"], message: expect.any(String) },
      { path: ["general", "labels", 2, "key"], message: expect.any(String) },
    ]);
  });
});

describe("Site Settings' Ask AI companies not to train on this site (6.15, CC-9)", () => {
  const settings = defaultSiteSettings("Rosa's Bakery", "en");
  const spec = siteSettingsSpec(settings, { images: [], imageUrl: () => "" });
  const fieldsFor = (values: SettingsForm) =>
    typeof spec.fields === "function" ? spec.fields(values) : spec.fields;

  it("is a tick box in General, off by default", () => {
    const values = toSettingsForm(settings);
    expect(values.askNoAiTraining).toBe(false);
    expect(fieldsFor(values).find((each) => each.name === "askNoAiTraining")).toMatchObject({
      kind: "toggle",
      group: "general",
      path: "search.askNoAiTraining",
    });
  });

  it("turns Help AI tools read your site off when ticked, and keeps it off while it's on", () => {
    const before = { ...toSettingsForm(settings), readableByAi: true };
    const ticked = spec.adjust?.({ ...before, askNoAiTraining: true }, before);
    expect(ticked).toMatchObject({ askNoAiTraining: true, readableByAi: false });
    if (ticked === undefined) throw new Error("no adjust");

    const readable = fieldsFor(ticked).find((each) => each.name === "readableByAi");
    expect(readable).toMatchObject({ disabled: true });
    expect(fieldsFor(before).find((each) => each.name === "readableByAi")).not.toHaveProperty(
      "disabled",
    );
    // Unticked again, AI tools' copies stay as they are: the owner turns them back on.
    expect(spec.adjust?.({ ...ticked, askNoAiTraining: false }, ticked)).toMatchObject({
      readableByAi: false,
    });
  });
});

describe("Site Settings' lists, each value labelled by its key (#2586)", () => {
  const fields = (own: Partial<SettingsForm> = {}) => {
    const settings = defaultSiteSettings("Rosa's Bakery", "en");
    const spec = siteSettingsSpec(settings, { images: [], imageUrl: () => "" });
    const values = { ...toSettingsForm(settings), ...own };
    return typeof spec.fields === "function" ? spec.fields(values) : spec.fields;
  };

  it("lists the business types after Not chosen", () => {
    const field = fields().find((each) => each.name === "businessType");
    expect(
      field?.kind === "select" ? field.options.map((option) => [option.value, option.label]) : [],
    ).toEqual([
      ["", "Not chosen"],
      ["food", "Food and drink"],
      ["beauty", "Beauty"],
      ["trades", "Trades"],
      ["services", "Services"],
      ["creative", "Creative"],
      ["shop", "Shop"],
      ["personal", "Personal"],
    ]);
  });

  it("offers Trades a kind that isn't a building trade, last, its default unchanged (#1556)", () => {
    const kind = fields({ businessType: "trades" }).find((each) => each.name === "businessKind");
    const options = kind?.kind === "select" ? kind.options : [];
    expect([options.at(0), options.at(-1)]).toEqual([
      { value: "", label: "Home and building trades" },
      { value: "LocalBusiness", label: "Local business" },
    ]);
  });

  it("offers Services a new app or product, last, its default unchanged (#1634)", () => {
    const kind = fields({ businessType: "services" }).find((each) => each.name === "businessKind");
    const options = kind?.kind === "select" ? kind.options : [];
    expect([options.at(0), options.at(-1)]).toEqual([
      { value: "", label: "Professional services" },
      { value: "Organization", label: "A new app or product" },
    ]);
  });

  it("lists the social networks, Other last", () => {
    const profiles = fields().find((each) => each.name === "profiles");
    const network =
      profiles?.kind === "list"
        ? profiles.itemFields.find((each) => each.name === "network")
        : undefined;
    expect(
      network?.kind === "select"
        ? network.options.map((option) => [option.value, option.label])
        : [],
    ).toEqual([
      ["facebook", "Facebook"],
      ["instagram", "Instagram"],
      ["x", "X"],
      ["linkedin", "LinkedIn"],
      ["youtube", "YouTube"],
      ["tiktok", "TikTok"],
      ["github", "GitHub"],
      ["custom", "Other"],
    ]);
  });
});
