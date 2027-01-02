import { ANIMATED_SITE } from "./animated.js";
import { ANNOUNCEMENT_SITE } from "./announcement.js";
import { BLOG_SITE } from "./blog.js";
import {
  BOX_TEXT_SITE,
  BOX_TEXT_THEMED_SITES,
  GROUND_SITES,
  MARKS_SITES,
  MARKS_THEMED_SITES,
} from "./box-text.js";
import { CARD_ROWS_SITE } from "./card-rows.js";
import { CAROUSEL_SITE } from "./carousel.js";
import { CONTACT_BUTTONS_SITE } from "./contact-buttons.js";
import { FAQ_SITE } from "./faq.js";
import { FEATURE_ROWS_SITE } from "./feature-rows.js";
import { FIXTURE_SITE } from "./fixture.js";
import { GALLERY_ROW_SITE } from "./gallery-row.js";
import { HERO_HEIGHT_SITE } from "./hero-height.js";
import { HERO_IMAGE_FIT_SITE } from "./hero-image-fit.js";
import { HERO_OVERLAY_SITE } from "./hero-overlay.js";
import { HERO_SIGN_UP_SITE } from "./hero-sign-up.js";
import { HIDING_HEADER_SITE } from "./hiding-header.js";
import { JOINED_SITE } from "./joined.js";
import { LINE_BREAKS_SITE } from "./line-breaks.js";
import { LOGO_ON_DARK_SITE } from "./logo-on-dark.js";
import { MOVING_STRIP_ARABIC_SITE, MOVING_STRIP_SITE } from "./moving-strip.js";
import { NO_BANNER_SITE } from "./no-banner.js";
import { OWN_COMPONENT_SITE } from "./own-component.js";
import { PAGE_FOOT_SITE } from "./page-foot.js";
import { PAGE_WEIGHT_SITE } from "./page-weight.js";
import { PICTURE_WIDTHS_SITE } from "./picture-widths.js";
import { PLAYFUL_SITE } from "./playful.js";
import { PRICING_SITE } from "./pricing.js";
import { QUOTE_SITE } from "./quote.js";
import { RINGS_SITE } from "./rings.js";
import type { FixtureSite } from "./site.js";
import { TEMPLATES_SITE } from "./templates.js";
import { TESTIMONIALS_SITE } from "./testimonials.js";
import { TEXT_THERE_SITES } from "./text-there.js";

/**
 * Every fixture site, in the order `export.setup.ts` exports them (#1983). A new one is a module of
 * `sites/` and its line here.
 */
export const FIXTURE_SITES: readonly FixtureSite[] = [
  FIXTURE_SITE,
  NO_BANNER_SITE,
  ANNOUNCEMENT_SITE,
  JOINED_SITE,
  LOGO_ON_DARK_SITE,
  HERO_OVERLAY_SITE,
  HERO_SIGN_UP_SITE,
  BOX_TEXT_SITE,
  ...BOX_TEXT_THEMED_SITES,
  ...GROUND_SITES,
  ...MARKS_SITES,
  ...MARKS_THEMED_SITES,
  ...TEXT_THERE_SITES,
  HERO_HEIGHT_SITE,
  HERO_IMAGE_FIT_SITE,
  PAGE_FOOT_SITE,
  CARD_ROWS_SITE,
  FEATURE_ROWS_SITE,
  GALLERY_ROW_SITE,
  MOVING_STRIP_SITE,
  MOVING_STRIP_ARABIC_SITE,
  PICTURE_WIDTHS_SITE,
  PAGE_WEIGHT_SITE,
  QUOTE_SITE,
  LINE_BREAKS_SITE,
  PRICING_SITE,
  PLAYFUL_SITE,
  FAQ_SITE,
  CAROUSEL_SITE,
  HIDING_HEADER_SITE,
  ANIMATED_SITE,
  CONTACT_BUTTONS_SITE,
  BLOG_SITE,
  OWN_COMPONENT_SITE,
  RINGS_SITE,
  TESTIMONIALS_SITE,
  TEMPLATES_SITE,
];
