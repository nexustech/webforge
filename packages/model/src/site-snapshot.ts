import { z } from "zod";
import { type BindableSetting, bindableSettingSchema } from "./bindings.js";
import type { ItemValue } from "./collections.js";
import {
  type OwnDrawingsByKey,
  ownDrawingSchema,
  type SnapshotComponent,
  snapshotComponentSchema,
} from "./components.js";
import {
  type LayoutDoc,
  layoutDocSchema,
  type PageDoc,
  pageDocSchema,
  type SiteCode,
  siteCodeSchema,
  type Theme,
  themeSchema,
  withoutUnsafeKeys,
} from "./documents.js";
import { sha256HexSchema } from "./hashes.js";
import { componentIdSchema, mediaIdSchema, pageIdSchema } from "./ids.js";
import {
  cropSchema,
  FILE_MIME_TYPES,
  type FileMimeType,
  focalPointSchema,
  IMAGE_MIME_TYPES,
  type ImageCrop,
  mediaNameSchema,
} from "./media.js";
import { type MenuDoc, menuDocSchema } from "./menu.js";
import {
  BUSINESS_TYPES,
  type BusinessType,
  type FormService,
  formServiceSchema,
  KEPT_ADDRESSES_MAX,
  keptAddressFileSchema,
  languageTagSchema,
  measurementIdSchema,
  type OpeningHours,
  openingHoursSchema,
  PRICE_RANGE_MAX,
  SITE_DESCRIPTION_MAX,
  SITE_LABEL_MAX,
  type SocialProfile,
  siteLabelKeySchema,
  socialProfileSchema,
  verificationCodeSchema,
  X_HANDLE_MAX,
} from "./settings.js";

/**
 * A page's place in the exported site, without extension: `index`, `about`, `services/web-design`
 * (decision X1). Lowercase letters, digits and hyphens per segment; no reserved folder names.
 */
const pagePathSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/)
  .refine((path) => path.split("/")[0] !== "assets", { message: "'assets' is reserved" });

/** A Media item's id, as a page, the site or a file names it. */
const mediaRefSchema = z.string().regex(/^[A-Za-z0-9_-]+$/);

/** One page of a {@link SiteSnapshot}. */
export type SitePage = {
  /** The page id (`PageId`); internal links point at it. */
  readonly id: string;
  readonly path: string;
  /** Shown in the browser tab, and in navigation unless `navLabel` is set. */
  readonly title: string;
  readonly navLabel?: string | undefined;
  readonly description?: string | undefined;
  /** Left out of the navigation, like the "Page not found" page. */
  readonly hideFromNavigation?: boolean | undefined;
  /** Rendered without the shared Header. */
  readonly hideHeader?: boolean | undefined;
  /** Rendered without the shared Footer. */
  readonly hideFooter?: boolean | undefined;
  /** Rendered without the site's back-to-top button (F-CM-9, 2.9). */
  readonly hideBackToTop?: boolean | undefined;
  /**
   * Kept out of search engines (3.15, SEO-2): `noindex`, and left out of the sitemap, `llms.txt`
   * and the Markdown copies. The form's thank-you page is too.
   */
  readonly hideFromSearch?: boolean | undefined;
  /** The day it last changed, `2026-10-28` (3.15): the sitemap's `lastmod`; none when unknown. */
  readonly updated?: string | undefined;
  /**
   * The Media image shown when the page is shared (`og:image`, 3.4): its own from Page Settings,
   * or the site's; none when neither is set.
   */
  readonly shareImage?: string | undefined;
  /**
   * For an item of a collection (6.10a, ADR 0025), a Blog's post: its field values by name, its
   * title among them, which its design's elements are bound to. `doc` already holds the design
   * around the item's own content.
   */
  readonly item?: SiteItem | undefined;
  readonly doc: PageDoc;
};

/** {@link SitePage}'s item: the values its bound elements show. Empty fields are left out. */
type SiteItem = {
  readonly values: Readonly<Record<string, ItemValue>>;
};

