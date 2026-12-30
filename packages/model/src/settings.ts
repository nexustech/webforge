import { z } from "zod";
import { type MediaId, mediaIdSchema, pageIdSchema } from "./ids.js";
import { phoneNumberSchema, webUrlSchema } from "./link.js";
import { sameJson } from "./same-json.js";
import { isDeviceName } from "./site-path.js";

/** A BCP 47 language tag for `<html lang>`, e.g. `en` or `en-GB`. */
export const languageTagSchema = z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/);

/** The longest name the site can have (F-SET-1). */
export const SITE_NAME_MAX = 100;
/**
 * The longest name the person can give a version (Save Version…, 4.6; Rename…, #1484): what the
 * editor's requests, its list and a site's ZIP hold a version's name to.
 */
export const VERSION_NAME_MAX = 100;
/** The longest description the site can have for search results; as a page's (X3). */
export const SITE_DESCRIPTION_MAX = 300;

/**
 * The longest style brief (AS-1, 5.54): a few lines in the person's own words, and room for the
 * quick start's *Tell us about your business*, which becomes the first one.
 */
export const STYLE_BRIEF_MAX = 2000;
/** Contact details (F-SET-1): the business name, its postal address and a note on its hours. */
export const BUSINESS_NAME_MAX = 200;
export const POSTAL_ADDRESS_MAX = 500;
export const OPENING_HOURS_NOTE_MAX = 300;
/** The consent banner's own text (3.8), in place of the standard one. */
export const CONSENT_MESSAGE_MAX = 300;
/** A label of the site in the owner's own words (6.12): "Menu", "Accept all". */
export const SITE_LABEL_MAX = 300;
/** An X handle: up to 15 letters, digits and underscores, with or without its `@`. */
export const X_HANDLE_MAX = 16;
/** A GA4 Measurement ID: `G-` and 4 to 12 capitals or digits (B4). */
export const MEASUREMENT_ID_MAX = 14;

/** Optional text: absent until the user types something. */
const text = (max: number) => z.string().max(max).optional();

/**
 * A label of the exported site by its key in the app's catalogues (6.12, CC-1): `siteText.menu`.
 * The model doesn't know the catalogue, so a key it lacks is kept and does nothing.
 */
export const siteLabelKeySchema = z
  .string()
  .regex(/^siteText\.[A-Za-z0-9.]+$/)
  .max(100);

/**
 * The key of the consent banner's message (3.8): its own text, `analytics.consentMessage`, is that
 * label in the owner's words, kept where it was before labels could be changed (6.12).
 */
export const CONSENT_MESSAGE_LABEL = "siteText.consent.message";

/**
 * The site's public address, e.g. `https://www.example.com` (X3): https only, nothing after the
 * host, so sitemap and canonical URLs can be built from it.
 */
