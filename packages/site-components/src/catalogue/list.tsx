import { componentReason, optionsOf, t } from "@webforge/i18n/components";
import { createContext, type ReactNode, useContext } from "react";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import { MARGIN_FIELD, marginClasses, PLAIN_TEXT_FIELD } from "../frame.js";
import { isIconName, LucideIcon } from "../icons.js";
import {
  ENTRANCE_FIELDS,
  entranceAttributes,
  entranceBehaviours,
  entranceClasses,
} from "../motion.js";
import { starterItems } from "../section-items.js";
import { BODY_TEXT_CLASSES, useMark } from "../typography.js";

const LIST_STYLES = ["bullets", "numbers", "plain"] as const;
/** A List's markers, and the space between its items. */
const LIST_CLASS = {
  bullets: "list-disc space-y-2 pl-6",
  numbers: "list-decimal space-y-2 pl-6",
  plain: "list-none space-y-2",
} as const;

/** The icon a List shows before each item instead of its markers (F-ED-22); none for markers. */
const ListIconContext = createContext<string | undefined>(undefined);

/** A List item's row: its List's icon, if it has one, then its text. */
function ListItemRow({ text }: { readonly text: ReactNode }) {
  const icon = useContext(ListIconContext);
  const mark = useMark();
  if (icon === undefined) return <li className="site-list-item">{text}</li>;
  return (
    <li className="site-list-item flex items-start gap-2">
      <LucideIcon name={icon} className={`mt-[0.3em] size-[1em] shrink-0 ${mark.icon}`} />
      <span>{text}</span>
    </li>
  );
}

/** A list of short texts: bullets, numbers, an icon or none, each item edited on the canvas. */
const list = defineComponent({
  label: t("element.list"),
  icon: "list",
  category: t("category.text"),
  fields: {
    items: { kind: "slot", label: t("field.listItems"), allow: ["ListItem"] },
    style: {
      kind: "select",
      label: t("field.listStyle"),
      options: optionsOf("field.listStyle.", LIST_STYLES),
      // An icon takes the markers' place, so no style would change anything. A name Lucide doesn't
      // have draws no icon, as the List reads it, so the style still counts then.
      unavailable: (values) =>
        isIconName(values.icon) ? componentReason("field.listStyle.unavailable") : undefined,
    },
    // Before each item instead of its markers (F-ED-22).
    icon: { kind: "icon", label: t("field.listIcon"), help: t("field.listIcon.help") },
    margin: MARGIN_FIELD,
    ...ENTRANCE_FIELDS,
  },
  behaviours: entranceBehaviours,
  defaults: {
    items: starterItems(
      "ListItem",
      "list-item",
      Array.from({ length: 3 }, () => ({ text: t("starter.listItem") })),
    ),
    style: "bullets",
  },
  render: ({ values, slots }) => {
    const Items = slots.items;
    // An icon replaces the markers: a plain list with it before each item.
    const style = values.icon === undefined ? values.style : "plain";
    const className = `site-list ${BODY_TEXT_CLASSES} ${LIST_CLASS[style]}${marginClasses(values.margin)}${entranceClasses(values)}`;
    const entrance = entranceAttributes(values);
    // Without a class the slot adds no element, so its items are the list's own <li>s.
    return (
      <ListIconContext value={values.icon}>
        {style === "numbers" ? (
          <ol className={className} {...entrance}>
            <Items />
          </ol>
        ) : (
          // Safari and VoiceOver drop a list's semantics once its markers are gone: say it is one.
          <ul className={className} role={style === "plain" ? "list" : undefined} {...entrance}>
            <Items />
          </ul>
        )}
      </ListIconContext>
    );
  },
});

/** One item of a List. */
const listItem = defineComponent({
  label: t("element.listItem"),
  icon: "circle-small",
  place: "child",
  fields: {
    text: PLAIN_TEXT_FIELD,
  },
  defaults: { text: t("starter.listItem") },
  render: ({ values }) => <ListItemRow text={values.text} />,
});

/** A List and its items (2.9). */
export const listComponents: Readonly<Record<string, ComponentDef>> = {
  List: list,
  ListItem: listItem,
};