/**
 * One of the site's collections as a build lists it (6.10b): its published items, newest first,
 * which Latest posts sections, the Blog's own pages and its feed show.
 */
export type SiteCollection = {
  readonly id: string;
  /** "Blog": the heading of its own pages and its feed's title. */
  readonly name: string;
  /** Where its items are, and its own pages: `blog/index`, `blog/tag/news`. */
  readonly folder: string;
  /** Where its own pages were, whose old addresses go on to them (#942): `journal`. */
  readonly formerFolders?: readonly string[] | undefined;
  readonly items: readonly SiteCollectionItem[];
};

/** An item of a {@link SiteCollection}: its page, and its fields' values, its title among them. */
export type SiteCollectionItem = {
  readonly pageId: string;
  readonly path: string;
  readonly values: Readonly<Record<string, ItemValue>>;
};

/** An image (or other file) the site uses, stored once and referenced by `id`. */
export type MediaItem = {
  /** Stable id, e.g. the content hash of the original. Referenced from component props. */
  readonly id: string;
  /** Base name for exported files, e.g. `hero` → `assets/img/hero-640.webp`. */
  readonly name: string;
  readonly mimeType: (typeof IMAGE_MIME_TYPES)[number];
  /**
   * The original file, never modified (X2), or, instead, its SHA-256 `hash`: the build then reads
   * the bytes when it needs them (`PipelineResources.readMedia`), so a snapshot of a large site
   * doesn't carry every image (R15). One of the two is there.
   */
  readonly data?: Uint8Array | undefined;
  /** The SHA-256 of the original, by which the open site's file stores it. */
  readonly hash?: string | undefined;
  /** The image's own alt text from Media; a placement may override it (G15). */
  readonly alt?: string | undefined;
  /** The part kept in view where the image is cut to fit, as fractions of the original (G14). */
  readonly focal?: { readonly x: number; readonly y: number } | undefined;
  /** The part of the original the site shows, as fractions of it; the export cuts the rest. */
  readonly crop?: ImageCrop | undefined;
};

/**
 * A document in Media that a page links to (1.28, F-ED-24): the export copies it unchanged to
 * `files/<name>.<extension>`. Documents nothing links to aren't in the snapshot.
 */
type DocumentItem = {
  readonly id: string;
  /** Base name of the exported file, e.g. `price-list` → `files/price-list.pdf`. */
  readonly name: string;
  readonly mimeType: FileMimeType;
  /** The original file, never modified, or its SHA-256 `hash` instead, as for a {@link MediaItem}. */
  readonly data?: Uint8Array | undefined;
  readonly hash?: string | undefined;
};

/**
 * An immutable copy of everything a build needs (export pipeline stage 1). Created by the app from
 * the open site and passed to the build worker.
 */
