import { t } from "@webforge/i18n";
import {
  type BindableSetting,
  exportedAddress,
  type ItemValue,
  type NodeDoc,
  type SharedSectionId,
  type SiteCollection,
  type SocialProfile,
  type Theme,
  tagPath,
} from "@webforge/model";
import {
  type ComponentLibrary,
  EDITOR_RENDER_CONTEXT,
  type RenderContext,
  renderNodesToHtml,
  type SiteBindings,
} from "@webforge/site-components";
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
import type { AddItem } from "../editor/add-item.js";
import { type CompileCanvasCss, classesOfHtml, SITE_CSS_DEBOUNCE_MS } from "../editor/site-css.js";
import type { ThemePreview, ThemePreviewStore } from "../editor/theme-preview.js";
import { reportFailure } from "../log.js";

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
type Drawn = {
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
  readonly library: ComponentLibrary;
  /** The site's theme now, so a preview looks as the section will on this site. */
  readonly theme: () => Theme;
  /** The section a shared section stores, by its id, if the site has it. */
  readonly sharedSection: (id: SharedSectionId) => NodeDoc | undefined;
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
const NO_CHANGES = () => () => undefined;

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

/** Where the sample posts' pages are, in their Blog's folder. */
const SAMPLE_FOLDER = "blog";

/** A sample's address on the web: a reserved one, which goes nowhere (#1450). */
const SAMPLE_ADDRESS = "https://example.com";

/** A sample post of a Latest posts preview: its title, the 1st of `month` 2026 and a summary. */
const samplePost = (title: string, month: number): SiteCollection["items"][number] => ({
  pageId: `sample-post-${month}`,
  path: `${SAMPLE_FOLDER}/sample-post-${month}`,
  values: {
    title: { kind: "text", text: title },
    date: { kind: "date", date: `2026-${String(month).padStart(2, "0")}-01` },
    summary: { kind: "text", text: t("add.sample.postSummary") },
  },
});

/**
 * A button without its link yet greyed out, as the canvas draws it (#1256), without the hint's
 * words, which would be too small to read in a preview.
 */
const UNLINKED_BUTTONS: Pick<RenderContext, "elementHint"> = {
  elementHint: (missing) => (missing === "buttonLink" ? "" : undefined),
};

/** The editor's context, as a preview is drawn in without one of its own. */
const DEFAULT_ITEM_CONTEXT: RenderContext = { ...EDITOR_RENDER_CONTEXT, ...UNLINKED_BUTTONS };

/** Sample profiles for Social links (#1450): reserved addresses, which go nowhere. */
const SAMPLE_PROFILES: readonly SocialProfile[] = (
  ["facebook", "instagram", "linkedin"] as const
).map((network) => ({ network, url: `${SAMPLE_ADDRESS}/${network}` }));

/** The Site Settings values a preview shows where it needs some (#1450): the one set of samples. */
function sampleSettings(): Partial<Record<BindableSetting, string>> {
  return {
    "general.name": t("add.sample.businessName"),
    "contact.businessName": t("add.sample.businessName"),
    "contact.phone": t("add.sample.phone"),
    "contact.email": t("add.sample.email"),
    "contact.address": t("add.sample.address"),
  };
}

/** The contact details *Style this* fills in from the samples where the site has none (#1772). */
const SAMPLE_CONTACT_DETAILS = [
  "contact.businessName",
  "contact.phone",
  "contact.email",
  "contact.address",
] as const satisfies readonly BindableSetting[];

/** A contact detail a preview can show a sample of. */
type SampleDetail = (typeof SAMPLE_CONTACT_DETAILS)[number];

/**
 * What an item preview is drawn with: its context and, for the person's own item, what tells
 * which samples it shows and why it shows nothing (#1772, #1785).
 */
export type ItemContext = {
  readonly context: RenderContext;
  readonly own?: OwnItemContext | undefined;
};

/** What tells what the person's own item shows of the samples, or why it shows nothing. */
type OwnItemContext = {
  /** The item's context without any sample. */
  readonly bare: RenderContext;
  /** Each sample filled in, with the context it alone is filled into. */
  readonly samples: readonly { readonly detail: SampleDetail; readonly context: RenderContext }[];
  /** The canvas's context, its hints and all, without the samples: why it shows nothing. */
  readonly hinted: RenderContext;
};

/**
 * What *Style this ‹kind›…* draws the person's own item with (#1772): the canvas's Site Settings
 * (`bindings`), so it shows the site's own contact details as the page does. A contact detail the
 * site hasn't set is {@link previewContext}'s sample, so Contact buttons without any still show
 * their look; the preview then says so. Without the logo, which a preview can't draw (no Media),
 * and without the canvas's hints, which are the editor's words, not the site (§8.2): a button
 * without its link is greyed out without them, as the Add panel's.
 */
function ownItemContext(bindings: SiteBindings): ItemContext {
  const { logo: _logo, logoOnDark: _logoOnDark, ...canvas } = bindings;
  const {
    emptySetting: _emptySetting,
    socialHint: _socialHint,
    formHint: _formHint,
    elementHint: _elementHint,
    ...shown
  } = canvas;
  const bare: RenderContext = { ...EDITOR_RENDER_CONTEXT, ...shown, ...UNLINKED_BUTTONS };
  const samples = sampleSettings();
  /** `bare` with the samples of `details` filled in. */
  const filled = (details: readonly SampleDetail[]): RenderContext => {
    const sampled = new Set<BindableSetting>(details);
    return {
      ...bare,
      setting: (key) => bindings.setting(key) ?? (sampled.has(key) ? samples[key] : undefined),
    };
  };
  const missing = SAMPLE_CONTACT_DETAILS.filter((key) => bindings.setting(key) === undefined);
  return {
    context: missing.length === 0 ? bare : filled(missing),
    own: {
      bare,
      samples: missing.map((detail) => ({ detail, context: filled([detail]) })),
      hinted: { ...EDITOR_RENDER_CONTEXT, ...canvas },
    },
  };
}

/**
 * {@link ownItemContext} for the site's settings now (#1772): the same object until they change,
 * as `settingsNow` gives the same until then, so a preview shown draws again only for a change.
 */
export function ownItemContexts<Settings>(
  settingsNow: () => Settings,
  bindingsOf: (settings: Settings) => SiteBindings,
): () => ItemContext {
  let drawnFrom: { readonly settings: Settings; readonly context: ItemContext } | undefined;
  return () => {
    const settings = settingsNow();
    if (drawnFrom === undefined || drawnFrom.settings !== settings) {
      drawnFrom = { settings, context: ownItemContext(bindingsOf(settings)) };
    }
    return drawnFrom.context;
  };
}

/**
 * What a preview is drawn with (#1175, #1450): the editor's context, with sample contact details,
 * opening hours, posts and social profiles where a section shows the site's, a sample post for a
 * Blog's design to show (its tags, its address to share), and the space a picture takes and an
 * embed's empty frame where there's none yet (never the video or map, which would load from the web). What it looks like once filled in, never the site's own details, and none
 * of the canvas's hints. Addresses are reserved ones (`example.com`), and nothing in it loads
 * anything.
 */
export function previewContext(): RenderContext {
  const settings = sampleSettings();
  // The newest post, as its page would show it, with two tags.
  const newest = samplePost(t("add.sample.post1"), 11);
  const posts: SiteCollection = {
    id: "sample-blog",
    name: "",
    folder: SAMPLE_FOLDER,
    items: [newest, samplePost(t("add.sample.post2"), 10), samplePost(t("add.sample.post3"), 9)],
  };
  const tags = [t("add.sample.tag1"), t("add.sample.tag2")];
  const item: Readonly<Record<string, ItemValue>> = {
    ...newest.values,
    tags: {
      kind: "tags",
      tags: tags.map((name) => ({ name, path: tagPath(SAMPLE_FOLDER, name) })),
    },
  };
  return {
    ...EDITOR_RENDER_CONTEXT,
    setting: (key) => settings[key],
    openingHours: [
      { days: ["mon", "tue", "wed", "thu", "fri"], opens: "09:00", closes: "17:00" },
      { days: ["sat"], opens: "10:00", closes: "14:00" },
    ],
    posts: () => posts,
    socialProfiles: SAMPLE_PROFILES,
    item: (field) => item[field],
    pageAddress: exportedAddress(SAMPLE_ADDRESS, newest.path),
    // Defined, so an image not chosen yet draws the space it takes, as on the canvas: a Gallery's,
    // a logo's, a team member's photo.
    emptyImage: () => null,
    emptyEmbed: true,
    ...UNLINKED_BUTTONS,
  };
}

/** Each kind's {@link sampleNode}, by library: made once, so its drawing is kept. */
const sampleNodes = new WeakMap<ComponentLibrary, Map<string, NodeDoc>>();

/**
 * `type`'s node as a preview draws it (#1175, #1450): its defaults, with its definition's `sample`
 * over them, which shows what it holds once filled in and never goes on a page. The same object
 * each time, so its drawing is kept; none for a type `library` doesn't have.
 */
export function sampleNode(library: ComponentLibrary, type: string): NodeDoc | undefined {
  const definition = library.components[type];
  if (definition === undefined) return undefined;
  let nodes = sampleNodes.get(library);
  if (nodes === undefined) {
    nodes = new Map();
    sampleNodes.set(library, nodes);
  }
  let node = nodes.get(type);
  if (node === undefined) {
    node = {
      type,
      props: {
        ...structuredClone(definition.defaults),
        ...structuredClone(definition.sample ?? {}),
        id: "preview",
      },
    };
    nodes.set(type, node);
  }
  return node;
}

/** `node` as the export writes it, in `theme` with its kind's look, with the CSS its classes need. */
async function drawNode(
  source: Pick<PreviewSource, "library" | "compileCss">,
  node: NodeDoc,
  theme: Theme,
  base: RenderContext = DEFAULT_ITEM_CONTEXT,
  own?: OwnItemContext,
): Promise<Drawn | undefined> {
  // With the theme's look for its kind, as the canvas will draw it once added (3.12).
  const drawn = (context: RenderContext) =>
    renderNodesToHtml(
      [node],
      source.library,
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
    candidates: [...new Set(classesOfHtml(html))].sort(),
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

/**
 * A preview that draws its section as it is shown, then keeps it, and draws it again once what it
 * is drawn from (`theme`, `node`) has changed while it is shown (#613): Theme Studio's kinds as
 * their look changes, the Add panel's as the theme does.
 */
function SectionPreview({
  draw,
  subscribe,
  theme,
  node,
  fit,
}: {
  readonly draw: (node: NodeDoc | undefined, theme: Theme) => Promise<Drawn | undefined>;
  readonly subscribe: (listener: () => void) => () => void;
  readonly theme: () => Theme;
  readonly node: () => NodeDoc | undefined;
  /** How it's fitted to the preview: a library section that floats at its own size (#1725). */
  readonly fit: ItemFit;
}) {
  const [drawn, setDrawn] = useState<Drawn | undefined>(undefined);
  // The same objects until they change: the site is immutable.
  const shownTheme = useSyncExternalStore(subscribe, theme);
  const shownNode = useSyncExternalStore(subscribe, node);
  useEffect(() => {
    let current = true;
    void draw(shownNode, shownTheme).then((result) => {
      if (current) setDrawn(result);
    });
    return () => {
      current = false;
    };
  }, [draw, shownTheme, shownNode]);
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
   * Each item's drawing, with the node and theme it was drawn from: drawn again once either
   * changes (a shared section or the theme edited; both are new objects then).
   */
  const drawings = new Map<
    string,
    {
      readonly node: NodeDoc;
      readonly theme: Theme;
      readonly drawing: Promise<Drawn | undefined>;
    }
  >();
  const drawers = new Map<
    string,
    (node: NodeDoc | undefined, theme: Theme) => Promise<Drawn | undefined>
  >();
  // Library sections are drawn as they look once filled in (#1175); shared ones as the site has them.
  const sampleContext = previewContext();
  const contextOf = (item: PreviewItem) =>
    item.sharedSectionId === undefined ? sampleContext : EDITOR_RENDER_CONTEXT;
  // Whether each node, drawn as its item is, shows anything: no card for one that shows nothing.
  const shown = new WeakMap<NodeDoc, boolean>();
  const showsSomething = (item: PreviewItem, node: NodeDoc) => {
    let shows = shown.get(node);
    if (shows === undefined) {
      shows = showsAnything(renderNodesToHtml([node], source.library, contextOf(item)));
      shown.set(node, shows);
    }
    return shows;
  };
  const nodeOf = (item: PreviewItem): NodeDoc | undefined => {
    if (item.sharedSectionId !== undefined) return source.sharedSection(item.sharedSectionId);
    const definition = source.library.components[item.type];
    // An element when its place is left out.
    if (definition === undefined || !places.has(definition.place ?? "element")) return undefined;
    return sampleNode(source.library, item.type);
  };
  const drawerFor = (item: PreviewItem) => {
    let drawer = drawers.get(item.type);
    if (drawer === undefined) {
      drawer = (node, theme) => {
        if (node === undefined) return Promise.resolve(undefined);
        const kept = drawings.get(item.type);
        if (kept !== undefined && kept.node === node && kept.theme === theme) return kept.drawing;
        const drawing = drawNode(source, node, theme, contextOf(item)).catch((error: unknown) => {
          // No preview: the Add panel shows the section's name alone.
          reportFailure("add.preview", error);
          return undefined;
        });
        drawings.set(item.type, { node, theme, drawing });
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
        fit={item.sharedSectionId === undefined ? itemFit(source.library, item.type) : "page"}
        draw={drawerFor(item)}
        subscribe={subscribe}
        theme={themeFor(theme)}
        node={nodeFor(item)}
      />
    );
  };
}

/** The widths an item's preview draws it at, in CSS pixels: the canvas's Desktop and Mobile. */
const ITEM_WIDTHS = { desktop: 1280, mobile: 375 } as const;

/** A device an item's preview draws it for (3.13a). */
type ItemDevice = keyof typeof ITEM_WIDTHS;

/** How tall a preview is while it hasn't been drawn yet, in CSS pixels. */
const ITEM_PLACEHOLDER_HEIGHT = 80;

/**
 * How an item is fitted to its preview's place (#1712): a section (or a layout) as a page, drawn at
 * the device's width and scaled down to the place's; an element at its own size, as it would be in
 * a column as wide as the place, so a Button or a Divider isn't a strip too thin to see.
 */
export type ItemFit = "page" | "own";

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
const BOX_WIDTH_PROPERTY = "--wf-box-width";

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
}: {
  readonly drawn: Drawn;
  readonly device: ItemDevice;
  readonly fit: ItemFit;
  readonly themePreview?: ThemePreviewStore | undefined;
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
  const page = [
    "<!doctype html>",
    `<html data-theme="${drawn.theme}"><head><meta charset="utf-8"><style>`,
    [...drawn.fontFaces, drawn.css, "body { margin: 0; }", ...(own ? [OWN_BOX_CSS] : [])].join(
      "\n",
    ),
    `</style></head><body class="${drawn.pageClass}">${drawn.html}</body></html>`,
  ].join("");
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
  // As drawn: the page or the box scaled, at least the least height, the drawing in its middle.
  const drawnWidth = own ? boxWidth : width * scale;
  const drawnHeight = height * scale;
  const shownHeight = height === 0 ? undefined : Math.max(drawnHeight, OWN_BOX.minHeight);
  const offset = {
    x: own ? (boxWidth - boxWidth * scale) / 2 : 0,
    y: shownHeight === undefined ? 0 : (shownHeight - drawnHeight) / 2,
  };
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
          onLoad={measure}
          style={{
            width,
            height: height || ITEM_PLACEHOLDER_HEIGHT / scale,
            border: 0,
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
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
  style.textContent = themeValuesCss(preview.theme);
}

/**
 * Draws an item, in `theme` when given (a draft look, 4.10), else the site's: the same drawing for
 * every device while the item and theme are the same.
 */
type ItemDrawer = (
  node: NodeDoc,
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
  subscribe,
  note,
}: {
  readonly draw: ItemDrawer;
  readonly node: NodeDoc;
  readonly device: ItemDevice;
  readonly fit: ItemFit;
  readonly theme?: Theme | undefined;
  readonly themePreview?: ThemePreviewStore | undefined;
  /** What it's drawn with now: the same object until Site Settings change (#1772). */
  readonly context: () => ItemContext;
  readonly subscribe?: ((listener: () => void) => () => void) | undefined;
  /** Whether it says what the previews show, under it: the first of them shown does (#1785). */
  readonly note: boolean;
}) {
  // Drawn again once what it's drawn with changes while it's shown: a contact detail typed in Site
  // Settings with Style This… open (#1772).
  const shownContext = useSyncExternalStore(subscribe ?? NO_CHANGES, context);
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
        void draw(node, theme, shownContext).then((result) => {
          if (!current || result === undefined) return;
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
  }, [draw, node, theme, fit, shownContext]);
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
            details: SAMPLE_LIST.format(
              drawn.drawn.samples.map((detail) => t(`style.preview.sample.${detail}`)),
            ),
            section: t("site.settings.section.contact"),
          })}
        </p>
      )}
    </>
  );
}

