import { optionsOf, t } from "@webforge/i18n/components";
import {
  type ImageValue,
  PICTURE_PLACE_CLASS,
  PICTURE_ROW_CLASS,
  PICTURE_ROWS_CLASS,
  PICTURE_ROWS_RIGHT_CLASS,
} from "@webforge/model";
import { type ReactNode, useContext } from "react";
import { CARD_ROWS } from "../card-rows.js";
import {
  CARD_COLORS_FIELD,
  CardTurns,
  TurnedCardGround,
  takesTurns,
  turnsRow,
  useCard,
} from "../card-turns.js";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import { type DrawnFrame, FRAME_FIELD, FramedPicture } from "../device-frame.js";
import {
  contentWidthClass,
  defineSection,
  SectionWidthContext,
  TEXT_FIELD,
  TITLE_FIELD,
} from "../frame.js";
import { LucideIcon } from "../icons.js";
import { CARD_HOVER_FIELDS, hoverClasses, PICTURE_HOVER_FIELDS } from "../motion.js";
import {
  EMPTY_PICTURE_CLASSES,
  Picture,
  pictureField,
  pictureRatio,
  pictureToDraw,
} from "../picture.js";
import type { RenderContext, ResolvedImage } from "../schema.js";
import { createFactsContext, createItemsContext, starterItems } from "../section-items.js";
import { BodyText, SectionHeader, SectionTitle, useMark } from "../typography.js";
import { BESIDE_FROM_TABLET, imageSizes } from "./column-layouts.js";

const FEATURES_LAYOUTS = ["cards", "centred", "list", "rows"] as const;
type FeaturesLayout = (typeof FEATURES_LAYOUTS)[number];

/** The cards layout's *Card height*: every card as tall as the tallest, or each its own height. */
const CARD_HEIGHTS = ["same", "fit"] as const;

/**
 * The grid each layout lays its features out in, the slot's own element (docs/components.md).
 * Cards are the same height on every row unless *Card height* is *Fit the text*; one saved
 * before there was a setting has none, which reads as *Same height* (#1511). The other layouts
 * have no card box, so each row keeps the height of its tallest feature.
 */
function gridClass(layout: FeaturesLayout, cardHeight: unknown): string {
  if (layout === "centred") return CARD_ROWS.threeGap10;
  if (layout === "list") return CARD_ROWS.twoGap8;
  if (layout === "rows") return "flex flex-col gap-16";
  return cardHeight === "fit" ? `${CARD_ROWS.threeGap6} items-start` : CARD_ROWS.threeGap6EveryRow;
}

/** What a layout has no use for: a card's colours without cards, and an image's frame and side. */
const HIDDEN_IN = {
  cards: ["frame", "firstImageRight"],
  centred: ["frame", "firstImageRight", "cardColors"],
  list: ["frame", "firstImageRight", "cardColors"],
  rows: ["cardColors"],
} as const satisfies Record<
  FeaturesLayout,
  readonly ("frame" | "firstImageRight" | "cardColors")[]
>;

/** The layout of the Features section a feature is in, and its cards' hover effect's classes. */
const [FeaturesItems, useFeaturesItems] = createItemsContext<FeaturesLayout>("cards");

/** The frame round every image in the Rows layout (#1636), or none. */
const [RowsFrame, useRowsFrame] = createFactsContext<{ readonly frame: DrawnFrame | "none" }>({
  frame: "none",
});

/**
 * A row's text and its image side by side from a tablet's width, each half of it, on every row
 * (#1635), and the image above the text on a phone. The page has the text first, so a screen
 * reader hears each feature's title before its image, whichever side that's on.
 */
const ROW_CLASSES = "grid items-center gap-8 md:grid-cols-2 md:gap-12";
/** The image's side: the left, unless the list's own rule says this row's is on the right. */
const ROW_IMAGE_CLASSES = "order-first md:order-[var(--wf-picture-side,-1)]";
/** The highest an image is without a frame, so a tall one isn't a whole window. */
const ROW_IMAGE_PX = 512;

/** Starter features: what a small business most often says about itself. */
const STARTER_ICONS = ["sparkles", "heart-handshake", "clock"] as const;

/**
 * What a business offers, or why to choose it (F-CM-2's Features / Services grid): a title, an
 * introduction and features, each an icon, a title and a few words, edited on the canvas and as a
 * list in the Edit panel. Laid out as cards, as centred icons with text, as a list in two
 * columns, the icon beside the text, or as rows, each an image beside its text, taking turns on
 * either side (#1635). A grid, so features read in order along each row.
 */
