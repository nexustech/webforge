// The catalogue as plain data (4.8, architecture §4): each component's name, place, fields and
// defaults, without React or the components themselves, so `packages/commands` (and the MCP
// server's tools after it) can read what a component has and check what is set on it.
// `catalogue-data.json` is written from the library by `pnpm catalogue-data`; a test fails when it
// is stale.

import {
  COLOR_ROLES,
  type FieldData,
  fieldDataSchema,
  type SnapshotComponent,
  TEXT_STYLES,
} from "@webforge/model";
import { z } from "zod";
import data from "./catalogue-data.json" with { type: "json" };
import { BUSINESS_FACTS } from "./component-facts.js";
import type { MayBeLeftOut } from "./left-out.js";
import type { HeadingKind } from "./main-heading.js";
import { BOXES } from "./own-surface.js";
import { withPlacedSlots } from "./placed-slots.js";
import {
  type DrawingsOf,
  drawnHeadingsOf,
  drewUnlinkedButtonOf,
  leftOutOf,
  type MayLackLinks,
  storedDataOf,
} from "./stored-data.js";

export { type Collects, collectsOf } from "./collects.js";
export {
  type BusinessFact,
  businessShownBy,
  fieldValue,
  kindIn,
  lastDayOf,
  ownCodeOf,
  soldLinkOf,
} from "./component-facts.js";
// How the editor names a component, and one this version can't show (#2158).
export {
  componentLabel,
  givenItemName,
  itemInSentence,
  itemKind,
  itemName,
  quotedName,
} from "./component-label.js";
// What the check of a site's own component says of it (C8, #2166).
export { problemWords, readDefinition } from "./component-problem-words.js";
export { countedSections } from "./counted-sections.js";
// A site's own component as its source defines it, checked before it's kept (#2803).
export {
  DEFINED_COMMON_OPTIONS,
  DEFINED_FIELD_OPTIONS,
  DEFINED_ITEM_OPTIONS,
  definedDescriptorSchema,
  REFUSED_FIELD_NAMES,
} from "./defined-descriptor.js";
// The values a site's own component is drawn with (6.23).
export { drawnValues } from "./drawn-values.js";
// What a field may hold (#667), the rule the editor uses too, and the icon names it takes (#1251).
export { fieldValueSchema, ICON_NAMES_TAKEN } from "./field-values.js";
// The fields a component's layout or values leave unused, as the Edit panel hides them (#670).
export { secondOfOne } from "./held-once.js";
export {
  type HidingParent,
  hiddenFieldsOf,
  hideableFieldsOf,
} from "./hidden-fields.js";
export { leftOutBy } from "./left-out.js";
export { pageHeadings } from "./main-heading.js";
// Opening hours as a page lists them, for the question an AI app's change to them asks (#3151).
export { openingHoursLines } from "./opening-hours.js";
export { OWN_DRAWING_MAX } from "./own-cleaned.js";
// Adding and changing one of a site's own components, for the editor and an AI's tools (#2169).
export {
  addedComponent,
  type ComponentReach,
  changedComponent,
  componentOf,
  componentOfType,
  componentReach,
  componentsNamed,
  componentWithSource,
  fieldsLosing,
  usesOf,
} from "./own-components.js";
// Where in its source a component's check says a thing is (#2166).
export { problemsFoundIn } from "./own-findings.js";
// Whether an element's examples are its prices, and which of them (#3068).
export { isPriceField, isPriceMark, onlyPricesMarked } from "./price-marks.js";
export { ratingOf } from "./ratings.js";
export { withCleanText } from "./rich-text-html.js";
export { asParent, saidFieldsOf } from "./said-by.js";
export { type DrawingsOf, drawnForBuild, shownComponentName } from "./stored-data.js";
// What an element's text is on, and its colour there (#3026).
export { textDownTo } from "./text-around.js";
// Which chosen colour decides whether a text can be read (#2980).
export {
  choosesColour,
  otherDevices,
  showsHovered,
  type TextByColour,
  type TextFacts,
  textsByColour,
} from "./text-by-colour.js";
// What each colour field colours, and so the contrast it needs (#2945).
export { COLOUR_FIELDS, type ColourUse, colourUseOf } from "./text-colour-fields.js";
// The values a site's own component is tried with, for its check (#2166).
export { triedDraws } from "./tried-values.js";

