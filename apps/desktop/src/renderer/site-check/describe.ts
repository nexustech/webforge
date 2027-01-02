import { formatFileSize, formatList, plural } from "@webforge/i18n";
import { t } from "@webforge/i18n/components";
import { type ColorRole, elementAt, isKeyOf, type MenuItem, type SiteDoc } from "@webforge/model";
import type { Finding } from "@webforge/site-check";
import { type ComponentLibrary, type LeftOutReason, leftOutBy } from "@webforge/site-components";
import { COLOUR_ROLE_KEYS } from "@webforge/themes";
import { elementPlaceName, ON_PAGE, pageName, quotablePageName } from "../editor/element-place.js";
import { imageFileName } from "../editor/image-file-name.js";
import { elementName } from "../editor/labels.js";
import { colourRefName, ONLY_WORDS, type ShortfallWords, shortfallWords } from "../fields/index.js";

/** The menu item `id`, dropdowns' items included. */
function menuItem(site: SiteDoc, id: string): MenuItem | undefined {
  return site.menu.items
    .flatMap((item) => (item.kind === "group" ? [item, ...item.children] : [item]))
    .find((item) => item.id === id);
}

/** A theme colour's name, as Theme Studio has it. */
const colourName = (role: unknown) =>
  typeof role === "string" && Object.hasOwn(COLOUR_ROLE_KEYS, role)
    ? t(COLOUR_ROLE_KEYS[role as ColorRole])
    : String(role);

/**
 * Where `finding` is, in a few words: "Heading on About", "Menu item Prices", "photo.jpg".
 * `onPage` words an element on a page, for a caller with words of its own (the code trust prompt).
 */
export function describePlace(
  finding: Finding,
  site: SiteDoc,
  library: ComponentLibrary,
  onPage: (element: string, page: string) => string = ON_PAGE,
): string {
  const { place, values = {} } = finding;
  switch (place.kind) {
    case "element":
      // An example to check is told apart from others of its kind by its text (#1449).
      return elementPlaceName(site, library, place.on, place.nodeId, onPage, {
        text: typeof values.exampleText === "string" ? values.exampleText : undefined,
        item: place.item,
      });
    case "menu": {
      const item = menuItem(site, place.itemId);
      const label =
        item === undefined
          ? place.itemId
          : item.kind === "page"
            ? (item.label ?? quotablePageName(site, item.pageId))
            : item.label;
      return t("siteCheck.place.menu", { name: label });
    }
    case "page":
      return pageName(site, place.pageId);
    case "pages":
      return t("siteCheck.place.pages");
    case "media":
      return String(values.name ?? imageFileName(place.mediaId, site));
    case "theme":
      if (place.setting.startsWith("fonts.")) return t("siteCheck.place.fonts");
      // In the Theme tab's words (#1174): "Brand is hard to read on Third surface".
      return t(
        String(values.palette) === "inverse"
          ? "siteCheck.place.reversed"
          : "theme.contrast.hardToRead",
        { foreground: colourName(values.foreground), background: colourName(values.background) },
      );
    case "address":
      return t("siteCheck.place.address");
    case "code":
      return t(`siteCheck.place.code.${place.part}`);
    case "contact":
      return t(`siteCheck.place.contact.${place.field}`);
    case "search":
      return t("siteCheck.place.search");
    case "guide":
      return t(`siteCheck.place.guide.${place.guide}`);
  }
}

/**
 * Site Check's words for a contrast that falls short. Simple mode has no ratio (UI rules §8.3,
 * #1738): a text's or an icon's row says no more, as its place says it's hard to read; a
 * gradient's says it's at one end, and the colour that reads on both, as the colour field does.
 */
