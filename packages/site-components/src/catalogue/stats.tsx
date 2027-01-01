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
import { createItemsContext, starterItems } from "../section-items.js";
import { SectionHeader } from "../typography.js";

const STATS_LAYOUTS = ["row", "cards", "split"] as const;
type StatsLayout = (typeof STATS_LAYOUTS)[number];

/** The layout of the Stats section a stat is in, which draws it. */
const [StatsItems, useStatsItems] = createItemsContext<StatsLayout>("row");

/** The starter stats: what a small business can usually say in numbers. */
const STARTER_STATS = [
  { number: "starter.statYears", label: "starter.statYearsLabel" },
  { number: "starter.statCustomers", label: "starter.statCustomersLabel" },
  { number: "starter.statRating", label: "starter.statRatingLabel" },
] as const;

/**
 * Numbers to be proud of (the spec's Stats / Numbers): a title, an introduction and stats, each a
 * number and what it counts, edited on the canvas and as a list in the Edit panel. The numbers are
 * text as written ("500+", "4.9"), never counted up; the section's entrance (2.12) is the frame's.
 * Laid out in a row, as cards, or beside the title and introduction.
 */
const stats = defineSection({
  label: t("section.stats"),
  icon: "chart-column",
  name: "stats",
  category: t("category.stats"),
  variants: optionsOf("field.statsLayout.", STATS_LAYOUTS).map((layout) =>
    layout.value === "cards" ? layout : { ...layout, hides: ["cardColors"] as const },
  ),
  fields: {
    title: TITLE_FIELD,
    text: TEXT_FIELD,
    items: { kind: "slot", label: t("field.stats"), allow: ["Stat"] },
    cardColors: CARD_COLORS_FIELD,
  },
  defaults: {
    contentWidth: "wide",
    title: t("starter.statsTitle"),
    text: `<p>${t("starter.statsText")}</p>`,
    items: starterItems(
      "Stat",
      "stat",
      STARTER_STATS.map((stat) => ({ number: t(stat.number), label: t(stat.label) })),
    ),
  },
  render: ({ values, slots }) => {
    const Items = slots.items;
    const layout = values.variant;
    const turned = layout === "cards" && takesTurns(values.cardColors);
    return (
      <StatsItems layout={layout}>
        <CardTurns turned={turned}>
          {layout === "split" ? (
            <div
              className={`mx-auto grid ${contentWidthClass(values.contentWidth)} items-center gap-10 md:grid-cols-2`}
            >
              <SectionHeader title={values.title} text={values.text} />
              <Items className="grid grid-cols-2 gap-6" />
            </div>
          ) : (
            <div className={`mx-auto ${contentWidthClass(values.contentWidth)} space-y-10`}>
              <SectionHeader title={values.title} text={values.text} align="narrow" />
              <Items
                className={turnsRow(
                  layout === "cards" ? CARD_ROWS.twoThreeGap6 : CARD_ROWS.twoThreeGap8,
                  turned,
                )}
              />
            </div>
          )}
        </CardTurns>
      </StatsItems>
    );
  },
});

/** A stat as its section's layout draws it: the number large, what it counts below. */
function StatView({ number, label }: { readonly number: ReactNode; readonly label: ReactNode }) {
  const { layout } = useStatsItems();
  const { box, colours } = useCard();
  const faded = useFaded();
  // A <div>, not a <p>: on the canvas each text holds its editor.
  return (
    <div
      className={
        layout === "cards"
          ? box(
              `site-stat wf-card flex flex-col items-center gap-1 rounded-box ${colours.card} p-6 text-center`,
            )
          : layout === "split"
            ? "site-stat flex flex-col gap-1"
            : "site-stat flex flex-col items-center gap-1 text-center"
      }
    >
      {/* The text's own colour: a theme's primary can be too light to read on its background. */}
      <span className="font-heading text-4xl font-bold">{number}</span>
      <span className={faded()}>{label}</span>
    </div>
  );
}

/** One stat of a Stats section: a number and what it counts. */
const stat = defineComponent({
  label: t("element.stat"),
  icon: "percent",
  place: "child",
  // Its card, in its turn's colour (#1571) or as `useBox` fills it: what its text is measured on (#3026).
  ownSurface: [
    { draws: "turns", whenParent: { variant: "cards", cardColors: "turns" } },
    { draws: { box: "card" }, whenParent: { variant: "cards" } },
  ],
  fields: {
    number: { kind: "text", label: t("field.statNumber"), inline: true },
    label: { kind: "text", label: t("field.statLabel"), inline: true },
  },
  defaults: {
    number: t("starter.statCustomers"),
    label: t("starter.statCustomersLabel"),
  },
  render: ({ values }) => (
    <TurnedCardGround>
      <StatView number={values.number} label={values.label} />
    </TurnedCardGround>
  ),
});

/** The Stats section and its stats. */
export const statsComponents: Readonly<Record<string, ComponentDef>> = {
  Stats: stats,
  Stat: stat,
};