/** A component's field as data: its kind and what the kind needs (a select's options…). */
export type CatalogueField = FieldData;

/** The values some fields must have for a declaration to hold: see `matchesWhen`. */
const whenSchema = z.record(z.string(), z.union([z.string(), z.boolean()]));

/** A component as data: what the Add panel calls it, where it goes, its fields and defaults. */
export const catalogueComponentSchema = z.strictObject({
  label: z.string(),
  /** Its Lucide icon, by name. */
  icon: z.string(),
  place: z.enum(["section", "element", "layout", "child"]),
  category: z.string().optional(),
  advancedOnly: z.literal(true).optional(),
  framed: z.literal(true).optional(),
  presets: z
    .array(
      z.strictObject({
        id: z.string(),
        label: z.string(),
        icon: z.string(),
        values: z.record(z.string(), z.unknown()),
      }),
    )
    .optional(),
  fields: z.record(z.string(), fieldDataSchema),
  defaults: z.record(z.string(), z.unknown()),
  /** Its colour colours a drawing, not text: graphics need 3:1, not 4.5:1 (WCAG 1.4.11, #670). */
  graphic: z.literal(true).optional(),
  /** The pictures it draws behind its content, and in which layouts: see `drawsPictureBehind`. */
  pictureBehind: z
    .array(
      z.strictObject({
        field: z.string(),
        variants: z.array(z.string()).optional(),
        inset: whenSchema.optional(),
      }),
    )
    .optional(),
  /** The fields each layout doesn't use (#311): its pictures aren't exported, nor checked (#670). */
  variantHides: z.record(z.string(), z.array(z.string())).optional(),
  /**
   * The fields its column form doesn't use (HF-4, 5.39): a section's frame and its layout, hidden
   * while it is in a Footer column, whose type is `FooterColumn` (#1334). Not exported, nor checked.
   */
  columnHides: z.array(z.string()).optional(),
  /**
   * The fields shown only while a number field, its own or its parent's, is at least some number
   * (6.16c): a Table's headings and its rows' cells past its Columns. Not exported, nor checked.
   */
  shownAtLeast: z
    .record(
      z.string(),
      z.strictObject({
        field: z.string(),
        atLeast: z.int(),
        of: z.literal("parent").optional(),
      }),
    )
    .optional(),
  /**
   * The fields hidden while others, its own or its parent's, have some values, or unless they do
   * (#1635): see `HidesWhen`. Not exported, nor checked.
   */
  hidesWhen: z
    .record(
      z.string(),
      z.union([
        z.strictObject({ when: whenSchema, of: z.literal("parent").optional() }),
        z.strictObject({ unless: whenSchema, of: z.literal("parent").optional() }),
      ]),
    )
    .optional(),
  /**
   * The text style its text is set in (#670): one, or one for each value of a field (a Heading's
   * size), so Site Check knows how much contrast it needs, as the colour field does.
   */
  textStyle: z
    .union([
      z.enum(TEXT_STYLES),
      z.strictObject({ field: z.string(), styles: z.record(z.string(), z.enum(TEXT_STYLES)) }),
    ])
    .optional(),
  /** How it writes the page's main heading, `<h1>`, which Site Check counts: see `mainHeadingsOf`. */
  mainHeading: z
    .strictObject({
      field: z.string(),
      when: z.record(z.string(), z.string()).optional(),
      html: z.literal(true).optional(),
    })
    .optional(),
  /**
   * The field its title is in, a titled section's: the page's main heading on a page with none of
   * its own (#1173), as `pageHeadings` decides.
   */
  titleField: z.string().optional(),
  /** The field its subtitle is in, the line under its title: see `colourUseOf` (#2945). */
  subtitleField: z.string().optional(),
  /** What it collects from a visitor, which Site Check finds forms by (#1643): see `collectsOf`. */
  collects: z
    .discriminatedUnion("what", [
      z.strictObject({
        what: z.literal("message"),
        when: whenSchema.optional(),
      }),
      z.strictObject({
        what: z.literal("signup"),
        addressField: z.string(),
        emailNameField: z.string().optional(),
        when: whenSchema.optional(),
      }),
    ])
    .optional(),
  /** The surfaces it draws itself on, besides its Appearance's (#1641): see `ownSurfaceOf`. */
  ownSurface: z
    .array(
      z.strictObject({
        draws: z.union([
          z.enum(["none", "turns", "flipped"]),
          z.strictObject({ ground: z.enum(COLOR_ROLES) }),
          z.strictObject({ box: z.enum(BOXES) }),
          z.strictObject({ tint: z.string() }),
        ]),
        when: whenSchema.optional(),
        whenParent: whenSchema.optional(),
      }),
    )
    .optional(),
  /** It shows something from another site, a video or a map, which may set cookies (#1995). */
  embedsThirdParty: z.literal(true).optional(),
  /** The field holding its own HTML, CSS and script (#1995), which Site Check and the export read. */
  ownCode: z.strictObject({ field: z.string() }).optional(),
  /** The field holding its payment link: it sells something (#1995), which Site Check checks. */
  sells: z.strictObject({ linkField: z.string() }).optional(),
  /** Its fields holding a rating (#1532): one a generated change writes is marked as an example. */
  ratings: z.array(z.string()).optional(),
  /** Its text fields that are a price by what they're for (#3068, #3069). */
  prices: z.array(z.string()).optional(),
  /** Its text fields that say what somebody said, and who (#1533): see `SaidBy`. */
  saidBy: z
    .strictObject({
      fields: z.array(z.string()),
      samplesAreExamples: z.literal(true).optional(),
      when: whenSchema.optional(),
      of: z.literal("parent").optional(),
    })
    .optional(),
  /** The date field (`YYYY-MM-DD`) after which it's out of date (#1995), which Site Check tips on. */
  expires: z.strictObject({ lastDayField: z.string() }).optional(),
  /** It lists dishes: a food business's menu, which its structured data links to (#3044). */
  listsDishes: z.literal(true).optional(),
  /** It lists prices: a restaurant's menu to its structured data, with no dishes listed (#1995). */
  listsPrices: z.literal(true).optional(),
  /** It's made to open a page (a Hero), so its settings lead to the Header's Background (HH-1). */
  opensPage: z.literal(true).optional(),
  /** One of the site's own components (C1): see `leftOutBy`. */
  stored: z.literal(true).optional(),
  /** Which of Site Settings' business facts it shows (#1995): see `businessShownBy`. */
  showsBusiness: z
    .array(
      z.strictObject({
        fact: z.enum(BUSINESS_FACTS),
        off: z.string().optional(),
        ownField: z.string().optional(),
      }),
    )
    .optional(),
  /** Nothing in it writes the page's main heading, as `pageHeadings` counts (a Footer column's). */
  noMainHeading: z.literal(true).optional(),
});

