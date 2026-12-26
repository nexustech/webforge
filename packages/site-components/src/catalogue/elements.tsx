import { optionsOf, t } from "@webforge/i18n/components";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import { MARGIN_FIELD, marginClasses } from "../frame.js";
import { responsiveClasses } from "../responsive-value-classes.js";

const SPACER_HEIGHTS = ["small", "medium", "large", "xlarge"] as const;
const SPACER_HEIGHT_CLASS = { small: "h-4", medium: "h-8", large: "h-16", xlarge: "h-24" } as const;

/** Empty space between elements, taller or shorter per device. */
const spacer = defineComponent({
  label: t("element.spacer"),
  icon: "move-vertical",
  category: t("category.basic"),
  fields: {
    height: {
      kind: "slider",
      label: t("field.spacerHeight"),
      responsive: true,
      steps: optionsOf("field.spacerHeight.", SPACER_HEIGHTS),
    },
  },
  defaults: { height: "medium" },
  render: ({ values }) => (
    <div
      className={`site-spacer ${responsiveClasses(values.height, (value) => SPACER_HEIGHT_CLASS[value])}`}
      aria-hidden="true"
    />
  ),
});

/** A line between elements, with an optional word on it ("or"). */
const divider = defineComponent({
  label: t("element.divider"),
  icon: "square-split-vertical",
  category: t("category.basic"),
  fields: {
    text: { kind: "text", label: t("field.dividerText") },
    margin: MARGIN_FIELD,
  },
  defaults: { text: "" },
  render: ({ values }) => {
    const text = values.text.trim();
    const margin = marginClasses(values.margin);
    // A plain line is a thematic break; one with a word is daisyUI's divider, its word read out.
    return text === "" ? (
      <hr className={`site-divider my-4 border-base-content/10${margin}`} />
    ) : (
      <div className={`site-divider divider${margin}`}>{text}</div>
    );
  },
});

/** Space and a line between elements (2.9): Spacer and Divider. */
export const elementsComponents: Readonly<Record<string, ComponentDef>> = {
  Spacer: spacer,
  Divider: divider,
};
