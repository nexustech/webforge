import { type Breakpoint, LINKS_AS_TEXT_CLASS } from "@webforge/model";
import { appearanceClassGroups, byDevices, type ClassGroup } from "./appearance.js";
import { hoverColourOn } from "./background-values.js";
import {
  type Asks,
  askedAtRest,
  askedBy,
  drawnOn,
  inkOf,
  onEveryDevice,
  PAGE_TEXT,
  type TextsAround,
  type Values,
} from "./text-around.js";

// The text's colour on a Background someone chose (#2974): the one the theme pairs with it, unless a
// Text colour was chosen too. A shade, a colour of the person's own and a gradient have no pair: the
// theme's CSS works theirs out (`textOnGround` in `@webforge/themes`), and it's named here. Only on
// a solid one: what shows through a see-through one can be anything (a picture, the page behind a
// Reversed section, another Background), so its text is as it would be without that working out.

/** Whether text on a colour that asks `asks` is another than the page's: it's no page surface. */
const isBand = (asks: Asks | undefined) =>
  inkOf(asks, "page", "base-content")?.colour === "background";

/**
 * The classes that make an item's text, and the links in it, readable on its own Background, by the
 * field that asks for them; none without a Background or a colour when hovered. They're marked to
 * win, as a Text colour is, over the colour its section's frame gives it. Links take the text's
 * colour whoever chose it, as Brand can't be read for sure on Brand or beside it.
 */
function textOnBackgroundGroups(
  values: Values,
  around: TextsAround = PAGE_TEXT,
): readonly ClassGroup[] {
  const on = (device: Breakpoint) => drawnOn(values, around[device], device);
  const links = (asks: (device: Breakpoint) => Asks | undefined, name: string) =>
    byDevices((device) => (isBand(asks(device)) ? name : ""));
  return [
    { field: "lookBackground", classes: byDevices((device) => on(device).rest) },
    {
      field: "lookBackground",
      classes: links((device) => askedAtRest(values, device), LINKS_AS_TEXT_CLASS),
    },
    { field: "lookHoverColor", classes: byDevices((device) => on(device).hovered) },
    {
      field: "lookHoverColor",
      classes: links(
        (device) => askedBy(hoverColourOn(values, device)),
        `hover:${LINKS_AS_TEXT_CLASS}`,
      ),
    },
  ]
    .filter(({ classes }) => classes !== "")
    .map((group) => ({ ...group, byPlace: true }));
}

/** Text round an item on a Background it follows, which one on a see-through colour goes back from. */
const ON_BACKGROUND = onEveryDevice({ ...PAGE_TEXT.desktop, colour: "background" });

/**
 * Each class an item's Appearance gives it, by the control that set it, for the CSS tab (3.14) and
 * *Move this look to CSS* (CT-8): {@link appearanceClassGroups}, then the text's on its Background,
 * a group of its own under the same field. From the item's values alone, so one it doesn't draw
 * where it is (over a picture, under a chosen Text colour, or for a see-through Background only on
 * another one) is here too: both leave those out.
 */
export function itemClassGroups(values: Values): readonly ClassGroup[] {
  const onPage = textOnBackgroundGroups(values);
  const onAnother = textOnBackgroundGroups(values, ON_BACKGROUND).filter(
    ({ classes }) => !onPage.some((group) => group.classes === classes),
  );
  return [...appearanceClassGroups(values), ...onPage, ...onAnother];
}

/**
 * {@link textOnBackgroundGroups}' classes, joined: "" for none. Without the `links`' for an item
 * that holds no running text (a Button, an Icon).
 */
export const textOnBackgroundClasses = (
  values: Values,
  around?: TextsAround,
  links = true,
): string =>
  textOnBackgroundGroups(values, around)
    .filter(({ classes }) => links || !classes.includes(LINKS_AS_TEXT_CLASS))
    .map(({ classes }) => classes)
    .join(" ");

/**
 * The text's class alone, at rest: what a Header joined to a section takes of it (HH-1). It has no
 * links in running text, and isn't hovered with the section.
 */
export const textOnBackgroundAtRest = (values: Values): string =>
  byDevices((device) => drawnOn(values, PAGE_TEXT[device], device).rest);
