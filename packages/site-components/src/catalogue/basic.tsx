import { optionsOf, t } from "@webforge/i18n/components";
import { itemBindingOf, PADDED_COLUMN_CLASS } from "@webforge/model";
import { use } from "react";
import { boundText } from "../bindings.js";
import { colorClass } from "../color-class.js";
import { FooterColumnContext } from "../column-form.js";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import {
  contentWidthClass,
  defineSection,
  MARGIN_FIELD,
  marginClasses,
  sectionPadding,
} from "../frame.js";
import {
  ENTRANCE_FIELDS,
  entranceAttributes,
  entranceBehaviours,
  entranceClasses,
} from "../motion.js";
import { responsiveClasses } from "../responsive-value-classes.js";
import { BODY_TEXT_CLASSES, TITLE_CLASSES } from "../typography.js";

const SIZES = ["large", "medium", "small"] as const;
const HEADING_TAG = { large: "h1", medium: "h2", small: "h3" } as const;
/** A Heading's size, in the catalogue's title sizes (see `typography.tsx`). */
const HEADING_CLASS = {
  large: TITLE_CLASSES.page,
  medium: TITLE_CLASSES.section,
  small: TITLE_CLASSES.small,
} as const;

/** Space between a section's elements, smallest first (the slider's steps). */
export const GAPS = ["none", "small", "medium", "large"] as const;
const GAP_CLASS = {
  none: "space-y-0",
  small: "space-y-3",
  medium: "space-y-6",
  large: "space-y-10",
};

/** Text colours from the site's theme; `default` adds no class. */
/** The theme colours a Heading offers first; its field takes any colour ref (1.37, ADR 0009). */
const COLOURS = ["default", "primary", "secondary", "accent"] as const;

/** A page band holding elements. Keeps the `site-section` hook for tests and developers. */
const section = defineSection({
  label: t("section.section"),
  icon: "rectangle-horizontal",
  name: "section",
  category: t("category.basic"),
  // No title of its own: no Text controls in its Appearance group (2.22b).
  titled: false,
  fields: {
    gap: {
      kind: "slider",
      label: t("field.gap"),
      responsive: true,
      steps: optionsOf("field.gap.", GAPS),
    },
    // Every element, those of families added later too (createLibrary lists them).
    content: { kind: "slot", label: t("field.content"), accepts: "element" },
  },
  // Wide, as Features and the other grids, so a new Section lines up with them (3.21, PF-4).
  // Sections saved before then are Medium (format 10).
  defaults: { gap: "medium", contentWidth: "wide", content: [] },
  // Its previews show a heading and a line of text in it, to see its background, border and
  // corners against (#1450).
  sample: {
    content: [
      { type: "Heading", props: { id: "sample-heading", text: t("starter.sectionHeading") } },
      { type: "Text", props: { id: "sample-text", text: `<p>${t("starter.sectionText")}</p>` } },
    ],
  },
  // A band across the page, its background too, with its column inside it (#643). At Medium on
  // the page's colours the column holds the padding, so it is 896 px padding included, as every
  // Section's was before 3.21: one made then doesn't move.
  paddedColumn,
  // A Section is a blank band: no background of its own, so it shows the page's.
  frame: () => "",
  render: ({ values, slots }) => {
    const Content = slots.content;
    const gap = responsiveClasses(values.gap, (value) => GAP_CLASS[value]);
    const column = paddedColumn(values)
      ? `${PADDED_COLUMN_CLASS} mx-auto max-w-4xl ${sectionPadding(values.padding)}`
      : `mx-auto ${contentWidthClass(values.contentWidth)}`;
    return <Content className={`${column} ${gap}`} />;
  },
});

/** Whether a Section's column holds its padding, as before 3.21: Medium, on the page's colours. */
function paddedColumn(values: { readonly contentWidth: string; readonly colors: string }) {
  return values.contentWidth === "medium" && values.colors !== "inverse";
}

/** A heading; its size also sets the heading level. */
const heading = defineComponent({
  label: t("element.heading"),
  icon: "letter-h",
  // A large Heading is the page's `<h1>` (`HEADING_TAG`), except in the Footer.
  mainHeading: { field: "text", when: { size: "large" } },
  category: t("category.text"),
  fields: {
    text: {
      kind: "text",
      label: t("field.text"),
      inline: true,
      bindable: [
        "general.name",
        "contact.businessName",
        "contact.phone",
        "contact.email",
        "contact.address",
        "contact.openingHoursNote",
      ],
    },
    size: {
      kind: "select",
      label: t("field.size"),
      options: optionsOf("field.size.", SIZES),
    },
    color: {
      kind: "color",
      label: t("field.color"),
      options: optionsOf("field.color.", COLOURS),
    },
    margin: MARGIN_FIELD,
    ...ENTRANCE_FIELDS,
  },
  defaults: { text: t("element.heading"), size: "medium", color: "default" },
  behaviours: entranceBehaviours,
  // Its level, which its size sets.
  textStyle: (values) => HEADING_TAG[values.size],
  render: ({ values, context }) => {
    const size = values.size;
    // In a Footer column its size no longer sets its level: every Heading there is an <h2>, in its
    // size's look (#1922). The Footer is a region of its own, so its headings start one level
    // under the page's <h1>, as a section's title does, and a large one is no main heading
    // (`noMainHeading`). A small one as an <h3> skipped a level after a page with only an <h1>.
    // A medium one is an <h2> anywhere, so only a large or small one asks where it is.
    const Tag = size !== "medium" && use(FooterColumnContext) ? "h2" : HEADING_TAG[size];
    const colour = colorClass("text", values.color);
    const content = boundText(values, "text", context);
    // Bound to an empty Site Settings value in the export: no empty heading.
    if (content === null) return null;
    return (
      <Tag
        className={`site-heading ${HEADING_CLASS[size]}${colour === "" ? "" : ` ${colour}`}${marginClasses(values.margin)}${entranceClasses(values)}`}
        {...entranceAttributes(values)}
      >
        {content}
      </Tag>
    );
  },
});

/** Formatted text (paragraphs, bold, links, lists). */
const text = defineComponent({
  label: t("element.text"),
  icon: "text-align-start",
  category: t("category.text"),
  fields: {
    // A Blog's design can show each post's summary or date here (6.10a).
    text: { kind: "richtext", label: t("field.text"), inline: true, itemBindable: true },
    margin: MARGIN_FIELD,
    ...ENTRANCE_FIELDS,
  },
  defaults: { text: `<p>${t("element.text")}</p>` },
  behaviours: entranceBehaviours,
  textStyle: () => "body",
  render: ({ values, context }) => {
    // Showing a post's field (6.10a): a paragraph of it, or nothing in the export while it's empty.
    const bound =
      itemBindingOf(values.bindings, "text") !== undefined && context.item !== undefined;
    const content = bound ? boundText(values, "text", context) : values.text;
    if (bound && content === null) return null;
    return (
      <div
        className={`site-text ${BODY_TEXT_CLASSES}${marginClasses(values.margin)}${entranceClasses(values)}`}
        {...entranceAttributes(values)}
      >
        {bound ? <p>{content}</p> : content}
      </div>
    );
  },
});

/** The basic components: a Section, and the Heading and Text that go in it. */
export const basicComponents: Readonly<Record<string, ComponentDef>> = {
  Section: section,
  Heading: heading,
  Text: text,
};