const DETAIL_WORDS: ShortfallWords = {
  text: {
    simple: () => undefined,
    advanced: ({ ratio, needed }) => t("siteCheck.detail.contrast", { ratio, required: needed }),
  },
  graphic: {
    simple: () => undefined,
    advanced: ({ ratio, needed }) =>
      t("siteCheck.detail.contrastGraphic", { ratio, required: needed }),
  },
  graphicHovered: {
    simple: () => t("siteCheck.detail.contrastGraphicHoveredSimple"),
    advanced: ({ ratio, needed }) =>
      t("siteCheck.detail.contrastGraphicHovered", { ratio, required: needed }),
  },
  graphicInBox: {
    simple: () => t("siteCheck.detail.contrastGraphicInBoxSimple"),
    advanced: ({ ratio, needed }) =>
      t("siteCheck.detail.contrastGraphicInBox", { ratio, required: needed }),
  },
  gradient: {
    simple: () => t("siteCheck.detail.contrastGradientSimple"),
    advanced: ({ ratio, needed }) =>
      t("siteCheck.detail.contrastGradient", { ratio, required: needed }),
  },
  gradientSuggested: {
    simple: ({ suggested = "" }) =>
      t("siteCheck.detail.contrastGradientSuggestedSimple", { colour: suggested }),
    advanced: ({ ratio, needed, suggested = "" }) =>
      t("siteCheck.detail.contrastGradientSuggested", {
        ratio,
        required: needed,
        colour: suggested,
      }),
  },
  hovered: {
    simple: () => t("siteCheck.detail.contrastHoveredSimple"),
    advanced: ({ ratio, needed }) =>
      t("siteCheck.detail.contrastHovered", { ratio, required: needed }),
  },
  title: {
    simple: () => t("siteCheck.detail.contrastTitleHoveredSimple"),
    advanced: ({ ratio, needed }) =>
      t("siteCheck.detail.contrastTitleHovered", { ratio, required: needed }),
  },
  subtitle: {
    simple: () => t("siteCheck.detail.contrastSubtitleHoveredSimple"),
    advanced: ({ ratio, needed }) =>
      t("siteCheck.detail.contrastSubtitleHovered", { ratio, required: needed }),
  },
  inBox: {
    simple: () => t("siteCheck.detail.contrastInBoxSimple"),
    advanced: ({ ratio, needed }) =>
      t("siteCheck.detail.contrastInBox", { ratio, required: needed }),
  },
};

/** Why an item won't be on the website (#2937), by its reason: `untrusted` is never a finding. */
const LEFT_OUT_WORDS = {
  values: "siteCheck.detail.leftOut.nothingShown",
  empty: "siteCheck.detail.leftOut.nothingShown",
  code: "siteCheck.detail.leftOut.code",
  "loose-list-item": "siteCheck.detail.leftOut.looseListItem",
  "loose-table-part": "siteCheck.detail.leftOut.looseTablePart",
  "loose-in-table": "siteCheck.detail.leftOut.looseInTable",
  "too-many-classes": "siteCheck.detail.leftOut.tooManyClasses",
  "unknown-behaviour": "siteCheck.detail.leftOut.unknownBehaviour",
  "misplaced-part": "siteCheck.detail.leftOut.misplacedPart",
  newer: "siteCheck.detail.leftOut.newer",
  unknown: "siteCheck.detail.leftOut.unknown",
} as const satisfies Record<Exclude<LeftOutReason, "untrusted">, string>;

/** What each part of a page's weight is called (#2286), in a sentence. */
const PART_WORDS = {
  html: "siteCheck.pageSize.part.html",
  styles: "siteCheck.pageSize.part.styles",
  scripts: "siteCheck.pageSize.part.scripts",
  fonts: "siteCheck.pageSize.part.fonts",
  picture: "siteCheck.pageSize.part.picture",
  other: "siteCheck.pageSize.part.other",
} as const;

/** The size a page-size finding is about, and its largest part (#2286); none for any other. */
function pageSizeDetail({
  pageBytes,
  largest,
  largestBytes,
  fontsBytes,
  font,
  fontBytes,
}: NonNullable<Finding["values"]> = {}): string | undefined {
  if (typeof pageBytes === "number" && typeof largest === "string") {
    if (!isKeyOf(PART_WORDS, largest)) return formatFileSize(pageBytes);
    return t("siteCheck.detail.pageSize", {
      size: formatFileSize(pageBytes),
      part: t(PART_WORDS[largest]),
      partSize: formatFileSize(Number(largestBytes)),
    });
  }
  if (typeof fontsBytes !== "number") return undefined;
  return t("siteCheck.detail.fontsSize", {
    size: formatFileSize(fontsBytes),
    font: String(font),
    fontSize: formatFileSize(Number(fontBytes)),
  });
}

/**
 * What else the panel says of `finding`, in `site`, whose components are `library`: a ratio (in
 * Advanced mode), a size; `undefined` when nothing. Simple mode shows no ratio and no file name (UI rules §8.3, #1738).
 */
