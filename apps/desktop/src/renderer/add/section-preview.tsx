import type { NodeDoc, SharedSectionId, Theme } from "@webforge/model";
import {
  type ComponentLibrary,
  type RenderContext,
  renderNodesToHtml,
} from "@webforge/site-components";
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { AddItem } from "../editor/add-item.js";
import {
  type CompileCanvasCss,
  classesOfHtml,
  cssCandidates,
  SITE_CSS_DEBOUNCE_MS,
} from "../editor/site-css.js";
import type { ThemePreviewStore } from "../editor/theme-preview.js";
import { reportFailure } from "../log.js";
import {
  DEFAULT_ITEM_CONTEXT,
  type OwnItemContext,
  previewContext,
  type SampleDetail,
  sampleNode,
} from "./preview-samples.js";

/**
 * How wide a section is drawn for its preview, in CSS pixels, before it is scaled down: wide enough
 * for its desktop layout (above Tailwind's `md`), and small enough that its text reads at a third
 * of its size (#1175).
 */
const DRAWN_WIDTH = 960;

/** How wide, and at least and at most how tall, the preview is on screen (#1175). */
const PREVIEW = { width: 320, minHeight: 120, height: 240 } as const;

/** How much the drawn section is scaled down to fit the preview's width. */
const SCALE = PREVIEW.width / DRAWN_WIDTH;

/**
 * A section drawn for its preview: its markup, the CSS its classes need (without its font faces),
 * the font faces, the page classes that set its colours and font, and the site's theme name.
 */
export type Drawn = {
  readonly html: string;
  readonly css: string;
  readonly fontFaces: readonly string[];
  readonly pageClass: string;
  readonly theme: string;
  /** The samples it shows, filled in for contact details the site hasn't set (#1772, #1785). */
  readonly samples?: readonly SampleDetail[];
  /**
   * It shows nothing (#1785): not drawn, its place kept, with why in the canvas's words where it
   * says.
   */
  readonly nothing?: { readonly why: string | undefined };
};

/** Exported pages' `<body>` classes that lay out a whole page; a preview is one section. */
const WHOLE_PAGE_CLASSES = new Set(["flex", "flex-col", "min-h-screen"]);

/** The `@font-face` rules in compiled CSS. */
const FONT_FACE = /@font-face\s*\{[^}]*\}/g;

/** Marks the editor document's one `<style>` element with the previews' font faces. */
const FONT_STYLE_ATTRIBUTE = "data-webforge-preview-fonts";

/**
 * Adds `faces` to `document`'s own styles, once each: a font face declared in a shadow root
 * isn't used there (Chromium), so the previews' fonts are declared for the whole editor window.
 * Only the site's own font files, which the editor bundles, are referred to.
 */
function registerFontFaces(document: Document, faces: readonly string[]): void {
  if (faces.length === 0) return;
  let element = document.head.querySelector<HTMLStyleElement>(`style[${FONT_STYLE_ATTRIBUTE}]`);
  if (element === null) {
    element = document.createElement("style");
    element.setAttribute(FONT_STYLE_ATTRIBUTE, "");
    document.head.append(element);
  }
  const known = new Set(element.textContent.split("\n").filter((rule) => rule !== ""));
  const added = faces.filter((face) => !known.has(face));
  if (added.length > 0) element.textContent = [...known, ...added].join("\n");
}

/** What the previews need of the editor: the library, the site's theme, its CSS compiler. */
export type PreviewSource = {
  /** The site's components now, which change as its own do (#2158). */
  readonly library: () => ComponentLibrary;
  /** The site's theme now, so a preview looks as the section will on this site. */
  readonly theme: () => Theme;
  /** The section a shared section stores, by its id, if the site has it. */
  readonly sharedSection: (id: SharedSectionId) => NodeDoc | undefined;
  /**
   * What a shared section is drawn with now: the site's own pictures and details (#2837). The same
   * object until they change.
   */
  readonly sharedContext: () => RenderContext;
  readonly compileCss: CompileCanvasCss;
  /**
   * Calls `listener` after each change to the site, so a preview shown draws again once its theme
   * or shared section has changed (#613); without it, only when drawn anew.
   */
  readonly subscribe?: ((listener: () => void) => () => void) | undefined;
  /**
   * A theme colour being dragged (5.30, OL-18), shown over each item preview's CSS with no compile:
   * Theme Studio's sample page follows the drag as the canvas does.
   */
  readonly themePreview?: ThemePreviewStore | undefined;
};

