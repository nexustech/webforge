// A site's own component (C1, ADR 0028) as data, read from its descriptor without running its code
// (point 4). Both the editor's list (`withStoredComponents`) and main's catalogue
// (`catalogueWith`, in catalogue-data) read it here, so the two agree on its fields and defaults.

import { t } from "@webforge/i18n/components";
import {
  componentName,
  type FieldData,
  type OwnDrawing,
  type OwnDrawingsByKey,
  ownDrawingKey,
  type SnapshotComponent,
  type StoredComponent,
  withoutGonePictures,
} from "@webforge/model";
import { kindIn } from "./component-facts.js";
import { acceptsFieldValue, TOKEN_KINDS } from "./field-values.js";
import type { MayBeLeftOut } from "./left-out.js";
import type { HeadingKind } from "./main-heading.js";
import {
  behavioursIn,
  cleanedDrawing,
  hasUnlinkedButton,
  headingsShownIn,
  nothingShownBy,
} from "./own-cleaned.js";
import type { OwnBehaviour } from "./own-parts.js";
import { withCleanText } from "./rich-text-html.js";

/**
 * The options of a field only Webforge's own components set: the Style dialog's, an option group,
 * a value drawn while unset, a CSS name, and Site Settings' values or a collection's item it may
 * show. A site's own component's field has none of them.
 */
const WEBFORGE_ONLY: ReadonlySet<string> = new Set([
  "inDialog",
  "optionGroup",
  "unset",
  "alsoCalled",
  "bindable",
  "itemBindable",
]);

/**
 * What a list item's field never has besides: it's the same on every device (`responsive`), and
 * `sensitive` is read on an element's own fields only (`destinationChanges`), never on an item's.
 */
const ITEM_LEFT_OUT: ReadonlySet<string> = new Set([...WEBFORGE_ONLY, "responsive", "sensitive"]);

/** `data` without the options `left` names. */
const without = (data: object, left: ReadonlySet<string>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(data).filter(([key]) => !left.has(key)));

/**
 * A field as a site's own component has it: without {@link WEBFORGE_ONLY}'s options, set per
 * device only where `defineComponent` lets a field be (a design token, C4), and a list's defaults
 * only where its items' fields take them, as a component's own defaults are kept.
 */
function storedField(data: FieldData): FieldData {
  const field = without(data, WEBFORGE_ONLY);
  if (!TOKEN_KINDS.has(data.kind)) delete field.responsive;
  if (data.kind === "list") {
    const fields = Object.fromEntries(
      Object.entries(data.fields).map(([name, item]) => [name, without(item, ITEM_LEFT_OUT)]),
    );
    field.fields = fields;
    field.defaults = Object.fromEntries(
      Object.entries(data.defaults).flatMap(([name, value]) => {
        // An item's value is the same on every device.
        const item = kindIn(data.fields, name);
        if (item === undefined || !acceptsFieldValue(item, value, { responsive: false })) return [];
        // What's in a component's file isn't trusted to be what an editor wrote (S23).
        return [[name, withCleanText(item, value)]];
      }),
    );
  }
  // Only options were taken away, none of which a kind needs.
  return field as FieldData;
}

/** The icon of every one of a site's own components (#1753): its file names none (ADR 0028). */
const OWN_COMPONENT_ICON = "puzzle";

/** What the list and the catalogue hold of a site's own component. */
export type StoredData = {
  readonly label: string;
  readonly icon: string;
  readonly place: "section" | "element";
  readonly category?: string;
  readonly fields: Readonly<Record<string, FieldData>>;
  /**
   * The defaults its fields can hold, rich text cleaned: a new one starts from a field's own empty
   * value for any other.
   */
  readonly defaults: Readonly<Record<string, unknown>>;
  /** Told from Webforge's own by this. */
  readonly stored: true;
};

/**
 * The name of one of the site's own components as it's shown anywhere, or what it's called when
 * nothing in its name can be seen: the check of a file refuses one, and a site's file can have it.
 */
export const shownComponentName = (
  descriptor: Pick<StoredComponent["descriptor"], "label" | "place">,
): string => componentName(descriptor) || t(`add.ownUntitled.${descriptor.place}`);

