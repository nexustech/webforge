import { t } from "@webforge/i18n";
import type { NodeDoc } from "@webforge/model";
import type { RenderContext } from "@webforge/site-components";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { reportFailure } from "../log.js";
import { BOX_WIDTH_PROPERTY, framePage, ITEM_WIDTHS } from "./item-preview.js";
import {
  type Drawn,
  drawNode,
  type ItemFit,
  itemFit,
  type PreviewSource,
} from "./section-preview.js";

/** How far past the edge something may end, in CSS pixels: a rounded width, not a fault. */
const ROUNDING_PX = 1;

/** What a visitor looks at or uses, besides words. */
const SHOWN = "img, svg, picture, video, iframe, canvas, button, input, select, textarea, a[href]";

/** Whether something round `element` scrolls sideways, so a visitor can reach what's in it. */
function scrollsSideways(element: Element, view: Window): boolean {
  for (let each: Element | null = element; each !== null; each = each.parentElement) {
    // The page itself isn't scrolled sideways on a phone: that's the fault.
    if (each === element.ownerDocument.body) return false;
    const { overflowX } = view.getComputedStyle(each);
    if ((overflowX === "auto" || overflowX === "scroll") && each.scrollWidth > each.clientWidth) {
      return true;
    }
  }
  return false;
}

/** Whether `element` is there to be seen: not a decoration, nor hidden from everybody. */
const isShown = (element: Element): boolean =>
  element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
  element.closest('[aria-hidden="true"], img[alt=""]') === null;

/**
 * Whether words in `element` are cut by a box round them, and not by the screen: put away for a
 * screen reader in a box of a pixel, or ended with "…" by a box that fits. Any other box that cuts
 * them off hides what's past the edge, which is the fault.
 */
function isCutShort(element: Element, view: Window, edge: number): boolean {
  for (let each: Element | null = element; each !== null; each = each.parentElement) {
    if (each === element.ownerDocument.body) return false;
    const { overflowX, textOverflow } = view.getComputedStyle(each);
    if (overflowX !== "hidden" && overflowX !== "clip") continue;
    const { right, width, height } = each.getBoundingClientRect();
    if (width <= 1 || height <= 1) return true;
    if (textOverflow === "ellipsis" && right <= edge) return true;
  }
  return false;
}

/** Whether `element` is drawn as a box of its own round its words, as a badge is. */
function isDrawnAsBox(element: Element, view: Window): boolean {
  const { backgroundColor, backgroundImage, borderRightWidth, borderRightStyle } =
    view.getComputedStyle(element);
  return (
    !/^(transparent|rgba\(.*, 0\)|)$/.test(backgroundColor) ||
    !/^(none|)$/.test(backgroundImage) ||
    (borderRightStyle !== "none" && Number.parseFloat(borderRightWidth) > 0)
  );
}

/**
 * Whether words (with the badge they're in), a picture or a control in `document` end past its right edge with nothing round
 * them that scrolls sideways (C12, #2170): on a phone, a visitor can't reach that part.
 */
export function pastEdge(document: Document): boolean {
  const view = document.defaultView;
  if (view === null) return false;
  const edge = document.documentElement.clientWidth + ROUNDING_PX;
  const isPast = (element: Element, rects: Iterable<DOMRect>) =>
    [...rects].some(({ right, width, height }) => width > 0 && height > 0 && right > edge) &&
    isShown(element) &&
    !scrollsSideways(element, view);
  for (const element of document.body.querySelectorAll(SHOWN)) {
    if (isPast(element, element.getClientRects())) return true;
  }
  const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = words.nextNode(); node !== null; node = words.nextNode()) {
    const element = node.parentElement;
    if (element === null || (node.textContent ?? "").trim() === "") continue;
    range.selectNodeContents(node);
    if (isPast(element, range.getClientRects()) && !isCutShort(element, view, edge)) return true;
    if (isDrawnAsBox(element, view) && isPast(element, element.getClientRects())) return true;
  }
  return false;
}

/**
 * `node` drawn as wide as a phone where nobody sees it, to say whether {@link pastEdge part of it is
 * past the screen's edge}: whichever width the preview beside it shows.
 */
function PhoneEdge({
  draw,
  fit,
  onMeasured,
}: {
  readonly draw: () => Promise<Drawn | undefined>;
  readonly fit: ItemFit;
  readonly onMeasured: (isPast: boolean) => void;
}) {
  const [drawn, setDrawn] = useState<Drawn | undefined>(undefined);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    let current = true;
    void draw().then(
      (result) => {
        if (current) setDrawn(result);
      },
      (error: unknown) => {
        // silent: the line is left out, and the preview shows the phone's width all the same.
        reportFailure("add.phoneEdge", error);
      },
    );
    return () => {
      current = false;
    };
  }, [draw]);
  if (drawn === undefined || drawn.nothing !== undefined) return null;
  const width = ITEM_WIDTHS.mobile;
  const measure = () => {
    const document = frame.current?.contentDocument;
    if (document === null || document === undefined) return;
    document.documentElement.style.setProperty(BOX_WIDTH_PROPERTY, `${width}px`);
    // A phone's scrollbar takes no room: here, one would make the page narrower than its screen.
    document.documentElement.style.setProperty("scrollbar-width", "none");
    // Laid out now, which is what asks for its fonts.
    document.body.getBoundingClientRect();
    // Once its fonts are in: a word is another width in another font.
    void document.fonts?.ready.then(() => {
      if (frame.current?.contentDocument === document) onMeasured(pastEdge(document));
    });
  };
  return (
    // Clipped away and inert: nobody sees, reads out or tabs to it. Never `visibility: hidden`, which
    // its page's own elements would take for theirs.
    <div inert className="absolute size-0 overflow-hidden">
      <iframe
        ref={frame}
        title={t("device.mobile")}
        tabIndex={-1}
        sandbox="allow-same-origin"
        srcDoc={framePage(drawn, fit)}
        onLoad={measure}
        style={{ width, height: 800, border: 0 }}
      />
    </div>
  );
}

/** {@link PhoneEdge} for `node`, drawn as `createItemPreviews` draws one from the same `source`. */
export function createPhoneEdge(
  source: Pick<PreviewSource, "library" | "theme" | "compileCss">,
  context: RenderContext,
): (node: NodeDoc, onMeasured: (isPast: boolean) => void) => ReactNode {
  const drawings = new WeakMap<NodeDoc, () => Promise<Drawn | undefined>>();
  return (node, onMeasured) => {
    let draw = drawings.get(node);
    if (draw === undefined) {
      draw = () => drawNode(source, source.library(), node, source.theme(), context);
      drawings.set(node, draw);
    }
    return (
      <PhoneEdge draw={draw} fit={itemFit(source.library(), node.type)} onMeasured={onMeasured} />
    );
  };
}
