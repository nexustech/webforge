import type { Ground, NodeDoc } from "@webforge/model";
import type { Element } from "happy-dom";
import { drawnPage, siteNode } from "./component-test-kit.test-helper.js";

// Every combination of a section's colours, an element's in it and what's hovered, with the text's
// colour as the classes on the page give it, and all that's behind it by the fields alone (#3017).
// Neither asks `text-around.ts`, which is what `text-sweep.test.ts` checks with them.

type Look = Readonly<Record<string, string>>;

const gradient = (from: string, to: string): Look => ({
  lookGradientDirection: "toRight",
  lookGradientFrom: from,
  lookGradientTo: to,
});

/** A section's colours: solid, see-through, faint, a hex, a gradient; each under each hovered one. */
const SECTIONS: readonly Look[] = [
  {},
  { lookBackground: "primary" },
  { lookBackground: "primary-800/80" },
  { lookBackground: "primary/20" },
  { lookBackground: "[#1f2937]/80" },
  gradient("base-100", "primary/20"),
];
const SECTIONS_HOVERED = [undefined, "primary", "primary-800/80", "primary/20", "primary/10"];

/** An element's, the same way. */
const ELEMENTS: readonly Look[] = [
  {},
  { lookBackground: "secondary" },
  { lookBackground: "secondary-300" },
  { lookBackground: "[#eeeeee]/60" },
  { lookBackground: "[#111111]/90" },
  { lookBackground: "base-200/50" },
  { lookBackground: "secondary/20" },
  { lookBackground: "primary", ...gradient("accent/20", "primary/50") },
];
const ELEMENTS_HOVERED = [undefined, "primary/10", "[#eeeeee]/60"];

/** Text colours chosen on a section, each of which a Button in it doesn't have. */
const CHOSEN = [undefined, "accent", "primary-600", "[#ffffff]"];

/** A Hero with **Image behind the text** and no image: what its overlay is over. */
const HEROES: readonly Look[] = [
  { lookBackground: "primary" },
  { lookBackground: "primary-100" },
  { lookBackground: "neutral" },
  { lookBackground: "base-100" },
  gradient("base-100", "neutral"),
  gradient("neutral", "base-100"),
];

/**
 * Where the pointer is: nowhere near, on what's round the element but not on it, or on it.
 */
export const STATES = ["rest", "round", "hovered"] as const;
type State = (typeof STATES)[number];

type Placed = {
  /** What's combined, for the stored list and a failure's message. */
  readonly name: string;
  readonly palette: "colors" | "inverse";
  /** The text's colour in each state: a role, or a `textOnName`. */
  readonly text: Readonly<Record<State, string>>;
  /** What's behind it in each. */
  readonly ground: Readonly<Record<State, Ground>>;
};

/** `look`'s colours over `behind`, as CSS lays them: a hovered one in place of the others. */
function laid(look: Look, behind: NonNullable<Ground["behind"]>, hovered: boolean): Ground {
  const page = typeof behind === "object" ? behind : { on: "base-100" };
  if (hovered && look.lookHoverColor !== undefined) return { on: look.lookHoverColor, behind };
  const own = look.lookBackground === undefined ? undefined : { on: look.lookBackground, behind };
  if (look.lookGradientFrom === undefined || look.lookGradientTo === undefined) return own ?? page;
  return { on: look.lookGradientFrom, to: look.lookGradientTo, behind: own ?? page };
}

const hasHoverColour = (element: Element) =>
  element.className.split(/\s+/).some((name) => /(^|:)hover:bg-/.test(name));

/** The colour `element`'s text has in `state`, by its classes and those of what it's in. */
function shownText(element: Element, item: Element, state: State): string {
  for (let each: Element | null = element; each !== null; each = each.parentElement) {
    const hovered = state === "hovered" || (state === "round" && !item.contains(each));
    let round = false;
    for (let up = each.parentElement; up !== null; up = up.parentElement) {
      round ||= state !== "rest" && hasHoverColour(up);
    }
    // The strongest first, as the theme's stylesheet has them.
    const before = [...(hovered ? ["hover:"] : []), ...(round ? ["wf-round-hovered:"] : []), ""];
    const names = each.className.split(/\s+/);
    for (const variant of before) {
      const found = names
        .filter((name) => name.startsWith(variant))
        .map((name) => name.slice(variant.length))
        .map((name) =>
          /^text-(?:\(--wf-(on-[\w-]+)\)|([a-z]+(?:-\d+)?-content|inherit))!?$/.exec(name),
        )
        .find((match) => match !== null);
      const text = found?.[1] ?? found?.[2];
      if (text === "inherit") break;
      if (text !== undefined) return text;
    }
  }
  return "base-content";
}

