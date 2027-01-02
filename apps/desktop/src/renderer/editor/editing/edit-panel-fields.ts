import {
  type EditPanelField,
  type FieldSpec,
  fieldOff,
  type ItemFieldKind,
  type OptionGroup,
} from "@webforge/editor-ui";
import { reason } from "@webforge/i18n";
import { optionsOf, t } from "@webforge/i18n/components";
import {
  anchorTaken,
  BOX_PX_MAX,
  BOX_SIDES,
  type Breakpoint,
  designAt,
  type KeptElement,
  type NodeDoc,
  type PageId,
  type SiteDoc,
  SPACING_TOKENS,
  sameJson,
  shortened,
} from "@webforge/model";
import {
  APPEARANCE_FIELDS,
  asOffered,
  type ComponentLibrary,
  type FieldDef,
  type FieldParent,
  type FieldSite,
  fieldsHiddenBy,
  LIST_ITEMS_MAX,
  MAX_TEXT_LENGTH,
  shownValueOf,
  textStylesOf,
  withLook,
} from "@webforge/site-components";
import { quotablePageName } from "../element-place.js";
import { fieldGroupOf } from "../field-group.js";
import { type FieldTarget, fieldTarget, selectedCantShow } from "../field-target.js";
import { overlayWarning } from "../overlay-warning.js";
import { provenanceOf } from "../provenance.js";
import {
  DEVICES,
  differsFromDefault,
  isOverridden,
  sourceOf,
  valueAt,
} from "../responsive-value.js";
import { advancedFields } from "./advanced-fields.js";
import { withBindingChoice } from "./binding-fields.js";
import { arranged, gradientSource } from "./dialog-fields.js";
import { type EditableList, editableList, isFull, listItems } from "./list-edit.js";

/**
 * The Edit panel's spec for a field (R11): its kind with everything its renderer needs, or undefined
 * for fields edited elsewhere, as slots are, by dragging elements in. Lists, and slots of one type,
 * are drawn as lists by {@link listField} (see editableList).
 */
export function specOf(field: FieldDef): FieldSpec | undefined {
  const { label } = field;
  switch (field.kind) {
    // The input stops at the longest text the field takes, as a change past it isn't recorded.
    case "text":
      return {
        kind: "text",
        label,
        maxLength: MAX_TEXT_LENGTH,
        // Text the page shows, such as a title or a button's words: under its label, at the panel's
        // width, as it runs long (#1007).
        ...(field.inline === true ? { wide: true } : {}),
        // A date (#865): the browser's date picker, its value `YYYY-MM-DD`.
        ...(field.inputType === undefined ? {} : { inputType: field.inputType }),
      };
    case "toggle":
      return { kind: "toggle", label };
    case "select":
      return { kind: "select", label, options: field.options };
    case "color":
      return { kind: "color", label, options: field.options };
    case "spacing":
      return { kind: "spacing", label, options: field.options };
    case "slider":
      return { kind: "slider", label, steps: field.steps };
    // Padding or margin per side (1.32): a spacing token for each side.
    case "box":
      return {
        kind: "box",
        label,
        options: optionsOf("field.spacing.", SPACING_TOKENS),
        sides: optionsOf("field.side.", field.sides ?? BOX_SIDES),
      };
    // A Media image, with alt text for this placement (1.16): see ImageField.
    case "media":
      return { kind: "image", label };
    // Where a link goes (1.19): see LinkField.
    case "link":
      return { kind: "link", label };
    // One of Lucide's icons (F-ED-22): see IconField.
    case "icon":
      return { kind: "icon", label };
    case "code":
      return { kind: "code", label, language: "html" };
    // Some of the site's pages (HF-8): see PagesField.
    case "pages":
      return { kind: "pages", label, from: field.from };
    // Text with formatting: see RichTextField. `fieldsFor` says which are drawn.
    case "richtext":
      return { kind: "richtext", label, maxLength: MAX_TEXT_LENGTH };
    case "list":
    case "slot":
      return undefined;
  }
}

