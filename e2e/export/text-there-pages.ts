import { eachNode, type NodeDoc, type SiteSnapshot, valuesWithLook } from "@webforge/model";
import { GROUNDS, OWN_GROUNDS } from "@webforge/model/testing";
import type { ComponentDef, isEvenSection, textDownTo } from "@webforge/site-components";
import { hexOf, resolveTextColour, seenBehind } from "@webforge/themes";
import { withIds } from "./box-text-pages.js";

// The page of `sites/text-there.ts` (#3026): each kind that writes a text, on each kind of ground,
// its text a word of its own, and what `textDownTo` says that word is on and drawn in.

type Props = Readonly<Record<string, unknown>>;
type Components = Readonly<Record<string, ComponentDef>>;

/** The functions the pages are made with, which only the pipeline's module can load. */
export type Answers = {
  readonly components: Components;
  readonly textDownTo: typeof textDownTo;
  readonly isEvenSection: typeof isEvenSection;
};

/**
 * What the answer says of a word: the colours behind it, none known over a picture, and its own, each
 * as `#rrggbb`.
 */
export type Said = {
  readonly word: string;
  readonly kind: string;
  /** What its section is on, by its name in `GROUNDS`, whether that's Reversed, and its own. */
  readonly ground: string;
  readonly where: string;
  readonly behind: readonly string[] | null;
  readonly ink: string;
};

/** The field that's a kind's own text, the first of these it has. */
const TEXTS = [
  "siteName",
  "title",
  "question",
  "quote",
  "number",
  "name",
  "label",
  "text",
  "heading",
  "cell1",
];

/**
 * Kinds whose text isn't on what's round them but on a fill of their own, which isn't asked about: a
 * button's; or that isn't written on the page: an embed's name, a logo's.
 */
const NOT_READ: ReadonlySet<string> = new Set([
  "Button",
  "BuyButton",
  "EmbedVideo",
  "EmbedMap",
  "Logo",
  "CustomCode",
]);

/** The settings that change what a kind draws its text on, besides its layout. */
const CHOICES: Readonly<Record<string, readonly Props[]>> = {
  Pricing: [{ highlightStyle: "reversed" }],
  CallToAction: [{ buttonNote: "Open every day" }],
  // Between lines there's no box, in any layout (#1606), with a number and another icon.
  Faq: ["accordion", "columns", "open"].map((variant) => ({
    variant,
    questionStyle: "lines",
    numbered: true,
    icon: "plus",
    iconSide: "before",
  })),
  Hero: [
    ...["neutral", "base"].map((overlayColor) => ({
      variant: "background",
      overlayColor,
      overlay: "40",
    })),
    // The Restaurant template's (#1558), and one that ends in a sign-up (#1637).
    { variant: "background", overlayColor: "base", overlay: "70" },
    { variant: "background", under: "signup", eyebrow: "Since 1982", consent: "One a month" },
  ],
};

/** Each kind as it's placed, in each of its layouts and {@link CHOICES}, on each ground. */
function everything(components: Components): NodeDoc[] {
  const all = Object.entries(components).filter(([, def]) => def.stored === undefined);
  const ways = (type: string, def: ComponentDef): readonly Props[] => {
    const layout = def.fields.variant;
    const layouts = layout?.kind === "select" ? layout.options.map(({ value }) => value) : [];
    return [
      ...(layouts.length === 0 ? [{}] : layouts.map((variant) => ({ variant }))),
      ...(CHOICES[type] ?? []),
    ];
  };
  const made = (type: string, def: ComponentDef, props: Props): NodeDoc => ({
    type,
    props: { ...def.defaults, ...props, id: "" },
  });
  const nodes = Object.entries(GROUNDS).flatMap(([layerName, look]) =>
    ["page", "inverse"].flatMap((colors) =>
      all.flatMap(([type, def]): NodeDoc[] => {
        // The section's name in Layers, which no page shows, says what it's on.
        const ground = { ...look, layerName };
        if (def.place === "section") {
          // A Hero's picture is a field of its own: a ground it can't have isn't drawn.
          if (!Object.keys(look).every((name) => Object.hasOwn(def.fields, name))) return [];
          return ways(type, def).map((way) => made(type, def, { ...ground, ...way, colors }));
        }
        if ((def.place ?? "element") !== "element") return [];
        return OWN_GROUNDS.map((own) => ({
          type: "Section",
          props: { ...ground, colors, id: "", content: [made(type, def, own)] },
        }));
      }),
    ),
  );
  // Twice, a section apart, so each is an odd section of the page once and an even one once.
  const spacer: NodeDoc = { type: "Section", props: { id: "", content: [] } };
  return [...nodes, ...(nodes.length % 2 === 0 ? [spacer] : []), ...nodes];
}