const features = defineSection({
  label: t("section.features"),
  icon: "layout-grid",
  studioSample: 2,
  // Its features are cards: Theme Studio draws it for the theme's card style.
  themeControls: ["cardStyle"],
  name: "features",
  category: t("category.features"),
  variants: optionsOf("field.featuresLayout.", FEATURES_LAYOUTS).map((layout) => ({
    ...layout,
    hides: HIDDEN_IN[layout.value],
  })),
  fields: {
    title: TITLE_FIELD,
    text: TEXT_FIELD,
    items: { kind: "slot", label: t("field.features"), allow: ["Feature"] },
    cardHeight: {
      kind: "select",
      label: t("field.cardHeight"),
      help: t("field.cardHeight.help"),
      options: optionsOf("field.cardHeight.", CARD_HEIGHTS),
      // Only cards have a box whose height shows.
      shownWhen: (values) => values.variant === "cards",
    },
    cardColors: CARD_COLORS_FIELD,
    // One for every row (product owner, 27 Dec 2026): the rows match, as cards do (#1636).
    frame: FRAME_FIELD,
    firstImageRight: {
      kind: "toggle",
      label: t("field.firstImageRight"),
      help: t("field.firstImageRight.help"),
      group: "style",
    },
    // Every card alike under the pointer, those added later too (F-DS-5, 2.12).
    ...CARD_HOVER_FIELDS,
    hover: {
      ...CARD_HOVER_FIELDS.hover,
      // In rows it's on the image, which has no text to underline, as an Image's is.
      offered: (values) =>
        values.variant === "rows"
          ? PICTURE_HOVER_FIELDS.hover.options.map((option) => option.value)
          : undefined,
    },
  },
  defaults: {
    contentWidth: "wide",
    frame: "none",
    firstImageRight: false,
    title: t("starter.featuresTitle"),
    text: `<p>${t("starter.featuresText")}</p>`,
    items: starterItems(
      "Feature",
      "feature",
      STARTER_ICONS.map((icon) => ({
        icon,
        title: t("starter.featureTitle"),
        text: `<p>${t("starter.featureText")}</p>`,
      })),
    ),
  },
  render: ({ values, slots, context }) => {
    const Items = slots.items;
    const turned = values.variant === "cards" && takesTurns(values.cardColors);
    const layout = turnsRow(gridClass(values.variant, values.cardHeight), turned);
    const items =
      values.variant === "rows" ? (
        <RowsFrame facts={{ frame: values.frame }}>
          <Items
            className={`${layout} ${values.firstImageRight ? PICTURE_ROWS_RIGHT_CLASS : PICTURE_ROWS_CLASS}${
              // For the places the canvas shows, until a row has an image: see `FeatureRow`.
              context.emptyImage === undefined ? "" : " group/rows"
            }`}
          />
        </RowsFrame>
      ) : (
        <Items className={layout} />
      );
    return (
      <div className={`mx-auto ${contentWidthClass(values.contentWidth)} space-y-10`}>
        <SectionHeader title={values.title} text={values.text} align="narrow" />
        <FeaturesItems layout={values.variant} hover={hoverClasses(values, "card")}>
          <CardTurns turned={turned}>{items}</CardTurns>
        </FeaturesItems>
      </div>
    );
  },
});

/** What a feature says, as its section's layout draws it. */
type FeatureViewProps = {
  readonly icon: string | undefined;
  readonly title: ReactNode;
  readonly text: ReactNode;
  readonly image: ImageValue | undefined;
  readonly context: RenderContext;
};

/** A row's image (#1635): in the section's frame, or at its own shape in the theme's corners. */
function RowImage({ image, alt }: { readonly image: ResolvedImage; readonly alt: string }) {
  const { frame } = useRowsFrame();
  const { hover } = useFeaturesItems();
  const sectionPx = useContext(SectionWidthContext);
  if (frame !== "none") {
    return (
      <FramedPicture
        frame={frame}
        image={image}
        alt={alt}
        sizes={imageSizes(() => undefined, BESIDE_FROM_TABLET, sectionPx)}
        className={`mx-auto${hover}`}
      />
    );
  }
  const widest = Math.ceil(ROW_IMAGE_PX * pictureRatio(image));
  return (
    // Held to its height by its width, which its place has before the image loads: by a most height
    // it would have no size until then, and the page would jump as it's scrolled.
    <div className="mx-auto" style={{ maxWidth: widest }}>
      <Picture
        image={image}
        alt={alt}
        sizes={imageSizes(() => widest, BESIDE_FROM_TABLET, sectionPx)}
        className={`h-auto w-full rounded-box${hover}`}
      />
    </div>
  );
}

/**
 * A feature in the Rows layout (#1635): its text beside its image, or, without one, its icon and
 * text across the row. On the canvas, while no feature of the section has an image, each shows a
 * place for one, as an Image without its image does; the first image anywhere takes the places
 * away, so a feature meant to have none is drawn as visitors see it. A feature can't know of the
 * others, so that's by the list's `group/rows`.
 */
