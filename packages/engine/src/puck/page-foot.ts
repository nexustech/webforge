import type { LayoutDoc, NodeDoc } from "@webforge/model";
import {
  ABOVE_THE_HEADER,
  BELOW_THE_FOOTER,
  type ComponentLibrary,
  keepsFlow,
  type SpareHeight,
  spareHeightOf,
  withoutUndrawn,
} from "@webforge/site-components";
import { COMPONENT, componentSelector, ROOT_DROP_ZONE } from "./puck-dom.js";
import type { CanvasParts } from "./render-context-sources.js";
import { ensureStyle } from "./styles.js";
import { OPTION_ATTRIBUTES } from "./view-attributes.js";
import { EXTRA_SPACE } from "./view-options.js";

/** Marks the `<style>` element that holds {@link pageFootCss} in the canvas document. */
const PAGE_FOOT_ATTRIBUTE = "data-webforge-page-foot";

/**
 * The room, in the page's pixels, kept free below what the canvas draws after the Footer: its
 * floating + and grips sit just past its lower edge, 27 px on screen, so 108 at 25% zoom.
 */
const ROOM_BELOW_THE_LAST = 128;

/**
 * The canvas's CSS for a page shorter than the window (#2809), as the export's page template and
 * `RenderContext.spareHeight`'s classes lay it out: at least as tall as a visitor's window
 * (`--wf-viewport-h`, never `vh`, which here is the page's own height and would keep growing), with
 * the Footer at its foot.
 * The page's drop zone is the column, and each section is in a wrapper of Puck's, so it's the
 * wrapper that moves down or grows, the section filling it. `moved` is the section that takes the
 * space, or the Footer where none does. *Extra space at the bottom* goes below the window's height.
 * `endsBelowFooter`: Contact buttons, which only the canvas draws in the page's flow, follow the
 * Footer. The page then ends {@link ROOM_BELOW_THE_LAST} above the window's foot, or their + and
 * grips would have nowhere to go but over their hint.
 */
export function pageFootCss(moved: SpareHeight | undefined, endsBelowFooter = false): string {
  if (moved === undefined) return "";
  const height = "var(--wf-viewport-h, 100vh)";
  const wrapper = `${ROOT_DROP_ZONE} > ${COMPONENT}${componentSelector(moved.section)}`;
  const takesSpace = moved.grows
    ? `${wrapper} {
  display: flex;
  flex-direction: column;
  flex-grow: 1;
}
${wrapper} > * {
  flex-grow: 1;
  align-content: center;
}`
    : `${wrapper} {
  margin-top: auto;
}`;
  return `
body ${ROOT_DROP_ZONE} {
  display: flex;
  flex-direction: column;
  height: auto;
  min-height: ${endsBelowFooter ? `calc(${height} - ${ROOM_BELOW_THE_LAST}px)` : height};
}
[${OPTION_ATTRIBUTES.extraBottomSpace}] body ${ROOT_DROP_ZONE} {
  min-height: calc(${height} + ${EXTRA_SPACE}px);
}
${takesSpace}
`;
}

/** Shows `css`, {@link pageFootCss}'s, in the canvas `document`; "" for a page left as it falls. */
export function applyPageFootCss(document: Document, css: string): void {
  ensureStyle(document, PAGE_FOOT_ATTRIBUTE, css);
}

/** The Footer's type, in the site's layout (C5). */
const FOOTER = "Footer";

/**
 * The types a page's Header and Footer regions hold, on every page. Not Contact buttons, which
 * `spareHeightOf` passes over.
 */
const AROUND_THE_PAGE: ReadonlySet<string> = new Set([...ABOVE_THE_HEADER, "Header", FOOTER]);

/**
 * {@link pageFootCss} for the page the canvas shows, `composed`, its Header and Footer from
 * `layout`: the section that takes a short page's spare height, as in the export, or else the
 * Footer, which the export's page template keeps at the window's foot. "" for a page with no
 * sections, or whose margins need it as it falls ({@link keepsFlow}).
 */
export function pageFootOf(
  composed: readonly NodeDoc[],
  layout: LayoutDoc,
  library: ComponentLibrary,
  parts: CanvasParts,
): string {
  // With a Blog's design round a post, which the layout holds and is the page's own (6.10a).
  const own = composed.filter((node) => !AROUND_THE_PAGE.has(node.type));
  // A build leaves out one of the site's own components with nothing to show (C5, #2163).
  const content = withoutUndrawn(own, library, parts.drawing);
  if (content.every((node) => BELOW_THE_FOOTER.has(node.type))) return "";
  const page = { content, header: layout.header, footer: layout.footer };
  const spare = spareHeightOf(page, library, parts);
  if (spare === undefined && keepsFlow(page, library, parts)) return "";
  const footer = layout.footer.find((node) => node.type === FOOTER && node.props.hidden !== true);
  const end = composed.findLast((node) => node.props.hidden !== true);
  return pageFootCss(
    spare ?? (footer === undefined ? undefined : { section: footer.props.id, grows: false }),
    BELOW_THE_FOOTER.has(end?.type ?? ""),
  );
}
