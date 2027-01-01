import {
  imageValueSchema,
  type PageEntry,
  type PagePart,
  type PageWeight,
  pagePath,
  type SiteWeights,
  shownSharedSections,
} from "@webforge/model";
import { eachFieldValue, type PlacedValue } from "../fields.js";
import type { CheckInput, CheckRule, Finding } from "../types.js";

// Site Check's *Page size on a phone* (SEO-13, #2286): rules that read what a finished build weighs,
// so they run only after one, and never as the person edits (product owner, 28 Dec 2026). They're a
// list of their own, which the live check doesn't know. Sizes only: nothing was timed, so nothing
// here may say a page is slow.

/**
 * A page's weight on a phone, counted with {@link LATER_SHARE}, above which it's a tip: 1.5 MB. Our
 * choice, from HTTP Archive's 2025 Web Almanac ("Page Weight", mobile): the median home page is about
 * 2.4 MB and an inner page 1.8 MB, and of inner pages under 1 MB 86% show their largest item in good
 * time, 77% of those of 1 to 2 MB and 44% of those of 5 MB and more.
 * https://almanac.httparchive.org/en/2025/page-weight
 */
export const PAGE_WEIGHT_LIMIT = 1_500_000;

/**
 * How much of a picture further down counts towards {@link PAGE_WEIGHT_LIMIT}: a quarter. Our own
 * choice, not a published figure. Such a picture loads only if a visitor scrolls to it, so counted
 * whole an ordinary gallery would be a tip that nobody should follow. Tried on 30 photos worked out
 * from the Trades and Café templates' (up to 1,200 px wide): in two columns they count as 0.3 MB and in
 * one as 0.6 MB, no tip; only 30 as detailed as the heaviest of those, 5.9 MB in all, reach the limit.
 */
export const LATER_SHARE = 0.25;

/**
 * What a page may load before its first view is drawn: 350 KB. Worked out from web.dev's 2.5 s for a
 * good Largest Contentful Paint (https://web.dev/articles/lcp) on Lighthouse's slow 4G, 150 ms a round
 * trip and 1,638 Kbps, about 205 KB a second (https://github.com/GoogleChrome/lighthouse, `throttling.md`):
 * less about five round trips, 0.75 s, 1.75 s is left. An estimate of what fits, not a time measured.
 */
export const FIRST_VIEW_LIMIT = 350_000;

/**
 * The fonts one page may load: 400 KB, in the 1,024-byte kilobytes the catalogue was counted in. Our
 * choice: no tested pairing (`FONT_PAIRINGS`) reaches it in any language there are fonts for (the
 * heaviest, Oswald with Merriweather, is 394 with extended Latin and italics), nor does any pair of
 * the catalogue's in plain Latin, and 29 of its 2,500 pairs do with everything.
 */
export const FONTS_LIMIT = 400 * 1024;

/** What a rule of a finished build reads: the site it was of, and what its pages weigh. */
export type BuiltCheckInput = CheckInput & { readonly weights: SiteWeights };

/** A rule of a finished build: a {@link CheckRule} that reads its pages' weights too. */
export type BuiltPageRule = Omit<CheckRule, "check"> & {
  readonly check: (input: BuiltCheckInput) => readonly Finding[];
};

/** Each page of the site that was weighed: not the Blog's own lists, which nobody writes. */
function weighedPages({
  site,
  weights,
}: BuiltCheckInput): readonly { readonly page: PageEntry; readonly weight: PageWeight }[] {
  const byPath = new Map(weights.pages.map((weight) => [weight.path, weight]));
  return site.pageOrder.flatMap((id) => {
    const page = site.pages[id];
    const weight = page === undefined ? undefined : byPath.get(pagePath(page, site.homePageId));
    return page === undefined || weight === undefined ? [] : [{ page, weight }];
  });
}

/** Which of `here`, a picture's places, `page` draws: on itself first, then in what it shares. */
function pictureOn(here: readonly PlacedValue[], page: PageEntry): PlacedValue | undefined {
  const shared = new Set<string>(shownSharedSections(page.doc.content));
  return (
    here.find(({ on }) => on === page.id) ??
    here.find(({ on }) => shared.has(on) || on === page.collection) ??
    here.find(
      ({ on }) =>
        (on === "header" && !page.settings.hideHeader) ||
        (on === "footer" && !page.settings.hideFooter),
    )
  );
}

