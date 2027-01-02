import type { CanvasContextPart, CanvasEngine, Unsubscribe } from "@webforge/engine";
import { CANVAS_EVEN_SECTIONS } from "@webforge/engine/puck-dom";
import type { ReadonlyStore } from "@webforge/history";
import {
  anchorsIn,
  collectionOf,
  cssVariablesUsed,
  eachNode,
  expandSharedCopies,
  type ItemValue,
  isSharedCopy,
  mediaIdSchema,
  type NodeDoc,
  type PageId,
  type SiteCollection,
  type SiteDoc,
  textOnNamesIn,
  unescapeHtml,
} from "@webforge/model";
import type { UsedSelectors } from "@webforge/site-check";
import {
  BOX_CLASS_SAFELIST,
  boxFieldClasses,
  boxPxRules,
  type ComponentLibrary,
  EDITOR_RENDER_CONTEXT,
  FIRST_SCREEN_CLASSES,
  fillClasses,
  joinedButtonClasses,
  joinedHeaderOf,
  type NavLink,
  PAGE_TEXT_KEY,
  POSTS_PER_PAGE,
  pageIdsOf,
  type RenderContext,
  type ResolvedImage,
  renderNodesToHtml,
  SPARE_HEIGHT_CLASSES,
  underHeaderPxClasses,
  walkNodes,
} from "@webforge/site-components";
import { themeValuesCss } from "@webforge/themes";
import { createStore, type StoreApi } from "zustand/vanilla";
import {
  CANDIDATE_LENGTH_MAX,
  type CanvasCssRequest,
  type CanvasCssResult,
} from "../../shared/ipc/canvas.js";
import { reportFailure } from "../log.js";
import type { EditorSession } from "./editor-session.js";
import { themePreviewOf } from "./theme-preview.js";

/** Compiles canvas CSS; in the app, `window.webforge.canvas.compileCss`. */
export type CompileCanvasCss = (request: CanvasCssRequest) => Promise<CanvasCssResult>;

/** How long the document must stay unchanged before its classes are collected again. */
export const SITE_CSS_DEBOUNCE_MS = 300;

/**
 * How long the canvas waits before it sends a failed compile again, after each failure in a row
 * that may pass on another try (#2595): four more tries, 15 s of waiting between them on top of the
 * tries' own time. After the last, it waits for the next change or Try again. `CanvasCover` says
 * the styles failed at 15 s whatever the tries' progress, and goes if a later one passes.
 */
export const SITE_CSS_RETRY_DELAYS_MS: readonly number[] = [1_000, 2_000, 4_000, 8_000];

/**
 * Whether the canvas's styles have failed for good: before any were shown (#2595), which
 * `CanvasCover` says, or since (#3162), which a notice does (`tellCanvasOutdated`); and Try again.
 * The canvas areas provide one for the window; each canvas connected to it ({@link connectSiteCss})
 * sets it and answers its `retry`.
 */
export type SiteCssStatus = {
  /** `true` once the compiles have stopped with nothing shown; `false` once styles are shown. */
  readonly failed: StoreApi<boolean>;
  /**
   * `true` once the compiles have stopped while older styles are shown, so the last changes may
   * not look right; `false` once newer ones are.
   */
  readonly outdated: StoreApi<boolean>;
  /** Asks the connected canvas for its styles again, from the first try, and clears both. */
  readonly retry: () => void;
  /** Answers `retry` with `again` until the returned function is called. */
  readonly connect: (again: () => void) => () => void;
};

/** A {@link SiteCssStatus}, not failed, with no canvas connected. */
export function createSiteCssStatus(): SiteCssStatus {
  const failed = createStore<boolean>(() => false);
  const outdated = createStore<boolean>(() => false);
  const clear = () => {
    failed.setState(false, true);
    outdated.setState(false, true);
  };
  let again: (() => void) | undefined;
  return {
    failed,
    outdated,
    retry: () => {
      clear();
      again?.();
    },
    connect: (next) => {
      again = next;
      return () => {
        if (again === next) again = undefined;
        clear();
      };
    },
  };
}

/**
 * The classes of each list of nodes rendered so far. The document shares unchanged lists between
 * versions, so after an edit only the changed page is rendered again; after another list of
 * components (#2158), every page.
 */
const classesOfList = new WeakMap<
  readonly NodeDoc[],
  {
    readonly library: ComponentLibrary;
    readonly looks: RenderContext["looks"];
    readonly classes: readonly string[];
    readonly ids: readonly string[];
  }
>();

