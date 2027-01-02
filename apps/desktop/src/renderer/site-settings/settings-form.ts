import type { FormSchema } from "@webforge/editor-ui";
import { formatList, t } from "@webforge/i18n";
import {
  BUSINESS_KINDS,
  BUSINESS_TYPES,
  type BusinessType,
  DAYS,
  type Day,
  fileKey,
  KEPT_ADDRESSES_MAX,
  type MediaId,
  onlyStyleBriefChanged,
  type SiteDoc,
  type SiteSettings,
  type SOCIAL_NETWORKS,
  sameJson,
  siteSettingsSchema,
  tidyKeptAddresses,
  verificationCodeOf,
} from "@webforge/model";
import type { EditorSession } from "../editor/editor-session.js";
import "../shell/form-messages.js";
import { keepNewer, keepNewerEntries } from "./keep-newer.js";

/** The days of the week, in the order the dialog shows them: the model's, Monday first. */
export { DAYS };

/** Where forms send submissions by default (B3, B6); `""` is none chosen yet. */
export const FORM_SERVICES = [
  "",
  "formspree",
  "web3forms",
  "formsubmit",
  "netlify",
  "custom",
] as const;

/** A form service, or `""` for none. */
type FormServiceKind = (typeof FORM_SERVICES)[number];

/**
 * What the Site Settings dialog edits: every value as the user types it (empty strings for empty
 * fields), so the form can hold invalid input until Save checks it. Rows of profiles and opening
 * hours have ids while the dialog is open, which saving leaves out.
 */
export type SettingsForm = {
  readonly name: string;
  readonly description: string;
  /** The style brief (AS-1, 5.54): how the site should look and feel, for AIs. */
  readonly styleBrief: string;
  readonly language: string;
  readonly icon: MediaId | undefined;
  /** The business's logo, which the Header shows (HF-1). */
  readonly logo: MediaId | undefined;
  /** The logo for dark backgrounds, which the Header shows on a dark colour (HH-2). */
  readonly logoOnDark: MediaId | undefined;
  /** A back-to-top button on every page that doesn't hide it (F-CM-9). */
  readonly backToTop: boolean;
  /** The business type (SEO-9), or `""` for none chosen. */
  readonly businessType: BusinessType | "";
  /** Its schema.org type within it (3.15, SEO-1), or `""` for the type's own. */
  readonly businessKind: string;
  /**
   * The site's labels in the owner's own words (6.12, CC-1): each row a label's key and its
   * wording, as typed.
   */
  readonly labels: readonly {
    readonly id: string;
    readonly key: string;
    readonly text: string;
  }[];
  readonly url: string;
  readonly profiles: readonly {
    readonly id: string;
    readonly network: (typeof SOCIAL_NETWORKS)[number];
    readonly url: string;
  }[];
  readonly shareImage: MediaId | undefined;
  readonly xHandle: string;
  readonly businessName: string;
  readonly email: string;
  readonly phone: string;
  readonly address: string;
  readonly openingHours: readonly {
    readonly id: string;
    readonly days: readonly Day[];
    readonly opens: string;
    readonly closes: string;
  }[];
  readonly openingHoursNote: string;
  /** The price range and the place on the map, as typed (3.15, SEO-1). */
  readonly priceRange: string;
  readonly latitude: string;
  readonly longitude: string;
  readonly allowIndexing: boolean;
  readonly includeSitemap: boolean;
  readonly readableByAi: boolean;
  /** Asking AI companies not to train on the site, in `robots.txt` (6.15, CC-9). */
  readonly askNoAiTraining: boolean;
  /** Google's and Bing's verification codes, or the tags they come in (3.15, SEO-8). */
  readonly googleVerification: string;
  readonly bingVerification: string;
  /** Old addresses kept working (#862): each as typed, and the page it goes to. */
  readonly keptAddresses: readonly {
    readonly id: string;
    readonly from: string;
    readonly page: string;
  }[];
  readonly measurementId: string;
  readonly consentBanner: boolean;
  readonly consentMessage: string;
  readonly formService: FormServiceKind;
  /** The chosen form service's one value: a form ID, an access key, an email address or a URL. */
  readonly formValue: string;
};

