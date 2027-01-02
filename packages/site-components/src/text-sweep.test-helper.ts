import { type Breakpoint, type Ground, type NodeDoc, sameJson } from "@webforge/model";
import type { Element } from "happy-dom";
import { drawnPage, siteNode } from "./component-test-kit.test-helper.js";

// Every combination of a section's colours, an element's in it and what's hovered, with the text's
// colour as the classes on the page give it, and all that's behind it by the fields alone (#3017).
// Neither asks `text-around.ts`, which is what `text-sweep.test.ts` checks with them.

type Look = Readonly<Record<string, string>>;

const DEVICES: readonly Breakpoint[] = ["mobile", "tablet", "desktop"];

const gradient = (from: string, to: string): Look => ({
  lookGradientDirection: "toRight",
  lookGradientFrom: from,
  lookGradientTo: to,
});

/** A section's colours: solid, see-through, faint, a gradient; each under each hovered one. */
const SECTIONS: readonly Look[] = [
  {},
  { lookBackground: "primary" },
  { lookBackground: "primary-800/80" },
  { lookBackground: "primary/20" },
  gradient("base-100", "primary/20"),
];
const SECTIONS_HOVERED = [undefined, "primary", "primary-800/80", "primary/10"];

/** An element's, the same way. */
const ELEMENTS: readonly Look[] = [
  {},
  { lookBackground: "secondary-300" },
  { lookBackground: "[#eeeeee]/60" },
  { lookBackground: "[#111111]/90" },
  { lookBackground: "base-200/50" },
  { lookBackground: "secondary/20" },
  { lookBackground: "primary", ...gradient("accent/20", "primary/50") },
];
const ELEMENTS_HOVERED = [undefined, "primary/10"];

/** Text colours chosen on a section, each of which a Button in it doesn't have. */
const NOT_PAIRED = "primary-600";
const CHOSEN = [undefined, NOT_PAIRED, "[#ffffff]"];
const CHOSEN_CLASS = `text-${NOT_PAIRED}!`;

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

/** The classes in `names` that count on `device`, without the widths they're for. */
function onDevice(names: readonly string[], device: Breakpoint): string[] {
  const range = /^(?:(max-md|max-lg|md|lg):)?(?:(max-lg):)?/;
  const at = DEVICES.indexOf(device);
  const counts = { "max-md": at < 1, "max-lg": at < 2, md: at > 0, lg: at > 1 } as const;
  return names
    .filter((name) =>
      (range.exec(name)?.slice(1) ?? []).every(
        (each) => each === undefined || counts[each as keyof typeof counts],
      ),
    )
    .map((name) => name.replace(range, ""));
}

/** What of a page is hovered in `state`, for `item` in it. */
const hoveredIn =
  (state: State, item: Element): IsHovered =>
  (each) =>
    state === "hovered" || (state === "round" && !item.contains(each));
type IsHovered = (each: Element) => boolean;

/** The variants that count on `element` while what `isHovered` says is, the strongest first. */
function variantsOn(element: Element, isHovered: IsHovered): readonly string[] {
  let [hovered, all] = [0, 0];
  for (let up = element.parentElement; up !== null; up = up.parentElement) {
    if (!hasHoverColour(up)) continue;
    all += 1;
    if (isHovered(up)) hovered += 1;
  }
  const partly = ["wf-partly-hovered-2:", "wf-partly-hovered-1:"].slice(-hovered || 2);
  return [
    ...(isHovered(element) ? ["hover:"] : []),
    ...(hovered > 0 && hovered === all ? ["wf-round-hovered:"] : []),
    ...(hovered > 0 && hovered < all ? partly : []),
    "",
  ];
}

/**
 * The colour `element`'s text has on `device` while what `isHovered` says is, by its classes and those
 * of what it's in; `none` where they give it none, or give it the one chosen ({@link CHOSEN_CLASS}),
 * which wins over a layout's own on the same element.
 */
