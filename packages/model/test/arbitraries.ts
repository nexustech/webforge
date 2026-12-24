import fc from "fast-check";
import type { StoredComponent } from "../src/components.js";
import { SHA256_HEX } from "../src/hashes.js";
import type {
  CollectionId,
  ComponentId,
  MediaId,
  MenuItemId,
  PageId,
  SharedSectionId,
} from "../src/ids.js";
import type { LinkValue } from "../src/link.js";
import type { Looks } from "../src/look.js";
import type { MediaMeta } from "../src/media.js";
import type { MenuItem } from "../src/menu.js";
import type { SiteSettings } from "../src/settings.js";
import { type PageEntry, SITE_FORMAT_VERSION, type SiteDoc } from "../src/site-doc.js";
import { DEFAULT_THEME, THEME_ANIMATIONS } from "../src/theme.js";

const segment = fc.stringMatching(/^[a-z0-9]{1,8}(?:-[a-z0-9]{1,8})?$/);
const slug = segment.filter((value) => !["index", "404", "assets"].includes(value));
const folder = fc
  .array(segment, { minLength: 1, maxLength: 2 })
  .map((parts) => parts.join("/"))
  .filter((value) => !value.startsWith("assets"));
const id = fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9_-]{0,20}$/);
const anyText = (maxLength: number) => fc.string({ unit: "grapheme", maxLength });
const hash = fc.stringMatching(SHA256_HEX);

/** One of a site's own components (C1): a section or an element, kept or not, with two fields. */
const storedComponent: fc.Arbitrary<StoredComponent> = fc
  .record({
    id: fc.stringMatching(/^[a-z][a-z0-9]{0,15}$/),
    label: fc.constantFrom("Price card", "Opening times", "Rosa's team"),
    place: fc.constantFrom("section" as const, "element" as const),
    source: anyText(200),
    kept: fc.boolean(),
  })
  .map(({ id, label, place, source, kept }) => ({
    id: id as ComponentId,
    type: `custom:${id}`,
    source,
    descriptor: {
      label,
      place,
      fields: {
        title: { kind: "text", label: "Title" },
        shown: { kind: "toggle", label: "Shown" },
      },
      defaults: { title: "Hello", shown: true },
    },
    contract: 1,
    kept,
  }));

const link = (pageIds: readonly string[]): fc.Arbitrary<LinkValue> =>
  fc.oneof(
    fc.record({ kind: fc.constant("page" as const), pageId: fc.constantFrom(...pageIds) }),
    fc.record({ kind: fc.constant("url" as const), href: fc.constant("https://example.com/x") }),
    fc.record(
      { kind: fc.constant("phone" as const), number: fc.constant("+44 1234 567890") },
      { requiredKeys: ["kind", "number"] },
    ),
  ) as fc.Arbitrary<LinkValue>;

/**
 * The theme's looks by kind (3.12, CT-1), or none: values set once or per device, theme colours
 * with a shade and opacity, a toggle and a hover row.
 */
const looks: fc.Arbitrary<Looks | undefined> = fc.option(
  fc.dictionary(
    fc.constantFrom("Button", "Heading", "Hero", "CallToAction"),
    fc.record(
      {
        lookCorners: fc.constantFrom("none", "full"),
        lookShadow: fc.oneof(
          fc.constantFrom("default", "large"),
          fc.constant({ $responsive: { desktop: "medium", mobile: "none" } }),
        ),
        lookBackground: fc.constantFrom("primary", "accent-300/80"),
        lookItalic: fc.boolean(),
        overlay: fc.constantFrom("20", "80"),
        hover: fc.constantFrom("lift", "none"),
      },
      { requiredKeys: [] },
    ),
    { maxKeys: 3 },
  ),
  { nil: undefined },
);

const settings: fc.Arbitrary<SiteSettings> = fc.record({
  general: fc.record(
    {
      name: anyText(40).filter((name) => name.length > 0),
      description: anyText(60),
      language: fc.constantFrom("en", "en-GB", "de", "fr-CA"),
      // A logo from Media (HF-1): an id the site's Media needn't hold, as an icon's needn't.
      logo: fc.constant("logo0000000000aa" as MediaId),
      // Labels in the owner's words (6.12): wording as the schema keeps it, trimmed and not blank.
      labels: fc.dictionary(
        fc.constantFrom("siteText.menu", "siteText.backToTop"),
        anyText(20)
          .map((text) => text.trim())
          .filter((text) => text !== ""),
        { minKeys: 1 },
      ),
    },
    { requiredKeys: ["name", "language"] },
  ),
  address: fc.record({ url: fc.constant("https://www.example.com") }, { requiredKeys: [] }),
  social: fc.record({
    profiles: fc.array(
      fc.record({
        network: fc.constantFrom("instagram", "facebook", "custom" as const),
        url: fc.constant("https://instagram.com/rosa"),
      }),
      { maxLength: 3 },
    ),
  }),
  contact: fc.record(
    {
      businessName: anyText(40),
      phone: fc.constant("01234 567890"),
      openingHours: fc.array(
        fc.record({
          days: fc.subarray(["mon", "tue", "wed"] as const, { minLength: 1 }),
          opens: fc.constant("07:00"),
          closes: fc.constant("15:30"),
        }),
        { maxLength: 2 },
      ),
    },
    { requiredKeys: ["openingHours"] },
  ),
  search: fc.record(
    {
      allowIndexing: fc.boolean(),
      includeSitemap: fc.boolean(),
      readableByAi: fc.boolean(),
      askNoAiTraining: fc.boolean(),
    },
    { requiredKeys: ["allowIndexing", "includeSitemap"] },
  ),
  analytics: fc.record(
    { consentBanner: fc.boolean(), consentMessage: fc.string({ maxLength: 40 }) },
    { requiredKeys: ["consentBanner"] },
  ),
  forms: fc.constant({}),
  allowedExternalUrls: fc.array(fc.constant("https://fonts.example.com"), { maxLength: 1 }),
}) as fc.Arbitrary<SiteSettings>;

