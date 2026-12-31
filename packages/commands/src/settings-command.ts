import { formatList, languageName, t } from "@webforge/i18n";
import { siteTextFor } from "@webforge/i18n/site-text";
import {
  businessKindOf,
  type MediaId,
  mediaItem,
  oneLine,
  onlyStyleBriefChanged,
  type SiteDoc,
  type SiteSettings,
  sameJson,
  siteSettingsSchema,
} from "@webforge/model";
import { openingHoursLines } from "@webforge/site-components/catalogue-data";
import { z } from "zod";
import { APP_PARSE } from "./app-errors.js";
import { shortName, shown, withoutSpoofs, yesOrNo } from "./command-checks.js";
import { defineCommand } from "./define.js";
import { type Failure, invalid, invalidInput } from "./plan.js";
import type { ConfirmPicture } from "./types.js";

/**
 * The parts of Site Settings AI apps may change (4.11, AIB-2): what the business is, and its logo,
 * its logo for dark backgrounds (HH-2) and icon among the pictures in Media (UA-8).
 */
const PARTS = ["general", "address", "contact", "social", "search"] as const;

/** One of {@link PARTS}. */
type Part = (typeof PARTS)[number];

/**
 * What an unknown key is answered with: publishing, forms, analytics, code and adding pictures stay
 * the person's.
 */
const notTheirs = {
  error: (issue: { code?: string; keys?: readonly string[] }) =>
    // pieces: an answer to an AI app, in English
    issue.code === "unrecognized_keys"
      ? `AI apps can't change ${(issue.keys ?? []).join(", ")}: only the business's name, description, language and type, its logo, logo for dark backgrounds and icon (pictures already in Media), its style brief, its web address, contact details, opening hours, social profiles and search settings. Publishing, forms, analytics, code and search engines' verification codes stay the person's, and an app adds no picture itself.`
      : undefined,
};

const { general, address, contact, social, search } = siteSettingsSchema.shape;

/**
 * What `updateSettings` takes: any of the business's settings, each as `settings` gives it. A value
 * of `null` clears an optional one; what's left out stays as it is.
 */
const settingsChange = z
  .strictObject(
    {
      general: z
        .strictObject(
          {
            name: general.shape.name.optional(),
            description: general.shape.description.nullable(),
            language: general.shape.language.optional(),
            businessType: general.shape.businessType.nullable(),
            businessKind: general.shape.businessKind.nullable(),
            // A picture already in Media, which the plan checks (UA-8): never one an app adds.
            logo: general.shape.logo.unwrap().nullable().optional(),
            logoOnDark: general.shape.logoOnDark.unwrap().nullable().optional(),
            icon: general.shape.icon.unwrap().nullable().optional(),
            // The person's style brief (AS-1, 5.54): proposed, and always asked.
            styleBrief: general.shape.styleBrief.nullable(),
          },
          notTheirs,
        )
        .optional(),
      address: z.strictObject({ url: address.shape.url.nullable() }, notTheirs).optional(),
      contact: z
        .strictObject(
          {
            businessName: contact.shape.businessName.nullable(),
            email: contact.shape.email.nullable(),
            phone: contact.shape.phone.nullable(),
            address: contact.shape.address.nullable(),
            openingHours: contact.shape.openingHours.optional(),
            openingHoursNote: contact.shape.openingHoursNote.nullable(),
            priceRange: contact.shape.priceRange.nullable(),
            geo: contact.shape.geo.nullable(),
          },
          notTheirs,
        )
        .optional(),
      social: z
        .strictObject(
          { profiles: social.shape.profiles.optional(), xHandle: social.shape.xHandle.nullable() },
          notTheirs,
        )
        .optional(),
      search: z
        .strictObject(
          {
            allowIndexing: search.shape.allowIndexing.optional(),
            includeSitemap: search.shape.includeSitemap.optional(),
            readableByAi: search.shape.readableByAi.nullable(),
            // Not `verification`: a code proves to a search engine that the site is its owner's,
            // so one planted in what an app reads would hand the site's listing to someone else.
          },
          notTheirs,
        )
        .optional(),
    },
    notTheirs,
  )
  .refine(
    (change) => PARTS.some((part) => change[part] !== undefined),
    "Give at least one setting to change.",
  );

