import { type FormField, type FormIssue, type FormSpec, fieldOff } from "@webforge/editor-ui";
import { reason, t } from "@webforge/i18n";
import {
  BUSINESS_KINDS,
  BUSINESS_NAME_MAX,
  BUSINESS_TYPES,
  type BusinessKind,
  CONSENT_MESSAGE_MAX,
  fileKey,
  type ImageMeta,
  MEASUREMENT_ID_MAX,
  OPENING_HOURS_NOTE_MAX,
  POSTAL_ADDRESS_MAX,
  PRICE_RANGE_MAX,
  SITE_DESCRIPTION_MAX,
  SITE_LABEL_MAX,
  SITE_NAME_MAX,
  type SiteSettings,
  SOCIAL_NETWORKS,
  STYLE_BRIEF_MAX,
  X_HANDLE_MAX,
} from "@webforge/model";

import {
  DAYS,
  FORM_SERVICES,
  fromSettingsForm,
  keptAddressFile,
  SECTIONS,
  type Section,
  type SettingsForm,
  settingsSchema,
} from "./settings-form.js";
import { labelOptions } from "./site-labels.js";
import { languageOptions } from "./site-languages.js";

/** Room for a verification code pasted with its whole `<meta>` tag (3.15, SEO-8). */
const VERIFICATION_PASTE_MAX = 300;

/**
 * The contact details' fields, as Site Settings' *Contact & hours* has them (F-SET-1) and the quick
 * start's last step asks them (QS-6, 3.11b): email, phone, postal address and opening hours.
 */
export function contactDetailFields(): FormField[] {
  return [
    { kind: "text", name: "email", label: t("site.settings.email"), inputType: "email" },
    { kind: "text", name: "phone", label: t("site.settings.phone"), inputType: "tel" },
    {
      kind: "text",
      name: "address",
      label: t("site.settings.address"),
      multiline: true,
      maxLength: POSTAL_ADDRESS_MAX,
    },
    {
      kind: "list",
      name: "openingHours",
      label: t("site.settings.openingHours"),
      itemLabel: t("site.settings.openingHours"),
      addLabel: t("site.settings.addHours"),
      removeLabel: (name) => t("ui.removeNamed", { name }),
      itemFields: [
        {
          kind: "multiChoice",
          name: "days",
          label: t("site.settings.days"),
          options: DAYS.map((day) => ({ label: t(`site.settings.day.${day}`), value: day })),
        },
        { kind: "time", name: "opens", label: t("site.settings.opens") },
        { kind: "time", name: "closes", label: t("site.settings.closes") },
      ],
      newItem: () => ({ days: [], opens: "09:00", closes: "17:00" }),
    },
  ];
}

/** One of Site Settings' sections (F-SET-1): its fields, for the values the dialog holds. */
type SettingsSection = {
  readonly id: Section;
  readonly fields: (values: SettingsForm) => readonly FormField[];
};

/**
 * What the sections need besides the values: Media's images and where each one's thumbnail is, and
 * whether the site has a Netlify destination, without which Netlify Forms can't send (4.2).
 */
type SettingsMedia = {
  readonly images: readonly ImageMeta[];
  readonly imageUrl: (image: ImageMeta) => string;
  readonly onNetlify?: boolean | undefined;
  /** The site's pages an old address can go to, and every page's file (#862). */
  readonly pages?: readonly SettingsPage[] | undefined;
};

/** A page of the site, as Site Settings' old addresses offer it (#862). */
export type SettingsPage = {
  readonly id: string;
  readonly title: string;
  /** Its file: `about.html`. */
  readonly file: string;
  /** Whether an old address can go to it: not "Page not found". */
  readonly target: boolean;
};

/** A choice of one of Media's images, or none: its hint, or how to add some while there are none. */
function imageField(
  name: "icon" | "logo" | "logoOnDark" | "shareImage",
  label: string,
  hint: string,
  { images, imageUrl }: SettingsMedia,
): FormField {
  return {
    kind: "imageChoice",
    name,
    label,
    help: images.length === 0 ? t("site.settings.noImages") : hint,
    noneLabel: t("site.settings.noImage"),
    options: images.map((image) => ({
      value: image.id,
      label: image.fileName,
      thumbnail: imageUrl(image),
    })),
  };
}

/**
 * The schema.org type within the chosen kind of business (3.15, SEO-1): offered when the kind has
 * more than one, its first meaning "none more precise".
 */
