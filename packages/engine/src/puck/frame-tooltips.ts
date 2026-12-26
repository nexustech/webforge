import type { DisabledReasonText } from "@webforge/i18n";
import { ACTION_BAR, ACTIONS, RICH_TEXT_MENU } from "./puck-dom.js";

/**
 * A canvas control's tooltip text (#1011): the chrome's own controls set it in place of the
 * browser's `title`, which is slow, unstyled and never shown on focus.
 */
export const TIP_ATTRIBUTE = "data-wf-tip";

/**
 * Why a canvas control is off (UR-11, #2801), shown under its name in its tooltip. On the control,
 * or on an element round one that passes no attributes on (Puck's rich-text controls).
 */
export const WHY_ATTRIBUTE = "data-wf-why";

/**
 * A canvas control's props while it's off, with why, or none while it's on (`undefined`). Natively
 * `disabled`: Chromium sends such a control the pointer, so its tooltip opens.
 */
export function canvasOff(why: DisabledReasonText | undefined): {
  readonly disabled?: true;
  readonly [WHY_ATTRIBUTE]?: DisabledReasonText;
} {
  return why === undefined ? {} : { disabled: true, [WHY_ATTRIBUTE]: why };
}

/** Puck's controls that carry a `title` of their own: the element's bar and the text toolbar. */
const PUCK_TITLED = `${ACTIONS} [title], ${ACTION_BAR} [title], ${RICH_TEXT_MENU} [title]`;

/** How long the pointer rests on a control before its tooltip shows, as the editor's (400 ms). */
const DELAY = 400;

/** Within this long of one tooltip hiding, the next shows at once, as along the editor's toolbars. */
const SKIP_DELAY = 300;

/** The gap between a control and its tooltip, and between the tooltip and the page's edges. */
const GAP = 4;

/**
 * The tooltip's own rules, in the chrome's stylesheet: the editor's tooltip, 12 px on screen. It
 * sits in the site's own body, so it starts from `all: initial`: the site's text and `div` rules
 * (letter-spacing, text-transform, margins…) don't reach it. Custom properties still do.
 */
export const FRAME_TOOLTIP_CSS = `
.wf-tip {
  all: initial;
  display: block;
  box-sizing: border-box;
  position: fixed;
  z-index: 2147483647;
  width: max-content;
  max-width: min(calc(320px / var(--wf-zoom, 1)), calc(100% - ${2 * GAP}px));
  padding: calc(4px / var(--wf-zoom, 1)) calc(8px / var(--wf-zoom, 1));
  border: calc(1px / var(--wf-zoom, 1)) solid var(--wf-tip-border);
  border-radius: calc(4px / var(--wf-zoom, 1));
  background: var(--wf-tip-bg);
  color: var(--wf-tip-fg);
  box-shadow: 0 calc(4px / var(--wf-zoom, 1)) calc(8px / var(--wf-zoom, 1)) rgb(0 0 0 / 0.15);
  font: 400 calc(12px / var(--wf-zoom, 1)) / 1.4 system-ui, sans-serif;
  white-space: normal;
  pointer-events: none;
}
/* Why it's off, under its name, as the editor's \`DisabledReason\` looks: a mark, then muted text. */
.wf-tip-why {
  all: initial;
  display: flex;
  align-items: flex-start;
  gap: calc(4px / var(--wf-zoom, 1));
  margin-top: calc(2px / var(--wf-zoom, 1));
  color: var(--wf-tip-muted);
  font: 400 calc(12px / var(--wf-zoom, 1)) / 1.4 system-ui, sans-serif;
}
.wf-tip-mark {
  all: initial;
  display: block;
  flex: none;
  width: calc(12px / var(--wf-zoom, 1));
  height: calc(12px / var(--wf-zoom, 1));
  margin-top: calc(2px / var(--wf-zoom, 1));
  fill: none;
  stroke: var(--wf-tip-muted);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
`;

