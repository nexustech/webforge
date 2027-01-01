import { t } from "@webforge/i18n/components";
import {
  altTextFor,
  anchorFinder,
  eachElement,
  eachLink,
  exampleFields,
  factDetailsIn,
  findBrokenLinks,
  findUnpublishedLinks,
  firstTextOf,
  hasLink,
  imageValueSchema,
  isDraftPage,
  isExample,
  isSampleEmail,
  isSamplePhone,
  isStoredComponentType,
  itemExampleOf,
  type LinkItem,
  linkValueSchema,
  mayHoldSampleDetail,
  mediaItem,
  publishedSite,
  sampleDetailsIn,
  shortened,
} from "@webforge/model";
import {
  type Catalogue,
  isPriceMark,
  kindIn,
  lastDayOf,
  leftOutBy,
  ratingOf,
} from "@webforge/site-components/catalogue-data";
import {
  EXAMPLE_TEXT_SHOWN,
  exampleRows,
  type MarkedInList,
  type MarkedPrices,
  markOf,
  priceRows,
} from "../example-rows.js";
import {
  eachFieldValue,
  elementPlace,
  exportedPlaces,
  fieldKey,
  itemKey,
  notDrawnIn,
  type PlacedValue,
  placeInItem,
  plainText,
  unusedThere,
} from "../fields.js";
import { withoutLeftOut } from "../left-out.js";
import type { CheckInput, CheckRule, Finding, FindingPlace } from "../types.js";

/** A link that goes nowhere on the website. */
type DeadLink = ReturnType<typeof findBrokenLinks>[number];

/** Where a link is, for the panel to jump to it: a menu item, or its element. */
const linkPlace = ({ on, nodeId, item }: Pick<DeadLink, "on" | "nodeId" | "item">): FindingPlace =>
  on === "menu"
    ? { kind: "menu", itemId: nodeId }
    : { kind: "element", on, nodeId, ...placeInItem(item) };

/** Which link of a list's item `item` is, in a finding's key: two items' links are two findings. */
const linkInItem = (item: LinkItem): string => `${itemKey(item)}#${item.nth}`;

/** What a link's key has before what it goes to: the item it's in, if it's in one. */
const itemBefore = (item: LinkItem | undefined): string =>
  item === undefined ? "" : `${linkInItem(item)}/`;

/** Which of its element's links one is, in a finding's key: by its item's id, for one in an item. */
const linkAt = ({ at, item }: { readonly at: string; readonly item?: LinkItem }): string =>
  item === undefined ? at : linkInItem(item);

/** A dead link's finding: its place, and a key of that and what it goes to. */
const deadLinkFinding = (link: DeadLink): Finding => ({
  key: `${link.on}/${link.nodeId}/${itemBefore(link.item)}${
    "mediaId" in link
      ? link.mediaId
      : "collectionId" in link
        ? `list:${link.collectionId}`
        : `${link.pageId}#${link.anchor ?? ""}`
  }`,
  place: linkPlace(link),
});

/** What an anchor in the person's own `site` is, knowing which elements a build leaves out (#2791). */
const anchorsIn = ({ site, catalogue }: CheckInput) =>
  anchorFinder(site, (node) => leftOutBy(catalogue, node) !== undefined);

/**
 * The published links of the person's own site that go nowhere on the website, each to an element a
 * build leaves out with that (`leftOut`). Links in hidden elements, and in fields not drawn, aren't
 * exported, so they don't count, nor do those on a draft page.
 */
function deadLinks(input: CheckInput): DeadLink[] {
  const kept = withoutLeftOut(input.site, input.catalogue);
  const exported = exportedPlaces(publishedSite(kept));
  const options = { skipHidden: true, notDrawn: notDrawnIn(input) };
  return findBrokenLinks(kept, options, anchorsIn(input)).filter((link) => exported(link.on));
}

/**
 * Links to a page, a section, a document or a Blog's list (#940) that isn't there any more (F-ED-18): *Should fix*, and
 * *Must fix* to publish (X5). A draft page is there: links to it are {@link draftLinksRule}'s; so is
 * an element a build leaves out: {@link leftOutLinksRule}'s.
 */
export const brokenLinksRule: CheckRule = {
  id: "brokenLinks",
  level: "should",
  strictOnPublish: true,
  drafts: true,
  leftOut: true,
  check: (input) =>
    deadLinks(input)
      .filter((link) => !("leftOut" in link))
      .map(deadLinkFinding),
};

/**
 * Links to a section or element a build leaves out for want of a component to draw it with (#2791):
 * it's in the site, and on the canvas, but not on the website. *Should fix*, and *Must fix* to
 * publish, as a broken link is. On a draft page, the link is {@link draftLinksRule}'s.
 */
export const leftOutLinksRule: CheckRule = {
  id: "leftOutLinks",
  level: "should",
  strictOnPublish: true,
  drafts: true,
  leftOut: true,
  // With nothing left out, as in most sites, no walk of its links for it.
  check: (input) => {
    const { site, catalogue } = input;
    if (withoutLeftOut(site, catalogue) === site) return [];
    return deadLinks(input).flatMap((link) => {
      if (!("leftOut" in link)) return [];
      const { on, nodeId, pageId, anchor, leftOut } = link;
      const at = linkAt(link);
      const page = site.pages[pageId];
      if (page === undefined || isDraftPage(site, page)) return [];
      const values = { pageId, leftOutOn: leftOut.on, leftOutId: leftOut.nodeId };
      const key = `${on}/${nodeId}/${at}/${pageId}#${anchor}`;
      return [{ key, place: linkPlace(link), values }];
    });
  },
};