/** Where the site's elements have each picture, by its Media id. */
function placedPictures(input: CheckInput): ReadonlyMap<string, readonly PlacedValue[]> {
  const placed = new Map<string, PlacedValue[]>();
  eachFieldValue(input, ["media"], (each) => {
    const image = imageValueSchema.safeParse(each.value);
    if (!image.success) return;
    const { mediaId } = image.data;
    placed.set(mediaId, [...(placed.get(mediaId) ?? []), each]);
  });
  return placed;
}

/**
 * A finding for each page over a limit: `over` says how many bytes to show and the heaviest part, if
 * it is. The element of a heaviest part that's a picture goes with it, for its *Fix* to show.
 */
function heavyPages(
  input: BuiltCheckInput,
  over: (weight: PageWeight) => { readonly bytes: number; readonly largest: PagePart } | undefined,
): readonly Finding[] {
  const heavy = weighedPages(input).flatMap(({ page, weight }) => {
    const found = over(weight);
    return found === undefined ? [] : [{ page, ...found }];
  });
  if (heavy.length === 0) return [];
  const placed = placedPictures(input);
  return heavy.map(({ page, bytes, largest }) => {
    const { mediaId } = largest;
    const picture = pictureOn(placed.get(mediaId ?? "") ?? [], page);
    return {
      key: page.id,
      place: { kind: "page", pageId: page.id },
      values: {
        pageBytes: bytes,
        largest: largest.kind,
        largestBytes: largest.bytes,
        ...(picture === undefined
          ? {}
          : { pictureOn: picture.on, pictureId: picture.node.props.id }),
      },
    };
  });
}

/** A page that's heavy on a phone, what's further down counted in part ({@link LATER_SHARE}). */
const pageWeightRule: BuiltPageRule = {
  id: "pageWeight",
  level: "tip",
  group: "pageSize",
  check: (input) =>
    heavyPages(input, ({ total, later, largest }) =>
      total - later * (1 - LATER_SHARE) > PAGE_WEIGHT_LIMIT ? { bytes: total, largest } : undefined,
    ),
};

/** A page that loads a lot before its first view: its code, its fonts and its first picture. */
const firstViewRule: BuiltPageRule = {
  id: "firstView",
  level: "tip",
  group: "pageSize",
  check: (input) =>
    heavyPages(input, ({ firstView }) =>
      firstView.bytes > FIRST_VIEW_LIMIT ? firstView : undefined,
    ),
};

/** Fonts that are heavy on the page with the most of them: one finding, as the Theme chooses them. */
const fontsWeightRule: BuiltPageRule = {
  id: "fontsWeight",
  level: "tip",
  group: "pageSize",
  check: ({ site, weights }) => {
    const pages = weights.pages.map(({ fonts }) => ({
      fonts,
      bytes: fonts.reduce((sum, font) => sum + font.bytes, 0),
    }));
    const most = pages.reduce<(typeof pages)[number] | undefined>(
      (heaviest, page) => (page.bytes > (heaviest?.bytes ?? 0) ? page : heaviest),
      undefined,
    );
    const [heaviest] = most?.fonts ?? [];
    if (most === undefined || heaviest === undefined || most.bytes <= FONTS_LIMIT) return [];
    const { body, accent } = site.theme.fonts;
    const role =
      body.family === heaviest.family
        ? "body"
        : accent.family === heaviest.family
          ? "accent"
          : "heading";
    return [
      {
        key: "fonts",
        place: { kind: "theme", setting: `fonts.${role}` },
        values: {
          fontsBytes: most.bytes,
          font: heaviest.family,
          fontBytes: heaviest.bytes,
        },
      },
    ];
  },
};

/** The rules of a finished build, in the order Site Check lists them. */
export const BUILT_PAGE_RULES: readonly BuiltPageRule[] = [
  pageWeightRule,
  firstViewRule,
  fontsWeightRule,
];