const named = ({ lookHoverColor: hovered, lookColor: text, ...look }: Look) =>
  [
    Object.values(look).join(" ") || "none",
    ...(text === undefined ? [] : [`text ${text}`]),
    ...(hovered === undefined ? [] : [`hovered ${hovered}`]),
  ].join(", ");
const withHover = (look: Look, colour: string | undefined): Look =>
  colour === undefined ? look : { ...look, lookHoverColor: colour };
const inEach = <T>(give: (state: State) => T): Record<State, T> => ({
  rest: give("rest"),
  round: give("round"),
  hovered: give("hovered"),
});

const LOOKS = ELEMENTS.flatMap((look) => ELEMENTS_HOVERED.map((each) => withHover(look, each)));

/** The texts of `items`, in a section with `look`: straight in it, or in Columns with `box` in that. */
function inSection(look: Look, colors: string, items: readonly NodeDoc[], box?: Look) {
  const content =
    box === undefined
      ? items
      : [
          siteNode("Columns", {
            id: "box",
            ...box,
            columns: [siteNode("Column", { id: "column", content: items })],
          }),
        ];
  return drawnPage([siteNode("Section", { id: "s", colors, ...look, content })]);
}

/** Every combination, drawn. Inside a test only, as `drawnPage` is. */
export function sweep(): Placed[] {
  const found: Placed[] = [];
  for (const palette of ["colors", "inverse"] as const) {
    const colors = palette === "inverse" ? "inverse" : "default";
    const under = palette === "inverse" ? "otherPalette" : ({ on: "base-100" } as const);
    const read = (
      page: ReturnType<typeof drawnPage>,
      where: string,
      outer: readonly Look[],
      kind: "Text" | "Button",
      looks: readonly Look[],
    ) => {
      for (const [at, look] of looks.entries()) {
        const item = page.getElementById(`e${at}`);
        if (item === null) throw new Error(`No element ${at} in ${where}`);
        const label = [...item.querySelectorAll("*"), item].find((each) =>
          kind === "Button" ? each.className.includes("btn") : each.children.length === 0,
        );
        found.push({
          name: `${palette}, ${where} > ${kind} ${named(look)}`,
          palette,
          text: inEach((state) => shownText(label ?? item, item, state)),
          ground: inEach((state) => {
            let ground: Ground | undefined;
            for (const each of outer) ground = laid(each, ground ?? under, state !== "rest");
            return laid(look, ground ?? { on: "base-100" }, state === "hovered");
          }),
        });
      }
    };
    const nodes = (kind: "Text" | "Button", looks: readonly Look[]) =>
      looks.map((look, at) =>
        siteNode(kind, {
          id: `e${at}`,
          advanced: { anchorId: `e${at}` },
          ...(kind === "Button" ? { label: "Book", link: "about" } : {}),
          ...look,
        }),
      );
    for (const section of SECTIONS) {
      for (const colour of SECTIONS_HOVERED) {
        const look = withHover(section, colour);
        read(inSection(look, colors, nodes("Text", LOOKS)), named(look), [look], "Text", LOOKS);
        // One more between them, with a colour of its own for when it's hovered.
        const box = { lookBackground: "accent/20", lookHoverColor: "accent-800/80" };
        const where = `${named(look)} > Columns ${named(box)}`;
        read(inSection(look, colors, nodes("Text", LOOKS), box), where, [look, box], "Text", LOOKS);
      }
    }
    for (const color of CHOSEN) {
      for (const section of SECTIONS) {
        const look: Look = { ...section, ...(color === undefined ? {} : { lookColor: color }) };
        const looks = LOOKS.filter((each) => each.lookBackground !== undefined);
        const ground = [section];
        read(inSection(look, colors, nodes("Button", looks)), named(look), ground, "Button", looks);
      }
    }
    for (const hero of HEROES) {
      for (const overlay of [
        { overlayColor: "neutral" },
        { overlayColor: "base", overlay: "80" },
      ]) {
        const page = drawnPage([
          siteNode("Hero", {
            id: "h",
            colors,
            variant: "background",
            text: "Hero text",
            ...hero,
            ...overlay,
          }),
        ]);
        const root = page.querySelector("section");
        const text = [...page.querySelectorAll("*")].find(
          (each) => each.children.length === 0 && each.textContent === "Hero text",
        );
        if (root === null || text === undefined) throw new Error("No text in the Hero");
        const on = overlay.overlayColor === "neutral" ? "neutral/60" : "base-100/80";
        found.push({
          name: `${palette}, Hero ${named(hero)} under ${on}`,
          palette,
          text: inEach((state) => shownText(text, root, state)),
          ground: inEach(() => ({ on, behind: laid(hero, under, false) })),
        });
      }
    }
  }
  return found;
}