export const webAddressSchema = z
  .url({ protocol: /^https$/, hostname: z.regexes.domain })
  .regex(/^https:\/\/[^/?#@]+\/?$/, "Use only the address, without a page or folder");

/**
 * The kinds of business a site can be for (UX-29, QS-1): the templates' business types, which the
 * quick start asks first and Site Settings keeps for search engines (SEO-1, SEO-9).
 */
export const BUSINESS_TYPES = [
  "food",
  "beauty",
  "trades",
  "services",
  "creative",
  "shop",
  "personal",
] as const;

/** One of {@link BUSINESS_TYPES}. */
export type BusinessType = (typeof BUSINESS_TYPES)[number];

/** Social networks with their own icon; anything else is `custom`. */
export const SOCIAL_NETWORKS = [
  "facebook",
  "instagram",
  "x",
  "linkedin",
  "youtube",
  "tiktok",
  "github",
  "custom",
] as const;

export const socialProfileSchema = z.strictObject({
  network: z.enum(SOCIAL_NETWORKS),
  url: webUrlSchema,
});

/** A link to the site's page on a social network, from Site Settings → Social & sharing. */
export type SocialProfile = z.infer<typeof socialProfileSchema>;

/** The days of the week, Monday first, as opening hours store them. */
export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

/** A day of the week, as opening hours store it. */
export type Day = (typeof DAYS)[number];

const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);

/** Days that share the same hours, e.g. Tuesday to Friday, 07:00–15:00. */
export const openingHoursSchema = z.strictObject({
  days: z.array(z.enum(DAYS)).min(1),
  opens: time,
  closes: time,
});

/** See {@link openingHoursSchema}. */
export type OpeningHours = z.infer<typeof openingHoursSchema>;

/**
 * Where forms send submissions by default (B3, B6). None of these values is a secret: each one
 * ends up in the exported HTML.
 */
export const formServiceSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("formspree"), formId: z.string().regex(/^[A-Za-z0-9]{4,32}$/) }),
  z.strictObject({ kind: z.literal("web3forms"), accessKey: z.uuid() }),
  z.strictObject({ kind: z.literal("formsubmit"), email: z.email() }),
  z.strictObject({ kind: z.literal("netlify") }),
  z.strictObject({ kind: z.literal("custom"), url: webUrlSchema }),
]);

/** See {@link formServiceSchema}. */
export type FormService = z.infer<typeof formServiceSchema>;

/**
 * Site Settings (X3, F-SET-1), grouped like the dialog's sections. Components can show these values
 * through bindings, so a phone number typed once appears everywhere.
 */
/** A GA4 Measurement ID (B4): `G-` and 4 to 12 capitals or digits. */
export const measurementIdSchema = z
  .string()
  .regex(new RegExp(`^G-[A-Z0-9]{4,${MEASUREMENT_ID_MAX - 2}}$`));

/**
 * A search engine's site verification code (3.15, SEO-8): what Google's `google-site-verification`
 * or Bing's `msvalidate.01` tag holds as its `content`.
 */
export const verificationCodeSchema = z.string().regex(/^[A-Za-z0-9_-]{8,100}$/);

/** The `<meta name>` each search engine's verification tag has (3.15, SEO-8). */
export const VERIFICATION_TAGS = {
  google: "google-site-verification",
  bing: "msvalidate.01",
} as const;

/**
 * The verification code in what the person pasted for search engine `engine` (3.15, SEO-8): the
 * code itself, or the whole `<meta … content="…">` tag the console shows, from which its `content`
 * is taken when its `name` is that engine's. Another engine's tag is left as pasted, which isn't a
 * code, so the field says so rather than save it under the wrong name.
 */
export function verificationCodeOf(pasted: string, engine: keyof typeof VERIFICATION_TAGS): string {
  const tag = /<meta\b[^>]*>/i.exec(pasted)?.[0];
  if (tag === undefined) return pasted.trim();
  const attribute = (name: string) =>
    new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, "i").exec(tag)?.[1];
  const content = attribute("content");
  return attribute("name")?.toLowerCase() === VERIFICATION_TAGS[engine] && content !== undefined
    ? content.trim()
    : pasted.trim();
}

/**
 * The schema.org types a business of each type can be marked up as (3.15, SEO-1), the first its
 * default. A personal site is no business: it has none, and is marked up as a website only.
 */
export const BUSINESS_KINDS = {
  food: ["FoodEstablishment", "CafeOrCoffeeShop", "Restaurant", "Bakery", "BarOrPub"],
  beauty: ["HealthAndBeautyBusiness", "HairSalon", "BeautySalon", "NailSalon", "DaySpa"],
  trades: [
    "HomeAndConstructionBusiness",
    "Plumber",
    "Electrician",
    "GeneralContractor",
    "HousePainter",
    "Locksmith",
    "RoofingContractor",
    // A garage (4.11, AIB-4): the Trades template and the Workshop theme already suit one.
    "AutoRepair",
    // One that isn't a building trade, such as the Repair template's phone and laptop shop (#1556).
    "LocalBusiness",
  ],
  services: [
    "ProfessionalService",
    "AccountingService",
    "LegalService",
    "FinancialService",
    // An app, an online service or a product, with nowhere to visit (#1634): see isPlaceKind.
    "Organization",
  ],
  creative: ["LocalBusiness"],
  shop: ["Store", "ClothingStore", "BookStore", "Florist", "GiftShop", "HomeGoodsStore"],
  personal: [],
} as const satisfies Readonly<Record<BusinessType, readonly string[]>>;

