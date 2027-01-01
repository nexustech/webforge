import { formatList, t } from "@webforge/i18n";
import { type NodeDoc, type Theme, textOnNamesIn } from "@webforge/model";
import type { ComponentLibrary, RenderContext } from "@webforge/site-components";
import { themeValuesCss } from "@webforge/themes";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { SITE_CSS_DEBOUNCE_MS } from "../editor/site-css.js";
import type { ThemePreview, ThemePreviewStore } from "../editor/theme-preview.js";
import { reportFailure } from "../log.js";
import { DEFAULT_ITEM_CONTEXT, type ItemContext } from "./preview-samples.js";
import {
  type Drawn,
  drawNode,
  type ItemFit,
  itemFit,
  NO_CHANGES,
  type PreviewSource,
} from "./section-preview.js";

/** The widths an item's preview draws it at, in CSS pixels: the canvas's Desktop and Mobile. */
export const ITEM_WIDTHS = { desktop: 1280, mobile: 375 } as const;

/** A device an item's preview draws it for (3.13a). */
type ItemDevice = keyof typeof ITEM_WIDTHS;

/** How tall a preview is while it hasn't been drawn yet, in CSS pixels. */
const ITEM_PLACEHOLDER_HEIGHT = 80;

/**
 * An element's box, in CSS pixels as drawn (#1712): at least this tall, its element in the middle
 * with room around it, so a rule or an icon doesn't touch its edges.
 */
const OWN_BOX = { minHeight: 72, padding: 12 } as const;

/**
 * At most how tall an element is drawn at its own size (#1712), about a section's preview: a taller
 * one (an Image, a Map) is scaled down to it, so it doesn't push the rest of a dialog down; but
 * never so far that its text is smaller than {@link OWN_LEAST_TEXT}, where what holds it scrolls.
 */
const OWN_MAX_HEIGHT = 200;

/** The smallest an element's text is drawn, in CSS pixels, when it's scaled down (#1712). */
const OWN_LEAST_TEXT = 11;

/** The size of the smallest text in `body`, in CSS pixels; none when it holds no words. */
export function smallestText(body: HTMLElement): number | undefined {
  const view = body.ownerDocument.defaultView;
  if (view === null) return undefined;
  let smallest: number | undefined;
  for (const element of body.querySelectorAll("*")) {
    const words = [...element.childNodes].some(
      (node) => node.nodeType === node.TEXT_NODE && (node.textContent ?? "").trim() !== "",
    );
    // Not drawn (`display: none`, or in a closed `details`, which Chromium still gives a rect):
    // its size mustn't keep the scale up.
    if (!words || !element.checkVisibility()) continue;
    const size = Number.parseFloat(view.getComputedStyle(element).fontSize);
    if (size > 0 && (smallest === undefined || size < smallest)) smallest = size;
  }
  return smallest;
}

/** The custom property an element's box takes its width from, in its frame's document. */
export const BOX_WIDTH_PROPERTY = "--wf-box-width";

/**
 * An element's frame's body as its box (#1712): as wide as the preview's place, centred in a least
 * height, a flex column (so a rule's margins stay in it), and the containing block of anything
 * fixed in it, so nothing lands outside what's shown.
 */
const OWN_BOX_CSS = `body { width: var(${BOX_WIDTH_PROPERTY}); box-sizing: border-box; min-height: ${OWN_BOX.minHeight}px; padding: ${OWN_BOX.padding}px; display: flex; flex-direction: column; justify-content: center; contain: layout; }`;

/**
 * How wide the preview's place is (CT-11): the preview fills it, never drawn larger than the
 * device's width. Followed as the dialog or the divider between its preview and controls moves.
 */
function useWidth(element: RefObject<HTMLElement | null>, fallback: number): number {
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const place = element.current;
    if (place === null) return;
    const measure = () => {
      if (place.clientWidth > 0) setWidth(place.clientWidth);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(place);
    return () => observer.disconnect();
  }, [element]);
  return width;
}

/** `drawn` as a page of its own, for a frame: an element's in its box. */
export const framePage = (drawn: Drawn, fit: ItemFit): string =>
  [
    "<!doctype html>",
    `<html data-theme="${drawn.theme}"><head><meta charset="utf-8"><style>`,
    [
      ...drawn.fontFaces,
      drawn.css,
      "body { margin: 0; }",
      ...(fit === "own" ? [OWN_BOX_CSS] : []),
    ].join("\n"),
    `</style></head><body class="${drawn.pageClass}">${drawn.html}</body></html>`,
  ].join("");