export function describeDetail(
  finding: Finding,
  site: SiteDoc,
  library: ComponentLibrary,
  advanced: boolean,
): string | undefined {
  const { values, examples } = finding;
  const size = pageSizeDetail(values);
  if (size !== undefined) return size;
  // What a row about a list's items asks to have confirmed: all of it (#2942).
  if (examples?.named !== undefined) {
    const { named, more = 0 } = examples;
    const details = named.map(({ text, words }) =>
      words === true ? t("siteCheck.detail.examples.words", { text }) : text,
    );
    return plural("siteCheck.detail.examples", named.length + more, {
      details: formatList(details, { more }),
    });
  }
  if (values === undefined) return undefined;
  // A linked picture with no alt text (#1541): its link has no name either.
  if (values.linked === 1) return t("siteCheck.detail.linkedPicture");
  if (values.ratio !== undefined && values.required !== undefined) {
    // On a gradient (CT-13), with a theme text colour that reads on both ends if one does.
    return shortfallWords(
      {
        ratio: values.ratio,
        needed: Number(values.required),
        graphic: values.drawn === "graphic",
        gradient: values.on === "gradient",
        where: values.how === "hovered" || values.how === "inBox" ? values.how : undefined,
        part: values.part === "title" || values.part === "subtitle" ? values.part : undefined,
        only:
          typeof values.device === "string" && isKeyOf(ONLY_WORDS, values.device)
            ? values.device
            : undefined,
        suggested:
          typeof values.suggested === "string" ? colourRefName(values.suggested) : undefined,
      },
      advanced,
      DETAIL_WORDS,
    );
  }
  if (values.width !== undefined && values.height !== undefined) {
    return t("siteCheck.detail.size", { width: values.width, height: values.height });
  }
  if (typeof values.bytes === "number") return formatFileSize(values.bytes);
  // The address of a file from another website (3.9), as the code has it. An http:// one can't be
  // allowed, as Settings take https:// addresses only, so it says what to do instead.
  if (typeof values.url === "string") {
    return /^http:\/\//i.test(values.url)
      ? t("siteCheck.detail.insecure", { url: values.url })
      : values.url;
  }
  // Being found (3.17): a page's main headings, and the page whose title or description it shares.
  if (typeof values.headings === "number") {
    return values.headings === 0
      ? t("siteCheck.detail.noHeading")
      : plural("siteCheck.detail.headings", values.headings);
  }
  // The page it's the same as: by its file in Advanced mode, by its name in Simple mode.
  if (typeof values.sameAs === "string") {
    return advanced || typeof values.samePage !== "string"
      ? t("siteCheck.detail.sameAs", { file: values.sameAs })
      : t("siteCheck.detail.sameAsPage", { page: quotablePageName(site, values.samePage) });
  }
  // A rule of the site's own stylesheet that matches nothing (6.8), by its selector.
  if (typeof values.selector === "string") {
    return t("siteCheck.detail.selector", { selector: values.selector });
  }
  // The draft page a link goes to (G37, #864), by its title.
  if (typeof values.draftPage === "string") {
    return t("siteCheck.detail.draftPage", { page: values.draftPage });
  }
  // The section or element a link goes to that the website leaves out (#2791), named unless it's one
  // this version doesn't know.
  if (typeof values.leftOutOn === "string" && typeof values.leftOutId === "string") {
    const target = elementAt(site, values.leftOutOn, values.leftOutId);
    if (target === undefined) return undefined;
    return leftOutBy(library.components, target) === "unknown"
      ? t("siteCheck.detail.unknownSection")
      : t("siteCheck.detail.leftOutSection", {
          section: elementName(target, library, site.sharedSections),
        });
  }
  if (typeof values.leftOut === "string" && isKeyOf(LEFT_OUT_WORDS, values.leftOut)) {
    return t(LEFT_OUT_WORDS[values.leftOut]);
  }
  // The section a link goes to that is set to Don't publish (#2872), by its name in Layers.
  if (typeof values.hiddenOn === "string" && typeof values.hiddenId === "string") {
    const section = elementAt(site, values.hiddenOn, values.hiddenId);
    return section === undefined
      ? undefined
      : t("siteCheck.detail.unpublishedSection", {
          section: elementName(section, library, site.sharedSections),
        });
  }
  // The first detail of a text marked as an example (#1228, WN-3), as written there.
  if (typeof values.example === "string") {
    return t("siteCheck.detail.example", { detail: values.example });
  }
  // A marked text with no detail that looks like a fact: what This Is Correct confirms (#1449).
  if (typeof values.exampleText === "string") return t("siteCheck.detail.exampleText");
  // A rating marked as an example (#1532), on an element with no text marked.
  if (typeof values.exampleRating === "string") {
    return t("siteCheck.detail.exampleRating", { rating: values.exampleRating });
  }
  // A note on an element (UX-17), as the person wrote it.
  if (typeof values.note === "string") return values.note;
  // The year a published site shows (F-CM-8), as it was published.
  if (typeof values.publishedYear === "number") {
    return t("siteCheck.detail.publishedYear", { year: String(values.publishedYear) });
  }
  return undefined;
}