/**
 * Buttons with text and no link (#1256): a Hero's, a Call to action's, a Button or a pricing plan's,
 * each a link field naming the text field that labels it (`button`). The export leaves such a
 * button out, as a Buy button with no payment link. *Should fix* on export and publish alike, so it
 * never blocks publishing (product owner, 21 Nov 2026). Jumping to it selects the element, with its
 * link in the Edit panel. An element of the site's own components is listed once, by what it drew
 * (#2937): which of its fields the button's link is, a drawing doesn't say.
 */
export const buttonLinksRule: CheckRule = {
  id: "buttonLinks",
  level: "should",
  check: (input) => {
    const found: Finding[] = [];
    eachFieldValue(input, ["text"], (placed) => {
      const component = input.catalogue[placed.node.type];
      if (component === undefined) return;
      const link = Object.entries(component.fields).find(
        ([, field]) => field.kind === "link" && field.button === placed.field,
      )?.[0];
      if (link === undefined || typeof placed.value !== "string") return;
      if (plainText(placed.value).trim() === "" || hasLink(placed.node.props[link])) return;
      found.push({ key: fieldKey({ ...placed, field: link }), place: elementPlace(placed) });
    });
    const { site, catalogue } = input;
    if (Object.keys(site.components).length === 0) return found;
    const exported = exportedPlaces(site);
    eachElement(
      site,
      (node, on) => {
        if (
          !exported(on) ||
          kindIn(catalogue, node.type)?.drewUnlinkedButton?.(node.props) !== true
        )
          return;
        found.push({ key: `${on}/${node.props.id}`, place: elementPlace({ on, node }) });
      },
      { skipHidden: true },
    );
    return found;
  },
};

/**
 * Links on the published site to a draft page (G37, #864): the export leaves them out, as the page
 * isn't published. *Should fix*, and *Must fix* to publish, as a broken link is. A menu item for a
 * draft page isn't one: the menu leaves it out until the page is published, as it should.
 */
export const draftLinksRule: CheckRule = {
  id: "draftLinks",
  level: "should",
  strictOnPublish: true,
  drafts: true,
  check: (input) => {
    const { site } = input;
    const published = publishedSite(site);
    // A site without drafts, as most are, has no link to one: no walk of its links for it.
    if (published === site) return [];
    const exported = exportedPlaces(published);
    const found: Finding[] = [];
    eachLink(
      site,
      (on, nodeId, link, _at, item) => {
        if (on === "menu" || link.kind !== "page" || !exported(on)) return;
        const page = site.pages[link.pageId];
        if (page === undefined || !isDraftPage(site, page)) return;
        found.push({
          key: `${on}/${nodeId}/${itemBefore(item)}${link.pageId}#${link.anchor ?? ""}`,
          place: { kind: "element", on, nodeId, ...placeInItem(item) },
          values: { pageId: link.pageId, draftPage: page.title },
        });
      },
      { skipHidden: true, notDrawn: notDrawnIn(input) },
    );
    return found;
  },
};

