import { z } from "zod";
import {
  COLLECTION_PAGE_FOLDERS,
  collectionOf,
  collectionsDocSchema,
  itemEntrySchema,
} from "./collections.js";
import { componentsDocSchema } from "./components.js";
import {
  type LayoutDoc,
  layoutDocSchema,
  type PageDoc,
  pageDocSchema,
  siteCodeSchema,
  themeSchema,
  withoutUnsafeKeys,
} from "./documents.js";
import { collectionIdSchema, mediaIdSchema, newId, type PageId, pageIdSchema } from "./ids.js";
import { mediaMetaSchema } from "./media.js";
import { MENU_LABEL_MAX, type MenuItem, menuDocSchema } from "./menu.js";
import { defaultSiteSettings, siteSettingsSchema } from "./settings.js";
import { containsCopy, copyIssues, sharedSectionsDocSchema } from "./shared-sections.js";
import { copyTheme, DEFAULT_THEME, type ThemeTokens } from "./theme.js";

/** The format of {@link SiteDoc} this build writes. Bumped with a migration and a fixture. */
export const SITE_FORMAT_VERSION = 33;

/**
 * The oldest format of {@link SiteDoc} this build opens (5.53, ADR 0012). Older sites came only
 * from the prereleases, and 0.6.0 opens them and saves them at 25; this build refuses them as
 * `older-format`, saying so. It stays 24 while the format changes before the beta (25 → 26, a
 * site's own components, C1; 26 → 27, a Features section's Rows, #1635; 27 → 28, two layouts of
 * Testimonials, #1597; 28 → 29, pictures, links and rich text in a list's items, #2942; 29 → 30, a
 * business that is a new app or product, #1634; 30 → 31, a Gallery's Row, #1667; 31 → 32, a Logos
 * section's Strip, #2093; 32 → 33, a List's Tags, cards that take turns, Tilt and a Hard shadow,
 * #1574), so the real steps from it keep an older-but-readable site in the tests: a copy kept before
 * a format change, the first save after a migrated read, an older paste or version. It moves up with
 * the first format change after the beta, which brings its own step.
 */
export const OLDEST_SITE_FORMAT = 24;

/**
 * The release that still opens a site older than {@link OLDEST_SITE_FORMAT} and saves it at a
 * format this build opens: what the refusal tells the person to use (5.53).
 */
export const OLDER_SITES_RELEASE = "0.6.0";

const SEGMENT = "[a-z0-9]+(?:-[a-z0-9]+)*";

/** The longest file name a page can have, without `.html`. */
export const PAGE_SLUG_MAX = 80;
/** The longest folder path a page can be in, e.g. `services/cakes`. */
export const PAGE_FOLDER_MAX = 200;
/** The longest title a page can have (the browser tab, search results). */
export const PAGE_TITLE_MAX = 200;
/** The longest description a page or the site can have for search results (X3). */
export const PAGE_DESCRIPTION_MAX = 300;

/**
 * A page's file name without `.html` (X1): lowercase ASCII letters, digits and single hyphens,
 * e.g. `about` or `opening-times`.
 */
export const slugSchema = z
  .string()
  .max(PAGE_SLUG_MAX)
  .regex(new RegExp(`^${SEGMENT}$`));

/** A folder for pages, e.g. `services` or `services/cakes`. */
const folderSchema = z
  .string()
  .max(PAGE_FOLDER_MAX)
  .regex(new RegExp(`^${SEGMENT}(?:/${SEGMENT})*$`));

/**
 * Slugs ordinary pages can't use: the home page is always `index.html`, the "Page not found" page
 * `404.html`, and `assets/` holds images, styles and scripts.
 */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set(["index", "404", "assets"]);