/** A subscription that never calls: for a source without one. */
export const NO_CHANGES = () => () => undefined;

/**
 * Shows `drawn` scaled into the preview's size, in a shadow root: the site's CSS applies to the
 * section only, and the editor's styles not at all. The markup is the site library's own static
 * HTML for the section (defaults, or a shared section the site holds), as the export writes it.
 * One that floats on a site is drawn at its own size, as wide as the preview, unscaled (#1725).
 */
function PreviewFrame({ drawn, fit }: { readonly drawn: Drawn; readonly fit: ItemFit }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = host.current;
    if (element === null) return;
    registerFontFaces(element.ownerDocument, drawn.fontFaces);
    const root = element.shadowRoot ?? element.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    // A page drawn wide and scaled down; one that floats on a site at its own size (#1725).
    const scale = fit === "own" ? 1 : SCALE;
    const width = fit === "own" ? PREVIEW.width : DRAWN_WIDTH;
    // At least its smallest height, a short section (an Announcement bar) in its middle.
    style.textContent = `${drawn.css}\n.wf-preview { width: ${width}px; min-height: ${PREVIEW.minHeight / scale}px; display: flex; flex-direction: column; justify-content: center; transform: scale(${scale}); transform-origin: top left; }`;
    const page = document.createElement("div");
    page.className = `wf-preview ${drawn.pageClass}`;
    // daisyUI's theme colours are set for `:root` or `[data-theme]`; a shadow root has no `:root`.
    page.dataset.theme = drawn.theme;
    page.innerHTML = drawn.html;
    root.replaceChildren(style, page);
    // Scaling leaves the section's full height in the layout: the frame takes its scaled height,
    // and follows it (a font loading, an image's size arriving).
    const size = () => {
      element.style.height = `${Math.min(page.offsetHeight * scale, PREVIEW.height)}px`;
    };
    size();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(size);
    observer.observe(page);
    return () => observer.disconnect();
  }, [drawn, fit]);
  return (
    <div
      ref={host}
      aria-hidden
      className="pointer-events-none overflow-hidden rounded-sm"
      style={{ width: PREVIEW.width, maxHeight: PREVIEW.height }}
    />
  );
}

/** `node` as the export writes it, in `theme` with its kind's look, with the CSS its classes need. */
export async function drawNode(
  source: Pick<PreviewSource, "compileCss">,
  library: ComponentLibrary,
  node: NodeDoc,
  theme: Theme,
  base: RenderContext = DEFAULT_ITEM_CONTEXT,
  own?: OwnItemContext,
): Promise<Drawn | undefined> {
  // With the theme's look for its kind, as the canvas will draw it once added (3.12).
  const drawn = (context: RenderContext) =>
    renderNodesToHtml(
      [node],
      library,
      theme.looks === undefined ? context : { ...context, looks: theme.looks },
    );
  const html = drawn(base);
  // The person's own item showing nothing isn't drawn: the canvas's hint says why (#1785).
  if (own !== undefined && !showsAnything(html)) {
    return {
      html: "",
      css: "",
      fontFaces: [],
      pageClass: "",
      theme: theme.preset,
      nothing: { why: textOf(drawn(own.hinted)) },
    };
  }
  // A sample shows where the item drawn with it alone is drawn otherwise than without any (#1772,
  // #1785): whichever field or component reads it.
  const bare = own === undefined || own.samples.length === 0 ? undefined : drawn(own.bare);
  const samples =
    bare === undefined
      ? []
      : (own?.samples ?? [])
          .filter((sample) => drawn(sample.context) !== bare)
          .map((sample) => sample.detail);
  const result = await source.compileCss({
    theme,
    candidates: cssCandidates(classesOfHtml(html)),
  });
  if (result.status === "failed") return undefined;
  const { css } = result;
  return {
    html,
    css: css.replace(FONT_FACE, ""),
    // One per line: registerFontFaces keeps them a line each.
    fontFaces: (css.match(FONT_FACE) ?? []).map((face) => face.replace(/\s*\n\s*/g, " ")),
    pageClass: result.bodyClass
      .split(/\s+/)
      .filter((name) => name !== "" && !WHOLE_PAGE_CLASSES.has(name))
      .join(" "),
    theme: theme.preset,
    ...(samples.length === 0 ? {} : { samples }),
  };
}

/**
 * The words in `html`, without its markup, each piece of text joined to the next with a space, so
 * two hints don't run together (#1736); none when it has none. Parsed inert: nothing loads.
 */
