import { groundPairedWith, type NodeDoc, sameJson, type TextOn } from "@webforge/model";
import {
  backgroundColourOn,
  gradientEndsOn,
  hoverColourOn,
  textColourOn,
} from "./background-values.js";
import { type Hiding, hiddenFieldsOf } from "./hidden-fields.js";
import { hasWords } from "./main-heading.js";
import { ownSurfaceOf } from "./own-surface.js";
import {
  followsGround,
  isMainMark,
  isSurface,
  type PlaceFacts,
  type TextThere,
  THEMES,
  takesTint,
  textDownTo,
} from "./text-around.js";
import { type ColourUse, colourUseOf } from "./text-colour-fields.js";

// Which colour someone chose decides whether a text can be read (#2980): the Background or the
// gradient under it, the one when hovered, or a Text colour that goes into a pale box too. By name,
// as `text-around.ts` is; Site Check's `hardToRead` measures them.

/** What a text field writes on its element: its title, other text, or none that's seen there. */
type Written = "title" | "text" | "none";

/**
 * Every text and rich text field of Webforge's own components, and what it writes on the element's
 * ground. A test walks the library and fails on one missing here, so a new one has to choose.
 */
export const TEXT_FIELDS: Readonly<Record<string, Written>> = {
  title: "title",
  answer: "text",
  badge: "text",
  buttonLine: "text",
  buttonNote: "text",
  caption: "text",
  cell1: "text",
  cell2: "text",
  cell3: "text",
  cell4: "text",
  cell5: "text",
  cell6: "text",
  consent: "text",
  date: "text",
  description: "text",
  details: "text",
  eyebrow: "text",
  heading: "text",
  heading1: "text",
  heading2: "text",
  heading3: "text",
  heading4: "text",
  heading5: "text",
  heading6: "text",
  label: "text",
  name: "text",
  number: "text",
  period: "text",
  planNote: "text",
  price: "text",
  question: "text",
  quote: "text",
  ratingLine: "text",
  role: "text",
  siteName: "text",
  source: "text",
  text: "text",
  // On a button, for a screen reader or a computer, or read by none.
  action: "none",
  address: "none",
  buttonLabel: "none",
  emailAddress: "none",
  emailName: "none",
  lastDay: "none",
  link: "none",
  phone: "none",
  secondButtonLabel: "none",
  signUpLabel: "none",
  whatsappNumber: "none",
};

/** Kinds whose own text isn't on what's round them: on a fill of its own, or not seen at all. */
const NOT_WRITTEN: ReadonlySet<string> = new Set([
  "Button",
  "BuyButton",
  "Carousel",
  "EmbedMap",
  "EmbedVideo",
  "Form",
  "Icon",
  "Logo",
]);

/** Kinds that write text no field of theirs holds: the business's facts, a form's labels, a list. */
const WRITES_ANYWAY: ReadonlySet<string> = new Set([
  "ContactDetails",
  "ContactForm",
  "LatestPosts",
  "MenuLinks",
  "Newsletter",
  "PostTags",
  "ScrollingText",
]);

/** What {@link textsByColour} reads of the site's components, as data, and of its page. */
export type TextFacts = Omit<PlaceFacts, "componentOf"> & {
  readonly componentOf: (
    type: string,
  ) => (ReturnType<PlaceFacts["componentOf"]> & Coloured) | undefined;
};

type Coloured = NonNullable<Parameters<typeof colourUseOf>[0]> &
  Hiding & {
    readonly subtitleField?: string | undefined;
    readonly fields?: Readonly<Record<string, { readonly kind: string }>> | undefined;
  };

/** A colour field whose choice decides whether a text can be read. */
type Decider = {
  /** The element or section it's chosen on. */
  readonly node: NodeDoc;
  readonly field: string;
  /**
   * How the text comes to be on what it's on: a colour behind it, one that shows when hovered, or a
   * Text colour of the element's that goes into a box in it too.
   */
  readonly how: "behind" | "hovered" | "inBox";
};

/** A text, and the colour someone chose that it can be read by or not. */
export type TextByColour = Decider & {
  readonly there: TextOn & Pick<TextThere, "palette">;
  /** How big the text is, and so how much contrast it needs. */
  readonly use: ColourUse;
  /**
   * For a text with the pointer on it: what's behind it at rest, the last of `found`, is nearer to it,
   * so where it can't be read on that either, that's the colour to change.
   */
  readonly under?: true | undefined;
  /** For a text in a box: the same colour where it was chosen, which its own field's check measures. */
  readonly chosenOn?: TextByColour["there"] | undefined;
};

