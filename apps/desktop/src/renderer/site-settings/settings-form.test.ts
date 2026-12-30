import { plural, t } from "@webforge/i18n";
import {
  defaultSiteSettings,
  type MediaId,
  type SiteSettings,
  STYLE_BRIEF_MAX,
} from "@webforge/model";
import { describe, expect, it } from "vitest";
import { sessionWith } from "../testing/fixtures.js";
import {
  fromSettingsForm,
  keptAddressFile,
  type SettingsForm,
  saveSiteSettings,
  settingsSchema,
  toSettingsForm,
} from "./settings-form.js";

/** The form checked as the dialog checks it: the settings, or a message per model path. */
function checkSettings(form: SettingsForm, previous: SiteSettings) {
  const result = settingsSchema["~standard"].validate(fromSettingsForm(form, previous));
  if (result instanceof Promise) throw new Error("Not synchronous");
  if (result.issues === undefined) return { ok: true, settings: result.value } as const;
  const errors: Record<string, string> = {};
  for (const issue of result.issues) {
    const path = (issue.path ?? []).map((key) => String(typeof key === "object" ? key.key : key));
    errors[path.join(".")] ??= issue.message;
  }
  return { ok: false, errors } as const;
}

const full: SiteSettings = {
  general: {
    name: "Rosa's Bakery",
    description: "Fresh bread",
    language: "en-GB",
    logo: "logo" as MediaId,
    backToTop: true,
    businessType: "food",
    styleBrief: "Warm and calm, for families. No neon.",
  },
  address: { url: "https://www.rosasbakery.co.uk" },
  social: {
    profiles: [{ network: "instagram", url: "https://instagram.com/rosas" }],
    xHandle: "@rosas",
  },
  contact: {
    businessName: "Rosa's Bakery Ltd",
    email: "hello@rosasbakery.co.uk",
    phone: "+44 1234 567890",
    address: "1 High Street, Hightown",
    openingHours: [{ days: ["tue", "wed", "thu", "fri"], opens: "07:00", closes: "15:00" }],
    openingHoursNote: "Closed on bank holidays",
  },
  search: { allowIndexing: true, includeSitemap: false, readableByAi: true },
  analytics: { measurementId: "G-ABC123DEF4", consentBanner: true },
  forms: { service: { kind: "formspree", formId: "mzbqwxyz" } },
  allowedExternalUrls: ["https://maps.example.com/"],
};

const edit = (settings: SiteSettings, change: Partial<SettingsForm>): SettingsForm => ({
  ...toSettingsForm(settings),
  ...change,
});

