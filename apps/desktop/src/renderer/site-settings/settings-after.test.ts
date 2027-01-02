import {
  fileKey,
  type MediaId,
  type PageId,
  type SiteDoc,
  type SiteSettings,
  sameJson,
  siteSettingsSchema,
} from "@webforge/model";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { sessionWith } from "../testing/fixtures.js";
import { codeSpec, type SavedCode, saveSiteCode, toCodeForm } from "./code-part.js";
import {
  fromSettingsForm,
  SECTIONS,
  settingsAfter,
  settingsSchema,
  toSettingsForm,
} from "./settings-form.js";
import { siteSettingsSpec } from "./settings-sections.js";

// Settings open while the site changes, then saved (#3126): what only one side changed has that
// side's value, and what both changed has the person's.

/** Each setting, or set of them that means something only whole, as its section and its keys. */
const SETTINGS: readonly (readonly [(typeof SECTIONS)[number], ...string[]])[] = [
  ["general", "name"],
  ["general", "description"],
  ["general", "language"],
  ["general", "icon"],
  ["general", "logo"],
  ["general", "logoOnDark"],
  ["general", "backToTop"],
  ["general", "businessType", "businessKind"],
  ["general", "labels"],
  ["general", "styleBrief"],
  ["address", "url"],
  ["social", "profiles"],
  ["social", "shareImage"],
  ["social", "xHandle"],
  ["contact", "businessName"],
  ["contact", "email"],
  ["contact", "phone"],
  ["contact", "address"],
  ["contact", "openingHours"],
  ["contact", "openingHoursNote"],
  ["contact", "priceRange"],
  ["contact", "geo"],
  ["search", "allowIndexing"],
  ["search", "includeSitemap"],
  ["search", "readableByAi", "askNoAiTraining"],
  ["analytics", "measurementId"],
  ["analytics", "consentBanner"],
  ["analytics", "consentMessage"],
  ["forms", "service"],
];

/** Compared by code or by entry below, not whole. */
const IN_PARTS = { search: ["verification", "keptAddresses"] };

const maybe = <T>(value: fc.Arbitrary<T>) => fc.option(value, { nil: undefined });
const words = fc.constantFrom("Fresh bread", "Warm and calm", "Open daily");
const media = maybe(fc.constantFrom("media-a", "media-b").map((id) => id as MediaId));
const code = maybe(fc.constantFrom("abcdefgh1", "abcdefgh2", "abcdefgh3"));