/**
 * The spec of a field an item of a list can have: a plain value, and in a `list` field a picture, a
 * link or rich text (#2942).
 */
function itemSpecOf(field: FieldDef): FieldSpec<ItemFieldKind> | undefined {
  const spec = specOf(field);
  switch (spec?.kind) {
    case "text":
    case "select":
    case "toggle":
    case "slider":
    case "color":
    case "spacing":
    case "image":
    case "link":
    case "richtext":
      return spec;
    default:
      return undefined;
  }
}

/**
 * `parent`, the element holding the one selected, as its fields' rules see it (6.16c): its values
 * over its kind's look and its defaults.
 */
function parentOf(
  parent: NodeDoc | undefined,
  library: ComponentLibrary,
  theme: SiteDoc["theme"],
): FieldParent | undefined {
  if (parent === undefined) return undefined;
  const values = {
    ...library.components[parent.type]?.defaults,
    ...withLook(parent.props, parent.type, theme.looks),
  };
  return { type: parent.type, values };
}

/** The Edit panel field for a list: its items, and the fields of an item's row. */
function listField(
  name: string,
  field: FieldDef,
  list: EditableList,
  stored: unknown,
  hidden: ReadonlySet<string> = new Set(),
): EditPanelField {
  const items = listItems(stored, list);
  return {
    name,
    kind: "list",
    label: field.label,
    ...(field.help === undefined ? {} : { help: field.help }),
    group: field.group ?? "content",
    value: items,
    ...(isFull(list, items.length)
      ? { addOff: reason("editPanel.list.full", { max: LIST_ITEMS_MAX }) }
      : {}),
    itemLabel: list.itemLabel,
    itemFields: Object.entries(list.fields).flatMap(([itemName, def]) => {
      if (hidden.has(itemName)) return [];
      const spec = itemSpecOf(def);
      return spec === undefined ? [] : [{ ...spec, name: itemName }];
    }),
  };
}

/** The most characters of a page's or a Blog's name that a field's message shows. */
const NAME_SHOWN = 60;

/**
 * Why `element`, shown on page `pageId`, can't have `anchor` (Advanced tab, F-ED-11), if it can't:
 * something else has it, here or, for an element other pages show too, on one of those, which it
 * names.
 */
export function anchorProblem(
  site: SiteDoc,
  element: KeptElement,
  pageId: PageId,
  anchor: string,
): string | undefined {
  const clash = anchorTaken(site, element, anchor, pageId);
  if (clash === undefined) return undefined;
  if (clash.pageId === undefined || clash.pageId === pageId) {
    return t("editPanel.advanced.anchorIdTaken");
  }
  const design = designAt(site, clash.on);
  return design === undefined
    ? t("editPanel.advanced.anchorIdTakenOnPage", {
        page: shortened(quotablePageName(site, clash.pageId), NAME_SHOWN),
      })
    : t("editPanel.advanced.anchorIdTakenInDesign", { name: shortened(design.name, NAME_SHOWN) });
}

/**
 * What the panel draws of the site: the selected element; with none, whether it is one of a
 * component the site's list lacks (#2158).
 */
export type PanelSlice = {
  readonly target: FieldTarget | undefined;
  readonly cantShow: boolean;
};

/** The slice of `site` the panel draws for element `nodeId` of page `pageId`. */
export function panelSlice(
  site: SiteDoc,
  library: ComponentLibrary,
  at: { readonly pageId: PageId; readonly nodeId: string | null },
): PanelSlice {
  const target = fieldTarget(site, library, at.pageId, at.nodeId);
  return {
    target,
    // Looked for again only when there's nothing to edit, which is rare.
    cantShow: target === undefined && selectedCantShow(site, library, at.pageId, at.nodeId),
  };
}

/**
 * Whether `a` and `b`, two states of the element of component `component`, look the same in the
 * panel: the same values, besides the elements in its slots, which the panel doesn't show (unless
 * it edits them as a list). Typing in a Section's Heading leaves the Section's panel as it is.
 */