/**
 * Links on the published site to a section set to **Don't publish** (#2872): the link opens its
 * page, but not at the section, which isn't there. *Should fix* on export and publish alike, so it
 * never blocks publishing (product owner, 25 Dec 2026), unlike a link to something gone. A link to
 * a draft page is {@link draftLinksRule}'s, once, whatever is hidden on it.
 */
export const unpublishedLinksRule: CheckRule = {
  id: "unpublishedLinks",
  level: "should",
  drafts: true,
  leftOut: true,
  check: (input) => {
    const published = publishedSite(withoutLeftOut(input.site, input.catalogue));
    const exported = exportedPlaces(published);
    return findUnpublishedLinks(published, anchorsIn(input), { notDrawn: notDrawnIn(input) })
      .filter((link) => exported(link.on))
      .map((link) => {
        const { on, nodeId, pageId, anchor, hidden } = link;
        return {
          key: `${on}/${nodeId}/${linkAt(link)}/${pageId}#${anchor}`,
          place: linkPlace(link),
          values: { pageId, hiddenOn: hidden.on, hiddenId: hidden.nodeId },
        };
      });
  },
};

/**
 * An image placed on a page that was deleted from Media (F-ED-5): the export leaves it out, with a
 * warning, so the page has a gap there. One of the site's own components left out for having nothing
 * else to show counts too (#2163), as the deleted image is why; what's inside one doesn't.
 */
export const missingImagesRule: CheckRule = {
  id: "missingImages",
  level: "should",
  leftOut: true,
  check: (input) => {
    const found: Finding[] = [];
    eachFieldValue(input, ["media"], (placed) => {
      const image = imageValueSchema.safeParse(placed.value);
      if (!image.success) return;
      const isGone = mediaItem(input.site.media, image.data.mediaId)?.kind !== "image";
      if (isGone && !placed.ancestors.some((node) => leftOutBy(input.catalogue, node))) {
        found.push({ key: fieldKey(placed), place: elementPlace(placed) });
      }
    });
    return found;
  },
};

/**
 * A section's background image (2.26): drawn behind its content, so decorative, with no alt text.
 * The library knows it by this name too (`fieldsHiddenBy`).
 */
const BACKGROUND_IMAGE_FIELD = "backgroundImage";

/**
 * An image without alt text, its own or the placement's (G15): screen readers and search engines
 * need it, and an image link has no other text. A section's background image needs none.
 */
export const altTextRule: CheckRule = {
  id: "altText",
  level: "should",
  check: (input) => {
    const found: Finding[] = [];
    eachFieldValue(input, ["media"], (placed) => {
      if (placed.field === BACKGROUND_IMAGE_FIELD) return;
      const image = imageValueSchema.safeParse(placed.value);
      if (!image.success) return;
      const meta = mediaItem(input.site.media, image.data.mediaId);
      if (meta?.kind !== "image") return;
      if (altTextFor(image.data, meta).trim() === "") {
        found.push({
          key: fieldKey(placed),
          place: elementPlace(placed),
          // The image, for the assistant to write its alt text from its name (#873); and whether
          // it's a link (CP-9, #1541), whose name its alt text is, for the panel to say so.
          values: {
            image: meta.fileName,
            mediaId: image.data.mediaId,
            // Not by a field of a site's own component, which can be for anything in it.
            ...(!isStoredComponentType(placed.node.type) &&
            hasLink(placed.node.props.link) &&
            !unusedThere(input.site, placed, "link")
              ? { linked: 1 }
              : {}),
          },
        });
      }
    });
    return found;
  },
};

/**
 * The starter texts that ask the person to write their own (`Say what this slide shows.`): left
 * as they are, a visitor reads an instruction, wherever they are. Short labels a site may keep
 * (*Find out more*, *Send*) aren't among them, and those in ordinary words are {@link STARTER_WORDS}.
 */
