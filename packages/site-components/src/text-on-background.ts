import { type Breakpoint, LINKS_AS_TEXT_CLASS, type NodeDoc } from "@webforge/model";
import { appearanceClassGroups, byDevices, type ClassGroup } from "./appearance.js";
import {
  type Drawn,
  drawnDownTo,
  drawnInSection,
  drawnOn,
  PAGE_TEXT,
  type PlaceFacts,
  type TextsAround,
  type Values,
} from "./text-around.js";

// The text's colour on a Background someone chose (#2974): the one the theme pairs with it, unless a
// Text colour was chosen too. A shade, a colour of the person's own and a gradient have no pair, and
// on a see-through colour the pair may not be readable (#3017): the theme's CSS works theirs out
// (`textOnGround` in `@webforge/themes`), and it's named here. Over a picture, where what shows
// through can't be known, the text is as it would be without that working out.

/**
 * The classes that make an item's text, and the links in it, readable on its own Background, by the
 * field that asks for them; none without a Background or a colour when hovered. They're marked to
 * win, as a Text colour is, over the colour its section's frame gives it. Links take the text's
 * colour whoever chose it, as Brand can't be read for sure on Brand or beside it.
 */
function groupsOf(on: (device: Breakpoint) => Drawn): readonly ClassGroup[] {
  const drawn = { mobile: on("mobile"), tablet: on("tablet"), desktop: on("desktop") };
  const links = (has: (drawn: Drawn) => boolean, name: string) =>
    byDevices((device) => (has(drawn[device]) ? name : ""));
  return [
    { field: "lookBackground", classes: byDevices((device) => drawn[device].rest) },
    { field: "lookBackground", classes: links((each) => each.links.rest, LINKS_AS_TEXT_CLASS) },
    { field: "lookHoverColor", classes: byDevices((device) => drawn[device].hovered) },
    {
      field: "lookHoverColor",
      classes: links((each) => each.links.hovered, `hover:${LINKS_AS_TEXT_CLASS}`),
    },
  ]
    .filter(({ classes }) => classes !== "")
    .map((group) => ({ ...group, byPlace: true }));
}

/** The classes of {@link groupsOf}, joined: "" for none. */
const joined = (groups: readonly ClassGroup[]) => groups.map(({ classes }) => classes).join(" ");

/**
 * Each class the last of `nodes` has from its Appearance, by the control that set it, for the CSS tab
 * (3.14) and *Move this look to CSS* (CT-8): {@link appearanceClassGroups}, then the text's on its
 * Background, a group of its own under the same field, as it's drawn where the item is. `nodes` run
 * from its section down to it, as `textDownTo` takes them.
 */
export function itemClassGroups(
  nodes: readonly NodeDoc[],
  facts: PlaceFacts,
): readonly ClassGroup[] {
  const item = nodes.at(-1);
  if (item === undefined) return [];
  return [
    ...appearanceClassGroups(facts.valuesOf(item)),
    ...groupsOf((device) => drawnDownTo(nodes, facts, device)),
  ];
}

/**
 * The classes for an element's text on its own Background, with `around` it: "" for none. Without
 * the `links`' for an item that holds no running text (a Button, an Icon).
 */
export const textOnBackgroundClasses = (
  values: Values,
  around: TextsAround = PAGE_TEXT,
  links = true,
): string =>
  joined(
    groupsOf((device) => drawnOn(values, around[device], device)).filter(
      ({ classes }) => links || !classes.includes(LINKS_AS_TEXT_CLASS),
    ),
  );

type Section = Parameters<typeof drawnInSection>;

/** The same for a section's text, and for a Hero's with no picture under its overlay (#3017). */
export const sectionTextClasses = (
  component: Section[0],
  values: Section[1],
  frame: Section[2],
): string => joined(groupsOf((device) => drawnInSection(component, values, frame, device)));
