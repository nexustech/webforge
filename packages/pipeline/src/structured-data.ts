import {
  BUSINESS_KINDS,
  type BusinessKind,
  bindingOf,
  businessKindOf,
  type Day,
  exportedAddress,
  isPlaceKind,
  type NodeDoc,
  type SitePage,
  type SiteSnapshot,
} from "@webforge/model";
import { type ComponentDef, type ComponentLibrary, walkNodes } from "@webforge/site-components";
import {
  type BusinessFact,
  businessShownBy,
  kindIn,
} from "@webforge/site-components/catalogue-data";
import { z } from "zod";
import { postalAddressOf, postalAddressSchema } from "./postal-address.js";
import { searchable, siteAddress } from "./site-files.js";

/** schema.org's names for the days the opening hours keep. */
const DAYS_OF_WEEK: Readonly<Record<Day, string>> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

/** A time as the opening hours keep it, `07:00`. */
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/**
 * The business's structured data as this export writes it (3.15, SEO-1), checked before it is:
 * schema.org's `LocalBusiness` with what Google's rich results read, and never a rating or a
 * review, which Google only takes from people.
 */
export const businessDataSchema = z.strictObject({
  "@context": z.literal("https://schema.org"),
  "@type": z.string().regex(/^[A-Z][A-Za-z]+$/),
  name: z.string().min(1),
  description: z.string().optional(),
  url: z.url().optional(),
  telephone: z.string().optional(),
  email: z.string().optional(),
  address: postalAddressSchema.optional(),
  openingHoursSpecification: z
    .array(
      z.strictObject({
        "@type": z.literal("OpeningHoursSpecification"),
        dayOfWeek: z.array(z.enum(Object.values(DAYS_OF_WEEK) as [string, ...string[]])).min(1),
        opens: time,
        closes: time,
      }),
    )
    .optional(),
  image: z.url().optional(),
  logo: z.url().optional(),
  sameAs: z.array(z.url()).optional(),
  priceRange: z.string().optional(),
  geo: z
    .strictObject({
      "@type": z.literal("GeoCoordinates"),
      latitude: z.number(),
      longitude: z.number(),
    })
    .optional(),
  menu: z.url().optional(),
});

/** The site's own structured data (3.15, SEO-1): its name and address, on the home page. */
export const websiteDataSchema = z.strictObject({
  "@context": z.literal("https://schema.org"),
  "@type": z.literal("WebSite"),
  name: z.string().min(1),
  url: z.url().optional(),
});

/** A day as a post keeps it, `2026-11-10`: a schema.org `Date`. */
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/**
 * A Blog's post as structured data (5.14, CC-6), checked before it is written: schema.org's
 * `BlogPosting` from what the post has already, its title, day, summary and picture, with the
 * site as its publisher. Nothing the owner types twice.
 */
export const blogPostingSchema = z.strictObject({
  "@context": z.literal("https://schema.org"),
  "@type": z.literal("BlogPosting"),
  headline: z.string().min(1),
  url: z.url().optional(),
  datePublished: day.optional(),
  dateModified: day.optional(),
  description: z.string().optional(),
  image: z.url().optional(),
  publisher: z.strictObject({
    "@type": z.enum(["Organization", "Person"]),
    name: z.string().min(1),
    url: z.url().optional(),
  }),
});

/** A contact detail a page can show, by its Site Settings key. */
type ContactKey = Exclude<BusinessFact, "hours">;

/** What a page shows of the business: its opening hours, and which of its contact details. */
type Shown = { readonly hours: boolean; readonly contact: ReadonlySet<string> };

/**
 * What `nodes`, a page as exported with its Header and Footer, show of the business: the opening
 * hours where *Opening hours and contact* shows them; the address, telephone and email there or
 * where a field is bound to one (a Heading, the Footer, a Map, a button's link). Only what a page
 * shows goes in its structured data (Google's rule), so an email kept for forms isn't published.
 */
function shownOn(nodes: readonly NodeDoc[], library: ComponentLibrary): Shown {
  let hours = false;
  const contact = new Set<string>();
  walkNodes(nodes, library, (node) => {
    // What each kind declares it shows of Site Settings, by its own fields (#1995): *Opening hours
    // and contact*, and Contact buttons where they have no phone or email of their own (6.16d).
    const kind = kindIn(library.components, node.type);
    for (const fact of businessShownBy(kind?.showsBusiness, node.props, kind?.defaults)) {
      if (fact === "hours") hours = true;
      else contact.add(fact);
    }
    const bindings = node.props.bindings;
    if (bindings !== undefined) {
      for (const field of Object.keys(bindings as object)) {
        const key = bindingOf(bindings, field);
        if (key !== undefined) contact.add(key);
      }
    }
  });
  return { hours, contact };
}

