import { accordion } from "./accordion.js";
import { announcementBar } from "./announcementBar.js";
import { basic } from "./basic.js";
import { carousel } from "./carousel.js";
import { commerce } from "./commerce.js";
import { contactButtons } from "./contactButtons.js";
import { contactDetails } from "./contactDetails.js";
import { customCode } from "./customCode.js";
import { elements } from "./elements.js";
import { embeds } from "./embeds.js";
import { features } from "./features.js";
import { forms } from "./forms.js";
import { gallery } from "./gallery.js";
import { latestPosts } from "./latestPosts.js";
import { layout } from "./layout.js";
import { logos } from "./logos.js";
import { menu } from "./menu.js";
import { movingStrip } from "./movingStrip.js";
import { postTags } from "./postTags.js";
import { pricing } from "./pricing.js";
import { quote } from "./quote.js";
import { scrollingText } from "./scrollingText.js";
import { sections } from "./sections.js";
import { shareButtons } from "./shareButtons.js";
import { shared } from "./shared.js";
import { stats } from "./stats.js";
import { steps } from "./steps.js";
import { table } from "./table.js";
import { tabs } from "./tabs.js";
import { team } from "./team.js";
import { testimonials } from "./testimonials.js";

/**
 * Each family's strings, in a file of its own beside its catalogue module (2.19): a new family
 * adds a file and a line here, so streams adding components don't edit the same file. A test
 * checks no key is in two of them.
 */
export const componentFamilies = {
  shared,
  basic,
  elements,
  layout,
  sections,
  carousel,
  embeds,
  contactDetails,
  gallery,
  forms,
  features,
  testimonials,
  team,
  pricing,
  commerce,
  tabs,
  logos,
  stats,
  customCode,
  announcementBar,
  latestPosts,
  postTags,
  contactButtons,
  steps,
  accordion,
  menu,
  table,
  shareButtons,
  quote,
  movingStrip,
  scrollingText,
} as const;

/** Site components: element names, their fields, exported-site text and the starter page. */
export const components = {
  ...shared,
  ...basic,
  ...elements,
  ...layout,
  ...sections,
  ...carousel,
  ...embeds,
  ...contactDetails,
  ...gallery,
  ...forms,
  ...features,
  ...testimonials,
  ...team,
  ...pricing,
  ...commerce,
  ...tabs,
  ...logos,
  ...stats,
  ...customCode,
  ...announcementBar,
  ...latestPosts,
  ...postTags,
  ...contactButtons,
  ...steps,
  ...accordion,
  ...menu,
  ...table,
  ...shareButtons,
  ...quote,
  ...movingStrip,
  ...scrollingText,
} as const;