describe("settings form", () => {
  it("turns settings into the form and back unchanged", () => {
    for (const settings of [full, defaultSiteSettings("My site", "en")]) {
      expect(checkSettings(toSettingsForm(settings), settings)).toEqual({ ok: true, settings });
    }
  });

  it("sets and clears the logo, storing nothing while none is chosen (HF-1)", () => {
    expect(toSettingsForm(full).logo).toBe("logo");
    const none = checkSettings(edit(full, { logo: undefined }), full);
    expect(none.ok && none.settings.general).not.toHaveProperty("logo");
  });

  it("turns the back-to-top button on and off, storing nothing when off (F-CM-9)", () => {
    expect(toSettingsForm(full).backToTop).toBe(true);
    const off = checkSettings(edit(full, { backToTop: false }), full);
    expect(off.ok && off.settings.general).not.toHaveProperty("backToTop");
  });

  it("turns AI tools' copies off, and leaves a site from before them as it was (F-EX-5)", () => {
    const off = checkSettings(edit(full, { readableByAi: false }), full);
    expect(off.ok && off.settings.search.readableByAi).toBe(false);

    const older: SiteSettings = { ...full, search: { allowIndexing: true, includeSitemap: true } };
    expect(toSettingsForm(older).readableByAi).toBe(false);
    expect(checkSettings(toSettingsForm(older), older)).toEqual({ ok: true, settings: older });
    const on = checkSettings(edit(older, { readableByAi: true }), older);
    expect(on.ok && on.settings.search.readableByAi).toBe(true);
  });

  it("sets and clears the business type, storing nothing while none is chosen (SEO-9)", () => {
    const shop = checkSettings(edit(full, { businessType: "shop" }), full);
    expect(shop.ok && shop.settings.general.businessType).toBe("shop");

    const none = checkSettings(edit(full, { businessType: "" }), full);
    expect(none.ok && "businessType" in none.settings.general).toBe(false);
  });

  it("keeps the search engines' verification codes, from the whole tags pasted too (3.15)", () => {
    const saved = checkSettings(
      edit(full, {
        googleVerification: '<meta name="google-site-verification" content="abcDEF123_-xyz" />',
        bingVerification: " 0123456789ABCDEF ",
      }),
      full,
    );
    expect(saved.ok && saved.settings.search.verification).toEqual({
      google: "abcDEF123_-xyz",
      bing: "0123456789ABCDEF",
    });
    expect(saved.ok && toSettingsForm(saved.settings).googleVerification).toBe("abcDEF123_-xyz");

    // Google's tag in Bing's field isn't saved under Bing's name: the field says what it is.
    const swapped = checkSettings(
      edit(full, {
        bingVerification: '<meta name="google-site-verification" content="abcDEF123_-xyz" />',
      }),
      full,
    );
    expect(!swapped.ok && swapped.errors["search.verification.bing"]).toBe(
      "That isn't Bing's verification code. Paste the code, or the whole msvalidate.01 tag from Bing Webmaster Tools.",
    );

    // Emptied, nothing is stored.
    const none = checkSettings(edit(full, { googleVerification: "", bingVerification: "" }), full);
    expect(none.ok && none.settings.search).not.toHaveProperty("verification");
    // Something that isn't a code says so, at its field.
    const wrong = checkSettings(edit(full, { googleVerification: "not a code!" }), full);
    expect(wrong.ok).toBe(false);
    expect(!wrong.ok && wrong.errors["search.verification.google"]).toBeDefined();
  });

  it("keeps the kind of business, its more precise type only when it's one of the kind's (3.15)", () => {
    const bakery = checkSettings(
      edit(full, { businessType: "food", businessKind: "Bakery" }),
      full,
    );
    expect(bakery.ok && bakery.settings.general).toMatchObject({
      businessType: "food",
      businessKind: "Bakery",
    });
    expect(bakery.ok && toSettingsForm(bakery.settings).businessKind).toBe("Bakery");

    // The kind's first, or another kind's, is "none more precise": nothing stored.
    for (const businessKind of ["", "FoodEstablishment", "Plumber"]) {
      const saved = checkSettings(edit(full, { businessType: "food", businessKind }), full);
      expect(saved.ok && saved.settings.general, businessKind).not.toHaveProperty("businessKind");
    }
    // A new app or product is one of Services' only (#1634), and hours typed first stay stored.
    const hours = full.contact.openingHours;
    for (const [businessType, kept] of [
      ["services", "Organization"],
      ["trades", undefined],
    ] as const) {
      const app = checkSettings(edit(full, { businessType, businessKind: "Organization" }), full);
      expect(app.ok && app.settings.general.businessKind).toBe(kept);
      expect(app.ok && app.settings.contact.openingHours).toEqual(hours);
    }
    const none = checkSettings(edit(full, { businessType: "", businessKind: "Bakery" }), full);
    expect(none.ok && none.settings.general).not.toHaveProperty("businessType");
  });

  it("keeps the price range and the place on the map, saying which number is wrong (3.15)", () => {
    const placed = checkSettings(
      edit(full, { priceRange: " ££ ", latitude: "54.326", longitude: "-2.747" }),
      full,
    );
    expect(placed.ok && placed.settings.contact).toMatchObject({
      priceRange: "££",
      geo: { latitude: 54.326, longitude: -2.747 },
    });

    const half = checkSettings(edit(full, { latitude: "54.326", longitude: "" }), full);
    expect(!half.ok && half.errors["contact.geo.longitude"]).toBe(
      "Type the longitude as a number between -180 and 180, such as -2.7470.",
    );
    const far = checkSettings(edit(full, { latitude: "95", longitude: "1" }), full);
    expect(!far.ok && far.errors["contact.geo.latitude"]).toBeDefined();
    const empty = checkSettings(edit(full, { latitude: "", longitude: "" }), full);
    expect(empty.ok && empty.settings.contact).not.toHaveProperty("geo");
  });

  it("leaves empty fields out, trims what was typed and tidies addresses and handles", () => {
    const form = edit(defaultSiteSettings("My site", "en"), {
      name: "  Rosa's  ",
      email: "  ",
      url: "https://www.example.com/",
      xHandle: "rosas",
      measurementId: "g-abc123def4",
      consentMessage: "  Cookies?  ",
      openingHours: [{ id: "a", days: ["fri", "mon"], opens: "09:00", closes: "17:00" }],
    });

    expect(fromSettingsForm(form, full)).toMatchObject({
      general: { name: "Rosa's" },
      address: { url: "https://www.example.com" },
      social: { xHandle: "@rosas" },
      analytics: { measurementId: "G-ABC123DEF4", consentMessage: "Cookies?" },
      contact: { openingHours: [{ days: ["mon", "fri"] }] },
      // What the dialog doesn't edit stays as it was.
      allowedExternalUrls: ["https://maps.example.com/"],
    });
    expect(fromSettingsForm(form, full)).not.toHaveProperty("contact.email");
    // An empty banner text is the standard one (3.8).
    expect(fromSettingsForm(edit(full, { consentMessage: " " }), full)).not.toHaveProperty(
      "analytics.consentMessage",
    );
  });

  it("keeps old addresses as files, from addresses copied from a browser too (#862)", () => {
    expect(keptAddressFile(" https://old.example/about-us.html?ref=1 ")).toBe("about-us.html");
    expect(keptAddressFile("/services/plumbing/")).toBe("services/plumbing.html");
    expect(keptAddressFile("team")).toBe("team.html");
    expect(keptAddressFile("  ")).toBe("");

    const settings = defaultSiteSettings("Rosa's Bakery", "en");
    const page = "AbCdEfGhIjKlMnOp";
    const form: SettingsForm = {
      ...toSettingsForm(settings),
      keptAddresses: [
        { id: "a", from: "/about-us", page },
        { id: "b", from: "", page },
        { id: "c", from: "old.html", page: "" },
      ],
    };
    expect(checkSettings(form, settings)).toEqual({
      ok: false,
      errors: {
        "search.keptAddresses.1.from": t("site.settings.error.keptAddress"),
        "search.keptAddresses.2.page": t("site.settings.error.keptAddressPage"),
      },
    });

    const first = form.keptAddresses[0];
    if (first === undefined) throw new Error("no address");
    const kept = checkSettings({ ...form, keptAddresses: [first] }, settings);
    expect(kept.ok && kept.settings.search.keptAddresses).toEqual([
      { from: "about-us.html", page },
    ]);
    // None at all stays absent, as before them.
    const none = checkSettings({ ...form, keptAddresses: [] }, settings);
    expect(none.ok && none.settings.search).not.toHaveProperty("keptAddresses");
    if (kept.ok) {
      expect(toSettingsForm(kept.settings).keptAddresses).toEqual([
        { id: "kept-0", from: "about-us.html", page },
      ]);
    }
  });

  it("sets and clears the form service", () => {
    const settings = defaultSiteSettings("My site", "en");
    const check = (change: Partial<SettingsForm>) =>
      checkSettings(edit(settings, change), settings);

    expect(check({ formService: "netlify" })).toMatchObject({
      settings: { forms: { service: { kind: "netlify" } } },
    });
    expect(check({ formService: "formsubmit", formValue: "hi@example.com" })).toMatchObject({
      settings: { forms: { service: { kind: "formsubmit", email: "hi@example.com" } } },
    });
    expect(
      check({ formService: "custom", formValue: "https://forms.example.com/in" }),
    ).toMatchObject({
      settings: { forms: { service: { kind: "custom" } } },
    });
    expect(check({ formService: "" })).toMatchObject({ settings: { forms: {} } });
    expect(toSettingsForm(full)).toMatchObject({ formService: "formspree", formValue: "mzbqwxyz" });
  });

  it("explains what to fix at each model path, in the settings' words or the editor's (2.21)", () => {
    const result = checkSettings(
      edit(full, {
        name: "",
        language: "English",
        url: "http://www.example.com/shop",
        email: "rosa at example",
        phone: "call us",
        xHandle: "@this-is-not-a-handle",
        measurementId: "UA-1234",
        profiles: [{ id: "a", network: "facebook", url: "facebook.com/rosas" }],
        openingHours: [{ id: "b", days: [], opens: "7am", closes: "15:00" }],
        formService: "web3forms",
        formValue: "not-a-key",
      }),
      full,
    );

    expect(result).toEqual({
      ok: false,
      errors: {
        // Empty or too long: the editor's general words.
        "general.name": "Fill in this field.",
        "general.language": "Use a language code such as en or en-GB.",
        "address.url":
          "Use the site's address starting with https://, such as https://www.example.com, without a page or folder.",
        "social.profiles.0.url": "Use the profile's full address, starting with https://.",
        "social.xHandle": "Use your X username, such as @rosasbakery.",
        "contact.email": "Use an email address such as hello@example.com.",
        "contact.phone": "Use a phone number such as +44 1234 567890.",
        "contact.openingHours.0.days": "Choose at least one day.",
        "contact.openingHours.0.opens": "Use a time such as 09:00.",
        "analytics.measurementId": "Use a measurement ID such as G-ABC123DEF4.",
        "forms.service.accessKey": "Use the access key from Web3Forms.",
      },
    });
  });
});

