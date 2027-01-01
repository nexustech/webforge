import type { NodeDoc } from "@webforge/model";
import { siteLibrary } from "./catalogue/index.js";
import type { ComponentLibrary } from "./component-def.js";
import { defineComponent, withComponents } from "./define.js";
import { EDITOR_RENDER_CONTEXT } from "./render-context.js";
import type { RenderContext } from "./schema.js";

// A list of components with one more than Webforge's own (#2158), at
// @webforge/site-components/testing: what a site with a component of its own (ADR 0028) gives
// each reader of its list, so every reader's test checks it finds the site's list, not the
// built-in one. Only tests may import this entry (dependency-cruiser's
// `site-components-testing-only-in-tests`).

/** The added component's type: an element, in no built-in list. */
export const EXTRA_TYPE = "TestExtra";

/** Its name in the Add panel and the catalogue. */
export const EXTRA_LABEL = "Opening times strip";

/**
 * An element of the site's own that declares what Webforge's rules read (#1995): it takes visitors'
 * messages, shows another site's content, and writes the page's main heading from its `heading`.
 */
export const EXTRA_ENQUIRY_TYPE = "TestEnquiry";

/** Webforge's own components, {@link EXTRA_TYPE} and {@link EXTRA_ENQUIRY_TYPE}. */
export const extraLibrary: ComponentLibrary = withComponents(siteLibrary, {
  [EXTRA_TYPE]: defineComponent({
    label: EXTRA_LABEL,
    icon: "clock-3",
    fields: { note: { kind: "text", label: "Note" } },
    defaults: { note: "Open every day" },
    render: () => null,
  }),
  [EXTRA_ENQUIRY_TYPE]: defineComponent({
    label: "Booking enquiry",
    icon: "calendar-heart",
    fields: { heading: { kind: "text", label: "Heading" } },
    defaults: { heading: "Book a table" },
    collects: { what: "message" },
    embedsThirdParty: true,
    // Not `title`, which a heading's text is looked for in when a kind declares none.
    mainHeading: { field: "heading" },
    render: () => null,
  }),
});

/**
 * What the kinds that draw nothing as first added are given, for the tests over every kind: a
 * picture, a video, a map, something in a Footer's column.
 */
const KIND_CONTENT: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  Image: { image: { mediaId: "photo", alt: "Loaves" } },
  GalleryImage: { image: { mediaId: "photo", alt: "Loaves" } },
  Logo: { image: { mediaId: "photo", alt: "Loaves" } },
  EmbedVideo: { address: "https://www.youtube.com/watch?v=aqz-KE-bpKQ" },
  EmbedMap: { address: "1 High Street, Hightown" },
  FooterColumn: { content: [{ type: "Text", props: { id: "in-column", body: "<p>Open</p>" } }] },
};

/** One of each Advanced-mode option, for the tests that each reaches the element it is set on. */
export const ADVANCED = {
  className: "own-class",
  anchorId: "own-anchor",
  attributes: { "data-own": "1" },
};

/** `type` with its defaults, what it needs to draw something, and `own` set on it. */
export function filledNode(type: string, own: Readonly<Record<string, unknown>> = {}): NodeDoc {
  const defaults = siteLibrary.components[type]?.defaults;
  return { type, props: { ...defaults, ...KIND_CONTENT[type], id: `${type}-1`, ...own } };
}

/**
 * The context every kind draws in: a picture resolves, the site has a menu and a social profile,
 * and the page is a post with tags and an address on the web. Without one of them Menu links,
 * Social links, Post tags (6.10b) or Share buttons (6.17b) draw nothing.
 */
export const KIND_CONTEXT: RenderContext = {
  ...EDITOR_RENDER_CONTEXT,
  image: () => ({
    sources: [],
    src: "photo.jpg",
    fallback: { type: "image/jpeg", srcset: "" },
    width: 800,
    height: 600,
    alt: "Loaves",
  }),
  navigation: [{ label: "About", href: "about.html", current: false }],
  socialProfiles: [{ network: "instagram", url: "https://instagram.com/rosasbakery" }],
  item: (field) =>
    field === "tags"
      ? { kind: "tags", tags: [{ name: "News", path: "blog/tag/news" }] }
      : undefined,
  pageAddress: "https://rosasbakery.co.uk/blog/news.html",
};

export { framesIn } from "./own-frame.js";
// For the tests that what a component may write (packages/component) is what's read here, and that
// no class it may have styles the page round it, which takes the site's stylesheet (packages/pipeline).
export {
  BEHAVIOUR_ATTRIBUTE,
  HOLE_ATTRIBUTE,
  isOwnClass,
  NO_FIELD,
  PAGE_CLASSES,
  REACHING_CLASSES,
  reachesOut,
} from "./own-html.js";
// For the test that a site's own components show rich text as these do (packages/component, #2803).
export { BODY_TEXT_CLASSES } from "./typography.js";