function shownText(
  element: Element,
  isHovered: IsHovered,
  device: Breakpoint = "desktop",
  none = "base-content",
): string {
  for (let each: Element | null = element; each !== null; each = each.parentElement) {
    const before = variantsOn(each, isHovered);
    if (each.classList.contains(CHOSEN_CLASS)) return none;
    // One that's marked to win does, over a layout's own.
    const names = onDevice(each.className.split(/\s+/), device).sort(
      (one, other) => Number(other.endsWith("!")) - Number(one.endsWith("!")),
    );
    for (const variant of before) {
      const found = names
        .filter((name) => name.startsWith(variant))
        .map((name) => name.slice(variant.length))
        .map((name) =>
          /^text-(?:\(--wf-(on-[\w-]+)\)|([a-z]+(?:-\d+)?-content|inherit|primary))!?$/.exec(name),
        )
        .find((match) => match !== null);
      const text = found?.[1] ?? found?.[2];
      if (text === "inherit") break;
      if (text !== undefined) return text;
    }
  }
  return none;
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

/** The Texts with {@link LOOKS} that a page is drawn with, each one's label on `device`. */
const textOf = (page: ReturnType<typeof drawnPage>, at: number) => {
  const item = page.getElementById(`e${at}`);
  const label = item && [...item.querySelectorAll("*"), item].find((e) => e.children.length === 0);
  if (!item || !label) throw new Error(`No element ${at}`);
  return { item, label };
};
const textsWith = (looks: readonly Readonly<Record<string, unknown>>[]) =>
  looks.map((look, at) =>
    siteNode("Text", { id: `e${at}`, advanced: { anchorId: `e${at}` }, ...look }),
  );

const SECTION_LOOKS = SECTIONS.flatMap((look) => SECTIONS_HOVERED.map((c) => withHover(look, c)));
const inPalettes = <T>(give: (palette: "colors" | "inverse", colors: string) => T[]): T[] => [
  ...give("colors", "default"),
  ...give("inverse", "inverse"),
];

/**
 * The texts of combinations that {@link sweep} has too, drawn another way that changes none of them,
 * by its names: in Columns with no colours of their own, and with other colours on each other device.
 */
export function sameTexts(): { readonly name: string; readonly text: Placed["text"] }[] {
  const nameOf = (palette: string, section: Look, look: Look) =>
    `${palette}, ${named(section)} > Text ${named(look)}`;
  const boxed = inPalettes((palette, colors) =>
    SECTION_LOOKS.flatMap((section) => {
      const page = inSection(section, colors, textsWith(LOOKS), {});
      return LOOKS.map((look, at) => {
        const { item, label } = textOf(page, at);
        return {
          name: nameOf(palette, section, look),
          text: inEach((state) => shownText(label, hoveredIn(state, item))),
        };
      });
    }),
  );
  const nth = (looks: readonly Look[], at: number) => looks[at % looks.length] ?? {};
  // Each with none on some devices and colours on others, as `SECTIONS` and `ELEMENTS` begin with none.
  const sections = (at: number, device: number) => nth(SECTION_LOOKS, at + device * 7);
  const elements = (at: number, device: number) => nth(LOOKS, at + device * 5);
  const perDevice = (on: (device: number) => Look) => {
    const looks = DEVICES.map((_, device) => on(device));
    const fields = new Set(looks.flatMap((look) => Object.keys(look)));
    return Object.fromEntries(
      [...fields].map((field) => {
        const [mobile, tablet, desktop] = looks.map((look) => look[field] ?? "default");
        return [field, { $responsive: { mobile, tablet, desktop } }];
      }),
    );
  };
  const devices = inPalettes((palette, colors) =>
    SECTION_LOOKS.flatMap((_, s) => {
      const page = drawnPage([
        siteNode("Section", {
          id: "s",
          colors,
          ...perDevice((device) => sections(s, device)),
          content: textsWith(LOOKS.map((_look, at) => perDevice((d) => elements(at, d)))),
        }),
      ]);
      return LOOKS.flatMap((_look, at) => {
        const { item, label } = textOf(page, at);
        return DEVICES.map((device, d) => ({
          name: nameOf(palette, sections(s, d), elements(at, d)),
          text: inEach((state) => shownText(label, hoveredIn(state, item), device)),
        }));
      });
    }),
  );
  return [...boxed, ...devices];
}

/**
 * What gives a text another colour than the one chosen on its section, which nothing may: straight in
 * it, in Columns with no colours, and on a band or an overlay of its layout's own (#3076): a Hero's,
 * with a picture edge to edge, inset or none, an Announcement bar's, a Call to action's and any
 * section's over its picture.
 */
export function notAsChosen(): string[] {
  const COLOR = { lookColor: NOT_PAIRED };
  const wrong: string[] = [];
  const read = (where: string, label: Element, item: Element) => {
    const text = inEach((state) => shownText(label, hoveredIn(state, item), "desktop", "chosen"));
    if (
      !sameJson(
        text,
        inEach(() => "chosen"),
      )
    )
      wrong.push(`${where}: ${JSON.stringify(text)}`);
  };
  inPalettes((palette, colors) => {
    for (const section of SECTION_LOOKS) {
      for (const box of [undefined, {}]) {
        const page = inSection({ ...section, ...COLOR }, colors, textsWith(LOOKS), box);
        for (const [at, look] of LOOKS.entries()) {
          const { item, label } = textOf(page, at);
          read(`${palette}, ${named(section)} > ${named(look)}`, label, item);
        }
      }
    }
    for (const overlay of [{ overlayColor: "neutral" }, { overlayColor: "base", overlay: "80" }]) {
      for (const hero of HEROES.flatMap((look) => [look, { ...look, lookHoverColor: "accent" }])) {
        for (const picture of [{}, IMAGE, { ...IMAGE, imageFit: "inset" }]) {
          const { root, text } = heroOf({ colors, ...hero, ...overlay, ...picture, ...COLOR });
          read(`${palette}, Hero ${named({ ...hero, ...overlay, ...picture })}`, text, root);
        }
      }
      const pictured = { backgroundImage: { mediaId: "photo" }, ...overlay };
      for (const [type, props] of [
        ["AnnouncementBar", {}],
        ["AnnouncementBar", pictured],
        ["CallToAction", { variant: "banner" }],
        ["CallToAction", { variant: "banner", ...pictured }],
        ["TextSection", pictured],
      ] as const) {
        const { root, text } = lineIn(type, { colors, ...props, ...COLOR });
        read(`${palette}, ${type} ${JSON.stringify(props)}`, text, root);
      }
    }
    return [];
  });
  return wrong;
}

const IMAGE = { image: { mediaId: "photo" } } as const;

/** A Hero with **Image behind the text**, with no image unless it's given, and its line of text. */
const heroOf = (props: Props) => lineIn("Hero", { variant: "background", ...props });

type Props = Readonly<Record<string, unknown>>;

/** A section of `type`, and its line of text. */
function lineIn(type: string, props: Props) {
  const page = drawnPage([siteNode(type, { id: "h", text: "A line of text", ...props })]);
  const root = page.querySelector("section");
  const text = [...page.querySelectorAll("*")].find(
    (each) => each.children.length === 0 && each.textContent === "A line of text",
  );
  if (root === null || text === undefined) throw new Error(`No text in the ${type}`);
  return { root, text };
}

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
          text: inEach((state) => shownText(label ?? item, hoveredIn(state, item))),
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
        const { root, text } = heroOf({ colors, ...hero, ...overlay });
        const on = overlay.overlayColor === "neutral" ? "neutral/60" : "base-100/80";
        found.push({
          name: `${palette}, Hero ${named(hero)} under ${on}`,
          palette,
          text: inEach((state) => shownText(text, hoveredIn(state, root))),
          ground: inEach(() => ({ on, behind: laid(hero, under, false) })),
        });
      }
    }
  }
  // A band that a section's layout draws, whose text isn't the page's: an Announcement bar's.
  for (const look of SECTION_LOOKS) {
    const page = drawnPage([
      siteNode("AnnouncementBar", { id: "bar", text: "Open late", ...look }),
    ]);
    const root = page.querySelector("section");
    const text = page.querySelector("p");
    if (root === null || text === null) throw new Error("No Announcement bar");
    const covered = look.lookBackground !== undefined;
    found.push({
      name: `colors, Announcement bar ${named(look)}`,
      palette: "colors",
      text: inEach((state) => shownText(text, hoveredIn(state, root))),
      ground: inEach((state) => {
        const isHovered = state === "hovered" && look.lookHoverColor !== undefined;
        return laid(look, { on: covered || isHovered ? "base-100" : "neutral" }, isHovered);
      }),
    });
  }
  return found;
}