/** See {@link settingsChange}. */
type SettingsChange = z.infer<typeof settingsChange>;

/**
 * What Content mode lets an AI app change (§5.10): the name, description, contact details, opening
 * hours and social profiles. Not the language, business type and kind, logo, logo for dark
 * backgrounds or icon (UA-8, HH-2), web address or search, nor the style brief, which steers the
 * look (AS-1, 5.54).
 */
function structural(change: SettingsChange): boolean {
  const { general } = change;
  return (
    change.address !== undefined ||
    change.search !== undefined ||
    general?.language !== undefined ||
    general?.businessType !== undefined ||
    general?.businessKind !== undefined ||
    general?.logo !== undefined ||
    general?.logoOnDark !== undefined ||
    general?.icon !== undefined ||
    general?.styleBrief !== undefined
  );
}

/** What an app refused the language in Content mode is told (#3151): Site Settings opens there too. */
const LANGUAGE_IN_CONTENT_MODE =
  "The person can change the site's language themselves, in Site > Site Settings: tell them so, and write in the language they want meanwhile.";

/** `settings` with `change` over it: `null` deletes, a value replaces, what's left out stays. */
function changed(settings: SiteSettings, change: SettingsChange): unknown {
  const next: Record<string, unknown> = structuredClone(settings);
  for (const part of PARTS) {
    const values = change[part];
    if (values === undefined) continue;
    const group: Record<string, unknown> = { ...(next[part] as object) };
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) continue;
      // Off before and after, kept as `false` or never set: no change, so nothing to ask.
      if (key === "readableByAi" && !value && !settings.search.readableByAi) continue;
      if (value === null) delete group[key];
      else group[key] = value;
    }
    next[part] = group;
  }
  return next;
}

/** The Site Settings that name a picture in Media (UA-8), with what the question calls each. */
const PICTURES = [
  { key: "logo", label: "site.settings.logo" },
  { key: "logoOnDark", label: "site.settings.logoOnDark" },
  { key: "icon", label: "site.settings.icon" },
] as const;

/** The most of Media's pictures a refusal lists by id. */
const LISTED_MAX = 20;

/**
 * Why `change` can't be made in `site`: a logo or icon that isn't a picture in its Media (UA-8),
 * naming the pictures there are. An app chooses only among pictures the person added.
 */
function notAPicture(site: SiteDoc, change: SettingsChange): Failure | undefined {
  for (const { key } of PICTURES) {
    const id = change.general?.[key];
    if (id === undefined || id === null) continue;
    const item = mediaItem(site.media, id);
    if (item?.kind === "image") continue;
    const pictures = Object.values(site.media)
      .filter((each) => each.kind === "image")
      .map((each) => each.id);
    // pieces: an answer to an AI app, in English
    const listed = pictures.slice(0, LISTED_MAX).join(", ");
    const more = pictures.length > LISTED_MAX ? ", and more: the media query lists them all" : "";
    return invalid(
      `general.${key}: "${id}" isn't a picture in Media. ${
        pictures.length === 0
          ? "Media has no pictures: ask the person to add one with requestMedia."
          : `Its pictures are ${listed}${more}.`
      }`,
    );
  }
  return undefined;
}

/** A picture by its file name, as the question names it (S18's way), or "none". */
function pictureName(site: SiteDoc, id: MediaId | undefined): string {
  if (id === undefined) return t("ai.confirm.noPicture");
  const item = mediaItem(site.media, id);
  return item === undefined
    ? t("ai.confirm.toMissingPicture")
    : t("ai.confirm.toPicture", { file: shortName(item.fileName) });
}

/** Setting `field` in the question, only said to change. */
const wouldChange = (field: string) => t("ai.confirm.wouldChange", { field });

/** Characters that join or part letters, which two texts that look the same can differ by. */
const JOINERS = /[\u200C\u200D]/g;