/** Every schema.org type in {@link BUSINESS_KINDS}. */
const ALL_BUSINESS_KINDS = Object.values(BUSINESS_KINDS).flat() as [string, ...string[]];

/** One of {@link BUSINESS_KINDS}' types. */
export type BusinessKind = (typeof BUSINESS_KINDS)[BusinessType][number];

/**
 * The schema.org type a business of `type` is marked up as: `kind` when it's one of its type's,
 * else the type's first; none for a personal site, which is no business.
 */
export function businessKindOf(
  type: BusinessType,
  kind: string | undefined,
): BusinessKind | undefined {
  const kinds: readonly BusinessKind[] = BUSINESS_KINDS[type];
  return kinds.find((each) => each === kind) ?? kinds[0];
}

/**
 * Whether a business of `kind` is somewhere people go: every kind but a new app or product
 * (#1634), which has no opening hours, price range or place on a map to tell search engines.
 */
export const isPlaceKind = (kind: BusinessKind): boolean => kind !== "Organization";

/** The longest price range a business may give (Google's `priceRange`): "££", "£10–£30". */
export const PRICE_RANGE_MAX = 30;

/** The most old addresses a site keeps working (#862): a site's renames, not a host's rules. */
export const KEPT_ADDRESSES_MAX = 200;

/**
 * An old address of a page, as its file (`about-us.html`, `services/plumbing.html`): up to three
 * levels, each a letter or digit then letters, digits, `-` or `_`, ending in `.html`, and none a
 * Windows device name. Typed by hand too, for an address from an older website.
 */
export const keptAddressFileSchema = z
  .string()
  .max(200)
  .regex(/^(?:[A-Za-z0-9][A-Za-z0-9_-]*\/){0,2}[A-Za-z0-9][A-Za-z0-9_-]*\.html$/)
  // Windows can't write a file or folder named for a device (`con.html`), as for pages (R16).
  .refine((file) => !file.split("/").some(isDeviceName));

/**
 * An old address kept working (#862, SEO-5, G7): the export writes a page there that sends
 * visitors and search engines on to `page`, wherever it is now.
 */
const keptAddressSchema = z.strictObject({
  from: keptAddressFileSchema,
  page: pageIdSchema,
});

/** See {@link keptAddressSchema}. */
export type KeptAddress = z.infer<typeof keptAddressSchema>;