describe("saveSiteSettings", () => {
  it("names every section a save changed, and none for a change outside them (R10)", () => {
    const session = sessionWith();
    const before = session.history.document.getState().settings;
    const labels = () => session.history.state.getState().entries.map((entry) => entry.label);

    saveSiteSettings(session, {
      ...before,
      general: { ...before.general, name: "Rosa's" },
      analytics: { ...before.analytics, measurementId: "G-ABC123DEF4" },
    });
    expect(labels()).toEqual(["Changed Site Settings: General and Analytics"]);

    // Allowed external addresses are set elsewhere (C8), not in a section of the dialog.
    saveSiteSettings(session, {
      ...session.history.document.getState().settings,
      allowedExternalUrls: ["https://maps.example.com"],
    });
    expect(labels().at(-1)).toBe("Changed Site Settings");
  });

  it("names the undo step for one of General's pictures changed alone (HF-1, HH-2)", () => {
    const session = sessionWith();
    const before = session.history.document.getState().settings;
    const labels = () => session.history.state.getState().entries.map((entry) => entry.label);

    saveSiteSettings(session, {
      ...before,
      general: { ...before.general, logoOnDark: "media-light" as MediaId },
    });
    expect(labels()).toEqual(["Changed Logo for dark backgrounds"]);
    const now = () => session.history.document.getState().settings;
    saveSiteSettings(session, {
      ...now(),
      general: { ...now().general, logo: "media-logo" as MediaId },
    });
    expect(labels().at(-1)).toBe("Changed Logo");

    // With anything else: the sections, as before.
    saveSiteSettings(session, {
      ...now(),
      general: { ...now().general, name: "Rosa's", icon: "media-mark" as MediaId },
    });
    expect(labels().at(-1)).toBe("Changed Site Settings: General");
  });

  it("saves as one labelled undo step, and does nothing when nothing changed", () => {
    const session = sessionWith();
    const before = session.history.document.getState().settings;

    expect(saveSiteSettings(session, before)).toBe(false);
    // The same settings with their keys in another order, as the dialog builds them, change nothing.
    const { general, ...rest } = before;
    expect(
      saveSiteSettings(session, {
        ...rest,
        general: { language: general.language, name: general.name },
      }),
    ).toBe(false);
    expect(
      saveSiteSettings(session, { ...before, contact: { ...before.contact, phone: "+44 1" } }),
    ).toBe(true);

    const { entries } = session.history.state.getState();
    // Named for the section it changed (R10), as the dialog names it.
    expect(entries.map((entry) => entry.label)).toEqual(["Changed Site Settings: Contact & hours"]);
    expect(session.history.document.getState().settings.contact.phone).toBe("+44 1");
    session.history.undo();
    expect(session.history.document.getState().settings).toEqual(before);
  });
});