/** The image every placed image renders as while classes are collected: which one never matters. */
const PLACEHOLDER_IMAGE: ResolvedImage = {
  sources: [],
  src: "",
  fallback: { type: "image/png", srcset: "" },
  width: 1,
  height: 1,
  alt: "",
};

/** The post the collected classes' Blog holds, by field: one of each kind of value. */
const PLACEHOLDER_POST: Readonly<Record<string, ItemValue>> = {
  title: { kind: "text", text: "Post" },
  date: { kind: "date", date: "2026-01-01" },
  summary: { kind: "text", text: "Summary" },
  picture: { kind: "image", mediaId: mediaIdSchema.parse("picture") },
  tags: { kind: "tags", tags: [{ name: "Tag", path: "blog/tag/tag" }] },
};

/** A Blog of `count` posts, all {@link PLACEHOLDER_POST}. */
const blogOf = (count: number): SiteCollection => ({
  id: "blog",
  name: "Blog",
  folder: "blog",
  items: Array.from({ length: count }, (_, index) => ({
    pageId: `post-${index}`,
    path: `blog/post-${index}`,
    values: PLACEHOLDER_POST,
  })),
});

/**
 * Each part of what the canvas draws the site with, `filled` in and `empty`: what an element shows
 * with it and without (#371, #2955). A side left out has the part as {@link EDITOR_RENDER_CONTEXT}
 * has it, if at all; the last parts leave out both, with why they change no class here. A part added
 * to what the canvas sets fails to compile until it's in this table.
 */
export const PARTS: {
  readonly [Part in CanvasContextPart]: {
    readonly filled?: RenderContext[Part];
    readonly empty?: RenderContext[Part];
  };
} = {
  image: { filled: () => PLACEHOLDER_IMAGE, empty: () => null },
  emptyImage: { filled: () => "", empty: () => "" },
  // The Header's logo (HF-1), and the one for dark backgrounds on a joined Header over a dark
  // colour (HH-2), which a Header that stays at the top swaps for the logo once scrolled.
  logo: { filled: "logo" },
  logoOnDark: { filled: "logo" },
  darkGrounds: { filled: { colors: ["neutral"], inverse: [] } },
  // A Header joined to its first section (HH-1), with the classes of its own it then has, and one
  // on its own band above a section that fills the window (HH-4). The section's text colours it
  // takes are the section's, its buttons' are added for each list (`joinedClasses`), and the
  // section's room for it is in `BOX_CLASS_SAFELIST`.
  joinedHeader: {
    filled: { section: "", inverse: false, text: "", around: PAGE_TEXT_KEY, grounds: ["neutral"] },
  },
  belowHeader: { empty: "below" },
  // A Footer with something in its columns, over its ruled line, and one with nothing in them
  // (#2983), whatever the document has: the first thing dropped in finds the line's classes there.
  footerColumns: { filled: "shown", empty: "none" },
  // A phone number and an email address that work, as Contact buttons draw only for those.
  setting: {
    filled: (key) => (key === "contact.email" ? "a@example.com" : "+441632960000"),
    empty: () => undefined,
  },
  emptySetting: { empty: () => "" },
  openingHours: { filled: [{ days: ["mon"], opens: "09:00", closes: "17:00" }] },
  socialProfiles: { filled: [{ network: "facebook", url: "https://example.com" }] },
  socialHint: { empty: () => "" },
  formService: { filled: { kind: "formspree", formId: "abcd" } },
  formHint: { empty: () => "" },
  elementHint: { empty: () => "" },
  // A page, a button and a submenu, the page shown among each.
  navigation: {
    filled: [
      { label: "Page", href: "#", current: true },
      { label: "Button", href: "#", current: true, button: true },
      {
        label: "Submenu",
        current: true,
        children: [
          { label: "Page", href: "#", current: true },
          { label: "Other", href: "#", current: false },
        ],
      },
    ],
    empty: [],
  },
  // More posts than one of the Blog's own pages lists, so it links to the older ones.
  posts: { filled: () => blogOf(POSTS_PER_PAGE + 1), empty: () => blogOf(0) },
  // On a post, and on a page that isn't one, where what is bound to a post shows its own text.
  item: { filled: (field) => PLACEHOLDER_POST[field] },
  pageAddress: { filled: "https://example.com" },
  // The hint for a field the post hasn't filled in, in the element that shows the field's value.
  emptyItem: {},
  // The pages a list's own fields choose, added as it is collected ({@link pageLinksOf}).
  pageLinks: {},
  // Words, and where a link goes: never how either looks.
  siteText: {},
  language: {},
  link: {},
  href: {},
  // An attribute on an element, which the canvas's own CSS styles.
  previews: {},
  // A title's tag, not its classes.
  pageHeading: {},
  // The site's own, added as each list is collected (`listCollect`).
  looks: {},
  // Which section takes a short page's spare height, whose classes only the export draws.
  striped: {},
  ownMargins: {},
  // The classes in what the site's own components drew come with it (`DrawnClasses`).
  drawing: {},
};