/**
 * The schema.org type the business is marked up as (3.15, SEO-1): its chosen kind when that is
 * one of its type's, else its type's first; none for a personal site, which is no business. With
 * no type, as a site from the blank template, `LocalBusiness` only when the site has an address
 * or opening hours, the signs of a place: a CV or a hobby site is a website only.
 */
function markedUpAs(site: SiteSnapshot): BusinessKind | undefined {
  const type = site.business?.type;
  if (type === undefined) {
    const placed =
      site.settings?.["contact.address"] !== undefined || (site.openingHours ?? []).length > 0;
    return placed ? "LocalBusiness" : undefined;
  }
  return businessKindOf(type, site.business?.kind);
}

/**
 * The first page search engines may show that has a section, not hidden, whose kind `declares`
 * says so, by what it declares in `library` (#1995): the contact page by its opening hours
 * (*Opening hours and contact*), whatever it is called ("Visit us", "Contact"), and a food
 * business's menu by its dishes.
 */
function firstPageWith(
  site: SiteSnapshot,
  library: ComponentLibrary,
  declares: (kind: ComponentDef) => boolean,
): SitePage | undefined {
  const counts = (node: NodeDoc) => {
    const kind = kindIn(library.components, node.type);
    return node.props.hidden !== true && kind !== undefined && declares(kind);
  };
  return site.pages.find((page) => searchable(page) && page.doc.content.some(counts));
}

/**
 * The page with the menu of a business of `kind` (#3044): for any food business, the first page that
 * lists its dishes (*Menu*). A restaurant without one has its page of prices as its menu, as before
 * there was a Menu section; another food business's prices may be for something else, such as a
 * bakery's classes. None for a business of another type.
 */
function menuPageOf(
  site: SiteSnapshot,
  library: ComponentLibrary,
  kind: string,
): SitePage | undefined {
  const foodKinds: readonly string[] = BUSINESS_KINDS.food;
  if (!foodKinds.includes(kind)) return undefined;
  return (
    firstPageWith(site, library, (each) => each.listsDishes === true) ??
    (kind === "Restaurant"
      ? firstPageWith(site, library, (each) => each.listsPrices === true)
      : undefined)
  );
}

/** A kind that shows the business's opening hours: the contact page's. */
const showsHours = (kind: ComponentDef) =>
  kind.showsBusiness?.some((shown) => shown.fact === "hours") === true;

/** Options of {@link structuredData}. */
type StructuredDataOptions = {
  readonly site: SiteSnapshot;
  readonly page: SitePage;
  /** What the page shows: its Header, content and Footer as exported. */
  readonly nodes: readonly NodeDoc[];
  readonly library: ComponentLibrary;
  /** The page's share image, as the export names it: the business's picture, with an address. */
  readonly shareImage: string | undefined;
  /** The Header's logo (HF-1), as the export names its JPEG or PNG: the business's logo. */
  readonly logo?: string | undefined;
};

/** The characters {@link jsonLd} writes as JSON escapes. */
const SCRIPT_SAFE: Readonly<Record<string, string>> = {
  "<": "\\u003c",
  ">": "\\u003e",
  "&": "\\u0026",
};

/**
 * `data` as a readable `<script type="application/ld+json">` (X4) that the HTML parser can't end
 * early or run on past its end (S14, #657): `<`, `>` and `&` as JSON's `<`, `>` and
 * `&`, so no `</script>` or `<!--` can reach it. Still valid JSON, read the same.
 */
const jsonLd = (data: object) =>
  `<script type="application/ld+json">\n${JSON.stringify(data, null, 2).replace(/[<>&]/g, (c) => SCRIPT_SAFE[c] ?? c)}\n</script>`;

/**
 * A post's `BlogPosting` (5.14, CC-6): its title as the headline, its day as published, the day
 * it last changed as modified (never before it was published), its summary as the description, and
 * its picture as the image (the one it's shared with, its own unless Page Settings chose another)
 * at its whole address, which needs the site's. A post with no day, summary or picture leaves
 * those out. The publisher is the business, or the person on a personal site.
 */
function blogPosting(site: SiteSnapshot, page: SitePage, shareImage: string | undefined) {
  const values = page.item?.values ?? {};
  const { title, date, summary } = values;
  const hasPicture = Object.values(values).some((value) => value.kind === "image");
  const address = siteAddress(site);
  const published = date?.kind === "date" ? date.date : undefined;
  const modified =
    page.updated !== undefined && (published === undefined || page.updated >= published)
      ? page.updated
      : undefined;
  return blogPostingSchema.safeParse({
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: title?.kind === "text" && title.text.trim() !== "" ? title.text : page.title,
    ...(address === undefined ? {} : { url: exportedAddress(address, page.path) }),
    ...(published === undefined ? {} : { datePublished: published }),
    ...(modified === undefined ? {} : { dateModified: modified }),
    ...(summary?.kind === "text" && summary.text.trim() !== ""
      ? { description: summary.text }
      : {}),
    // An absolute address: structured data is read away from the page.
    ...(address === undefined || shareImage === undefined || !hasPicture
      ? {}
      : { image: `${address}/${shareImage}` }),
    publisher: {
      "@type": site.business?.type === "personal" ? "Person" : "Organization",
      name: site.settings?.["contact.businessName"] ?? site.name,
      ...(address === undefined ? {} : { url: `${address}/` }),
    },
  });
}

