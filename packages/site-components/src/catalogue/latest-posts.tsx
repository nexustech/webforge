import { optionsOf, t } from "@webforge/i18n/components";
import { listPath, type SiteCollection, type SiteCollectionItem } from "@webforge/model";
import { use } from "react";
import { dateText, stringValue } from "../bindings.js";
import { CARD_ROWS } from "../card-rows.js";
import type { ComponentDef } from "../component-def.js";
import { contentWidthClass, defineSection, SectionWidthContext, TITLE_FIELD } from "../frame.js";
import { Picture, pictureRatio } from "../picture.js";
import type { RenderContext } from "../schema.js";
import { PageHeadingHere, SectionTitle } from "../typography.js";
import { widen } from "./column-layouts.js";

/** Latest posts' key in the library: a page's node of it has this type. */
export const LATEST_POSTS = "LatestPosts";

/** How many posts a Latest posts section shows. */
const COUNTS = ["3", "6", "9", "12"] as const;

/** How many posts each of the Blog's own pages lists (6.10b): `blog/index`, `blog/page/2`… */
export const POSTS_PER_PAGE = 10;

/** How the posts are laid out: cards in a grid, or a list of titles with their dates. */
const LAYOUTS = ["cards", "list"] as const;

/**
 * Which posts a section shows, from props the export's own pages set (6.10b) beside the fields:
 * page `page` of all of them, or those with the tag whose page is `tag`. A section the person
 * places has neither: the newest `count`.
 */
type Listing = { readonly page?: number; readonly tag?: string };

function listingOf(values: Readonly<Record<string, unknown>>): Listing {
  const page = values.page;
  const tag = stringValue(values.tag);
  return {
    ...(typeof page === "number" && Number.isInteger(page) && page >= 1 ? { page } : {}),
    ...(tag === "" ? {} : { tag }),
  };
}

/**
 * The posts a Latest posts section with `values` (its defaults included) lists of `collection`:
 * `tagged`, those of its tag, if any, and `shown`, those this page of them shows. The section draws
 * them, and a picture's build reads only their pictures (#2129).
 */
export function postsListed(
  values: Readonly<Record<string, unknown>>,
  collection: SiteCollection,
): { tagged: readonly SiteCollectionItem[]; shown: readonly SiteCollectionItem[] } {
  const listing = listingOf(values);
  const tagged =
    listing.tag === undefined
      ? collection.items
      : collection.items.filter((item) => {
          const tags = item.values.tags;
          return tags?.kind === "tags" && tags.tags.some((tag) => tag.path === listing.tag);
        });
  const page = listing.page;
  const shown =
    page === undefined
      ? listing.tag === undefined
        ? tagged.slice(0, Number(values.count))
        : tagged
      : tagged.slice((page - 1) * POSTS_PER_PAGE, page * POSTS_PER_PAGE);
  return { tagged, shown };
}

/**
 * How wide a card's picture shows, for its `sizes`: `CARD_ROWS.twoThreeLgGap8`'s one, two then three
 * across, inside a section `sectionPx` wide, or as wide as the page. A picture wider in proportion
 * than the card's 3:2 (`ratio`, its width ÷ its height) shows wider than the card, to cover its
 * height, so it asks for that width.
 */
function cardPictureSizes(sectionPx: number | undefined, ratio: number): string {
  const wider = Math.max(1, ratio / (3 / 2));
  const third =
    sectionPx === undefined ? `${widen(33, wider)}vw` : `${widen(sectionPx / 3, wider)}px`;
  return `(min-width: 1024px) ${third}, (min-width: 640px) ${widen(50, wider)}vw, ${widen(100, wider)}vw`;
}

/** A post's picture, date, title and summary, as the section's options show them. */
function PostCard({
  item,
  context,
  showPicture,
  showDate,
  showSummary,
  layout,
  ownPage,
}: {
  readonly item: SiteCollectionItem;
  readonly context: RenderContext;
  readonly showPicture: boolean;
  readonly showDate: boolean;
  readonly showSummary: boolean;
  readonly layout: (typeof LAYOUTS)[number];
  /** On the Blog's own pages, whose main heading is the section's title. */
  readonly ownPage: boolean;
}) {
  // One level under the section's title: an <h2> where that is the page's <h1>, on the Blog's pages
  // or where it is the page's main heading (#1922), else an <h3>. Read here, under the section's
  // `PageHeadingHere`, which its render is called above.
  const Title = ownPage || use(PageHeadingHere) ? "h2" : "h3";
  const sectionPx = use(SectionWidthContext);
  const { title, date, summary, picture } = item.values;
  const href = context.link(item.path);
  const image =
    showPicture && layout === "cards" && picture?.kind === "image"
      ? context.image(picture.mediaId)
      : null;
  return (
    <li className={layout === "cards" ? "site-post-card flex flex-col gap-2" : "site-post-row"}>
      {/* The title links to the post: the picture is beside it, not a second link. */}
      {image === null ? null : (
        <Picture
          image={image}
          alt=""
          sizes={cardPictureSizes(sectionPx, pictureRatio(image))}
          shaped
          className="aspect-[3/2] w-full rounded-box object-cover"
        />
      )}
      {showDate && date?.kind === "date" ? (
        <time dateTime={date.date} className="text-small opacity-75">
          {dateText(date.date, context.language)}
        </time>
      ) : null}
      <Title className="font-heading text-h4">
        <a href={href} className="link link-hover">
          {title?.kind === "text" ? title.text : ""}
        </a>
      </Title>
      {showSummary && summary?.kind === "text" ? <p>{summary.text}</p> : null}
    </li>
  );
}