/** The editor's context with {@link PARTS} as `side` has them. */
export const contextWith = (side: "filled" | "empty"): RenderContext => ({
  ...EDITOR_RENDER_CONTEXT,
  // Each part under its own name, with a value of its type: `PARTS` is checked above.
  ...(Object.fromEntries(
    Object.entries(PARTS).flatMap(([part, values]) =>
      values[side] === undefined ? [] : [[part, values[side]]],
    ),
  ) as Partial<RenderContext>),
});

/**
 * What classes are collected with (#371, #2955): the editor's context, rendered twice, once with
 * every part the canvas can fill in filled in, and once with none. The canvas can show an element
 * either way at any moment (an image picked, or removed from Media, a first post added, a phone
 * number typed), so both are compiled before it does. With the editor's context alone, an element
 * without its images, posts or details rendered nothing, so none of its classes were compiled.
 *
 * They're constants, never the site's own: only whether a part is there changes an element's
 * classes, never what it says, so a change to Media, the Blog or Site Settings collects nothing
 * again. A page whose first section changes collects nothing again either, its Header collected
 * joined and not. A top padding in px has no class in the safelist (C4a): each px top collected
 * adds its own room for the Header (`underHeaderPxClasses`), whichever section it is.
 *
 * The canvas alone draws some of these classes (a hint's line, a button without its link), and a
 * site may lack what others need, so {@link siteSelectors} counts a class as used that no exported
 * page has: a rule in `custom.css` wrongly said to match nothing would be worse.
 */
const CLASS_CONTEXTS: readonly RenderContext[] = [contextWith("filled"), contextWith("empty")];

/** The class names in static `html`, in order, repeats included. */
export function classesOfHtml(html: string): string[] {
  const found: string[] = [];
  for (const match of html.matchAll(/\sclass="([^"]*)"/g)) {
    // React escapes `&`, `<`, `>` and quotes in attributes; Tailwind needs the raw class name
    // (`[&>*:first-child]:col-span-2`). The same rule as the export pipeline's classCandidates,
    // which the renderer can't import.
    found.push(...(match[1] ?? "").split(/\s+/).map(unescapeHtml));
  }
  return found.filter((name) => name !== "");
}

/**
 * `classes` as a compile of the canvas's CSS takes them: sorted, without duplicates, and without
 * any too long for it, as one of those in Custom Code, an Advanced class or what the site's own
 * component drew would have the whole compile refused.
 */
export const cssCandidates = (classes: readonly string[]): string[] =>
  [...new Set(classes)].filter((name) => name.length <= CANDIDATE_LENGTH_MAX).sort();

/** The ids in static `html`, in order. */
export const idsOfHtml = (html: string): string[] =>
  [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => (match[1] ?? "").replaceAll("&amp;", "&"));

/**
 * `nodes`' classes and ids as collected already, with `library` and the theme's `looks`; none when
 * either changed since (a site's own component added, say: C1), so they're collected again.
 */
function keptCollect(
  nodes: readonly NodeDoc[],
  library: ComponentLibrary,
  looks: RenderContext["looks"],
): { readonly classes: readonly string[]; readonly ids: readonly string[] } | undefined {
  const kept = classesOfList.get(nodes);
  return kept !== undefined && kept.library === library && kept.looks === looks ? kept : undefined;
}

/**
 * The classes of the site's own components in `nodes`, which render nothing here, but for those of
 * what each drew, which come with the drawing (C4): the Advanced ones typed for them, and those of
 * the rich text and pictures the canvas puts in (#2163).
 */
function classesOfOwn(nodes: readonly NodeDoc[], library: ComponentLibrary): string[] {
  return [...eachNode(nodes)]
    .flatMap(({ node }) => {
      const def = library.components[node.type];
      if (def?.stored === undefined) return [];
      return [
        ...(node.props.advanced?.className?.split(/\s+/) ?? []),
        ...fillClasses(def, node.props),
      ];
    })
    .filter((name) => name !== "");
}