/** Page Settings (F-SET-2). Title and slug live on the page entry itself. */
const pageSettingsSchema = z.strictObject({
  /** Meta description; the site's description when absent (X3). */
  description: z.string().max(PAGE_DESCRIPTION_MAX).optional(),
  /** `og:image`; the site's share image when absent. */
  shareImage: mediaIdSchema.optional(),
  hideHeader: z.boolean(),
  hideFooter: z.boolean(),
  hideFromNavigation: z.boolean(),
  /**
   * Leaves the site's back-to-top button off this page (F-CM-9, 2.9). Shown, if the site has it,
   * when absent, as in files from before it.
   */
  hideBackToTop: z.boolean().optional(),
  /**
   * *Hide this page from search engines* (3.15, SEO-2): `noindex` on it, and left out of the
   * sitemap, `llms.txt` and the Markdown copies; still linked. Shown when absent, as before
   * (ADR 0012).
   */
  hideFromSearch: z.boolean().optional(),
  /**
   * The site's privacy page (#855, PH5-1): *Add Page › Privacy Page* marks the page it adds, and
   * Page Settings can mark another. Site Check asks for one when the site collects visitors'
   * details. Not one when absent, as before (ADR 0012).
   */
  privacy: z.boolean().optional(),
  /**
   * A draft page (G37, #864): kept in the site and edited as any page, and left out of the export,
   * a publish and the preview, with its menu items and the links to it. Published when absent, as
   * before (ADR 0012). Never the home page or *Page not found*, which are always published.
   */
  draft: z.boolean().optional(),
});

/** See {@link pageSettingsSchema}. */
type PageSettings = z.infer<typeof pageSettingsSchema>;

/**
 * One page of the site. `kind: "not-found"` is the special "Page not found" page (F-ED-20): it is
 * designed like any page, exported as `404.html`, can't be deleted and is never in navigation.
 */
export const pageEntrySchema = z.strictObject({
  id: pageIdSchema,
  kind: z.enum(["page", "not-found"]),
  slug: slugSchema,
  folder: folderSchema.optional(),
  /** Shown in the browser tab and search results. */
  title: z.string().max(PAGE_TITLE_MAX),
  /** Shown in the navigation menu instead of the title, when set (decision S5). */
  navLabel: z.string().min(1).max(MENU_LABEL_MAX).optional(),
  settings: pageSettingsSchema,
  doc: pageDocSchema,
  /**
   * The day the page itself last changed (3.15, SEO-3), `2026-10-28`: set by every edit to it,
   * not by site-wide ones (the theme, Header and Footer, shared sections), and undone with it. The
   * sitemap's `lastmod`. Absent until it first changes (ADR 0012: absent leaves `lastmod` out).
   */
  updated: z.iso.date().optional(),
  /**
   * The collection this page is an item of (6.10a, ADR 0025): a Blog's post. Its folder is the
   * collection's, and the collection's design is drawn around its content. An ordinary page when
   * absent.
   */
  collection: collectionIdSchema.optional(),
  /** An item's field values (a post's date, summary and picture), read for its collection's fields. */
  entry: itemEntrySchema.optional(),
});

/** See {@link pageEntrySchema}. */
export type PageEntry = z.infer<typeof pageEntrySchema>;

/**
 * What a page is called and where it is, read from its stored document without the rest (#3197):
 * every site format so far has had these as they are.
 */
export const pageNameSchema = z.object(
  pageEntrySchema.pick({ id: true, kind: true, slug: true, folder: true, title: true }).shape,
);

/** See {@link pageNameSchema}. */
export type PageName = z.infer<typeof pageNameSchema>;

/** Where a page is exported, without `.html`: `index`, `404`, `about` or `services/cakes`. */
export function pagePath(page: Omit<PageName, "title">, homePageId: PageId): string {
  if (page.id === homePageId) {
    return "index";
  }
  if (page.kind === "not-found") {
    return "404";
  }
  return page.folder === undefined ? page.slug : `${page.folder}/${page.slug}`;
}

