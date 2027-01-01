import { optionsOf, t } from "@webforge/i18n/components";
import type { ReactNode } from "react";
import { useFaded } from "../box-text.js";
import { CARD_ROWS } from "../card-rows.js";
import {
  CARD_COLORS_FIELD,
  CardTurns,
  TurnedCardGround,
  takesTurns,
  turnsRow,
  useCard,
} from "../card-turns.js";
import type { ComponentDef } from "../component-def.js";
import { defineComponent } from "../define.js";
import { contentWidthClass, defineSection, TEXT_FIELD, TITLE_FIELD } from "../frame.js";
import { useMarkColour } from "../on-ground.js";
import { createItemsContext, starterItems } from "../section-items.js";
import { BodyText, SectionHeader, SectionTitle } from "../typography.js";

const STEPS_LAYOUTS = ["steps", "timeline", "cards"] as const;
type StepsLayout = (typeof STEPS_LAYOUTS)[number];

/** The layout of the Steps section a step is in, which draws it. */
const [StepsItems, useStepsItems] = createItemsContext<StepsLayout>("steps");

/** The starter steps: how most small businesses take on a job. */
const STARTER_STEPS = [
  { title: "starter.stepContactTitle", text: "starter.stepContactText" },
  { title: "starter.stepQuoteTitle", text: "starter.stepQuoteText" },
  { title: "starter.stepWorkTitle", text: "starter.stepWorkText" },
] as const;

/**
 * The steps' list, an ordered list whatever the layout, so a screen reader says how many steps
 * there are and which one it's on. Side by side in a row from Tablet up, one under another on
 * Mobile. A grid, as the steps sit in Puck's own wrappers on the canvas, where a rule for the
 * list's own items would find none.
 */
const LIST_CLASSES: Readonly<Record<StepsLayout, string>> = {
  steps: "grid gap-8 md:auto-cols-fr md:grid-flow-col",
  timeline: "grid gap-0 md:auto-cols-fr md:grid-flow-col md:gap-6",
  cards: CARD_ROWS.threeGap6,
};

/**
 * How it works (CC-10): a title, an introduction and numbered steps, each a title and some text,
 * edited on the canvas and as a list in the Edit panel. The numbers are the list's own (an
 * `<ol>`), drawn large above each step, so they're read as the steps' numbers. _Timeline_ shows
 * each step's date instead, along a line: down the page on Mobile, across it from Tablet up.
 * _Cards_ has each step on a card with its number (#1571). No script.
 */
const steps = defineSection({
  label: t("section.steps"),
  icon: "list-ordered",
  name: "steps",
  category: t("category.features"),
  variants: optionsOf("field.stepsLayout.", STEPS_LAYOUTS).map((layout) =>
    layout.value === "cards" ? layout : { ...layout, hides: ["cardColors"] as const },
  ),
  fields: {
    title: TITLE_FIELD,
    text: TEXT_FIELD,
    items: { kind: "slot", label: t("field.steps"), allow: ["Step"] },
    cardColors: CARD_COLORS_FIELD,
  },
  defaults: {
    contentWidth: "wide",
    title: t("starter.stepsTitle"),
    text: `<p>${t("starter.stepsText")}</p>`,
    items: starterItems(
      "Step",
      "step",
      STARTER_STEPS.map((step) => ({ title: t(step.title), text: `<p>${t(step.text)}</p>` })),
    ),
  },
  render: ({ values, slots }) => {
    const Items = slots.items;
    const layout = values.variant;
    const turned = layout === "cards" && takesTurns(values.cardColors);
    return (
      <StepsItems layout={layout}>
        <div className={`mx-auto ${contentWidthClass(values.contentWidth)} space-y-10`}>
          <SectionHeader title={values.title} text={values.text} align="narrow" />
          <CardTurns turned={turned}>
            <Items as="ol" className={turnsRow(LIST_CLASSES[layout], turned)} />
          </CardTurns>
        </div>
      </StepsItems>
    );
  },
});

/** A step as its section's layout draws it. */
function StepView({
  title,
  text,
  date,
}: {
  readonly title: ReactNode;
  readonly text: ReactNode;
  readonly date: ReactNode;
}) {
  const { layout } = useStepsItems();
  const faded = useFaded();
  const { box, colours } = useCard();
  const dot = useMarkColour()("before:bg-primary", "before:bg-current");
  if (layout === "timeline") {
    // A line with a dot at the step: down its start on Mobile, along its top from Tablet up. The
    // line and the dot only show where the step is, so they need no contrast with the page.
    return (
      <li
        className={`site-step relative list-none border-s-2 border-base-300 ps-6 pb-8 before:absolute before:-start-[7px] before:top-1 before:size-3 before:rounded-full ${dot} md:border-s-0 md:border-t-2 md:ps-0 md:pt-6 md:pb-0 md:before:start-0 md:before:-top-[7px]`}
      >
        {/* The step's date, in the text's own colour: a theme's primary can be too light to read. */}
        <span className={faded("block text-sm font-semibold uppercase tracking-wide")}>{date}</span>
        <SectionTitle size="small">{title}</SectionTitle>
        <BodyText className="mt-2">{text}</BodyText>
      </li>
    );
  }
  // The list's number, inside the step and above its title, large in the headings' font.
  const numbered =
    "site-step list-inside list-decimal marker:font-heading marker:text-4xl marker:font-bold";
  return (
    <li
      className={
        layout === "cards" ? box(`${numbered} wf-card rounded-box ${colours.card} p-6`) : numbered
      }
    >
      <SectionTitle size="small">{title}</SectionTitle>
      <BodyText className="mt-2">{text}</BodyText>
    </li>
  );
}

/** One step of a Steps section: a title, some text and a date, which the Timeline shows. */
const step = defineComponent({
  label: t("element.step"),
  icon: "footprints",
  place: "child",
  // Its card, in its turn's colour or as `useBox` fills it (#1571): what its text is measured on.
  ownSurface: [
    { draws: "turns", whenParent: { variant: "cards", cardColors: "turns" } },
    { draws: { box: "card" }, whenParent: { variant: "cards" } },
  ],
  fields: {
    title: TITLE_FIELD,
    text: TEXT_FIELD,
    date: {
      kind: "text",
      label: t("field.stepDate"),
      help: t("field.stepDate.help"),
      inline: true,
    },
  },
  defaults: {
    title: t("starter.stepContactTitle"),
    text: `<p>${t("starter.stepContactText")}</p>`,
  },
  render: ({ values }) => (
    <TurnedCardGround>
      <StepView title={values.title} text={values.text} date={values.date} />
    </TurnedCardGround>
  ),
});

/** The Steps section and its steps. */
export const stepsComponents: Readonly<Record<string, ComponentDef>> = {
  Steps: steps,
  Step: step,
};