const pageEntry = (pageId: string, kind: PageEntry["kind"], pageSlug: string, inFolder?: string) =>
  fc
    .record(
      {
        title: anyText(40),
        navLabel: anyText(20).filter((label) => label.length > 0),
        description: anyText(60),
        hideHeader: fc.boolean(),
        hideFooter: fc.boolean(),
        hideFromNavigation: fc.boolean(),
        hideFromSearch: fc.boolean(),
        privacy: fc.boolean(),
        // A draft page (G37, #864); the home page and Page not found are published whatever it says.
        draft: fc.boolean(),
        // Its text hidden while editing, or not published (UX-23, #864).
        textShown: fc.constantFrom("hidden", "editorHidden"),
        // A note on its text (UX-17, #868).
        note: anyText(60).filter((note) => note.length > 0),
        updated: fc
          .date({ min: new Date("2026-01-01"), max: new Date("2030-12-31"), noInvalidDate: true })
          .map((day) => day.toISOString().slice(0, 10)),
        text: anyText(80),
      },
      { requiredKeys: ["title", "hideHeader", "hideFooter", "hideFromNavigation", "text"] },
    )
    .map(
      ({ title, navLabel, description, text, updated, textShown, note, ...flags }): PageEntry => {
        const entry: PageEntry = {
          id: pageId as PageId,
          kind,
          slug: pageSlug,
          title,
          settings: { ...flags, ...(description === undefined ? {} : { description }) },
          doc: {
            root: { props: {} },
            content: [
              {
                type: "Text",
                props: {
                  id: `${pageId}-text`,
                  text,
                  ...(textShown === undefined ? {} : { [textShown]: true }),
                  ...(note === undefined ? {} : { note }),
                },
              },
            ],
          },
        };
        if (navLabel !== undefined) entry.navLabel = navLabel;
        // The day it last changed (3.15), as an edit dates a page.
        if (updated !== undefined) entry.updated = updated;
        if (inFolder !== undefined) entry.folder = inFolder;
        return entry;
      },
    );

const imageMeta = (mediaId: string, name: string): fc.Arbitrary<MediaMeta> =>
  fc
    .record(
      {
        hash,
        width: fc.integer({ min: 1, max: 5000 }),
        height: fc.integer({ min: 1, max: 5000 }),
        alt: anyText(40),
        focal: fc.record({ x: fc.double({ min: 0, max: 1, noNaN: true }), y: fc.constant(0.5) }),
      },
      { requiredKeys: ["hash", "width", "height", "alt"] },
    )
    .map((fields) => ({
      ...fields,
      id: mediaId as MediaId,
      kind: "image" as const,
      name,
      fileName: `${name}.jpg`,
      mimeType: "image/jpeg" as const,
    }));

/** The blog of {@link siteDocArbitrary}'s sites. */
const BLOG_ID = "blog-collection" as CollectionId;

