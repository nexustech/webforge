import {
  type Breakpoint,
  groundPairedWith,
  isResponsiveValue,
  type NodeDoc,
  type Responsive,
  resolveResponsive,
  sameJson,
  type TextOn,
} from "@webforge/model";
import {
  backgroundColourOn,
  gradientEndsOn,
  hasHoverColour,
  hoverColourOn,
  textColourOn,
} from "./background-values.js";
import { FOOTER_COLUMN, type Hiding, hiddenFieldsOf } from "./hidden-fields.js";
import { hasWords } from "./main-heading.js";
import { ownSurfaceOf } from "./own-surface.js";
import {
  drawsTint,
  followsGround,
  isMainMark,
  isSurface,
  type PlaceFacts,
  type TextThere,
  THEMES,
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
    readonly titleField?: string | undefined;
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
  /** For a section's title or subtitle in a colour of its own (#3065), which it is. */
  readonly part?: Part | undefined;
};

/** The two texts of a section that can have a colour of their own. */
type Part = "title" | "subtitle";

/** The colour field of each. */
const PART_FIELDS = [
  ["title", "lookTitleColor"],
  ["subtitle", "lookSubtitleColor"],
] as const satisfies readonly (readonly [Part, string])[];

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

/** Whether a colour field's `value` is a colour on `device`, not the theme's own. */
const isColour = (value: unknown, device: Breakpoint) =>
  textColourOn({ lookColor: value }, device) !== undefined;

/**
 * The text the last of `nodes` writes in its own text's colour: the size that asks the most contrast
 * of it; none where it writes none, or each has a colour of its own.
 */