/** See {@link catalogueComponentSchema}. */
export type CatalogueComponent = z.infer<typeof catalogueComponentSchema> &
  MayBeLeftOut &
  MayLackLinks &
  Pick<HeadingKind, "drawnHeadings">;

/** The whole catalogue as data, by component type. */
export const catalogueSchema = z.record(z.string(), catalogueComponentSchema);

/** See {@link catalogueSchema}. */
export type Catalogue = Record<string, CatalogueComponent>;

/**
 * The Appearance group's Text controls (2.22b): a section without a title of its own has the group
 * without them. Their names as `appearance.ts` has them; a test checks they agree.
 */
export const APPEARANCE_TEXT_FIELDS = [
  "lookFont",
  "lookSize",
  "lookWeight",
  "lookItalic",
  "lookUnderline",
  "lookCase",
  "lookAlign",
] as const;

/**
 * `catalogue-data.json` as written: the styling fields every section and element has once, the
 * Appearance group's (2.22) and *Style this ‹component›…*'s deeper ones (3.13b), each component
 * with `appearance`, `"all"` or `"noText"` (a section without a title), in place of them repeated
 * in it; and the dialog's fields for elements and for titled sections once too, each component
 * with `deeper` naming which it has. {@link CATALOGUE} puts them back.
 */