export function textOf(html: string): string | undefined {
  const body = new DOMParser().parseFromString(html, "text/html").body;
  const walker = body.ownerDocument.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const pieces: string[] = [];
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const piece = node.textContent?.trim() ?? "";
    if (piece !== "") pieces.push(piece);
  }
  return pieces.length === 0 ? undefined : pieces.join(" ");
}

/** `value`, following a change once it has stayed the same for {@link SITE_CSS_DEBOUNCE_MS}. */
function useSettled<T>(value: T): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), SITE_CSS_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}

/**
 * A preview that draws its section as it is shown, then keeps it, and draws it again once what it
 * is drawn from (`theme`, `node`, `library`, `context`) has changed while it is shown (#613): Theme Studio's
 * kinds as their look changes, the Add panel's as the theme or the site's components do.
 */
function SectionPreview({
  draw,
  subscribe,
  theme,
  node,
  library,
  context,
  fit,
}: {
  readonly draw: SectionDrawer;
  readonly subscribe: (listener: () => void) => () => void;
  readonly theme: () => Theme;
  readonly node: () => NodeDoc | undefined;
  /** The site's components, which change with the site (#2158). */
  readonly library: () => ComponentLibrary;
  /** What it's drawn with: the samples, or a shared section's site, which changes (#2837). */
  readonly context: () => RenderContext;
  /** How it's fitted to the preview: a library section that floats at its own size (#1725). */
  readonly fit: ItemFit;
}) {
  const [drawn, setDrawn] = useState<Drawn | undefined>(undefined);
  // The same objects until they change: the site is immutable.
  const shownTheme = useSyncExternalStore(subscribe, theme);
  const shownNode = useSyncExternalStore(subscribe, node);
  const shownLibrary = useSyncExternalStore(subscribe, library);
  // Once it has settled: alt text typed in Media changes it at every key.
  const shownContext = useSettled(useSyncExternalStore(subscribe, context));
  useEffect(() => {
    let current = true;
    void draw(shownNode, shownTheme, shownLibrary, shownContext).then((result) => {
      if (current) setDrawn(result);
    });
    return () => {
      current = false;
    };
  }, [draw, shownTheme, shownNode, shownLibrary, shownContext]);
  return drawn === undefined ? (
    <div aria-hidden style={{ width: PREVIEW.width, height: PREVIEW.height / 2 }} />
  ) : (
    <PreviewFrame drawn={drawn} fit={fit} />
  );
}

/** Markup a person sees something of: words, or a picture, a field, a button or a rule. */
const VISIBLE_PART = /<(img|svg|picture|video|iframe|input|textarea|select|button|hr)\b/;

/**
 * The space a picture or an embed takes until it's chosen (#1450): an Image's dashed box, an
 * embed's empty frame.
 */
const EMPTY_SPACE = /\b(border-dashed|site-embed)\b/;

/**
 * Whether `html` shows anything (#1175): a Section with nothing in it yet draws an empty box, and
 * its preview would be an empty card.
 */
export const showsAnything = (html: string) =>
  VISIBLE_PART.test(html) || EMPTY_SPACE.test(html) || html.replace(/<[^>]*>/g, "").trim() !== "";

/** Draws a section's node, none once a shared one has gone. */
type SectionDrawer = (
  node: NodeDoc | undefined,
  theme: Theme,
  library: ComponentLibrary,
  context: RenderContext,
) => Promise<Drawn | undefined>;

/** What a preview draws: a component type, or a shared section by its id. */
type PreviewItem = Pick<AddItem, "type" | "sharedSectionId">;

/**
 * The Add panel's larger previews (F-ED-26, UX-10): a section, drawn with its defaults (or a
 * shared section as the site holds it) by the site library's static renderer, with the CSS its
 * classes need in the site's theme. Elements have none. Each is drawn once, and again only once
 * the theme or the shared section has changed.
 */
export function createSectionPreviews(source: PreviewSource): (item: AddItem) => ReactNode {
  return createPreviews(source, new Set(["section"]));
}

