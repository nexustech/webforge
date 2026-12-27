import { t } from "@webforge/i18n/components";
import { overlayLayer } from "./background.js";
import {
  contentWidthClass,
  defineSection,
  smallLineField,
  TEXT_FIELD,
  TITLE_FIELD,
} from "./frame.js";
import { ButtonLink, SectionHeader, SmallLine } from "./typography.js";

// A section with both looks of the small line (#1640), for its tests and stories until a section of
// Webforge's has one: a line above its title and a note under its button, on each ground a frame
// can give them. Its words are other sections', as it's in no library.

const LAYOUTS = ["plain", "raised", "banner", "picture"] as const;

const smallLines = defineSection({
  label: t("section.callToAction"),
  icon: "megaphone",
  name: "small-lines",
  variants: LAYOUTS.map((value) => ({ label: value, value })),
  // The picture layout draws its own, as the Hero's does (HH-3).
  background: "own",
  pictureBehind: [{ field: "image", variants: ["picture"] }],
  frame: ({ variant, ...values }) =>
    ({
      plain: "bg-base-100",
      raised: "bg-base-200",
      banner: "bg-neutral text-neutral-content",
      picture: `relative ${overlayLayer(values).ground} ${overlayLayer(values).text}`,
    })[variant],
  fields: {
    eyebrow: smallLineField(t("field.title")),
    title: TITLE_FIELD,
    text: TEXT_FIELD,
    image: { kind: "media", label: t("field.image") },
    buttonLabel: { kind: "text", label: t("field.buttonLabel") },
    smallNote: smallLineField(t("field.text"), t("field.image")),
  },
  defaults: {
    contentWidth: "wide",
    eyebrow: "Since 1987",
    title: "Bread worth getting up for",
    text: "<p>Baked each morning, on the high street.</p>",
    buttonLabel: "Book a table",
    smallNote: "No booking fee",
  },
  render: ({ values, context }) => {
    const image = values.variant === "picture" && values.image ? values.image.mediaId : undefined;
    const picture = image === undefined ? null : context.image(image);
    return (
      <>
        {picture === null ? null : (
          <>
            <img src={picture.src} alt="" className="absolute inset-0 h-full w-full object-cover" />
            <div className={`absolute inset-0 ${overlayLayer(values).layer}`} />
          </>
        )}
        <div className={`relative mx-auto ${contentWidthClass(values.contentWidth)} text-center`}>
          <SmallLine text={values.eyebrow} look="eyebrow" className="mb-2" />
          <SectionHeader title={values.title} text={values.text} bare />
          <ButtonLink
            label={values.buttonLabel}
            link={{ kind: "url", href: "https://example.com/book" }}
            context={context}
            className="mt-8"
          />
          <SmallLine text={values.smallNote} className="mt-3" />
        </div>
      </>
    );
  },
});

/** The example's family, as a catalogue family is listed. */
export const smallLineComponents = { SmallLines: smallLines };