export const catalogueFileSchema = z.strictObject({
  appearance: z.record(z.string(), fieldDataSchema),
  /** The dialog's Spacing for elements (3.13b): every element has it. */
  element: z.record(z.string(), fieldDataSchema),
  /** The dialog's Title group (3.13b): every section with a title of its own has it. */
  titled: z.record(z.string(), fieldDataSchema),
  components: z.record(
    z.string(),
    catalogueComponentSchema.extend({
      appearance: z.enum(["all", "noText"]).optional(),
      /** Which of `element` and `titled` it has, after the shared group. */
      deeper: z.enum(["element", "titled"]).optional(),
    }),
  ),
});

/** See {@link catalogueFileSchema}. */
export type CatalogueFile = z.infer<typeof catalogueFileSchema>;

/**
 * The catalogue `file` holds, with each component's Appearance fields where the library has them:
 * first on an element; on a section after its own options, colours and overlay, its background and
 * box before its text (F23, #1180).
 */
export function expandCatalogue(file: CatalogueFile): Catalogue {
  const text: readonly string[] = APPEARANCE_TEXT_FIELDS;
  return Object.fromEntries(
    Object.entries(file.components).map(([type, { appearance, deeper, ...component }]) => {
      const section = component.place === "section";
      const shared = Object.entries(file.appearance).filter(
        ([name]) => appearance === "all" || !text.includes(name),
      );
      const group =
        appearance === undefined
          ? []
          : section
            ? // Its background and box, then its text, its colour last (SECTION_APPEARANCE_ORDER).
              [
                ...shared.filter(
                  ([name, field]) =>
                    !text.includes(name) && name !== "lookColor" && !field.inDialog,
                ),
                ...shared.filter(([name]) => text.includes(name) || name === "lookColor"),
                // The dialog's deeper fields (3.13b) after the group, as before.
                ...shared.filter(([, field]) => field.inDialog === true),
              ]
            : shared;
      const own = Object.entries(deeper === undefined ? {} : file[deeper]);
      const rest = Object.entries(component.fields);
      const names = rest.map(([name]) => name);
      const at = section ? Math.max(names.indexOf("colors"), names.indexOf("overlayColor")) + 1 : 0;
      const fields = Object.fromEntries([
        ...rest.slice(0, at),
        ...group,
        ...own,
        ...rest.slice(at),
      ]);
      return [type, { ...component, fields }];
    }),
  );
}

const FILE = catalogueFileSchema.parse(data);

/** Webforge's site components as data (`catalogue-data.json`), the Appearance group put back. */
export const CATALOGUE: Catalogue = expandCatalogue(FILE);

/**
 * The catalogue of a site read from its file (C1): Webforge's components with the site's own
 * `components`, as `catalogueOf` gives the editor's list with them (`withStoredComponents`), which
 * a test checks. Each slot that accepts a place takes those of its place after its own. Main reads
 * a site from its file, never from the window (X5), so its publish gate checks the site with this,
 * and with `drawings`, what the site's own components drew for the publish (C5, #2163).
 */
export function catalogueWith(
  components: readonly SnapshotComponent[],
  drawings?: DrawingsOf,
): Catalogue {
  if (components.length === 0) return CATALOGUE;
  const added = components.map((component) => {
    const data = storedDataOf(component);
    if (drawings === undefined) return [component.type, data] as const;
    const drawingOf = drawings(component);
    const drawn = {
      leftOut: leftOutOf(data, drawingOf),
      drawnHeadings: drawnHeadingsOf(data, drawingOf),
      drewUnlinkedButton: drewUnlinkedButtonOf(data, drawingOf),
    };
    return [component.type, { ...data, ...drawn }] as const;
  });
  return withPlacedSlots({ ...CATALOGUE, ...Object.fromEntries(added) });
}

/**
 * The styling fields many components share, each defined once (#1250): the Appearance group's
 * (2.22), and *Style this ‹component›…*'s for elements and for titled sections (3.13b). A component
 * has some or all of them; its own fields are the rest.
 */
export const SHARED_STYLE_FIELDS: Readonly<Record<string, CatalogueField>> = {
  ...FILE.appearance,
  ...FILE.element,
  ...FILE.titled,
};
