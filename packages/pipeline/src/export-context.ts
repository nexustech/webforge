import {
  type BundledFile,
  exportedAddress,
  type ItemValue,
  type NodeDoc,
  type SiteCollection,
  type SitePage,
  type SiteSnapshot,
  type Theme,
} from "@webforge/model";
import {
  codeSetsMargins,
  type DarkGrounds,
  hrefFor,
  listPathOf,
  navigationFor,
  pageLinksFor,
  type RegionImages,
  type RenderContext,
  type ResolvedImage,
} from "@webforge/site-components";
import { darkGroundsOf, isStriped } from "@webforge/themes";
import { imageAt } from "./images.js";
import { toBundled, withCustomCode } from "./site-code.js";
import { NOT_FOUND_PATH, siteAddress } from "./site-files.js";
import { siteTextOf } from "./site-text.js";

/** Each theme's dark colours (HH-2), worked out once for an export's pages. */
const darkGroundsByTheme = new WeakMap<Theme, DarkGrounds>();

/** `theme`'s dark colours (HH-2), where the Header shows the logo for dark backgrounds. */
function darkGroundsFor(theme: Theme): DarkGrounds {
  const known = darkGroundsByTheme.get(theme);
  if (known !== undefined) return known;
  const grounds = darkGroundsOf(theme);
  darkGroundsByTheme.set(theme, grounds);
  return grounds;
}

/**
 * A problem that does not stop the build (X5 warnings): a link to a page that isn't there, an
 * image deleted from Media that a page still places (that place is left out), a page *Minify
 * output* couldn't make smaller, as its HTML can't be read (it's written readable, 3.3), or a site
 * icon that gives no favicon (3.4): deleted from Media, or under 16 pixels once cut square; a logo
 * deleted from Media (`missing-logo`, HF-1), once for the site, the Header showing the name, or its
 * logo for dark backgrounds (`missing-logo-on-dark`, HH-2), the Header showing the logo; or a
 * form with nowhere to send (`form-unset`, 3.7: no form service, Netlify Forms before its
 * publisher, an address that isn't `https://`, or a Newsletter without its address; `detail` says
 * which), the site's `custom.js` with a mistake that stops browsers running it (`custom-script`,
 * 3.9; `detail` is its line), or a file kept with the site whose bytes the site file doesn't have
 * (`missing-kept-file`, 3.9; `detail` is its name), whose address its code keeps. `item-*`: what was
 * left out of a page (`withoutLeftOut`), `detail` the name of one of the site's own components.
 */
export type BuildWarning = {
  readonly code:
    | "broken-link"
    | "missing-image"
    | "not-minified"
    | "missing-icon"
    | "missing-logo"
    | "missing-logo-on-dark"
    | "small-icon"
    | "form-unset"
    | "custom-script"
    | "missing-kept-file"
    | "item-left-out"
    | "item-untrusted"
    | "item-nothing-shown"
    | "item-faulty"
    | "item-loose-list-item"
    | "item-loose-table-part"
    | "item-loose-in-table"
    | "item-too-many-classes"
    | "item-unknown-behaviour"
    | "item-misplaced-part"
    | "item-newer";
  /** The page path the problem is on; "" for the whole site (the icon's), or for a `place`. */
  readonly page: string;
  readonly detail: string;
  /**
   * The Header or Footer the problem is in, which pages share, so the report says it once and not
   * for each page (#2791): of a picture gone from Media, or an item left out.
   */
  readonly place?: keyof RegionImages;
};

/** Collection `id` of `collections`, or the first one: what Latest posts lists (6.10b). */
export const postsOf =
  (collections: NonNullable<SiteSnapshot["collections"]>) =>
  (id?: string): SiteCollection | undefined =>
    id === undefined ? collections[0] : collections.find((each) => each.id === id);

/** The fields of a post, by name, as its design's elements read them (6.10a). */
const itemOf =
  (item: NonNullable<SitePage["item"]>) =>
  (field: string): ItemValue | undefined =>
    Object.hasOwn(item.values, field) ? item.values[field] : undefined;

const EXTERNAL_LINK = /^(?:https?:|mailto:|tel:)/i;

/**
 * The path from `page` to the site's root, which its links and files start with: `../` per folder,
 * or `rootPrefix` for the "Page not found" page, which is served at any missing address (F-ED-20).
 */
export function pagePrefix(page: SitePage, rootPrefix: string): string {
  return page.path === NOT_FOUND_PATH ? rootPrefix : "../".repeat(page.path.split("/").length - 1);
}