const SVG = "http://www.w3.org/2000/svg";

/** The line saying why a control is off: the ⓘ mark, then `why`. Its mark is Lucide's `Info`. */
function whyLine(document: Document, why: string): HTMLElement {
  const line = Object.assign(document.createElement("div"), { className: "wf-tip-why" });
  const mark = document.createElementNS(SVG, "svg");
  mark.setAttribute("class", "wf-tip-mark");
  mark.setAttribute("viewBox", "0 0 24 24");
  const ring = document.createElementNS(SVG, "circle");
  for (const [name, value] of [
    ["cx", "12"],
    ["cy", "12"],
    ["r", "10"],
  ] as const) {
    ring.setAttribute(name, value);
  }
  const letter = document.createElementNS(SVG, "path");
  letter.setAttribute("d", "M12 16v-4M12 8h.01");
  mark.append(ring, letter);
  line.append(mark, why);
  return line;
}

/**
 * Puck's `title` on `element`, if it's one of Puck's controls, as a tooltip: moved to
 * {@link TIP_ATTRIBUTE} before the browser shows its own, and kept as the control's name.
 */
function adoptTitle(element: Element): void {
  const title = element.getAttribute("title");
  if (title === null || title === "" || !element.matches(PUCK_TITLED)) return;
  element.removeAttribute("title");
  element.setAttribute(TIP_ATTRIBUTE, title);
  // The title named it (Puck's buttons have no other name): the label does now.
  if (!element.hasAttribute("aria-labelledby")) element.setAttribute("aria-label", title);
}

/** The control under `target` with a tooltip, taking Puck's `title` on the way. */
function tipped(target: Element | null): HTMLElement | null {
  if (target === null) return null;
  const titled = target.closest("[title]");
  if (titled !== null) adoptTitle(titled);
  return target.closest<HTMLElement>(`[${TIP_ATTRIBUTE}]`);
}

/** Whether `element` has the keyboard's focus (`:focus-visible`), not a click's. */
function focusVisible(element: Element): boolean {
  try {
    return element.matches(":focus-visible");
  } catch {
    return true;
  }
}

/**
 * Shows the canvas chrome's tooltips in `document`, the canvas's (#1011): on pointing at a control
 * (after a short rest, then at once along a toolbar) and on the keyboard's focus. They take the
 * place of the browser's `title` on the chrome's own controls ({@link TIP_ATTRIBUTE}) and on
 * Puck's element bar and text toolbar. The editor's tooltip can't be used here: it lives in the
 * editor's document, outside the frame. Returns what stops them.
 */