/** `component`'s {@link StoredData}, from its descriptor. */
export function storedDataOf(component: SnapshotComponent): StoredData {
  const { place, category, fields: data, defaults } = component.descriptor;
  const fields = Object.fromEntries(
    Object.entries(data).map(([name, field]) => [name, storedField(field)]),
  );
  const held: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(defaults)) {
    const field = kindIn(fields, name);
    if (field === undefined) continue;
    if (!acceptsFieldValue(field, value, { responsive: field.responsive === true })) continue;
    held[name] = withCleanText(field, value);
  }
  return {
    label: shownComponentName(component.descriptor),
    icon: OWN_COMPONENT_ICON,
    place,
    ...(category === undefined ? {} : { category }),
    fields,
    defaults: held,
    stored: true,
  };
}

/** What an element of one of the site's own components with `props` drew. */
type DrawingOf = (props: Readonly<Record<string, unknown>>) => OwnDrawing | undefined;

/**
 * What the elements of each of the site's own components drew: nothing is said of one it gives none
 * for, as the editor has yet to have it drawn. A build's is {@link drawnForBuild}.
 */
export type DrawingsOf = (component: SnapshotComponent) => DrawingOf;

/**
 * `drawings` as main made them for a build: an element without one can't be shown. Main has a
 * picture that `hasPicture` doesn't know, gone from Media, drawn as not chosen.
 */
export const drawnForBuild =
  (drawings: OwnDrawingsByKey, hasPicture: (mediaId: string) => boolean = () => true): DrawingsOf =>
  (component) =>
  (props) => {
    const { fields } = component.descriptor;
    const key = ownDrawingKey(component, withoutGonePictures(fields, props, hasPicture));
    return Object.hasOwn(drawings, key) ? drawings[key] : { problem: "values" };
  };

/** Why an element of `component`, whose data is `data`, is left out of a build (`leftOutBy`). */
export function leftOutOf(
  data: StoredData,
  drawingOf: DrawingOf,
): NonNullable<MayBeLeftOut["leftOut"]> {
  return (props) => {
    const drawing = drawingOf(props);
    return drawing === undefined ? undefined : nothingShownBy(data, drawing, props);
  };
}

/** What `drawing` shows, cleaned, or undefined for none, or one that can't be shown. */
function htmlOf(drawing: OwnDrawing | undefined): string | undefined {
  if (drawing === undefined) return undefined;
  const shown = cleanedDrawing(drawing);
  return "html" in shown ? shown.html : undefined;
}

/**
 * The scripts an element of the component whose data is `data` drew a use of (#2164). One left out of
 * a website is never asked: `walkNodes` skips it.
 */
export const drawnBehavioursOf =
  (data: StoredData, drawingOf: DrawingOf) =>
  (props: Readonly<Record<string, unknown>>): readonly OwnBehaviour[] => {
    const html = htmlOf(drawingOf(props));
    return html === undefined ? [] : behavioursIn(html, data, props);
  };

/** A component whose list knows what the site's own drew: what Site Check says of its buttons. */
export type MayLackLinks = {
  /** Whether an element of it with `props` drew a button whose link isn't chosen (#2937). */
  readonly drewUnlinkedButton?: (props: Readonly<Record<string, unknown>>) => boolean;
};

/** Whether an element of the component whose data is `data` drew a button with no link chosen. */
export const drewUnlinkedButtonOf =
  (data: StoredData, drawingOf: DrawingOf): NonNullable<MayLackLinks["drewUnlinkedButton"]> =>
  (props) => {
    const html = htmlOf(drawingOf(props));
    return html !== undefined && hasUnlinkedButton(html, data, props);
  };

/** The main headings an element of the component whose data is `data` drew: none if it shows nothing. */
export function drawnHeadingsOf(
  data: StoredData,
  drawingOf?: DrawingOf,
): NonNullable<HeadingKind["drawnHeadings"]> {
  return (props, drawing = drawingOf?.(props)) => {
    if (drawing === undefined) return 0;
    const shown = cleanedDrawing(drawing);
    if ("problem" in shown || !shown.html.includes("<h1")) return 0;
    // Asked first, as it holds what's put in its places to the limit.
    if (nothingShownBy(data, drawing, props) !== undefined) return 0;
    return headingsShownIn(shown.html, data, props);
  };
}