/**
 * Latest posts (6.10b, ADR 0025, decision 8): the Blog's newest posts, as cards with their picture,
 * date and summary or as a list, with a link to all of them. Drawn from the posts the build has, so
 * the export is flat HTML with no script (X1); the canvas shows the site's posts as they are. The
 * Blog's own pages (its list, page by page, and each tag's) are this section too, set by the export.
 */
const latestPosts = defineSection({
  label: t("section.latestPosts"),
  name: "latest-posts",
  category: t("category.blog"),
  variants: optionsOf("field.latestPostsLayout.", LAYOUTS),
  fields: {
    title: TITLE_FIELD,
    count: {
      kind: "select",
      label: t("field.latestPostsCount"),
      options: COUNTS.map((value) => ({ label: value, value })),
    },
    showPicture: { kind: "toggle", label: t("field.latestPostsPicture") },
    showDate: { kind: "toggle", label: t("field.latestPostsDate") },
    showSummary: { kind: "toggle", label: t("field.latestPostsSummary") },
    allPosts: { kind: "toggle", label: t("field.latestPostsAll") },
  },
  defaults: {
    title: t("starter.latestPostsTitle"),
    count: "3",
    showPicture: true,
    showDate: true,
    showSummary: true,
    allPosts: true,
    contentWidth: "wide",
  },
  render: ({ values, context }) => {
    // Props the export's own pages set beside the fields (6.10b): which collection, page and tag.
    const stored: Readonly<Record<string, unknown>> = values;
    const collection = context.posts?.(stringValue(stored.collection) || undefined);
    // On the Blog's own pages, the page's one main heading (6.10b); elsewhere a section's title.
    const ownPage = stored.page !== undefined || stored.tag !== undefined;
    const heading =
      values.title === "" ? null : (
        <SectionTitle size={ownPage ? "page" : "section"}>{values.title}</SectionTitle>
      );
    if (collection === undefined) {
      // No Blog yet: its title, and a hint on the canvas saying where to add one.
      return (
        <div className={`mx-auto ${contentWidthClass(values.contentWidth)} space-y-8`}>
          {heading}
          {context.elementHint === undefined ? null : (
            <p className="text-center">{context.elementHint("blog")}</p>
          )}
        </div>
      );
    }
    const listing = listingOf(stored);
    const page = listing.page;
    const { tagged, shown } = postsListed(stored, collection);
    const layout = values.variant === "list" ? "list" : "cards";
    const pages = Math.max(1, Math.ceil(tagged.length / POSTS_PER_PAGE));
    const pageLink = (n: number) => context.link(listPath(collection.folder, n));
    return (
      <div className={`mx-auto ${contentWidthClass(values.contentWidth)} space-y-8`}>
        {heading}
        {shown.length === 0 ? (
          <p className="text-center">{context.siteText("siteText.noPosts")}</p>
        ) : (
          <ul className={layout === "cards" ? CARD_ROWS.twoThreeLgGap8 : "flex flex-col gap-4"}>
            {shown.map((item) => (
              <PostCard
                key={item.pageId}
                item={item}
                context={context}
                showPicture={values.showPicture}
                showDate={values.showDate}
                showSummary={values.showSummary}
                layout={layout}
                ownPage={ownPage}
              />
            ))}
          </ul>
        )}
        {page !== undefined && pages > 1 ? (
          <nav
            aria-label={context.siteText("siteText.postPages")}
            className="flex justify-between gap-4"
          >
            {page > 1 ? (
              <a href={pageLink(page - 1)} className="link" rel="prev">
                {context.siteText("siteText.newerPosts")}
              </a>
            ) : (
              <span />
            )}
            {page < pages ? (
              <a href={pageLink(page + 1)} className="link" rel="next">
                {context.siteText("siteText.olderPosts")}
              </a>
            ) : null}
          </nav>
        ) : null}
        {page === undefined && listing.tag === undefined && values.allPosts ? (
          <p className="text-center">
            <a href={pageLink(1)} className="link">
              {context.siteText("siteText.allPosts")}
            </a>
          </p>
        ) : null}
      </div>
    );
  },
});

/** The Latest posts family. */
export const latestPostsComponents: Readonly<Record<string, ComponentDef>> = {
  [LATEST_POSTS]: latestPosts,
};