/**
 * Setting `field` in the question, from what it was to what it'd be, each already in words; only
 * said to change if both read the same, as when only a line break or an order nobody sees differs.
 */
const fromTo = (field: string, from: string, to: string) =>
  from.replace(JOINERS, "") === to.replace(JOINERS, "")
    ? wouldChange(field)
    : t("ai.confirm.destinationFromTo", { field, from, to });

/** A joiner between two letters, where it's spelling, as in Persian. */
const SPELT_JOINER = /(?<=[\p{L}\p{M}])([\u200C\u200D])(?=[\p{L}\p{M}])/u;

/**
 * Text a setting holds, quoted, or "none": in full, but on one line and with no quotation marks of
 * its own, so what an app writes can't pass for another setting's line (as {@link shortName}). Its
 * joiners between letters stay, which {@link oneLine} takes out of a name: two names must never
 * look the same and differ, while {@link fromTo} says so of two texts that do.
 */
function quoted(text: string | undefined): string {
  if (!text) return none();
  // Split round each joiner, which is kept as a piece of its own.
  const pieces = withoutSpoofs(text).split(SPELT_JOINER);
  const plain = pieces.map((piece, index) =>
    index % 2 === 1 ? piece : oneLine(piece, text.length),
  );
  return t("ai.confirm.quoted", { text: plain.join("") });
}

/** What an empty setting is shown as. */
const none = () => t("ai.confirm.none");

/** The most opening hours, before or after, that the question shows in full (#3151). */
const HOURS_SHOWN_MAX = 2;

/** The site's opening hours in the question, as its pages list them, or "none". */
const hoursShown = ({ general, contact }: SiteSettings) =>
  formatList(
    openingHoursLines(contact.openingHours, siteTextFor(general.language), general.language).map(
      ({ days, opensText, closesText }) =>
        t("ai.confirm.hours", { days, opens: opensText, closes: closesText }),
    ),
  ) || none();

/** The type search engines are told the business is, as Site Settings shows it. */
const kindOf = ({ general: { businessType, businessKind } }: SiteSettings) =>
  businessType === undefined ? undefined : businessKindOf(businessType, businessKind);

/**
 * Each social network whose profiles change, from and to: the addresses as a browser reads them
 * ({@link shown}), so one can't hold what looks like another setting's line.
 */
function networkChanges(before: SiteSettings, after: SiteSettings): string[] {
  const urls = (settings: SiteSettings, network: string) =>
    settings.social.profiles
      .filter((profile) => profile.network === network)
      .map((profile) => profile.url);
  const inWords = (addresses: readonly string[]) =>
    formatList(addresses.map(shown)) || t("ai.confirm.noAddress");
  const networks = new Set(
    [...before.social.profiles, ...after.social.profiles].map((profile) => profile.network),
  );
  return [...networks].flatMap((network) => {
    const [from, to] = [urls(before, network), urls(after, network)];
    return sameJson(from, to)
      ? []
      : [fromTo(t(`site.settings.network.${network}`), inWords(from), inWords(to))];
  });
}

/**
 * Every other setting `change` would change (#3151), so the question never leaves out what it
 * allows: named from and to like {@link askedChanges}, but not enough by itself to ask an app that
 * works without asking. Opening hours past {@link HOURS_SHOWN_MAX} and a map position's numbers,
 * which nobody could check at a glance, are only said to change.
 */
