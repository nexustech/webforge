import { optionsOf, t } from "@webforge/i18n/components";
import type { ComponentDef } from "../component-def.js";
import {
  CONTENT_WIDTH_PX,
  contentWidthClass,
  defineSection,
  narrowerWidth,
  PLAIN_TEXT_FIELD,
  smallLineField,
  TEXT_FIELD,
  TITLE_FIELD,
} from "../frame.js";
import { Picture, pictureField, pictureToDraw } from "../picture.js";
import { ButtonLink, SectionHeader, SectionLead, SectionTitle, SmallLine } from "../typography.js";
import { imageSizes } from "./column-layouts.js";

const TEXT_IMAGE_LAYOUTS = ["imageRight", "imageLeft"] as const;
const CTA_LAYOUTS = ["banner", "split"] as const;

/** A section of text: a title and formatted text, set in a readable column. */
const textSection = defineSection({
  label: t("section.text"),
  icon: "pilcrow",
  name: "text-section",
  category: t("category.text"),
  fields: {
    title: TITLE_FIELD,
    text: TEXT_FIELD,
  },
  defaults: {
    title: t("starter.textTitle"),
    text: `<p>${t("starter.textBody")}</p>`,
    contentWidth: "narrow",
  },
  render: ({ values }) => (
    <div className={`mx-auto ${contentWidthClass(values.contentWidth)}`}>
      <SectionHeader title={values.title} text={values.text} bare />
    </div>
  ),
});

/** Two equal columns from a tablet up, one above the other on a phone: `md:grid-cols-2`. */
const BESIDE_FROM_TABLET = {
  $responsive: { desktop: "equal", tablet: "equal", mobile: "stacked" },
} as const;

/** Text beside an image, the image on the right or the left (2.6). */
const textImage = defineSection({
  label: t("section.textImage"),
  icon: "layout-list",
  name: "text-image",
  category: t("category.text"),
  variants: optionsOf("field.textImageLayout.", TEXT_IMAGE_LAYOUTS),
  fields: {
    title: TITLE_FIELD,
    text: TEXT_FIELD,
    image: pictureField(t("field.image")),
  },
  defaults: {
    title: t("starter.textImageTitle"),
    text: `<p>${t("starter.textImageBody")}</p>`,
    contentWidth: "wide",
  },
  render: ({ values, context }) => {
    const picture = pictureToDraw(values.image, context);
    return (
      // Without an image yet, the text alone, in the Text section's readable measure at most.
      <div
        className={
          picture === null
            ? `mx-auto ${contentWidthClass(narrowerWidth(values.contentWidth, "narrow"))}`
            : `mx-auto grid ${contentWidthClass(values.contentWidth)} items-center gap-10 md:grid-cols-2`
        }
      >
        {/* The text comes first, as it is read; on wide screens CSS puts the image left. */}
        <SectionHeader title={values.title} text={values.text} />
        {picture !== null && (
          <div className={values.variant === "imageLeft" ? "md:order-first" : undefined}>
            <Picture
              {...picture}
              sizes={imageSizes(
                () => undefined,
                BESIDE_FROM_TABLET,
                CONTENT_WIDTH_PX[values.contentWidth],
              )}
              className="h-auto w-full rounded-box shadow-lg"
            />
          </div>
        )}
      </div>
    );
  },
});

/**
 * Asks visitors to do one thing, with a button: a centred banner in the theme's dark colour (whose
 * text every theme keeps readable, unlike its main colour's), or the text with the button beside
 * it (2.6). Set to Reversed colours, the banner is on the reversed surface, as any section is: a
 * choice of colours wins over the layout's own band (#1257).
 */
const callToAction = defineSection({
  label: t("section.callToAction"),
  icon: "megaphone",
  studioSample: 3,
  name: "cta",
  category: t("category.callToAction"),
  variants: optionsOf("field.ctaLayout.", CTA_LAYOUTS),
  fields: {
    title: TITLE_FIELD,
    text: PLAIN_TEXT_FIELD,
    buttonLabel: { kind: "text", label: t("field.buttonLabel") },
    buttonLink: { kind: "link", label: t("field.buttonLink"), button: "buttonLabel" },
    buttonNote: smallLineField(t("field.buttonNote"), t("field.buttonNote.help")),
  },
  // Its text beside the button was Wide before 3.21; format 10 keeps those saved then.
  defaults: {
    title: t("starter.ctaTitle"),
    text: t("starter.ctaText"),
    buttonLabel: t("starter.ctaButton"),
    buttonNote: "",
    contentWidth: "narrow",
  },
  // What its frame fills it with, as data, for the contrast of text on it (#2935).
  ownSurface: [
    { draws: { ground: "base-200" }, when: { variant: "split" } },
    { draws: { ground: "neutral" }, when: { variant: "banner", colors: "page" } },
  ],
  frame: (values) =>
    values.variant !== "banner"
      ? "bg-base-200"
      : values.colors === "inverse"
        ? "bg-base-100"
        : "bg-neutral text-neutral-content",
  render: ({ values, context }) => {
    const banner = values.variant === "banner";
    const width = contentWidthClass(values.contentWidth);
    const button = (
      <ButtonLink
        label={values.buttonLabel}
        link={values.buttonLink}
        context={context}
        kind="primaryLarge"
        className={banner ? "mt-8" : "shrink-0"}
      />
    );
    const note = <SmallLine text={values.buttonNote} className={banner ? "mt-4" : "mt-3"} />;
    return (
      <div
        className={
          banner
            ? `mx-auto ${width} text-center`
            : `mx-auto flex ${width} flex-col items-start gap-6 md:flex-row md:items-center md:justify-between`
        }
      >
        <div>
          <SectionTitle>{values.title}</SectionTitle>
          <SectionLead className="mt-4">{values.text}</SectionLead>
        </div>
        {banner || values.buttonNote.trim() === "" ? (
          <>
            {button}
            {note}
          </>
        ) : (
          // One column for the two, so the note stays under its button and a long one wraps.
          <div className="md:max-w-64 md:shrink-0">
            {button}
            {note}
          </div>
        )}
      </div>
    );
  },
});

/** Ready-made sections: Text, Text + Image and a Call to action. */
export const sectionsComponents: Readonly<Record<string, ComponentDef>> = {
  TextSection: textSection,
  TextImage: textImage,
  CallToAction: callToAction,
};