/** The form for `settings`, as the dialog opens with it. */
export function toSettingsForm(settings: SiteSettings): SettingsForm {
  const { general, address, social, contact, search, analytics, forms } = settings;
  const service = forms.service;
  return {
    name: general.name,
    description: general.description ?? "",
    styleBrief: general.styleBrief ?? "",
    language: general.language,
    icon: general.icon,
    logo: general.logo,
    logoOnDark: general.logoOnDark,
    backToTop: general.backToTop === true,
    businessType: general.businessType ?? "",
    businessKind: general.businessKind ?? "",
    labels: Object.entries(general.labels ?? {}).map(([key, text], index) => ({
      id: `label-${index}`,
      key,
      text,
    })),
    url: address.url ?? "",
    profiles: social.profiles.map((profile, index) => ({ id: `profile-${index}`, ...profile })),
    shareImage: social.shareImage,
    xHandle: social.xHandle ?? "",
    businessName: contact.businessName ?? "",
    email: contact.email ?? "",
    phone: contact.phone ?? "",
    address: contact.address ?? "",
    priceRange: contact.priceRange ?? "",
    latitude: contact.geo === undefined ? "" : String(contact.geo.latitude),
    longitude: contact.geo === undefined ? "" : String(contact.geo.longitude),
    openingHours: contact.openingHours.map((hours, index) => ({
      id: `hours-${index}`,
      ...hours,
      days: [...hours.days],
    })),
    openingHoursNote: contact.openingHoursNote ?? "",
    allowIndexing: search.allowIndexing,
    includeSitemap: search.includeSitemap,
    readableByAi: search.readableByAi === true,
    askNoAiTraining: search.askNoAiTraining === true,
    googleVerification: search.verification?.google ?? "",
    bingVerification: search.verification?.bing ?? "",
    keptAddresses: (search.keptAddresses ?? []).map((kept, index) => ({
      id: `kept-${index}`,
      from: kept.from,
      page: kept.page,
    })),
    measurementId: analytics.measurementId ?? "",
    consentBanner: analytics.consentBanner,
    consentMessage: analytics.consentMessage ?? "",
    formService: service?.kind ?? "",
    formValue:
      service === undefined
        ? ""
        : service.kind === "formspree"
          ? service.formId
          : service.kind === "web3forms"
            ? service.accessKey
            : service.kind === "formsubmit"
              ? service.email
              : service.kind === "custom"
                ? service.url
                : "",
  };
}

/** `{ [key]: value }` for a non-empty trimmed value, so empty fields stay absent. */
function optional<K extends string>(key: K, value: string): { [P in K]?: string } {
  const trimmed = value.trim();
  return (trimmed === "" ? {} : { [key]: trimmed }) as { [P in K]?: string };
}

/**
 * The search engines' verification codes (3.15, SEO-8), each the code alone though the whole tag
 * was pasted; absent when neither is set.
 */
function verificationOf(form: SettingsForm): { verification?: Record<string, string> } {
  const verification = {
    ...optional("google", verificationCodeOf(form.googleVerification, "google")),
    ...optional("bing", verificationCodeOf(form.bingVerification, "bing")),
  };
  return Object.keys(verification).length === 0 ? {} : { verification };
}

/**
 * An old address as the site's file, from what was typed (#862): an address copied from a
 * browser (`https://rosas.example/about-us.html`), a path (`/about-us`) or a file name, ending in
 * `.html`. Empty stays empty, for the schema to say it's missing.
 */