export function showFrameTooltips(document: Document): () => void {
  const view = document.defaultView;
  if (view === null) return () => undefined;
  // The frame's own: its nodes aren't the `Element`s of the editor's window, where this code runs.
  const element = (target: EventTarget | null): Element | null =>
    target instanceof view.Element ? target : null;
  const node = (target: EventTarget | null): Node | null =>
    target instanceof view.Node ? target : null;
  let current: HTMLElement | null = null;
  let tip: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let hiddenAt = Number.NEGATIVE_INFINITY;
  /** Pressed: no tooltip over a control being used, until the pointer leaves it. */
  let pressed: HTMLElement | null = null;

  /** Why `target` is off, on it or on an element round it, or nothing while it's on. */
  const whyOf = (target: HTMLElement) =>
    target.closest(`[${WHY_ATTRIBUTE}]`)?.getAttribute(WHY_ATTRIBUTE) ?? "";
  // A control turned on or off under a still pointer, as Select All does Link…: said as it is now.
  const changes = new view.MutationObserver(() => {
    if (current !== null) show(current);
  });

  const place = (target: HTMLElement, element: HTMLElement) => {
    // The page's own box, without its scrollbars, which the tooltip can't reach under.
    const { clientWidth, clientHeight } = document.documentElement;
    const box = target.getBoundingClientRect();
    const width = element.offsetWidth;
    const height = element.offsetHeight;
    const below = box.bottom + GAP;
    const top = below + height > clientHeight ? box.top - GAP - height : below;
    const centred = box.left + box.width / 2 - width / 2;
    const left = Math.max(GAP, Math.min(centred, clientWidth - width - GAP));
    element.style.top = `${Math.max(GAP, top)}px`;
    element.style.left = `${left}px`;
  };

  const show = (target: HTMLElement) => {
    const text = target.getAttribute(TIP_ATTRIBUTE);
    if (text === null || text === "" || !target.isConnected) return;
    tip ??= Object.assign(document.createElement("div"), { className: "wf-tip" });
    // The control's own name says the same: not read twice.
    tip.setAttribute("aria-hidden", "true");
    const why = whyOf(target);
    tip.replaceChildren(text, ...(why === "" ? [] : [whyLine(document, why)]));
    document.body.append(tip);
    place(target, tip);
    changes.observe(document.body, {
      subtree: true,
      attributeFilter: [TIP_ATTRIBUTE, WHY_ATTRIBUTE],
    });
  };

  const hide = () => {
    clearTimeout(timer);
    timer = undefined;
    changes.disconnect();
    if (tip?.isConnected === true) {
      tip.remove();
      hiddenAt = Date.now();
    }
    current = null;
  };

  const open = (target: HTMLElement, at: "once" | "after") => {
    if (current === target) return;
    hide();
    current = target;
    if (at === "once" || Date.now() - hiddenAt < SKIP_DELAY) show(target);
    else timer = setTimeout(() => show(target), DELAY);
  };

  const onPointerOver = (event: PointerEvent) => {
    const target = tipped(element(event.target));
    if (target === null || target === pressed) return;
    open(target, "after");
  };
  const onPointerOut = (event: PointerEvent) => {
    const to = node(event.relatedTarget);
    if (current !== null && to !== null && current.contains(to)) return;
    if (pressed !== null && !(to !== null && pressed.contains(to))) pressed = null;
    if (current !== null && document.activeElement !== current) hide();
  };
  const onFocusIn = (event: FocusEvent) => {
    const focused = element(event.target);
    const target = tipped(focused);
    if (target !== null && focused !== null && focusVisible(focused)) {
      open(target, "once");
    }
  };
  // Only its own control's: focus moving elsewhere (out of the frame, as selecting does) leaves
  // a tooltip the pointer is on.
  const onFocusOut = (event: FocusEvent) => {
    const from = node(event.target);
    if (current !== null && from !== null && current.contains(from)) hide();
  };
  const onPointerDown = (event: PointerEvent) => {
    const target = tipped(element(event.target));
    // A press on one that's off does nothing, so its tooltip stays, or still comes, to say why.
    if (target !== null && whyOf(target) !== "") return;
    pressed = target;
    hide();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && tip?.isConnected === true) hide();
  };
  // A scroll (the page's, or Puck bringing the selection into view) moves the tooltip with its
  // control, rather than hiding one the pointer is still on.
  const onScroll = () => {
    if (current === null || tip?.isConnected !== true) return;
    if (current.isConnected) place(current, tip);
    else hide();
  };

  document.addEventListener("pointerover", onPointerOver);
  document.addEventListener("pointerout", onPointerOut);
  document.addEventListener("focusin", onFocusIn);
  document.addEventListener("focusout", onFocusOut);
  document.addEventListener("pointerdown", onPointerDown, true);
  document.addEventListener("keydown", onKeyDown, true);
  view.addEventListener("scroll", onScroll, true);
  return () => {
    hide();
    document.removeEventListener("pointerover", onPointerOver);
    document.removeEventListener("pointerout", onPointerOut);
    document.removeEventListener("focusin", onFocusIn);
    document.removeEventListener("focusout", onFocusOut);
    document.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("keydown", onKeyDown, true);
    view.removeEventListener("scroll", onScroll, true);
  };
}