const STARTER_PROMPTS = [
  "starter.text",
  "starter.heroText",
  "starter.textBody",
  "starter.textImageBody",
  "starter.ctaText",
  "starter.faqAnswer",
  "starter.featureText",
  "starter.columnText",
  "starter.slideText",
  "starter.tabText",
  "starter.videoText",
  "starter.mapText",
  "starter.planDetails",
  "starter.teamMemberText",
  "starter.testimonialsText",
  "starter.testimonialQuote",
  "starter.phraseOne",
  "starter.phraseTwo",
  "starter.phraseThree",
  // The note to the owner opening the Privacy, Terms and Cookies pages (#855, #866): left in,
  // visitors read that it isn't legal advice.
  "legalPage.note",
] as const;

/**
 * The starter texts that are ordinary words (#3101): *Your name* is a fine label for a form's field,
 * and *What you do* a fine title. Each counts only while it's still its own field's starter text.
 */
const STARTER_WORDS = [
  "starter.listItem",
  "starter.teamMemberName",
  "starter.teamMemberRole",
  "starter.testimonialName",
  "starter.testimonialRole",
  "starter.quoteName",
] as const;

/**
 * Text that is still a placeholder: dummy Latin, or a sentence telling the owner what to write
 * (*Say what…*, *Tell visitors…*, *Describe what…*, *Add your…*, *Write something…*), as the
 * starter texts and the Blank template have them. English only, as the templates are.
 */
const PROMPT_START =
  /^(say (what|how|in one|in a)|tell visitors|describe what|add your|write something)\b/i;