function menuItemIds(items: readonly MenuItem[]): string[] {
  return items.flatMap((item) => [
    item.id,
    ...(item.kind === "group" ? item.children.map((child) => child.id) : []),
  ]);
}

function duplicatesOf(values: readonly string[]): string[] {
  return [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];
}

/**
 * The schema of each part of a site but its pages, which is also the document each is stored as.
 * The `site` document's three fields are checked one by one, in {@link SITE_FIELD_SCHEMAS}.
 */
export const SITE_PART_SCHEMAS = {
  settings: siteSettingsSchema,
  theme: themeSchema,
  layout: layoutDocSchema,
  media: z.record(mediaIdSchema, mediaMetaSchema),
  code: siteCodeSchema,
  menu: menuDocSchema,
  /** Shared sections (F-ED-23): saved once, placed on pages as linked copies. */
  sharedSections: sharedSectionsDocSchema,
  /** Collections (6.10a, ADR 0025): a Blog, its fields and its design; its items are pages. */
  collections: collectionsDocSchema,
  /** The site's own components (ADR 0028, C1): their source and what they say of themselves. */
  components: componentsDocSchema,
} as const;

/** The fields of the `site` document: the format and the pages' order, which concern every page. */
export const SITE_FIELD_SCHEMAS = {
  formatVersion: z.literal(SITE_FORMAT_VERSION),
  /** Every page id exactly once, in Pages panel order. */
  pageOrder: z.array(pageIdSchema),
  /** The page exported as `index.html`. */
  homePageId: pageIdSchema,
} as const;

/** One of {@link siteIssues}: what is wrong, and where in the site. */
type SiteIssue = { readonly message: string; readonly path: PropertyKey[] };

/**
 * Which parts of a site {@link siteIssues} walks the element trees of, looking for misplaced copies
 * of shared sections: every page and the layout, or only those a change touched. The rest of its
 * checks are cheap and always cover the whole site.
 */
type SiteIssueScope = {
  readonly pages: "all" | ReadonlySet<string>;
  readonly layout: boolean;
  readonly collections: boolean;
};

/** Every page, the layout and the collections' designs: what checking a whole site covers. */
const WHOLE_SITE: SiteIssueScope = { pages: "all", layout: true, collections: true };

/**
 * What is wrong across the parts of a site that each part's schema can't see: pages keyed by their
 * id, reserved slugs and folders, one home page and one "Page not found" page, the page order,
 * unique page paths, media names and menu ids, copies of shared sections only at the top of pages,
 * collections' items in their collection's folder (ADR 0025), and the site's own components keyed
 * by their id (ADR 0028). `scope` limits the tree walks to
 * the pages, layout and designs that changed (R13a); the site's other parts must have passed
 * before.
 */