/**
 * A link to each page the fields of `nodes` choose (a Footer's own small links, the pages its Menu
 * links adds), as those draw only the links to them. From the nodes alone, whether the site has the
 * page or not, so what's collected still changes only with the list.
 */
function pageLinksOf(nodes: readonly NodeDoc[], library: ComponentLibrary): NavLink[] {
  const ids = [...eachNode(nodes)].flatMap(({ node }) =>
    Object.entries(library.components[node.type]?.fields ?? {})
      .filter(([, field]) => field.kind === "pages")
      .flatMap(([name]) => [...pageIdsOf(node.props[name])]),
  );
  return [...new Set(ids)].map((pageId) => ({ pageId, label: "Page", href: "#", current: false }));
}

/** The classes and ids of `nodes` as they render, collected once for each list (see above). */
function listCollect(
  nodes: readonly NodeDoc[],
  session: Pick<EditorSession, "library">,
  looks: RenderContext["looks"],
): { readonly classes: readonly string[]; readonly ids: readonly string[] } {
  const { library } = session;
  // Drawn with the theme's looks (3.12) and the site's components: a change to either collects the
  // list's classes again.
  const kept = keptCollect(nodes, library, looks);
  if (kept !== undefined) return kept;
  // Hidden elements too: the canvas shows them, dimmed, so it needs their styles (#142).
  const own = { pageLinks: pageLinksOf(nodes, library), ...(looks === undefined ? {} : { looks }) };
  const html = CLASS_CONTEXTS.map((context) =>
    renderNodesToHtml(nodes, library, { ...context, ...own }, { includeHidden: true }),
  );
  const collected = {
    library,
    looks,
    classes: [...html.flatMap(classesOfHtml), ...classesOfOwn(nodes, library)],
    ids: html.flatMap(idsOfHtml),
  };
  classesOfList.set(nodes, collected);
  return collected;
}

const listClasses = (
  nodes: readonly NodeDoc[],
  session: EditorSession,
  looks: RenderContext["looks"],
): readonly string[] => listCollect(nodes, session, looks).classes;

/** Whether `nodes`' classes are collected already ({@link keptCollect}): if not, a page at a time (#895). */
const listCollected = (
  nodes: readonly NodeDoc[],
  session: Pick<EditorSession, "library">,
  looks: RenderContext["looks"],
): boolean => keptCollect(nodes, session.library, looks) !== undefined;

/** The first of `lists` whose classes and ids aren't collected yet, or none. */
const notCollected = (
  lists: readonly (readonly NodeDoc[])[],
  session: Pick<EditorSession, "library">,
  looks: RenderContext["looks"],
) => lists.find((nodes) => !listCollected(nodes, session, looks));

/** Each shared section's list of nodes: the section alone, the same list while it's unchanged. */
const sharedListOf = new WeakMap<NodeDoc, readonly NodeDoc[]>();

/**
 * A shared section as a list of nodes whose classes are collected (6.8, #1956): a page holds its
 * copies as references, which render nothing, so the section is collected on its own, once however
 * many copies show it, as they draw it but for their ids. The document keeps an unchanged section
 * between versions, and this keeps its list with it, so its classes are collected again only once
 * it changes.
 */
function sharedList(section: NodeDoc): readonly NodeDoc[] {
  const kept = sharedListOf.get(section);
  if (kept !== undefined) return kept;
  const list = [section];
  sharedListOf.set(section, list);
  return list;
}

/** The lists of the shared sections `content` has copies of, each once, in the order shown. */
function copiedLists(site: SiteDoc, content: readonly NodeDoc[]): readonly (readonly NodeDoc[])[] {
  const ids = new Set(content.filter(isSharedCopy).map((copy) => copy.props.sharedSectionId));
  return [...ids].flatMap((id) => {
    const entry = Object.hasOwn(site.sharedSections, id) ? site.sharedSections[id] : undefined;
    return entry === undefined ? [] : [sharedList(entry.section)];
  });
}

/**
 * The site's lists of nodes whose classes are collected: the Header, the Footer, each Blog's design
 * (6.10a), each page and each shared section (#1956).
 */
function siteLists(site: SiteDoc): readonly (readonly NodeDoc[])[] {
  return [
    site.layout.header,
    site.layout.footer,
    ...Object.values(site.collections).flatMap((each) => [each.design.before, each.design.after]),
    ...Object.values(site.pages).map((page) => page.doc.content),
    ...Object.values(site.sharedSections).map((entry) => sharedList(entry.section)),
  ];
}

/**
 * The classes of the Header's buttons where it's joined to the first section of `content` (#2979):
 * they go by that section, which the Header, collected alone, doesn't know.
 */