/** Valid sites with up to 6 pages (some in folders, some the blog's posts), media and a custom menu. */
export const siteDocArbitrary: fc.Arbitrary<SiteDoc> = fc
  .record({
    pageIds: fc.uniqueArray(id, { minLength: 2, maxLength: 6 }),
    slugs: fc.uniqueArray(slug, { minLength: 6, maxLength: 6 }),
    folders: fc.array(fc.option(folder, { nil: undefined }), { minLength: 6, maxLength: 6 }),
    mediaIds: fc.uniqueArray(id, { maxLength: 3 }),
    mediaNames: fc.uniqueArray(segment, { minLength: 3, maxLength: 3 }),
    menuIds: fc.uniqueArray(id, { minLength: 4, maxLength: 4 }),
  })
  .chain(({ pageIds, slugs, folders, mediaIds, mediaNames, menuIds }) => {
    const [homeId, notFoundId, ...others] = pageIds as [string, string, ...string[]];
    const pages = fc.tuple(
      pageEntry(homeId, "page", slugs[0] ?? "home"),
      pageEntry(notFoundId, "not-found", slugs[1] ?? "missing"),
      // Distinct slugs, and a folder only on the page itself, keep every path unique.
      ...others.map((pageId, index) =>
        pageEntry(pageId, "page", slugs[index + 2] ?? "page", folders[index + 2]),
      ),
    );
    const media = fc.tuple(
      ...mediaIds.map((mediaId, index) => imageMeta(mediaId, mediaNames[index] ?? "image")),
    );
    const menu = fc.record({
      follows: fc.constantFrom("pages", "custom" as const),
      items: fc.tuple(
        fc.record({
          id: fc.constant(menuIds[0] as MenuItemId),
          kind: fc.constant("page" as const),
          pageId: fc.constant(homeId as PageId),
          hidden: fc.boolean(),
        }),
        fc.record({
          id: fc.constant(menuIds[1] as MenuItemId),
          kind: fc.constant("group" as const),
          label: fc.constant("More"),
          hidden: fc.boolean(),
          children: fc.tuple(
            fc.record({
              id: fc.constant(menuIds[2] as MenuItemId),
              kind: fc.constant("button" as const),
              label: fc.constant("Book now"),
              link: link(pageIds),
              hidden: fc.boolean(),
            }),
          ),
        }),
      ),
    }) as fc.Arbitrary<{ follows: "pages" | "custom"; items: MenuItem[] }>;
    return fc
      .record({
        pages,
        media,
        menu,
        settings,
        // Old addresses kept working (#862), aimed at the site's pages.
        kept: fc.array(
          fc.record({
            from: fc.constantFrom("old-page.html", "services/Old_Page.html"),
            page: fc.constantFrom(...pageIds).map((id) => id as PageId),
          }),
          { maxLength: 2 },
        ),
        looks,
        // The site's Animations (MO-1): none (Off), or one of the three.
        animations: fc.option(fc.constantFrom(...THEME_ANIMATIONS), { nil: undefined }),
        // The person's own colours (TC-1a, #1217): none, or a few, each id once.
        ownColors: fc.uniqueArray(
          fc.record({
            id: fc.stringMatching(/^[a-z][a-z0-9]{0,23}$/),
            name: fc.constantFrom("Sky", "Moss", "Rosa's red"),
            color: fc.record({
              l: fc.double({ min: 0, max: 1, noNaN: true }),
              c: fc.double({ min: 0, max: 0.5, noNaN: true }),
              h: fc.double({ min: 0, max: 360, noNaN: true }),
            }),
          }),
          { maxLength: 3, selector: (color) => color.id },
        ),
        order: fc.shuffledSubarray(pageIds, {
          minLength: pageIds.length,
        }),
        // Which pages other than the home and "Page not found" pages are the blog's posts (6.10a).
        posts: fc.array(fc.boolean(), { minLength: 6, maxLength: 6 }),
        // The site's own components (C1): none, or a few, each id once.
        components: fc.uniqueArray(storedComponent, { maxLength: 2, selector: (each) => each.id }),
      })
      .map(
        ({
          pages: entries,
          media: items,
          menu: menuDoc,
          settings: siteSettings,
          kept,
          looks: themeLooks,
          animations,
          ownColors,
          order,
          posts,
          components,
        }): SiteDoc => ({
          formatVersion: SITE_FORMAT_VERSION,
          settings:
            kept.length === 0
              ? siteSettings
              : { ...siteSettings, search: { ...siteSettings.search, keptAddresses: kept } },
          theme: {
            ...DEFAULT_THEME,
            preset: "cupcake",
            ownColors,
            ...(themeLooks === undefined ? {} : { looks: themeLooks }),
            ...(animations === undefined ? {} : { animations }),
          },
          layout: {
            header: [],
            footer: [{ type: "Footer", props: { id: "footer", text: "©", columns: [] } }],
          },
          // A post is in the blog's folder; distinct slugs keep every path unique.
          pages: Object.fromEntries(
            entries.map((entry, index) => [
              entry.id,
              index >= 2 && posts[index] === true
                ? {
                    ...entry,
                    folder: "blog",
                    collection: BLOG_ID,
                    entry: { date: `2026-11-0${index}`, summary: "News" },
                  }
                : entry,
            ]),
          ),
          pageOrder: order as PageId[],
          homePageId: homeId as PageId,
          media: Object.fromEntries(items.map((item) => [item.id, item])),
          code: { css: "", js: "", head: "", bodyEnd: "" },
          menu: menuDoc,
          sharedSections: {
            ["shared-hours" as SharedSectionId]: {
              id: "shared-hours" as SharedSectionId,
              name: "Opening hours",
              section: {
                type: "Section",
                props: { id: "hours", contentWidth: "medium", content: [] },
              },
            },
          },
          collections: {
            [BLOG_ID]: {
              id: BLOG_ID,
              preset: "blog",
              name: "Blog",
              folder: "blog",
              fields: [
                { name: "date", label: "Date", kind: "date" },
                { name: "summary", label: "Summary", kind: "text" },
                { name: "picture", label: "Picture", kind: "image" },
                { name: "tags", label: "Tags", kind: "tags" },
              ],
              design: {
                before: [
                  {
                    type: "Heading",
                    props: { id: "post-title", text: "Title", bindings: { text: "item.title" } },
                  },
                ],
                after: [],
              },
            },
          },
          components: Object.fromEntries(components.map((each) => [each.id, each])),
        }),
      );
  });