export function keptAddressFile(typed: string): string {
  const path = typed
    .trim()
    .replace(/^https?:\/\/[^/]*/i, "")
    .replace(/[?#].*$/, "")
    .replace(/^\/+|\/+$/g, "");
  return path === "" || path.endsWith(".html") ? path : `${path}.html`;
}

/** The old addresses kept working (#862); absent when there are none, as before them. */
function keptAddressesOf(form: SettingsForm): { keptAddresses?: { from: string; page: string }[] } {
  const kept = form.keptAddresses.map(({ from, page }) => ({ from: keptAddressFile(from), page }));
  return kept.length === 0 ? {} : { keptAddresses: kept };
}

/**
 * The kind of business (3.15, SEO-1): its type, and its schema.org type when that is one of the
 * type's other than its first, which is what none means.
 */
function businessOf(form: SettingsForm): { businessType?: string; businessKind?: string } {
  const type = BUSINESS_TYPES.find((each) => each === form.businessType);
  if (type === undefined) return {};
  const kinds: readonly string[] = BUSINESS_KINDS[type];
  return kinds.indexOf(form.businessKind) > 0
    ? { businessType: type, businessKind: form.businessKind }
    : { businessType: type };
}

/**
 * The place on the map (3.15, SEO-1), when either is typed: numbers, which the model checks, and
 * a missing or unreadable one left as not a number so the field says so.
 */
function geoOf(form: SettingsForm): { geo?: { latitude: number; longitude: number } } {
  if (form.latitude.trim() === "" && form.longitude.trim() === "") return {};
  const number = (typed: string) => (typed.trim() === "" ? Number.NaN : Number(typed.trim()));
  return { geo: { latitude: number(form.latitude), longitude: number(form.longitude) } };
}

/**
 * The labels in the owner's words (6.12), by key; absent when there are none, as before them. A row
 * left empty says nothing: Site Settings' check asks for its wording before saving.
 */
function labelsOf(form: SettingsForm): { labels?: Record<string, string> } {
  const labels = Object.fromEntries(
    form.labels
      .filter((row) => row.text.trim() !== "")
      .map((row) => [row.key, row.text.trim()] as const),
  );
  return Object.keys(labels).length === 0 ? {} : { labels };
}

function formServiceOf(form: SettingsForm): Record<string, string> | undefined {
  const value = form.formValue.trim();
  switch (form.formService) {
    case "":
      return undefined;
    case "formspree":
      return { kind: "formspree", formId: value };
    case "web3forms":
      return { kind: "web3forms", accessKey: value };
    case "formsubmit":
      return { kind: "formsubmit", email: value };
    case "netlify":
      return { kind: "netlify" };
    case "custom":
      return { kind: "custom", url: value };
  }
}

/**
 * The settings the form describes, unchecked: `previous` supplies what the dialog doesn't edit
 * (allowed external addresses). {@link settingsSchema} checks it.
 */
export function fromSettingsForm(form: SettingsForm, previous: SiteSettings): unknown {
  const service = formServiceOf(form);
  const handle = form.xHandle.trim();
  return {
    general: {
      name: form.name.trim(),
      ...optional("description", form.description),
      ...optional("styleBrief", form.styleBrief),
      language: form.language.trim(),
      ...(form.icon === undefined ? {} : { icon: form.icon }),
      ...(form.logo === undefined ? {} : { logo: form.logo }),
      ...(form.logoOnDark === undefined ? {} : { logoOnDark: form.logoOnDark }),
      // Absent when off, as in files from before it.
      ...(form.backToTop ? { backToTop: true } : {}),
      ...businessOf(form),
      ...labelsOf(form),
    },
    address: optional("url", form.url.trim().replace(/\/$/, "")),
    social: {
      profiles: form.profiles.map((profile) => ({
        network: profile.network,
        url: profile.url.trim(),
      })),
      ...(form.shareImage === undefined ? {} : { shareImage: form.shareImage }),
      ...(handle === "" ? {} : { xHandle: handle.startsWith("@") ? handle : `@${handle}` }),
    },
    contact: {
      ...optional("businessName", form.businessName),
      ...optional("email", form.email),
      ...optional("phone", form.phone),
      ...optional("address", form.address),
      openingHours: form.openingHours.map((hours) => ({
        // In the week's order, whatever order they were ticked in.
        days: DAYS.filter((day) => hours.days.includes(day)),
        opens: hours.opens,
        closes: hours.closes,
      })),
      ...optional("openingHoursNote", form.openingHoursNote),
      ...optional("priceRange", form.priceRange),
      ...geoOf(form),
    },
    search: {
      allowIndexing: form.allowIndexing,
      includeSitemap: form.includeSitemap,
      // Absent means off (F-EX-5): a site from before it keeps it absent until it's turned on.
      ...(form.readableByAi || previous.search.readableByAi !== undefined
        ? { readableByAi: form.readableByAi }
        : {}),
      // Absent when off (6.15), as in files from before it.
      ...(form.askNoAiTraining ? { askNoAiTraining: true } : {}),
      ...verificationOf(form),
      ...keptAddressesOf(form),
    },
    analytics: {
      ...optional("measurementId", form.measurementId.toUpperCase()),
      consentBanner: form.consentBanner,
      ...optional("consentMessage", form.consentMessage),
    },
    forms: service === undefined ? {} : { service },
    allowedExternalUrls: previous.allowedExternalUrls,
  };
}

/**
 * The settings' own wording for problems the editor's general words can't describe: a value that
 * isn't in the form it should be (a language code, a web address, a phone number, an ID), by its
 * path with list positions as `*` (2.21, decision 4). Too long or empty says so in general words.
 */
const MESSAGES: Readonly<Record<string, Parameters<typeof t>[0]>> = {
  "general.language": "site.settings.error.language",
  "address.url": "site.settings.error.webAddress",
  "social.profiles.*.url": "site.settings.error.profileUrl",
  "social.xHandle": "site.settings.error.xHandle",
  "contact.email": "site.settings.error.email",
  "contact.phone": "site.settings.error.phone",
  "contact.openingHours.*.days": "site.settings.error.days",
  "contact.openingHours.*.opens": "site.settings.error.time",
  "contact.openingHours.*.closes": "site.settings.error.time",
  "analytics.measurementId": "site.settings.error.measurementId",
  "contact.geo.latitude": "site.settings.error.latitude",
  "contact.geo.longitude": "site.settings.error.longitude",
  "search.verification.google": "site.settings.error.googleVerification",
  "search.verification.bing": "site.settings.error.bingVerification",
  "search.keptAddresses.*.from": "site.settings.error.keptAddress",
  "search.keptAddresses.*.page": "site.settings.error.keptAddressPage",
  "forms.service.formId": "site.settings.error.formspree",
  "forms.service.accessKey": "site.settings.error.web3forms",
  "forms.service.email": "site.settings.error.email",
  "forms.service.url": "site.settings.error.formUrl",
};

/** Whether `issue` is text too long or missing, which general words say best. */
const sizeProblem = (issue: { readonly code: string; readonly origin?: string }) =>
  (issue.code === "too_big" || issue.code === "too_small") && issue.origin === "string";

/**
 * Site Settings' schema for the form (X3, F-SET-1, 2.21): the model's own, with the settings' own
 * wording for a value in the wrong form ({@link MESSAGES}) and the editor's general words for the
 * rest. Its issues are at the model's paths, which the form's fields name.
 */
export const settingsSchema: FormSchema<SiteSettings> = {
  "~standard": {
    validate: (value) => {
      const parsed = siteSettingsSchema.safeParse(value);
      if (parsed.success) return { value: parsed.data };
      return {
        issues: parsed.error.issues.map((issue) => {
          const pattern = issue.path
            .map((part) => (typeof part === "number" ? "*" : String(part)))
            .join(".");
          const own = MESSAGES[pattern];
          return {
            path: issue.path,
            message: own === undefined || sizeProblem(issue) ? issue.message : t(own),
          };
        }),
      };
    },
  },
};

/**
 * Site Settings' sections, in the dialog's order (F-SET-1); each is a group of the settings, and
 * each field's first path part names its section.
 */
export const SECTIONS = [
  "general",
  "address",
  "social",
  "contact",
  "search",
  "analytics",
  "forms",
] as const;
/** One of {@link SECTIONS}. */
export type Section = (typeof SECTIONS)[number];

/** General's pictures, each with the name the dialog gives it, for the undo label of one alone. */
const PICTURES = [
  { key: "logo", label: "site.settings.logo" },
  { key: "logoOnDark", label: "site.settings.logoOnDark" },
  { key: "icon", label: "site.settings.icon" },
] as const;

/**
 * The undo label for a change from `before` to `after`: the sections it changed, as the dialog
 * names them ("Changed Site Settings: Contact & hours"), or the plain label for a change outside
 * them.
 */
function savedLabel(before: SiteSettings, after: SiteSettings): string {
  // Only the labels on the site (6.12): named for them.
  const { labels: labelsBefore, ...generalBefore } = before.general;
  const { labels: labelsAfter, ...generalAfter } = after.general;
  if (
    !sameJson(labelsBefore, labelsAfter) &&
    sameJson(generalBefore, generalAfter) &&
    sameJson({ ...before, general: undefined }, { ...after, general: undefined })
  ) {
    return t("site.settings.history.labels");
  }
  // The style brief alone (AS-1, 5.54): named for it.
  if (onlyStyleBriefChanged(before, after)) {
    return t("site.settings.history.setting", { setting: t("site.settings.styleBrief") });
  }
  // One of General's pictures alone (HF-1, HH-2): named for it, as the dialog names it.
  const pictures = PICTURES.filter(({ key }) => before.general[key] !== after.general[key]);
  const [picture] = pictures;
  if (
    picture !== undefined &&
    pictures.length === 1 &&
    sameJson(
      { ...before.general, [picture.key]: undefined },
      { ...after.general, [picture.key]: undefined },
    ) &&
    sameJson({ ...before, general: undefined }, { ...after, general: undefined })
  ) {
    return t("site.settings.history.setting", { setting: t(picture.label) });
  }
  const sections = SECTIONS.filter((section) => !sameJson(before[section], after[section]));
  const earlier: Readonly<Record<string, unknown>> = before;
  const outside = Object.entries(after).some(
    ([key, value]) =>
      !SECTIONS.some((section) => section === key) && !sameJson(earlier[key], value),
  );
  return sections.length === 0 || outside
    ? t("site.settings.history")
    : t("site.settings.historySections", {
        sections: formatList(sections.map((section) => t(`site.settings.section.${section}`))),
      });
}

/**
 * `site`'s settings with what the person changed in the dialog, and nothing else (#3126): each
 * setting that differs between `opened`, the settings it opened with, and `saved`, what its Save
 * gives. The old addresses are kept entry by entry, as losing one breaks links to a published site.
 */
export function settingsAfter(
  site: SiteDoc,
  opened: SiteSettings,
  saved: SiteSettings,
): SiteSettings {
  // As the form gives them back untouched, so what it tidies (a space, an `@`) isn't a change.
  const before = fromSettingsForm(toSettingsForm(opened), opened) as SiteSettings;
  const now = site.settings;
  const keep = <K extends Section>(
    section: K,
    together?: readonly (readonly (keyof SiteSettings[K])[])[],
  ) => keepNewer(before[section], saved[section], now[section], together);

  const verification = keepNewer(
    before.search.verification ?? {},
    saved.search.verification ?? {},
    now.search.verification ?? {},
  );
  const {
    keptAddresses: _,
    verification: __,
    ...search
  } = keep("search", [
    // One turns the other off.
    ["readableByAi", "askNoAiTraining"],
  ]);
  return {
    ...now,
    general: keep("general", [["businessType", "businessKind"]]),
    address: keep("address"),
    social: keep("social"),
    contact: keep("contact"),
    search: {
      ...search,
      ...(Object.keys(verification).length === 0 ? {} : { verification }),
      ...keptAfter(site, before, saved),
    },
    analytics: keep("analytics"),
    forms: keep("forms"),
  };
}

/** {@link settingsAfter}'s old addresses; absent when there are none. */
function keptAfter(
  site: SiteDoc,
  { search: before }: SiteSettings,
  { search: saved }: SiteSettings,
): Pick<SiteSettings["search"], "keptAddresses"> {
  const now = site.settings.search.keptAddresses ?? [];
  const kept = keepNewerEntries(
    before.keptAddresses ?? [],
    saved.keptAddresses ?? [],
    now,
    ({ from }) => fileKey(from),
  );
  if (kept === now) return now.length === 0 ? {} : { keptAddresses: [...now] };
  // A page may have taken an address since: tidied as a rename's are, the oldest going past the limit.
  const tidied = {
    ...site,
    settings: { ...site.settings, search: { ...site.settings.search, keptAddresses: [...kept] } },
  };
  tidyKeptAddresses(tidied);
  const { keptAddresses = [] } = tidied.settings.search;
  return keptAddresses.length === 0
    ? {}
    : { keptAddresses: keptAddresses.slice(-KEPT_ADDRESSES_MAX) };
}

/**
 * Saves Site Settings as one undo step, named for the sections it changed (F-SET-1). Nothing
 * happens when nothing changed, even if the dialog built the same settings with their keys in
 * another order.
 */
export function saveSiteSettings(
  session: Pick<EditorSession, "edit"> & {
    readonly history: Pick<EditorSession["history"], "document">;
  },
  settings: SiteSettings,
): boolean {
  const current = session.history.document.getState().settings;
  if (sameJson(current, settings)) {
    return false;
  }
  session.edit("props", savedLabel(current, settings), (draft) => {
    draft.settings = settings;
  });
  return true;
}
