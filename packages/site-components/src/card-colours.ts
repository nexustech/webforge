import { INVERSE_THEME, PAGE_PALETTE_CLASS, TURNED_CARD_CLASS } from "@webforge/model";
import type { TextGround } from "./typography.js";

// Cards that take the theme's colours in turn (#1641): Brand, Accent, Second accent and again. Which
// colour a card gets is its row's to say, in the site's stylesheet (`cardTurnRules` in `themes`), as
// a card can't know its place when it's drawn: the row has `CARD_TURNS_CLASS`, and each of its
// children that takes a turn is a card drawn with `cardColours(true)`. The card's root must be the
// row's own child. The three colours are `CARD_TURN_COLORS`, which Site Check reads too, through the
// component's `ownSurface`.

/** A card's colour classes, and what they do to what's in it. */
export type CardColours = {
  /** On the card's root: its background and, in turn, its text's and its links' colour. */
  readonly card: string;
  /** On text that is fainter than the rest: a stat's label, a plan's period, a person's role. */
  readonly muted: string;
  /** What its small lines sit on, for `TextGroundContext` around what it holds (#1640). */
  readonly ground: TextGround;
};

/** A card as cards draw when they don't take turns: on the second surface. */
const PLAIN: CardColours = {
  card: "bg-base-200",
  muted: "opacity-80",
  ground: "surface",
};

/**
 * A card in its turn's colour. All of it is in the card's text colour at full strength: the theme
 * promises that pair and no other, as Brand can't be read on Brand, nor on Accent for sure, and text
 * at 80% falls below AA on all three in some themes. Without a colour from its row (on the canvas,
 * a card that isn't published) it draws as a plain card, its marks in the text's colour.
 */
const TURNED: CardColours = {
  card: TURNED_CARD_CLASS,
  muted: "",
  ground: "other",
};

/**
 * The colour classes of a card that is `turned`, taking the theme's colours in turn, or isn't, with
 * `around` the card's own `TextGroundContext`: a Text colour the person chose for the section is a
 * plain card's too, so its small line isn't faded there either.
 */
export const cardColours = (turned: boolean, around: TextGround): CardColours => {
  if (turned) return TURNED;
  return around === "chosen" ? { ...PLAIN, ground: around } : PLAIN;
};

/** How a card in the other palette draws itself: its classes, and an attribute for its root. */
export type FlippedCard = {
  readonly card: string;
  readonly attributes: { readonly "data-theme"?: typeof INVERSE_THEME };
};

/**
 * A card in the other palette (#1592), by the *Colours* of the section it's in: the reversed colours
 * on the page, and the page's in a *Reversed* section. It sets its background and its text together,
 * so a Background or a Text colour of the section's own doesn't reach into it. Wrap what it holds in
 * `TextGroundContext` with `surface`, as that is what it's on now, and declare `ownSurface` with
 * `draws: "flipped"`.
 */
export const flippedCard = (sectionColors: string | undefined): FlippedCard =>
  sectionColors === "inverse"
    ? { card: `bg-base-100 text-base-content ${PAGE_PALETTE_CLASS}`, attributes: {} }
    : { card: "bg-base-100 text-base-content", attributes: { "data-theme": INVERSE_THEME } };