export type SiteSnapshot = {
  readonly name: string;
  /** `<html lang>`, e.g. `en` or `en-GB`. */
  readonly language: string;
  /**
   * The site's labels in the owner's own words (6.12, CC-1), by label key, in place of its
   * language's: Site Settings' *Labels on your site*, and the consent banner's own message. None
   * when left out.
   */
  readonly labels?: Readonly<Record<string, string>> | undefined;
  readonly theme: Theme;
  readonly layout: LayoutDoc;
  readonly pages: readonly SitePage[];
  readonly media: readonly MediaItem[];
  /** The documents pages link to (1.28); none when left out. */
  readonly documents?: readonly DocumentItem[] | undefined;
  /** The Site Settings values elements can be bound to (1.17); empty ones are left out. */
  readonly settings?: Readonly<Partial<Record<BindableSetting, string>>> | undefined;
  /** Site Settings' opening hours, which the Opening hours and contact section lists (2.8). */
  readonly openingHours?: readonly OpeningHours[] | undefined;
  /** Site Settings' social profiles, which the Social links element links to (2.9b). */
  readonly socialProfiles?: readonly SocialProfile[] | undefined;
  /**
   * What kind of business it is, for its structured data (3.15, SEO-1): its type and schema.org
   * kind, its price range and where it is. None for a site that hasn't said.
   */
  readonly business?: SiteBusiness | undefined;
  /** Where Site Settings send form submissions (F-CM-1), for the Contact form (2.8). */
  readonly formService?: FormService | undefined;
  /** Site Settings' back-to-top button (F-CM-9, 2.9), on pages that don't hide it. */
  readonly backToTop?: boolean | undefined;
  /**
   * The navigation menu (F-ED-17), which the Header renders. Without one, the navigation lists the
   * pages in order.
   */
  readonly menu?: MenuDoc | undefined;
  /** The Media image the favicon and app icons are made from (Site Settings, 3.4). */
  readonly icon?: string | undefined;
  /** The Media image the Header shows as the business's logo (Site Settings, HF-1, 5.37). */
  readonly logo?: string | undefined;
  /**
   * The Media image the Header shows in place of the logo on a dark colour (Site Settings' logo
   * for dark backgrounds, HH-2).
   */
  readonly logoOnDark?: string | undefined;
  /**
   * Google Analytics (B4, 3.8), when Site Settings have a Measurement ID: whether the consent
   * banner asks visitors first (B7), and its own text if the person wrote one.
   */
  readonly analytics?: SiteAnalytics | undefined;
  /**
   * Site Settings' search engines and sharing (3.5): whether search engines may index the site and
   * get a sitemap, whether AI tools get `llms.txt` and Markdown copies (F-EX-5), the site's own
   * description, and its X handle for share cards. Search engines allowed, a sitemap and no AI
   * files when left out.
   */
  readonly search?: SiteSearch | undefined;
  /**
   * The site's own code (F-ED-15, 3.9): `custom.css` and `custom.js`, and HTML for every page's
   * `<head>` and the end of its `<body>`. Left out when all four are empty.
   */
  readonly code?: SiteCode | undefined;
  /** The site's collections with their published items (6.10b); none when left out. */
  readonly collections?: readonly SiteCollection[] | undefined;
  /**
   * The site's own components by id (C1, ADR 0028), which its list of components is made from;
   * none when left out. Their source isn't here: nothing in a build runs it.
   */
  readonly components?: Readonly<Record<string, SnapshotComponent>> | undefined;
  /**
   * What those components drew (C5, #2163): main's own, made for each build from code the owner
   * trusts, never what the window sent. Not cleaned yet.
   */
  readonly drawings?: OwnDrawingsByKey | undefined;
  /**
   * Old addresses kept working (#862, SEO-5): each old file, and the path of the page it goes to
   * now. Only those that still work: no page is at the old address, and the page is there. None
   * when left out.
   */
  readonly redirects?: readonly SiteRedirect[] | undefined;
};

/** One of {@link SiteSnapshot}'s old addresses: `about-us.html` goes on to page `about`. */
export type SiteRedirect = {
  /** The old file, `about-us.html` or `services/old.html`. */
  readonly from: string;
  /** The page's path now, as {@link SitePage}'s: `about`, `index`. */
  readonly to: string;
};

/** {@link SiteSnapshot}'s business details beyond its contact details (3.15, SEO-1). */
type SiteBusiness = {
  readonly type?: BusinessType | undefined;
  readonly kind?: string | undefined;
  readonly priceRange?: string | undefined;
  readonly geo?: { readonly latitude: number; readonly longitude: number } | undefined;
};

/** {@link SiteSnapshot}'s search engines and sharing. */
type SiteSearch = {
  readonly allowIndexing: boolean;
  readonly includeSitemap: boolean;
  readonly readableByAi: boolean;
  /**
   * Whether `robots.txt` asks AI companies' crawlers not to train on the site (6.15, CC-9); no
   * `llms.txt` then, whatever `readableByAi` says. Off when left out.
   */
  readonly askNoAiTraining?: boolean | undefined;
  /** The site's description (Site Settings), for `llms.txt`; a page's own falls back to it. */
  readonly description?: string | undefined;
  /** `@name`, for `twitter:site`. */
  readonly xHandle?: string | undefined;
  /**
   * The codes Google Search Console and Bing Webmaster Tools gave to prove the site is the
   * owner's (3.15, SEO-8), each written as its `<meta>` on every page.
   */
  readonly verification?: SiteVerification | undefined;
};

