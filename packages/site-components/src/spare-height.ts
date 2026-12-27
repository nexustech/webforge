import {
  type BoxSize,
  boxValueOf,
  childListsOf,
  type NodeDoc,
  ownCodeIn,
  type SiteCode,
  storedAdvancedSchema,
} from "@webforge/model";
import { BELOW_THE_FOOTER } from "./catalogue/contact-buttons.js";
import type { ComponentLibrary } from "./component-def.js";
import { marginClasses } from "./frame.js";
import { onAnyDevice } from "./hidden-fields.js";
import { leftOutBy } from "./left-out.js";
import { withLook } from "./looks.js";
import type { RenderContext, SpareHeight } from "./schema.js";
import { sectionGroundOf } from "./section-ground.js";
import { isShown } from "./shown-header.js";

/** Whether `on` holds for the size a section's `box` (Space inside or outside) has on `side`, on any device. */
const sizeOn = (box: unknown, side: "top" | "bottom", on: (size: BoxSize) => boolean) =>
  onAnyDevice(box, (one) => {
    const size = boxValueOf(one)[side];
    return size !== undefined && on(size);
  });

/** Whether a size leaves no space. */
const isNone = (size: BoxSize) => size === "none" || size === 0;
const leavesSpace = (size: BoxSize) => !isNone(size);

/**
 * What in the site's own code can set a section's margins, or let one through it (no padding): in
 * a style sheet it brings in, which isn't read, as well as in its own words.
 */
const SETS_MARGINS = /margin|padding[\w-]*\s*:\s*0|@import|stylesheet/i;

/** An element's own `style`, which reaches no section: an embed's `style="margin: 0"`. */
const INLINE_STYLE = /\sstyle\s*=\s*(?:"[^"]*"|'[^']*')/gi;

/** Whether `code`, CSS, script or HTML of the site's own, can change its sections' margins. */
const setsMargins = (code: string): boolean => SETS_MARGINS.test(code.replace(INLINE_STYLE, ""));

/** Whether Settings' Custom Code can change the sections' margins (`RenderContext.ownMargins`). */
export const codeSetsMargins = (code: SiteCode | undefined): boolean =>
  code !== undefined && [code.css, code.js, code.head, code.bodyEnd].some(setsMargins);

/**
 * Whether a Custom Code element shown in `nodes`, at any depth, can change the sections' margins:
 * not one in an item a build leaves out, which the canvas has too.
 */
const elementSetsMargins = (nodes: readonly NodeDoc[], library: ComponentLibrary): boolean =>
  nodes.some(
    (node) =>
      isShown(node) &&
      leftOutBy(library.components, node) === undefined &&
      (setsMargins(ownCodeIn(node)?.code ?? "") ||
        childListsOf(node).some(([, children]) => elementSetsMargins(children, library))),
  );

/**
 * A class of the Advanced tab's that works otherwise in a column: a margin (`mx-auto`, `lg:-mt-4`,
 * `[margin:0]`), no padding, which lets one through (`py-0`), or a place in the column, which
 * does nothing outside one (`self-center`, `order-2`).
 */