const LOREM = /\blorem ipsum\b/i;
/** The domains kept for examples: a link or e-mail address there goes nowhere. */
const EXAMPLE_DOMAIN = /(^|[@./])example\.(com|org|net)(?=$|[/:?#"'\s])/i;

/**
 * The lines of a new plan's list (#1589), each found while the others are changed. Every other starter
 * text is looked for as a field's whole text.
 */
const STARTER_LINES = [
  "starter.planLineOne",
  "starter.planLineTwo",
  "starter.planLineThree",
] as const;

/** Whether rich text's `html` has a line of a list that is still one of {@link STARTER_LINES}. */
const hasStarterLine = (html: string, lines: ReadonlySet<string>) =>
  html.includes("<li") && html.split(/<\/(?:p|li)>/i).some((line) => lines.has(plainText(line)));

/** Whether `text`, a field's plain text, is placeholder text. */
function isPlaceholderText(text: string, prompts: ReadonlySet<string>): boolean {
  return prompts.has(text) || LOREM.test(text) || PROMPT_START.test(text);
}

/** The catalogue's defaults as plain text, each made once: they never change while it runs. */
const DEFAULT_TEXTS = new Map<string, string>();
function defaultText(fallback: string): string {
  let text = DEFAULT_TEXTS.get(fallback);
  if (text === undefined) {
    text = plainText(fallback);
    DEFAULT_TEXTS.set(fallback, text);
  }
  return text;
}

/**
 * Whether `text` is still `placed`'s field's default where that default asks for the person's own:
 * it only names the field or the element (a new Heading's *Heading*, a Text's *Text*), or is one of
 * `words`, {@link STARTER_WORDS}. One of the site's own components starts with words written for the
 * site (#3133): its name is a good title (*Lunch menu*), so there only a field's own label counts.
 */
function isAskingDefault(
  text: string,
  placed: PlacedValue,
  words: ReadonlySet<string>,
  catalogue: Catalogue,
): boolean {
  const component = catalogue[placed.node.type];
  const fallback = component?.defaults[placed.field];
  if (component === undefined || typeof fallback !== "string") return false;
  if (text !== defaultText(fallback)) return false;
  if (text === component.fields[placed.field]?.label) return true;
  return !isStoredComponentType(placed.node.type) && (text === component.label || words.has(text));
}

/** Whether `value`, a link field's value, goes to an example domain. */
function isExampleLink(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  const link = linkValueSchema.safeParse(value);
  if (!link.success) return false;
  if (link.data.kind === "url") return EXAMPLE_DOMAIN.test(link.data.href);
  return link.data.kind === "email" && EXAMPLE_DOMAIN.test(link.data.address);
}

/** Whether rich text's `html` links to an example domain. */
const linksToExample = (html: string) =>
  html.includes("href=") &&
  [...html.matchAll(/href="([^"]*)"/g)].some(([, href = ""]) => EXAMPLE_DOMAIN.test(href));

/** `{year}`, as the export fills it in (`@webforge/pipeline`'s `withYear`): any case. */
const YEAR_TOKEN = /\{year\}/i;

/**
 * A `<script>` or `<style>` element, which the export leaves as written: the same pattern as
 * `withYear`'s in `@webforge/pipeline` (`site-files.ts`), which this package can't import. Keep
 * them alike.
 */
const SCRIPT_OR_STYLE = /<(script|style)\b[\s\S]*?<\/\1\s*>/gi;

/** Whether the export fills in `{year}` in `html`: anywhere but in its scripts and styles. */
const showsYear = (html: string) => YEAR_TOKEN.test(html.replace(SCRIPT_OR_STYLE, ""));

/** The parts of Settings' Custom Code that go into every page's HTML. */
const PAGE_CODE_PARTS = ["head", "bodyEnd"] as const;

/**
 * The year a published site shows is out of date (F-CM-8): the export fills `{year}` in with the
 * year it's built in, anywhere in a page's HTML but its scripts and styles, and the site was last
 * published in an earlier year. A tip to publish again, at the first place that has it: an
 * element's text or Custom Code, then Settings' Custom Code, then a page's title or description.
 * Ignoring it lasts until the next year.
 */
export const outdatedYearRule: CheckRule = {
  id: "outdatedYear",
  level: "tip",
  check: (input) => {
    const { published, site } = input;
    if (published === undefined || published.year >= published.thisYear) return [];
    const using: PlacedValue[] = [];
    eachFieldValue(input, ["text", "richtext", "code"], (placed) => {
      if (typeof placed.value === "string" && showsYear(placed.value)) using.push(placed);
    });
    const [element] = using;
    const part = PAGE_CODE_PARTS.find((each) => showsYear(site.code?.[each] ?? ""));
    const page = Object.values(site.pages).find(
      ({ title, settings }) =>
        YEAR_TOKEN.test(title) || YEAR_TOKEN.test(settings.description ?? ""),
    );
    const place: FindingPlace | undefined =
      element !== undefined
        ? elementPlace(element)
        : part !== undefined
          ? { kind: "code", part }
          : page !== undefined
            ? { kind: "page", pageId: page.id }
            : undefined;
    return place === undefined
      ? []
      : [
          {
            key: `${published.year}/${published.thisYear}`,
            place,
            values: { publishedYear: published.year },
          },
        ];
  },
};
/** A date field's value: `YYYY-MM-DD`. */
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * An Announcement bar past its last day (6.4): the export still writes it, and its script hides
 * it only once the page is drawn, so visitors see it for a moment on every page. A tip to delete
 * it, at each one. Its key has the last day, so a new last day asks again. Found by what each
 * kind declares (`expires`), never its name (#1995).
 */
export const pastAnnouncementRule: CheckRule = {
  id: "pastAnnouncement",
  level: "tip",
  check: ({ site, today, catalogue }) => {
    if (today === undefined) return [];
    const exported = exportedPlaces(site);
    const found: Finding[] = [];
    eachElement(
      site,
      (node, on) => {
        const lastDay = lastDayOf(kindIn(catalogue, node.type), node.props);
        if (lastDay === undefined || !exported(on)) return;
        if (DATE.test(lastDay) && lastDay < today) {
          found.push({
            key: `${on}/${node.props.id}/${lastDay}`,
            place: elementPlace({ on, node }),
          });
        }
      },
      { skipHidden: true },
    );
    return found;
  },
};

/**
 * Placeholder text and links (X5): a starter text's instruction, a default that only asks for the
 * person's own words, dummy Latin, or a link to `example.com`. *Should fix*, and *Must fix* to publish; *Ignore* covers a false alarm.
 */
export const placeholdersRule: CheckRule = {
  id: "placeholders",
  level: "should",
  strictOnPublish: true,
  check: (input) => {
    const prompts = new Set(STARTER_PROMPTS.map((key) => plainText(t(key))));
    const lines = new Set(STARTER_LINES.map((key) => plainText(t(key))));
    const words = new Set(STARTER_WORDS.map((key) => plainText(t(key))));
    const found: Finding[] = [];
    eachFieldValue(input, ["text", "richtext", "link"], (placed) => {
      const { value } = placed;
      // A text marked as an example is {@link sampleDetailsRule}'s: reported once (#1228).
      if (typeof value === "string" && isMarked(placed)) return;
      const text = typeof value === "string" ? plainText(value) : undefined;
      const placeholder =
        text === undefined
          ? isExampleLink(value)
          : isPlaceholderText(text, prompts) ||
            hasStarterLine(value as string, lines) ||
            isAskingDefault(text, placed, words, input.catalogue) ||
            linksToExample(value as string);
      if (placeholder) found.push({ key: fieldKey(placed), place: elementPlace(placed) });
    });
    return found;
  },
};

/**
 * The first made-up email address or phone number in `html`, a text or rich text field's value, if
 * it holds one. With an email link to an example domain, which is {@link placeholdersRule}'s, only a
 * sample phone beside it counts: never one finding twice, and never one hidden by the other.
 */
function sampleDetailOf(html: string): string | undefined {
  const found = sampleDetailsIn(plainText(html));
  return linksToExample(html) ? found.find((detail) => !detail.includes("@")) : found[0];
}

/** A field that names its element, a testimonial's `name` or a card's `title`, in a list too. */
const NAMING_FIELD = /(^|\.)(name|title)$/;

/** Whether the value `placed` is marked as an example. */
const isMarked = (placed: PlacedValue) => isExample(placed.node.props, markOf(placed));

/** The number `value`, a link field's value, rings, if it's one kept for drama and examples. */
function samplePhoneOf(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const link = linkValueSchema.safeParse(value);
  if (!link.success || link.data.kind !== "phone") return undefined;
  return isSamplePhone(link.data.number) ? link.data.number : undefined;
}

/**
 * Made-up contact details (#1254): an email address at a domain kept for examples, or a phone
 * number kept for drama and examples, as a template's samples are. In Site Settings' email or
 * phone, an element's text, or a link that rings it, one finding a place; a field bound to Site
 * Settings is found there. Email links to an example domain are {@link placeholdersRule}'s. *Should
 * fix*, and *Must fix* to publish: a published site would give it as the business's own.
 *
 * And every text marked as holding an example (#1228, WN-3): a detail a generated text made up,
 * or a template's sample testimonial, until the person edits it or says it's correct. Each element
 * is found once, however many of its own texts are marked, naming the first detail in them that
 * looks like a fact, and never as a placeholder too. So is a rating a generated change gave (#1532).
 * The marked texts in its lists' items have rows of their own, by {@link exampleRows} (#2942), and its
 * prices share its section's, by {@link priceRows} (#3068).
 */
export const sampleDetailsRule: CheckRule = {
  id: "sampleDetails",
  level: "should",
  strictOnPublish: true,
  check: (input) => {
    // A list's marked texts, and a section's prices, keep their place until their rows are made.
    const found: (Finding | MarkedInList | MarkedPrices)[] = [];
    const lists = new Map<string, MarkedInList>();
    const sections = new Map<string, MarkedPrices>();
    const { contact, general } = input.site.settings;
    const { language } = general;
    if (contact.email !== undefined && isSampleEmail(contact.email)) {
      found.push({
        key: "contact.email",
        place: { kind: "contact", field: "email" },
        values: { example: contact.email },
      });
    }
    if (contact.phone !== undefined && isSamplePhone(contact.phone)) {
      found.push({
        key: "contact.phone",
        place: { kind: "contact", field: "phone" },
        values: { example: contact.phone },
      });
    }
    // The finding of each element with a text marked as an example, by its place and id, and
    // whether its text is named by a name or title field yet.
    const markedAt = new Map<string, { readonly index: number; named: boolean }>();
    const elementOf = ({ on, node }: PlacedValue) => `${on}/${node.props.id}`;
    const addMarked = (
      placed: PlacedValue,
      named: boolean,
      values: NonNullable<Finding["values"]>,
    ) => {
      markedAt.set(elementOf(placed), { index: found.length, named });
      found.push({
        key: fieldKey(placed),
        place: elementPlace(placed),
        values,
        // All of the element's own but its prices, which are in its section's row.
        examples: {
          elements: [
            {
              nodeId: placed.node.props.id,
              marks: exampleFields(placed.node.props).filter(
                (mark) =>
                  itemExampleOf(mark) === undefined &&
                  !isPriceMark(
                    placed.node.type,
                    input.catalogue[placed.node.type],
                    mark,
                    placed.node.props[mark],
                    language,
                  ),
              ),
            },
          ],
        },
      });
    };
    eachFieldValue(input, ["text", "richtext", "link", "rating"], (placed) => {
      const { node, field, value } = placed;
      const bindings = node.props.bindings;
      if (typeof bindings === "object" && bindings !== null && field in bindings) return;
      const component = input.catalogue[node.type];
      // The text beside a rating is a text as any other here.
      if (
        component?.ratings?.includes(field) === true &&
        component.fields[field]?.kind !== "text"
      ) {
        // One finding an element here too (#1532): its rating's own only while no text of it is
        // marked, as a text says better which it is.
        if (ratingOf(value) !== undefined && isMarked(placed) && !markedAt.has(elementOf(placed))) {
          addMarked(placed, false, { exampleRating: String(value) });
        }
        return;
      }
      if (typeof value === "string" && isMarked(placed)) {
        // One finding an element, however many of its texts are marked (a testimonial's quote,
        // name and role), with the first detail of any of them that looks like a fact, and the
        // text it's known by (#1449): its name or title, else its first marked text.
        const plain = plainText(value);
        // An empty text holds nothing to check: no row for it (#1449).
        if (plain === "") return;
        const { item } = placed;
        if (item !== undefined) {
          const key = `${elementOf(placed)}/${item.list}`;
          let list = lists.get(key);
          if (list === undefined) {
            // An item of a list in the site's own component is a card with a row to open; one of
            // Webforge's own lists is a form field's choices, a word or two each, told apart from
            // another field's by its label.
            const byItem = isStoredComponentType(node.type);
            const fields = Object.entries(component?.fields ?? {});
            const known = byItem
              ? undefined
              : firstTextOf(
                  node.props,
                  fields.map(([name, { kind }]) => ({ name, kind })),
                );
            list = {
              texts: [],
              byItem,
              known: known === undefined ? undefined : shortened(known, EXAMPLE_TEXT_SHOWN),
            };
            lists.set(key, list);
            found.push(list);
          }
          list.texts.push({ placed: { ...placed, item }, plain });
          return;
        }
        if (isPriceMark(node.type, component, field, value, language)) {
          const section = placed.ancestors[0] ?? node;
          const key = `${placed.on}/${section.props.id}`;
          let prices = sections.get(key);
          if (prices === undefined) {
            prices = { section, prices: [] };
            sections.set(key, prices);
            found.push(prices);
          }
          prices.prices.push({ placed: { on: placed.on, node, field }, plain });
          return;
        }
        const [detail] = factDetailsIn(plain, language);
        const naming = NAMING_FIELD.test(field);
        const text = shortened(plain, EXAMPLE_TEXT_SHOWN);
        const marked = markedAt.get(elementOf(placed));
        if (marked === undefined) {
          addMarked(placed, naming, {
            exampleText: text,
            ...(detail === undefined ? {} : { example: detail.text }),
          });
          return;
        }
        const first = found[marked.index];
        if (first === undefined || "texts" in first || "prices" in first) return;
        const values = { ...first.values };
        if (detail !== undefined && values.example === undefined) values.example = detail.text;
        if (values.exampleText === undefined || (naming && !marked.named)) {
          values.exampleText = text;
          marked.named = naming;
        }
        found[marked.index] = { ...first, values };
        return;
      }
      // Most text has no `@` and no digits: passed over before it's made plain (ADR 0016).
      const sample =
        typeof value === "string"
          ? mayHoldSampleDetail(value)
            ? sampleDetailOf(value)
            : undefined
          : samplePhoneOf(value);
      if (sample === undefined) return;
      // Named, so the row says what's wrong: a button that rings it shows no number.
      found.push({
        key: fieldKey(placed),
        place: elementPlace(placed),
        values: { example: sample },
      });
    });
    return found.flatMap((each) => {
      if ("texts" in each) return exampleRows(each, language);
      return "prices" in each ? priceRows(each, input.catalogue, language) : [each];
    });
  },
};
