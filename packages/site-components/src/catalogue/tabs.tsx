import { t } from "@webforge/i18n/components";
import { useByText } from "../box-text.js";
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
import { TITLE_CLASSES } from "../typography.js";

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
    return (
      <div
        className={`site-tabs${marginClasses(values.margin)}${entranceClasses(values)}`}
        data-wf-tabs=""
        {...entranceAttributes(values)}
      >
        {/* Filled and shown by the script. */}
        <div className="tabs tabs-border mb-6" role="tablist" data-wf-tabs-list="" hidden />
        <template data-wf-tab-button="">
          <TabButton />
        </template>
        <Panels className="space-y-8" />
      </div>
    );
  },
});

/**
 * The tab the script copies for each panel. Its text is at full strength: daisyUI fades a tab not
 * chosen below WCAG AA's contrast. The chosen one is underlined (tabs-border) and says so
 * (aria-selected). In the page's text colour, or in that of the text around it where it has another
 * or a Text colour was chosen (#2974).
 */
function TabButton() {
  const text = useByText(({ colour, chosen }) =>
    colour === "page" && !chosen ? "text-base-content" : "text-inherit",
  );
  return <button type="button" role="tab" className={`tab tab-active ${text}`} />;
}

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
    return (
      <section className="site-tab space-y-4" id={`tab-${id}`} data-wf-tab="">
        <h3 className={TITLE_CLASSES.small} data-wf-tab-label="">
          {values.label}
        </h3>
        <Content className="space-y-4" />
      </section>
    );
  },
});

/** The tabs family (2.11): panels under labels, one shown at a time. */
export const tabsComponents: Readonly<Record<string, ComponentDef>> = {
  Tabs: tabs,
  Tab: tab,
};