const settingsArb: fc.Arbitrary<SiteSettings> = fc
  .record({
    general: fc
      .record({
        name: fc.constantFrom("Rosa's", "Rosa's Bakery", "Bread"),
        description: maybe(words),
        language: fc.constantFrom("en", "en-GB", "de"),
        icon: media,
        logo: media,
        logoOnDark: media,
        backToTop: fc.constantFrom(undefined, true),
        business: fc.constantFrom(
          {},
          { businessType: "food" },
          { businessType: "food", businessKind: "Bakery" },
          { businessType: "shop", businessKind: "Florist" },
          { businessType: "personal" },
        ),
        labels: maybe(fc.constantFrom({ "siteText.menu": "Speisekarte" }, { "siteText.b": "B" })),
        styleBrief: maybe(words),
      })
      .map(({ business, ...rest }) => ({ ...rest, ...business })),
    address: fc.record({ url: maybe(fc.constantFrom("https://a.example", "https://b.example")) }),
    social: fc.record({
      profiles: fc.constantFrom(
        [],
        [{ network: "facebook", url: "https://facebook.com/rosa" }],
        [{ network: "x", url: "https://x.com/rosa" }],
      ),
      shareImage: media,
      // Stored with and without its `@`, which the form adds.
      xHandle: maybe(fc.constantFrom("@rosa", "rosa", "@bread")),
    }),
    contact: fc.record({
      businessName: maybe(words),
      email: maybe(fc.constantFrom("a@rosa.example", "b@rosa.example")),
      phone: maybe(fc.constantFrom("+44 1234 567890", "01134960000")),
      address: maybe(words),
      openingHours: fc.constantFrom(
        [],
        [{ days: ["mon"], opens: "09:00", closes: "17:00" }],
        // Stored out of the week's order, which the form puts right.
        [{ days: ["tue", "mon"], opens: "08:00", closes: "12:00" }],
      ),
      openingHoursNote: maybe(words),
      priceRange: maybe(fc.constantFrom("££", "£10–£30")),
      geo: maybe(
        fc.record({ latitude: fc.constantFrom(1, 51.5), longitude: fc.constantFrom(2, -0.1) }),
      ),
    }),
    search: fc
      .record({
        allowIndexing: fc.boolean(),
        includeSitemap: fc.boolean(),
        ai: fc.constantFrom(
          {},
          { readableByAi: false },
          { readableByAi: true },
          { askNoAiTraining: true },
          { readableByAi: false, askNoAiTraining: true },
        ),
        google: code,
        bing: code,
      })
      .map(({ ai, google, bing, ...rest }) => ({
        ...rest,
        ...ai,
        ...(google === undefined && bing === undefined ? {} : { verification: { google, bing } }),
      })),
    analytics: fc.record({
      measurementId: maybe(fc.constantFrom("G-ABC123DEF4", "G-AAAA1111")),
      consentBanner: fc.boolean(),
      consentMessage: maybe(words),
    }),
    forms: fc.record({
      service: maybe(
        fc.constantFrom(
          { kind: "formspree", formId: "abcd1234" },
          { kind: "formsubmit", email: "a@rosa.example" },
          { kind: "netlify" },
        ),
      ),
    }),
    allowedExternalUrls: fc.constant([]),
  })
  // As stored: nothing set is nothing there.
  .map((settings) => siteSettingsSchema.parse(JSON.parse(JSON.stringify(settings))));

type Loose = Readonly<Record<string, Readonly<Record<string, unknown>> | undefined>>;
const loose = (settings: SiteSettings) => settings as unknown as Loose;
const settingIn = (settings: SiteSettings, [section, ...keys]: (typeof SETTINGS)[number]) =>
  Object.fromEntries(keys.map((key) => [key, loose(settings)[section]?.[key]]));

/** `settings` as the form gives them back, checked as its Save checks them. */
function throughForm(settings: SiteSettings, opened: SiteSettings): SiteSettings {
  const result = settingsSchema["~standard"].validate(
    fromSettingsForm(toSettingsForm(settings), opened),
  );
  if (result instanceof Promise || result.issues !== undefined) {
    throw new Error(`Save stops: ${JSON.stringify(result)}`);
  }
  return result.value;
}

/** `opened` with the settings of `from` that `which` picks. */
function changedBy(opened: SiteSettings, from: SiteSettings, which: readonly boolean[]) {
  const changed = structuredClone(opened) as unknown as Record<string, Record<string, unknown>>;
  SETTINGS.forEach((setting, at) => {
    const section = changed[setting[0]];
    if (which[at] === true && section !== undefined)
      Object.assign(section, settingIn(from, setting));
  });
  const verification = {
    ...(which.at(-2) === true ? from : opened).search.verification,
    bing: (which.at(-1) === true ? from : opened).search.verification?.bing,
  };
  Object.assign(changed.search ?? {}, {
    verification: Object.values(verification).some(Boolean) ? verification : undefined,
  });
  return siteSettingsSchema.parse(JSON.parse(JSON.stringify(changed)));
}

const which = fc.array(fc.boolean(), {
  minLength: SETTINGS.length + 2,
  maxLength: SETTINGS.length + 2,
});

const siteNow = (settings: SiteSettings): SiteDoc => ({
  ...sessionWith().history.document.getState(),
  settings,
});

