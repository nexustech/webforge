import { optionsOf, t } from "@webforge/i18n/components";
import type { Responsive } from "@webforge/model";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import { MARGIN_FIELD, marginClasses } from "../frame.js";
import {
  ENTRANCE_FIELDS,
  entranceAttributes,
  entranceBehaviours,
  entranceClasses,
} from "../motion.js";
import { PREVIEW_ATTRIBUTE } from "../previews.js";
import { responsiveClasses } from "../responsive-value-classes.js";
import { starterItems } from "../section-items.js";
import {
  COLUMN_LAYOUTS,
  COLUMN_LINE_UP_CLASS,
  COLUMN_LINE_UPS,
  type ColumnLayout,
  ColumnsLayoutContext,
  columnGridClasses,
  MAX_COLUMNS,
} from "./column-layouts.js";

const COLUMN_GAPS = ["small", "medium", "large"] as const;
const COLUMN_GAP_CLASS = { small: "gap-4", medium: "gap-8", large: "gap-12" } as const;

/**
 * Columns side by side (T3): one to four Column elements, each holding elements, laid out per
 * device: equal widths, one wide column, or stacked one under another, as they are on Mobile at
 * first. 2.17's toolbar adds, removes and lays them out.
 */
const columns = defineComponent({
  label: t("element.columns"),
  icon: "columns-2",
  category: t("category.layout"),
  fields: {
    columns: { kind: "slot", label: t("field.columns"), allow: ["Column"], max: MAX_COLUMNS },
    layout: {
      kind: "select",
      label: t("field.columnLayout"),
      responsive: true,
      options: optionsOf("field.columnLayout.", COLUMN_LAYOUTS),
    },
    gap: {
      kind: "slider",
      label: t("field.columnGap"),
      responsive: true,
      steps: optionsOf("field.columnGap.", COLUMN_GAPS),
    },
    // Where the columns sit when one is taller than another (CP-14, #1544).
    lineUp: {
      kind: "select",
      label: t("field.columnLineUp"),
      help: t("field.columnLineUp.help"),
      options: optionsOf("field.columnLineUp.", COLUMN_LINE_UPS),
    },
    // The columns drawn last first, on the devices chosen: two or three of them (CP-14, #1544).
    lastFirst: {
      kind: "toggle",
      label: t("field.columnLastFirst"),
      help: t("field.columnLastFirst.help"),
      responsive: true,
      shownWhen: (values) =>
        Array.isArray(values.columns) &&
        (values.columns.length === 2 || values.columns.length === 3),
    },
    margin: MARGIN_FIELD,
    ...ENTRANCE_FIELDS,
  },
  behaviours: entranceBehaviours,
  defaults: {
    columns: starterItems(
      "Column",
      "column",
      [0, 1].map((index) => ({
        // Its Text's id is the column's with `-text`.
        content: [
          {
            type: "Text",
            props: { id: `column-${index}-text`, text: `<p>${t("starter.columnText")}</p>` },
          },
        ],
      })),
    ),
    layout: { $responsive: { desktop: "equal", mobile: "stacked" } },
    gap: "medium",
  },
  render: ({ values, slots }) => {
    const Columns = slots.columns;
    const layout: Responsive<ColumnLayout> = values.layout;
    // A Columns saved before #1544 has neither field: drawn as before.
    const placing = columnGridClasses(layout, values.lastFirst);
    const lineUp = COLUMN_LINE_UP_CLASS[values.lineUp] ?? "";
    const gap = responsiveClasses(values.gap, (value) => COLUMN_GAP_CLASS[value]);
    return (
      <div
        className={`site-columns${marginClasses(values.margin)}${entranceClasses(values)}`}
        {...entranceAttributes(values)}
      >
        <ColumnsLayoutContext value={layout}>
          {/* The grid is the slot's own element, so the canvas lays them out as the export does. */}
          <Columns className={`grid ${placing} ${gap}${lineUp === "" ? "" : ` ${lineUp}`}`} />
        </ColumnsLayoutContext>
      </div>
    );
  },
});

/** One column of a Columns element: elements one under another. */
const column = defineComponent({
  label: t("element.column"),
  icon: "rectangle-vertical",
  place: "child",
  fields: {
    content: { kind: "slot", label: t("field.content"), accepts: "element" },
  },
  defaults: { content: [] },
  // Marked for the canvas's *Show column outlines* preview (2.17), which outlines its edges.
  render: ({ slots, context }) => {
    const Content = slots.content;
    return (
      <div
        className="site-column min-w-0"
        {...(context.previews?.columnOutlines === true
          ? { [PREVIEW_ATTRIBUTE]: "column-outline" }
          : {})}
      >
        <Content className="flex flex-col gap-4" />
      </div>
    );
  },
});

/** Columns and its Column elements (2.9, T3). */
export const columnsComponents: Readonly<Record<string, ComponentDef>> = {
  Columns: columns,
  Column: column,
};