/** {@link SiteSearch}'s verification codes, by search engine. */
type SiteVerification = {
  readonly google?: string | undefined;
  readonly bing?: string | undefined;
};

/** {@link SiteSnapshot}'s Google Analytics. */
export type SiteAnalytics = {
  readonly measurementId: string;
  readonly consentBanner: boolean;
};

/** An item's field values by name, as a snapshot carries them (6.10a). */
const itemValuesSchema = z.record(
  z.string(),
  z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("text"), text: z.string() }),
    z.object({ kind: z.literal("date"), date: z.iso.date() }),
    z.object({ kind: z.literal("image"), mediaId: mediaIdSchema }),
    z.object({
      kind: z.literal("tags"),
      tags: z.array(z.object({ name: z.string(), path: pagePathSchema })),
    }),
  ]),
);

const siteCollectionSchema = z.object({
  id: z.string(),
  name: z.string(),
  folder: pagePathSchema,
  formerFolders: z.array(pagePathSchema).optional(),
  items: z.array(z.object({ pageId: z.string(), path: pagePathSchema, values: itemValuesSchema })),
});

const sitePageSchema = z.object({
  id: pageIdSchema,
  path: pagePathSchema,
  title: z.string(),
  navLabel: z.string().optional(),
  description: z.string().optional(),
  hideFromNavigation: z.boolean().optional(),
  hideHeader: z.boolean().optional(),
  hideFooter: z.boolean().optional(),
  hideBackToTop: z.boolean().optional(),
  hideFromSearch: z.boolean().optional(),
  updated: z.iso.date().optional(),
  shareImage: mediaRefSchema.optional(),
  item: z.object({ values: itemValuesSchema }).optional(),
  doc: pageDocSchema,
});

/** A file's bytes, or the hash to read them by: one of the two (R15). */
const contentSchema = {
  data: z.instanceof(Uint8Array).optional(),
  hash: sha256HexSchema.optional(),
};
const hasContent = (item: { data?: Uint8Array | undefined; hash?: string | undefined }) =>
  item.data !== undefined || item.hash !== undefined;
const CONTENT_MISSING = { message: "Neither the file's bytes nor its hash" };

const mediaItemSchema = z
  .object({
    id: mediaRefSchema,
    name: mediaNameSchema,
    mimeType: z.enum(IMAGE_MIME_TYPES),
    ...contentSchema,
    alt: z.string().optional(),
    focal: focalPointSchema.optional(),
    crop: cropSchema.optional(),
  })
  .refine(hasContent, CONTENT_MISSING);

const documentItemSchema = z
  .object({
    id: mediaRefSchema,
    name: mediaNameSchema,
    mimeType: z.enum(FILE_MIME_TYPES),
    ...contentSchema,
  })
  .refine(hasContent, CONTENT_MISSING);

/**
 * Validates a {@link SiteSnapshot} arriving from outside (IPC, worker messages). Page paths must be
 * unique and one page must be the home page (`index`): both would otherwise break the export (X5).
 */