/** Previews of the library's components placed as `places`, and of shared sections. */
function createPreviews(
  source: PreviewSource,
  places: ReadonlySet<string>,
): (item: PreviewItem, theme?: Theme) => ReactNode {
  /**
   * Each item's drawing, with the node, theme, context and list of components it was drawn from:
   * drawn again once one changes (a shared section or the theme edited, the site's pictures and
   * details, #2837, or its own components, #2158; each is a new object then).
   */
  const drawings = new Map<
    string,
    {
      readonly node: NodeDoc;
      readonly theme: Theme;
      readonly context: RenderContext;
      readonly drawing: Promise<Drawn | undefined>;
    }
  >();
  const drawers = new Map<string, SectionDrawer>();
  // Library sections are drawn as they look once filled in (#1175); shared ones as the site has them.
  const sampleContext = previewContext();
  const samples = () => sampleContext;
  const contextFor = (item: PreviewItem) =>
    item.sharedSectionId === undefined ? samples : source.sharedContext;
  // Whether each node, drawn as its item is, shows anything: no card for one that shows nothing.
  let shown = new WeakMap<NodeDoc, { readonly context: RenderContext; readonly shows: boolean }>();
  /** The list the drawings were made with: another, as a site's own components change (#2158), draws each again. */
  let drawnWith: ComponentLibrary | undefined;
  const takeList = (library: ComponentLibrary) => {
    if (library === drawnWith) return;
    drawnWith = library;
    drawings.clear();
    shown = new WeakMap();
  };
  const showsSomething = (item: PreviewItem, node: NodeDoc) => {
    const library = source.library();
    takeList(library);
    const context = contextFor(item)();
    let known = shown.get(node);
    if (known?.context !== context) {
      known = { context, shows: showsAnything(renderNodesToHtml([node], library, context)) };
      shown.set(node, known);
    }
    return known.shows;
  };
  const nodeOf = (item: PreviewItem): NodeDoc | undefined => {
    if (item.sharedSectionId !== undefined) return source.sharedSection(item.sharedSectionId);
    const library = source.library();
    const definition = library.components[item.type];
    // An element when its place is left out.
    if (definition === undefined || !places.has(definition.place ?? "element")) return undefined;
    return sampleNode(library, item.type);
  };
  const drawerFor = (item: PreviewItem) => {
    let drawer = drawers.get(item.type);
    if (drawer === undefined) {
      drawer = (node, theme, library, context) => {
        if (node === undefined) return Promise.resolve(undefined);
        takeList(library);
        const kept = drawings.get(item.type);
        if (kept?.node === node && kept.theme === theme && kept.context === context) {
          return kept.drawing;
        }
        const drawing = drawNode(source, library, node, theme, context).catch((error: unknown) => {
          // silent: no preview, so the Add panel shows the section's name alone, enough to add it by.
          reportFailure("add.preview", error);
          return undefined;
        });
        drawings.set(item.type, { node, theme, context, drawing });
        return drawing;
      };
      drawers.set(item.type, drawer);
    }
    return drawer;
  };
  // What each item is drawn from, read the same way each time, for its preview to follow.
  const nodeGetters = new Map<string, () => NodeDoc | undefined>();
  const nodeFor = (item: PreviewItem) => {
    let get = nodeGetters.get(item.type);
    if (get === undefined) {
      get = () => nodeOf(item);
      nodeGetters.set(item.type, get);
    }
    return get;
  };
  const subscribe = source.subscribe ?? NO_CHANGES;
  // A theme given for one drawing (a draft look, 4.10), read the same way each time as it is.
  const themeGetters = new WeakMap<Theme, () => Theme>();
  const themeFor = (theme: Theme | undefined) => {
    if (theme === undefined) return source.theme;
    let get = themeGetters.get(theme);
    if (get === undefined) {
      get = () => theme;
      themeGetters.set(theme, get);
    }
    return get;
  };
  return (item, theme) => {
    const node = nodeOf(item);
    return node === undefined || !showsSomething(item, node) ? null : (
      <SectionPreview
        // A shared section is always a page; a library one floats or not by its definition.
        fit={item.sharedSectionId === undefined ? itemFit(source.library(), item.type) : "page"}
        draw={drawerFor(item)}
        subscribe={subscribe}
        theme={themeFor(theme)}
        node={nodeFor(item)}
        library={source.library}
        context={contextFor(item)}
      />
    );
  };
}

/**
 * How an item is fitted to its preview's place (#1712): a section (or a layout) as a page, drawn at
 * the device's width and scaled down to the place's; an element at its own size, as it would be in
 * a column as wide as the place, so a Button or a Divider isn't a strip too thin to see.
 */
export type ItemFit = "page" | "own";

/**
 * How `type`'s preview fits it to its place (#1712): an element at its own size, and a section that
 * floats at its own size on a site (the Contact buttons, #1725); anything else placed as a section
 * or a layout (or a part of one) as a page.
 */
export function itemFit(library: ComponentLibrary, type: string): ItemFit {
  const definition = library.components[type];
  return (definition?.place ?? "element") === "element" || definition?.floats === true
    ? "own"
    : "page";
}