/** What a page's render reads besides the site and the page: the files the export made for them. */
export type PageRenderFiles = {
  /** The images pages place, by Media id, at the site's root: as the export writes them. */
  readonly images: ReadonlyMap<string, ResolvedImage>;
  /** Images pages place that Media no longer has (or couldn't be read): warned about. */
  readonly missing: ReadonlySet<string>;
  /** The documents pages link to, by Media id: their path in the site. */
  readonly documentPaths: ReadonlyMap<string, string>;
  /** The files kept with the site (3.9), which Custom Code is drawn pointing at. */
  readonly bundled: readonly BundledFile[];
  /** The thank-you page's address, where forms send visitors after sending (3.7). */
  readonly thanksPage?: string | undefined;
  /** Whether the Footer links back to the consent banner (#539). */
  readonly cookieSettings: boolean;
  /** Each form's name in Netlify Forms, for a build for Netlify, whose forms it may use (4.2). */
  readonly netlifyForms?: ReadonlyMap<string, string> | undefined;
};

/** A page as the others' renders read it: without its content, which only its own render reads. */
type RenderPage = Omit<SitePage, "doc">;

/**
 * What a page's render reads of its site, and nothing else (#1996): the page cache keys each page
 * by a hash of this, the page and its {@link PageRenderFiles}, so an input of rendering is in the
 * key by being here. Made by {@link renderSiteOf}, field by field: `pageRender` can't read what
 * this leaves out, as it won't compile.
 */
export type RenderSite = {
  readonly language: SiteSnapshot["language"];
  readonly labels: SiteSnapshot["labels"];
  readonly settings: SiteSnapshot["settings"];
  readonly layout: SiteSnapshot["layout"];
  readonly pages: readonly RenderPage[];
  readonly menu: SiteSnapshot["menu"];
  readonly collections: SiteSnapshot["collections"];
  readonly logo: SiteSnapshot["logo"];
  readonly logoOnDark: SiteSnapshot["logoOnDark"];
  readonly openingHours: SiteSnapshot["openingHours"];
  readonly socialProfiles: SiteSnapshot["socialProfiles"];
  readonly formService: SiteSnapshot["formService"];
  /**
   * Which of the theme's colours are dark (HH-2), not the colours themselves: a colour turning dark
   * or light renders the pages again (#2513), and any other change of colour renders none.
   */
  readonly darkGrounds: DarkGrounds;
  /** Of the theme, each kind's look (3.12) and its Animations (5.44): never its colours or sizes. */
  readonly looks: Theme["looks"];
  readonly animations: Theme["animations"];
  /** Whether the theme stripes the page's sections (2.13d), which a short page's end reads (#2809). */
  readonly striped: boolean;
  /** Whether the site's own code sets margins, which a short page's end reads too (#2809). */
  readonly ownMargins: boolean;
};

/** What `pageRender` reads of `site` (#1996). */
export function renderSiteOf(site: SiteSnapshot): RenderSite {
  const { theme } = site;
  return {
    language: site.language,
    labels: site.labels,
    settings: site.settings,
    layout: site.layout,
    pages: site.pages.map(({ doc: _content, ...page }) => page),
    menu: site.menu,
    collections: site.collections,
    logo: site.logo,
    logoOnDark: site.logoOnDark,
    openingHours: site.openingHours,
    socialProfiles: site.socialProfiles,
    formService: site.formService,
    darkGrounds: darkGroundsFor(theme),
    looks: theme.looks,
    animations: theme.animations,
    striped: isStriped(theme),
    ownMargins: codeSetsMargins(site.code),
  };
}

/** A page ready to render: its context, its regions, and what it warns about as it renders. */
export type PageRender = {
  readonly context: RenderContext;
  /** The Header and Footer it shows (none where its Page Settings hide them) and its content. */
  readonly regions: {
    readonly header: readonly NodeDoc[];
    readonly content: readonly NodeDoc[];
    readonly footer: readonly NodeDoc[];
  };
  /**
   * The Header's and Footer's own `image`, which says a picture gone from Media is there:
   * `context`'s says it's on the page.
   */
  readonly imageIn: RegionImages;
  /** Filled as the page renders: broken links, missing images, forms with nowhere to send. */
  readonly warnings: readonly BuildWarning[];
};

/**
 * `page` of `site` as the export renders it (ADR 0005), `prefix` from the site's root: links and
 * files relative to it, the menu, Site Settings' bindings, each kind's look (3.12) and Custom Code
 * as written. The build renders every page with it, and Advanced mode's CSS tab one item (3.14), so
 * the two never differ.
 */
