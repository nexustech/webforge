import { optionsOf, t } from "@webforge/i18n/components";
import { hasLink } from "@webforge/model";
import { hasColourOn, whereOwnColour } from "../appearance.js";
import { hoverColourOn } from "../background-values.js";
import { linkAttributes } from "../bindings.js";
import type { ComponentDef } from "../component-def.js";
import { defineComponent, LOOK_TARGET } from "../define.js";
import { MARGIN_FIELD, marginClasses } from "../frame.js";
import { LucideIcon } from "../icons.js";
import {
  ENTRANCE_FIELDS,
  entranceAttributes,
  entranceBehaviours,
  entranceClasses,
  HOVER_FIELDS,
  hoverClasses,
  hoverClassesOn,
  hoverOn,
} from "../motion.js";
import { useOnGround } from "../on-ground.js";
import type { FieldDef } from "../schema.js";
import { BUTTON_CLASSES } from "../typography.js";

/** Where an element can sit across its section. */
const ELEMENT_ALIGNMENTS = ["left", "centre", "right"] as const;
/** Where an element sits across its section: Left, Centre or Right. */
export const ALIGNMENT_FIELD = {
  kind: "select",
  label: t("field.alignment"),
  options: optionsOf("field.alignment.", ELEMENT_ALIGNMENTS),
} as const satisfies FieldDef;

/**
 * A Button's styles: the theme's button style (new Buttons' default, PH2-14), or its own, Filled
 * (stored as "primary", what every Button had before), Second colour or Outline.
 */
const BUTTON_STYLES = ["theme", "primary", "secondary", "outline"] as const;
const BUTTON_SIZES = ["small", "medium", "large"] as const;
/** A Button's classes by its style and size, all from the catalogue's button classes (2.19). */
const BUTTON_KIND = {
  theme: { small: "primarySmall", medium: "primary", large: "primaryLarge" },
  primary: { small: "filledSmall", medium: "filled", large: "filledLarge" },
  secondary: { small: "secondarySmall", medium: "secondary", large: "secondaryLarge" },
  outline: { small: "outlineSmall", medium: "outline", large: "outlineLarge" },
} as const satisfies Record<string, Record<string, keyof typeof BUTTON_CLASSES>>;
/** A Button across its section, by its alignment (the Buy button's too). */
export const BUTTON_ALIGN_CLASS = {
  left: "justify-start",
  centre: "justify-center",
  right: "justify-end",
} as const;

/**
 * An element's items in a column across its section, by its alignment: a Button with its hint
 * under it on the canvas (#1256), and the Buy button's items.
 */
export const ITEMS_ALIGN_CLASS = {
  left: "items-start",
  centre: "items-center",
  right: "items-end",
} as const;

/** An Outline button's look at rest, held when hovered: no fill, its border and text its colour. */
const OUTLINE_HELD =
  " hover:[--btn-bg:#0000]! hover:[--btn-fg:var(--btn-color)]! hover:[--btn-border:var(--btn-color)]!";

/** A link drawn as a button: its text, where it goes, its style and size. */
const button = defineComponent({
  label: t("element.button"),
  icon: "mouse-pointer-click",
  themeControls: ["buttons"],
  category: t("category.basic"),
  fields: {
    label: { kind: "text", label: t("field.buttonLabel") },
    link: { kind: "link", label: t("field.buttonLink"), button: "label" },
    // Before its text (F-ED-22), in the text's size and colour.
    icon: { kind: "icon", label: t("field.icon") },
    style: {
      kind: "select",
      label: t("field.buttonStyle"),
      options: optionsOf("field.buttonStyle.", BUTTON_STYLES),
    },
    size: {
      kind: "select",
      label: t("field.size"),
      options: optionsOf("field.size.", BUTTON_SIZES),
    },
    alignment: ALIGNMENT_FIELD,
    ...HOVER_FIELDS,
    margin: MARGIN_FIELD,
    ...ENTRANCE_FIELDS,
  },
  behaviours: entranceBehaviours,
  defaults: {
    label: t("starter.buttonLabel"),
    style: "theme",
    size: "medium",
    alignment: "left",
  },
  // A Booking button (F-CM-7): a Button to the owner's booking page, whatever service it is on.
  // No provider presets and no script of theirs (GA3, Q4).
  presets: [
    {
      id: "booking",
      label: t("element.bookingButton"),
      icon: "calendar-check",
      values: { label: t("starter.bookingLabel") },
    },
  ],
  lookTarget: true,
  // Its label's colour is the button's.
  ownText: true,
  // Its corners are daisyUI's buttons' and fields' (3.12, CT-3).
  themeCorners: "field",
  render: ({ values, context }) => {
    const label = values.label.trim();
    // A colour or background of its own outranks the button's hover colours (2.22b): on the devices
    // it is set for, it darkens when hovered instead, unless its hover row says otherwise. An
    // Outline button also keeps its look there, as daisyUI would fill it with its own colour and
    // hide the label (`--btn-*` are daisyUI's).
    const own = whereOwnColour(
      values,
      (device) =>
        `${hoverOn(values, device) === "none" ? ` ${hoverClassesOn(values, "button", device, "darken")}` : ""}${values.style === "outline" ? OUTLINE_HELD : ""}`,
    );
    const onGround = useOnGround("around", (device) => {
      if (hasColourOn(values, device)) return "colours";
      return hoverColourOn(values, device) === undefined ? undefined : "hoverFill";
    });
    const classes = onGround(
      `${BUTTON_CLASSES[BUTTON_KIND[values.style][values.size]]}${hoverClasses(values, "button")}${own}`,
    );
    const content = (
      <>
        {values.icon === undefined ? null : <LucideIcon name={values.icon} />}
        {label}
      </>
    );
    // Without a link it is left out of the export, never a link to `#` (#1256); on the canvas it is
    // drawn disabled, with a hint under it saying to add one.
    const linked = hasLink(values.link);
    const hint = label === "" || linked ? undefined : context.elementHint?.("buttonLink");
    const hinted = hint !== undefined && hint !== null;
    return (
      <div
        className={`site-button flex ${hinted ? `flex-col gap-2 ${ITEMS_ALIGN_CLASS[values.alignment]}` : BUTTON_ALIGN_CLASS[values.alignment]}${marginClasses(values.margin)}${entranceClasses(values)}`}
        {...entranceAttributes(values)}
      >
        {label === "" || (!linked && !hinted) ? null : linked ? (
          <a
            className={classes}
            {...linkAttributes(values.link, context)}
            // Its Appearance styles the button, not the row that aligns it (2.22b).
            {...{ [LOOK_TARGET]: "" }}
          >
            {content}
          </a>
        ) : (
          // Disabled, and said to be (2.15b), as a Buy button without its payment link.
          <span
            className={`${classes} btn-disabled`}
            aria-disabled="true"
            {...{ [LOOK_TARGET]: "" }}
          >
            {content}
          </span>
        )}
        {hinted ? <p>{hint}</p> : null}
      </div>
    );
  },
});

/** A Button (2.9). */
export const buttonComponents: Readonly<Record<string, ComponentDef>> = {
  Button: button,
};