/**
 * `drawn` in a frame of its own as wide as `device`: its media queries see the device's width, as
 * the canvas's do, so a value set for Mobile shows on Mobile. As `fit` says (#1712), the page is
 * scaled down to the width of its place (never up), or the element is drawn at its own size in a
 * box as wide as the place, scaled down only above {@link OWN_MAX_HEIGHT} (its text never below
 * {@link OWN_LEAST_TEXT}). Either is at least {@link OWN_BOX}'s height as drawn, in the middle of
 * it; what holds it scrolls (CT-11). The frame runs no scripts (an empty `sandbox` but for reading
 * its height); the markup is the site library's static HTML, as the export writes it.
 */
function ItemFrame({
  drawn,
  device,
  fit,
  themePreview,
  onShown,
}: {
  readonly drawn: Drawn;
  readonly device: ItemDevice;
  readonly fit: ItemFit;
  readonly themePreview?: ThemePreviewStore | undefined;
  /** Told once its page is in its frame. */
  readonly onShown?: (() => void) | undefined;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const preview = useSyncExternalStore(
    themePreview?.subscribe ?? NO_CHANGES,
    () => themePreview?.getState().preview,
  );
  // A colour being dragged, over the drawing's CSS; once chosen, kept until the item is drawn again
  // with it (a new frame), so it never flicks back.
  useEffect(() => {
    const document = frame.current?.contentDocument;
    if (document !== null && document !== undefined) showPreview(document, preview);
  }, [preview]);
  const place = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  // An element's smallest text, which it's never scaled down below the least size of.
  const [text, setText] = useState<number | undefined>(undefined);
  const width = ITEM_WIDTHS[device];
  const placeWidth = useWidth(place, width);
  const own = fit === "own";
  // An element's box: as wide as its place, never wider than the device.
  const boxWidth = Math.min(placeWidth, width);
  const scale = own
    ? Math.min(
        1,
        Math.max(
          OWN_MAX_HEIGHT / Math.max(height, 1),
          text === undefined ? 0 : OWN_LEAST_TEXT / text,
        ),
      )
    : Math.min(1, placeWidth / width);
  const page = framePage(drawn, fit);
  // Its height once drawn, again once its fonts have loaded, and as its box's width changes.
  const measure = () => {
    const document = frame.current?.contentDocument;
    if (document === null || document === undefined) return;
    if (preview?.chosen === false) showPreview(document, preview);
    // The box's width is set here, not in the page, so a new width doesn't load the frame again.
    if (own) document.documentElement.style.setProperty(BOX_WIDTH_PROPERTY, `${boxWidth}px`);
    const body = document.body as HTMLElement | null;
    if (body === null) return;
    // A page as tall as all it holds; an element's box as tall as itself.
    const heightOf = () => (own ? body.offsetHeight : body.scrollHeight);
    const read = () => {
      setHeight(heightOf());
      if (own) setText(smallestText(body));
    };
    read();
    void document.fonts?.ready.then(read);
  };
  // Measured again as an element's box widens or narrows: its height follows its width.
  // biome-ignore lint/correctness/useExhaustiveDependencies: measures again for a new box width only.
  useLayoutEffect(measure, [boxWidth]);
  // As drawn: the page or the box scaled, at least the least height, the drawing in its middle. As
  // wide as what's drawn, so no bare strip shows beside an element scaled down (#2837).
  const drawnWidth = (own ? boxWidth : width) * scale;
  const drawnHeight = height * scale;
  const shownHeight = height === 0 ? undefined : Math.max(drawnHeight, OWN_BOX.minHeight);
  const offsetY = shownHeight === undefined ? 0 : (shownHeight - drawnHeight) / 2;
  return (
    <div ref={place} aria-hidden className="pointer-events-none w-full">
      <div
        className="overflow-hidden rounded-sm border border-border"
        style={{ width: drawnWidth, height: shownHeight }}
      >
        <iframe
          ref={frame}
          title={t(`device.${device}`)}
          tabIndex={-1}
          sandbox="allow-same-origin"
          srcDoc={page}
          onLoad={() => {
            measure();
            onShown?.();
          }}
          style={{
            width,
            height: height || ITEM_PLACEHOLDER_HEIGHT / scale,
            border: 0,
            transform: `translate(0px, ${offsetY}px) scale(${scale})`,
            transformOrigin: "top left",
          }}
        />
      </div>
    </div>
  );
}

/** Marks the `<style>` element an item preview shows a theme being chosen in (5.30). */
const PREVIEW_STYLE = "data-webforge-theme-preview";

/**
 * Shows `preview` in an item preview's `document`: a colour being dragged, its theme's values after
 * the drawing's CSS; a chosen one is left as it is, until the item is drawn again with it; none
 * takes the values away. A frame still loading its drawing has no head yet (#1318): nothing to do,
 * as the frame shows the preview once it has loaded.
 */
function showPreview(document: Document, preview: ThemePreview): void {
  if (preview?.chosen === true) return;
  const head = document.head;
  // `head` is null in a document still loading, though the DOM's types say otherwise.
  if ((head as HTMLHeadElement | null) === null) return;
  let style = head.querySelector<HTMLStyleElement>(`style[${PREVIEW_STYLE}]`);
  if (preview === undefined) {
    style?.remove();
    return;
  }
  if (style === null) {
    style = document.createElement("style");
    style.setAttribute(PREVIEW_STYLE, "");
    head.append(style);
  }
  // With the text's colour on the Backgrounds drawn there, as the drawing's CSS has it (#2974).
  style.textContent = themeValuesCss(preview.theme, {
    textsOn: textOnNamesIn([document.body.innerHTML]),
  });
}

/**
 * Draws an item, in `theme` when given (a draft look, 4.10), else the site's: the same drawing for
 * every device while the item and theme are the same.
 */
type ItemDrawer = (
  node: NodeDoc,
  library: ComponentLibrary,
  theme?: Theme,
  context?: ItemContext,
) => Promise<Drawn | undefined>;

/**
 * A preview of `node`, drawn again once its changes have settled ({@link SITE_CSS_DEBOUNCE_MS}, as
 * the canvas's site CSS is), showing the last drawing meanwhile; the first drawing at once.
 */
function ItemPreview({
  draw,
  node,
  device,
  fit,
  theme,
  themePreview,
  context,
  library,
  subscribe,
  note,
  onShown,
}: {
  readonly draw: ItemDrawer;
  readonly node: NodeDoc;
  readonly device: ItemDevice;
  readonly fit: ItemFit;
  readonly theme?: Theme | undefined;
  readonly themePreview?: ThemePreviewStore | undefined;
  /** What it's drawn with now: the same object until Site Settings, Media, the posts or post shown change. */
  readonly context: () => ItemContext;
  /** The site's components, which change with the site (#2158). */
  readonly library: () => ComponentLibrary;
  readonly subscribe?: ((listener: () => void) => () => void) | undefined;
  /** Whether it says what the previews show, under it: the first of them shown does (#1785). */
  readonly note: boolean;
  /** Told that it's there to be seen, or that it couldn't be drawn; the same function each time. */
  readonly onShown?: ((isShown: boolean) => void) | undefined;
}) {
  // Drawn again once what it's drawn with changes while it's shown: a contact detail typed in Site
  // Settings with Style This… open (#1772).
  const shownContext = useSyncExternalStore(subscribe ?? NO_CHANGES, context);
  // ...and once the site's list of components is another (#2158).
  const shownLibrary = useSyncExternalStore(subscribe ?? NO_CHANGES, library);
  // The drawing shown, with the fit of the item it's of: the last one shows until the next is drawn,
  // as it was fitted, even once another kind is chosen (#1712).
  const [drawn, setDrawn] = useState<{ readonly drawn: Drawn; readonly fit: ItemFit } | undefined>(
    undefined,
  );
  const drawnOnce = useRef(false);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(
      () => {
        void draw(node, shownLibrary, theme, shownContext).then((result) => {
          if (!current) return;
          if (result === undefined) {
            onShown?.(false);
            return;
          }
          drawnOnce.current = true;
          setDrawn({ drawn: result, fit });
        });
      },
      drawnOnce.current ? SITE_CSS_DEBOUNCE_MS : 0,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [draw, node, theme, fit, shownContext, shownLibrary, onShown]);
  // The space it takes until it's drawn, then hidden, not removed: a node removed from a dialog
  // while a Tab moves the focus threw the focus back to the dialog (#1672). The focus trap's patch
  // covers that too; this keeps it from resting on the patch alone.
  return (
    <>
      <div
        aria-hidden
        hidden={drawn !== undefined}
        className="w-full"
        style={{ height: ITEM_PLACEHOLDER_HEIGHT }}
      />
      {drawn !== undefined &&
        (drawn.drawn.nothing === undefined ? (
          <ItemFrame
            drawn={drawn.drawn}
            device={device}
            fit={drawn.fit}
            themePreview={themePreview}
            onShown={() => onShown?.(true)}
          />
        ) : (
          // Nothing to draw: its place kept, so the previews don't jump (#1785), and on the first
          // one shown why, in the canvas's words, which are the editor's, not a picture (§8.2).
          <p
            className="m-0 flex w-full items-center text-xs text-muted-foreground"
            style={{ minHeight: ITEM_PLACEHOLDER_HEIGHT }}
          >
            {note ? (drawn.drawn.nothing.why ?? t("style.preview.nothing")) : null}
          </p>
        ))}
      {/* Under the picture, not in it (§8.2): the details shown aren't the site's (#1772), named
          (#1785), once for all the previews. */}
      {note && drawn?.drawn.samples !== undefined && (
        <p className="mt-1 text-xs text-muted-foreground">
          {t("style.preview.sample", {
            details: formatList(
              drawn.drawn.samples.map((detail) => t(`style.preview.sample.${detail}`)),
            ),
            section: t("site.settings.section.contact"),
          })}
        </p>
      )}
    </>
  );
}

/**
 * *Style this ‹kind›…*'s previews (3.13a, CT-2): the item itself, as the person is styling it, on
 * Desktop or Mobile in the site's theme with its kind's look, or in `theme` when given (Theme
 * Studio's before and after, 4.10), drawn again as it changes. Both devices draw from one compile
 * of its CSS for each state of the item and theme (3.13a review); a before and after are kept
 * both, so switching between them draws nothing again.
 *
 * Drawn in `context`: Theme Studio's kinds and sample page with `previewContext`'s sample details
 * (`preview-samples.ts`, #1450); the person's own item with what the canvas draws it with
 * (`ownItemContexts` there, #1772), a getter that gives a new context once Site Settings, Media,
 * the site's posts or the post shown change, drawing the preview shown again; or, without one, the editor's context. With `note` (unless false), a
 * preview says under it what the previews show of the samples, or why an item shows nothing
 * (#1785): the first device shown does, once for all. `onShown` is told each time one is there to be
 * seen, or couldn't be drawn (C12).
 */
export function createItemPreviews(
  source: Omit<PreviewSource, "sharedSection" | "sharedContext">,
  context?: RenderContext | (() => ItemContext),
  onShown?: (isShown: boolean) => void,
): (node: NodeDoc, device: ItemDevice, theme?: Theme, note?: boolean) => ReactNode {
  const contextNow =
    typeof context === "function" ? context : fixedContext(context ?? DEFAULT_ITEM_CONTEXT);
  // Each drawing by the node, theme and context it's drawn from: one changed draws it again; all
  // of them once the list of components is another, as a site's own change (#2158).
  let drawings = new WeakMap<
    NodeDoc,
    WeakMap<Theme, WeakMap<ItemContext, Promise<Drawn | undefined>>>
  >();
  let drawnFor: ComponentLibrary | undefined;
  const draw: ItemDrawer = (node, library, given, shown) => {
    const theme = given ?? source.theme();
    const drawnWith = shown ?? contextNow();
    if (library !== drawnFor) {
      drawnFor = library;
      drawings = new WeakMap();
    }
    let byTheme = drawings.get(node);
    if (byTheme === undefined) {
      byTheme = new WeakMap();
      drawings.set(node, byTheme);
    }
    let byContext = byTheme.get(theme);
    if (byContext === undefined) {
      byContext = new WeakMap();
      byTheme.set(theme, byContext);
    }
    const kept = byContext.get(drawnWith);
    if (kept !== undefined) return kept;
    const drawing = drawNode(source, library, node, theme, drawnWith.context, drawnWith.own).catch(
      (error: unknown) => {
        // silent: the picture is left out: a choice is listed by its name, and the item's own
        // stays empty.
        reportFailure("style.preview", error);
        return undefined;
      },
    );
    byContext.set(drawnWith, drawing);
    return drawing;
  };
  return (node, device, theme, note = true) => (
    <ItemPreview
      note={note}
      draw={draw}
      node={node}
      device={device}
      fit={itemFit(source.library(), node.type)}
      theme={theme}
      themePreview={source.themePreview}
      context={contextNow}
      library={source.library}
      subscribe={source.subscribe}
      onShown={onShown}
    />
  );
}

/** A context that never changes, as the same object each time. */
function fixedContext(context: RenderContext): () => ItemContext {
  const fixed = { context };
  return () => fixed;
}