const COLUMN_CLASS =
  /(?:^|[\s:])(?:-?m(?:[xytbrlse]|b[se])?-|p[ytb]?-(?:0|\[)|(?:self|order|basis|float|inline)-|-order-|(?:grow|shrink|inline|flex-(?:\d|auto|none|initial|\[))(?=[\s-]|$))|margin/;

/** What {@link spareHeightOf} reads of the site besides the page. */
type SpareHeightContext = Pick<RenderContext, "looks" | "striped" | "ownMargins">;

/** The page {@link spareHeightOf} reads: its own content, and the Header and Footer it shows. */
type SpareHeightPage = {
  readonly content: readonly NodeDoc[];
  readonly header?: readonly NodeDoc[];
  readonly footer?: readonly NodeDoc[];
};

/**
 * Whether the page's sections must stay as they fall, never in the column that moves a short
 * page's spare height (#2809), which margins work otherwise in: there two never merge, and `auto`
 * at a section's sides shrinks it to its content. So a page taller than the window looks the same
 * whatever is here, it's kept wherever a margin could be affected:
 *
 * - two sections with Space outside between them, which share the larger one;
 * - a section with no Space inside at its top or bottom, on any device: the margins of what it
 *   holds pass through it, and merge with its neighbour's;
 * - a class of its own that sets either, from the Advanced tab ({@link COLUMN_CLASS});
 * - an element straight on the page, in no section;
 * - the site's own code, in Settings or in a Custom Code element.
 */
export const keepsFlow = (
  page: SpareHeightPage,
  library: ComponentLibrary,
  context: SpareHeightContext,
): boolean =>
  sectionsKeepFlow(sectionsOf(page.content, library, context.looks), page, library, context);

/** {@link keepsFlow}, of `page`'s sections already found. */
const sectionsKeepFlow = (
  sections: ReturnType<typeof sectionsOf>,
  { content, header = [], footer = [] }: SpareHeightPage,
  library: ComponentLibrary,
  { ownMargins }: SpareHeightContext,
): boolean =>
  ownMargins === true ||
  sections.some(
    ({ def, values, className }, at) =>
      def.place !== "section" ||
      sizeOn(values.padding, "top", isNone) ||
      sizeOn(values.padding, "bottom", isNone) ||
      COLUMN_CLASS.test(className) ||
      (sizeOn(values.margin, "top", leavesSpace) &&
        sizeOn(sections[at - 1]?.values.margin, "bottom", leavesSpace)),
  ) ||
  [header, content, footer].some((nodes) => elementSetsMargins(nodes, library));

/** Whether `margin` gives a section a top margin that `mt-auto` would replace, or lose to. */
const holdsTop = (margin: unknown) =>
  marginClasses(margin)
    .split(" ")
    // None on every device: `mt-auto` is written after it, and there's no space to lose.
    .some((name) => /(?:^|:)m[ty]-/.test(name) && !/^m[ty]-(?:0|\[0px\])$/.test(name));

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
    .filter((node) => isShown(node) && leftOutBy(library.components, node) === undefined)
    .flatMap((node, at) => {
      const def = library.components[node.type];
      if (def === undefined || BELOW_THE_FOOTER.has(node.type)) return [];
      const values: Readonly<Record<string, unknown>> = {
        ...def.defaults,
        ...withLook(node.props, node.type, looks),
      };
      const className = storedAdvancedSchema.safeParse(node.props.advanced).data?.className ?? "";
      return [{ id: node.props.id, def, values, className, at }];
    });
}

/**
 * Which section of `page`'s own content takes the height left over where the page is shorter
 * than the window (#2809), so the Footer at the window's foot follows a coloured last section with
 * no strip of the page's colour between them. The coloured sections the page ends in move down
 * together, by the first of them, and the space goes above them; a page of only coloured sections
 * has nowhere for it, so its last one grows, its content in the middle.
 *
 * Coloured is anything but the page's own colour (`sectionGroundOf`), a section the theme stripes
 * (`striped`, every second one) included, and so is one of the site's own components, whose
 * colour only its HTML knows (C5, #2163): but the space goes round it, never in it, where it would
 * show as the page's colour. None where the page ends in its own colour, which the
 * space joins as it is; and none, so a strip stays, where the page can't be a column
 * ({@link keepsFlow}) or the first of the coloured sections has Space outside above it,
 * which moving it would replace. The export's pages and the canvas both take it from here.
 */
export function spareHeightOf(
  page: SpareHeightPage,
  library: ComponentLibrary,
  context: SpareHeightContext,
): SpareHeight | undefined {
  const { looks, striped } = context;
  const sections = sectionsOf(page.content, library, looks);
  const lastPlain = sections.findLastIndex(
    ({ def, values, at }) =>
      def.stored === undefined &&
      sectionGroundOf(def, values).pageColoured &&
      !(striped === true && at % 2 === 1),
  );
  const last = sections.at(-1);
  const first = sections[lastPlain + 1];
  if (last === undefined || first === undefined) return undefined;
  if (sectionsKeepFlow(sections, page, library, context)) return undefined;
  if (lastPlain === -1) {
    return last.def.stored === undefined ? { section: last.id, grows: true } : undefined;
  }
  return holdsTop(first.values.margin) ? undefined : { section: first.id, grows: false };
}
