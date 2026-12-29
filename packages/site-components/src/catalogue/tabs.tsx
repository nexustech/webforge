import { t } from "@webforge/i18n/components";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import { MARGIN_FIELD, marginClasses } from "../frame.js";
import {
  ENTRANCE_FIELDS,
  entranceAttributes,
  entranceBehaviours,
  entranceClasses,
} from "../motion.js";
import { starterItems } from "../section-items.js";
import { tabPanel, tabsFrame } from "../tabs-frame.js";

/**
 * Tabs (2.11, WCAG 2.1 AA): panels of elements under their labels. Without JavaScript, and on the
 * canvas, every panel shows in turn under its label as a heading, so nothing is ever hidden. The
 * `tabs` behaviour turns them into tabs (WAI-ARIA's tabs pattern): a list of tabs from the panels'
 * labels, one panel shown at a time, the arrow keys, Home and End moving between them. Its tab
 * buttons are copies of the template here, so their classes are in the site's CSS.
 */
const tabs = defineComponent({
  label: t("element.tabs"),
  icon: "app-window",
  category: t("category.layout"),
  fields: {
    tabs: { kind: "slot", label: t("field.tabs"), allow: ["Tab"] },
    margin: MARGIN_FIELD,
    ...ENTRANCE_FIELDS,
  },
  defaults: {
    tabs: starterItems(
      "Tab",
      "tab",
      [1, 2].map((number) => ({
        label: t("starter.tabLabel", { number }),
        // Its Text's id is the tab's with `-text`.
        content: [
          {
            type: "Text",
            props: { id: `tab-${number}-text`, text: `<p>${t("starter.tabText")}</p>` },
          },
        ],
      })),
      1,
    ),
  },
  behaviours: (values) => ["tabs", ...entranceBehaviours(values)],
  render: ({ values, slots }) => {
    const Panels = slots.tabs;
    return tabsFrame({
      className: `${marginClasses(values.margin)}${entranceClasses(values)}`.trim(),
      attributes: entranceAttributes(values),
      children: <Panels className="space-y-8" />,
    });
  },
});

/** One panel of Tabs: its label, and elements one under another. */
const tab = defineComponent({
  label: t("element.tab"),
  icon: "bookmark",
  place: "child",
  fields: {
    label: { kind: "text", label: t("field.tabLabel"), inline: true },
    content: { kind: "slot", label: t("field.content"), accepts: "element" },
  },
  defaults: { label: t("starter.tabLabel", { number: 1 }), content: [] },
  render: ({ id, values, slots }) => {
    const Content = slots.content;
    return tabPanel({
      id: `tab-${id}`,
      label: values.label,
      children: <Content className="space-y-4" />,
    });
  },
});

/** The tabs family (2.11): panels under labels, one shown at a time. */
export const tabsComponents: Readonly<Record<string, ComponentDef>> = {
  Tabs: tabs,
  Tab: tab,
};
