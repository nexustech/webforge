import type * as contract from "./contract.js";
import { define } from "./definition.js";
import {
  PlacedCarousel,
  PlacedCarouselButton,
  PlacedLink,
  PlacedPicture,
  PlacedRichText,
  PlacedSlide,
  PlacedTab,
  PlacedTabs,
} from "./placed.js";

// What a site's own component gets from `@webforge/component` (ADR 0028), and nothing else: what
// Webforge reads one with is in host.ts, which no component is given. contract.d.ts holds the types
// and says what each does; a test holds the two to the same names.

/** See contract.d.ts. */
export const defineCustomComponent: typeof contract.defineCustomComponent = define;

/** See contract.d.ts. */
export const RichText: typeof contract.RichText = PlacedRichText;

/** See contract.d.ts. */
export const Picture: typeof contract.Picture = PlacedPicture;

/** See contract.d.ts. */
export const Link: typeof contract.Link = PlacedLink;

/** See contract.d.ts. */
export const Carousel: typeof contract.Carousel = PlacedCarousel;

/** See contract.d.ts. */
export const Slide: typeof contract.Slide = PlacedSlide;

/** See contract.d.ts. */
export const CarouselButton: typeof contract.CarouselButton = PlacedCarouselButton;

/** See contract.d.ts. */
export const Tabs: typeof contract.Tabs = PlacedTabs;

/** See contract.d.ts. */
export const Tab: typeof contract.Tab = PlacedTab;