describe("the site's labels in the owner's words (6.12, CC-1)", () => {
  const labelled: SiteSettings = {
    ...full,
    general: { ...full.general, labels: { "siteText.menu": "Our menu", "siteText.close": "Shut" } },
  };

  it("shows each changed label as a row, and saves them by key", () => {
    const form = toSettingsForm(labelled);
    expect(form.labels.map(({ key, text }) => ({ key, text }))).toEqual([
      { key: "siteText.menu", text: "Our menu" },
      { key: "siteText.close", text: "Shut" },
    ]);
    expect(checkSettings(form, labelled)).toEqual({ ok: true, settings: labelled });
  });

  it("trims the wording, and saves none at all once every row is gone", () => {
    const rows = [{ id: "a", key: "siteText.menu", text: "  Our menu " }];
    expect(checkSettings(edit(full, { labels: rows }), full)).toMatchObject({
      ok: true,
      settings: { general: { labels: { "siteText.menu": "Our menu" } } },
    });
    const none = checkSettings(edit(labelled, { labels: [] }), labelled);
    expect(none.ok && none.settings.general).not.toHaveProperty("labels");
  });

  it("keeps the style brief through a Save from any section, trimmed, and clears it (AS-1)", () => {
    // fromSettingsForm rebuilds General field by field: a value it misses is lost on Save.
    const edits: readonly Partial<SettingsForm>[] = [
      { name: "Rosa's" },
      { url: "https://rosas.example" },
      { xHandle: "rosas" },
      { email: "hello@rosas.example" },
      { allowIndexing: false },
    ];
    for (const change of edits) {
      const saved = checkSettings(edit(full, change), full);
      expect(saved.ok && saved.settings.general.styleBrief, JSON.stringify(change)).toBe(
        full.general.styleBrief,
      );
    }
    const trimmed = checkSettings(edit(full, { styleBrief: "  Bold, for students.  " }), full);
    expect(trimmed.ok && trimmed.settings.general.styleBrief).toBe("Bold, for students.");
    const cleared = checkSettings(edit(full, { styleBrief: " " }), full);
    expect(cleared.ok && cleared.settings.general).not.toHaveProperty("styleBrief");
    // The box has no hard cap, so a long paste stays whole: Save says it's too long (§9.1).
    expect(
      checkSettings(edit(full, { styleBrief: "a".repeat(STYLE_BRIEF_MAX + 1) }), full),
    ).toEqual({
      ok: false,
      errors: { "general.styleBrief": plural("form.error.tooLong", STYLE_BRIEF_MAX) },
    });
  });

  it("names the undo step for the style brief when only it changed (AS-1)", () => {
    const session = sessionWith();
    const before = session.history.document.getState().settings;
    const labels = () => session.history.state.getState().entries.map((entry) => entry.label);
    saveSiteSettings(session, {
      ...before,
      general: { ...before.general, styleBrief: "Warm and calm." },
    });
    expect(labels()).toEqual(["Changed Style brief"]);
    const { styleBrief: _, ...general } = session.history.document.getState().settings.general;
    saveSiteSettings(session, { ...before, general });
    expect(labels()).toEqual(["Changed Style brief", "Changed Style brief"]);
  });

  it("names the undo step for the labels when only they changed", () => {
    const session = sessionWith();
    const before = session.history.document.getState().settings;
    const labels = () => session.history.state.getState().entries.map((entry) => entry.label);

    saveSiteSettings(session, {
      ...before,
      general: { ...before.general, labels: { "siteText.menu": "Our menu" } },
    });
    expect(labels()).toEqual([t("site.settings.history.labels")]);
    expect(labels()).toEqual(["Changed Labels on your site"]);

    saveSiteSettings(session, {
      ...before,
      general: { ...before.general, name: "Rosa's", labels: { "siteText.menu": "Menu, please" } },
    });
    expect(labels().at(-1)).toBe("Changed Site Settings: General");

    session.history.undo();
    session.history.undo();
    expect(session.history.document.getState().settings).toEqual(before);
  });
});

describe("asking AI companies not to train on the site (6.15, CC-9)", () => {
  it("saves it only when ticked, as in files from before it", () => {
    const off = checkSettings(edit(full, { askNoAiTraining: false }), full);
    expect(off.ok && off.settings.search).not.toHaveProperty("askNoAiTraining");
    const on = checkSettings(edit(full, { askNoAiTraining: true, readableByAi: false }), full);
    expect(on).toMatchObject({ ok: true, settings: { search: { askNoAiTraining: true } } });
    expect(toSettingsForm(on.ok ? on.settings : full).askNoAiTraining).toBe(true);
  });
});
