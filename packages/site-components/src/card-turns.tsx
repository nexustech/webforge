import { optionsOf, t } from "@webforge/i18n/components";
import { CARD_TURNS_CLASS } from "@webforge/model";
import { createContext, type ReactNode, use } from "react";
import { useBox } from "./box-text.js";
import { type CardColours, cardColours } from "./card-colours.js";
import type { ComponentDef } from "./component-def.js";
import { OwnGround } from "./on-ground.js";
import type { FieldDef } from "./schema.js";
import { TextGroundContext } from "./typography.js";

// A section's *Card colours* (#1571), and a List's *Tag colours* (#1574): every card or tag in the
// same colour, or each in the next of the theme's three. What a card in its turn looks like is
// `card-colours.ts`'s (#1641); this is the setting, how the row tells its cards, and what a card does
// with it. The card's component declares `ownSurface: [{ draws: "turns", whenParent: … }]` too, which
// Site Check and the colour fields read.

const COLOURS = ["same", "turns"] as const;

/** What a row's `cardColors` or `tagColors` says: none for a site from before there was one. */
type Colours = (typeof COLOURS)[number] | undefined;

/** The *Card colours* of a section with cards. Hide it (`hides`) in the layouts that draw none. */
export const CARD_COLORS_FIELD = {
  kind: "select",
  label: t("field.cardColors"),
  help: t("field.cardColors.help"),
  group: "style",
  options: optionsOf("field.cardColors.", COLOURS),
} as const satisfies FieldDef;

/** A List's *Tag colours*: the same choice, for its tags. */
export const TAG_COLORS_FIELD = {
  ...CARD_COLORS_FIELD,
  label: t("field.tagColors"),
  help: t("field.tagColors.help"),
} as const satisfies FieldDef;

/**
 * `layout` of a section that draws cards in _Cards_ alone, with *Card colours* hidden in the others.
 */
export const withCardColors = <Layout extends { readonly value: string }>(layout: Layout) =>
  layout.value === "cards" ? layout : { ...layout, hides: ["cardColors"] as const };

/** What such a section's card draws itself on: its turn's colour, or the theme's card. */
export const CARDS_SURFACE = [
  { draws: "turns", whenParent: { variant: "cards", cardColors: "turns" } },
  { draws: { box: "card" }, whenParent: { variant: "cards" } },
] as const satisfies ComponentDef["ownSurface"];

/**
 * Round a row, whether its cards take turns: tells each card ({@link useTurned}). Always drawn, so
 * the canvas's texts aren't mounted again.
 */
export const CardTurns = createContext(false);

/** Whether `colours` has the cards take turns. */
export const takesTurns = (colours: Colours): boolean => colours === "turns";

/** The row's own classes, `classes` and, where its cards take turns, what gives each its colours. */
export const turnsRow = (classes: string, turned: boolean): string =>
  turned ? `${classes} ${CARD_TURNS_CLASS}` : classes;

/** Whether the card being drawn takes its turn, by its row ({@link CardTurns}). */
export const useTurned = (): boolean => use(CardTurns);

/**
 * Round all a card draws, its root included: what's in a turned card is on the card's own colour, so
 * its small lines, marks, buttons and faded text go by that (`OwnGround`). `plain` is for a card that
 * takes no turn though its row's others do, as a highlighted plan. Always drawn.
 */
export function TurnedCardGround({
  plain = false,
  children,
}: {
  readonly plain?: boolean;
  readonly children: ReactNode;
}) {
  const turned = useTurned() && !plain;
  const around = use(TextGroundContext);
  return (
    <TextGroundContext value={turned ? cardColours(true, around).ground : around}>
      <OwnGround ground={turned ? "turned" : undefined}>{children}</OwnGround>
    </TextGroundContext>
  );
}

/**
 * How a filled card draws itself, inside its {@link TurnedCardGround}: `colours`' classes go on its
 * root, all of which go through `box`; `inBox` is for its marks (`useMark`), which are on a surface
 * of the page unless the card is in its turn's colour.
 *
 * ```tsx
 * const { box, colours, inBox } = useCard();
 * return <div className={box(`wf-card rounded-box ${colours.card} p-6`)}>…</div>;
 * ```
 */
export function useCard(): {
  readonly box: (classes: string) => string;
  readonly colours: CardColours;
  readonly inBox: boolean;
} {
  const turned = useTurned();
  const box = useBox();
  const around = use(TextGroundContext);
  return {
    // A card in its turn has a text colour of its own.
    box: turned ? (classes) => classes : box,
    colours: cardColours(turned, around),
    inBox: !turned,
  };
}