/** Whether a colour field's `value` is a colour on a computer, not the theme's own. */
const isColour = (value: unknown) => textColourOn({ lookColor: value }, "desktop") !== undefined;

/**
 * The text the last of `nodes` writes in its own text's colour: the size that asks the most contrast
 * of it; none where it writes none, or each has a colour of its own.
 */
function writtenBy(nodes: readonly NodeDoc[], facts: TextFacts): ColourUse | undefined {
  const node = nodes.at(-1);
  const component = node && facts.componentOf(node.type);
  if (node === undefined || component === undefined) return undefined;
  const values = { ...component.defaults, ...facts.valuesOf(node) };
  const own = colourUseOf(component, "lookColor", values);
  // An Icon that follows its Background is drawn in the text's colour, where it isn't in Brand (#3009).
  if (followsGround(component, values)) return own;
  if (NOT_WRITTEN.has(node.type)) return undefined;
  if (WRITES_ANYWAY.has(node.type)) return own;
  const parent = nodes.at(-2);
  const hidden = hiddenFieldsOf(
    component,
    values,
    parent && {
      type: parent.type,
      values: { ...facts.componentOf(parent.type)?.defaults, ...facts.valuesOf(parent) },
    },
  );
  const written = Object.entries(component.fields ?? {}).flatMap(([name, { kind }]) =>
    (kind === "text" || kind === "richtext") && !hidden.has(name) && hasWords(values[name])
      ? [name]
      : [],
  );
  const isSection = component.place === "section";
  const uses = written.flatMap((name): ColourUse[] => {
    const as = Object.hasOwn(TEXT_FIELDS, name) ? TEXT_FIELDS[name] : "none";
    if (as === "none") return [];
    if (isSection && as === "title") {
      const title = colourUseOf(component, "lookTitleColor", values);
      return isColour(values.lookTitleColor) || title === undefined ? [] : [title];
    }
    const isSubtitle = isSection && name === component.subtitleField;
    if (isSubtitle && isColour(values.lookSubtitleColor)) return [];
    return own === undefined ? [] : [own];
  });
  // Text of the element's own size asks as much as a title or more.
  return uses.find((use) => use === own) ?? uses[0];
}

/** The fields {@link textsByColour} can answer with; a gradient draws by its direction. */
const CHOOSING: ReadonlySet<string> = new Set([
  "color",
  "lookColor",
  "lookBackground",
  "lookGradientDirection",
  "lookHoverColor",
]);

/**
 * Whether `values` may choose a colour that {@link textsByColour} answers with: a colour for one
 * device, or one that's no colour, counts too. Site Check asks it of every element, and one stores a
 * few values, so going through those costs a third of asking for each field, which most don't have.
 */
export function choosesColour(values: Readonly<Record<string, unknown>>): boolean {
  for (const name in values) {
    if (name !== "color" && !name.startsWith("look")) continue;
    const value = values[name];
    if (CHOOSING.has(name) && value !== undefined && value !== "default" && value !== THEMES) {
      return true;
    }
  }
  return false;
}

/** The last colour field chosen of `nodes` that a text in them is by; see {@link textsByColour}. */
type Chosen = { readonly at: number; readonly field: string };

/**
 * What decides whether the text of the last of `nodes`, which run from a section down to it, can be
 * read on a computer: one for the colours at rest and one for those when hovered, where someone chose
 * them. Nothing where:
 *
 * - it writes no text, or draws in the theme's own colours, whose pairs the Theme tab checks, as an Icon
 *   that follows its Background does on the page's surfaces, whatever Text colour is round it;
 * - the text's own colour was chosen on what it's on, which that colour's field measures itself.
 *
 * `matters` leaves out one the caller has no use for, before its size is looked for in the element's
 * fields, which takes the longest.
 */