/** The page's sections, and `layout`, its Header and Footer, each text in them a word of its own. */
export function wordsOnEveryGround(
  { components }: Answers,
  layout: SiteSnapshot["layout"],
): Pick<SiteSnapshot, "layout"> & { readonly content: NodeDoc[] } {
  let count = 0;
  const worded = (node: NodeDoc): NodeDoc => {
    const fields = components[node.type]?.fields ?? {};
    const name = TEXTS.find((each) => ["text", "richtext"].includes(fields[each]?.kind ?? ""));
    const props: Record<string, unknown> = { ...node.props };
    for (const [slot, held] of Object.entries(props)) {
      if (fields[slot]?.kind === "slot" && Array.isArray(held)) props[slot] = held.map(worded);
    }
    if (name !== undefined && !NOT_READ.has(node.type)) {
      count += 1;
      const word = `Word${count}`;
      props[name] = fields[name]?.kind === "richtext" ? `<p>${word}</p>` : word;
    }
    // One whose only words are in a list of plain items (Scrolling text's phrases): the first's.
    if (name === undefined) {
      for (const [list, held] of Object.entries(props)) {
        const [first, ...rest] = Array.isArray(held) ? held : [];
        if (fields[list]?.kind !== "list" || typeof first?.text !== "string") continue;
        count += 1;
        props[list] = [{ ...first, text: `Word${count}` }, ...rest];
      }
    }
    return { ...node, props: { ...props, id: node.props.id } };
  };
  const content = withIds(everything(components), "there").map(worded);
  return {
    content,
    layout: { header: layout.header.map(worded), footer: layout.footer.map(worded) },
  };
}

/** What the answer says of each word of `site`'s page of `content`. */
export function saidOf(
  { components, textDownTo, isEvenSection }: Answers,
  { theme, layout }: Pick<SiteSnapshot, "theme" | "layout">,
  content: readonly NodeDoc[],
): Said[] {
  const facts = {
    componentOf: (type: string) => components[type],
    valuesOf: (node: NodeDoc) => valuesWithLook(node.props, theme.looks?.[node.type]),
  };
  const said: Said[] = [];
  for (const { node, ancestors } of [layout.header, content, layout.footer].flatMap((nodes) => [
    ...eachNode(nodes),
  ])) {
    const words = Object.values(node.props).flatMap((value) =>
      Array.isArray(value) ? [value[0]?.text] : [value],
    );
    const word = words.flatMap((value) =>
      typeof value === "string" ? (/^(?:<p>)?(Word\d+)/.exec(value)?.[1] ?? []) : [],
    )[0];
    if (word === undefined) continue;
    const nodes = [...ancestors, node];
    const top = nodes[0] ?? node;
    const { rest, palette } = textDownTo(nodes, {
      ...facts,
      even: isEvenSection(top, content, components),
    });
    const ink = resolveTextColour(theme, rest, palette);
    if (ink === undefined) throw new Error(`No colour is ${rest.text}`);
    const look = Object.entries(top.props).filter(([name]) =>
      /^look|^over|^colors|^variant|^back/.test(name),
    );
    said.push({
      word,
      kind: node.type,
      ground: [
        top.props.layerName ?? "the page",
        ...(top.props.colors === "inverse" ? ["Reversed"] : []),
        ...(node !== top && typeof node.props.lookBackground === "string"
          ? [`in ${node.props.lookBackground}`]
          : []),
      ].join(", "),
      where: `${nodes.map(({ type }) => type).join(" > ")} ${JSON.stringify(Object.fromEntries(look))}`,
      behind: seenBehind(theme, rest, palette)?.colours.map(hexOf) ?? null,
      ink: hexOf(ink.color),
    });
  }
  return said;
}