export function pageRender(
  site: RenderSite,
  page: SitePage,
  prefix: string,
  files: PageRenderFiles,
): PageRender {
  const { images, missing, documentPaths, bundled, thanksPage, cookieSettings, netlifyForms } =
    files;
  const warnings: BuildWarning[] = [];
  const address = siteAddress(site);
  const paths = new Set(site.pages.map((each) => each.path));
  const pathById = new Map(site.pages.map((each) => [each.id as string, each.path]));
  const navigation = navigationFor(
    site,
    page,
    prefix,
    (detail) => warnings.push({ code: "broken-link", page: page.path, detail }),
    (id) => documentPaths.get(id),
  );
  /** A picture's files, or a warning `where` it was if Media no longer has it: at each asking. */
  const imageFor =
    (where: Pick<BuildWarning, "page" | "place">): RenderContext["image"] =>
    (id) => {
      const image = images.get(id);
      if (image !== undefined) return imageAt(image, prefix);
      // The logos' are the site's one `missing-logo` (HF-1) and `missing-logo-on-dark` (HH-2),
      // not a warning for a page or a region.
      const isLogo = id === site.logo || id === site.logoOnDark;
      if (missing.has(id) && !isLogo) {
        warnings.push({ code: "missing-image", ...where, detail: id });
      }
      return null;
    };
  const imageIn: RegionImages = {
    header: imageFor({ page: "", place: "header" }),
    footer: imageFor({ page: "", place: "footer" }),
  };
  const context: RenderContext = {
    navigation,
    // What a Footer's Menu links can add (HF-8).
    pageLinks: pageLinksFor(
      {
        // The snapshot knows "Page not found" by its path, and a post by its item's values.
        pages: site.pages.map((each) =>
          each.path === "404"
            ? { ...each, kind: "not-found" as const }
            : each.item === undefined
              ? each
              : { ...each, kind: "post" as const },
        ),
      },
      page,
      prefix,
    ),
    link: (target) => {
      if (EXTERNAL_LINK.test(target)) {
        return target;
      }
      if (paths.has(target)) {
        return `${prefix}${target}.html`;
      }
      warnings.push({ code: "broken-link", page: page.path, detail: target });
      return "#";
    },
    href: (link) => {
      const href = hrefFor(
        link,
        (id) => pathById.get(id),
        prefix,
        (id) => documentPaths.get(id),
        // A collection's list (#940): the Blog's own page the export writes.
        (id) => listPathOf(site, id),
      );
      if (href === undefined) {
        const detail =
          link.kind === "page"
            ? link.pageId
            : link.kind === "file"
              ? link.mediaId
              : link.kind === "list"
                ? link.collectionId
                : link.kind;
        warnings.push({ code: "broken-link", page: page.path, detail });
        return "#";
      }
      return href;
    },
    image: imageFor({ page: page.path }),
    // An empty binding has no emptySetting here: the export leaves it out (1.17).
    setting: (key) => site.settings?.[key],
    // The Header's logo (HF-1), resolved through `image` as any other picture.
    logo: site.logo,
    // And its logo for dark backgrounds (HH-2), on the theme's dark colours.
    logoOnDark: site.logoOnDark,
    darkGrounds: site.darkGrounds,
    // A post's fields, which its Blog's design shows (6.10a); an empty one shows nothing.
    ...(page.item === undefined ? {} : { item: itemOf(page.item) }),
    // The page's whole address, which Share buttons share (6.17b): none without a web address.
    ...(address === undefined || page.path === NOT_FOUND_PATH
      ? {}
      : { pageAddress: exportedAddress(address, page.path) }),
    // The site's posts for Latest posts and the Blog's own pages (6.10b): the published ones.
    ...(site.collections === undefined || site.collections.length === 0
      ? {}
      : { posts: postsOf(site.collections) }),
    openingHours: site.openingHours ?? [],
    socialProfiles: site.socialProfiles ?? [],
    language: site.language,
    // The site's labels in its language (6.12): the canvas's, from the same settings.
    siteText: siteTextOf(site),
    ...(site.formService === undefined ? {} : { formService: site.formService }),
    // Custom Code as written (F-ED-15): the export is the one place it runs (3.9 checks it).
    rawCustomCode: true,
    // Each kind's look from the theme (3.12, CT-1), under what an element sets itself.
    ...(site.looks === undefined ? {} : { looks: site.looks }),
    // The theme's Animations (5.44, MO-1), which a section without an entrance of its own follows.
    ...(site.animations === undefined ? {} : { animations: site.animations }),
    striped: site.striped,
    ownMargins: site.ownMargins,
    // A form with nowhere to send draws without an action (2.8), and the report says so (3.7).
    formHint: (reason) => {
      warnings.push({ code: "form-unset", page: page.path, detail: reason });
      return null;
    },
    ...(thanksPage === undefined ? {} : { thanksPage }),
    // The Footer's link back to the consent banner, wherever it asks (#539).
    ...(cookieSettings ? { cookieSettings: true } : {}),
    // The Contact buttons at the screen's corner (6.16d).
    pinned: true,
    // Netlify Forms, drawn for Netlify only in a build for it, each under its own name (4.2).
    ...(netlifyForms === undefined ? {} : { netlifyForms }),
  };
  // Custom Code pointing at the files kept with the site, `prefix` away (3.9).
  const own = (nodes: readonly NodeDoc[]) =>
    bundled.length === 0 ? nodes : withCustomCode(nodes, toBundled(bundled, prefix));
  return {
    context,
    regions: {
      header: page.hideHeader === true ? [] : own(site.layout.header),
      content: own(page.doc.content),
      footer: page.hideFooter === true ? [] : own(site.layout.footer),
    },
    imageIn,
    warnings,
  };
}