function otherChanges(before: SiteSettings, after: SiteSettings): string[] {
  /** A setting that changed, its `value` as `inWords`. */
  const named = <T>(
    field: string,
    value: (settings: SiteSettings) => T,
    inWords: (value: T, settings: SiteSettings) => string,
  ) => {
    const [was, willBe] = [value(before), value(after)];
    return sameJson(was, willBe)
      ? []
      : [fromTo(field, inWords(was, before), inWords(willBe, after))];
  };
  const [hours, newHours] = [before.contact.openingHours, after.contact.openingHours];
  const hoursField = t("site.settings.openingHours");
  return [
    ...named(t("site.settings.language"), ({ general }) => general.language, languageName),
    ...named(t("site.settings.name"), ({ general }) => general.name, quoted),
    ...named(t("site.settings.siteDescription"), ({ general }) => general.description, quoted),
    ...named(
      t("site.settings.businessType"),
      ({ general }) => general.businessType,
      (type) => (type === undefined ? none() : t(`template.category.${type}`)),
    ),
    ...named(
      t("ai.confirm.businessKind"),
      ({ general }) => general.businessKind,
      (_, settings) => {
        const kind = kindOf(settings);
        return kind === undefined ? none() : t(`site.settings.businessKind.${kind}`);
      },
    ),
    ...named(t("site.settings.businessName"), ({ contact }) => contact.businessName, quoted),
    ...named(t("site.settings.address"), ({ contact }) => contact.address, quoted),
    ...(sameJson(hours, newHours)
      ? []
      : Math.max(hours.length, newHours.length) > HOURS_SHOWN_MAX
        ? [wouldChange(hoursField)]
        : [fromTo(hoursField, hoursShown(before), hoursShown(after))]),
    ...named(
      t("site.settings.openingHoursNote"),
      ({ contact }) => contact.openingHoursNote,
      quoted,
    ),
    ...named(t("site.settings.priceRange"), ({ contact }) => contact.priceRange, quoted),
    ...(sameJson(before.contact.geo, after.contact.geo) ? [] : [wouldChange(t("ai.confirm.geo"))]),
    // The same addresses in another order across networks: the icons on every page move.
    ...(networkChanges(before, after).length > 0 ||
    sameJson(before.social.profiles, after.social.profiles)
      ? []
      : [wouldChange(t("site.settings.profiles"))]),
    ...named(t("site.settings.xHandle"), ({ social }) => social.xHandle, quoted),
    ...named(t("site.settings.includeSitemap"), ({ search }) => search.includeSitemap, yesOrNo),
    ...named(
      t("site.settings.readableByAi"),
      ({ search }) => search.readableByAi === true,
      yesOrNo,
    ),
  ];
}

/**
 * What the person must always see before allowing it, from what it was to what it'd be, in the
 * dialog's words (S18's way): the web address and whether search engines may show the site, which
 * decide whether the site is found at all; and where visitors reach the business, its email, phone
 * and each network's profiles. The rest are {@link otherChanges}.
 */
function askedChanges(site: SiteDoc, before: SiteSettings, after: SiteSettings): string[] {
  const noAddress = t("ai.confirm.noAddress");
  const line = (field: string, from: string | undefined, to: string | undefined) =>
    fromTo(field, from || noAddress, to || noAddress);
  const lines: string[] = [];
  // The logo and icon by file name (UA-8), shown first: what the person sees on every page.
  for (const { key, label } of PICTURES) {
    const [from, to] = [before.general[key], after.general[key]];
    if (from !== to) lines.push(line(t(label), pictureName(site, from), pictureName(site, to)));
  }
  // The style brief, the person's own words that every AI styles from (AS-1, 5.54), in full.
  if (before.general.styleBrief !== after.general.styleBrief) {
    lines.push(
      line(
        t("site.settings.styleBrief"),
        quoted(before.general.styleBrief),
        quoted(after.general.styleBrief),
      ),
    );
  }
  if (before.address.url !== after.address.url) {
    lines.push(
      fromTo(
        t("site.settings.webAddress"),
        shown(before.address.url ?? ""),
        shown(after.address.url ?? ""),
      ),
    );
  }
  if (before.search.allowIndexing !== after.search.allowIndexing) {
    lines.push(
      line(
        t("site.settings.allowIndexing"),
        yesOrNo(before.search.allowIndexing),
        yesOrNo(after.search.allowIndexing),
      ),
    );
  }
  if (before.contact.email !== after.contact.email) {
    lines.push(line(t("site.settings.email"), before.contact.email, after.contact.email));
  }
  if (before.contact.phone !== after.contact.phone) {
    lines.push(line(t("site.settings.phone"), before.contact.phone, after.contact.phone));
  }
  return [...lines, ...networkChanges(before, after)];
}