function FeatureRow({
  symbol,
  title,
  text,
  image,
  context,
}: Omit<FeatureViewProps, "icon"> & { readonly symbol: ReactNode }) {
  const words = (
    // Across a row at Full, no wider than Wide's: longer lines are hard to read.
    // Breaks anywhere: the canvas has the title in an inline block, as wide as its longest word if not.
    <div className={`min-w-0 ${contentWidthClass("wide")} wrap-anywhere`}>
      <SectionTitle size="small">{title}</SectionTitle>
      <BodyText className="mt-2">{text}</BodyText>
    </div>
  );
  const picture = pictureToDraw(image, context);
  if (picture !== null) {
    return (
      <div className={`site-feature ${PICTURE_ROW_CLASS} ${ROW_CLASSES}`}>
        {words}
        <div className={`min-w-0 ${ROW_IMAGE_CLASSES}`}>
          <RowImage {...picture} />
        </div>
      </div>
    );
  }
  const across = (
    <div className="flex min-w-0 items-start gap-4">
      {symbol}
      {words}
    </div>
  );
  const hint = context.emptyImage?.();
  if (hint === undefined) return <div className="site-feature">{across}</div>;
  return (
    <div
      className={`site-feature ${PICTURE_PLACE_CLASS} ${ROW_CLASSES} group-has-[.wf-picture-row]/rows:block`}
    >
      {across}
      <div
        className={`${EMPTY_PICTURE_CLASSES} ${ROW_IMAGE_CLASSES} group-has-[.wf-picture-row]/rows:hidden`}
      >
        {hint}
      </div>
    </div>
  );
}

/** A feature as its section's layout draws it. */
function FeatureView({ icon, title, text, image, context }: FeatureViewProps) {
  const { layout, hover } = useFeaturesItems();
  const { box, colours, inBox } = useCard();
  const mark = useMark(layout === "cards" && inBox);
  const symbol =
    icon === undefined ? null : layout === "centred" ? (
      <span className="mx-auto grid size-14 place-items-center rounded-full bg-primary text-primary-content">
        <LucideIcon name={icon} className="size-7" />
      </span>
    ) : (
      <LucideIcon name={icon} className={`size-8 shrink-0 ${mark.icon}`} />
    );
  if (layout === "rows") {
    return <FeatureRow symbol={symbol} title={title} text={text} image={image} context={context} />;
  }
  if (layout === "list") {
    return (
      <div className={`site-feature flex items-start gap-4${hover}`}>
        {symbol}
        <div>
          <SectionTitle size="small">{title}</SectionTitle>
          <BodyText className="mt-2">{text}</BodyText>
        </div>
      </div>
    );
  }
  return (
    <div
      className={`${
        layout === "cards"
          ? box(`site-feature wf-card flex flex-col gap-4 rounded-box ${colours.card} p-6`)
          : "site-feature flex flex-col gap-4 text-center"
      }${hover}`}
    >
      {symbol}
      <SectionTitle size="small">{title}</SectionTitle>
      <BodyText>{text}</BodyText>
    </div>
  );
}

/** One feature of a Features section: an icon, a title and a few words, and an image in rows. */
const feature = defineComponent({
  label: t("element.feature"),
  icon: "badge-check",
  place: "child",
  // Its card, in its turn's colour (#1571) or as `useBox` fills it: what its text is measured on (#3026).
  ownSurface: [
    { draws: "turns", whenParent: { variant: "cards", cardColors: "turns" } },
    { draws: { box: "card" }, whenParent: { variant: "cards" } },
  ],
  fields: {
    icon: { kind: "icon", label: t("field.icon") },
    title: TITLE_FIELD,
    text: TEXT_FIELD,
    image: { ...pictureField(t("field.image")), help: t("field.featureImage.help") },
  },
  // Its section's other layouts draw no image (#1635): it's kept, and neither checked nor exported.
  hidesWhen: { image: { unless: { variant: "rows" }, of: "parent" } },
  // No icon: one the person removes stays removed (a default would come back in its place). The
  // section's starter features each have one.
  defaults: {
    title: t("starter.featureTitle"),
    text: `<p>${t("starter.featureText")}</p>`,
  },
  render: ({ values, context }) => (
    <TurnedCardGround>
      <FeatureView
        icon={values.icon}
        title={values.title}
        text={values.text}
        image={values.image}
        context={context}
      />
    </TurnedCardGround>
  ),
});

/** The Features section and its features. */
export const featuresComponents: Readonly<Record<string, ComponentDef>> = {
  Features: features,
  Feature: feature,
};