function businessKindField(typed: string): FormField[] {
  const type = BUSINESS_TYPES.find((each) => each === typed);
  const kinds: readonly BusinessKind[] = type === undefined ? [] : BUSINESS_KINDS[type];
  if (kinds.length < 2) return [];
  return [
    {
      kind: "select",
      name: "businessKind",
      path: "general.businessKind",
      label: t("site.settings.businessKind"),
      width: "md",
      options: kinds.map((kind, index) => ({
        label: t(`site.settings.businessKind.${kind}`),
        value: index === 0 ? "" : kind,
      })),
    },
  ];
}

/**
 * Old addresses kept working (#862, SEO-5): those kept when a published page's address changed,
 * and any typed from an older website, each going to one of the site's pages. Removing one stops
 * the export writing it.
 */
function keptAddressesField(pages: readonly SettingsPage[]): FormField {
  const targets = pages.filter((page) => page.target);
  return {
    kind: "list",
    name: "keptAddresses",
    path: "search.keptAddresses",
    label: t("site.settings.keptAddresses"),
    help: t("site.settings.keptAddressesHint"),
    itemLabel: t("site.settings.keptAddress"),
    addLabel: t("site.settings.addKeptAddress"),
    removeLabel: (name) => t("ui.removeNamed", { name }),
    orderless: true,
    itemFields: [
      {
        kind: "text",
        name: "from",
        label: t("site.settings.keptAddressFrom"),
        placeholder: "old-page.html",
      },
      {
        kind: "select",
        name: "page",
        label: t("site.settings.keptAddressPage"),
        options: targets.map((page) => ({
          label: t("site.settings.keptAddressPageOption", { name: page.title, file: page.file }),
          value: page.id,
        })),
      },
    ],
    newItem: () => ({ from: "", page: targets[0]?.id ?? "" }),
  };
}

/**
 * The old addresses a page has now (#862), in any case: the page there takes the address, so
 * keeping it would do nothing.
 */
export function keptAddressClashes(
  values: SettingsForm,
  pages: readonly SettingsPage[],
): FormIssue[] {
  const files = new Set(pages.map((page) => fileKey(page.file)));
  return values.keptAddresses.flatMap((kept, index) =>
    files.has(fileKey(keptAddressFile(kept.from)))
      ? [
          {
            path: ["search", "keptAddresses", index, "from"],
            message: t("site.settings.error.keptAddressTaken"),
          },
        ]
      : [],
  );
}

/**
 * *Labels on your site* (6.12, CC-1): the labels the owner says differently, each chosen from the
 * site's labels as its language has them now, with their own wording. Removing one goes back to
 * the standard label.
 */
function labelsField(language: string): FormField {
  const options = labelOptions(language);
  return {
    kind: "list",
    name: "labels",
    path: "general.labels",
    label: t("site.settings.labels"),
    help: t("site.settings.labelsHint"),
    itemLabel: t("site.settings.label"),
    addLabel: t("site.settings.addLabel"),
    removeLabel: (name) => t("site.settings.removeLabel", { name }),
    orderless: true,
    itemFields: [
      { kind: "select", name: "key", label: t("site.settings.labelKey"), options },
      {
        kind: "text",
        name: "text",
        label: t("site.settings.labelText"),
        maxLength: SITE_LABEL_MAX,
      },
    ],
    newItem: () => ({ key: options[0]?.value ?? "", text: "" }),
  };
}

/**
 * Labels the owner left without wording, or changed twice (6.12): saving would drop the one, and
 * keep only the last of the other, so each says what to do instead.
 */
export function labelIssues(values: SettingsForm): FormIssue[] {
  return values.labels.flatMap((row, index) => {
    if (row.text.trim() === "") {
      return [
        {
          path: ["general", "labels", index, "text"],
          message: t("site.settings.error.labelEmpty"),
        },
      ];
    }
    return values.labels.slice(0, index).some((earlier) => earlier.key === row.key)
      ? [
          {
            path: ["general", "labels", index, "key"],
            message: t("site.settings.error.labelTwice"),
          },
        ]
      : [];
  });
}