/**
 * Changes the business part of Site Settings (4.11, AIB-2): its name, description, language and
 * type, web address, contact details, opening hours, social profiles and search settings. Never
 * publishing, forms, analytics, Custom Code, search engines' verification codes or adding pictures:
 * those stay the person's (F-AI-1). The name and contact details show on every page, so it asks once (D7),
 * naming each changed setting from what it was to what it'd be (#3151), as S18 does for payment
 * links; a changed web address, search engines' permission, phone, email or social profile asks
 * even an app that works without asking. It sets or clears the logo and icon
 * too, choosing among the pictures in Media (UA-8): always asked, by file name, with each new one
 * shown small.
 */
export const updateSettings = defineCommand({
  description:
    "Changes Site Settings that say what the business is: general (name, description, language, businessType, businessKind, logo, logoOnDark, icon, styleBrief), address (the web address), contact (business name, email, phone, postal address, opening hours, note, price range, map position), social (profiles, X handle) and search (allowIndexing, includeSitemap, readableByAi). Each as the settings query gives it; null clears an optional one, and what's left out stays. general.logo, general.logoOnDark (a light version of the logo, which the Header shows in its place on a dark colour or photo) and general.icon take the id of a picture already in Media (the media query lists them; kind image), or null to clear it: you add no picture yourself. Never publishing, forms, analytics, code or search engines' verification codes. They show on every page, so it waits for the person to allow it, and a changed logo, logo for dark backgrounds or icon is always asked, with the picture shown, even while you work without asking. general.styleBrief is the person's own words on how the site should look: propose new text only when they ask for a change of direction, and it's always asked, showing the old and new brief, even while you work without asking. Not in Content mode for the logo, logo for dark backgrounds, icon, style brief, language, business type, web address or search. One undo step.",
  input: settingsChange,
  /** Nothing to count: its question names the settings it changes, first in a plan's (S30). */
  summarize() {},
  plan(site, input) {
    const before = site.settings;
    const picture = notAPicture(site, input);
    if (picture !== undefined) return picture;
    const parsed = siteSettingsSchema.safeParse(changed(before, input), APP_PARSE);
    if (!parsed.success) return invalidInput(parsed.error);
    const after = parsed.data;
    const parts = PARTS.filter((part: Part) => !sameJson(before[part], after[part]));
    if (parts.length === 0) return invalid("Site Settings are already like that.");
    const sections = formatList(parts.map((part) => t(`site.settings.section.${part}`)));
    const asked = askedChanges(site, before, after);
    const lines = [...asked, ...otherChanges(before, after)];
    // Each new logo or icon, shown small in the question (UA-8); one cleared shows nothing.
    const pictures: ConfirmPicture[] = PICTURES.flatMap(({ key, label }) => {
      const id = after.general[key];
      return id === undefined || id === before.general[key]
        ? []
        : [{ label: t(label), mediaId: id }];
    });
    return {
      // The style brief alone is named for itself, as the dialog's Save names it (AS-1, 5.54).
      action: onlyStyleBriefChanged(before, after)
        ? t("site.settings.history.setting", { setting: t("site.settings.styleBrief") })
        : t("site.settings.historySections", { sections }),
      structural: structural(input),
      ...(input.general?.language === undefined
        ? {}
        : { contentModeNote: LANGUAGE_IN_CONTENT_MODE }),
      kind: "props",
      confirm: (app) => ({
        action: t("ai.confirm.settings", { app, sections }),
        ...(lines.length === 0 ? {} : { description: lines.join("\n") }),
        confirm: t("ai.confirm.allow"),
        affectedPages: site.pageOrder.length,
        first: true,
        // A changed address, contact or search permission, named from and to, always asks (5.35).
        ...(asked.length === 0 ? {} : { alwaysAsk: true as const }),
        ...(pictures.length === 0 ? {} : { pictures }),
      }),
      recipe: (draft) => {
        draft.settings = structuredClone(after);
      },
    };
  },
});
