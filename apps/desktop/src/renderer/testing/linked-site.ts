import {
  collectionIdSchema,
  type NodeDoc,
  type PageEntry,
  type PageId,
  pageId,
  SHARED_COPY_TYPE,
  type SiteDoc,
  sharedSectionIdSchema,
} from "@webforge/model";
import { starterSite } from "../../shared/starter-site.js";

/** Pages of {@link linkedSite}, and what else tests and stories name in it (#2873). */
export const LINKED = {
  about: pageId("about"),
  winter: pageId("winter"),
  contact: pageId("contact"),
  hours: sharedSectionIdSchema.parse("hours"),
  blog: collectionIdSchema.parse("blog"),
} as const;

const linkTo = (page: PageId, anchor?: string) => ({
  kind: "page" as const,
  pageId: page,
  ...(anchor === undefined ? {} : { anchor }),
});

/** A Button named `id`, going to `link`. */
export const linkedButton = (id: string, page: PageId, anchor?: string): NodeDoc => ({
  type: "Button",
  props: { id, label: "More", link: linkTo(page, anchor) },
});

/** A section `id` whose anchor is `id` too, holding `content`. */
export const anchoredSection = (id: string, content: NodeDoc[] = []): NodeDoc => ({
  type: "Section",
  props: { id, advanced: { anchorId: id }, content },
});

/**
 * A site of links to what a test or a story takes away (#2873). The home page is shown. On it, in
 * order: sections *prices* and *team* (linked from nowhere), then a Button to
 * *prices*. *Prices* is linked from the menu, the Header and four pages too, one of them named by
 * `longName`. *Winter menu* has no section, and a Button on *About* goes to it. A Blog with no posts
 * is linked from *About*; a shared section, *Hours*, has one copy on *Contact*. `withPost` makes
 * *Winter menu* a post of the Blog, whose design then has a section, *latest*.
 */
export function linkedSite({
  longName = "Contact",
  withPost = false,
}: {
  readonly longName?: string;
  readonly withPost?: boolean;
} = {}): SiteDoc {
  const site = starterSite({ name: "Rise Bakery" });
  const home = site.pages[site.homePageId];
  if (home === undefined) throw new Error("no home page");
  const toPrices = (id: string) => linkedButton(id, home.id, "prices");
  const page = (id: PageId, title: string, content: NodeDoc[]): PageEntry => ({
    ...structuredClone(home),
    id,
    slug: id,
    title,
    doc: { root: { props: {} }, content },
  });
  return {
    ...site,
    pages: {
      ...site.pages,
      [home.id]: {
        ...home,
        title: "Home",
        doc: {
          ...home.doc,
          content: [anchoredSection("prices"), anchoredSection("team"), toPrices("home-button")],
        },
      },
      [LINKED.about]: page(LINKED.about, "About", [
        toPrices("about-button"),
        linkedButton("winter-button", LINKED.winter),
        {
          type: "Button",
          props: {
            id: "blog-button",
            label: "News",
            link: { kind: "list", collectionId: LINKED.blog },
          },
        },
      ]),
      [LINKED.winter]: {
        ...page(LINKED.winter, "Winter menu", [toPrices("winter-prices")]),
        ...(withPost ? { collection: LINKED.blog } : {}),
      } as PageEntry,
      [LINKED.contact]: page(LINKED.contact, longName, [
        toPrices("contact-button"),
        { type: SHARED_COPY_TYPE, props: { id: "copy", sharedSectionId: LINKED.hours } },
      ]),
    },
    pageOrder: [...site.pageOrder, LINKED.about, LINKED.winter, LINKED.contact],
    layout: {
      ...site.layout,
      header: [
        {
          type: "Header",
          props: { id: "header", button: true, buttonLink: linkTo(home.id, "prices") },
        },
      ],
    },
    menu: {
      follows: "custom",
      items: [
        {
          id: "m-prices",
          kind: "section",
          hidden: false,
          label: "Prices",
          link: linkTo(home.id, "prices"),
        },
      ],
    } as unknown as SiteDoc["menu"],
    sharedSections: {
      [LINKED.hours]: { id: LINKED.hours, name: "Hours", section: anchoredSection("hours") },
    },
    collections: {
      [LINKED.blog]: {
        id: LINKED.blog,
        preset: "blog",
        name: "News",
        folder: "blog",
        fields: [],
        design: { before: withPost ? [anchoredSection("latest")] : [], after: [] },
      },
    },
  };
}