describe("Site Settings saved over a site that changed meanwhile (#3126)", () => {
  it("counts every setting the schema has, so a new one is compared here too", () => {
    const listed = SECTIONS.flatMap((section) => [
      ...SETTINGS.filter((each) => each[0] === section).flatMap(([, ...keys]) =>
        keys.map((key) => `${section}.${key}`),
      ),
      ...(section === "search" ? IN_PARTS.search.map((key) => `${section}.${key}`) : []),
    ]);
    const shape = siteSettingsSchema.shape;
    const all = SECTIONS.flatMap((section) =>
      Object.keys(shape[section].shape).map((key) => `${section}.${key}`),
    );
    expect(listed.toSorted()).toEqual(all.toSorted());
  });

  it("keeps each side's changes, the person's where both changed one, and can be saved again", () => {
    fc.assert(
      fc.property(
        settingsArb,
        settingsArb,
        settingsArb,
        which,
        which,
        (opened, mine, others, iChanged, theyChanged) => {
          const now = changedBy(opened, others, theyChanged);
          const saved = throughForm(changedBy(opened, mine, iChanged), opened);
          const untouched = throughForm(opened, opened);

          const after = settingsAfter(siteNow(now), opened, saved);

          for (const setting of SETTINGS) {
            const person = !sameJson(settingIn(untouched, setting), settingIn(saved, setting));
            expect(
              sameJson(settingIn(after, setting), settingIn(person ? saved : now, setting)),
              setting.join(" "),
            ).toBe(true);
          }
          for (const engine of ["google", "bing"] as const) {
            const was = untouched.search.verification?.[engine];
            const mineNow = saved.search.verification?.[engine];
            expect(after.search.verification?.[engine]).toBe(
              was === mineNow ? now.search.verification?.[engine] : mineNow,
            );
          }
          // It's a site's settings, and the form opens on it with nothing to put right.
          expect(siteSettingsSchema.parse(after)).toEqual(after);
          const form = toSettingsForm(after);
          const media = { images: [], imageUrl: () => "", onNetlify: true, pages: [] };
          expect(siteSettingsSpec(after, media).check?.(form) ?? []).toEqual([]);
          expect(form.readableByAi && form.askNoAiTraining).toBe(false);
          // A kind that isn't its business type's would be dropped here.
          expect(settingIn(throughForm(after, after), ["general", "businessKind"])).toEqual(
            settingIn(after, ["general", "businessKind"]),
          );
        },
      ),
    );
  });

  it("gives the site's own settings when nothing was changed", () => {
    fc.assert(
      fc.property(settingsArb, settingsArb, (opened, now) => {
        const after = settingsAfter(siteNow(now), opened, throughForm(opened, opened));
        expect(sameJson(after, now)).toBe(true);
      }),
    );
  });
});

describe("the old addresses kept working, entry by entry (#3126)", () => {
  const start = sessionWith().history.document.getState();
  const home = start.homePageId;
  /** A site whose only page beside the Home page is at `about.html`, keeping `kept`. */
  function siteKeeping(kept: readonly { from: string; page: PageId }[]): SiteDoc {
    const site = structuredClone(start);
    const homePage = site.pages[home];
    if (homePage === undefined) throw new Error("no Home page");
    const about = "about" as PageId;
    site.pages[about] = { ...homePage, id: about, slug: "about", title: "About" };
    site.pageOrder.push(about);
    return {
      ...site,
      settings: {
        ...site.settings,
        search: {
          ...site.settings.search,
          ...(kept.length === 0 ? {} : { keptAddresses: [...kept] }),
        },
      },
    };
  }
  const keptArb = fc.uniqueArray(
    fc.record({
      from: fc.constantFrom("old.html", "older.html", "menu.html", "shop/cakes.html", "team.html"),
      page: fc.constantFrom(home, "about" as PageId),
    }),
    { selector: ({ from }) => from },
  );
  const byFile = (site: SiteDoc | SiteSettings) =>
    new Map(
      ("settings" in site ? site.settings : site).search.keptAddresses?.map((each) => [
        fileKey(each.from),
        each.page,
      ]) ?? [],
    );

  it("keeps what either side added, and takes out what either took out", () => {
    fc.assert(
      fc.property(keptArb, keptArb, keptArb, (opened, mine, others) => {
        const before = siteKeeping(opened);
        const now = siteKeeping(others);
        const saved = throughForm(siteKeeping(mine).settings, before.settings);

        const after = settingsAfter(now, before.settings, saved);

        const was = byFile(before);
        for (const file of [
          "old.html",
          "older.html",
          "menu.html",
          "shop/cakes.html",
          "team.html",
        ]) {
          const mineNow = byFile(saved).get(file);
          expect(byFile(after).get(file)).toBe(
            was.get(file) === mineNow ? byFile(now).get(file) : mineNow,
          );
        }
        expect(siteSettingsSchema.parse(after)).toEqual(after);
        // None is no list at all, as before there were any (ADR 0012).
        if (byFile(after).size === 0) expect(after.search).not.toHaveProperty("keptAddresses");
      }),
    );
  });

  it("drops an address a page has taken meanwhile, and the oldest past the limit", () => {
    const before = siteKeeping([]);
    const added = siteKeeping([{ from: "about.html", page: home }]).settings;
    expect(
      settingsAfter(before, before.settings, throughForm(added, before.settings)).search,
    ).not.toHaveProperty("keptAddresses");

    const many = Array.from({ length: 200 }, (_, at) => ({ from: `old-${at}.html`, page: home }));
    const mine = siteKeeping([{ from: "mine.html", page: home }]).settings;
    const kept = settingsAfter(siteKeeping(many), before.settings, mine).search.keptAddresses ?? [];
    expect(kept).toHaveLength(200);
    expect(kept.at(0)?.from).toBe("old-1.html");
    expect(kept.at(-1)?.from).toBe("mine.html");
  });
});