export const siteSettingsSchema = z.strictObject({
  general: z.strictObject({
    name: z.string().min(1).max(SITE_NAME_MAX),
    description: text(SITE_DESCRIPTION_MAX),
    language: languageTagSchema,
    /** Source image for the favicon and app icons. */
    icon: mediaIdSchema.optional(),
    /**
     * The business's logo (HF-1, 5.37), a picture from Media: the Header shows it in place of the
     * site's name or beside it. None when absent, as before format 18.
     */
    logo: mediaIdSchema.optional(),
    /**
     * The logo for dark backgrounds (HH-2), a picture from Media: the Header shows it in place of
     * `logo` where it sits on a dark colour, a photo under a dark overlay among them. The logo
     * there too when absent, as before format 22.
     */
    logoOnDark: mediaIdSchema.optional(),
    /**
     * A back-to-top button on every page (F-CM-9, 2.9), shown once the visitor has scrolled down;
     * a page can leave it out (`hideBackToTop`). Off when absent, as in files from before it.
     */
    backToTop: z.boolean().optional(),
    /**
     * The kind of business the site is for (SEO-9, 3.11b): the quick start's first answer, which
     * search engines' structured data starts from (SEO-1, 3.15). Unknown when absent, so no new
     * format.
     */
    businessType: z.enum(BUSINESS_TYPES).optional(),
    /**
     * Its schema.org type within {@link BUSINESS_KINDS}' list for its type (3.15, SEO-1); the
     * type's first when absent, or when it isn't one of that type's.
     */
    businessKind: z.enum(ALL_BUSINESS_KINDS).optional(),
    /**
     * The site's own labels the owner has put in their own words (6.12, CC-1), by label key,
     * each in place of the one in the site's language: "Speisekarte" for `siteText.menu`. Only
     * the changed ones; none when absent (ADR 0012). The consent banner's message is
     * `analytics.consentMessage`, as before.
     */
    labels: z
      .record(siteLabelKeySchema, z.string().trim().min(1).max(SITE_LABEL_MAX))
      .refine((labels) => !Object.hasOwn(labels, CONSENT_MESSAGE_LABEL))
      .optional(),
    /**
     * The style brief (AS-1, 5.54): how the site should look and feel, in the person's own words
     * (its mood, who it's for, what to avoid). AI apps and the assistant read it before styling,
     * and may only propose a change to it, which always asks. Never exported, logged or counted as
     * a known fact. None when absent, so no new format.
     */
    styleBrief: z.string().trim().min(1).max(STYLE_BRIEF_MAX).optional(),
  }),
  address: z.strictObject({ url: webAddressSchema.optional() }),
  social: z.strictObject({
    profiles: z.array(socialProfileSchema),
    /** Default `og:image`; pages can override it. */
    shareImage: mediaIdSchema.optional(),
    xHandle: z
      .string()
      .regex(new RegExp(`^@?[A-Za-z0-9_]{1,${X_HANDLE_MAX - 1}}$`))
      .optional(),
  }),
  contact: z.strictObject({
    businessName: text(BUSINESS_NAME_MAX),
    email: z.email().optional(),
    phone: phoneNumberSchema.optional(),
    address: text(POSTAL_ADDRESS_MAX),
    openingHours: z.array(openingHoursSchema),
    /** E.g. "Closed on bank holidays". */
    openingHoursNote: text(OPENING_HOURS_NOTE_MAX),
    /** How much it costs, as people say it (3.15, SEO-1): "££", "£10–£30". */
    priceRange: text(PRICE_RANGE_MAX),
    /** Where it is on a map (3.15, SEO-1), for the structured data; typed or from a map link. */
    geo: z
      .strictObject({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
      })
      .optional(),
  }),
  search: z.strictObject({
    allowIndexing: z.boolean(),
    includeSitemap: z.boolean(),
    /**
     * *Help AI tools read your site* (F-EX-5, 3.5): `llms.txt` and a Markdown copy of each page in
     * the export. Off unless the person turns it on (3.15, SEO-12): search engines don't read
     * them. Off when absent (ADR 0012: an optional field whose absence keeps the old meaning
     * needs no new format); a site made since 3.5 keeps the value it stored.
     */
    readableByAi: z.boolean().optional(),
    /**
     * *Ask AI companies not to train on this site* (6.15, CC-9): the export's `robots.txt` asks the
     * known AI training crawlers to stay away. A request, not a block. It turns *Help AI tools read
     * your site* off, which would say the opposite; the export ignores that while this is on. Off
     * when absent (ADR 0012).
     */
    askNoAiTraining: z.boolean().optional(),
    /**
     * The codes Google Search Console and Bing Webmaster Tools give to prove the site is the
     * owner's (3.15, SEO-8), written as their `<meta>` tags: no account or network here. None when
     * absent (ADR 0012).
     */
    verification: z
      .strictObject({
        google: verificationCodeSchema.optional(),
        bing: verificationCodeSchema.optional(),
      })
      .optional(),
    /**
     * Old addresses of the site's pages that keep working (#862, SEO-5): kept when a published
     * page's address changes, or added by hand, listed in Site Settings. None when absent (ADR
     * 0012).
     */
    keptAddresses: z.array(keptAddressSchema).max(KEPT_ADDRESSES_MAX).optional(),
  }),
  analytics: z.strictObject({
    /** GA4 Measurement ID (B4). */
    measurementId: measurementIdSchema.optional(),
    /** The consent banner; on by default once analytics is on (B7). */
    consentBanner: z.boolean(),
    /** The banner's own text, in place of the standard one (3.8); none for the standard text. */
    consentMessage: text(CONSENT_MESSAGE_MAX),
  }),
  forms: z.strictObject({ service: formServiceSchema.optional() }),
  /** External addresses the user allowed in Custom HTML (C8). */
  allowedExternalUrls: z.array(webUrlSchema),
});