/** Site Settings' sections, in the dialog's order, each a group of the form's fields. */
function sections(media: SettingsMedia): readonly SettingsSection[] {
  return [
    {
      id: "general",
      fields: (values) => [
        { kind: "text", name: "name", label: t("site.settings.name"), maxLength: SITE_NAME_MAX },
        {
          kind: "text",
          name: "description",
          label: t("site.settings.siteDescription"),
          help: t("site.settings.siteDescriptionHint"),
          multiline: true,
          maxLength: SITE_DESCRIPTION_MAX,
        },
        // For AIs, never published (AS-1, 5.54): what styling starts from.
        {
          kind: "text",
          name: "styleBrief",
          label: t("site.settings.styleBrief"),
          help: t("site.settings.styleBriefHint"),
          multiline: true,
          maxLength: STYLE_BRIEF_MAX,
          counted: true,
        },
        // By name, over the codes the site stores (6.12, CC-1).
        {
          kind: "select",
          name: "language",
          label: t("site.settings.language"),
          help: t("site.settings.languageHint"),
          width: "md",
          options: languageOptions(values.language),
        },
        imageField("logo", t("site.settings.logo"), t("site.settings.logoHint"), media),
        imageField(
          "logoOnDark",
          t("site.settings.logoOnDark"),
          t("site.settings.logoOnDarkHint"),
          media,
        ),
        imageField("icon", t("site.settings.icon"), t("site.settings.iconHint"), media),
        {
          kind: "toggle",
          name: "backToTop",
          label: t("site.settings.backToTop"),
          // The canvas doesn't show it: only the published site has it.
          help: t("site.settings.backToTopHint"),
        },
        {
          kind: "select",
          name: "businessType",
          path: "general.businessType",
          label: t("site.settings.businessType"),
          help: t("site.settings.businessTypeHint"),
          width: "md",
          options: [
            { label: t("site.settings.businessType.none"), value: "" },
            ...BUSINESS_TYPES.map((type) => ({
              label: t(`template.category.${type}`),
              value: type,
            })),
          ],
        },
        // Its schema.org type, beside it (3.15, SEO-1).
        ...businessKindField(values.businessType),
        // For AI tools, not search engines, so not with them (3.15, SEO-12): off unless turned on,
        // and off while AI companies are asked not to train on the site (6.15), which says the
        // opposite.
        {
          kind: "toggle",
          name: "readableByAi",
          path: "search.readableByAi",
          label: t("site.settings.readableByAi"),
          ...(values.askNoAiTraining
            ? {
                help: t("site.settings.readableByAiOffHint"),
                ...fieldOff(reason("site.settings.readableByAi.off")),
              }
            : { help: t("site.settings.readableByAiHint") }),
        },
        // A request in robots.txt (6.15, CC-9): off unless turned on.
        {
          kind: "toggle",
          name: "askNoAiTraining",
          path: "search.askNoAiTraining",
          label: t("site.settings.askNoAiTraining"),
          help: t("site.settings.askNoAiTrainingHint"),
        },
        labelsField(values.language),
      ],
    },
    {
      id: "address",
      fields: () => [
        {
          kind: "text",
          name: "url",
          path: "address.url",
          label: t("site.settings.webAddress"),
          help: t("site.settings.webAddressHint"),
          inputType: "url",
          placeholder: t("site.settings.webAddressPlaceholder"),
        },
      ],
    },
    {
      id: "social",
      fields: () => [
        {
          kind: "list",
          name: "profiles",
          path: "social.profiles",
          label: t("site.settings.profiles"),
          // The logos are trademarks (PH2-4): they may only link to the site's own pages.
          help: t("site.settings.profilesHint"),
          itemLabel: t("site.settings.profileUrl"),
          addLabel: t("site.settings.addProfile"),
          removeLabel: (name) => t("ui.removeNamed", { name }),
          itemFields: [
            {
              kind: "select",
              name: "network",
              label: t("site.settings.network"),
              options: SOCIAL_NETWORKS.map((network) => ({
                label: t(`site.settings.network.${network}`),
                value: network,
              })),
            },
            {
              kind: "text",
              name: "url",
              label: t("site.settings.profileUrl"),
              inputType: "url",
              placeholder: "https://",
            },
          ],
          newItem: () => ({ network: "facebook", url: "" }),
        },
        imageField(
          "shareImage",
          t("site.settings.shareImage"),
          t("site.settings.shareImageHint"),
          media,
        ),
        {
          kind: "text",
          name: "xHandle",
          path: "social.xHandle",
          label: t("site.settings.xHandle"),
          placeholder: "@",
          maxLength: X_HANDLE_MAX,
          width: "md",
        },
      ],
    },
    {
      id: "contact",
      fields: () => [
        {
          kind: "text",
          name: "businessName",
          label: t("site.settings.businessName"),
          maxLength: BUSINESS_NAME_MAX,
        },
        ...contactDetailFields(),
        {
          kind: "text",
          name: "openingHoursNote",
          label: t("site.settings.openingHoursNote"),
          help: t("site.settings.openingHoursNoteHint"),
          maxLength: OPENING_HOURS_NOTE_MAX,
        },
        // For search engines' business details (3.15, SEO-1).
        {
          kind: "text",
          name: "priceRange",
          label: t("site.settings.priceRange"),
          help: t("site.settings.priceRangeHint"),
          maxLength: PRICE_RANGE_MAX,
          width: "sm",
        },
        {
          kind: "text",
          name: "latitude",
          path: "contact.geo.latitude",
          label: t("site.settings.latitude"),
          help: t("site.settings.geoHint"),
          maxLength: 20,
          width: "sm",
        },
        {
          kind: "text",
          name: "longitude",
          path: "contact.geo.longitude",
          label: t("site.settings.longitude"),
          maxLength: 20,
          width: "sm",
        },
      ],
    },
    {
      id: "search",
      fields: () => [
        { kind: "toggle", name: "allowIndexing", label: t("site.settings.allowIndexing") },
        { kind: "toggle", name: "includeSitemap", label: t("site.settings.includeSitemap") },
        // Proof the site is the owner's, for each console (3.15, SEO-8): no account here.
        {
          kind: "text",
          name: "googleVerification",
          path: "search.verification.google",
          label: t("site.settings.googleVerification"),
          help: t("site.settings.googleVerificationHint"),
          maxLength: VERIFICATION_PASTE_MAX,
        },
        {
          kind: "text",
          name: "bingVerification",
          path: "search.verification.bing",
          label: t("site.settings.bingVerification"),
          help: t("site.settings.bingVerificationHint"),
          maxLength: VERIFICATION_PASTE_MAX,
        },
        keptAddressesField(media.pages ?? []),
      ],
    },
    {
      id: "analytics",
      fields: () => [
        {
          kind: "text",
          name: "measurementId",
          label: t("site.settings.measurementId"),
          help: t("site.settings.measurementIdHint"),
          maxLength: MEASUREMENT_ID_MAX,
        },
        {
          kind: "toggle",
          name: "consentBanner",
          label: t("site.settings.consentBanner"),
          // Without it, Google Analytics keeps its cookies off (B4, amended; #650).
          help: t("site.settings.consentBannerHint"),
        },
        {
          kind: "text",
          name: "consentMessage",
          label: t("site.settings.consentMessage"),
          help: t("site.settings.consentMessageHint"),
          maxLength: CONSENT_MESSAGE_MAX,
        },
      ],
    },
    {
      id: "forms",
      fields: ({ formService }) => [
        {
          kind: "select",
          name: "formService",
          // The service's value is what is checked.
          path: "forms.kind",
          label: t("site.settings.formService"),
          help: t("site.settings.formServiceHint"),
          width: "md",
          // Netlify Forms only for a site with a Netlify destination (4.2), or already chosen.
          options: FORM_SERVICES.filter(
            (service) =>
              service !== "netlify" || media.onNetlify === true || formService === "netlify",
          ).map((service) => ({
            label: t(`site.settings.formService.${service === "" ? "none" : service}`),
            value: service,
          })),
        },
        // A service's one value: none for no service, nor for Netlify, whose publisher sets it up.
        ...(formService === "" || formService === "netlify"
          ? []
          : [
              {
                kind: "text" as const,
                name: "formValue",
                path: "forms.service",
                label: t(`site.settings.formValue.${formService}`),
                ...(formService === "custom"
                  ? { help: t("site.settings.formValue.customHint") }
                  : {}),
                inputType:
                  formService === "formsubmit"
                    ? ("email" as const)
                    : formService === "custom"
                      ? ("url" as const)
                      : ("text" as const),
              },
            ]),
      ],
    },
  ];
}