function samePanelValues(
  a: NodeDoc,
  b: NodeDoc,
  component: FieldTarget["component"],
  library: ComponentLibrary,
): boolean {
  if (a === b) return true;
  const names = new Set([...Object.keys(a.props), ...Object.keys(b.props)]);
  for (const name of names) {
    const field = component.fields[name];
    const shown = field?.kind !== "slot" || editableList(field, library) !== undefined;
    if (shown && !sameJson(a.props[name], b.props[name])) return false;
  }
  return true;
}

/**
 * Whether two states of the element holding the selected one hold the same values for its fields'
 * rules (6.16c): its type, and its values besides its slots. Typing in another row of a Table leaves
 * a row's panel as it is; changing the Table's Columns doesn't.
 */
function sameParent(
  a: NodeDoc | undefined,
  b: NodeDoc | undefined,
  library: ComponentLibrary,
): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined || a.type !== b.type) return false;
  const fields = library.components[a.type]?.fields ?? {};
  const names = new Set([...Object.keys(a.props), ...Object.keys(b.props)]);
  for (const name of names) {
    if (fields[name]?.kind !== "slot" && !sameJson(a.props[name], b.props[name])) return false;
  }
  return true;
}

/**
 * Whether the panel would draw the same: the same element, with the same values, in the same place
 * (R9), held by an element with the same values. Anything else in the document, such as typing in
 * another element, leaves it as it is.
 */
export function sameSlice(a: PanelSlice, b: PanelSlice, library: ComponentLibrary): boolean {
  const x = a.target;
  const y = b.target;
  if (x === undefined || y === undefined) {
    return x === y && a.cantShow === b.cantShow;
  }
  return (
    x.id === y.id &&
    x.component === y.component &&
    x.kept.on === y.kept.on &&
    x.copyLabel === y.copyLabel &&
    samePanelValues(x.node, y.node, x.component, library) &&
    sameParent(x.parent, y.parent, library)
  );
}

/** How *Style this ‹component›…* arranges the fields (3.13b): its groups, and each field's group. */
export type DialogGroups = {
  readonly order: readonly OptionGroup[];
  readonly of: (name: string, field: FieldDef) => OptionGroup | undefined;
};

/** What {@link fieldsFor} draws the fields with, besides the element. */
export type FieldsOptions = {
  readonly library: ComponentLibrary;
  /** The theme the element's looks and its section's overlay warning come from (2.26, 3.12). */
  readonly theme: SiteDoc["theme"];
  /** The device the canvas shows, whose value a field set per device shows (F-ED-4). */
  readonly breakpoint: Breakpoint;
  /**
   * What a field shown only on some sites asks of the site (5.10b, HF-1): as a menu without
   * sections, and no logo, when left out.
   */
  readonly site?: FieldSite | undefined;
  /** Advanced mode's fields: classes, attributes and the anchor. */
  readonly advanced: boolean;
  /** Why the element can't have an anchor as its own, if it can't ({@link anchorProblem}). */
  readonly anchorProblem: (anchor: string) => string | undefined;
  /** Only the Appearance group's fields, as *Style this Feature…*'s one list (3.13a). */
  readonly appearanceOnly: boolean;
  /** With {@link appearanceOnly}, *Style this ‹component›…*'s groups (3.13b). */
  readonly dialogGroups?: DialogGroups | undefined;
  /** The Style tab's *Style this Feature…*, which a gradient's words open (CT-4). */
  readonly openStyle?: (() => void) | undefined;
  /** Shows where an Appearance field's value comes from (CT-3). */
  readonly revealSource?: ((target: string) => void) | undefined;
  /** How a code field follows the site, and opens larger (#1223). */
  readonly code?:
    | ((name: string) => Pick<FieldSpec<"code">, "anchors" | "follow" | "openLarger">)
    | undefined;
};

/**
 * A field's help line. In Advanced mode a `box` field's says the px its sides take too (#1945):
 * once for every side, whose controls all read it, so its px fields show only a problem; the range
 * alone for one with no help line of its own.
 */
