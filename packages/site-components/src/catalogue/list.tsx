import { optionsOf, t } from "@webforge/i18n/components";
import { TURNED_CARD_CLASS } from "@webforge/model";
import { createContext, type ReactNode, useContext } from "react";
import { perDevice } from "../appearance.js";
import { useByText } from "../box-text.js";
import { CardTurns, TAG_COLORS_FIELD, takesTurns, turnsRow, useTurned } from "../card-turns.js";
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
import { drawnOn, takesTint } from "../text-around.js";
import { BODY_TEXT_CLASSES, RUNNING_TEXT_CLASSES, useMark } from "../typography.js";
import { BUTTON_ALIGN_CLASS } from "./button.js";

const LIST_STYLES = ["bullets", "numbers", "plain", "tags"] as const;
/** The styles of a List with an icon, which takes the markers' place. */
const ICON_STYLES = ["plain", "tags"] as const;
/** A List's markers, and the space between its items. */
const LIST_CLASS = {
  bullets: "list-disc space-y-2 pl-6",
  numbers: "list-decimal space-y-2 pl-6",
  plain: "list-none space-y-2",
} as const;

/**
 * The row of a List's tags (#1574): they wrap, a fixed space apart in the theme's Spacing. As wide
 * as they are until they wrap, so one line of them is centred with the text round it.
 */
const TAGS_CLASS = "inline-flex max-w-full flex-wrap gap-2 align-top";

/** The List's own *Align*, for tags that wrap: where each line of them sits. */
const TAGS_ALIGN: Readonly<Record<string, string>> = BUTTON_ALIGN_CLASS;
const tagsAlign = ({ lookAlign }: Readonly<Record<string, unknown>>): string =>
  ` ${perDevice(lookAlign, (one) => TAGS_ALIGN[String(one)] ?? "")}`.trimEnd();

/**
 * A tag's own colour (#1574): a faint Brand over the page's surfaces, its text in the colour the
 * theme gives on a Background of it, which is the page's wherever that can be read. `ownSurface`
 * below says it to Site Check. 20% is a step Site Check can name.
 */
const TAG_TINT = "primary/20";
const TAG_TINT_CLASS = "border-transparent bg-primary/20";

/** The icon a List shows before each item instead of its markers (F-ED-22); none for markers. */
const ListIconContext = createContext<string | undefined>(undefined);

/** Whether a List draws its items as tags (#1574). */
const TagsContext = createContext(false);

/**
 * A List item as a tag (#1574): a pill in a faint Brand, or in its turn's colour. Where that Brand
 * can't be told or read, on a Background of someone's choosing or over a picture, it's an outline in
 * the text's colour. Its icon is in the text's colour too, which reads on all three.
 */
function Tag({ text }: { readonly text: ReactNode }) {
  const icon = useContext(ListIconContext);
  const turned = useTurned();
  // In its turn's colour it has a faint edge there, or Brand on a Brand Background would be bare words.
  const edge = turned ? "border-current/30" : "border-current";
  const drawn = useByText((around, device) => {
    if (!takesTint(around)) return edge;
    if (turned) return "border-transparent";
    // None where a Text colour was chosen: that one is for the tags too.
    const text = drawnOn({ lookBackground: TAG_TINT }, around, device).rest;
    return text === "" ? TAG_TINT_CLASS : `${TAG_TINT_CLASS} ${text}`;
  });
  const colours = turned ? `${drawn} ${TURNED_CARD_CLASS}` : drawn;
  return (
    <li
      className={`site-list-item flex max-w-full items-center gap-2 rounded-selector border px-3 py-1 wrap-anywhere ${colours}`}
    >
      {icon === undefined ? (
        text
      ) : (
        <>
          <LucideIcon name={icon} className="size-[1em] shrink-0" />
          <span className="min-w-0">{text}</span>
        </>
      )}
    </li>
  );
}

/** A List item: a tag, or a row with its List's icon, if it has one, then its text. */
function ListItemView({ text }: { readonly text: ReactNode }) {
  return useContext(TagsContext) ? <Tag text={text} /> : <ListItemRow text={text} />;
}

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

/** A list of short texts: bullets, numbers, an icon, none or tags, each item edited on the canvas. */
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
      // An icon takes the markers' place, so there are none to choose. A name Lucide doesn't
      // have draws no icon, as the List reads it, so each style still counts then.
      offered: (values) => (isIconName(values.icon) ? ICON_STYLES : undefined),
    },
    tagColors: { ...TAG_COLORS_FIELD, shownWhen: (values) => values.style === "tags" },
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
    const entrance = entranceAttributes(values);
    const placed = `${marginClasses(values.margin)}${entranceClasses(values)}`;
    if (values.style === "tags") {
      const turned = takesTurns(values.tagColors);
      // The slot's own element is the list, so each tag's wrapper on the canvas is a flex item too.
      // The running text's classes are on it, not round it, or they'd indent it as a text's own list.
      return (
        <ListIconContext value={values.icon}>
          <TagsContext value={true}>
            <div className={`site-list text-body${placed}`} {...entrance}>
              <CardTurns value={turned}>
                <Items
                  as="ul"
                  role="list"
                  className={turnsRow(
                    `${TAGS_CLASS}${tagsAlign(values)} ${RUNNING_TEXT_CLASSES}`,
                    turned,
                  )}
                />
              </CardTurns>
            </div>
          </TagsContext>
        </ListIconContext>
      );
    }
    // An icon replaces the markers: a plain list with it before each item.
    const style = values.icon === undefined ? values.style : "plain";
    const className = `site-list ${BODY_TEXT_CLASSES} ${LIST_CLASS[style]}${placed}`;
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
  // A tag's colour (#1574): its turn's, or a faint Brand on the page's surfaces.
  ownSurface: [
    { draws: "turns", whenParent: { style: "tags", tagColors: "turns" } },
    { draws: { tint: TAG_TINT }, whenParent: { style: "tags" } },
  ],
  fields: {
    text: PLAIN_TEXT_FIELD,
  },
  defaults: { text: t("starter.listItem") },
  render: ({ values }) => <ListItemView text={values.text} />,
});

/** A List and its items (2.9). */
export const listComponents: Readonly<Record<string, ComponentDef>> = {
  List: list,
  ListItem: listItem,
};
