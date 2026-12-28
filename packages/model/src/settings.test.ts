import { describe, expect, it } from "vitest";
import { z } from "zod";
import { collectionIdSchema, mediaIdSchema, pageIdSchema } from "./ids.js";
import {
  CONSENT_MESSAGE_LABEL,
  defaultSiteSettings,
  onlyStyleBriefChanged,
  SITE_LABEL_MAX,
  settingsPictures,
  siteLabelsOf,
  siteSettingsSchema,
  verificationCodeOf,
  verificationCodeSchema,
  webAddressSchema,
} from "./settings.js";
import { picturePathsIn, settingsWithPictures } from "./testing.js";

describe("the pictures Site Settings hold (#2948)", () => {
  const empty = defaultSiteSettings("Bakery", "en");

  it("gives every one the schema has a field for, by its use", () => {
    const { settings, pictures } = settingsWithPictures(empty);

    expect(
      Object.fromEntries(settingsPictures(settings).map(({ use, mediaId }) => [use, mediaId])),
    ).toEqual(
      Object.fromEntries(
        Object.entries(pictures).map(([path, id]) => [path.split(".").at(-1), id]),
      ),
    );
    // The fields there are today: a search of the schema that finds none fails here.
    expect(Object.keys(pictures).sort()).toEqual([
      "general.icon",
      "general.logo",
      "general.logoOnDark",
      "social.shareImage",
    ]);
  });

  it("gives none for a new site, and one picture once for each use", () => {
    expect(settingsPictures(empty)).toEqual([]);
    const id = mediaIdSchema.parse("brand");
    const twice = { ...empty, general: { ...empty.general, logo: id, icon: id } };
    expect(settingsPictures(twice)).toEqual([
      { use: "logo", mediaId: id },
      { use: "icon", mediaId: id },
    ]);
  });

  it("is tested by a search of the schema that misses no picture: it throws instead", () => {
    const paths = (field: z.ZodType) => picturePathsIn(z.strictObject({ a: z.object({ field }) }));

    expect(paths(mediaIdSchema.nullable().optional())).toEqual([["a", "field"]]);
    expect(paths(z.array(pageIdSchema))).toEqual([]);
    expect(() => paths(z.array(z.object({ id: mediaIdSchema })))).toThrow("a.field holds pictures");
    expect(() => paths(z.record(z.string(), mediaIdSchema))).toThrow("a.field holds pictures");
    expect(() => paths(z.union([z.string(), mediaIdSchema]))).toThrow("a.field holds pictures");
    // A copy of the schema, or another kind of id.
    expect(() => paths(mediaIdSchema.describe("The logo"))).toThrow("a.field holds an id");
    expect(() => paths(collectionIdSchema)).toThrow("a.field holds an id");
    expect(() => paths(z.unknown())).toThrow("a.field is a unknown");
  });
});

describe("verification codes (3.15, SEO-8)", () => {
  it("takes the code from what was pasted: the code, or the whole tag", () => {
    expect(verificationCodeOf(" abcDEF123_-xyz ", "google")).toBe("abcDEF123_-xyz");
    const google = '<meta name="google-site-verification" content="abcDEF123_-xyz" />';
    expect(verificationCodeOf(google, "google")).toBe("abcDEF123_-xyz");
    const bing = "<meta name='msvalidate.01' content='0123456789ABCDEF'>";
    expect(verificationCodeOf(bing, "bing")).toBe("0123456789ABCDEF");
    // Another engine's tag stays as pasted, which isn't a code: the field says so.
    expect(verificationCodeOf(google, "bing")).toBe(google);
    expect(verificationCodeSchema.safeParse(verificationCodeOf(google, "bing")).success).toBe(
      false,
    );
  });

  it("accepts Google's and Bing's codes, and nothing that could break out of the tag", () => {
    expect(verificationCodeSchema.safeParse("abcDEF123_-xyz").success).toBe(true);
    expect(verificationCodeSchema.safeParse("0123456789ABCDEF").success).toBe(true);
    for (const wrong of ["", "short", 'a"><script>', "has spaces in it"]) {
      expect(verificationCodeSchema.safeParse(wrong).success, wrong).toBe(false);
    }
  });
});

const full = {
  general: {
    name: "Rosa's Bakery",
    description: "Fresh bread in Hightown",
    language: "en-GB",
    icon: "logo",
  },
  address: { url: "https://www.rosas-bakery.co.uk" },
  social: {
    profiles: [{ network: "instagram", url: "https://instagram.com/rosasbakery" }],
    shareImage: "shop",
    xHandle: "@rosasbakery",
  },
  contact: {
    businessName: "Rosa's Bakery Ltd",
    email: "hello@rosas-bakery.co.uk",
    phone: "+44 1234 567890",
    address: "1 High Street\nHightown",
    openingHours: [{ days: ["tue", "wed", "thu", "fri"], opens: "07:00", closes: "15:00" }],
    openingHoursNote: "Closed on bank holidays",
  },
  search: { allowIndexing: true, includeSitemap: false },
  analytics: { measurementId: "G-ABC123XYZ", consentBanner: true },
  forms: { service: { kind: "formspree", formId: "xyzzabcd" } },
  allowedExternalUrls: ["https://widgets.example.com"],
};