/** "phone number and email address": in English, as the editor is (#1785). */
// British English, as the app's words are: no comma before "and" (#1736).
export const SAMPLE_LIST = new Intl.ListFormat("en-GB", { type: "conjunction" });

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

/**
 * *Style this ‹kind›…*'s previews (3.13a, CT-2): the item itself, as the person is styling it, on
 * Desktop or Mobile in the site's theme with its kind's look, or in `theme` when given (Theme
 * Studio's before and after, 4.10), drawn again as it changes. Both devices draw from one compile
 * of its CSS for each state of the item and theme (3.13a review); a before and after are kept
 * both, so switching between them draws nothing again.
 *
 * Drawn in `context`: Theme Studio's kinds and sample page with {@link previewContext}'s sample
 * details (#1450); the person's own item with what the canvas draws it with ({@link
 * ownItemContext}, #1772), a getter that gives a new context once Site Settings change, drawing the
 * preview shown again; or, without one, the editor's context. With `note` (unless false), a
 * preview says under it what the previews show of the samples, or why an item shows nothing
 * (#1785): the first device shown does, once for all.
 */
export function createItemPreviews(
  source: Omit<PreviewSource, "sharedSection">,
  context?: RenderContext | (() => ItemContext),
): (node: NodeDoc, device: ItemDevice, theme?: Theme, note?: boolean) => ReactNode {
  const contextNow =
    typeof context === "function" ? context : fixedContext(context ?? DEFAULT_ITEM_CONTEXT);
  // Each drawing by the node, theme and context it's drawn from: one changed draws it again.
  const drawings = new WeakMap<
    NodeDoc,
    WeakMap<Theme, WeakMap<ItemContext, Promise<Drawn | undefined>>>
  >();
  const draw: ItemDrawer = (node, given, shown) => {
    const theme = given ?? source.theme();
    const drawnWith = shown ?? contextNow();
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
    const drawing = drawNode(source, node, theme, drawnWith.context, drawnWith.own).catch(
      (error: unknown) => {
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
      fit={itemFit(source.library, node.type)}
      theme={theme}
      themePreview={source.themePreview}
      context={contextNow}
      subscribe={source.subscribe}
    />
  );
}

/** A context that never changes, as the same object each time. */
function fixedContext(context: RenderContext): () => ItemContext {
  const fixed = { context };
  return () => fixed;
}