function writtenBy(
  nodes: readonly NodeDoc[],
  facts: TextFacts,
  device: Breakpoint,
): ColourUse | undefined {
  const node = nodes.at(-1);
  const component = node && facts.componentOf(node.type);
  if (node === undefined || component === undefined) return undefined;
  const values = { ...component.defaults, ...facts.valuesOf(node) };
  const own = colourUseOf(component, "lookColor", values, device);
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
  const inSection = component.place === "section";
  const uses = written.flatMap((name): ColourUse[] => {
    const as = Object.hasOwn(TEXT_FIELDS, name) ? TEXT_FIELDS[name] : "none";
    if (as === "none") return [];
    if (inSection && as === "title") {
      const title = colourUseOf(component, "lookTitleColor", values, device);
      return isColour(values.lookTitleColor, device) || title === undefined ? [] : [title];
    }
    const isSubtitle = inSection && name === component.subtitleField;
    if (isSubtitle && isColour(values.lookSubtitleColor, device)) return [];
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

/** The fields whose value for a smaller device can change what {@link textsByColour} answers there. */
const COLOURING: readonly string[] = [
  ...CHOOSING,
  ...PART_FIELDS.map(([, field]) => field),
  "lookGradientFrom",
  "lookGradientTo",
  // How large a text is decides how much contrast it needs; `size` is a Heading's.
  "size",
  "lookSize",
  "lookSubtitleSize",
];
const SMALLER = ["tablet", "mobile"] as const satisfies readonly Breakpoint[];

/**
 * The smaller devices on which an element with `values` has another colour, or another size of text, than
 * on a computer (#3031): a text in it is measured there too, and only there, as it's the same on the
 * others.
 */
export function otherDevices(values: Readonly<Record<string, unknown>>): readonly Breakpoint[] {
  const set = COLOURING.flatMap((field) => {
    const value = values[field] as Responsive<unknown>;
    return isResponsiveValue(value) ? [value] : [];
  });
  return SMALLER.filter((device) =>
    set.some((value) => resolveResponsive(value, device) !== resolveResponsive(value, "desktop")),
  );
}

/**
 * Whether `device` draws a colour for when something's hovered: a phone never does, as the site's CSS has
 * those for a pointer alone. A tablet counts as one that does, as a computer's narrow window is that wide.
 */
export const showsHovered = (device: Breakpoint): boolean => device !== "mobile";

/** The last colour field chosen of `nodes` that a text in them is by; see {@link textsByColour}. */
type Chosen = { readonly at: number; readonly field: string };

/**
 * What decides whether the text of the last of `nodes`, which run from a section down to it, can be
 * read on `device`: one for the colours at rest and one for those when hovered, where someone chose
 * them; one for each colour that shows while only some of what's round it is hovered (#3078); and one
 * for a section's title and its subtitle on its colour when hovered, each in a colour of its own, which
 * its own field measures at rest (#3065). On a phone, those at rest alone ({@link showsHovered}).
 * Nothing where:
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
  device: Breakpoint = "desktop",
): TextByColour[] {
  const values = nodes.map((node) => ({
    ...facts.componentOf(node.type)?.defaults,
    ...facts.valuesOf(node),
  }));
  let text: Chosen | undefined;
  let behind: Chosen | undefined;
  let hover: Chosen | undefined;
  let box = -1;
  /** Those with a colour for when they're hovered, on any device, as the site's stylesheet counts. */
  const hoverable: number[] = [];
  for (const [at, node] of nodes.entries()) {
    const own = values[at] ?? {};
    // A section's Appearance isn't drawn in a Footer column (5.39).
    if (nodes[at - 1]?.type === FOOTER_COLUMN && isSection(facts, node)) continue;
    if (hasHoverColour(own)) hoverable.push(at);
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
      drawsTint(own, textDownTo(nodes.slice(0, at), facts, device), device)
    ) {
      [behind, hover, box] = [undefined, undefined, at];
    }
    const coloured = textColourOn(own, device);
    if (coloured !== undefined) {
      text = { at, field: isColour(own.lookColor, device) ? "lookColor" : "color" };
    }
    if (gradientEndsOn(own, device) !== undefined) behind = { at, field: "lookGradientTo" };
    else if (backgroundColourOn(own, device) !== undefined) {
      behind = { at, field: "lookBackground" };
    }
    if (showsHovered(device) && hoverColourOn(own, device) !== undefined)
      hover = { at, field: "lookHoverColor" };
    if (typeof surface === "object" && "box" in surface) {
      [behind, hover, box] = [undefined, undefined, at];
    }
  }
  const inBox = text !== undefined && box > text.at;
  if (behind === undefined && hover === undefined && !inBox) return [];

  const { rest, hovered, palette, ...there } = textDownTo(nodes, facts, device);
  const partly = (showsHovered(device) && there.partly) || [];
  const found: (Omit<TextByColour, "use"> & { readonly partly?: true })[] = [];
  const add = (
    { at, field }: Chosen,
    how: Decider["how"],
    there: TextOn,
    {
      chosenOn,
      ...more
    }: { readonly chosenOn?: TextOn; readonly under?: true; readonly partly?: true } = {},
  ) => {
    const node = nodes[at];
    if (node === undefined) return;
    found.push({
      node,
      field,
      how,
      there: { ...there, palette },
      ...more,
      ...(chosenOn === undefined ? {} : { chosenOn: { ...chosenOn, palette } }),
    });
  };
  /** Whether what's behind the text at rest is nearer to it than the `at`th's colour when hovered. */
  const underOf = (at: number) =>
    behind !== undefined && behind.at > at ? ({ under: true } as const) : {};
  if (inBox && text !== undefined) {
    add(text, "inBox", rest, {
      chosenOn: textDownTo(nodes.slice(0, text.at + 1), facts, device).rest,
    });
  } else if (behind !== undefined && (text === undefined ? !isThemes(rest) : behind.at > text.at)) {
    add(behind, "behind", rest);
  }
  const changes = !sameJson(hovered, rest);
  if (hover !== undefined && changes && (text !== undefined || !isThemes(hovered))) {
    add(hover, "hovered", hovered, underOf(hover.at));
  }
  // The pointer on what has the colour, and beside the next one in that has a colour for it (#3078).
  for (const [index, { on }] of partly.entries()) {
    const at = hoverable[index];
    if (at === undefined || sameJson(on, partly[index - 1]?.on ?? rest)) continue;
    if (text === undefined && isThemes(on)) continue;
    add({ at, field: "lookHoverColor" }, "hovered", on, { ...underOf(at), partly: true });
  }
  const matter = found.filter(matters);
  const isMain = matter.length === 0 ? undefined : mainMarkOf(nodes, facts, device);
  const asked = matter.flatMap(({ partly: isPartly, ...each }) =>
    isMain?.[each.how === "hovered" && isPartly !== true ? "hovered" : "rest"] === true
      ? []
      : [each],
  );
  const use = asked.length === 0 ? undefined : writtenBy(nodes, facts, device);
  const texts = use === undefined ? [] : asked.map((each): TextByColour => ({ ...each, use }));
  if (!changes || hover === undefined || hover.at !== nodes.length - 1) return texts;
  return [...texts, ...partsHovered(nodes, facts, { ...hovered, palette }, matters, device)];
}

/** Whether `node` is a section. */
const isSection = (facts: TextFacts, node: NodeDoc) =>
  facts.componentOf(node.type)?.place === "section";

/**
 * The title and the subtitle of the last of `nodes`, a section with a colour for when it's hovered,
 * each where it has a colour of its own on `device` and is drawn (#3065). No hover colour can be round a
 * section, so they're at rest or hovered, and nothing between.
 */
function partsHovered(
  nodes: readonly NodeDoc[],
  facts: TextFacts,
  on: TextByColour["there"],
  matters: (text: Omit<TextByColour, "use">) => boolean,
  device: Breakpoint,
): TextByColour[] {
  const node = nodes.at(-1);
  const component = node && facts.componentOf(node.type);
  if (node === undefined || component?.place !== "section") return [];
  const values = { ...component.defaults, ...facts.valuesOf(node) };
  const names = {
    title: component.titleField ?? component.mainHeading?.field,
    subtitle: component.subtitleField,
  };
  return PART_FIELDS.flatMap(([part, colour]) => {
    const text = textColourOn({ lookColor: values[colour] }, device);
    const name = names[part];
    if (text === undefined || name === undefined) return [];
    const there = { ...on, text };
    const each = { node, field: "lookHoverColor", how: "hovered", part, there } as const;
    if (!matters(each) || !hasWords(values[name])) return [];
    if (hiddenFieldsOf(component, values).has(name)) return [];
    const use = colourUseOf(component, colour, values, device);
    return use === undefined ? [] : [{ ...each, use }];
  });
}

/** {@link isMainMark} of the last of `nodes` on `device`; `undefined` for one that isn't such a mark. */
function mainMarkOf(nodes: readonly NodeDoc[], facts: TextFacts, device: Breakpoint) {
  const node = nodes.at(-1);
  const component = node && facts.componentOf(node.type);
  if (node === undefined || component === undefined) return undefined;
  const values = { ...component.defaults, ...facts.valuesOf(node) };
  // One with a Text colour of its own is drawn in that, at rest and hovered (#3091).
  if (!followsGround(component, values) || textColourOn(values, device) !== undefined) {
    return undefined;
  }
  return isMainMark(values, textDownTo(nodes.slice(0, -1), facts, device), device);
}

/**
 * Whether a text and the one colour it's on are a pair of the theme's, which its own check measures: a
 * solid one, as what shows through another is no colour of the pair's.
 */
function isThemes({ text, ...ground }: TextOn): boolean {
  if (text === "base-content" && isSurface(ground)) return true;
  return ground.to === undefined && groundPairedWith(text) === ground.on;
}
