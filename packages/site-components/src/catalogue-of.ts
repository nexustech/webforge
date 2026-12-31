// A list of components as plain data (#2158): what `catalogue-data.json` holds for Webforge's own
// components, worked out from any list, so a site with components of its own (ADR 0028) has a
// catalogue that names them. Every reader of a site's components asks the session for its list
// and this for its catalogue, never the module constants.

import {
  APPEARANCE_FIELDS,
  APPEARANCE_TEXT_FIELD_NAMES,
  DIALOG_ELEMENT_FIELDS,
  DIALOG_FIELDS,
  DIALOG_TITLE_FIELDS,
} from "./appearance.js";
import { siteLibrary } from "./catalogue/index.js";
import {
  CATALOGUE,
  type Catalogue,
  catalogueFileSchema,
  expandCatalogue,
} from "./catalogue-data.js";
import type { ComponentDef, ComponentLibrary } from "./component-def.js";

/** The styling fields every section and element has: the Appearance group's and the dialog's. */
const STYLING = { ...APPEARANCE_FIELDS, ...DIALOG_FIELDS };

/**
 * `def`'s text style as data (#670): the one it has, or, when a select field changes it, its
 * style for each of that field's values.
 */
function textStyleAsData(def: ComponentDef): unknown {
  const styleOf = def.textStyle as ((values: Record<string, unknown>) => unknown) | undefined;
  if (styleOf === undefined) return undefined;
  const base = styleOf({ ...def.defaults });
  for (const [name, field] of Object.entries(def.fields)) {
    if (field.kind !== "select") continue;
    const styles = Object.fromEntries(
      field.options.map((option) => [
        option.value,
        styleOf({ ...def.defaults, [name]: option.value }),
      ]),
    );
    if (Object.values(styles).some((style) => style !== base)) return { field: name, styles };
  }
  return base;
}

/**
 * `library` as `catalogue-data.json` holds it: every component without what only rendering needs
 * (its render, frame and behaviours) and without functions (a field's `unavailable`), as JSON
 * keeps it; the styling fields every component has once, each component marked as having them
 * (2.22b, 3.13b). `pnpm catalogue-data` writes the file from Webforge's own list with it, in the
 * order its keys come here: unchecked, since {@link catalogueFileSchema} puts them in its own.
 */
export function catalogueFileOf(library: ComponentLibrary): unknown {
  const group = Object.keys(STYLING);
  const entries = Object.entries(library.components).map(([type, def]) => {
    const {
      label,
      icon,
      place,
      category,
      advancedOnly,
      framed,
      presets,
      fields,
      defaults,
      variantHides,
      shownAtLeast,
      hidesWhen,
      columnHides,
      graphic,
      pictureBehind,
      mainHeading,
      titleField,
      subtitleField,
      noMainHeading,
      collects,
      ownSurface,
      embedsThirdParty,
      ownCode,
      sells,
      ratings,
      prices,
      saidBy,
      expires,
      showsBusiness,
      listsDishes,
      listsPrices,
      opensPage,
      stored,
    } = def;
    const has = group.filter((name) => Object.hasOwn(fields, name));
    const appearance =
      has.length === 0
        ? undefined
        : has.length === group.length
          ? "all"
          : // Without the Text controls only: anything else isn't the group.
            has.length === group.length - APPEARANCE_TEXT_FIELD_NAMES.length
            ? "noText"
            : "partial";
    // The dialog's fields for elements, or for titled sections, written once too (3.13b).
    const deeper = Object.hasOwn(fields, "lookPadding")
      ? "element"
      : Object.hasOwn(fields, "lookTitleColor")
        ? "titled"
        : undefined;
    const shared =
      deeper === "element" ? DIALOG_ELEMENT_FIELDS : deeper === "titled" ? DIALOG_TITLE_FIELDS : {};
    const own = Object.fromEntries(
      Object.entries(fields).filter(
        ([name]) => !has.includes(name) && !Object.hasOwn(shared, name),
      ),
    );
    return [
      type,
      {
        label,
        icon,
        place: place ?? "element",
        category,
        advancedOnly,
        framed,
        presets,
        appearance,
        deeper,
        fields: own,
        defaults,
        variantHides,
        shownAtLeast,
        hidesWhen,
        columnHides,
        graphic,
        pictureBehind,
        textStyle: textStyleAsData(def),
        mainHeading,
        titleField,
        subtitleField,
        noMainHeading,
        collects,
        ownSurface,
        embedsThirdParty,
        ownCode,
        sells,
        ratings,
        prices,
        saidBy,
        expires,
        showsBusiness,
        listsDishes,
        listsPrices,
        opensPage,
        stored: stored === undefined ? undefined : true,
      },
    ];
  });
  // Through JSON: functions and undefined go, as they would from the file, and a step or option
  // kept for values saved before (HH-3's 70% overlay), which AI apps aren't offered.
  return JSON.parse(
    JSON.stringify(
      {
        appearance: STYLING,
        element: DIALOG_ELEMENT_FIELDS,
        titled: DIALOG_TITLE_FIELDS,
        components: Object.fromEntries(entries),
      },
      (key, value: unknown) =>
        (key === "steps" || key === "options") && Array.isArray(value)
          ? value.filter((choice: { kept?: true }) => choice.kept !== true)
          : value,
    ),
  );
}

/** Each list's catalogue, worked out once: a list is made again when its components change. */
const catalogues = new WeakMap<ComponentLibrary, Catalogue>();

/**
 * `library`'s components as data: {@link CATALOGUE} itself for Webforge's own list, so start-up
 * works nothing out; any other list's once, from its components. Each built-in slot's `allow`
 * names the list's own components too, as `createLibrary` made it, so the whole list is read.
 */
export function catalogueOf(library: ComponentLibrary): Catalogue {
  if (library === siteLibrary) return CATALOGUE;
  const known = catalogues.get(library);
  if (known !== undefined) return known;
  // A component whose styling fields aren't the whole group (`"partial"`) fails here, as it fails
  // the file's test.
  const catalogue = expandCatalogue(catalogueFileSchema.parse(catalogueFileOf(library)));
  catalogues.set(library, catalogue);
  return catalogue;
}