function helpOf(field: FieldDef, advanced: boolean): string | undefined {
  if (field.kind !== "box" || !advanced) return field.help;
  const max = String(BOX_PX_MAX);
  return field.help === undefined
    ? t("editPanel.box.pxHelpAlone", { max })
    : t("editPanel.box.pxHelp", { help: field.help, max });
}

/**
 * The Edit panel's fields for `target`, the selected element (1.14): each field the panel edits,
 * with its value for the device shown, whether it's changed or overridden there, its value per
 * device (SP-5), and where an Appearance value comes from (CT-3). A layout that doesn't use a field
 * hides it (#311).
 */
export function fieldsFor(target: FieldTarget, options: FieldsOptions): EditPanelField[] {
  const { node, component, storedOr } = target;
  const { library, theme, breakpoint, dialogGroups, revealSource, site } = options;
  // What a field's `unavailable` is asked about: the element's values, over its kind's look from
  // the theme (3.12) and its defaults.
  const values = { ...component.defaults, ...withLook(node.props, node.type, theme.looks) };
  // A layout that doesn't use a field hides it; its value stays for the layouts that do (#311).
  // So do the element holding it, as its parent's values ask (a Table row's cells, 6.16c).
  const hidden = fieldsHiddenBy(component, values, {
    menuLinksToSections: site?.menuLinksToSections ?? false,
    hasLogo: site?.hasLogo,
    parent: parentOf(target.parent, library, theme),
    // A Blog's design: a picture's link would be every post's there (#1541).
    inDesign: target.design !== undefined,
  });
  // What the Appearance group's words say its values come from (3.12, CT-3).
  const look: Readonly<Record<string, unknown>> = theme.looks?.[node.type] ?? {};
  const textStyles = textStylesOf(node, library, theme.looks);
  const provenance = (name: string, label: string, own: unknown, responsive: boolean) => {
    const found = provenanceOf({
      name,
      label,
      own,
      look: look[name],
      initial: component.defaults[name],
      responsive,
      breakpoint,
      type: node.type,
      item: component.label,
      corners: component.themeCorners,
      classes: node.props.advanced?.className ?? "",
      textStyle: textStyles.length === 1 ? textStyles[0] : undefined,
      theme,
    });
    if (found === undefined) return {};
    const { text, reveal } = found;
    return {
      source: {
        text,
        ...(reveal === undefined || revealSource === undefined
          ? {}
          : { onReveal: () => revealSource(reveal) }),
      },
    };
  };
  const fields = Object.entries(component.fields).flatMap(([name, field]): EditPanelField[] => {
    // Style this ‹component›…'s deeper groups (3.13b) are the dialog's own: the Style tab keeps
    // the Appearance basics.
    if (hidden.has(name) || (field.inDialog === true && dialogGroups === undefined)) return [];
    // Rich text is edited where it is, on the canvas (1.23). Here too where the canvas can't be
    // clicked into: a site's own component is finished HTML there (#2853), and an item that opens
    // hides its text while it's closed (#3043).
    if (
      field.kind === "richtext" &&
      component.stored === undefined &&
      component.foldedField !== name
    ) {
      return [];
    }
    const list = editableList(field, library);
    if (list !== undefined) {
      // A list of elements leaves out the fields this element hides in them: a Table's rows,
      // the cells past its Columns (6.16c).
      const itemType = list.holds === "elements" ? library.components[list.type] : undefined;
      const itemHidden =
        itemType === undefined
          ? new Set<string>()
          : fieldsHiddenBy(itemType, itemType.defaults, {
              menuLinksToSections: site?.menuLinksToSections ?? false,
              parent: { type: node.type, values },
              inDesign: target.design !== undefined,
            });
      return [listField(name, field, list, node.props[name], itemHidden)];
    }
    const specified = specOf(field);
    if (specified === undefined) {
      return [];
    }
    // Only the options it offers with these values (HH-1: a joined Header's scroll styles); a value
    // not offered shows as the first one that is, as the element draws it.
    const offered = field.kind === "select" ? field.offered?.(values) : undefined;
    const spec =
      offered === undefined || specified.kind !== "select"
        ? specified
        : {
            ...specified,
            options: specified.options.filter((option) => offered.includes(option.value)),
          };
    // What it draws with (its own value, else its kind's look, else the default), and what it
    // sets itself: only that is set for a device or reset per device (3.12).
    const own = node.props[name];
    const stored = storedOr(name, own);
    const responsive = field.responsive === true;
    const unavailable = field.unavailable?.(values);
    const help = helpOf(field, options.advanced);
    const warning = overlayWarning(field, values, theme, component, options.advanced);
    // A text field that can show a Site Settings value gets a choice of what it shows (1.17); in a
    // Blog's design, a text or picture that can show the post's (6.10a).
    return withBindingChoice(
      name,
      field,
      node.props.bindings,
      [
        {
          ...spec,
          ...(spec.kind === "code" ? options.code?.(name) : {}),
          name,
          group: fieldGroupOf(field),
          // A gradient's end without a colour shows the one it draws with (CT-10).
          value: asOffered(
            field,
            shownValueOf(field, responsive ? valueAt(stored, breakpoint) : stored),
            values,
          ),
          ...(field.optionGroup === undefined ? {} : { optionGroup: field.optionGroup }),
          ...(field.alsoCalled === undefined ? {} : { alsoCalled: field.alsoCalled }),
          ...(help === undefined ? {} : { help }),
          ...(warning === undefined ? {} : { warning }),
          // Where its value comes from (CT-3), on the Appearance basics and the dialog's deeper
          // groups; and, on the Colour of a background drawn as a gradient, that (CT-4).
          ...(field.optionGroup?.id === APPEARANCE_FIELDS.lookShadow.optionGroup.id ||
          field.inDialog === true
            ? provenance(name, field.label, own, responsive)
            : {}),
          ...(name === "lookBackground"
            ? gradientSource(
                values,
                breakpoint,
                dialogGroups === undefined
                  ? {
                      item: component.label,
                      ...(options.openStyle === undefined ? {} : { open: options.openStyle }),
                    }
                  : { inDialog: true },
              )
            : {}),
          // Its Reset leaves it to its kind's look, where the theme has one for it (3.12): on
          // Desktop, while no other device keeps a value of its own (#567).
          ...(look[name] !== undefined &&
          breakpoint === "desktop" &&
          !isOverridden(own, "tablet") &&
          !isOverridden(own, "mobile")
            ? { resetLabel: t("editPanel.resetToLook") }
            : {}),
          ...fieldOff(unavailable),
          ...(responsive && breakpoint !== "desktop" ? { responsive: true } : {}),
          ...(differsFromDefault(stored, storedOr(name, undefined), responsive, breakpoint)
            ? { changed: true }
            : {}),
          ...(responsive && isOverridden(own, breakpoint) ? { overridden: true } : {}),
          // Its value on each device, in rows of their own (SP-5).
          ...(responsive
            ? {
                devices: DEVICES.map((each) => ({
                  id: each,
                  label: t(`device.${each}`),
                  value: valueAt(stored, each),
                  own: each === "desktop" || isOverridden(own, each),
                  inEffect: each === sourceOf(own, breakpoint),
                })),
              }
            : {}),
        },
      ],
      target.itemFields,
    );
  });

  if (options.advanced && !options.appearanceOnly) {
    fields.push(...advancedFields(node.props.advanced, options.anchorProblem));
  }
  if (!options.appearanceOnly) return fields;
  // The dialog's one list: the Appearance group, in the list a panel without tabs shows (3.13a).
  return dialogGroups === undefined
    ? fields.flatMap((field) =>
        field.optionGroup?.id === APPEARANCE_FIELDS.lookShadow.optionGroup.id
          ? [{ ...field, group: "content" as const }]
          : [],
      )
    : arranged(fields, dialogGroups, component.fields);
}