/**
 * Site Settings as a form (F-SET-1, 2.21): one tab per section, checked on Save by the model's
 * schema ({@link settingsSchema}). `previous` gives what the dialog doesn't edit (allowed
 * external addresses).
 */
export function siteSettingsSpec(
  previous: SiteSettings,
  media: SettingsMedia,
): FormSpec<SettingsForm, SiteSettings> {
  const all = sections(media);
  return {
    groups: SECTIONS.map((id) => ({ id, label: t(`site.settings.section.${id}`) })),
    fields: (values) =>
      all.flatMap((section) =>
        section.fields(values).map((field) => ({
          ...field,
          group: section.id,
          // A field's path in the settings: its section, then its name, unless it says.
          path: field.path ?? `${section.id}.${field.name}`,
        })),
      ),
    schema: settingsSchema,
    toModel: (values) => fromSettingsForm(values, previous),
    check: (values) => [...keptAddressClashes(values, media.pages ?? []), ...labelIssues(values)],
    adjust: (next, before) => {
      // A new service's value is another kind of value: it starts empty.
      const service = next.formService === before.formService ? next : { ...next, formValue: "" };
      // Asking AI companies not to train on the site turns AI tools' copies off (6.15).
      return service.askNoAiTraining && !before.askNoAiTraining
        ? { ...service, readableByAi: false }
        : service;
    },
  };
}
