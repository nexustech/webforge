import { siteLibrary } from "./catalogue/index.js";
import type { ComponentLibrary } from "./component-def.js";
import { defineComponent, withComponents } from "./define.js";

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