/** A Text, an Icon and a filled Button, each with {@link INSIDE}'s looks. */
const KINDS = ["Text", "Icon", "Button"] as const;
const INSIDE: readonly Look[] = [
  {},
  { lookBackground: "secondary/20" },
  { lookBackground: "secondary-300" },
  { lookBackground: "[#111111]/90" },
  { lookBackground: "base-200/50" },
  { lookBackground: "primary" },
];

/** An item in boxes that each have a colour for when they're hovered, with the outermost ones hovered. */
type Nested = Pick<Placed, "name" | "palette"> & {
  readonly kind: (typeof KINDS)[number];
  /** How many of them are hovered, and how many there are. */
  readonly hovered: number;
  readonly of: number;
  readonly text: string;
  /** A button's edge, as its class gives it; "" for none. */
  readonly edge: string;
  readonly ground: Ground;
};

/**
 * Items in two and three boxes, the outermost a section, that each have a colour for when they're
 * hovered (#3078): with none of them hovered, the section alone, and so on to all of them.
 */
export function nestedHovers(): Nested[] {
  const box = (...[background, hovered]: readonly [string | undefined, string]): Look => ({
    ...(background === undefined ? {} : { lookBackground: background }),
    lookHoverColor: hovered,
  });
  const sections = [undefined, "primary", "primary/20", "neutral"].flatMap((background) =>
    ["primary", "primary-800/80", "primary/10", "base-100"].map((each) => box(background, each)),
  );
  const boxes = [
    [box(undefined, "accent/20")],
    [box("accent/20", "accent-800/80")],
    [box("secondary-300", "base-200")],
    [box(undefined, "accent/20"), box(undefined, "secondary/20")],
    [box("[#eeeeee]/60", "primary"), box("accent/20", "neutral")],
  ];
  return inPalettes((palette, colors) =>
    sections.flatMap((section) =>
      boxes.flatMap((inner) => {
        const looks = [section, ...inner];
        return nestedIn(palette, colors, looks);
      }),
    ),
  );
}

