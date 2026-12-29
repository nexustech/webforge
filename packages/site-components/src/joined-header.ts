import type { Breakpoint, Ground, NodeDoc } from "@webforge/model";
import { appearanceColourClasses, byDevices } from "./appearance.js";
import { sectionTextColour } from "./background.js";
import { textAroundKey } from "./box-text.js";
import type { ComponentLibrary } from "./component-def.js";
import { withLook } from "./looks.js";
import type { DarkGrounds, JoinedHeader, RenderContext } from "./schema.js";
import { sectionGroundOf } from "./section-ground.js";
import { HEADER, isShown, shownHeaderIn } from "./shown-header.js";
import { drawnInSection, eachDevice } from "./text-around.js";

/**
 * The page's Header joined to its first section (HH-1), from the Header it shows (`header`, the
 * page's Header region: empty where Page Settings hide it) and its `content`: where the Header's
 * **Background** is *The first section's* and the page has a section shown. That's the first shown
 * after the Header, where the canvas draws a Blog's design between it and a post (6.10a), else the
 * content's first, unless it draws on the page's own colours, where the Header keeps its band, as
 * it looks the same. The section's colours
 * (its reversed ones, 2.4) and the classes that set its text colour come with it, as the section
 * draws them: the person's Colour (Appearance, per device), else the one that goes with their
 * Background (#2974), else its frame's for its layout or its background image's overlay. And the colours it sits on (HH-2), for the logo it shows. The export's
 * pages and the canvas both take it from here.
 */
export function joinedHeaderOf(
  regions: { readonly header: readonly NodeDoc[]; readonly content: readonly NodeDoc[] },
  library: ComponentLibrary,
  looks?: RenderContext["looks"],
): JoinedHeader | undefined {
  const at = shownHeaderIn(regions.header);
  const header = regions.header[at];
  if (header === undefined) return undefined;
  const headerDef = library.components[HEADER];
  const background =
    withLook(header.props, HEADER, looks).background ?? headerDef?.defaults?.background;
  if (background !== "section") return undefined;
  const first = regions.header.slice(at + 1).find(isShown) ?? regions.content.find(isShown);
  const def = first === undefined ? undefined : library.components[first.type];
  if (first === undefined || def === undefined || typeof first.props.id !== "string") {
    return undefined;
  }
  const values: Readonly<Record<string, unknown>> = {
    ...def.defaults,
    ...withLook(first.props, first.type, looks),
  };
  const { inverse, ground, pageColoured } = sectionGroundOf(def, values);
  // On the page's own colours the Header looks as it does with its own background: it keeps it.
  if (pageColoured) return undefined;
  const text = def.sectionText?.(values);
  // At its top edge, where the Header is, and at rest: it isn't hovered with the section.
  const atRest = { ...values, lookHoverColor: undefined };
  const on = (device: Breakpoint) =>
    drawnInSection(def, atRest, { ground, text }, device, { atEdge: true });
  const drawn = sectionTextColour(text, values);
  const classes = [
    drawn === undefined ? "" : `text-${drawn}`,
    byDevices((device) => on(device).rest),
    appearanceColourClasses(values),
  ].filter((part) => part !== "");
  const around = eachDevice((device) => on(device).inside);
  return {
    section: first.props.id,
    inverse,
    text: classes.join(" "),
    around: textAroundKey(around),
    grounds: [...new Set(Object.values(around).flatMap(({ rest }) => coloursIn(rest)))],
  };
}

/** What stands for the page in the other palette's colours, among {@link JoinedHeader.grounds}. */
const OTHER_PAGE = "otherPalette";

/**
 * The colours a joined Header sits on (HH-2), from the top layer down: a picture's overlay, whose
 * colour the text takes too (a photo's own colours can't be known); else all that's seen there. A
 * colour at an opacity shows what's under it, so that counts too: a faint tint of a dark colour on a
 * light section isn't dark, nor is one on a Reversed section, which shows the page.
 */
function coloursIn({ on, to, behind }: Ground): readonly string[] {
  const own = to === undefined ? [on] : [on, to];
  if (behind === undefined) return own;
  if (behind === "picture") return own.map((colour) => colour.replace(/\/.*/, ""));
  return [...own, ...(behind === OTHER_PAGE ? [OTHER_PAGE] : coloursIn(behind))];
}

/**
 * Whether every one of `grounds` is dark (HH-2): one of the theme's dark colours, `dark`, in its
 * reversed colours where `inverse` is set. A colour at an opacity counts as the colour: `grounds`
 * lists what's under it too. None is dark without `dark`, or without a ground.
 */
export function onDarkGround(
  grounds: readonly string[],
  inverse: boolean,
  dark: DarkGrounds | undefined,
): boolean {
  if (dark === undefined || grounds.length === 0) return false;
  const [colours, others] = inverse ? [dark.inverse, dark.colors] : [dark.colors, dark.inverse];
  return grounds.every((ground) =>
    ground === OTHER_PAGE
      ? others.includes("base-100")
      : colours.includes(ground.split("/")[0] ?? ground),
  );
}

/**
 * The id of the page's first section where it fills the window's height (`fillsWindow`, a Hero at
 * _Whole screen_, HH-4) under a Header with its own band: shown, not joined to it (that's
 * {@link joinedHeaderOf}'s). Its height then leaves the Header's room, which the Header gives the
 * page. With no Header shown, the same under an Announcement bar alone (#1489). The export's pages
 * and the canvas both take it from here.
 */
export function belowHeaderOf(
  regions: { readonly header: readonly NodeDoc[]; readonly content: readonly NodeDoc[] },
  library: ComponentLibrary,
  looks?: RenderContext["looks"],
): string | undefined {
  const at = shownHeaderIn(regions.header);
  // Nothing above the page's first section: it keeps the whole window.
  if (at < 0 && !regions.header.some(isShown)) return undefined;
  if (joinedHeaderOf(regions, library, looks) !== undefined) return undefined;
  const after = at < 0 ? undefined : regions.header.slice(at + 1).find(isShown);
  const first = after ?? regions.content.find(isShown);
  const def = first === undefined ? undefined : library.components[first.type];
  if (first === undefined || def?.fillsWindow === undefined || typeof first.props.id !== "string") {
    return undefined;
  }
  const values = { ...def.defaults, ...withLook(first.props, first.type, looks) };
  return def.fillsWindow(values) ? first.props.id : undefined;
}