export function textsByColour(
  nodes: readonly NodeDoc[],
  facts: TextFacts,
  matters: (text: Omit<TextByColour, "use">) => boolean = () => true,
): TextByColour[] {
  const values = nodes.map((node) => ({
    ...facts.componentOf(node.type)?.defaults,
    ...facts.valuesOf(node),
  }));
  let text: Chosen | undefined;
  let behind: Chosen | undefined;
  let hover: Chosen | undefined;
  let box = -1;
  for (const [at, node] of nodes.entries()) {
    const own = values[at] ?? {};
    const surface = at === 0 ? undefined : ownSurfaceOf(facts, node, nodes[at - 1]);
    // A fill of its own starts afresh; a box keeps a Text colour chosen round it.
    if (surface === "flipped" || (surface !== undefined && "ground" in surface)) {
      [text, behind, hover, box] = [undefined, undefined, undefined, -1];
    }
    // A tint is under the item's own colours, as a Background of its own would be: a Text colour
    // chosen round it is on the tint, not on what it was chosen for.
    if (
      typeof surface === "object" &&
      "tint" in surface &&
      backgroundColourOn(own, "desktop") === undefined &&
      takesTint(textDownTo(nodes.slice(0, at), facts))
    ) {
      [behind, hover, box] = [undefined, undefined, at];
    }
    const coloured = textColourOn(own, "desktop");
    if (coloured !== undefined) {
      text = { at, field: isColour(own.lookColor) ? "lookColor" : "color" };
    }
    if (gradientEndsOn(own, "desktop") !== undefined) behind = { at, field: "lookGradientTo" };
    else if (backgroundColourOn(own, "desktop") !== undefined) {
      behind = { at, field: "lookBackground" };
    }
    if (hoverColourOn(own, "desktop") !== undefined) hover = { at, field: "lookHoverColor" };
    if (typeof surface === "object" && "box" in surface) {
      [behind, hover, box] = [undefined, undefined, at];
    }
  }
  const inBox = text !== undefined && box > text.at;
  if (behind === undefined && hover === undefined && !inBox) return [];

  const { rest, hovered, palette } = textDownTo(nodes, facts);
  const found: Omit<TextByColour, "use">[] = [];
  const add = (
    { at, field }: Chosen,
    how: Decider["how"],
    there: TextOn,
    { chosenOn, under }: { readonly chosenOn?: TextOn; readonly under?: boolean } = {},
  ) => {
    const node = nodes[at];
    if (node === undefined) return;
    found.push({
      node,
      field,
      how,
      there: { ...there, palette },
      ...(under === true ? { under } : {}),
      ...(chosenOn === undefined ? {} : { chosenOn: { ...chosenOn, palette } }),
    });
  };
  if (inBox && text !== undefined) {
    add(text, "inBox", rest, {
      chosenOn: textDownTo(nodes.slice(0, text.at + 1), facts).rest,
    });
  } else if (behind !== undefined && (text === undefined ? !isThemes(rest) : behind.at > text.at)) {
    add(behind, "behind", rest);
  }
  const changes = !sameJson(hovered, rest);
  if (hover !== undefined && changes && (text !== undefined || !isThemes(hovered))) {
    add(hover, "hovered", hovered, { under: behind !== undefined && behind.at > hover.at });
  }
  const matter = found.filter(matters);
  const isMain = matter.length === 0 ? undefined : mainMarkOf(nodes, facts);
  const asked = matter.filter(
    ({ how }) => isMain?.[how === "hovered" ? "hovered" : "rest"] !== true,
  );
  const use = asked.length === 0 ? undefined : writtenBy(nodes, facts);
  return use === undefined ? [] : asked.map((each) => ({ ...each, use }));
}

/** {@link isMainMark} of the last of `nodes` on a computer; `undefined` for one that isn't such a mark. */
function mainMarkOf(nodes: readonly NodeDoc[], facts: TextFacts) {
  const node = nodes.at(-1);
  const component = node && facts.componentOf(node.type);
  if (node === undefined || component === undefined) return undefined;
  const values = { ...component.defaults, ...facts.valuesOf(node) };
  // One with a Text colour of its own is drawn in that, at rest and hovered (#3091).
  if (!followsGround(component, values) || textColourOn(values, "desktop") !== undefined) {
    return undefined;
  }
  return isMainMark(values, textDownTo(nodes.slice(0, -1), facts), "desktop");
}

/**
 * Whether a text and the one colour it's on are a pair of the theme's, which its own check measures: a
 * solid one, as what shows through another is no colour of the pair's.
 */
function isThemes({ text, ...ground }: TextOn): boolean {
  if (text === "base-content" && isSurface(ground)) return true;
  return ground.to === undefined && groundPairedWith(text) === ground.on;
}
