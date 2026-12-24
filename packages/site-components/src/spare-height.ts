import { type NodeDoc, resolveResponsive, responsiveBoxOf } from "@webforge/model";
import { BELOW_THE_FOOTER } from "./catalogue/contact-buttons.js";
import type { ComponentLibrary } from "./component-def.js";
import { withLook } from "./looks.js";
import { DEVICES } from "./responsive-classes.js";
import type { RenderContext, SpareHeight } from "./schema.js";
import { sectionGroundOf } from "./section-ground.js";
import { isShown } from "./shown-header.js";
import { drawableIn } from "./stored-component.js";

/** The sizes a section's Space outside has on `side`, one for each device that sets it. */
function marginsOn(values: Readonly<Record<string, unknown>>, side: "top" | "bottom") {
  const stored = responsiveBoxOf(values.margin);
  return DEVICES.flatMap((device) => resolveResponsive(stored, device)[side] ?? []);
}

/** Whether any of `sizes` leaves space. */
const leavesSpace = (sizes: readonly (string | number)[]) =>
  sizes.some((size) => size !== "none" && size !== 0);

/** Whether `css`, the site's own `custom.css`, sets margins (`RenderContext.ownMargins`). */
export const setsMargins = (css: string | undefined): boolean => /margin/i.test(css ?? "");

/** What {@link spareHeightOf} reads of the site besides the page. */
type SpareHeightContext = Pick<RenderContext, "looks" | "striped" | "ownMargins">;

/**
 * Whether the page's sections must stay as they fall, never in the column that moves a short
 * page's spare height (#2809), which margins work otherwise in. Two sections that follow each
 * other with Space outside between them share the larger one; in a column they'd have both. And
 * margins of the person's own CSS may be `auto`, which centres a section, but in a column shrinks
 * it to its content too.
 */
export function keepsFlow(
  content: readonly NodeDoc[],
  library: ComponentLibrary,
  { looks, ownMargins }: SpareHeightContext,
): boolean {
  if (ownMargins === true) return true;
  const sections = sectionsOf(content, library, looks);
  return sections.some(
    ({ values }, at) =>
      leavesSpace(marginsOn(values, "top")) &&
      leavesSpace(marginsOn(sections[at - 1]?.values ?? {}, "bottom")),
  );
}

/**
 * The sections of `content` a page draws in its flow, top to bottom, with the values they're drawn
 * with. Contact buttons on a page of their own (one with no Footer) sit at the screen's corner, so
 * they're left out, but count for the theme's stripes, as `at` does.
 */
function sectionsOf(
  content: readonly NodeDoc[],
  library: ComponentLibrary,
  looks: RenderContext["looks"],
) {
  return content
    .filter((node) => isShown(node) && drawableIn(library, node.type))
    .flatMap((node, at) => {
      const def = library.components[node.type];
      if (def === undefined || BELOW_THE_FOOTER.has(node.type)) return [];
      const values: Readonly<Record<string, unknown>> = {
        ...def.defaults,
        ...withLook(node.props, node.type, looks),
      };
      return [{ id: node.props.id, def, values, at }];
    });
}

/**
 * Which section of `content`, a page's own, takes the height left over where the page is shorter
 * than the window (#2809), so the Footer at the window's foot follows a coloured last section with
 * no strip of the page's colour between them. The coloured sections the page ends in move down
 * together, by the first of them, and the space goes above them; a page of only coloured sections
 * has nowhere for it, so its last one grows, its content in the middle.
 *
 * Coloured is anything but the page's own colour (`sectionGroundOf`), a section the theme stripes
 * (`striped`, every second one) included. None where the page ends in its own colour, which the
 * space joins as it is; and none, so a strip stays, where the page can't be a column
 * ({@link keepsFlow}) or the first of the coloured sections has Space outside above it,
 * which moving it would replace. The export's pages and the canvas both take it from here.
 */
export function spareHeightOf(
  content: readonly NodeDoc[],
  library: ComponentLibrary,
  context: SpareHeightContext,
): SpareHeight | undefined {
  const { looks, striped } = context;
  const sections = sectionsOf(content, library, looks);
  const lastPlain = sections.findLastIndex(
    ({ def, values, at }) =>
      sectionGroundOf(def, values).pageColoured && !(striped === true && at % 2 === 1),
  );
  const last = sections.at(-1);
  const first = sections[lastPlain + 1];
  if (last === undefined || first === undefined) return undefined;
  if (keepsFlow(content, library, context)) return undefined;
  if (lastPlain === -1) return { section: last.id, grows: true };
  return marginsOn(first.values, "top").length > 0
    ? undefined
    : { section: first.id, grows: false };
}