/** See {@link siteSettingsSchema}. */
export type SiteSettings = z.infer<typeof siteSettingsSchema>;

/** A picture Site Settings hold: what the site uses it as, and which one in Media it is. */
type SettingsPicture = {
  readonly use: "logo" | "logoOnDark" | "icon" | "shareImage";
  readonly mediaId: MediaId;
};

/**
 * The pictures `settings` hold, each with its use (#2948): the one list of them, for whatever asks
 * whether a file is used. Site Settings' only: a page's own share image, a post's picture and the
 * files the menu links to (`menuFileLinks`) are used outside the elements too, and are
 * counted apart. A new field that holds a picture is added here; the tests find it in
 * {@link siteSettingsSchema} and fail until it is.
 */
export function settingsPictures({ general, social }: SiteSettings): readonly SettingsPicture[] {
  const pictures = [
    { use: "logo", mediaId: general.logo },
    { use: "logoOnDark", mediaId: general.logoOnDark },
    { use: "icon", mediaId: general.icon },
    { use: "shareImage", mediaId: social.shareImage },
  ] as const;
  return pictures.flatMap(({ use, mediaId }) => (mediaId === undefined ? [] : [{ use, mediaId }]));
}

/**
 * Settings of a new site: everything optional left empty, search engines allowed, and AI tools
 * helped to read it (F-EX-5).
 */
export function defaultSiteSettings(name: string, language: string): SiteSettings {
  return {
    general: { name, language },
    address: {},
    social: { profiles: [] },
    contact: { openingHours: [] },
    search: { allowIndexing: true, includeSitemap: true, readableByAi: false },
    analytics: { consentBanner: true },
    forms: {},
    allowedExternalUrls: [],
  };
}

/**
 * The site's labels in the owner's own words (6.12, CC-1), by label key: what Site Settings'
 * *Labels on your site* changed, and the consent banner's own message as its label. Empty when the
 * site says everything in its language's words.
 */
export function siteLabelsOf(settings: SiteSettings): Readonly<Record<string, string>> {
  const message = settings.analytics.consentMessage?.trim() ?? "";
  return {
    ...settings.general.labels,
    ...(message === "" ? {} : { [CONSENT_MESSAGE_LABEL]: message }),
  };
}

/**
 * Whether the style brief is all that changed from `before` to `after` (AS-1, 5.54): such a change
 * is undone as *Changed Style brief*, from Site Settings' Save or an AI's `updateSettings`.
 */
export function onlyStyleBriefChanged(before: SiteSettings, after: SiteSettings): boolean {
  const { styleBrief: briefBefore, ...generalBefore } = before.general;
  const { styleBrief: briefAfter, ...generalAfter } = after.general;
  return (
    briefBefore !== briefAfter &&
    sameJson({ ...before, general: generalBefore }, { ...after, general: generalAfter })
  );
}