export function siteIssues(site: SiteDoc, scope: SiteIssueScope = WHOLE_SITE): SiteIssue[] {
  const issues: SiteIssue[] = [];
  const issue = (message: string, path: PropertyKey[]) => issues.push({ message, path });
  const pages = Object.entries(site.pages);

  for (const [key, page] of pages) {
    if (page.id !== key) {
      issue(`Page "${key}" has the id "${page.id}"`, ["pages", key, "id"]);
    }
    if (page.kind === "page" && page.id !== site.homePageId && RESERVED_SLUGS.has(page.slug)) {
      issue(`The slug "${page.slug}" is reserved`, ["pages", key, "slug"]);
    }
    if (page.folder?.split("/")[0] === "assets") {
      issue("The folder 'assets' is reserved", ["pages", key, "folder"]);
    }
    if ((page.id === site.homePageId || page.kind === "not-found") && page.folder !== undefined) {
      issue("The home page and the 'Page not found' page can't be in a folder", [
        "pages",
        key,
        "folder",
      ]);
    }
    if (scope.pages === "all" || scope.pages.has(key)) {
      for (const { message, path } of copyIssues(page.doc.content)) {
        issue(message, ["pages", key, "doc", "content", ...path]);
      }
    }
    if (page.collection === undefined) {
      if (page.entry !== undefined) {
        issue("Only a collection's item has field values", ["pages", key, "entry"]);
      }
      continue;
    }
    const collection = collectionOf(site, page);
    if (collection === undefined) {
      issue(`The collection "${page.collection}" is missing`, ["pages", key, "collection"]);
    } else if (page.folder !== collection.folder) {
      issue("An item is in its collection's folder", ["pages", key, "folder"]);
    }
    if (page.id === site.homePageId || page.kind === "not-found") {
      issue("The home page and the 'Page not found' page are never items", [
        "pages",
        key,
        "collection",
      ]);
    }
  }

  const collections = Object.entries(site.collections);
  for (const [key, collection] of collections) {
    if (collection.id !== key) {
      issue(`Collection "${key}" has the id "${collection.id}"`, ["collections", key, "id"]);
    }
    // Copies of shared sections go on pages, never in a design shared by every item.
    if (
      scope.collections &&
      (containsCopy(collection.design.before) || containsCopy(collection.design.after))
    ) {
      issue("A collection's design can't hold a copy of a shared section", [
        "collections",
        key,
        "design",
      ]);
    }
  }
  const folders = duplicatesOf(collections.map(([, collection]) => collection.folder));
  if (folders.length > 0) {
    issue(`Collections share a folder: ${folders.join(", ")}`, ["collections"]);
  }
  // A collection's own pages, which the export writes (6.10b): its list's later pages and its
  // tags' pages, in folders of its own that no page may be in.
  const ownFolders = new Set(
    collections.flatMap(([, collection]) =>
      COLLECTION_PAGE_FOLDERS.map((name) => `${collection.folder}/${name}`),
    ),
  );
  for (const [key, page] of pages) {
    const folder = page.folder ?? "";
    if ([...ownFolders].some((own) => folder === own || folder.startsWith(`${own}/`))) {
      issue("A page can't be in a Blog's own folders", ["pages", key, "folder"]);
    }
  }

  // Copies of shared sections go on pages, never in the Header or Footer (F-ED-23).
  if (scope.layout) {
    for (const region of ["header", "footer"] as const) {
      if (containsCopy(site.layout[region])) {
        issue("The Header and Footer can't hold a copy of a shared section", ["layout", region]);
      }
    }
  }

  const order = [...site.pageOrder].sort();
  const keys = pages.map(([key]) => key).sort();
  if (order.length !== keys.length || order.some((id, index) => id !== keys[index])) {
    issue("pageOrder must list every page exactly once", ["pageOrder"]);
  }

  const home = site.pages[site.homePageId];
  if (home === undefined || home.kind !== "page") {
    issue("The home page is missing", ["homePageId"]);
  }
  if (pages.filter(([, page]) => page.kind === "not-found").length !== 1) {
    issue("The site needs exactly one 'Page not found' page", ["pages"]);
  }

  const paths = duplicatesOf(pages.map(([, page]) => pagePath(page, site.homePageId)));
  if (paths.length > 0) {
    issue(`Duplicate page paths: ${paths.join(", ")}`, ["pages"]);
  }

  const media = Object.entries(site.media);
  for (const [key, item] of media) {
    if (item.id !== key) {
      issue(`Media "${key}" has the id "${item.id}"`, ["media", key, "id"]);
    }
  }
  // Exported files are named after the media name, so two items can't share one.
  const names = duplicatesOf(media.map(([, item]) => item.name));
  if (names.length > 0) {
    issue(`Duplicate media names: ${names.join(", ")}`, ["media"]);
  }

  for (const [key, component] of Object.entries(site.components)) {
    if (component.id !== key) {
      issue(`Component "${key}" has the id "${component.id}"`, ["components", key, "id"]);
    }
  }

  const menuIds = duplicatesOf(menuItemIds(site.menu.items));
  if (menuIds.length > 0) {
    issue(`Duplicate menu item ids: ${menuIds.join(", ")}`, ["menu", "items"]);
  }
  return issues;
}

