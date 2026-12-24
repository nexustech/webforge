import type { SpareHeight } from "@webforge/site-components";
import { COMPONENT, componentSelector, ROOT_DROP_ZONE } from "./puck-dom.js";
import { ensureStyle } from "./styles.js";
import { OPTION_ATTRIBUTES } from "./view-attributes.js";
import { EXTRA_SPACE } from "./view-options.js";

/** Marks the `<style>` element that holds {@link pageFootCss} in the canvas document. */
const PAGE_FOOT_ATTRIBUTE = "data-webforge-page-foot";

/**
 * The canvas's CSS for a page shorter than the window (#2809), as the export's page template and
 * `RenderContext.spareHeight`'s classes lay it out: at least as tall as a visitor's window
 * (`--wf-viewport-h`, never `vh`, which here is the page's own height and would keep growing), with
 * the Footer at its foot.
 * The page's drop zone is the column, and each section is in a wrapper of Puck's, so it's the
 * wrapper that moves down or grows, the section filling it. `moved` is the section that takes the
 * space, or the Footer where none does. *Extra space at the bottom* goes below the window's height.
 */
export function pageFootCss(moved: SpareHeight | undefined): string {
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
  min-height: ${height};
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
