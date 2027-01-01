import { t } from "@webforge/i18n/components";
import type { LayoutDoc, PageDoc } from "@webforge/model";
import type { ComponentLibrary } from "../component-def.js";
import { createLibrary } from "../define.js";
import { accordionComponents } from "./accordion.js";
import { announcementBarComponents } from "./announcement-bar.js";
import { basicComponents } from "./basic.js";
import { buttonComponents } from "./button.js";
import { carouselComponents } from "./carousel.js";
import { columnsComponents } from "./columns.js";
import { commerceComponents } from "./commerce.js";
import { contactButtonsComponents } from "./contact-buttons.js";
import { contactDetailsComponents } from "./contact-details.js";
import { customCodeComponents } from "./custom-code.js";
import { elementsComponents } from "./elements.js";
import { embedsComponents } from "./embeds.js";
import { faqComponents } from "./faq.js";
import { featuresComponents } from "./features.js";
import { footerComponents } from "./footer.js";
import { formsComponents } from "./forms.js";
import { galleryComponents } from "./gallery.js";
import { headerComponents } from "./header.js";
import { heroComponents } from "./hero.js";
import { iconComponents } from "./icon.js";
import { imageComponents } from "./image.js";
import { latestPostsComponents } from "./latest-posts.js";
import { listComponents } from "./list.js";
import { logosComponents } from "./logos.js";
import { menuComponents } from "./menu.js";
import { postTagsComponents } from "./post-tags.js";
import { pricingComponents } from "./pricing.js";
import { sectionsComponents } from "./sections.js";

export { FIRST_SCREEN_CLASSES } from "./hero.js";

import { quoteComponents } from "./quote.js";
import { scrollingTextComponents } from "./scrolling-text.js";
import { shareButtonsComponents } from "./share-buttons.js";
import { socialLinksComponents } from "./social-links.js";
import { statsComponents } from "./stats.js";
import { stepsComponents } from "./steps.js";
import { tableComponents } from "./table.js";
import { tabsComponents } from "./tabs.js";
import { teamComponents } from "./team.js";
import { testimonialsComponents } from "./testimonials.js";

/**
 * Webforge's site components (daisyUI 5 markup), one module per family: the MVP catalogue
 * (spec/02 §3) grows by adding a module here, which keeps streams adding components from
 * touching one file. Header and Footer live in the shared layout (C5); the rest go on pages.
 * `docs/components.md` describes how to write one.
 */
export const siteLibrary: ComponentLibrary = createLibrary(
  headerComponents,
  footerComponents,
  basicComponents,
  imageComponents,
  buttonComponents,
  elementsComponents,
  columnsComponents,
  listComponents,
  iconComponents,
  socialLinksComponents,
  heroComponents,
  sectionsComponents,
  faqComponents,
  galleryComponents,
  carouselComponents,
  embedsComponents,
  contactDetailsComponents,
  formsComponents,
  featuresComponents,
  testimonialsComponents,
  teamComponents,
  pricingComponents,
  commerceComponents,
  tabsComponents,
  logosComponents,
  statsComponents,
  customCodeComponents,
  announcementBarComponents,
  latestPostsComponents,
  postTagsComponents,
  contactButtonsComponents,
  stepsComponents,
  accordionComponents,
  menuComponents,
  tableComponents,
  shareButtonsComponents,
  quoteComponents,
  scrollingTextComponents,
);

/** The page a new site starts with. */
export function starterPage(): PageDoc {
  return {
    root: { props: {} },
    content: [
      {
        type: "Section",
        props: {
          id: "section-1",
          padding: { top: "m", bottom: "m" },
          content: [
            {
              type: "Heading",
              props: { id: "heading-1", text: t("starter.heading"), size: "large" },
            },
            { type: "Text", props: { id: "text-1", text: `<p>${t("starter.text")}</p>` } },
          ],
        },
      },
    ],
  };
}

/**
 * The "Page not found" page a new site starts with (F-ED-20): a heading and a pointer to the
 * menu. No links of its own, so nothing breaks when hosts serve it at any missing address.
 */
export function starterNotFoundPage(): PageDoc {
  return {
    root: { props: {} },
    content: [
      {
        type: "Section",
        props: {
          id: "section-1",
          padding: { top: "l", bottom: "l" },
          content: [
            {
              type: "Heading",
              props: { id: "heading-1", text: t("starter.notFoundHeading"), size: "large" },
            },
            { type: "Text", props: { id: "text-1", text: `<p>${t("starter.notFoundText")}</p>` } },
          ],
        },
      },
    ],
  };
}

/** The Header and Footer a new site starts with. */
export function starterLayout(siteName: string): LayoutDoc {
  return {
    // The site name shows Site Settings' name, so renaming the site renames it everywhere (1.17).
    header: [
      { type: "Header", props: { id: "header", siteName, bindings: { siteName: "general.name" } } },
    ],
    footer: [{ type: "Footer", props: { id: "footer", text: t("starter.footer"), columns: [] } }],
  };
}
