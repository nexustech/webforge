import { optionsOf, t } from "@webforge/i18n/components";
import { colorClass } from "../color-class.js";
import type { ComponentDef } from "../component-def.js";
import { defineComponent, LOOK_TARGET } from "../define.js";
import { MARGIN_FIELD, marginClasses } from "../frame.js";
import { LucideIcon } from "../icons.js";
import {
  ENTRANCE_FIELDS,
  entranceAttributes,
  entranceBehaviours,
  entranceClasses,
  hoverClasses,
  PICTURE_HOVER_FIELDS,
} from "../motion.js";
import { useMarkColour } from "../on-ground.js";
import { responsiveClasses } from "../responsive-value-classes.js";
import { ALIGNMENT_FIELD, BUTTON_ALIGN_CLASS } from "./button.js";

const ICON_SIZES = ["small", "medium", "large", "xlarge"] as const;
const ICON_SIZE_CLASS = {
  small: "size-6",
  medium: "size-8",
  large: "size-12",
  xlarge: "size-16",
} as const;
export const ICON_COLOURS = ["default", "primary", "secondary", "accent"] as const;
/** *Same as theme* (#3009), what a new Icon starts with: Brand, and the text's colour off a surface. */
const FOLLOWS = "theme" as const;
const isFollowing = ({ color }: { readonly color: string }) => color === FOLLOWS;

/**
 * One of Lucide's icons on its own (F-ED-22), drawn as inline SVG. Decorative unless it has a
 * label, which names it for screen readers ("Phone").
 */
const icon = defineComponent({
  label: t("element.icon"),
  icon: "star",
  category: t("category.basic"),
  fields: {
    icon: { kind: "icon", label: t("field.icon") },
    label: { kind: "text", label: t("field.iconLabel"), help: t("field.iconLabel.help") },
    size: {
      kind: "slider",
      label: t("field.size"),
      responsive: true,
      steps: optionsOf("field.iconSize.", ICON_SIZES),
    },
    color: {
      kind: "color",
      label: t("field.color"),
      options: optionsOf("field.color.", [FOLLOWS, ...ICON_COLOURS] as const),
    },
    alignment: ALIGNMENT_FIELD,
    ...PICTURE_HOVER_FIELDS,
    margin: MARGIN_FIELD,
    ...ENTRANCE_FIELDS,
  },
  defaults: {
    icon: "star",
    label: "",
    size: "medium",
    color: FOLLOWS,
    alignment: "left",
    hover: "none",
  },
  // Its colour colours the drawing: held to graphics' 3:1, not text's (#670).
  graphic: true,
  behaviours: entranceBehaviours,
  lookTarget: true,
  coloursItself: isFollowing,
  render: ({ values }) => {
    const size = responsiveClasses(values.size, (value) => ICON_SIZE_CLASS[value]);
    const mark = useMarkColour(false, values);
    const colour = isFollowing(values) ? mark("text-primary") : colorClass("text", values.color);
    return (
      <div
        className={`site-icon flex ${BUTTON_ALIGN_CLASS[values.alignment]}${marginClasses(values.margin)}${entranceClasses(values)}`}
        {...entranceAttributes(values)}
      >
        {values.icon === undefined ? null : (
          <LucideIcon
            // Its Appearance styles the drawing, not the row that aligns it (2.22b).
            {...{ [LOOK_TARGET]: "" }}
            name={values.icon}
            className={`${colour === "" ? size : `${size} ${colour}`}${hoverClasses(values, "picture")}`}
            label={values.label}
          />
        )}
      </div>
    );
  },
});

/** An Icon (2.9, F-ED-22). */
export const iconComponents: Readonly<Record<string, ComponentDef>> = {
  Icon: icon,
};
