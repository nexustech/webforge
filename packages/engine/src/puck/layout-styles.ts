import { CANVAS, CANVAS_LOADER, CANVAS_READY, CANVAS_ROOT, LAYOUT } from "./puck-dom.js";
import { ensureStyle } from "./styles.js";

/** Marks the element the canvas is mounted in, which {@link PUCK_LAYOUT_CSS} is scoped to. */
export const CANVAS_HOST_ATTRIBUTE = "data-webforge-canvas";

/** Marks the one copy of {@link PUCK_LAYOUT_CSS} in a document. */
const STYLE_ATTRIBUTE = "data-webforge-puck-layout";

/**
 * Hides Puck's own rail and sidebars (#274): Puck (0.24) always draws its plugin rail (Add, Layers,
 * Fields), whose buttons open its sidebars again whatever `ui.leftSideBarVisible` says. The editor
 * has its own Add panel (1.13), Layers (1.24) and Edit panel (1.14), so only Puck's canvas shows.
 * Hidden rather than left out: rendering `<Puck>` with only its preview would also drop Puck's
 * canvas, whose zoom and frame the engine uses. The rail's width goes to zero, so the canvas fills
 * the editor's.
 */
const PUCK_LAYOUT_CSS = `
[${CANVAS_HOST_ATTRIBUTE}] ${LAYOUT.nav},
[${CANVAS_HOST_ATTRIBUTE}] ${LAYOUT.leftSidebar},
[${CANVAS_HOST_ATTRIBUTE}] ${LAYOUT.rightSidebar} {
  display: none !important;
}
[${CANVAS_HOST_ATTRIBUTE}] ${LAYOUT.inner} {
  --puck-pluginbar-width: 0px !important;
  --puck-sidebar-left-width: 0px !important;
  --puck-sidebar-right-width: 0px !important;
}
/*
 * LF-2: the page flush at the top of a flat backdrop (the editor's), with its own scrollbar, and
 * nothing drawn round it (#1902). The canvas's padding shows what is behind it: Puck's layout box,
 * whose own surface would draw a band round the page, so it is transparent too. Puck's outline round
 * the page goes; the page's white stays, behind a site page that sets no background of its own.
 */
[${CANVAS_HOST_ATTRIBUTE}] ${LAYOUT.inner} {
  background: transparent;
}
[${CANVAS_HOST_ATTRIBUTE}] ${CANVAS} {
  --puck-canvas-color-bg: transparent;
  background: transparent;
  padding-top: 0 !important;
}
[${CANVAS_HOST_ATTRIBUTE}] ${CANVAS_ROOT} {
  outline: none;
}
/*
 * 5.5: once the page has loaded, Puck only fades its spinner out, which leaves it in the
 * accessibility tree: a span with a label and no role (axe's aria-prohibited-attr). Hidden instead.
 */
[${CANVAS_HOST_ATTRIBUTE}] ${CANVAS_READY} ${CANVAS_LOADER} {
  visibility: hidden;
}
`;

/** Marks `host` as the canvas's and adds {@link PUCK_LAYOUT_CSS} to its document once. */
export function hidePuckLayout(host: HTMLElement): void {
  host.setAttribute(CANVAS_HOST_ATTRIBUTE, "");
  ensureStyle(host.ownerDocument, STYLE_ATTRIBUTE, PUCK_LAYOUT_CSS);
}