/** The page of {@link nestedHovers} with boxes in `looks`, read with each number of them hovered. */
export function nestedIn(
  palette: "colors" | "inverse",
  colors: string,
  looks: readonly Look[],
): Nested[] {
  const items = KINDS.flatMap((kind) =>
    INSIDE.map((look, at) =>
      siteNode(kind, {
        id: `${kind.toLowerCase()}${at}`,
        advanced: { anchorId: `${kind.toLowerCase()}${at}` },
        ...(kind === "Icon" ? { icon: "star" } : {}),
        ...(kind === "Button"
          ? { label: "Book", style: "primary", link: { kind: "url", href: "https://example.com/" } }
          : {}),
        ...look,
      }),
    ),
  );
  const [section = {}, ...inner] = looks;
  const content = inner.reduceRight<readonly NodeDoc[]>(
    (within, look, at) => [
      siteNode("Columns", {
        id: `box${at}`,
        ...look,
        columns: [siteNode("Column", { id: `column${at}`, content: within })],
      }),
    ],
    items,
  );
  const page = drawnPage([siteNode("Section", { id: "s", colors, ...section, content })]);
  const under = palette === "inverse" ? "otherPalette" : ({ on: "base-100" } as const);
  return KINDS.flatMap((kind) =>
    INSIDE.flatMap((look, at) => {
      const item = page.getElementById(`${kind.toLowerCase()}${at}`);
      const all = item === null ? [] : [item, ...item.querySelectorAll("*")];
      const drawn = all.find((each) =>
        kind === "Text"
          ? each.children.length === 0
          : kind === "Icon"
            ? each.tagName.toLowerCase() === "svg"
            : each.classList.contains("btn"),
      );
      if (drawn === undefined) throw new Error(`No ${kind} ${at}`);
      const holders: Element[] = [];
      for (let up = drawn.parentElement; up !== null; up = up.parentElement) {
        if (hasHoverColour(up)) holders.unshift(up);
      }
      if (holders.length !== looks.length) throw new Error(`${holders.length} hover colours`);
      return Array.from({ length: looks.length + 1 }, (_, hovered): Nested => {
        const last = holders[hovered - 1];
        const isHovered = (each: Element) => last !== undefined && each.contains(last);
        let ground: Ground | undefined;
        for (const [index, each] of looks.entries()) {
          ground = laid(each, ground ?? under, index < hovered);
        }
        return {
          name: `${palette}, ${looks.map(named).join(" > ")} > ${kind} ${named(look)}`,
          palette,
          kind,
          hovered,
          of: looks.length,
          text: shownText(drawn, isHovered),
          edge: edgeOf(drawn, isHovered),
          ground: laid(look, ground ?? { on: "base-100" }, false),
        };
      });
    }),
  );
}

/** The edge a button has while what `isHovered` says is, by its classes; "" for none. */
function edgeOf(button: Element, isHovered: IsHovered): string {
  const names = button.className.split(/\s+/);
  for (const variant of variantsOn(button, isHovered)) {
    const found = names.find((name) => name.startsWith(`${variant}[--wf-edge:`));
    if (found !== undefined) return found.slice(variant.length).replace("[--wf-edge:initial]", "");
  }
  return "";
}