function joinedClasses(
  content: readonly NodeDoc[],
  site: SiteDoc,
  { library }: Pick<EditorSession, "library">,
): string[] {
  const { header } = site.layout;
  const joined =
    content === header ? undefined : joinedHeaderOf({ header, content }, library, site.theme.looks);
  return joined === undefined ? [] : joinedButtonClasses(joined).split(" ").filter(Boolean);
}

/** The classes of `lists` and every spacing class (1.32), sorted and without duplicates. */
function classesOfLists(
  lists: readonly (readonly NodeDoc[])[],
  site: SiteDoc,
  session: EditorSession,
): string[] {
  const classes = lists.flatMap((nodes) => listClasses(nodes, session, site.theme.looks));
  return [
    ...new Set([
      ...classes,
      ...underHeaderPxClasses(classes),
      ...lists.flatMap((content) => joinedClasses(content, site, session)),
      ...BOX_CLASS_SAFELIST,
      // A Whole screen Hero's height first on its page, which a page drawn alone lacks (#1489).
      ...FIRST_SCREEN_CLASSES,
    ]),
  ].sort();
}

/**
 * Every class name the site's pages, Header and Footer use, and every spacing class a spacing
 * handle can drag to (1.32), sorted and without duplicates.
 */
export function siteClasses(site: SiteDoc, session: EditorSession): string[] {
  return classesOfLists(siteLists(site), site, session);
}

/**
 * What every exported page has around its content (the export's page template): the classes of its
 * `<body>` and `<main>`, and `<main>`'s id, which the skip link goes to.
 */
const PAGE_SHELL = {
  classes: [
    "flex",
    "min-h-screen",
    "flex-col",
    "bg-base-100",
    "font-sans",
    "text-base-content",
    "flex-1",
  ],
  ids: ["main"],
} as const;

/**
 * What the pages the export writes for a Blog hold (6.10b, `withBlogPages`): the first page of its
 * posts, with a link to the older ones. The others, and each tag's, are drawn with the same classes.
 * The canvas shows none of them.
 */
const BLOG_PAGES: readonly NodeDoc[] = [
  { type: "LatestPosts", props: { id: "blog-pages", page: 1 } },
];

/** The lists of nodes {@link siteSelectors} reads: the site's, and the pages written for a Blog. */
const selectorLists = (site: SiteDoc): readonly (readonly NodeDoc[])[] => [
  ...siteLists(site),
  ...(Object.keys(site.collections).length === 0 ? [] : [BLOG_PAGES]),
];

/**
 * The classes and ids the site's pages, Header, Footer and shared sections have (6.8), the pages
 * the export writes for a Blog (#2955), and the page template's, for Site Check's rules of
 * `custom.css` that match nothing. Renders what isn't collected yet, as {@link siteClasses} does,
 * or leaves it out with `collectedOnly`.
 */
export function siteSelectors(
  site: SiteDoc,
  session: Pick<EditorSession, "library">,
  { collectedOnly = false }: { readonly collectedOnly?: boolean } = {},
): UsedSelectors {
  const classes = new Set<string>([...PAGE_SHELL.classes, ...SPARE_HEIGHT_CLASSES]);
  const ids = new Set<string>(PAGE_SHELL.ids);
  for (const nodes of selectorLists(site)) {
    if (collectedOnly && !listCollected(nodes, session, site.theme.looks)) continue;
    const collected = listCollect(nodes, session, site.theme.looks);
    for (const name of collected.classes) classes.add(name);
    for (const id of collected.ids) ids.add(id);
  }
  // A copy's anchors are its own (`hours-2`) where the page has the section twice.
  for (const page of Object.values(site.pages)) {
    anchorsIn(expandSharedCopies(page.doc.content, site.sharedSections), ids);
  }
  return { classes, ids };
}

/** Whether {@link siteSelectors} has nothing left to render, and so takes no time. */
export const selectorsCollected = (
  site: SiteDoc,
  session: Pick<EditorSession, "library">,
): boolean => notCollected(selectorLists(site), session, site.theme.looks) === undefined;

/** Collects one more list for {@link siteSelectors}, such as a page; answers whether there was one. */
export function collectSelectors(site: SiteDoc, session: Pick<EditorSession, "library">): boolean {
  const next = notCollected(selectorLists(site), session, site.theme.looks);
  if (next === undefined) return false;
  listCollect(next, session, site.theme.looks);
  return true;
}

