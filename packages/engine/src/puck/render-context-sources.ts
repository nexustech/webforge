import type { RenderContext, SiteBindings } from "@webforge/site-components";

/** Where a part of the canvas's render context comes from. */
type Source =
  | "editor"
  | "setNavigation"
  | "setImages"
  | "setPreviews"
  | "setLooks"
  | "setDarkGrounds"
  | "setStriped"
  | "setOwnMargins"
  | "setSettings"
  | "setItem"
  | "setPosts"
  | "setDrawings"
  | "page"
  | "export";

/**
 * Which `CanvasEngine` method gives each part of the canvas's render context (#367): the editor's
 * own canvas defaults, the method that sets it, or none for a part only the export sets. A part added to `RenderContext` fails to compile
 * until it's listed here, so the engine says where it comes from. Site Settings' bindings, and only
 * they, come from `setSettings`, which replaces all of them at once (a binding left out goes) and
 * nothing else.
 */
export const RENDER_CONTEXT_SOURCES = {
  navigation: "setNavigation",
  // Each page's link, which a Footer's Menu links can add (HF-8).
  pageLinks: "setNavigation",
  link: "editor",
  href: "editor",
  image: "setImages",
  emptyImage: "setImages",
  // Only the editor's previews draw an embed's empty frame (#1450); the canvas shows its hint.
  emptyEmbed: "export",
  previews: "setPreviews",
  // The theme's looks (3.12): the editor sets them again when the theme changes.
  looks: "setLooks",
  // The theme's Animations (5.44): only the export plays an entrance, so the canvas shows every
  // section still, on purpose; Layers marks the ones that follow the theme (5.46).
  animations: "export",
  // The theme's dark colours, where the Header shows the logo for dark backgrounds (HH-2): the
  // editor sets them again when the theme changes.
  darkGrounds: "setDarkGrounds",
  // Whether the theme stripes the page (2.13d): the editor sets it again when the theme changes.
  striped: "setStriped",
  // Whether the site's own code sets margins (#2809): the editor sets it again as the code changes.
  ownMargins: "setOwnMargins",
  // Never on the canvas, which always shows Custom Code sanitised.
  rawCustomCode: "export",
  // The Footer's Cookie settings: only an exported site has a consent banner to reopen.
  cookieSettings: "export",
  // The Contact buttons at their corner: on the canvas they stay on the page, to be selected.
  pinned: "export",
  // A form's thank-you page: an absolute address on the site, which only the export knows.
  thanksPage: "export",
  // Netlify Forms send only from a site Netlify serves, which only a publish to Netlify builds.
  netlifyForms: "export",
  // The canvas loads every image as it comes into view; only the export knows the first section.
  firstSection: "export",
  // The section whose title is the page's main heading (#1173): found again as the page changes.
  pageHeading: "page",
  // The Header joined to the page's first section (HH-1): found again as the page changes.
  joinedHeader: "page",
  // The first section filling the window under the Header's own band (HH-4): found with it.
  belowHeader: "page",
  // Whether the Footer's columns show anything (#2983): found again as the page or the menu changes.
  footerColumns: "page",
  // The section that takes a short page's spare height (#2809): the canvas's own CSS moves it.
  spareHeight: "export",
  // The post shown, on a Blog's post (6.10a): set again when the page shown or its fields change.
  item: "setItem",
  emptyItem: "setItem",
  // The post's address on the web, for Share buttons (6.17b): set with its fields.
  pageAddress: "setItem",
  // The site's posts, for Latest posts (6.10b): set again when they change.
  posts: "setPosts",
  // What the site's own components drew (C4): set again as each drawing arrives.
  drawing: "setDrawings",
  setting: "setSettings",
  emptySetting: "setSettings",
  openingHours: "setSettings",
  socialProfiles: "setSettings",
  logo: "setSettings",
  logoOnDark: "setSettings",
  socialHint: "setSettings",
  language: "setSettings",
  siteText: "setSettings",
  formService: "setSettings",
  formHint: "setSettings",
  elementHint: "setSettings",
} as const satisfies Record<keyof SiteBindings, "setSettings"> &
  Record<Exclude<keyof RenderContext, keyof SiteBindings>, Exclude<Source, "setSettings">>;

/**
 * The parts of the render context the canvas sets: all but those only the export does. What draws
 * the page as the canvas may (the collection of its CSS classes, #2955) names each of them.
 */
export type CanvasContextPart = {
  [Part in keyof typeof RENDER_CONTEXT_SOURCES]: (typeof RENDER_CONTEXT_SOURCES)[Part] extends "export"
    ? never
    : Part;
}[keyof typeof RENDER_CONTEXT_SOURCES];

/** A render context's parts that don't come from Site Settings. */
export type CanvasParts = Omit<RenderContext, keyof SiteBindings>;

/**
 * `context` split by {@link RENDER_CONTEXT_SOURCES}: Site Settings' bindings, and every other part
 * as it is. A default added to the editor's render context lands on its side of the split without
 * the engine naming it.
 */
export function splitRenderContext(context: RenderContext): {
  readonly parts: CanvasParts;
  readonly bindings: SiteBindings;
} {
  const parts: Record<string, unknown> = {};
  const bindings: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(context)) {
    const source: string | undefined = (RENDER_CONTEXT_SOURCES as Record<string, string>)[key];
    (source === "setSettings" ? bindings : parts)[key] = value;
  }
  // Each key went where its type says: the map is checked against both types above.
  return { parts: parts as CanvasParts, bindings: bindings as SiteBindings };
}

/**
 * A change to the canvas's parts: a part given a value takes it, and an optional one given
 * `undefined` goes. A part the context always has (its image lookup, its navigation) can't be
 * given `undefined`.
 */
export type PartsChange = {
  readonly [Key in keyof CanvasParts]?: undefined extends CanvasParts[Key]
    ? CanvasParts[Key] | undefined
    : CanvasParts[Key];
};

/** `parts` with `change` made (#1975): what each setter of the engine does to its own parts. */
export function withParts(parts: CanvasParts, change: PartsChange): CanvasParts {
  const next: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parts)) if (!(key in change)) next[key] = value;
  for (const [key, value] of Object.entries(change)) if (value !== undefined) next[key] = value;
  // The parts kept, and the changed ones given values: each a part of `CanvasParts` already.
  return next as CanvasParts;
}