describe("siteSettingsSchema", () => {
  it("accepts complete settings and the defaults of a new site", () => {
    expect(siteSettingsSchema.parse(full)).toEqual(full);
    const defaults = defaultSiteSettings("Rosa's Bakery", "en");
    expect(siteSettingsSchema.parse(defaults)).toEqual(defaults);
    // AI tools' copies are off until the person turns them on (3.15, SEO-12).
    expect(defaults.search).toEqual({
      allowIndexing: true,
      includeSitemap: true,
      readableByAi: false,
    });
    expect(defaults.analytics.consentBanner).toBe(true);
  });

  it.each([
    ["an empty site name", { general: { ...full.general, name: "" } }],
    ["a language name instead of a tag", { general: { ...full.general, language: "English" } }],
    ["an invalid e-mail address", { contact: { ...full.contact, email: "rosa@" } }],
    ["a phone number with letters", { contact: { ...full.contact, phone: "call us" } }],
    [
      "opening hours with an impossible time",
      {
        contact: {
          ...full.contact,
          openingHours: [{ days: ["mon"], opens: "25:00", closes: "15:00" }],
        },
      },
    ],
    [
      "opening hours without days",
      {
        contact: { ...full.contact, openingHours: [{ days: [], opens: "07:00", closes: "15:00" }] },
      },
    ],
    [
      "a social link that isn't a web address",
      { social: { profiles: [{ network: "x", url: "x" }] } },
    ],
    [
      "an unknown network",
      { social: { profiles: [{ network: "myspace", url: "https://example.com" }] } },
    ],
    [
      "a GA4 id in another format",
      { analytics: { measurementId: "UA-1234-1", consentBanner: true } },
    ],
    ["a form service without its id", { forms: { service: { kind: "formspree" } } }],
    ["an unknown section", { extra: {} }],
    // Destinations live beside the site document now (4.4a, ADR 0018 §2).
    ["publish destinations", { publish: { destinations: [] } }],
  ])("rejects %s", (_name, change) => {
    expect(siteSettingsSchema.safeParse({ ...full, ...change }).success).toBe(false);
  });
});

describe("webAddressSchema", () => {
  it.each(["https://example.com", "https://www.example.co.uk/"])("accepts %s", (url) => {
    expect(webAddressSchema.parse(url)).toBe(url);
  });

  it.each([
    "http://example.com",
    "https://example.com/about",
    "https://example.com/?a=1",
    "https://example.com/#top",
    "https://user@example.com",
    "example.com",
    "https://localhost",
  ])("rejects %s", (url) => {
    expect(webAddressSchema.safeParse(url).success).toBe(false);
  });
});

describe("the site's labels in the owner's words (6.12, CC-1)", () => {
  const settings = defaultSiteSettings("Rosa's Bakery", "de");

  it("keeps the changed labels by key, and none when absent", () => {
    const labels = { "siteText.menu": "Speisekarte", "siteText.backToTop": "Hoch" };
    const parsed = siteSettingsSchema.parse({
      ...settings,
      general: { ...settings.general, labels },
    });
    expect(parsed.general.labels).toEqual(labels);
    expect(siteSettingsSchema.parse(settings).general.labels).toBeUndefined();
  });

  it("refuses a key that isn't a site label, an empty wording and the consent message", () => {
    for (const labels of [
      { "site.settings.name": "Name" },
      { "siteText.menu": "   " },
      { "siteText.menu": "x".repeat(SITE_LABEL_MAX + 1) },
      // The banner's own text (3.8) stays where it was.
      { [CONSENT_MESSAGE_LABEL]: "Cookies?" },
    ]) {
      const general = { ...settings.general, labels };
      expect(
        siteSettingsSchema.safeParse({ ...settings, general }).success,
        JSON.stringify(labels),
      ).toBe(false);
    }
  });

  it("gives the changed labels and the banner's own text as one set", () => {
    expect(siteLabelsOf(settings)).toEqual({});
    const general = { ...settings.general, labels: { "siteText.menu": "Speisekarte" } };
    const analytics = { ...settings.analytics, consentMessage: " Cookies? " };
    expect(siteLabelsOf({ ...settings, general, analytics })).toEqual({
      "siteText.menu": "Speisekarte",
      [CONSENT_MESSAGE_LABEL]: "Cookies?",
    });
  });
});

describe("a change to the style brief alone (AS-1, 5.54)", () => {
  const before = defaultSiteSettings("Rosa's Bakery", "en");
  const briefed = { ...before, general: { ...before.general, styleBrief: "Warm and calm" } };

  it("is the brief written, changed or cleared, and nothing else", () => {
    expect(onlyStyleBriefChanged(before, briefed)).toBe(true);
    expect(onlyStyleBriefChanged(briefed, before)).toBe(true);
    expect(onlyStyleBriefChanged(briefed, briefed)).toBe(false);
  });

  it("isn't when another setting changes with it, in General or elsewhere", () => {
    const renamed = { ...briefed, general: { ...briefed.general, name: "Rosa's" } };
    const moved = { ...briefed, address: { url: "https://rosas.example" } };
    expect(onlyStyleBriefChanged(before, renamed)).toBe(false);
    expect(onlyStyleBriefChanged(before, moved)).toBe(false);
  });
});