describe("Custom Code saved over a site that changed meanwhile (#3126)", () => {
  const text = fc.constantFrom("", "a{}", "b{}", "<p>c</p>");
  const url = fc.constantFrom("https://a.example", "https://b.example", "https://c.example");
  const codeArb: fc.Arbitrary<SavedCode> = fc.record({
    code: fc.record({ css: text, js: text, head: text, bodyEnd: text }),
    allowedExternalUrls: fc.uniqueArray(url),
  });
  const PARTS = ["css", "js", "head", "bodyEnd"] as const;
  const withCode = (site: SiteDoc, { code: own, allowedExternalUrls }: SavedCode): SiteDoc => ({
    ...site,
    code: own,
    settings: { ...site.settings, allowedExternalUrls: [...allowedExternalUrls] },
  });

  it("keeps each side's parts and addresses, and says only what the person wrote", () => {
    fc.assert(
      fc.property(codeArb, codeArb, codeArb, (first, mine, others) => {
        const opened = withCode(sessionWith().history.document.getState(), first);
        const session = sessionWith(withCode(opened, others));
        const written: [string, string][] = [];
        session.onCodeWritten((before, after) => written.push([before, after]));
        // As the dialog gives it: through the form, checked.
        const result = codeSpec().schema["~standard"].validate(
          codeSpec().toModel(toCodeForm(withCode(opened, mine))),
        );
        if (result instanceof Promise || result.issues !== undefined) throw new Error("stopped");

        const changed = saveSiteCode(session, result.value, opened);

        const after = session.history.document.getState();
        for (const part of PARTS) {
          const person = first.code[part] !== mine.code[part];
          expect(after.code[part]).toBe((person ? mine : others).code[part]);
        }
        const has = (list: SavedCode, each: string) => list.allowedExternalUrls.includes(each);
        for (const each of ["https://a.example", "https://b.example", "https://c.example"]) {
          const person = has(first, each) !== has(mine, each);
          expect(after.settings.allowedExternalUrls.includes(each)).toBe(
            has(person ? mine : others, each),
          );
        }
        expect(session.history.entries()).toHaveLength(changed ? 1 : 0);
        // Only parts the person changed, over what they saw; the addresses over the list now.
        const edits = PARTS.filter((part) => first.code[part] !== mine.code[part]).map((part) => [
          first.code[part],
          mine.code[part],
        ]);
        const lists = [
          others.allowedExternalUrls.join("\n"),
          after.settings.allowedExternalUrls.join("\n"),
        ];
        const expected = lists[0] === lists[1] ? edits : [...edits, lists];
        expect(written.map(String).toSorted()).toEqual(
          changed ? expected.map(String).toSorted() : [],
        );
      }),
    );
  });
});