/**
 * The lists of nodes the canvas shows now: the Header, the Footer, a post's design, `pageId` and
 * the shared sections it has copies of (#1956). Only a page holds copies, at its top level, never
 * the Header, the Footer or a design (F-ED-23).
 */
function shownLists(site: SiteDoc, pageId: PageId): readonly (readonly NodeDoc[])[] {
  const page = site.pages[pageId];
  const design = page === undefined ? undefined : collectionOf(site, page)?.design;
  return [
    site.layout.header,
    site.layout.footer,
    ...(design === undefined ? [] : [design.before, design.after]),
    ...(page === undefined ? [] : [page.doc.content, ...copiedLists(site, page.doc.content)]),
  ];
}

/**
 * The classes of what the canvas shows now (#895): the Header, the Footer, a post's Blog design
 * (6.10a) and the page `pageId`, with the spacing classes, as {@link siteClasses} has them.
 */
function shownClasses(site: SiteDoc, session: EditorSession, pageId: PageId): string[] {
  return classesOfLists(shownLists(site, pageId), site, session);
}

/** The px sides' classes of each list of nodes (#1944), kept as {@link classesOfList} keeps its. */
const pxClassesOfList = new WeakMap<
  readonly NodeDoc[],
  { readonly library: ComponentLibrary; readonly classes: readonly string[] }
>();

/**
 * The classes `nodes`' sides set in px draw with (C4a), and those that follow a padding
 * (`followsPadding`), found from their `box` fields with no render, so at every change: hidden
 * elements' too, as the canvas shows them.
 */
function listPxClasses(
  nodes: readonly NodeDoc[],
  session: Pick<EditorSession, "library">,
): readonly string[] {
  const { library } = session;
  const kept = pxClassesOfList.get(nodes);
  if (kept !== undefined && kept.library === library) return kept.classes;
  const found = new Set<string>();
  walkNodes(
    nodes,
    library,
    (node, def) => {
      for (const [name, field] of Object.entries(def.fields)) {
        if (field.kind !== "box") continue;
        for (const each of boxFieldClasses(field.property, node.props[name])) {
          if (each.endsWith("px]") || each.endsWith("px)]")) found.add(each);
        }
      }
      for (const each of def.followsPadding?.({ ...def.defaults, ...node.props }) ?? []) {
        found.add(each);
      }
    },
    { includeHidden: true },
  );
  const classes = [...found];
  pxClassesOfList.set(nodes, { library, classes });
  return classes;
}

/** What the site's own components drew (C4), as far as the canvas's CSS goes. */
export type DrawnClasses = {
  /** The classes in what they drew. */
  readonly classes: ReadonlyStore<readonly string[]>;
  /** Told of the classes the CSS on the canvas has now: a drawing with others waits for them. */
  styledWith(classes: ReadonlySet<string>): void;
};

/**
 * Keeps the canvas styled with the site's own CSS (1.12), compiled by the export pipeline in a
 * utility process. It recompiles only when the set of classes the site uses or its theme changes,
 * checked once the document has been still for {@link SITE_CSS_DEBOUNCE_MS}; a failed compile
 * leaves the last styles in place. An answer older than the styles shown is dropped; one a newer
 * request has overtaken is still shown until that one's comes, as it is newer than what's shown.
 *
 * Collecting a site's classes renders every page twice, 0.1–0.2 s for a template's site and up to
 * 3 s for a large one of 20 pages, on the editor's thread (#895). So the first compile asks only for
 * what the canvas shows (the Header, the Footer and the shown page, again if another is shown
 * meanwhile), and the other pages' classes are collected one page at a time between the editor's
 * other work, then compiled with the rest, before the person is likely to show another page.
 *
 * A theme colour being dragged in a picker (5.30, OL-18) shows at once, its values laid over the
 * compiled CSS with no compile; once chosen, they stay until the CSS compiled with the change is
 * shown, so the canvas never flicks back to the colour it had.
 *
 * A compile that fails in a way another try may mend (the worker exited or ran out of time, #2595)
 * is sent again after each of {@link SITE_CSS_RETRY_DELAYS_MS}, unless a newer one has been sent
 * meanwhile; a change sends one at once, as always. If they all fail with nothing shown yet,
 * `status` says so, for the cover to say what went wrong and offer Try again.
 *
 * So does a side set in px (C4a, #1944): its class isn't among the spacing classes always compiled,
 * so at each change the rules of the shown px classes the CSS shown lacks are laid over it
 * ({@link boxPxRules}), until the CSS compiled with them is shown. The compile alone, with no wait,
 * left the side with no padding or margin for several frames.
 *
 * `drawn` holds the classes in what the site's own components drew (C4), which their code alone
 * knows: a new one compiles at once, or as the compile under way ends. It's told of the CSS shown,
 * as a drawing waits for its own.
 */