export const siteSnapshotSchema: z.ZodType<SiteSnapshot> = withoutUnsafeKeys(
  z
    .object({
      name: z.string().min(1),
      language: languageTagSchema,
      labels: z.record(siteLabelKeySchema, z.string().max(SITE_LABEL_MAX)).optional(),
      theme: themeSchema,
      layout: layoutDocSchema,
      pages: z.array(sitePageSchema).min(1),
      collections: z.array(siteCollectionSchema).optional(),
      components: z.record(componentIdSchema, snapshotComponentSchema).optional(),
      drawings: z.record(z.string(), ownDrawingSchema).optional(),
      media: z.array(mediaItemSchema),
      documents: z.array(documentItemSchema).optional(),
      settings: z.partialRecord(bindableSettingSchema, z.string()).optional(),
      openingHours: z.array(openingHoursSchema).optional(),
      socialProfiles: z.array(socialProfileSchema).optional(),
      business: z
        .strictObject({
          type: z.enum(BUSINESS_TYPES).optional(),
          kind: z.string().max(64).optional(),
          priceRange: z.string().max(PRICE_RANGE_MAX).optional(),
          geo: z
            .strictObject({
              latitude: z.number().min(-90).max(90),
              longitude: z.number().min(-180).max(180),
            })
            .optional(),
        })
        .optional(),
      formService: formServiceSchema.optional(),
      backToTop: z.boolean().optional(),
      menu: menuDocSchema.optional(),
      icon: mediaRefSchema.optional(),
      logo: mediaRefSchema.optional(),
      logoOnDark: mediaRefSchema.optional(),
      analytics: z
        .strictObject({
          measurementId: measurementIdSchema,
          consentBanner: z.boolean(),
        })
        .optional(),
      search: z
        .strictObject({
          allowIndexing: z.boolean(),
          includeSitemap: z.boolean(),
          readableByAi: z.boolean(),
          askNoAiTraining: z.boolean().optional(),
          description: z.string().max(SITE_DESCRIPTION_MAX).optional(),
          xHandle: z
            .string()
            .regex(new RegExp(`^@?[A-Za-z0-9_]{1,${X_HANDLE_MAX - 1}}$`))
            .optional(),
          verification: z
            .strictObject({
              google: verificationCodeSchema.optional(),
              bing: verificationCodeSchema.optional(),
            })
            .optional(),
        })
        .optional(),
      code: siteCodeSchema.optional(),
      redirects: z
        .array(z.strictObject({ from: keptAddressFileSchema, to: z.string() }))
        .max(KEPT_ADDRESSES_MAX)
        .optional(),
    })
    .superRefine((site, ctx) => {
      const paths = site.pages.map((page) => page.path);
      // An old address goes to a page, and isn't one, in any case: the page there would be written
      // over in a folder that doesn't tell files apart by case (Windows', macOS's).
      const files = new Set(paths.map((path) => `${path}.html`.toLowerCase()));
      const olds = new Set<string>();
      for (const redirect of site.redirects ?? []) {
        const old = redirect.from.toLowerCase();
        if (!paths.includes(redirect.to) || files.has(old) || olds.has(old)) {
          ctx.addIssue({
            code: "custom",
            message: `The old address ${redirect.from} can't go to ${redirect.to}`,
            path: ["redirects"],
          });
        }
        olds.add(old);
      }
      if (!paths.includes("index")) {
        ctx.addIssue({ code: "custom", message: "The site has no home page", path: ["pages"] });
      }
      const duplicates = paths.filter((path, index) => paths.indexOf(path) !== index);
      if (duplicates.length > 0) {
        ctx.addIssue({
          code: "custom",
          message: `Duplicate page paths: ${[...new Set(duplicates)].join(", ")}`,
          path: ["pages"],
        });
      }
      const pageIds = site.pages.map((page) => page.id);
      if (new Set(pageIds).size !== pageIds.length) {
        ctx.addIssue({ code: "custom", message: "Duplicate page ids", path: ["pages"] });
      }
      const ids = site.media.map((item) => item.id);
      if (new Set(ids).size !== ids.length) {
        ctx.addIssue({ code: "custom", message: "Duplicate media ids", path: ["media"] });
      }
      // Exported image files are named after the media name (assets/img/<name>-640.webp).
      const names = site.media.map((item) => item.name);
      if (new Set(names).size !== names.length) {
        ctx.addIssue({ code: "custom", message: "Duplicate media names", path: ["media"] });
      }
      // Exported documents are named after theirs too (files/<name>.<extension>).
      const documents = site.documents ?? [];
      const documentIds = documents.map((item) => item.id);
      const documentNames = documents.map((item) => item.name);
      if (
        new Set(documentIds).size !== documentIds.length ||
        new Set(documentNames).size !== documentNames.length
      ) {
        ctx.addIssue({ code: "custom", message: "Duplicate documents", path: ["documents"] });
      }
    }),
);