/**
 * The structured data the home page carries, and the contact page (3.15, SEO-1): the
 * business as schema.org's type for it (its name, description, postal address, telephone, email,
 * opening hours, picture, social profiles, price range and place on the map, and for a food business the
 * page with its menu), and the website by its name on the home page. Built from Site
 * Settings, nothing typed twice; the hours and contact details only where the page shows them. None on
 * other pages, and none for a page kept from search engines. A Blog's post carries its own
 * `BlogPosting` (5.14, CC-6).
 */
export function structuredData({
  site,
  page,
  nodes,
  library,
  shareImage,
  logo,
}: StructuredDataOptions): string[] {
  // Every item is a Blog's post while the Blog is the only preset (a test checks it): another
  // preset must reach the snapshot and choose its own schema.org type here.
  if (page.item !== undefined && searchable(page)) {
    const posting = blogPosting(site, page, shareImage);
    // A value the checks refuse leaves the post's data out rather than write something wrong.
    return posting.success ? [jsonLd(posting.data)] : [];
  }
  const home = page.path === "index";
  if (
    (!home && page.path !== firstPageWith(site, library, showsHours)?.path) ||
    !searchable(page)
  ) {
    return [];
  }
  const address = siteAddress(site);
  const settings = site.settings ?? {};
  const tags: string[] = [];
  if (home) {
    tags.push(
      jsonLd(
        websiteDataSchema.parse({
          "@context": "https://schema.org",
          "@type": "WebSite",
          name: site.name,
          ...(address === undefined ? {} : { url: `${address}/` }),
        }),
      ),
    );
  }
  const kind = markedUpAs(site);
  if (kind === undefined) return tags;
  // Hours, prices and a place on the map are a place's, which an app or a product isn't (#1634).
  const place = isPlaceKind(kind);
  const shown = shownOn(nodes, library);
  /** A contact detail from Site Settings, when the page shows it. */
  const shownValue = (key: ContactKey) => (shown.contact.has(key) ? settings[key] : undefined);
  const typed = shownValue("contact.address");
  const postal = typed === undefined ? undefined : postalAddressOf(typed, site.language);
  const hours = place && shown.hours ? (site.openingHours ?? []) : [];
  const menuPage = address === undefined ? undefined : menuPageOf(site, library, kind);
  const sameAs = (site.socialProfiles ?? []).map((profile) => profile.url);
  const business = businessDataSchema.safeParse({
    "@context": "https://schema.org",
    "@type": kind,
    name: settings["contact.businessName"] ?? site.name,
    ...(site.search?.description === undefined ? {} : { description: site.search.description }),
    ...(address === undefined ? {} : { url: `${address}/` }),
    ...(shownValue("contact.phone") === undefined
      ? {}
      : { telephone: shownValue("contact.phone") }),
    ...(shownValue("contact.email") === undefined ? {} : { email: shownValue("contact.email") }),
    ...(postal === undefined ? {} : { address: postal }),
    ...(hours.length === 0
      ? {}
      : {
          openingHoursSpecification: hours.map((each) => ({
            "@type": "OpeningHoursSpecification",
            dayOfWeek: each.days.map((day) => DAYS_OF_WEEK[day]),
            opens: each.opens,
            closes: each.closes,
          })),
        }),
    // An absolute address: structured data is read away from the page.
    ...(address === undefined || shareImage === undefined
      ? {}
      : { image: `${address}/${shareImage}` }),
    ...(address === undefined || logo === undefined ? {} : { logo: `${address}/${logo}` }),
    ...(sameAs.length === 0 ? {} : { sameAs }),
    ...(!place || site.business?.priceRange === undefined
      ? {}
      : { priceRange: site.business.priceRange }),
    ...(!place || site.business?.geo === undefined
      ? {}
      : {
          geo: {
            "@type": "GeoCoordinates",
            latitude: site.business.geo.latitude,
            longitude: site.business.geo.longitude,
          },
        }),
    ...(menuPage === undefined || address === undefined
      ? {}
      : { menu: exportedAddress(address, menuPage.path) }),
  });
  // A value the checks refuse leaves the business out rather than write something wrong.
  if (business.success) tags.push(jsonLd(business.data));
  return tags;
}