/**
 * The whole site as the editor holds it (architecture §5): one document per concern, stored as
 * separate `.wforge` documents so a save writes only what changed. Pages are keyed by id and
 * ordered by `pageOrder`, which is also the navigation order until the menu is edited (S6).
 */
const siteDocObjectSchema = z
  .strictObject({
    // In the order sites have always been parsed in, which is the order of their keys.
    formatVersion: SITE_FIELD_SCHEMAS.formatVersion,
    settings: SITE_PART_SCHEMAS.settings,
    theme: SITE_PART_SCHEMAS.theme,
    layout: SITE_PART_SCHEMAS.layout,
    pages: z.record(pageIdSchema, pageEntrySchema),
    pageOrder: SITE_FIELD_SCHEMAS.pageOrder,
    homePageId: SITE_FIELD_SCHEMAS.homePageId,
    media: SITE_PART_SCHEMAS.media,
    code: SITE_PART_SCHEMAS.code,
    menu: SITE_PART_SCHEMAS.menu,
    sharedSections: SITE_PART_SCHEMAS.sharedSections,
    collections: SITE_PART_SCHEMAS.collections,
    components: SITE_PART_SCHEMAS.components,
  })
  .superRefine((site, ctx) => {
    for (const { message, path } of siteIssues(site)) {
      ctx.addIssue({ code: "custom", message, path });
    }
  });

/**
 * The site document. Every part of it (settings, media, menu, code, not only the pages' element
 * trees) is refused if it holds a `__proto__`, `constructor` or `prototype` key (#138).
 */
export const siteDocSchema = withoutUnsafeKeys(siteDocObjectSchema);

/** See {@link siteDocSchema}. */
export type SiteDoc = z.infer<typeof siteDocObjectSchema>;

/** Options of {@link createSite}. Titles come from the caller, translated. */
export type CreateSiteOptions = {
  readonly name: string;
  readonly language: string;
  readonly homeTitle: string;
  readonly notFoundTitle: string;
  readonly homeDoc?: PageDoc;
  readonly notFoundDoc?: PageDoc;
  readonly layout?: LayoutDoc;
  /** The theme to start from; the default theme if left out. */
  readonly theme?: ThemeTokens;
};

const emptyPage = (): PageDoc => ({ root: { props: {} }, content: [] });

const visiblePageSettings = (): PageSettings => ({
  hideHeader: false,
  hideFooter: false,
  hideFromNavigation: false,
});

/** A new site: a home page and a "Page not found" page, the menu following the pages. */
export function createSite(options: CreateSiteOptions): SiteDoc {
  const homeId = newId("page");
  const notFoundId = newId("page");
  return {
    formatVersion: SITE_FORMAT_VERSION,
    settings: defaultSiteSettings(options.name, options.language),
    theme: copyTheme(options.theme ?? DEFAULT_THEME),
    layout: options.layout ?? { header: [], footer: [] },
    pages: {
      [homeId]: {
        id: homeId,
        kind: "page",
        slug: "home",
        title: options.homeTitle,
        settings: visiblePageSettings(),
        doc: options.homeDoc ?? emptyPage(),
      },
      [notFoundId]: {
        id: notFoundId,
        kind: "not-found",
        slug: "page-not-found",
        title: options.notFoundTitle,
        settings: { ...visiblePageSettings(), hideFromNavigation: true },
        doc: options.notFoundDoc ?? emptyPage(),
      },
    },
    pageOrder: [homeId, notFoundId],
    homePageId: homeId,
    media: {},
    code: { css: "", js: "", head: "", bodyEnd: "" },
    menu: {
      follows: "pages",
      items: [{ id: newId("menuItem"), kind: "page", pageId: homeId, hidden: false }],
    },
    sharedSections: {},
    collections: {},
    components: {},
  };
}