export function connectSiteCss(
  engine: CanvasEngine,
  session: EditorSession,
  compile: CompileCanvasCss,
  status: SiteCssStatus,
  drawn: DrawnClasses,
): Unsubscribe {
  /**
   * What was last sent to compile: the theme (any token change makes a new one), the classes and
   * the variables the site's own custom.css reads (6.8).
   */
  let requested: {
    readonly theme: unknown;
    readonly classes: string;
    readonly variables: string;
  } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** The next page's collection while every page's classes aren't collected yet. */
  let collecting: ReturnType<typeof setTimeout> | null = null;
  /** Whether every page's classes have been collected once: compiles ask for the whole site. */
  let collected = false;
  /** How many compiles have been sent, and which of them the canvas shows (0: none yet). */
  let sent = 0;
  let shown = 0;
  /** How many compiles haven't ended, and whether one more is to follow for what was drawn since. */
  let underWay = 0;
  let drawnSince = false;
  let stopped = false;
  /** The failed compiles in a row since the last change, styles shown or Try again (#2595). */
  let failures = 0;
  /** The next try of a failed compile, while one is waiting. */
  let retrying: ReturnType<typeof setTimeout> | null = null;
  const stopRetrying = () => {
    if (retrying !== null) clearTimeout(retrying);
    retrying = null;
  };
  /** The classes the CSS shown was compiled with (#1944). */
  let compiled: ReadonlySet<string> = new Set();
  /** The rules shown over it for the px classes it lacks (#1944). */
  let uncompiled = "";
  /** The site's theme under the latest colour shown, while a preview is shown on the canvas. */
  let previewFrom: SiteDoc["theme"] | undefined;
  const previews = themePreviewOf(session);
  const endPreview = () => {
    if (previewFrom === undefined) return;
    previewFrom = undefined;
    engine.setThemePreviewCss("");
  };
  const stopPreview = previews.subscribe(({ preview }) => {
    if (preview === undefined) {
      endPreview();
    } else if (!preview.chosen) {
      // The theme as it is now: an earlier choice's CSS, still compiling, doesn't end this one.
      previewFrom = session.history.document.getState().theme;
      // With the text's colour on the Backgrounds in the CSS asked for last (#2974).
      const names = textOnNamesIn([requested?.classes ?? "", requested?.variables ?? ""]);
      engine.setThemePreviewCss(
        themeValuesCss(preview.theme, { textsOn: names, evenSections: [CANVAS_EVEN_SECTIONS] }),
      );
    }
    // Chosen: kept until the CSS compiled with the change is shown (below).
  });

  /** Shows the rules of the px classes the canvas shows and its CSS lacks, or none (#1944). */
  const showUncompiled = () => {
    const site = session.history.document.getState();
    // A component the list lacks is left out (`walkNodes`); the canvas shows a stand-in (#2158).
    const missing = shownLists(site, session.ui.getState().pageId)
      .flatMap((nodes) => listPxClasses(nodes, session))
      .filter((name) => !compiled.has(name));
    const css = boxPxRules(missing);
    if (css === uncompiled) return;
    uncompiled = css;
    engine.setUncompiledCss(css);
  };

  /** Collects one more list's classes, from the latest document, then the next after a pause. */
  const collectNext = () => {
    collecting = null;
    const site = session.history.document.getState();
    const next = notCollected(siteLists(site), session, site.theme.looks);
    if (next !== undefined) {
      try {
        listClasses(next, session, site.theme.looks);
        collecting = setTimeout(collectNext, 0);
        return;
      } catch {
        // A render that throws: the whole site's update below meets it too, and keeps the styles.
      }
    }
    collected = true;
    stopShown();
    update();
  };

  // A page shown before every page is collected is compiled at once, as the first was.
  const stopShown = session.ui.subscribe((state, previous) => {
    if (!collected && state.pageId !== previous.pageId) update();
  });

  const update = () => {
    // From a try, Try again or a page's collection: a debounced change waiting is sent with this,
    // and its timer mustn't outlive the canvas.
    if (timer !== null) clearTimeout(timer);
    timer = null;
    drawnSince = false;
    const site = session.history.document.getState();
    let candidates: string[];
    // Sent apart: the compile checks each before it joins the others (#2163).
    const ownCandidates = cssCandidates(drawn.classes.getState());
    try {
      const found = collected
        ? siteClasses(site, session)
        : shownClasses(site, session, session.ui.getState().pageId);
      candidates = cssCandidates(found);
    } catch {
      // A render that throws: the canvas keeps the styles it has.
      return;
    } finally {
      if (!collected && collecting === null) {
        collecting = setTimeout(collectNext, 0);
      }
    }
    // Any change to the theme's tokens compiles again (2.1), as a change to the classes does, or
    // to what custom.css reads of the theme: a look moved to CSS needs its variables (6.8).
    const classes = `${candidates.join(" ")}\n${ownCandidates.join(" ")}`;
    const used = cssVariablesUsed(site.code.css);
    const variables = used.join(" ");
    if (
      requested?.theme === site.theme &&
      requested.classes === classes &&
      requested.variables === variables
    ) {
      return;
    }
    const key = { theme: site.theme, classes, variables };
    requested = key;
    // A newer request is out: an older one's next try would only ask for less.
    stopRetrying();
    /** After a failed compile: maybe another try, else the next change (and Try again) asks. */
    const failed = (retry: boolean) => {
      // A newer request is out, or the canvas has gone: this one's failure changes nothing.
      if (key !== requested || stopped) return;
      requested = null;
      const delay = retry ? SITE_CSS_RETRY_DELAYS_MS[failures] : undefined;
      failures += 1;
      if (delay !== undefined) {
        retrying = setTimeout(() => {
          retrying = null;
          update();
        }, delay);
      } else {
        (shown === 0 ? status.failed : status.outdated).setState(true, true);
      }
    };
    sent += 1;
    const order = sent;
    underWay += 1;
    const ended = () => {
      underWay -= 1;
      if (underWay === 0 && drawnSince && !stopped) update();
    };
    const compiling = compile({
      theme: site.theme,
      candidates,
      ...(ownCandidates.length === 0 ? {} : { ownCandidates }),
      ...(used.length === 0 ? {} : { variables: used }),
    }).then(
      (result) => {
        if (result.status === "failed") {
          failed(result.retry);
        } else if (!stopped && order > shown) {
          // The first styles needn't wait for the whole site's (#895), nor any for the latest edit's.
          shown = order;
          failures = 0;
          status.failed.setState(false, true);
          if (key === requested) status.outdated.setState(false, true);
          // An older one's, come late: the latest has failed, with no other try to come.
          else if (requested === null && retrying === null) status.outdated.setState(true, true);
          engine.setSiteCss(result.css, result.bodyClass);
          // One the compile refused counts too: no later CSS will have it.
          compiled = new Set([...candidates, ...ownCandidates]);
          drawn.styledWith(compiled);
          showUncompiled();
          // The chosen colour is in the site's CSS now: the preview over it can go.
          if (previews.getState().preview?.chosen === true && key.theme !== previewFrom) {
            endPreview();
          }
        }
      },
      (error: unknown) => {
        // The call itself failed (the window closing, a refused answer): no other try mends it.
        // said: canvas.stylesFailed.message, canvas.stylesOutdated.message
        reportFailure("canvas.styles", error);
        failed(false);
      },
    );
    void compiling.finally(ended);
  };

  /** A change starts the tries afresh: the one it sends is the first. */
  const updateSoon = () => {
    failures = 0;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(update, SITE_CSS_DEBOUNCE_MS);
  };

  // This canvas has none of it yet, whatever another had.
  drawn.styledWith(compiled);
  update();
  // Another page shown shows its px sides at once too.
  const stopPage = session.ui.subscribe((state, previous) => {
    if (state.pageId !== previous.pageId) showUncompiled();
  });
  const unsubscribe = session.history.document.subscribe(() => {
    // At once, in the change's own task: before the canvas draws the change.
    showUncompiled();
    updateSoon();
  });
  // Nor is any page rendered again for what a component drew, unless a change to it is still to be
  // collected: its classes are compiled at once, as the drawing waits for them. Main compiles one
  // at a time, so those that come during one are compiled together after it, not each in turn.
  const stopDrawn = drawn.classes.subscribe(() => {
    failures = 0;
    if (underWay === 0) update();
    else drawnSince = true;
  });
  // Try again: the same request is sent at once, from the first try.
  const disconnect = status.connect(() => {
    failures = 0;
    requested = null;
    update();
  });
  return () => {
    stopped = true;
    disconnect();
    stopRetrying();
    stopPreview();
    if (timer !== null) clearTimeout(timer);
    if (collecting !== null) clearTimeout(collecting);
    stopShown();
    stopPage();
    stopDrawn();
    unsubscribe();
  };
}
