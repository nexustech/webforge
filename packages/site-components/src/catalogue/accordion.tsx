import { optionsOf, t } from "@webforge/i18n/components";
import type { ReactNode } from "react";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import {
  DEFAULT_OPENING,
  DISCLOSURE_ICON_FIELD,
  Disclosure,
  ICON_SIDES,
  OPEN_FIRST,
  type Opening,
} from "../disclosure.js";
import { MARGIN_FIELD, marginClasses, TEXT_FIELD, TITLE_FIELD } from "../frame.js";
import {
  ENTRANCE_FIELDS,
  entranceAttributes,
  entranceBehaviours,
  entranceClasses,
} from "../motion.js";
import type { FieldDef } from "../schema.js";
import { createFactsContext, starterItems } from "../section-items.js";

/** How an Accordion's items open (#1542). */
const OPENING_FIELDS = {
  openFirst: {
    kind: "select",
    label: t("field.accordionOpenFirst"),
    group: "style",
    options: optionsOf("field.accordionOpenFirst.", OPEN_FIRST),
  },
  icon: DISCLOSURE_ICON_FIELD,
  iconSide: {
    kind: "select",
    label: t("field.disclosureIconSide"),
    group: "style",
    options: optionsOf("field.accordionIconSide.", ICON_SIDES),
  },
} as const satisfies Readonly<Record<string, FieldDef>>;

/**
 * What an Accordion tells its items: how they open, and the `<details name>` they share while only
 * one may be open at a time, else "".
 */
const [AccordionItems, useAccordion] = createFactsContext<Opening & { readonly group: string }>({
  ...DEFAULT_OPENING,
  group: "",
});

/**
 * An Accordion (6.16a, CC-10): items that open and close, each a title over its text, inside any
 * section. Each is a native `<details>`, as the FAQ's "Questions that open" draws its questions
 * (`Disclosure`), so it opens with the keyboard and a pointer, and says so to screen readers, with
 * no script. With "One open at a time", its items share a `<details name>` unique on the page,
 * which closes the others as one opens; in a browser without it, each opens on its own. Its first
 * item can start open, and its icon can be a plus, on either side of the titles (#1542).
 */
const accordion = defineComponent({
  label: t("element.accordion"),
  icon: "list-collapse",
  category: t("category.layout"),
  fields: {
    items: { kind: "slot", label: t("field.accordionItems"), allow: ["AccordionItem"] },
    oneOpen: {
      kind: "toggle",
      label: t("field.accordionOneOpen"),
      help: t("field.accordionOneOpen.help"),
    },
    ...OPENING_FIELDS,
    margin: MARGIN_FIELD,
    ...ENTRANCE_FIELDS,
  },
  // Three sample items, so a new Accordion is edited rather than built (as the FAQ's, #1012).
  defaults: {
    oneOpen: false,
    items: starterItems(
      "AccordionItem",
      "accordion-item",
      [1, 2, 3].map((number) => ({
        title: t("starter.accordionItemTitle", { number }),
        text: `<p>${t("starter.accordionItemText")}</p>`,
      })),
      1,
    ),
  },
  behaviours: (values) => entranceBehaviours(values),
  render: ({ id, values, slots }) => {
    const Items = slots.items;
    return (
      <div
        className={`site-accordion${marginClasses(values.margin)}${entranceClasses(values)}`}
        {...entranceAttributes(values)}
      >
        <AccordionItems
          facts={{
            openFirst: values.openFirst,
            icon: values.icon,
            iconSide: values.iconSide,
            group: values.oneOpen ? `accordion-${id}` : "",
          }}
        >
          <Items className="space-y-2" />
        </AccordionItems>
      </div>
    );
  },
});

/** One item of an Accordion: a title, and the text it opens to show. */
const accordionItem = defineComponent({
  label: t("element.accordionItem"),
  icon: "square-chevron-down",
  place: "child",
  // Its box, as `Disclosure` fills it: what its text is measured on (#3026).
  ownSurface: [{ draws: { box: "base-100" } }],
  asksIfFirst: true,
  foldedField: "text",
  fields: {
    title: TITLE_FIELD,
    text: TEXT_FIELD,
  },
  defaults: {
    title: t("starter.accordionItemTitle", { number: 1 }),
    text: `<p>${t("starter.accordionItemText")}</p>`,
  },
  render: ({ values }) => <AccordionItemView title={values.title} text={values.text} />,
});

/** An item as its Accordion opens it, in its group when only one may be open. */
function AccordionItemView({
  title,
  text,
}: {
  readonly title: ReactNode;
  readonly text: ReactNode;
}) {
  const { group, ...opening } = useAccordion();
  return (
    <Disclosure
      className="site-accordion-item"
      title={title}
      group={group === "" ? undefined : group}
      opening={opening}
    >
      {text}
    </Disclosure>
  );
}

/** The accordion family (6.16a): items that open and close. */
export const accordionComponents: Readonly<Record<string, ComponentDef>> = {
  Accordion: accordion,
  AccordionItem: accordionItem,
};
